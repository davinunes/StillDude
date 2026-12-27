package poller

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"text/template"
	"time"

	"github.com/gosnmp/gosnmp"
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

// AlertTplData contém os campos disponíveis nos templates programáveis de alerta.
type AlertTplData struct {
	DeviceName     string
	DeviceIP       string
	DstDeviceName  string
	DstDeviceIP    string
	ProbeName      string
	Status         string
	IsDown         bool
	IsUp           bool
	Emoji          string
	Downtime       string
	NotesList      string
	TechnicalNotes string
	Notes          string
	Message        string
	CableRx        string
	CableTx        string
	LastSignal     string
	Rebooted       bool
	UptimeBefore   string
	UptimeNow      string
}

var alertTplFuncs = template.FuncMap{
	"upper":     strings.ToUpper,
	"lower":     strings.ToLower,
	"trim":      strings.TrimSpace,
	"contains":  strings.Contains,
	"hasPrefix": strings.HasPrefix,
	"hasSuffix": strings.HasSuffix,
	"replace":   strings.ReplaceAll,
	"iif": func(cond bool, a, b any) any {
		if cond {
			return a
		}
		return b
	},
	"default": func(val, fallback string) string {
		if strings.TrimSpace(val) == "" {
			return fallback
		}
		return val
	},
}

func buildAlertTplData(devName, devIP, probeName, status, downtime, notes, msg string, escapeJSON bool, extra ...string) AlertTplData {
	emoji := "🔴🔴"
	isDown := !strings.EqualFold(status, "up")
	if !isDown {
		emoji = "✅🟢"
	}
	if probeName == "" {
		probeName = "ICMP Ping"
	}
	notesList := ""
	if len(extra) > 0 {
		notesList = extra[0]
	}
	dstDevName := ""
	if len(extra) > 1 {
		dstDevName = extra[1]
	}
	dstDevIP := ""
	if len(extra) > 2 {
		dstDevIP = extra[2]
	}
	cableRx, cableTx, lastSignal := "", "", ""
	if len(extra) > 3 {
		cableRx = extra[3]
	}
	if len(extra) > 4 {
		cableTx = extra[4]
	}
	if len(extra) > 5 {
		lastSignal = extra[5]
	}
	rebooted := false
	if len(extra) > 6 {
		rebooted = extra[6] == "1" || strings.EqualFold(extra[6], "true")
	}
	upBefore, upNow := "", ""
	if len(extra) > 7 {
		upBefore = extra[7]
	}
	if len(extra) > 8 {
		upNow = extra[8]
	}
	esc := func(s string) string {
		if escapeJSON {
			return jsonInnerEscape(s)
		}
		return s
	}
	return AlertTplData{
		DeviceName:     esc(devName),
		DeviceIP:       esc(devIP),
		DstDeviceName:  esc(dstDevName),
		DstDeviceIP:    esc(dstDevIP),
		ProbeName:      esc(probeName),
		Status:         esc(strings.ToUpper(status)),
		IsDown:         isDown,
		IsUp:           !isDown,
		Emoji:          esc(emoji),
		Downtime:       esc(downtime),
		NotesList:      esc(notesList),
		TechnicalNotes: esc(notes),
		Notes:          esc(notes),
		Message:        esc(msg),
		CableRx:        esc(cableRx),
		CableTx:        esc(cableTx),
		LastSignal:     esc(lastSignal),
		Rebooted:       rebooted,
		UptimeBefore:   esc(upBefore),
		UptimeNow:      esc(upNow),
	}
}

func renderJSONTemplateFields(body string, data AlertTplData) (string, error) {
	var obj map[string]any
	if err := json.Unmarshal([]byte(body), &obj); err != nil {
		return "", err
	}
	for k, v := range obj {
		s, ok := v.(string)
		if !ok || !strings.Contains(s, "{{") {
			continue
		}
		tpl, err := template.New("alert").Funcs(alertTplFuncs).Parse(s)
		if err != nil {
			return "", err
		}
		var buf bytes.Buffer
		if err := tpl.Execute(&buf, data); err != nil {
			return "", err
		}
		obj[k] = buf.String()
	}
	var out bytes.Buffer
	enc := json.NewEncoder(&out)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(obj); err != nil {
		return "", err
	}
	return strings.TrimRight(out.String(), "\n"), nil
}

