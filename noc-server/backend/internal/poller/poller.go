package poller

import (
	"context"
	"fmt"
	"log"
	"math"
	"net"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gosnmp/gosnmp"

	"noc-server/internal/db"
	"noc-server/internal/vault"
)

var rttRegex = regexp.MustCompile(`time[=<]([0-9.]+)\s*ms`)

type counterSnap struct {
	inOctets  uint64
	outOctets uint64
	is64      bool
	ts        time.Time
}

type snmpTarget struct {
	deviceID  int64
	ip        string
	version   string
	community string
	port      uint16
}

type linkTarget struct {
	linkID         int64
	masterDeviceID int64
	slaveDeviceID  int64
	ifIndex        int
	ifName         string
	linkType       string
	devType        string
	ddmEnabled     bool
	ddmVendor      string
	isDstDDMOnly   bool
	alertOnDown    bool
	alertedDown    bool
	downSince      int64
}

type pendingAlert struct {
	key        string
	dueAt      time.Time
	onDispatch func()
}

// Manager coordena a coleta assíncrona de ICMP/TCP, SNMP (64-bit/32-bit) e compactação de séries temporais.
type Manager struct {
	store  *db.Store
	cipher *vault.Cipher

	mu           sync.Mutex
	prevCounters map[int64]counterSnap
	lastDevPoll  map[int64]time.Time

	alertMu           sync.Mutex
	pendingAlerts     map[string]*pendingAlert
	devPreOutageUptime map[int64]int64
}

func NewManager(store *db.Store, cipher *vault.Cipher) *Manager {
	return &Manager{
		store:              store,
		cipher:             cipher,
		prevCounters:       make(map[int64]counterSnap),
		lastDevPoll:        make(map[int64]time.Time),
		pendingAlerts:      make(map[string]*pendingAlert),
		devPreOutageUptime: make(map[int64]int64),
	}
}

func (m *Manager) reconcileOpenOutages() {
	rows, err := m.store.Noc.Query(`SELECT id FROM devices WHERE status = 'up' OR enabled = 0`)
	if err != nil {
		return
	}
	defer rows.Close()
	now := time.Now().Unix()
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			_, _ = m.store.Metrics.Exec(
				`UPDATE outages SET ended_at = ?, duration_s = ? - started_at WHERE device_id = ? AND ended_at = 0 AND reason = 'ICMP/TCP unreachable'`,
				now, now, id,
			)
		}
	}
}

// Start inicia os loops de polling e compactação em background até o contexto ser cancelado.
func (m *Manager) Start(ctx context.Context) {
	log.Println("[POLLER] motor de coleta iniciado (ICMP + SNMP 64-bit + compactação RRD)")

	m.reconcileOpenOutages()
	go m.runCompactionLoop(ctx)

	go func() {
		t := time.NewTicker(2 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				m.flushPendingAlerts()
			}
		}
	}()

	go func() {
		select {
		case <-time.After(2 * time.Second):
			m.pollDevices(ctx)
		case <-ctx.Done():
			return
		}
		t := time.NewTicker(5 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				m.pollDevices(ctx)
			}
		}
	}()

	go func() {
		select {
		case <-time.After(4 * time.Second):
			m.pollLinks(ctx)
		case <-ctx.Done():
			return
		}
		t := time.NewTicker(8 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				m.pollLinks(ctx)
			}
		}
	}()

	go func() {
		select {
		case <-time.After(6 * time.Second):
			m.pollProbes(ctx)
		case <-ctx.Done():
			return
		}
		t := time.NewTicker(5 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				m.pollProbes(ctx)
			}
		}
	}()

	<-ctx.Done()
	log.Println("[POLLER] encerrado.")
}

type devJob struct {
	id          int64
	ip          string
	prevStatus  string
	failStreak  int
	alertedDown   bool
	intervalS     int
	failThreshold int
	sshPort       int
	webPort       int
}

func (m *Manager) pollDevices(ctx context.Context) {
	rows, err := m.store.Noc.Query(`
		SELECT id, primary_ip, status, fail_streak, alerted_down, poll_interval_s, fail_threshold, ssh_port, web_port
		FROM devices
		WHERE enabled = 1 AND primary_ip != '' AND primary_ip != '0.0.0.0'`)
	if err != nil {
		return
	}
	defer rows.Close()

	now := time.Now()
	var jobs []devJob
	m.mu.Lock()
	for rows.Next() {
		var j devJob
		var alertedInt int
		if err := rows.Scan(&j.id, &j.ip, &j.prevStatus, &j.failStreak, &alertedInt, &j.intervalS, &j.failThreshold, &j.sshPort, &j.webPort); err != nil {
			continue
		}
		j.alertedDown = alertedInt == 1
		if j.intervalS <= 0 {
			j.intervalS = 10
		}
		if j.failThreshold <= 0 {
			j.failThreshold = 3
		}
		if last, ok := m.lastDevPoll[j.id]; ok && now.Sub(last) < time.Duration(j.intervalS)*time.Second {
			continue
		}
		m.lastDevPoll[j.id] = now
		jobs = append(jobs, j)
	}
	m.mu.Unlock()

	if len(jobs) == 0 {
		return
	}

	jobCh := make(chan devJob, len(jobs))
	for _, j := range jobs {
		jobCh <- j
	}
	close(jobCh)

	workers := 32
	if len(jobs) < workers {
		workers = len(jobs)
	}

	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := range jobCh {
				if ctx.Err() != nil {
					return
				}
				up, rttMs := probeReachability(ctx, j.ip, j.sshPort, j.webPort)
				ts := time.Now().Unix()

				if up {
					_, _ = m.store.Noc.Exec(
						`UPDATE devices SET status = 'up', latency_ms = ?, packet_loss = 0, last_seen_at = ?, fail_streak = 0, alerted_down = 0 WHERE id = ?`,
						rttMs, ts, j.id,
					)
					_, _ = m.store.Metrics.Exec(
						`INSERT OR REPLACE INTO metrics_raw (source_type, source_id, ts, val) VALUES ('device_rtt', ?, ?, ?)`,
						j.id, ts, rttMs,
					)
					m.trackOutage(j.id, j.prevStatus, "up", 0, j.failThreshold, j.alertedDown, ts)
				} else {
					newStreak := j.failStreak + 1
					_, _ = m.store.Noc.Exec(
						`UPDATE devices SET status = 'down', packet_loss = 100, fail_streak = ? WHERE id = ?`,
						newStreak, j.id,
					)
					m.trackOutage(j.id, j.prevStatus, "down", newStreak, j.failThreshold, j.alertedDown, ts)
				}
			}
		}()
	}
	wg.Wait()
}

