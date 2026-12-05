package poller

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"
)

func jsonInnerEscape(s string) string {
	b, err := json.Marshal(s)
	if err != nil || len(b) < 2 {
		return s
	}
	return string(b[1 : len(b)-1])
}

func formatDurationS(sec int64) string {
	if sec <= 0 {
		return "0s"
	}
	d := sec / 86400
	h := (sec % 86400) / 3600
	m := (sec % 3600) / 60
	s := sec % 60
	if d > 0 {
		return fmt.Sprintf("%dd %dh %dm", d, h, m)
	}
	if h > 0 {
		return fmt.Sprintf("%dh %dm %ds", h, m, s)
	}
	if m > 0 {
		return fmt.Sprintf("%dm %ds", m, s)
	}
	return fmt.Sprintf("%ds", s)
}

// RenderAlertPayload substitui variáveis de template com escape JSON seguro.
func RenderAlertPayload(body, devName, devIP, probeName, status, downtime, notes, msg string) string {
	emoji := "🔴🔴"
	if strings.EqualFold(status, "up") {
		emoji = "✅🟢"
	}
	if probeName == "" {
		probeName = "ICMP Ping"
	}
	out := body
	out = strings.ReplaceAll(out, "{{.DeviceName}}", jsonInnerEscape(devName))
	out = strings.ReplaceAll(out, "{{.DeviceIP}}", jsonInnerEscape(devIP))
	out = strings.ReplaceAll(out, "{{.ProbeName}}", jsonInnerEscape(probeName))
	out = strings.ReplaceAll(out, "{{.Status}}", jsonInnerEscape(strings.ToUpper(status)))
	out = strings.ReplaceAll(out, "{{.Emoji}}", jsonInnerEscape(emoji))
	out = strings.ReplaceAll(out, "{{.Downtime}}", jsonInnerEscape(downtime))
	out = strings.ReplaceAll(out, "{{.Notes}}", jsonInnerEscape(notes))
	out = strings.ReplaceAll(out, "{{.Message}}", jsonInnerEscape(msg))
	return out
}

func (m *Manager) notifyAlert(deviceID int64, probeName, status, downtime, msg string) {
	var devName, devIP, notes string
	if err := m.store.Noc.QueryRow(`SELECT name, primary_ip, notes FROM devices WHERE id = ?`, deviceID).Scan(&devName, &devIP, &notes); err != nil {
		return
	}

	rows, err := m.store.Noc.Query(`SELECT id, channel_type, url_enc, method, body_template FROM notification_channels WHERE enabled = 1`)
	if err != nil {
		return
	}
	defer rows.Close()

	type chanCfg struct {
		cType, url, method, body string
	}
	var list []chanCfg
	for rows.Next() {
		var id int64
		var cType, method, body string
		var urlEnc []byte
		if rows.Scan(&id, &cType, &urlEnc, &method, &body) != nil {
			continue
		}
		dec, derr := m.cipher.Decrypt(urlEnc)
		if derr != nil || len(dec) == 0 {
			continue
		}
		list = append(list, chanCfg{cType: cType, url: string(dec), method: method, body: body})
	}

	if len(list) == 0 {
		return
	}

	go func() {
		client := &http.Client{Timeout: 6 * time.Second}
		for _, ch := range list {
			payload := RenderAlertPayload(ch.body, devName, devIP, probeName, status, downtime, notes, msg)

			method := ch.method
			if method == "" {
				method = "POST"
			}
			req, err := http.NewRequest(method, ch.url, bytes.NewBufferString(payload))
			if err != nil {
				continue
			}
			req.Header.Set("Content-Type", "application/json")
			resp, err := client.Do(req)
			if err != nil {
				log.Printf("[ALERTER] erro ao enviar webhook (%s): %v", ch.cType, err)
				continue
			}
			_ = resp.Body.Close()
		}
	}()
}
