package poller

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gosnmp/gosnmp"
)

const probeMinFailStreak = 3

type probeJob struct {
	dpID          int64
	deviceID      int64
	ip            string
	probeName     string
	probeType     string
	cfgJSON       string
	intervalS     int
	failThreshold int
	failStreak    int
	alertedDown   bool
	lastCheck     int64
	snmpVer       string
	snmpCommEnc   []byte
	snmpPort      int
}

func (m *Manager) pollProbes(ctx context.Context) {
	rows, err := m.store.Noc.Query(`
		SELECT dp.id, dp.device_id, d.primary_ip, p.name, p.probe_type, p.config_json,
		       COALESCE(NULLIF(dp.interval_s, 0), p.interval_s, 15),
		       COALESCE(NULLIF(dp.fail_threshold, 0), 3),
		       dp.fail_streak, COALESCE(dp.alerted_down, 0), dp.last_check_at,
		       COALESCE(sp.version, 'v2c'), sp.community_enc, COALESCE(sp.port, 161)
		FROM device_probes dp
		JOIN devices d ON d.id = dp.device_id
		JOIN probes p ON p.id = dp.probe_id
		LEFT JOIN snmp_profiles sp ON sp.id = d.snmp_profile_id
		WHERE dp.enabled = 1 AND d.enabled = 1 AND d.primary_ip != '' AND d.primary_ip != '0.0.0.0'`)
	if err != nil {
		return
	}
	defer rows.Close()

	now := time.Now().Unix()
	var jobs []probeJob
	for rows.Next() {
		var j probeJob
		var alertedInt int
		if rows.Scan(&j.dpID, &j.deviceID, &j.ip, &j.probeName, &j.probeType, &j.cfgJSON, &j.intervalS, &j.failThreshold, &j.failStreak, &alertedInt, &j.lastCheck, &j.snmpVer, &j.snmpCommEnc, &j.snmpPort) != nil {
			continue
		}
		j.alertedDown = alertedInt == 1
		if j.intervalS <= 0 {
			j.intervalS = 15
		}
		if j.failThreshold <= 0 {
			j.failThreshold = probeMinFailStreak
		}
		if now-j.lastCheck < int64(j.intervalS) {
			continue
		}
		jobs = append(jobs, j)
	}

	if len(jobs) == 0 {
		return
	}

	ch := make(chan probeJob, len(jobs))
	for _, j := range jobs {
		ch <- j
	}
	close(ch)

	workers := 16
	if len(jobs) < workers {
		workers = len(jobs)
	}

	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := range ch {
				if ctx.Err() != nil {
					return
				}
				comm := "public"
				if len(j.snmpCommEnc) > 0 && m.cipher != nil {
					if dec, derr := m.cipher.Decrypt(j.snmpCommEnc); derr == nil && len(dec) > 0 {
						comm = string(dec)
					}
				}
				ok, val, errMsg := runSingleProbe(ctx, j.ip, j.probeType, j.cfgJSON, j.snmpVer, comm, j.snmpPort)
				ts := time.Now().Unix()
				alertKey := fmt.Sprintf("probe:%d", j.dpID)
				if ok {
					m.cancelPendingAlert(alertKey)
					_, _ = m.store.Noc.Exec(
						`UPDATE device_probes SET status = 'up', last_value = ?, last_error = '', fail_streak = 0, alerted_down = 0, last_check_at = ? WHERE id = ?`,
						val, ts, j.dpID,
					)
					if j.alertedDown {
						m.notifyAlert(j.deviceID, j.probeName, "up", "", fmt.Sprintf("Serviço %s voltou a responder (%s)", j.probeName, val))
					}
				} else {
					newStreak := j.failStreak + 1
					_, _ = m.store.Noc.Exec(
						`UPDATE device_probes SET status = 'down', last_value = '', last_error = ?, fail_streak = ?, last_check_at = ? WHERE id = ?`,
						errMsg, newStreak, ts, j.dpID,
					)
					if newStreak >= j.failThreshold && !j.alertedDown {
						delayS := m.resolveAlertDelayS(j.deviceID, j.dpID)
						m.scheduleDownAlert(alertKey, delayS, &pendingAlert{}, func() {
							var curStatus string
							var curAlerted int
							if err := m.store.Noc.QueryRow(`SELECT status, COALESCE(alerted_down, 0) FROM device_probes WHERE id = ?`, j.dpID).Scan(&curStatus, &curAlerted); err != nil {
								return
							}
							if curStatus != "down" || curAlerted == 1 {
								return
							}
							_, _ = m.store.Noc.Exec(`UPDATE device_probes SET alerted_down = 1 WHERE id = ?`, j.dpID)
							m.notifyAlert(j.deviceID, j.probeName, "down", "", fmt.Sprintf("Serviço %s falhou %dx seguidas: %s", j.probeName, j.failThreshold, errMsg))
						})
					}
				}
			}
		}()
	}
	wg.Wait()
}