func (m *Manager) trackOutage(deviceID int64, prevStatus, newStatus string, failStreak, failThreshold int, wasAlerted bool, ts int64) {
	if failThreshold <= 0 {
		failThreshold = 3
	}
	alertKey := fmt.Sprintf("dev:%d", deviceID)
	if newStatus == "down" {
		if prevStatus != "down" {
			m.recordPreOutageUptime(deviceID)
			var openCnt int
			_ = m.store.Metrics.QueryRow(
				`SELECT COUNT(*) FROM outages WHERE device_id = ? AND ended_at = 0 AND reason = 'ICMP/TCP unreachable'`,
				deviceID,
			).Scan(&openCnt)
			if openCnt == 0 {
				_, _ = m.store.Metrics.Exec(
					`INSERT INTO outages (device_id, started_at, reason) VALUES (?, ?, 'ICMP/TCP unreachable')`,
					deviceID, ts,
				)
			}
		}
		// Anti-flapping + retardo configurável: só dispara alerta após N falhas consecutivas e retardo configurado
		if failStreak >= failThreshold && !wasAlerted {
			delayS := m.resolveAlertDelayS(deviceID, 0)
			m.scheduleDownAlert(alertKey, delayS, &pendingAlert{}, func() {
				var curStatus string
				var curAlerted int
				if err := m.store.Noc.QueryRow(`SELECT status, alerted_down FROM devices WHERE id = ?`, deviceID).Scan(&curStatus, &curAlerted); err != nil {
					return
				}
				if curStatus != "down" || curAlerted == 1 {
					return
				}
				_, _ = m.store.Noc.Exec(`UPDATE devices SET alerted_down = 1 WHERE id = ?`, deviceID)
				m.notifyAlert(deviceID, "ICMP Ping", "down", "", fmt.Sprintf("ALERTA: Equipamento inacessível após %d testes consecutivos (DOWN)", failThreshold))
			})
		}
	} else if newStatus == "up" {
		m.cancelPendingAlert(alertKey)
		if prevStatus == "down" {
			_, _ = m.store.Metrics.Exec(
				`UPDATE outages SET ended_at = ?, duration_s = ? - started_at WHERE device_id = ? AND ended_at = 0 AND reason = 'ICMP/TCP unreachable'`,
				ts, ts, deviceID,
			)
		}
		if wasAlerted {
			downtime := ""
			var dur int64
			if err := m.store.Metrics.QueryRow(`SELECT duration_s FROM outages WHERE device_id = ? AND ended_at > 0 ORDER BY id DESC LIMIT 1`, deviceID).Scan(&dur); err == nil && dur > 0 {
				downtime = formatDurationS(dur)
			}
			rebooted, upBefore, upNow := m.checkDeviceRebootOnRecovery(deviceID)
			m.notifyDeviceUpAlert(deviceID, "ICMP Ping", downtime, "Equipamento voltou a responder (UP)", rebooted, upBefore, upNow)
		} else {
			m.alertMu.Lock()
			delete(m.devPreOutageUptime, deviceID)
			m.alertMu.Unlock()
		}
	}
}

func probeReachability(ctx context.Context, ip string, sshPort, webPort int) (bool, float64) {
	pCtx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
	defer cancel()

	start := time.Now()
	pingArgs := []string{"-c", "1", "-W", "1", ip}
	if parsed := net.ParseIP(ip); parsed != nil && parsed.To4() == nil {
		pingArgs = []string{"-6", "-c", "1", "-W", "1", ip}
	}
	out, err := exec.CommandContext(pCtx, "ping", pingArgs...).CombinedOutput()
	if err == nil {
		if m := rttRegex.FindStringSubmatch(string(out)); len(m) == 2 {
			if v, perr := strconv.ParseFloat(m[1], 64); perr == nil {
				return true, v
			}
		}
		return true, float64(time.Since(start).Microseconds()) / 1000.0
	}

	// Fallback TCP leve caso ICMP esteja bloqueado no caminho
	ports := []int{8291, sshPort, webPort, 80, 443}
	for _, p := range ports {
		if p <= 0 {
			continue
		}
		t0 := time.Now()
		conn, derr := net.DialTimeout("tcp", net.JoinHostPort(ip, strconv.Itoa(p)), 600*time.Millisecond)
		if derr == nil {
			_ = conn.Close()
			return true, float64(time.Since(t0).Microseconds()) / 1000.0
		}
	}
	return false, 0
}

