package poller

import (
	"context"
	"log"
	"time"
)

func (m *Manager) runCompactionLoop(ctx context.Context) {
	ticker := time.NewTicker(15 * time.Minute)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			m.compactMetrics()
		}
	}
}

// compactMetrics executa a compactação hierárquica (Raw 48h -> 10m -> 2h -> 1d).
func (m *Manager) compactMetrics() {
	now := time.Now().Unix()
	rawCutoff := now - 48*3600
	m10Cutoff := now - 30*86400
	h2Cutoff := now - 180*86400

	tx, err := m.store.Metrics.Begin()
	if err != nil {
		return
	}
	defer tx.Rollback()

	// 1. Raw (>48h) -> 10m (600s)
	_, err = tx.Exec(`
		INSERT OR REPLACE INTO metrics_10m (source_type, source_id, ts, val_avg, val_min, val_max)
		SELECT source_type, source_id, (ts / 600) * 600 AS bucket, AVG(val), MIN(val), MAX(val)
		FROM metrics_raw
		WHERE ts < ?
		GROUP BY source_type, source_id, bucket`, rawCutoff)
	if err == nil {
		_, _ = tx.Exec(`DELETE FROM metrics_raw WHERE ts < ?`, rawCutoff)
	}

	// 2. 10m (>30d) -> 2h (7200s)
	_, err = tx.Exec(`
		INSERT OR REPLACE INTO metrics_2h (source_type, source_id, ts, val_avg, val_min, val_max)
		SELECT source_type, source_id, (ts / 7200) * 7200 AS bucket, AVG(val_avg), MIN(val_min), MAX(val_max)
		FROM metrics_10m
		WHERE ts < ?
		GROUP BY source_type, source_id, bucket`, m10Cutoff)
	if err == nil {
		_, _ = tx.Exec(`DELETE FROM metrics_10m WHERE ts < ?`, m10Cutoff)
	}

	// 3. 2h (>180d) -> 1d (86400s)
	_, err = tx.Exec(`
		INSERT OR REPLACE INTO metrics_1d (source_type, source_id, ts, val_avg, val_min, val_max)
		SELECT source_type, source_id, (ts / 86400) * 86400 AS bucket, AVG(val_avg), MIN(val_min), MAX(val_max)
		FROM metrics_2h
		WHERE ts < ?
		GROUP BY source_type, source_id, bucket`, h2Cutoff)
	if err == nil {
		_, _ = tx.Exec(`DELETE FROM metrics_2h WHERE ts < ?`, h2Cutoff)
	}

	if err := tx.Commit(); err != nil {
		log.Printf("[COMPACTOR] erro ao compactar métricas: %v", err)
	}
}