// RenderAlertPayloadWithError renderiza o template de alerta e retorna eventual erro de sintaxe/execução.
func RenderAlertPayloadWithError(body, devName, devIP, probeName, status, downtime, notes, msg string, extra ...string) (string, error) {
	trimmed := strings.TrimSpace(body)
	isJSON := strings.HasPrefix(trimmed, "{") || strings.HasPrefix(trimmed, "[")

	tpl, parseErr := template.New("alert").Funcs(alertTplFuncs).Parse(body)
	if parseErr == nil {
		var buf bytes.Buffer
		data := buildAlertTplData(devName, devIP, probeName, status, downtime, notes, msg, isJSON, extra...)
		if execErr := tpl.Execute(&buf, data); execErr == nil {
			return buf.String(), nil
		} else {
			return "", execErr
		}
	}

	if isJSON && strings.HasPrefix(trimmed, "{") {
		rawData := buildAlertTplData(devName, devIP, probeName, status, downtime, notes, msg, false, extra...)
		if rendered, jsonErr := renderJSONTemplateFields(body, rawData); jsonErr == nil {
			return rendered, nil
		} else if json.Valid([]byte(body)) {
			return "", jsonErr
		}
	}
	return "", parseErr
}

// RenderAlertPayload substitui variáveis e executa lógica programável (if/else, iif, etc.) com escape JSON seguro.
func RenderAlertPayload(body, devName, devIP, probeName, status, downtime, notes, msg string, extra ...string) string {
	if out, err := RenderAlertPayloadWithError(body, devName, devIP, probeName, status, downtime, notes, msg, extra...); err == nil {
		return out
	}

	emoji := "🔴🔴"
	if strings.EqualFold(status, "up") {
		emoji = "✅🟢"
	}
	if probeName == "" {
		probeName = "ICMP Ping"
	}
	notesList, dstDevName, dstDevIP := "", "", ""
	if len(extra) > 0 {
		notesList = extra[0]
	}
	if len(extra) > 1 {
		dstDevName = extra[1]
	}
	if len(extra) > 2 {
		dstDevIP = extra[2]
	}

	out := body
	out = strings.ReplaceAll(out, "{{.DeviceName}}", jsonInnerEscape(devName))
	out = strings.ReplaceAll(out, "{{.DeviceIP}}", jsonInnerEscape(devIP))
	out = strings.ReplaceAll(out, "{{.DstDeviceName}}", jsonInnerEscape(dstDevName))
	out = strings.ReplaceAll(out, "{{.DstDeviceIP}}", jsonInnerEscape(dstDevIP))
	out = strings.ReplaceAll(out, "{{.ProbeName}}", jsonInnerEscape(probeName))
	out = strings.ReplaceAll(out, "{{.Status}}", jsonInnerEscape(strings.ToUpper(status)))
	out = strings.ReplaceAll(out, "{{.Emoji}}", jsonInnerEscape(emoji))
	out = strings.ReplaceAll(out, "{{.Downtime}}", jsonInnerEscape(downtime))
	out = strings.ReplaceAll(out, "{{.NotesList}}", jsonInnerEscape(notesList))
	out = strings.ReplaceAll(out, "{{.TechnicalNotes}}", jsonInnerEscape(notes))
	out = strings.ReplaceAll(out, "{{.Notes}}", jsonInnerEscape(notes))
	out = strings.ReplaceAll(out, "{{.Message}}", jsonInnerEscape(msg))
	if len(extra) > 3 {
		out = strings.ReplaceAll(out, "{{.CableRx}}", jsonInnerEscape(extra[3]))
	}
	if len(extra) > 4 {
		out = strings.ReplaceAll(out, "{{.CableTx}}", jsonInnerEscape(extra[4]))
	}
	if len(extra) > 5 {
		out = strings.ReplaceAll(out, "{{.LastSignal}}", jsonInnerEscape(extra[5]))
	}
	if len(extra) > 7 {
		out = strings.ReplaceAll(out, "{{.UptimeBefore}}", jsonInnerEscape(extra[7]))
	}
	if len(extra) > 8 {
		out = strings.ReplaceAll(out, "{{.UptimeNow}}", jsonInnerEscape(extra[8]))
	}
	return out
}

