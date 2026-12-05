package poller

import (
	"bytes"
	"log"
	"net/http"
	"strings"
	"time"
)

func (m *Manager) notifyTransition(deviceID int64, prevStatus, newStatus string) {
	if prevStatus == newStatus || (prevStatus == "unknown" && newStatus == "up") {
		return
	}

	var devName, devIP string
	if err := m.store.Noc.QueryRow(`SELECT name, primary_ip FROM devices WHERE id = ?`, deviceID).Scan(&devName, &devIP); err != nil {
		return
	}

	msg := "Equipamento voltou a responder (UP)"
	if newStatus == "down" {
		msg = "ALERTA: Equipamento inacessível (DOWN)"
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
			payload := ch.body
			payload = strings.ReplaceAll(payload, "{{.DeviceName}}", devName)
			payload = strings.ReplaceAll(payload, "{{.DeviceIP}}", devIP)
			payload = strings.ReplaceAll(payload, "{{.Status}}", strings.ToUpper(newStatus))
			payload = strings.ReplaceAll(payload, "{{.Message}}", msg)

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