func (m *Manager) checkLinkAlert(lt linkTarget, operStatus string) {
	if !lt.alertOnDown || lt.linkID <= 0 || lt.masterDeviceID <= 0 || lt.isDstDDMOnly {
		return
	}
	ifName := strings.TrimSpace(lt.ifName)
	if ifName == "" {
		ifName = fmt.Sprintf("Cabo #%d", lt.linkID)
	}
	now := time.Now().Unix()
	reason := fmt.Sprintf("Cabo %s DOWN", ifName)
	alertKey := fmt.Sprintf("cable:%d", lt.linkID)
	if operStatus == "down" && !lt.alertedDown {
		if lt.downSince == 0 {
			_, _ = m.store.Noc.Exec(`UPDATE cables SET down_since = ? WHERE id = ?`, now, lt.linkID)
		}
		delayS := m.resolveAlertDelayS(lt.masterDeviceID, 0)
		m.scheduleDownAlert(alertKey, delayS, &pendingAlert{}, func() {
			var curOper string
			var curAlerted int
			if err := m.store.Noc.QueryRow(`SELECT COALESCE(oper_status, ''), COALESCE(alerted_down, 0) FROM cables WHERE id = ?`, lt.linkID).Scan(&curOper, &curAlerted); err != nil {
				return
			}
			if curOper != "down" || curAlerted == 1 {
				return
			}
			ts := time.Now().Unix()
			_, _ = m.store.Noc.Exec(`UPDATE cables SET alerted_down = 1, down_since = CASE WHEN COALESCE(down_since, 0) = 0 THEN ? ELSE down_since END WHERE id = ?`, ts, lt.linkID)
			_, _ = m.store.Metrics.Exec(`INSERT INTO outages (device_id, started_at, reason) VALUES (?, ?, ?)`, lt.masterDeviceID, ts, reason)
			if lt.slaveDeviceID > 0 && lt.slaveDeviceID != lt.masterDeviceID {
				_, _ = m.store.Metrics.Exec(`INSERT INTO outages (device_id, started_at, reason) VALUES (?, ?, ?)`, lt.slaveDeviceID, ts, reason)
			}
			m.notifyLinkAlert(lt.masterDeviceID, lt.slaveDeviceID, lt.linkID, "Cabo "+ifName, "down", "", fmt.Sprintf("ALERTA DE CABO: Interface %s está DOWN", ifName))
		})
	} else if operStatus == "up" {
		m.cancelPendingAlert(alertKey)
		if lt.alertedDown {
			downtime := ""
			if lt.downSince > 0 {
				downtime = formatDurationS(now - lt.downSince)
			}
			_, _ = m.store.Noc.Exec(`UPDATE cables SET alerted_down = 0, down_since = 0 WHERE id = ?`, lt.linkID)
			_, _ = m.store.Metrics.Exec(`UPDATE outages SET ended_at = ?, duration_s = ? - started_at WHERE device_id = ? AND ended_at = 0 AND reason = ?`, now, now, lt.masterDeviceID, reason)
			if lt.slaveDeviceID > 0 && lt.slaveDeviceID != lt.masterDeviceID {
				_, _ = m.store.Metrics.Exec(`UPDATE outages SET ended_at = ?, duration_s = ? - started_at WHERE device_id = ? AND ended_at = 0 AND reason = ?`, now, now, lt.slaveDeviceID, reason)
			}
			m.notifyLinkAlert(lt.masterDeviceID, lt.slaveDeviceID, lt.linkID, "Cabo "+ifName, "up", downtime, fmt.Sprintf("Cabo/Interface %s voltou a operar (UP)", ifName))
		} else if lt.downSince > 0 {
			_, _ = m.store.Noc.Exec(`UPDATE cables SET down_since = 0 WHERE id = ?`, lt.linkID)
		}
	}
}

