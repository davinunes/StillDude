package importer

import (
	"database/sql"
	"fmt"
	"regexp"
	"strings"
	"time"

	_ "modernc.org/sqlite"

	"noc-server/internal/db"
	"noc-server/internal/vault"
)

const (
	dudeTypeNote       uint32 = 9
	dudeTypeMap        uint32 = 10
	dudeTypeProbe      uint32 = 13
	dudeTypeDevice     uint32 = 15
	dudeTypeService    uint32 = 17
	dudeTypeNotif      uint32 = 24
	dudeTypeLink       uint32 = 31
	dudeTypeDataSource uint32 = 41
	dudeTypeSnmpProf   uint32 = 58
	dudeTypeMapElement uint32 = 74

	// Tags comuns M2
	tagID   uint32 = 0xfe0001
	tagName uint32 = 0xfe0010

	// Tags Device (Type 15)
	tagDevAddrs       uint32 = 0x101f40
	tagDevUsername    uint32 = 0x101f46
	tagDevPassword    uint32 = 0x101f47
	tagDevSnmpProfile uint32 = 0x101f4e
	tagDevCustom1     uint32 = 0x101f58
	tagDevCustom2     uint32 = 0x101f59
	tagDevCustom3     uint32 = 0x101f5a

	// Tags Note (Type 9)
	tagNoteParentID  uint32 = 0x105208
	tagNoteCreatedAt uint32 = 0x105209

	// Tags Service (Type 17)
	tagSvcDeviceID uint32 = 0x102ee1
	tagSvcProbeID  uint32 = 0x102ee3

	// Tags SnmpProfile (Type 58)
	tagSnmpVer       uint32 = 0x113c68
	tagSnmpCommunity uint32 = 0x113c69
	tagSnmpPort      uint32 = 0x113c6a

	// Tags MapElement (Type 74)
	tagElemMapID    uint32 = 0x105dc0
	tagElemItemID   uint32 = 0x105dc4
	tagElemX        uint32 = 0x105dc5
	tagElemY        uint32 = 0x105dc6
	tagElemItemType uint32 = 0x105dc7
	tagElemFirstID  uint32 = 0x105ddb
	tagElemSecondID uint32 = 0x105ddc
	tagElemLinkID   uint32 = 0x105ddd

	// Tags Link (Type 31)
	tagLinkMasterDev uint32 = 0x1055f1
	tagLinkMasterIf  uint32 = 0x1055f2
	tagLinkSpeed     uint32 = 0x1055f3
	tagLinkMapID     uint32 = 0x1055f4
	tagLinkTxDataID  uint32 = 0x1055f8

	// Tags Probe (Type 13) e Notification (Type 24)
	tagProbeKind    uint32 = 0x1036b0
	tagProbePort    uint32 = 0x1036b2
	tagProbeTimeout uint32 = 0x1036b6

	tagNotifKind uint32 = 0x103e81
	tagNotifCmd  uint32 = 0x103e83
)

// ImportSummary resume o resultado da importação do dude.db.
type ImportSummary struct {
	SnmpProfiles int `json:"snmp_profiles"`
	Maps         int `json:"maps"`
	DevicesNew   int `json:"devices_new"`
	DevicesReuse int `json:"devices_reused"`
	Nodes         int `json:"nodes"`
	Links         int `json:"links"`
	Probes        int `json:"probes"`
	Services      int `json:"services"`
	Notifications int `json:"notifications"`
	Notes         int `json:"notes"`
	ParseErrors   int `json:"parse_errors"`
}

var (
	ifNameCleanRegex = regexp.MustCompile(`^!?\s*(.+?)\s*(?:\(\d+\))?\s+@\s+.*$`)
	tgKeyRegex       = regexp.MustCompile(`:local\s+key\s+"([^"]+)"`)
	tgChatRegex      = regexp.MustCompile(`:local\s+chat\s+"([^"]+)"`)
	httpUrlRegex     = regexp.MustCompile(`https?://[^\s"'\)]+`)
)