// resolveAlertChannels resolve os IDs de canais ativos que devem disparar para o dispositivo,
// seguindo a precedência: Device (mais específico) -> Mapas (união dos mapas onde o device está) -> Global.
func (m *Manager) resolveAlertChannels(deviceID int64) map[int64]bool {
	allowed := make(map[int64]bool)

	var devMode string
	if err := m.store.Noc.QueryRow(`SELECT COALESCE(NULLIF(alert_mode, ''), 'inherit') FROM devices WHERE id = ?`, deviceID).Scan(&devMode); err != nil {
		return allowed
	}

	switch devMode {
	case "disabled":
		return allowed
	case "custom":
		rows, err := m.store.Noc.Query(`
			SELECT dc.channel_id
			FROM device_alert_channels dc
			JOIN notification_channels nc ON nc.id = dc.channel_id
			WHERE dc.device_id = ? AND nc.enabled = 1`, deviceID)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var cid int64
				if rows.Scan(&cid) == nil {
					allowed[cid] = true
				}
			}
		}
		return allowed
	}

	// devMode == "inherit": verifica os mapas onde o device aparece (devices são globais).
	type mapMode struct {
		id   int64
		mode string
	}
	var devMaps []mapMode
	if mRows, err := m.store.Noc.Query(`
		SELECT DISTINCT m.id, COALESCE(NULLIF(m.alert_mode, ''), 'inherit')
		FROM map_nodes mn
		JOIN maps m ON m.id = mn.map_id
		WHERE mn.device_id = ?`, deviceID); err == nil {
		for mRows.Next() {
			var mm mapMode
			if mRows.Scan(&mm.id, &mm.mode) == nil {
				devMaps = append(devMaps, mm)
			}
		}
		_ = mRows.Close()
	}

	addGlobal := func() {
		gRows, err := m.store.Noc.Query(`SELECT id FROM notification_channels WHERE enabled = 1 AND COALESCE(is_global, 1) = 1`)
		if err == nil {
			defer gRows.Close()
			for gRows.Next() {
				var cid int64
				if gRows.Scan(&cid) == nil {
					allowed[cid] = true
				}
			}
		}
	}

	if len(devMaps) == 0 {
		addGlobal()
		return allowed
	}

	needGlobal := false
	for _, mm := range devMaps {
		switch mm.mode {
		case "disabled":
			// Desativado neste mapa; outro mapa ativo ainda pode acionar o device.
		case "custom":
			cRows, err := m.store.Noc.Query(`
				SELECT mc.channel_id
				FROM map_alert_channels mc
				JOIN notification_channels nc ON nc.id = mc.channel_id
				WHERE mc.map_id = ? AND nc.enabled = 1`, mm.id)
			if err == nil {
				for cRows.Next() {
					var cid int64
					if cRows.Scan(&cid) == nil {
						allowed[cid] = true
					}
				}
				_ = cRows.Close()
			}
		default: // "inherit"
			needGlobal = true
		}
	}
	if needGlobal {
		addGlobal()
	}
	return allowed
}

// resolveAlertDelayS retorna o retardo em segundos na ordem do mais específico:
// Serviço/Probe (>= 0) -> Device (>= 0) -> Global (>= 0). Retorna 0 se imediato.
func (m *Manager) resolveAlertDelayS(deviceID, dpID int64) int {
	if dpID > 0 {
		var pDelay int
		if err := m.store.Noc.QueryRow(`SELECT COALESCE(alert_delay_s, -1) FROM device_probes WHERE id = ?`, dpID).Scan(&pDelay); err == nil && pDelay >= 0 {
			return pDelay
		}
	}
	if deviceID > 0 {
		var dDelay int
		if err := m.store.Noc.QueryRow(`SELECT COALESCE(alert_delay_s, -1) FROM devices WHERE id = ?`, deviceID).Scan(&dDelay); err == nil && dDelay >= 0 {
			return dDelay
		}
	}
	var raw string
	if err := m.store.Noc.QueryRow(`SELECT value FROM app_settings WHERE key = 'alert_delay_s'`).Scan(&raw); err == nil {
		if v, perr := strconv.Atoi(strings.TrimSpace(raw)); perr == nil && v >= 0 {
			return v
		}
	}
	return 0
}