func (m *Manager) pollLinks(ctx context.Context) {
	rows, err := m.store.Noc.Query(`
		SELECT c.id, c.master_device_id, COALESCE(c.slave_device_id, 0), c.src_if_index, COALESCE(c.src_if_name, ''), COALESCE(c.link_type, 'fiber'), LOWER(COALESCE(d.device_type, '')), c.ddm_enabled, COALESCE(c.ddm_vendor, 'auto'), 0,
		       COALESCE(c.alert_on_down, 0), COALESCE(c.alerted_down, 0), COALESCE(c.down_since, 0),
		       d.primary_ip, d.status,
		       COALESCE(sp.version, 'v2c'), sp.community_enc, COALESCE(sp.port, 161)
		FROM cables c
		JOIN devices d ON d.id = c.master_device_id
		LEFT JOIN snmp_profiles sp ON sp.id = d.snmp_profile_id
		WHERE c.master_device_id IS NOT NULL AND c.src_if_index > 0 AND d.primary_ip != '' AND d.primary_ip != '0.0.0.0'
		UNION ALL
		SELECT c.id, c.slave_device_id, 0, c.dst_if_index, COALESCE(c.dst_if_name, ''), COALESCE(c.link_type, 'fiber'), LOWER(COALESCE(d.device_type, '')), c.dst_ddm_enabled, COALESCE(c.dst_ddm_vendor, 'auto'), 1,
		       0, 0, 0,
		       d.primary_ip, d.status,
		       COALESCE(sp.version, 'v2c'), sp.community_enc, COALESCE(sp.port, 161)
		FROM cables c
		JOIN devices d ON d.id = c.slave_device_id
		LEFT JOIN snmp_profiles sp ON sp.id = d.snmp_profile_id
		WHERE c.dst_ddm_enabled = 1 AND c.slave_device_id IS NOT NULL AND (c.dst_if_index > 0 OR TRIM(COALESCE(c.dst_if_name, '')) != '') AND d.primary_ip != '' AND d.primary_ip != '0.0.0.0'
		UNION ALL
		SELECT -lg.id, lg.master_device_id, 0, lg.if_index, COALESCE(lg.if_name, ''), 'lag', LOWER(COALESCE(d.device_type, '')), 0, 'auto', 0,
		       0, 0, 0,
		       d.primary_ip, d.status,
		       COALESCE(sp.version, 'v2c'), sp.community_enc, COALESCE(sp.port, 161)
		FROM lags lg
		JOIN devices d ON d.id = lg.master_device_id
		LEFT JOIN snmp_profiles sp ON sp.id = d.snmp_profile_id
		WHERE lg.master_device_id IS NOT NULL AND lg.if_index > 0 AND d.primary_ip != '' AND d.primary_ip != '0.0.0.0'`)
	if err != nil {
		return
	}
	defer rows.Close()

	targets := make(map[int64]snmpTarget)
	linksByDev := make(map[int64][]linkTarget)

	for rows.Next() {
		var lt linkTarget
		var ddmInt, dstOnlyInt, alertOnInt, alertedInt int
		var downSince int64
		var ip, status, version string
		var commEnc []byte
		var port int
		if err := rows.Scan(&lt.linkID, &lt.masterDeviceID, &lt.slaveDeviceID, &lt.ifIndex, &lt.ifName, &lt.linkType, &lt.devType, &ddmInt, &lt.ddmVendor, &dstOnlyInt, &alertOnInt, &alertedInt, &downSince, &ip, &status, &version, &commEnc, &port); err != nil {
			continue
		}
		lt.ddmEnabled = ddmInt == 1
		lt.isDstDDMOnly = dstOnlyInt == 1
		lt.alertOnDown = alertOnInt == 1
		lt.alertedDown = alertedInt == 1
		lt.downSince = downSince
		if _, ok := targets[lt.masterDeviceID]; !ok {
			comm := "public"
			if len(commEnc) > 0 {
				if dec, derr := m.cipher.Decrypt(commEnc); derr == nil && len(dec) > 0 {
					comm = string(dec)
				}
			}
			targets[lt.masterDeviceID] = snmpTarget{
				deviceID:  lt.masterDeviceID,
				ip:        ip,
				version:   version,
				community: comm,
				port:      uint16(port),
			}
		}
		linksByDev[lt.masterDeviceID] = append(linksByDev[lt.masterDeviceID], lt)
	}

	// Inclui também dispositivos SNMP ativos (mesmo sem cabos) para coleta de sysUpTime
	if uRows, uErr := m.store.Noc.Query(`
		SELECT d.id, d.primary_ip, COALESCE(sp.version, 'v2c'), sp.community_enc, COALESCE(sp.port, 161)
		FROM devices d
		JOIN snmp_profiles sp ON sp.id = d.snmp_profile_id
		WHERE d.enabled = 1 AND d.status = 'up'`); uErr == nil {
		defer uRows.Close()
		for uRows.Next() {
			var devID int64
			var ip, version string
			var commEnc []byte
			var port int
			if uRows.Scan(&devID, &ip, &version, &commEnc, &port) == nil {
				if _, ok := targets[devID]; !ok && ip != "" {
					comm := "public"
					if len(commEnc) > 0 {
						if dec, derr := m.cipher.Decrypt(commEnc); derr == nil && len(dec) > 0 {
							comm = string(dec)
						}
					}
					targets[devID] = snmpTarget{
						deviceID:  devID,
						ip:        ip,
						version:   version,
						community: comm,
						port:      uint16(port),
					}
				}
			}
		}
	}

	if len(targets) == 0 {
		return
	}

	devCh := make(chan snmpTarget, len(targets))
	for _, t := range targets {
		devCh <- t
	}
	close(devCh)

	workers := 16
	if len(targets) < workers {
		workers = len(targets)
	}

	saveDDMMetrics := true
	var ddmSetting string
	if m.store.Noc.QueryRow(`SELECT value FROM global_settings WHERE key = 'save_ddm_metrics'`).Scan(&ddmSetting) == nil {
		saveDDMMetrics = ddmSetting != "false"
	}

	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for t := range devCh {
				if ctx.Err() != nil {
					return
				}
				m.pollDeviceLinksSNMP(t, linksByDev[t.deviceID], saveDDMMetrics)
			}
		}()
	}
	wg.Wait()
}

