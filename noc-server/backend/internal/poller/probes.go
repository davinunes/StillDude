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
	lastCheck     int64
}

func (m *Manager) pollProbes(ctx context.Context) {
	rows, err := m.store.Noc.Query(`
		SELECT dp.id, dp.device_id, d.primary_ip, p.name, p.probe_type, p.config_json,
		       COALESCE(NULLIF(dp.interval_s, 0), p.interval_s, 15),
		       COALESCE(NULLIF(dp.fail_threshold, 0), 3),
		       dp.fail_streak, dp.last_check_at
		FROM device_probes dp
		JOIN devices d ON d.id = dp.device_id
		JOIN probes p ON p.id = dp.probe_id
		WHERE dp.enabled = 1 AND d.enabled = 1 AND d.primary_ip != '' AND d.primary_ip != '0.0.0.0'`)
	if err != nil {
		return
	}
	defer rows.Close()

	now := time.Now().Unix()
	var jobs []probeJob
	for rows.Next() {
		var j probeJob
		if rows.Scan(&j.dpID, &j.deviceID, &j.ip, &j.probeName, &j.probeType, &j.cfgJSON, &j.intervalS, &j.failThreshold, &j.failStreak, &j.lastCheck) != nil {
			continue
		}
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
				ok, val, errMsg := runSingleProbe(ctx, j.ip, j.probeType, j.cfgJSON)
				ts := time.Now().Unix()
				if ok {
					wasAlerted := j.failStreak >= j.failThreshold
					_, _ = m.store.Noc.Exec(
						`UPDATE device_probes SET status = 'up', last_value = ?, last_error = '', fail_streak = 0, last_check_at = ? WHERE id = ?`,
						val, ts, j.dpID,
					)
					if wasAlerted {
						m.notifyAlert(j.deviceID, j.probeName, "up", "", fmt.Sprintf("Serviço %s voltou a responder (%s)", j.probeName, val))
					}
				} else {
					newStreak := j.failStreak + 1
					_, _ = m.store.Noc.Exec(
						`UPDATE device_probes SET status = 'down', last_value = '', last_error = ?, fail_streak = ?, last_check_at = ? WHERE id = ?`,
						errMsg, newStreak, ts, j.dpID,
					)
					if newStreak == j.failThreshold {
						m.notifyAlert(j.deviceID, j.probeName, "down", "", fmt.Sprintf("Serviço %s falhou %dx seguidas: %s", j.probeName, j.failThreshold, errMsg))
					}
				}
			}
		}()
	}
	wg.Wait()
}

func runSingleProbe(ctx context.Context, ip, probeType, cfgJSON string) (bool, string, string) {
	var cfg struct {
		Port         int    `json:"port"`
		TimeoutMs    int    `json:"timeout_ms"`
		Path         string `json:"path"`
		ExpectedCode int    `json:"expected_code"`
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

	default:
		return false, "", "Tipo de probe não suportado"
	}
}