func runSingleProbe(ctx context.Context, ip, probeType, cfgJSON, snmpVer, snmpComm string, snmpPort int) (bool, string, string) {
	var cfg struct {
		Port         int     `json:"port"`
		TimeoutMs    int     `json:"timeout_ms"`
		Path         string  `json:"path"`
		ExpectedCode int     `json:"expected_code"`
		OID          string  `json:"oid"`
		Operator     string  `json:"operator"`
		Expected     string  `json:"expected"`
		Scale        float64 `json:"scale"`
		Unit         string  `json:"unit"`
	}
	_ = json.Unmarshal([]byte(cfgJSON), &cfg)
	if cfg.TimeoutMs <= 0 {
		cfg.TimeoutMs = 2000
	}
	timeout := time.Duration(cfg.TimeoutMs) * time.Millisecond

	switch probeType {
	case "icmp":
		pCtx, cancel := context.WithTimeout(ctx, timeout)
		defer cancel()
		t0 := time.Now()
		pingArgs := []string{"-c", "1", "-W", "1", ip}
		if strings.Contains(ip, ":") {
			pingArgs = []string{"-6", "-c", "1", "-W", "1", ip}
		}
		err := exec.CommandContext(pCtx, "ping", pingArgs...).Run()
		if err != nil {
			return false, "", "ICMP timeout"
		}
		return true, fmt.Sprintf("%.1f ms", float64(time.Since(t0).Microseconds())/1000.0), ""

	case "tcp":
		if cfg.Port <= 0 {
			cfg.Port = 80
		}
		t0 := time.Now()
		conn, err := net.DialTimeout("tcp", net.JoinHostPort(ip, strconv.Itoa(cfg.Port)), timeout)
		if err != nil {
			return false, "", fmt.Sprintf("TCP %d fechado/timeout", cfg.Port)
		}
		_ = conn.Close()
		return true, fmt.Sprintf("%.1f ms", float64(time.Since(t0).Microseconds())/1000.0), ""

	case "http":
		if cfg.Port <= 0 {
			cfg.Port = 80
		}
		if cfg.Path == "" {
			cfg.Path = "/"
		}
		if cfg.ExpectedCode <= 0 {
			cfg.ExpectedCode = 200
		}
		client := &http.Client{Timeout: timeout}
		t0 := time.Now()
		resp, err := client.Get(fmt.Sprintf("http://%s%s", net.JoinHostPort(ip, strconv.Itoa(cfg.Port)), cfg.Path))
		if err != nil {
			return false, "", err.Error()
		}
		_ = resp.Body.Close()
		if resp.StatusCode >= 400 && resp.StatusCode != cfg.ExpectedCode {
			return false, "", fmt.Sprintf("HTTP %d", resp.StatusCode)
		}
		return true, fmt.Sprintf("HTTP %d (%.0fms)", resp.StatusCode, float64(time.Since(t0).Microseconds())/1000.0), ""

	case "snmp":
		oid := strings.TrimSpace(cfg.OID)
		if oid == "" {
			return false, "", "OID não configurado"
		}
		if !strings.HasPrefix(oid, ".") {
			oid = "." + oid
		}
		if snmpPort <= 0 {
			snmpPort = 161
		}
		if snmpComm == "" {
			snmpComm = "public"
		}
		ver := gosnmp.Version2c
		if snmpVer == "v1" {
			ver = gosnmp.Version1
		}
		g := &gosnmp.GoSNMP{
			Target:    ip,
			Port:      uint16(snmpPort),
			Community: snmpComm,
			Version:   ver,
			Timeout:   timeout,
			Retries:   1,
		}
		if err := g.Connect(); err != nil {
			return false, "", "SNMP connect: " + err.Error()
		}
		defer g.Conn.Close()
		pkt, err := g.Get([]string{oid})
		if err != nil || pkt == nil || len(pkt.Variables) == 0 {
			if err != nil {
				return false, "", "SNMP get: " + err.Error()
			}
			return false, "", "SNMP sem resposta"
		}
		pdu := pkt.Variables[0]
		if pdu.Type == gosnmp.NoSuchObject || pdu.Type == gosnmp.NoSuchInstance || pdu.Type == gosnmp.EndOfMibView {
			return false, "", "OID inexistente no equipamento"
		}

		var rawStr string
		var numVal float64
		isNum := false
		switch pdu.Type {
		case gosnmp.OctetString:
			if b, ok := pdu.Value.([]byte); ok {
				rawStr = strings.TrimSpace(string(b))
			} else {
				rawStr = fmt.Sprint(pdu.Value)
			}
			if f, ferr := strconv.ParseFloat(rawStr, 64); ferr == nil {
				numVal = f
				isNum = true
			}
		case gosnmp.Integer, gosnmp.Counter32, gosnmp.Gauge32, gosnmp.TimeTicks, gosnmp.Counter64, gosnmp.Uinteger32:
			bigV := gosnmp.ToBigInt(pdu.Value)
			numVal, _ = bigV.Float64()
			isNum = true
			if cfg.Scale > 0 && cfg.Scale != 1 {
				numVal = numVal * cfg.Scale
				rawStr = strconv.FormatFloat(numVal, 'f', 2, 64)
				rawStr = strings.TrimRight(strings.TrimRight(rawStr, "0"), ".")
			} else {
				rawStr = bigV.String()
			}
		default:
			rawStr = fmt.Sprint(pdu.Value)
		}

		dispVal := rawStr
		if cfg.Unit != "" {
			dispVal = strings.TrimSpace(rawStr + " " + cfg.Unit)
		}

		op := strings.ToLower(strings.TrimSpace(cfg.Operator))
		if op == "" || op == "exists" {
			return true, dispVal, ""
		}
		exp := strings.TrimSpace(cfg.Expected)
		expNum, expIsNum := strconv.ParseFloat(exp, 64)

		pass := true
		switch op {
		case "eq":
			if isNum && expIsNum == nil {
				pass = numVal == expNum
			} else {
				pass = strings.EqualFold(rawStr, exp)
			}
		case "ne":
			if isNum && expIsNum == nil {
				pass = numVal != expNum
			} else {
				pass = !strings.EqualFold(rawStr, exp)
			}
		case "lt":
			pass = isNum && expIsNum == nil && numVal < expNum
		case "le":
			pass = isNum && expIsNum == nil && numVal <= expNum
		case "gt":
			pass = isNum && expIsNum == nil && numVal > expNum
		case "ge":
			pass = isNum && expIsNum == nil && numVal >= expNum
		case "contains":
			pass = strings.Contains(strings.ToLower(rawStr), strings.ToLower(exp))
		}
		if !pass {
			return false, dispVal, fmt.Sprintf("Valor %s violou regra (%s %s)", dispVal, op, exp)
		}
		return true, dispVal, ""

	default:
		return false, "", "Tipo de probe não suportado"
	}
}