func (m *Manager) pollDeviceLinksSNMP(t snmpTarget, list []linkTarget, saveDDMMetrics bool) {
	ver := gosnmp.Version2c
	if strings.EqualFold(t.version, "v1") {
		ver = gosnmp.Version1
	}

	client := &gosnmp.GoSNMP{
		Target:    t.ip,
		Port:      t.port,
		Community: t.community,
		Version:   ver,
		Timeout:   1200 * time.Millisecond,
		Retries:   0,
	}
	if err := client.Connect(); err != nil {
		return
	}
	defer client.Conn.Close()

	// Coleta sysUpTime (.1.3.6.1.2.1.1.3.0, TimeTicks em centésimos de segundo)
	if pkt, uErr := client.Get([]string{".1.3.6.1.2.1.1.3.0"}); uErr == nil && pkt != nil && len(pkt.Variables) > 0 {
		v := pkt.Variables[0]
		if v.Type != gosnmp.NoSuchObject && v.Type != gosnmp.NoSuchInstance && v.Type != gosnmp.Null {
			ticks := gosnmp.ToBigInt(v.Value).Int64()
			if ticks >= 0 {
				_, _ = m.store.Noc.Exec(`UPDATE devices SET uptime_s = ? WHERE id = ?`, ticks/100, t.deviceID)
			}
		}
	}
	if len(list) == 0 {
		return
	}

	var entMap map[string]int
	entWalked := false
	var ifNameMap map[string]int
	ifWalked := false
	ddmCache := make(map[string][2]*float64)

	resolveIfIndex := func(name string) int {
		if !ifWalked {
			ifWalked = true
			ifNameMap = walkIfNames(client)
		}
		k := strings.ToLower(strings.TrimSpace(name))
		if idx, ok := ifNameMap[k]; ok && idx > 0 {
			return idx
		}
		kNoSpace := strings.ReplaceAll(k, " ", "")
		if idx, ok := ifNameMap[kNoSpace]; ok && idx > 0 {
			return idx
		}
		return 0
	}

	readDDM := func(lt linkTarget) (*float64, *float64, bool) {
		cacheKey := fmt.Sprintf("%d|%s", lt.ifIndex, lt.ddmVendor)
		if cached, ok := ddmCache[cacheKey]; ok {
			return cached[0], cached[1], true
		}
		if !entWalked && (lt.ddmVendor == "huawei" || lt.ddmVendor == "auto") && lt.ifName != "" {
			entWalked = true
			entMap = walkEntityPhysicalNames(client)
		}
		rxDbm, txDbm, ok := pollLinkDDM(client, lt, entMap)
		if ok {
			ddmCache[cacheKey] = [2]*float64{rxDbm, txDbm}
		}
		return rxDbm, txDbm, ok
	}

	for _, lt := range list {
		if lt.isDstDDMOnly {
			if lt.ifIndex == 0 && lt.ifName != "" {
				if idx := resolveIfIndex(lt.ifName); idx > 0 {
					lt.ifIndex = idx
					_, _ = m.store.Noc.Exec(`UPDATE cables SET dst_if_index = ? WHERE id = ?`, idx, lt.linkID)
				} else {
					continue
				}
			}
			var rxDbm, txDbm *float64
			var ok bool
			if lt.linkType == "pon" && lt.devType == "olt" {
				_, rxDbm, txDbm, ok = pollOltOnuPON(client, lt.ddmVendor, lt.ifIndex)
			} else {
				rxDbm, txDbm, ok = readDDM(lt)
			}
			if ok {
				_, _ = m.store.Noc.Exec(`UPDATE cables SET dst_rx_dbm = ?, dst_tx_dbm = ? WHERE id = ?`, rxDbm, txDbm, lt.linkID)
				if saveDDMMetrics {
					nowTs := time.Now().Unix()
					if rxDbm != nil {
						_, _ = m.store.Metrics.Exec(`INSERT OR REPLACE INTO metrics_raw (source_type, source_id, ts, val) VALUES ('link_dst_rx_dbm', ?, ?, ?)`, lt.linkID, nowTs, *rxDbm)
					}
					if txDbm != nil {
						_, _ = m.store.Metrics.Exec(`INSERT OR REPLACE INTO metrics_raw (source_type, source_id, ts, val) VALUES ('link_dst_tx_dbm', ?, ?, ?)`, lt.linkID, nowTs, *txDbm)
					}
				}
			}
			continue
		}

		// Cabo PON ligado a OLT (ONU selecionada como interface): coleta status + potência óptica (FiberHome / C-Data / V-SOL)
		if lt.linkID > 0 && lt.linkType == "pon" && lt.devType == "olt" {
			operStatus, rxDbm, txDbm, _ := pollOltOnuPON(client, lt.ddmVendor, lt.ifIndex)
			if operStatus == "" {
				operStatus = "unknown"
			}
			now := time.Now()
			ts := now.Unix()

			var rxBps, txBps float64
			var hasTraffic bool
			in64OID := fmt.Sprintf(".1.3.6.1.2.1.31.1.1.1.6.%d", lt.ifIndex)
			out64OID := fmt.Sprintf(".1.3.6.1.2.1.31.1.1.1.10.%d", lt.ifIndex)
			tpkt, terr := client.Get([]string{in64OID, out64OID})
			is64 := true
			if terr == nil && (tpkt == nil || len(tpkt.Variables) < 2 || tpkt.Variables[0].Type == gosnmp.NoSuchObject || tpkt.Variables[0].Type == gosnmp.NoSuchInstance) {
				in32OID := fmt.Sprintf(".1.3.6.1.2.1.2.2.1.10.%d", lt.ifIndex)
				out32OID := fmt.Sprintf(".1.3.6.1.2.1.2.2.1.16.%d", lt.ifIndex)
				tpkt, terr = client.Get([]string{in32OID, out32OID})
				is64 = false
			}
			if terr == nil && tpkt != nil && len(tpkt.Variables) >= 2 {
				if inOctets, okIn := pduToUint64(tpkt.Variables[0]); okIn {
					if outOctets, okOut := pduToUint64(tpkt.Variables[1]); okOut {
						m.mu.Lock()
						prev, hasPrev := m.prevCounters[lt.linkID]
						m.prevCounters[lt.linkID] = counterSnap{inOctets: inOctets, outOctets: outOctets, is64: is64, ts: now}
						m.mu.Unlock()
						if hasPrev {
							dt := now.Sub(prev.ts).Seconds()
							if dt > 0.5 {
								rxBps = calcBps(prev.inOctets, inOctets, dt, prev.is64 && is64)
								txBps = calcBps(prev.outOctets, outOctets, dt, prev.is64 && is64)
								hasTraffic = true
							}
						}
					}
				}
			}

			if hasTraffic {
				_, _ = m.store.Noc.Exec(`UPDATE cables SET rx_bps = ?, tx_bps = ?, oper_status = ? WHERE id = ?`, rxBps, txBps, operStatus, lt.linkID)
				_, _ = m.store.Metrics.Exec(
					`INSERT OR REPLACE INTO metrics_raw (source_type, source_id, ts, val) VALUES ('link_rx', ?, ?, ?), ('link_tx', ?, ?, ?)`,
					lt.linkID, ts, rxBps, lt.linkID, ts, txBps,
				)
			} else {
				_, _ = m.store.Noc.Exec(`UPDATE cables SET oper_status = ? WHERE id = ?`, operStatus, lt.linkID)
			}
			m.checkLinkAlert(lt, operStatus)
			if rxDbm != nil || txDbm != nil {
				_, _ = m.store.Noc.Exec(`UPDATE cables SET rx_dbm = ?, tx_dbm = ? WHERE id = ?`, rxDbm, txDbm, lt.linkID)
				if saveDDMMetrics {
					if rxDbm != nil {
						_, _ = m.store.Metrics.Exec(`INSERT OR REPLACE INTO metrics_raw (source_type, source_id, ts, val) VALUES ('link_rx_dbm', ?, ?, ?)`, lt.linkID, ts, *rxDbm)
					}
					if txDbm != nil {
						_, _ = m.store.Metrics.Exec(`INSERT OR REPLACE INTO metrics_raw (source_type, source_id, ts, val) VALUES ('link_tx_dbm', ?, ?, ?)`, lt.linkID, ts, *txDbm)
					}
				}
			}
			continue
		}
		in64OID := fmt.Sprintf(".1.3.6.1.2.1.31.1.1.1.6.%d", lt.ifIndex)
		out64OID := fmt.Sprintf(".1.3.6.1.2.1.31.1.1.1.10.%d", lt.ifIndex)
		operOID := fmt.Sprintf(".1.3.6.1.2.1.2.2.1.8.%d", lt.ifIndex)

		pkt, err := client.Get([]string{in64OID, out64OID, operOID})
		is64 := true
		if err != nil {
			// Timeout/erro de rede: aborta os demais links deste device neste ciclo
			break
		}
		if pkt == nil || len(pkt.Variables) < 2 ||
			pkt.Variables[0].Type == gosnmp.NoSuchObject || pkt.Variables[0].Type == gosnmp.NoSuchInstance {
			// Fallback 32-bit
			in32OID := fmt.Sprintf(".1.3.6.1.2.1.2.2.1.10.%d", lt.ifIndex)
			out32OID := fmt.Sprintf(".1.3.6.1.2.1.2.2.1.16.%d", lt.ifIndex)
			pkt, err = client.Get([]string{in32OID, out32OID, operOID})
			is64 = false
			if err != nil {
				break
			}
			if pkt == nil || len(pkt.Variables) < 2 {
				continue
			}
		}

		inOctets, okIn := pduToUint64(pkt.Variables[0])
		outOctets, okOut := pduToUint64(pkt.Variables[1])
		if !okIn || !okOut {
			continue
		}

		operStatus := "up"
		if len(pkt.Variables) >= 3 {
			if st, ok := pduToUint64(pkt.Variables[2]); ok && st != 1 {
				operStatus = "down"
			}
		}

		now := time.Now()
		ts := now.Unix()

		m.mu.Lock()
		prev, hasPrev := m.prevCounters[lt.linkID]
		m.prevCounters[lt.linkID] = counterSnap{
			inOctets:  inOctets,
			outOctets: outOctets,
			is64:      is64,
			ts:        now,
		}
		m.mu.Unlock()

		if !hasPrev {
			if lt.linkID > 0 {
				_, _ = m.store.Noc.Exec(`UPDATE cables SET oper_status = ? WHERE id = ?`, operStatus, lt.linkID)
				m.checkLinkAlert(lt, operStatus)
			}
			continue
		}

		dt := now.Sub(prev.ts).Seconds()
		if dt <= 0.5 {
			continue
		}

		rxBps := calcBps(prev.inOctets, inOctets, dt, prev.is64 && is64)
		txBps := calcBps(prev.outOctets, outOctets, dt, prev.is64 && is64)

		if lt.linkID > 0 {
			_, _ = m.store.Noc.Exec(
				`UPDATE cables SET rx_bps = ?, tx_bps = ?, oper_status = ? WHERE id = ?`,
				rxBps, txBps, operStatus, lt.linkID,
			)
			m.checkLinkAlert(lt, operStatus)
			_, _ = m.store.Metrics.Exec(
				`INSERT OR REPLACE INTO metrics_raw (source_type, source_id, ts, val) VALUES ('link_rx', ?, ?, ?), ('link_tx', ?, ?, ?)`,
				lt.linkID, ts, rxBps, lt.linkID, ts, txBps,
			)
			if lt.ddmEnabled {
				if rxDbm, txDbm, ok := readDDM(lt); ok {
					_, _ = m.store.Noc.Exec(`UPDATE cables SET rx_dbm = ?, tx_dbm = ? WHERE id = ?`, rxDbm, txDbm, lt.linkID)
					if saveDDMMetrics {
						if rxDbm != nil {
							_, _ = m.store.Metrics.Exec(`INSERT OR REPLACE INTO metrics_raw (source_type, source_id, ts, val) VALUES ('link_rx_dbm', ?, ?, ?)`, lt.linkID, ts, *rxDbm)
						}
						if txDbm != nil {
							_, _ = m.store.Metrics.Exec(`INSERT OR REPLACE INTO metrics_raw (source_type, source_id, ts, val) VALUES ('link_tx_dbm', ?, ?, ?)`, lt.linkID, ts, *txDbm)
						}
					}
				}
			}
		} else {
			lagID := -lt.linkID
			_, _ = m.store.Noc.Exec(
				`UPDATE lags SET rx_bps = ?, tx_bps = ? WHERE id = ?`,
				rxBps, txBps, lagID,
			)
			_, _ = m.store.Metrics.Exec(
				`INSERT OR REPLACE INTO metrics_raw (source_type, source_id, ts, val) VALUES ('lag_rx', ?, ?, ?), ('lag_tx', ?, ?, ?)`,
				lagID, ts, rxBps, lagID, ts, txBps,
			)
		}
	}
}