// ImportDudeDB lê um arquivo dude.db (read-only) e importa perfis SNMP, dispositivos
// (deduplicados por IP), mapas, nós e links para o noc.db.
func ImportDudeDB(dudeDBPath string, store *db.Store, cipher *vault.Cipher) (*ImportSummary, error) {
	dsn := fmt.Sprintf("file:%s?mode=ro", dudeDBPath)
	srcDB, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("erro ao abrir dude.db: %w", err)
	}
	defer srcDB.Close()

	rows, err := srcDB.Query(`SELECT id, obj FROM objs`)
	if err != nil {
		return nil, fmt.Errorf("erro ao consultar tabela objs do dude.db: %w", err)
	}
	defer rows.Close()

	summary := &ImportSummary{}

	snmpProfiles := make(map[uint32]*M2Object)
	maps := make(map[uint32]*M2Object)
	devices := make(map[uint32]*M2Object)
	mapElements := make(map[uint32]*M2Object)
	links := make(map[uint32]*M2Object)
	dataSources := make(map[uint32]*M2Object)
	dudeProbes := make(map[uint32]*M2Object)
	dudeServices := make(map[uint32]*M2Object)
	dudeNotifs := make(map[uint32]*M2Object)
	dudeNotes := make(map[uint32]*M2Object)
	otherObjects := make(map[uint32]*M2Object)

	for rows.Next() {
		var id uint32
		var blob []byte
		if err := rows.Scan(&id, &blob); err != nil {
			continue
		}
		m2, err := ParseM2(blob)
		if err != nil {
			summary.ParseErrors++
			continue
		}
		switch m2.TypeID {
		case dudeTypeSnmpProf:
			snmpProfiles[id] = m2
		case dudeTypeMap:
			maps[id] = m2
		case dudeTypeDevice:
			devices[id] = m2
		case dudeTypeMapElement:
			mapElements[id] = m2
		case dudeTypeLink:
			links[id] = m2
		case dudeTypeDataSource:
			dataSources[id] = m2
		case dudeTypeProbe:
			dudeProbes[id] = m2
		case dudeTypeService:
			dudeServices[id] = m2
		case dudeTypeNotif:
			dudeNotifs[id] = m2
		case dudeTypeNote:
			dudeNotes[id] = m2
		default:
			otherObjects[id] = m2
		}
	}

	now := time.Now().Unix()

	tx, err := store.Noc.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	// 1. Perfis SNMP
	snmpIDMap := make(map[uint32]int64)
	for legacyID, obj := range snmpProfiles {
		name := strings.TrimSpace(obj.Str(tagName))
		if name == "" {
			name = fmt.Sprintf("dude-snmp-%d", legacyID)
		}
		verCode, _ := obj.U32(tagSnmpVer)
		ver := "v2c"
		if verCode == 0 {
			ver = "v1"
		} else if verCode == 3 {
			ver = "v3"
		}
		port, ok := obj.U32(tagSnmpPort)
		if !ok || port == 0 {
			port = 161
		}
		comm := obj.Str(tagSnmpCommunity)
		commEnc, _ := cipher.Encrypt([]byte(comm))

		var newID int64
		err := tx.QueryRow(`SELECT id FROM snmp_profiles WHERE name = ?`, name).Scan(&newID)
		if err != nil {
			res, err := tx.Exec(
				`INSERT INTO snmp_profiles (name, version, port, community_enc, legacy_dude_id) VALUES (?, ?, ?, ?, ?)`,
				name, ver, port, commEnc, legacyID,
			)
			if err == nil {
				newID, _ = res.LastInsertId()
				summary.SnmpProfiles++
			}
		}
		if newID > 0 {
			snmpIDMap[legacyID] = newID
		}
	}

	// 2. Mapas (reutiliza caso já importado pelo legacy_dude_id)
	mapIDMap := make(map[uint32]int64)
	for legacyID, obj := range maps {
		name := strings.TrimSpace(obj.Str(tagName))
		if name == "" {
			name = fmt.Sprintf("Mapa %d", legacyID)
		}
		var existingMapID int64
		if err := tx.QueryRow(`SELECT id FROM maps WHERE legacy_dude_id = ?`, legacyID).Scan(&existingMapID); err == nil {
			mapIDMap[legacyID] = existingMapID
			continue
		}
		res, err := tx.Exec(
			`INSERT INTO maps (name, description, legacy_dude_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
			name, "Importado do The Dude", legacyID, now, now,
		)
		if err == nil {
			id, _ := res.LastInsertId()
			mapIDMap[legacyID] = id
			summary.Maps++
		}
	}

	// 3. Dispositivos Globais (Deduplicação automática por primary_ip!)
	ipToDeviceID := make(map[string]int64)
	dudeDevToNewID := make(map[uint32]int64)

	// Carregar IPs já existentes no noc.db
	existingRows, err := tx.Query(`SELECT id, primary_ip FROM devices`)
	if err == nil {
		for existingRows.Next() {
			var did int64
			var dip string
			if err := existingRows.Scan(&did, &dip); err == nil {
				ipToDeviceID[dip] = did
			}
		}
		existingRows.Close()
	}

	for legacyID, obj := range devices {
		name := strings.TrimSpace(obj.Str(tagName))
		if name == "" {
			name = fmt.Sprintf("Device-%d", legacyID)
		}
		addrs := obj.U32Arr(tagDevAddrs)
		primaryIP := "0.0.0.0"
		if len(addrs) > 0 {
			primaryIP = Uint32ToIPv4(addrs[0])
		}

		customNotes := buildDeviceCustomFieldsNote(obj)
		if primaryIP != "0.0.0.0" {
			if existingID, found := ipToDeviceID[primaryIP]; found {
				dudeDevToNewID[legacyID] = existingID
				if customNotes != "" {
					var curNotes string
					if tx.QueryRow(`SELECT COALESCE(notes, '') FROM devices WHERE id = ?`, existingID).Scan(&curNotes) == nil {
						if !strings.Contains(curNotes, customNotes) {
							merged := customNotes
							if strings.TrimSpace(curNotes) != "" {
								merged = strings.TrimSpace(curNotes) + "\n" + customNotes
							}
							_, _ = tx.Exec(`UPDATE devices SET notes = ?, updated_at = ? WHERE id = ?`, merged, now, existingID)
						}
					}
				}
				summary.DevicesReuse++
				continue
			}
		}

		var snmpProfileID *int64
		if profLegacy, ok := obj.U32(tagDevSnmpProfile); ok {
			if mapped, exists := snmpIDMap[profLegacy]; exists {
				v := mapped
				snmpProfileID = &v
			}
		}

		devType := guessDeviceType(name)
		res, err := tx.Exec(`
			INSERT INTO devices (name, primary_ip, device_type, notes, snmp_profile_id, legacy_dude_id, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			name, primaryIP, devType, customNotes, snmpProfileID, legacyID, now, now,
		)
		if err != nil {
			continue
		}
		newDevID, _ := res.LastInsertId()
		if primaryIP != "0.0.0.0" {
			ipToDeviceID[primaryIP] = newDevID
		}
		dudeDevToNewID[legacyID] = newDevID
		summary.DevicesNew++

		// Salvar credenciais do cofre se presentes no dispositivo do Dude
		user := obj.Str(tagDevUsername)
		pass := obj.Str(tagDevPassword)
		if user != "" || pass != "" {
			passEnc, _ := cipher.Encrypt([]byte(pass))
			_, _ = tx.Exec(
				`INSERT OR IGNORE INTO device_credentials (device_id, username, password_enc, updated_at) VALUES (?, ?, ?, ?)`,
				newDevID, user, passEnc, now,
			)
		}
	}

	// 4. Nós no Mapa (Type 74): Devices (Type 15), Nuvens/Submapas (Type 10) e Estáticos (0xffffffff sem endpoints)
	elemToNodeID := make(map[uint32]int64)
	for elemID, elem := range mapElements {
		dudeMapID, _ := elem.U32(tagElemMapID)
		newMapID, okMap := mapIDMap[dudeMapID]
		if !okMap {
			continue
		}

		dudeItemID, okItem := elem.U32(tagElemItemID)
		x, _ := elem.I32(tagElemX)
		y, _ := elem.I32(tagElemY)

		// 4a. Dispositivo normal
		if newDevID, okDev := dudeDevToNewID[dudeItemID]; okDev {
			res, err := tx.Exec(
				`INSERT OR IGNORE INTO map_nodes (map_id, node_kind, device_id, x, y) VALUES (?, 'device', ?, ?, ?)`,
				newMapID, newDevID, float64(x), float64(y),
			)
			if err == nil {
				nodeID, _ := res.LastInsertId()
				if nodeID == 0 {
					_ = tx.QueryRow(`SELECT id FROM map_nodes WHERE map_id = ? AND device_id = ?`, newMapID, newDevID).Scan(&nodeID)
				} else {
					summary.Nodes++
				}
				if nodeID > 0 {
					elemToNodeID[elemID] = nodeID
				}
			}
			continue
		}

		// 4b. Atalho para outro Mapa (Nuvem / Submap)
		if targetMapID, okTarget := mapIDMap[dudeItemID]; okTarget {
			label := strings.TrimSpace(elem.Str(tagName))
			var existingID int64
			if err := tx.QueryRow(`SELECT id FROM map_nodes WHERE map_id = ? AND node_kind = 'submap' AND target_map_id = ? AND ABS(x - ?) < 1 AND ABS(y - ?) < 1`, newMapID, targetMapID, float64(x), float64(y)).Scan(&existingID); err == nil && existingID > 0 {
				elemToNodeID[elemID] = existingID
				continue
			}
			res, err := tx.Exec(
				`INSERT INTO map_nodes (map_id, node_kind, target_map_id, x, y, custom_label) VALUES (?, 'submap', ?, ?, ?, ?)`,
				newMapID, targetMapID, float64(x), float64(y), label,
			)
			if err == nil {
				if nodeID, _ := res.LastInsertId(); nodeID > 0 {
					elemToNodeID[elemID] = nodeID
					summary.Nodes++
				}
			}
			continue
		}

		// 4c. Elemento Estático (0xffffffff sem endpoints de link)
		if okItem && dudeItemID == 0xffffffff {
			firstID, okFirst := elem.U32(tagElemFirstID)
			secondID, okSecond := elem.U32(tagElemSecondID)
			if (!okFirst || firstID == 0xffffffff) && (!okSecond || secondID == 0xffffffff) {
				label := strings.TrimSpace(elem.Str(tagName))
				if label == "" {
					label = "Static"
				}
				var existingID int64
				if err := tx.QueryRow(`SELECT id FROM map_nodes WHERE map_id = ? AND node_kind = 'static' AND custom_label = ? AND ABS(x - ?) < 1 AND ABS(y - ?) < 1`, newMapID, label, float64(x), float64(y)).Scan(&existingID); err == nil && existingID > 0 {
					elemToNodeID[elemID] = existingID
					continue
				}
				res, err := tx.Exec(
					`INSERT INTO map_nodes (map_id, node_kind, x, y, custom_label) VALUES (?, 'static', ?, ?, ?)`,
					newMapID, float64(x), float64(y), label,
				)
				if err == nil {
					if nodeID, _ := res.LastInsertId(); nodeID > 0 {
						elemToNodeID[elemID] = nodeID
						summary.Nodes++
					}
				}
			}
			continue
		}

		// 4d. Elementos Network / Subnets / Outros objetos no mapa
		if targetObj, okOther := otherObjects[dudeItemID]; okOther {
			firstID, okFirst := elem.U32(tagElemFirstID)
			secondID, okSecond := elem.U32(tagElemSecondID)
			if (!okFirst || firstID == 0xffffffff) && (!okSecond || secondID == 0xffffffff) {
				label := strings.TrimSpace(targetObj.Str(tagName))
				if label == "" {
					label = strings.TrimSpace(elem.Str(tagName))
				}
				if label == "" {
					label = fmt.Sprintf("Network #%d", dudeItemID)
				}
				var existingID int64
				if err := tx.QueryRow(`SELECT id FROM map_nodes WHERE map_id = ? AND node_kind = 'network' AND custom_label = ? AND ABS(x - ?) < 1 AND ABS(y - ?) < 1`, newMapID, label, float64(x), float64(y)).Scan(&existingID); err == nil && existingID > 0 {
					elemToNodeID[elemID] = existingID
					continue
				}
				res, err := tx.Exec(
					`INSERT INTO map_nodes (map_id, node_kind, x, y, custom_label, badge) VALUES (?, 'network', ?, ?, ?, 'NET')`,
					newMapID, float64(x), float64(y), label,
				)
				if err == nil {
					if nodeID, _ := res.LastInsertId(); nodeID > 0 {
						elemToNodeID[elemID] = nodeID
						summary.Nodes++
					}
				}
			}
		}
	}

	// 5. Links (Type 74 cujo tagElemLinkID 0x105ddd aponta para um Link Type 31)
	// Controla múltiplos cabos entre o mesmo par de nós para aplicar curve_offset automático!
	pairCount := make(map[string]int)
	dudeLinkToNewID := make(map[uint32]int64)
	for _, elem := range mapElements {
		dudeMapID, _ := elem.U32(tagElemMapID)
		dudeLinkID, okLinkTag := elem.U32(tagElemLinkID)
		if !okLinkTag || dudeLinkID == 0xffffffff {
			continue
		}
		linkObj, okLink := links[dudeLinkID]
		if !okLink {
			continue
		}
		firstElemID, _ := elem.U32(tagElemFirstID)
		secondElemID, _ := elem.U32(tagElemSecondID)

		newMapID, okMap := mapIDMap[dudeMapID]
		srcNodeID, okSrc := elemToNodeID[firstElemID]
		dstNodeID, okDst := elemToNodeID[secondElemID]
		if !okMap || !okSrc || !okDst {
			continue
		}

		var existingLinkID int64
		if err := tx.QueryRow(`SELECT id FROM links WHERE map_id = ? AND legacy_dude_id = ?`, newMapID, dudeLinkID).Scan(&existingLinkID); err == nil {
			dudeLinkToNewID[dudeLinkID] = existingLinkID
			continue
		}
		var masterDevID *int64
		var ifIndex int
		var ifName string
		speedMbps := 1000

		if linkObj != nil {
			if mDevLegacy, ok := linkObj.U32(tagLinkMasterDev); ok {
				if mapped, exists := dudeDevToNewID[mDevLegacy]; exists {
					v := mapped
					masterDevID = &v
				}
			}
			if idx, ok := linkObj.U32(tagLinkMasterIf); ok {
				ifIndex = int(idx)
			}
			if spd, ok := linkObj.U64(tagLinkSpeed); ok && spd > 0 {
				speedMbps = int(spd / 1_000_000)
			}
			if txDataID, ok := linkObj.U32(tagLinkTxDataID); ok {
				if ds, exists := dataSources[txDataID]; exists {
					ifName = extractIfName(ds.Str(tagName))
				}
			}
		}

		// Gera curve_offset automático para múltiplos cabos entre o mesmo par
		a, b := srcNodeID, dstNodeID
		if a > b {
			a, b = b, a
		}
		pairKey := fmt.Sprintf("%d:%d:%d", newMapID, a, b)
		cnt := pairCount[pairKey]
		pairCount[pairKey] = cnt + 1

		var curveOffset float64
		if cnt > 0 {
			sign := 1.0
			if cnt%2 == 0 {
				sign = -1.0
			}
			step := float64((cnt + 1) / 2)
			curveOffset = sign * step * 55.0
		}

		resLink, err := tx.Exec(`
			INSERT INTO links (map_id, src_node_id, dst_node_id, master_device_id, src_if_index, src_if_name, curve_offset, speed_mbps, legacy_dude_id, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			newMapID, srcNodeID, dstNodeID, masterDevID, ifIndex, ifName, curveOffset, speedMbps, dudeLinkID, now,
		)
		if err == nil {
			if lid, _ := resLink.LastInsertId(); lid > 0 {
				dudeLinkToNewID[dudeLinkID] = lid
			}
			summary.Links++
		}
	}

	// 6. Probes (Type 13: ICMP e TCP)
	probeNameToID := make(map[string]int64)
	if pRows, perr := tx.Query(`SELECT id, LOWER(name) FROM probes`); perr == nil {
		for pRows.Next() {
			var pid int64
			var pname string
			if pRows.Scan(&pid, &pname) == nil {
				probeNameToID[pname] = pid
			}
		}
		_ = pRows.Close()
	}
	dudeProbeToNewID := make(map[uint32]int64)
	for legacyProbeID, pobj := range dudeProbes {
		pname := strings.TrimSpace(pobj.Str(tagName))
		if pname == "" {
			continue
		}
		low := strings.ToLower(pname)
		if existingPID, exists := probeNameToID[low]; exists {
			dudeProbeToNewID[legacyProbeID] = existingPID
			continue
		}
		if low == "ping" {
			if pingPID, exists := probeNameToID["ping (icmp)"]; exists {
				dudeProbeToNewID[legacyProbeID] = pingPID
			}
		}
		kind, _ := pobj.U32(tagProbeKind)
		port, _ := pobj.U32(tagProbePort)
		timeoutMs, _ := pobj.U32(tagProbeTimeout)
		if timeoutMs == 0 {
			timeoutMs = 2000
		}
		var pType, cfgJSON string
		if kind == 1 || strings.EqualFold(pname, "ping") {
			pType = "icmp"
			cfgJSON = fmt.Sprintf(`{"count":3,"timeout_ms":%d}`, timeoutMs)
		} else if kind == 3 && port > 0 {
			pType = "tcp"
			cfgJSON = fmt.Sprintf(`{"port":%d,"timeout_ms":%d}`, port, timeoutMs)
		} else {
			continue
		}
		res, err := tx.Exec(`INSERT OR IGNORE INTO probes (name, probe_type, config_json, interval_s, builtin) VALUES (?, ?, ?, 30, 0)`, pname, pType, cfgJSON)
		if err == nil {
			if pid, _ := res.LastInsertId(); pid > 0 {
				probeNameToID[low] = pid
				dudeProbeToNewID[legacyProbeID] = pid
				summary.Probes++
			}
		}
	}

	// 7. Device Services (Type 41: "<probe> @ <device>")
	devNameToID := make(map[string]int64)
	for dudeDevID, obj := range devices {
		if newID, ok := dudeDevToNewID[dudeDevID]; ok {
			dName := strings.ToLower(strings.TrimSpace(obj.Str(tagName)))
			if dName != "" {
				devNameToID[dName] = newID
			}
		}
	}
	for _, ds := range dataSources {
		raw := strings.TrimSpace(ds.Str(tagName))
		if raw == "" || strings.HasPrefix(raw, "!") {
			continue
		}
		parts := strings.SplitN(raw, " @ ", 2)
		if len(parts) != 2 {
			continue
		}
		pKey := strings.ToLower(strings.TrimSpace(parts[0]))
		dKey := strings.ToLower(strings.TrimSpace(parts[1]))
		pid, okP := probeNameToID[pKey]
		if !okP && pKey == "ping" {
			pid, okP = probeNameToID["ping (icmp)"]
		}
		did, okD := devNameToID[dKey]
		if !okP || !okD {
			continue
		}
		if res, err := tx.Exec(`INSERT OR IGNORE INTO device_probes (device_id, probe_id, enabled) VALUES (?, ?, 1)`, did, pid); err == nil {
			if aff, _ := res.RowsAffected(); aff > 0 {
				summary.Services++
			}
		}
	}

	// 8. Notifications "execute on server" (Type 24 com kind == 7) -> importados desabilitados por segurança
	for _, nobj := range dudeNotifs {
		kind, _ := nobj.U32(tagNotifKind)
		if kind != 7 {
			continue
		}
		nName := strings.TrimSpace(nobj.Str(tagName))
		cmd := nobj.Str(tagNotifCmd)
		if nName == "" || cmd == "" {
			continue
		}
		var chType, targetURL, bodyTpl string
		if mKey := tgKeyRegex.FindStringSubmatch(cmd); len(mKey) == 2 {
			chType = "telegram"
			targetURL = fmt.Sprintf("https://api.telegram.org/bot%s/sendMessage", mKey[1])
			chatID := ""
			if mChat := tgChatRegex.FindStringSubmatch(cmd); len(mChat) == 2 {
				chatID = mChat[1]
			}
			bodyTpl = fmt.Sprintf(`{"chat_id":"%s","parse_mode":"Markdown","text":"👨‍💻 *NOC Topology*\n\nDispositivo: *{{.DeviceName}}* ({{.DeviceIP}})\n💬 {{.Notes}}\n{{.ProbeName}}: *{{.Status}}*\nTempo fora: {{.Downtime}}\n{{.Emoji}}"}`, chatID)
		} else if u := httpUrlRegex.FindString(cmd); u != "" {
			chType = "webhook"
			targetURL = u
			bodyTpl = `{"device":"{{.DeviceName}}","ip":"{{.DeviceIP}}","probe":"{{.ProbeName}}","status":"{{.Status}}","message":"{{.Message}}"}`
		} else {
			continue
		}
		var exists int
		if tx.QueryRow(`SELECT COUNT(*) FROM notification_channels WHERE name = ?`, nName).Scan(&exists) == nil && exists > 0 {
			continue
		}
		urlEnc, err := cipher.Encrypt([]byte(targetURL))
		if err != nil {
			continue
		}
		if _, err := tx.Exec(
			`INSERT INTO notification_channels (name, channel_type, url_enc, method, body_template, enabled) VALUES (?, ?, ?, 'POST', ?, 0)`,
			nName, chType, urlEnc, bodyTpl,
		); err == nil {
			summary.Notifications++
		}
	}

	// 9. Notas Relacionais (Type 9: anexadas a devices, maps, links, probes ou services)
	dudeServiceToNewID := make(map[uint32]int64)
	for legacySvcID, sobj := range dudeServices {
		dLeg, okD := sobj.U32(tagSvcDeviceID)
		pLeg, okP := sobj.U32(tagSvcProbeID)
		if !okD || !okP {
			continue
		}
		newDevID, okND := dudeDevToNewID[dLeg]
		newProbeID, okNP := dudeProbeToNewID[pLeg]
		if !okND || !okNP {
			continue
		}
		var dpID int64
		if tx.QueryRow(`SELECT id FROM device_probes WHERE device_id = ? AND probe_id = ?`, newDevID, newProbeID).Scan(&dpID) == nil && dpID > 0 {
			dudeServiceToNewID[legacySvcID] = dpID
		}
	}

	for _, noteObj := range dudeNotes {
		content := strings.TrimSpace(noteObj.Str(tagName))
		if content == "" {
			continue
		}
		parentLegacyID, okPar := noteObj.U32(tagNoteParentID)
		if !okPar {
			continue
		}
		var entityType string
		var entityID int64
		switch {
		case dudeDevToNewID[parentLegacyID] > 0:
			entityType, entityID = "device", dudeDevToNewID[parentLegacyID]
		case mapIDMap[parentLegacyID] > 0:
			entityType, entityID = "map", mapIDMap[parentLegacyID]
		case dudeLinkToNewID[parentLegacyID] > 0:
			entityType, entityID = "link", dudeLinkToNewID[parentLegacyID]
		case dudeProbeToNewID[parentLegacyID] > 0:
			entityType, entityID = "probe", dudeProbeToNewID[parentLegacyID]
		case dudeServiceToNewID[parentLegacyID] > 0:
			entityType, entityID = "service", dudeServiceToNewID[parentLegacyID]
		default:
			continue
		}
		createdAt := now
		if ts, okTs := noteObj.U32(tagNoteCreatedAt); okTs && ts > 0 {
			createdAt = int64(ts)
		}
		var exists int
		if tx.QueryRow(`SELECT COUNT(*) FROM notes WHERE entity_type = ? AND entity_id = ? AND content = ?`, entityType, entityID, content).Scan(&exists) == nil && exists > 0 {
			continue
		}
		if _, err := tx.Exec(
			`INSERT INTO notes (entity_type, entity_id, content, created_at) VALUES (?, ?, ?, ?)`,
			entityType, entityID, content, createdAt,
		); err == nil {
			summary.Notes++
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return summary, nil
}

func buildDeviceCustomFieldsNote(obj *M2Object) string {
	var lines []string
	for i, tag := range []uint32{tagDevCustom1, tagDevCustom2, tagDevCustom3} {
		val := strings.TrimSpace(obj.Str(tag))
		if val != "" {
			lines = append(lines, fmt.Sprintf("Campo %d: %s", i+1, val))
		}
	}
	return strings.Join(lines, "\n")
}

func extractIfName(dsName string) string {
	// Ex: "!%Eth-Trunk100 (39) @ 6730 Ceilandia tx" -> "Eth-Trunk100"
	clean := strings.TrimSuffix(strings.TrimSuffix(dsName, " tx"), " rx")
	// Remove prefixo tipo "!%" ou "!6" que o Dude coloca
	if strings.HasPrefix(clean, "!") && len(clean) > 2 {
		clean = clean[2:]
	}
	if m := ifNameCleanRegex.FindStringSubmatch(clean); len(m) > 1 {
		return strings.TrimSpace(m[1])
	}
	return strings.TrimSpace(clean)
}

func guessDeviceType(name string) string {
	u := strings.ToUpper(name)
	switch {
	case strings.Contains(u, "OLT"):
		return "olt"
	case strings.Contains(u, "ONU"):
		return "onu"
	case strings.Contains(u, "SW") || strings.Contains(u, "CRS") || strings.Contains(u, "6730") || strings.Contains(u, "6720") || strings.Contains(u, "NEXUS"):
		return "switch"
	case strings.Contains(u, "PROXMOX") || strings.Contains(u, "SRV") || strings.Contains(u, "ZABBIX") || strings.Contains(u, "VM"):
		return "server"
	default:
		return "router"
	}
}