func (m *Manager) scheduleDownAlert(key string, delayS int, pa *pendingAlert, onDispatch func()) {
	if delayS <= 0 {
		m.alertMu.Lock()
		delete(m.pendingAlerts, key)
		m.alertMu.Unlock()
		onDispatch()
		return
	}
	m.alertMu.Lock()
	if _, exists := m.pendingAlerts[key]; !exists {
		pa.key = key
		pa.dueAt = time.Now().Add(time.Duration(delayS) * time.Second)
		pa.onDispatch = onDispatch
		m.pendingAlerts[key] = pa
	}
	m.alertMu.Unlock()
}

func (m *Manager) cancelPendingAlert(key string) bool {
	m.alertMu.Lock()
	_, existed := m.pendingAlerts[key]
	if existed {
		delete(m.pendingAlerts, key)
	}
	m.alertMu.Unlock()
	return existed
}

func (m *Manager) flushPendingAlerts() {
	now := time.Now()
	var ready []*pendingAlert
	m.alertMu.Lock()
	for k, pa := range m.pendingAlerts {
		if !now.Before(pa.dueAt) {
			ready = append(ready, pa)
			delete(m.pendingAlerts, k)
		}
	}
	m.alertMu.Unlock()
	for _, pa := range ready {
		if pa.onDispatch != nil {
			pa.onDispatch()
		}
	}
}

func (m *Manager) lookupCableSignal(cableID int64) (string, string, string) {
	if cableID <= 0 {
		return "", "", ""
	}
	var rx, tx sql.NullFloat64
	if err := m.store.Noc.QueryRow(`SELECT rx_dbm, tx_dbm FROM cables WHERE id = ?`, cableID).Scan(&rx, &tx); err != nil {
		return "", "", ""
	}
	var rxStr, txStr string
	var parts []string
	if rx.Valid {
		rxStr = fmt.Sprintf("%.2f dBm", rx.Float64)
		parts = append(parts, "Rx: "+rxStr)
	}
	if tx.Valid {
		txStr = fmt.Sprintf("%.2f dBm", tx.Float64)
		parts = append(parts, "Tx: "+txStr)
	}
	return rxStr, txStr, strings.Join(parts, " | ")
}

func (m *Manager) recordPreOutageUptime(deviceID int64) {
	var upS int64
	if err := m.store.Noc.QueryRow(`SELECT COALESCE(uptime_s, 0) FROM devices WHERE id = ?`, deviceID).Scan(&upS); err == nil && upS > 0 {
		m.alertMu.Lock()
		if _, exists := m.devPreOutageUptime[deviceID]; !exists {
			m.devPreOutageUptime[deviceID] = upS
		}
		m.alertMu.Unlock()
	}
}

func (m *Manager) checkDeviceRebootOnRecovery(deviceID int64) (bool, string, string) {
	m.alertMu.Lock()
	upBefore, hasCached := m.devPreOutageUptime[deviceID]
	delete(m.devPreOutageUptime, deviceID)
	m.alertMu.Unlock()

	var dbUp int64
	var ip, ver string
	var commEnc []byte
	var port int
	var hasSNMP int
	err := m.store.Noc.QueryRow(`
		SELECT COALESCE(d.uptime_s, 0), d.primary_ip,
		       CASE WHEN d.snmp_profile_id IS NOT NULL THEN 1 ELSE 0 END,
		       COALESCE(sp.version, 'v2c'), sp.community_enc, COALESCE(sp.port, 161)
		FROM devices d
		LEFT JOIN snmp_profiles sp ON sp.id = d.snmp_profile_id
		WHERE d.id = ?`, deviceID).Scan(&dbUp, &ip, &hasSNMP, &ver, &commEnc, &port)
	if err != nil {
		return false, "", ""
	}
	if !hasCached {
		upBefore = dbUp
	}

	var upNow int64 = -1
	if hasSNMP == 1 && ip != "" {
		comm := "public"
		if len(commEnc) > 0 && m.cipher != nil {
			if dec, derr := m.cipher.Decrypt(commEnc); derr == nil && len(dec) > 0 {
				comm = string(dec)
			}
		}
		sVer := gosnmp.Version2c
		if strings.EqualFold(ver, "v1") {
			sVer = gosnmp.Version1
		}
		if port <= 0 {
			port = 161
		}
		client := &gosnmp.GoSNMP{
			Target:    ip,
			Port:      uint16(port),
			Community: comm,
			Version:   sVer,
			Timeout:   1200 * time.Millisecond,
			Retries:   0,
		}
		if client.Connect() == nil {
			if pkt, gErr := client.Get([]string{".1.3.6.1.2.1.1.3.0"}); gErr == nil && pkt != nil && len(pkt.Variables) > 0 {
				v := pkt.Variables[0]
				if v.Type != gosnmp.NoSuchObject && v.Type != gosnmp.NoSuchInstance && v.Type != gosnmp.Null {
					ticks := gosnmp.ToBigInt(v.Value).Int64()
					if ticks >= 0 {
						upNow = ticks / 100
						_, _ = m.store.Noc.Exec(`UPDATE devices SET uptime_s = ? WHERE id = ?`, upNow, deviceID)
					}
				}
			}
			_ = client.Conn.Close()
		}
	}

	upBeforeStr := ""
	if upBefore > 0 {
		upBeforeStr = formatDurationS(upBefore)
	}
	upNowStr := ""
	if upNow >= 0 {
		upNowStr = formatDurationS(upNow)
	}
	rebooted := upBefore > 0 && upNow >= 0 && upNow < upBefore
	return rebooted, upBeforeStr, upNowStr
}