func calcBps(prev, curr uint64, dt float64, is64 bool) float64 {
	var diff uint64
	if curr >= prev {
		diff = curr - prev
	} else if !is64 {
		diff = (0xFFFFFFFF - prev) + curr + 1
	} else {
		return 0
	}
	bps := (float64(diff) * 8.0) / dt
	if bps > 100_000_000_000 { // Sanity cap 100 Gbps
		return 0
	}
	return bps
}

func pduToUint64(v gosnmp.SnmpPDU) (uint64, bool) {
	switch v.Type {
	case gosnmp.Counter64:
		if u, ok := v.Value.(uint64); ok {
			return u, true
		}
	case gosnmp.Counter32, gosnmp.Gauge32, gosnmp.TimeTicks:
		if u, ok := v.Value.(uint); ok {
			return uint64(u), true
		}
	case gosnmp.Integer:
		if i, ok := v.Value.(int); ok && i >= 0 {
			return uint64(i), true
		}
	}
	return 0, false
}

func walkIfNames(client *gosnmp.GoSNMP) map[string]int {
	res := make(map[string]int)
	for _, baseOID := range []string{".1.3.6.1.2.1.31.1.1.1.1", ".1.3.6.1.2.1.2.2.1.2"} {
		_ = client.BulkWalk(baseOID, func(pdu gosnmp.SnmpPDU) error {
			b, ok := pdu.Value.([]byte)
			if !ok {
				return nil
			}
			name := strings.ToLower(strings.TrimSpace(string(b)))
			if name == "" {
				return nil
			}
			parts := strings.Split(pdu.Name, ".")
			if idx, err := strconv.Atoi(parts[len(parts)-1]); err == nil && idx > 0 {
				if _, exists := res[name]; !exists {
					res[name] = idx
				}
				noSp := strings.ReplaceAll(name, " ", "")
				if _, exists := res[noSp]; !exists {
					res[noSp] = idx
				}
			}
			return nil
		})
	}
	return res
}

func walkEntityPhysicalNames(client *gosnmp.GoSNMP) map[string]int {
	res := make(map[string]int)
	_ = client.BulkWalk(".1.3.6.1.2.1.47.1.1.1.1.7", func(pdu gosnmp.SnmpPDU) error {
		b, ok := pdu.Value.([]byte)
		if !ok {
			return nil
		}
		name := strings.ToLower(strings.TrimSpace(string(b)))
		if name == "" {
			return nil
		}
		parts := strings.Split(pdu.Name, ".")
		if idx, err := strconv.Atoi(parts[len(parts)-1]); err == nil {
			res[name] = idx
		}
		return nil
	})
	return res
}

func scaleOpticalDbm(raw int64) (float64, bool) {
	if raw == 2147483647 || raw == -2147483648 || raw == -1 || raw == 0 {
		return 0, false
	}
	if raw < -5000 || raw > 5000 {
		v := float64(raw) / 1000.0
		if v >= -50 && v <= 20 {
			return v, true
		}
		return 0, false
	}
	v := float64(raw) / 100.0
	if v >= -50 && v <= 20 {
		return v, true
	}
	return 0, false
}

func scaleHuaweiOpticalDbm(raw int64) (float64, bool) {
	if raw == 2147483647 || raw == -2147483648 || raw == -1 || raw <= 0 {
		if raw < 0 {
			return scaleOpticalDbm(raw)
		}
		return 0, false
	}
	// HUAWEI-ENTITY-EXTENT-MIB (hwEntityOpticalRxPower/TxPower) retorna em uW (microWatts)
	dbm := 10.0 * math.Log10(float64(raw)/1000.0)
	if dbm >= -50 && dbm <= 20 {
		return dbm, true
	}
	return 0, false
}

func pollLinkDDM(client *gosnmp.GoSNMP, lt linkTarget, entMap map[string]int) (*float64, *float64, bool) {
	// 1. Huawei (HUAWEI-ENTITY-EXTENT-MIB)
	if (lt.ddmVendor == "huawei" || lt.ddmVendor == "auto") && len(entMap) > 0 && lt.ifName != "" {
		lowIf := strings.ToLower(strings.TrimSpace(lt.ifName))
		entIdx, ok := entMap[lowIf]
		if !ok {
			for k, idx := range entMap {
				if strings.HasSuffix(k, lowIf) || strings.Contains(k, lowIf) {
					entIdx = idx
					ok = true
					break
				}
			}
		}
		if ok && entIdx > 0 {
			rxOID := fmt.Sprintf(".1.3.6.1.4.1.2011.5.25.31.1.1.3.1.8.%d", entIdx)
			txOID := fmt.Sprintf(".1.3.6.1.4.1.2011.5.25.31.1.1.3.1.9.%d", entIdx)
			if pkt, err := client.Get([]string{rxOID, txOID}); err == nil && len(pkt.Variables) == 2 {
				var rxPtr, txPtr *float64
				if pkt.Variables[0].Type == gosnmp.Integer {
					if v, valid := scaleHuaweiOpticalDbm(gosnmp.ToBigInt(pkt.Variables[0].Value).Int64()); valid {
						rxPtr = &v
					}
				}
				if pkt.Variables[1].Type == gosnmp.Integer {
					if v, valid := scaleHuaweiOpticalDbm(gosnmp.ToBigInt(pkt.Variables[1].Value).Int64()); valid {
						txPtr = &v
					}
				}
				if rxPtr != nil || txPtr != nil {
					return rxPtr, txPtr, true
				}
			}
		}
	}

	// 2. MikroTik (MIKROTIK-MIB mtxrOpticalTable)
	if lt.ddmVendor == "mikrotik" || lt.ddmVendor == "auto" {
		rxOID := fmt.Sprintf(".1.3.6.1.4.1.14988.1.1.19.1.1.10.%d", lt.ifIndex)
		txOID := fmt.Sprintf(".1.3.6.1.4.1.14988.1.1.19.1.1.9.%d", lt.ifIndex)
		if pkt, err := client.Get([]string{rxOID, txOID}); err == nil && len(pkt.Variables) == 2 {
			var rxPtr, txPtr *float64
			if pkt.Variables[0].Type == gosnmp.Integer {
				if v, valid := scaleOpticalDbm(gosnmp.ToBigInt(pkt.Variables[0].Value).Int64()); valid {
					rxPtr = &v
				}
			}
			if pkt.Variables[1].Type == gosnmp.Integer {
				if v, valid := scaleOpticalDbm(gosnmp.ToBigInt(pkt.Variables[1].Value).Int64()); valid {
					txPtr = &v
				}
			}
			if rxPtr != nil || txPtr != nil {
				return rxPtr, txPtr, true
			}
		}
	}

	return nil, nil, false
}