func (m *Manager) notifyAlert(deviceID int64, probeName, status, downtime, msg string) {
	m.dispatchAlert(deviceID, 0, 0, probeName, status, downtime, msg, false, "", "")
}

func (m *Manager) notifyDeviceUpAlert(deviceID int64, probeName, downtime, msg string, rebooted bool, upBefore, upNow string) {
	m.dispatchAlert(deviceID, 0, 0, probeName, "up", downtime, msg, rebooted, upBefore, upNow)
}

func (m *Manager) notifyLinkAlert(masterDeviceID, slaveDeviceID, cableID int64, probeName, status, downtime, msg string) {
	m.dispatchAlert(masterDeviceID, slaveDeviceID, cableID, probeName, status, downtime, msg, false, "", "")
}

func (m *Manager) dispatchAlert(deviceID, dstDeviceID, cableID int64, probeName, status, downtime, msg string, rebooted bool, upBefore, upNow string) {
	var devName, devIP, notes string
	if err := m.store.Noc.QueryRow(`SELECT name, primary_ip, notes FROM devices WHERE id = ?`, deviceID).Scan(&devName, &devIP, &notes); err != nil {
		return
	}
	var dstDevName, dstDevIP string
	if dstDeviceID > 0 {
		_ = m.store.Noc.QueryRow(`SELECT name, primary_ip FROM devices WHERE id = ?`, dstDeviceID).Scan(&dstDevName, &dstDevIP)
	}

	allowed := m.resolveAlertChannels(deviceID)
	if len(allowed) == 0 {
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
		if !allowed[id] {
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

	var notesList string
	noteEntityQuery := `SELECT content FROM notes WHERE entity_type = 'device' AND entity_id = ? ORDER BY created_at DESC, id DESC LIMIT 10`
	noteEntityID := deviceID
	if cableID > 0 {
		noteEntityQuery = `SELECT content FROM notes WHERE entity_type IN ('link', 'cable') AND entity_id = ? ORDER BY created_at DESC, id DESC LIMIT 10`
		noteEntityID = cableID
	}
	if nRows, nerr := m.store.Noc.Query(noteEntityQuery, noteEntityID); nerr == nil {
		var items []string
		for nRows.Next() {
			var c string
			if nRows.Scan(&c) == nil && strings.TrimSpace(c) != "" {
				items = append(items, "• "+strings.TrimSpace(c))
			}
		}
		_ = nRows.Close()
		notesList = strings.Join(items, "\n")
	}

	cableRx, cableTx, lastSignal := m.lookupCableSignal(cableID)
	rebootStr := "false"
	if rebooted {
		rebootStr = "true"
	}

	go func() {
		client := &http.Client{Timeout: 6 * time.Second}
		for _, ch := range list {
			payload := RenderAlertPayload(ch.body, devName, devIP, probeName, status, downtime, notes, msg, notesList, dstDevName, dstDevIP, cableRx, cableTx, lastSignal, rebootStr, upBefore, upNow)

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