var vsolDbmRe = regexp.MustCompile(`\((-?\d+(?:\.\d+)?)\s*dBm\)`)

// pollOltOnuPON consulta status operacional e potência óptica (Rx/Tx) para OLTs FiberHome, C-Data ou V-SOL.
func pollOltOnuPON(client *gosnmp.GoSNMP, vendor string, onuIndex int) (string, *float64, *float64, bool) {
	if onuIndex <= 0 {
		return "", nil, nil, false
	}
	v := strings.ToLower(strings.TrimSpace(vendor))
	if v == "" || v == "auto" {
		if pkt, err := client.Get([]string{".1.3.6.1.2.1.1.2.0"}); err == nil && pkt != nil && len(pkt.Variables) > 0 {
			sysObj := fmt.Sprint(pkt.Variables[0].Value)
			switch {
			case strings.Contains(sysObj, "1.3.6.1.4.1.17409"):
				v = "cdata"
			case strings.Contains(sysObj, "1.3.6.1.4.1.37950"):
				v = "vsol"
			default:
				v = "fiberhome"
			}
		}
	}

	var statusOID, rxOID, txOID string
	var getOIDs []string
	switch v {
	case "cdata":
		statusOID = fmt.Sprintf(".1.3.6.1.4.1.17409.2.3.4.1.1.8.%d", onuIndex)
		rxOID = fmt.Sprintf(".1.3.6.1.4.1.17409.2.3.4.2.1.4.%d.0.0", onuIndex)
		txOID = fmt.Sprintf(".1.3.6.1.4.1.17409.2.3.4.2.1.5.%d.0.0", onuIndex)
		getOIDs = []string{statusOID, rxOID, txOID}
	case "vsol":
		pon := onuIndex >> 8
		onuID := onuIndex & 0xFF
		statusOID = fmt.Sprintf(".1.3.6.1.4.1.37950.1.1.5.12.1.25.1.4.%d.%d", pon, onuID)
		tempOID := fmt.Sprintf(".1.3.6.1.4.1.37950.1.1.5.12.2.1.8.1.3.%d.%d", pon, onuID)
		txOID = fmt.Sprintf(".1.3.6.1.4.1.37950.1.1.5.12.2.1.8.1.6.%d.%d", pon, onuID)
		rxOID = fmt.Sprintf(".1.3.6.1.4.1.37950.1.1.5.12.2.1.8.1.7.%d.%d", pon, onuID)
		getOIDs = []string{statusOID, rxOID, txOID, tempOID}
	default:
		statusOID = fmt.Sprintf(".1.3.6.1.4.1.5875.800.3.10.1.1.11.%d", onuIndex)
		rxOID = fmt.Sprintf(".1.3.6.1.4.1.5875.800.3.9.3.3.1.6.%d", onuIndex)
		txOID = fmt.Sprintf(".1.3.6.1.4.1.5875.800.3.9.3.3.1.7.%d", onuIndex)
		getOIDs = []string{statusOID, rxOID, txOID}
	}

	pkt, err := client.Get(getOIDs)
	if err != nil || pkt == nil || len(pkt.Variables) == 0 {
		return "", nil, nil, false
	}

	var operStatus string
	if pkt.Variables[0].Type != gosnmp.NoSuchObject && pkt.Variables[0].Type != gosnmp.NoSuchInstance {
		st := gosnmp.ToBigInt(pkt.Variables[0].Value).Int64()
		if st == 1 {
			operStatus = "up"
		} else {
			operStatus = "down"
		}
	}

	parseOpt := func(pdu gosnmp.SnmpPDU) *float64 {
		if pdu.Type == gosnmp.NoSuchObject || pdu.Type == gosnmp.NoSuchInstance {
			return nil
		}
		if pdu.Type == gosnmp.OctetString {
			if b, ok := pdu.Value.([]byte); ok {
				if m := vsolDbmRe.FindStringSubmatch(string(b)); len(m) == 2 {
					if val, err := strconv.ParseFloat(m[1], 64); err == nil && val > -60 && val < 20 {
						return &val
					}
				}
			}
			return nil
		}
		if val, ok := scaleOpticalDbm(gosnmp.ToBigInt(pdu.Value).Int64()); ok {
			return &val
		}
		return nil
	}

	var rxPtr, txPtr *float64
	if len(pkt.Variables) > 1 {
		rxPtr = parseOpt(pkt.Variables[1])
	}
	if len(pkt.Variables) > 2 {
		txPtr = parseOpt(pkt.Variables[2])
	}
	return operStatus, rxPtr, txPtr, (rxPtr != nil || txPtr != nil || operStatus != "")
}
