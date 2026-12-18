package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func normalizeZabbixURL(raw string) string {
	u := strings.TrimSpace(raw)
	if u == "" {
		return ""
	}
	if !strings.HasPrefix(u, "http://") && !strings.HasPrefix(u, "https://") {
		u = "http://" + u
	}
	u = strings.TrimRight(u, "/")
	if !strings.HasSuffix(u, ".php") {
		u += "/api_jsonrpc.php"
	}
	return u
}

func callZabbixRPC(endpoint, token, method string, params any) (json.RawMessage, error) {
	if params == nil {
		params = map[string]any{}
	}
	payload := map[string]any{
		"jsonrpc": "2.0",
		"method":  method,
		"params":  params,
		"id":      1,
	}
	rawBody, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequest("POST", endpoint, bytes.NewReader(rawBody))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	var rpcResp struct {
		Result json.RawMessage `json:"result"`
		Error  *struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
			Data    string `json:"data"`
		} `json:"error"`
	}
	if err := json.Unmarshal(body, &rpcResp); err != nil {
		return nil, fmt.Errorf("resposta inválida do Zabbix: %w", err)
	}
	if rpcResp.Error != nil {
		return nil, fmt.Errorf("Zabbix %s: %s (%s)", method, rpcResp.Error.Message, rpcResp.Error.Data)
	}
	return rpcResp.Result, nil
}

type zbxExistingMatch struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	PrimaryIP string `json:"primary_ip"`
	Vendor    string `json:"vendor"`
	Model     string `json:"model"`
	Location  string `json:"location"`
	Notes     string `json:"notes"`
}

type zbxPreviewHost struct {
	HostID         string            `json:"hostid"`
	TechnicalName  string            `json:"technical_name"`
	Name           string            `json:"name"`
	PrimaryIP      string            `json:"primary_ip"`
	InterfaceType  string            `json:"interface_type"`
	Enabled        bool              `json:"enabled"`
	DeviceType     string            `json:"device_type"`
	Groups         []string          `json:"groups"`
	Vendor         string            `json:"vendor"`
	Model          string            `json:"model"`
	SerialNumber   string            `json:"serial_number"`
	Location       string            `json:"location"`
	Latitude       *float64          `json:"latitude,omitempty"`
	Longitude      *float64          `json:"longitude,omitempty"`
	Notes          string            `json:"notes"`
	ExistingDevice *zbxExistingMatch `json:"existing_device,omitempty"`
}

type zbxMapSelement struct {
	SelementID  string `json:"selementid"`
	ElementType string `json:"elementtype"`
	Label       string `json:"label"`
	X           string `json:"x"`
	Y           string `json:"y"`
	Elements    []struct {
		HostID string `json:"hostid"`
	} `json:"elements"`
}

type zbxMapLink struct {
	LinkID      string `json:"linkid"`
	SelementID1 string `json:"selementid1"`
	SelementID2 string `json:"selementid2"`
	Label       string `json:"label"`
	Color       string `json:"color"`
}

type zbxPreviewMap struct {
	SysmapID  string           `json:"sysmapid"`
	Name      string           `json:"name"`
	Width     string           `json:"width"`
	Height    string           `json:"height"`
	Selements []zbxMapSelement `json:"selements"`
	Links     []zbxMapLink     `json:"links"`
}

func inferDeviceTypeFromZabbix(name string, groups []string, ifType string) string {
	txt := strings.ToLower(name + " " + strings.Join(groups, " "))
	switch {
	case strings.Contains(txt, "olt"):
		return "olt"
	case strings.Contains(txt, "switch") || strings.Contains(txt, "crs") || strings.Contains(txt, "sw-"):
		return "switch"
	case strings.Contains(txt, "linux") || strings.Contains(txt, "server") || strings.Contains(txt, "hypervisor") || strings.Contains(txt, "vm") || strings.Contains(txt, "proxmox") || strings.Contains(txt, "zabbix"):
		return "server"
	case strings.Contains(txt, "mikrotik") || strings.Contains(txt, "router") || strings.Contains(txt, "borda") || strings.Contains(txt, "ccr") || strings.Contains(txt, "rb"):
		return "router"
	case strings.Contains(txt, "ap ") || strings.Contains(txt, "wifi") || strings.Contains(txt, "ubnt") || strings.Contains(txt, "unifi"):
		return "ap"
	case ifType == "2":
		return "router"
	default:
		return "server"
	}
}

func (s *Server) handleZabbixPreview(w http.ResponseWriter, r *http.Request) {
	var req struct {
		URL    string `json:"url"`
		APIKey string `json:"api_key"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	endpoint := normalizeZabbixURL(req.URL)
	token := strings.TrimSpace(req.APIKey)
	if endpoint == "" || token == "" {
		writeErr(w, http.StatusBadRequest, "URL e API Key do Zabbix são obrigatórias")
		return
	}

	verRaw, err := callZabbixRPC(endpoint, "", "apiinfo.version", map[string]any{})
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("erro ao conectar no Zabbix: %v", err))
		return
	}
	var zbxVersion string
	_ = json.Unmarshal(verRaw, &zbxVersion)

	hostsRaw, err := callZabbixRPC(endpoint, token, "host.get", map[string]any{
		"output":           []string{"hostid", "host", "name", "status", "description"},
		"selectInterfaces": []string{"ip", "dns", "port", "type", "main", "useip"},
		"selectHostGroups": []string{"groupid", "name"},
		"selectInventory":  []string{"location", "location_lat", "location_lon", "vendor", "model", "serialno_a", "notes"},
	})
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("erro ao listar hosts do Zabbix: %v", err))
		return
	}

	type rawHost struct {
		HostID      string `json:"hostid"`
		Host        string `json:"host"`
		Name        string `json:"name"`
		Status      string `json:"status"`
		Description string `json:"description"`
		Interfaces  []struct {
			IP    string `json:"ip"`
			DNS   string `json:"dns"`
			Port  string `json:"port"`
			Type  string `json:"type"`
			Main  string `json:"main"`
			UseIP string `json:"useip"`
		} `json:"interfaces"`
		HostGroups []struct {
			GroupID string `json:"groupid"`
			Name    string `json:"name"`
		} `json:"hostgroups"`
		Inventory json.RawMessage `json:"inventory"`
	}
	var rawHosts []rawHost
	if err := json.Unmarshal(hostsRaw, &rawHosts); err != nil {
		writeErr(w, http.StatusBadGateway, "falha ao interpretar hosts do Zabbix")
		return
	}

	// Carrega devices existentes do StillDude para sugerir mesclagem por IP ou Nome
	byIP := make(map[string]zbxExistingMatch)
	byName := make(map[string]zbxExistingMatch)
	if rows, derr := s.store.Noc.Query(`SELECT id, name, primary_ip, COALESCE(vendor,''), COALESCE(model,''), COALESCE(location,''), COALESCE(notes,'') FROM devices`); derr == nil {
		defer rows.Close()
		for rows.Next() {
			var m zbxExistingMatch
			if rows.Scan(&m.ID, &m.Name, &m.PrimaryIP, &m.Vendor, &m.Model, &m.Location, &m.Notes) == nil {
				if ip := strings.TrimSpace(m.PrimaryIP); ip != "" {
					byIP[ip] = m
				}
				if nm := strings.ToLower(strings.TrimSpace(m.Name)); nm != "" {
					byName[nm] = m
				}
			}
		}
	}

	hosts := make([]zbxPreviewHost, 0, len(rawHosts))
	for _, rh := range rawHosts {
		var ip, ifType string
		// Prefer main interface, non-loopback IP
		for _, iface := range rh.Interfaces {
			cand := strings.TrimSpace(iface.IP)
			if iface.UseIP == "0" && strings.TrimSpace(iface.DNS) != "" {
				cand = strings.TrimSpace(iface.DNS)
			}
			if cand == "" {
				cand = strings.TrimSpace(iface.DNS)
			}
			if iface.Main == "1" && cand != "" && cand != "127.0.0.1" {
				ip = cand
				ifType = iface.Type
				break
			}
			if ip == "" && cand != "" {
				ip = cand
				ifType = iface.Type
			}
		}

		groups := make([]string, 0, len(rh.HostGroups))
		for _, g := range rh.HostGroups {
			if strings.TrimSpace(g.Name) != "" {
				groups = append(groups, g.Name)
			}
		}

		var inv struct {
			Location    string `json:"location"`
			LocationLat string `json:"location_lat"`
			LocationLon string `json:"location_lon"`
			Vendor      string `json:"vendor"`
			Model       string `json:"model"`
			SerialNoA   string `json:"serialno_a"`
			Notes       string `json:"notes"`
		}
		if len(rh.Inventory) > 0 && rh.Inventory[0] == '{' {
			_ = json.Unmarshal(rh.Inventory, &inv)
		}

		var latPtr, lonPtr *float64
		if v, err := strconv.ParseFloat(strings.TrimSpace(inv.LocationLat), 64); err == nil && v != 0 {
			latPtr = &v
		}
		if v, err := strconv.ParseFloat(strings.TrimSpace(inv.LocationLon), 64); err == nil && v != 0 {
			lonPtr = &v
		}

		displayName := strings.TrimSpace(rh.Name)
		if displayName == "" {
			displayName = strings.TrimSpace(rh.Host)
		}

		notes := strings.TrimSpace(rh.Description)
		if invNotes := strings.TrimSpace(inv.Notes); invNotes != "" && invNotes != notes {
			if notes != "" {
				notes += "\n" + invNotes
			} else {
				notes = invNotes
			}
		}

		var existing *zbxExistingMatch
		if ip != "" {
			if m, ok := byIP[ip]; ok {
				cp := m
				existing = &cp
			}
		}
		if existing == nil {
			if m, ok := byName[strings.ToLower(displayName)]; ok {
				cp := m
				existing = &cp
			}
		}

		ifTypeName := "Agent"
		switch ifType {
		case "2":
			ifTypeName = "SNMP"
		case "3":
			ifTypeName = "IPMI"
		case "4":
			ifTypeName = "JMX"
		}

		hosts = append(hosts, zbxPreviewHost{
			HostID:         rh.HostID,
			TechnicalName:  rh.Host,
			Name:           displayName,
			PrimaryIP:      ip,
			InterfaceType:  ifTypeName,
			Enabled:        rh.Status == "0",
			DeviceType:     inferDeviceTypeFromZabbix(displayName, groups, ifType),
			Groups:         groups,
			Vendor:         strings.TrimSpace(inv.Vendor),
			Model:          strings.TrimSpace(inv.Model),
			SerialNumber:   strings.TrimSpace(inv.SerialNoA),
			Location:       strings.TrimSpace(inv.Location),
			Latitude:       latPtr,
			Longitude:      lonPtr,
			Notes:          notes,
			ExistingDevice: existing,
		})
	}

	mapsRaw, err := callZabbixRPC(endpoint, token, "map.get", map[string]any{
		"output":          []string{"sysmapid", "name", "width", "height"},
		"selectSelements": "extend",
		"selectLinks":     "extend",
	})
	var zbxMaps []zbxPreviewMap
	if err == nil {
		_ = json.Unmarshal(mapsRaw, &zbxMaps)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"version": zbxVersion,
		"url":     endpoint,
		"hosts":   hosts,
		"maps":    zbxMaps,
	})
}

func (s *Server) handleZabbixExecute(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Hosts []struct {
			HostID        string   `json:"hostid"`
			Name          string   `json:"name"`
			PrimaryIP     string   `json:"primary_ip"`
			DeviceType    string   `json:"device_type"`
			Vendor        string   `json:"vendor"`
			Model         string   `json:"model"`
			SerialNumber  string   `json:"serial_number"`
			Location      string   `json:"location"`
			Latitude      *float64 `json:"latitude"`
			Longitude     *float64 `json:"longitude"`
			Notes         string   `json:"notes"`
			Enabled       bool     `json:"enabled"`
			Action        string   `json:"action"` // "create" | "merge"
			MergeDeviceID *int64   `json:"merge_device_id"`
		} `json:"hosts"`
		TargetMapID int64           `json:"target_map_id"`
		Maps        []zbxPreviewMap `json:"maps"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}

	tx, err := s.store.Noc.Begin()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	hostIDToDevID := make(map[string]int64)
	createdDevices := 0
	mergedDevices := 0
	createdMaps := 0
	createdNodes := 0
	createdLinks := 0
	var warnings []string
	now := time.Now().Unix()

	for _, h := range req.Hosts {
		name := strings.TrimSpace(h.Name)
		ip := strings.TrimSpace(h.PrimaryIP)
		if name == "" {
			continue
		}
		if ip == "" {
			ip = "0.0.0.0"
		}
		dt := strings.TrimSpace(h.DeviceType)
		if dt == "" {
			dt = "server"
		}

		if h.Action == "merge" && h.MergeDeviceID != nil && *h.MergeDeviceID > 0 {
			devID := *h.MergeDeviceID
			var curVendor, curModel, curSerial, curLoc, curNotes string
			var curLat, curLon *float64
			if err := tx.QueryRow(`SELECT COALESCE(vendor,''), COALESCE(model,''), COALESCE(serial_number,''), COALESCE(location,''), latitude, longitude, COALESCE(notes,'') FROM devices WHERE id = ?`, devID).
				Scan(&curVendor, &curModel, &curSerial, &curLoc, &curLat, &curLon, &curNotes); err == nil {
				if curVendor == "" {
					curVendor = strings.TrimSpace(h.Vendor)
				}
				if curModel == "" {
					curModel = strings.TrimSpace(h.Model)
				}
				if curSerial == "" {
					curSerial = strings.TrimSpace(h.SerialNumber)
				}
				if curLoc == "" {
					curLoc = strings.TrimSpace(h.Location)
				}
				if curLat == nil {
					curLat = h.Latitude
				}
				if curLon == nil {
					curLon = h.Longitude
				}
				if zNotes := strings.TrimSpace(h.Notes); zNotes != "" && !strings.Contains(curNotes, zNotes) {
					if curNotes != "" {
						curNotes += "\n[Zabbix] " + zNotes
					} else {
						curNotes = zNotes
					}
				}
				_, _ = tx.Exec(`UPDATE devices SET vendor=?, model=?, serial_number=?, location=?, latitude=?, longitude=?, notes=?, updated_at=? WHERE id=?`,
					curVendor, curModel, curSerial, curLoc, curLat, curLon, curNotes, now, devID)
				mergedDevices++
			}
			hostIDToDevID[h.HostID] = devID
		} else {
			enInt := 1
			if !h.Enabled {
				enInt = 0
			}
			res, err := tx.Exec(`
				INSERT INTO devices (name, primary_ip, device_type, vendor, model, serial_number, location, latitude, longitude, notes, poll_interval_s, enabled, status, created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 15, ?, 'unknown', ?, ?)`,
				name, ip, dt, strings.TrimSpace(h.Vendor), strings.TrimSpace(h.Model), strings.TrimSpace(h.SerialNumber),
				strings.TrimSpace(h.Location), h.Latitude, h.Longitude, strings.TrimSpace(h.Notes), enInt, now, now,
			)
			if err != nil {
				warnings = append(warnings, fmt.Sprintf("host %s (%s): %v", name, ip, err))
				continue
			}
			devID, _ := res.LastInsertId()
			hostIDToDevID[h.HostID] = devID
			createdDevices++
		}

		if req.TargetMapID > 0 {
			devID := hostIDToDevID[h.HostID]
			if devID > 0 {
				var exists int
				_ = tx.QueryRow(`SELECT COUNT(*) FROM map_nodes WHERE map_id = ? AND device_id = ?`, req.TargetMapID, devID).Scan(&exists)
				if exists == 0 {
					x := float64(120 + (createdNodes%8)*150)
					y := float64(120 + (createdNodes/8)*120)
					if _, err := tx.Exec(`INSERT INTO map_nodes (map_id, device_id, node_kind, x, y, width, height) VALUES (?, ?, 'device', ?, ?, 56, 56)`,
						req.TargetMapID, devID, x, y); err == nil {
						createdNodes++
					}
				}
			}
		}
	}

	// Importa mapas selecionados do Zabbix (se houver)
	for _, zm := range req.Maps {
		mapName := strings.TrimSpace(zm.Name)
		if mapName == "" {
			mapName = "Zabbix Map"
		}
		mRes, err := tx.Exec(`INSERT INTO maps (name, description, created_at, updated_at) VALUES (?, 'Importado do Zabbix', ?, ?)`, mapName+" (Zabbix)", now, now)
		if err != nil {
			warnings = append(warnings, fmt.Sprintf("mapa %s: %v", mapName, err))
			continue
		}
		mapID, _ := mRes.LastInsertId()
		createdMaps++

		selToNode := make(map[string]int64)
		selToDev := make(map[string]int64)
		for _, se := range zm.Selements {
			x, _ := strconv.ParseFloat(se.X, 64)
			y, _ := strconv.ParseFloat(se.Y, 64)
			var devID int64
			if se.ElementType == "0" && len(se.Elements) > 0 {
				devID = hostIDToDevID[se.Elements[0].HostID]
			}
			if devID > 0 {
				nRes, err := tx.Exec(`INSERT INTO map_nodes (map_id, device_id, node_kind, x, y, width, height) VALUES (?, ?, 'device', ?, ?, 56, 56)`,
					mapID, devID, x, y)
				if err == nil {
					nid, _ := nRes.LastInsertId()
					selToNode[se.SelementID] = nid
					selToDev[se.SelementID] = devID
					createdNodes++
				}
			} else {
				lbl := strings.TrimSpace(strings.ReplaceAll(se.Label, "{HOST.NAME}", ""))
				lbl = strings.TrimSpace(strings.ReplaceAll(lbl, "{HOST.CONN}", ""))
				if lbl == "" {
					lbl = "Zabbix Node " + se.SelementID
				}
				nRes, err := tx.Exec(`INSERT INTO map_nodes (map_id, node_kind, custom_label, x, y, width, height) VALUES (?, 'static', ?, ?, ?, 110, 42)`,
					mapID, lbl, x, y)
				if err == nil {
					nid, _ := nRes.LastInsertId()
					selToNode[se.SelementID] = nid
					createdNodes++
				}
			}
		}

		for _, lk := range zm.Links {
			n1 := selToNode[lk.SelementID1]
			n2 := selToNode[lk.SelementID2]
			if n1 == 0 || n2 == 0 {
				continue
			}
			d1 := selToDev[lk.SelementID1]
			d2 := selToDev[lk.SelementID2]
			var cableID int64
			if d1 > 0 && d2 > 0 {
				if cRes, err := tx.Exec(`INSERT INTO cables (master_device_id, slave_device_id, link_type, speed_mbps, oper_status, created_at) VALUES (?, ?, 'ethernet', 1000, 'up', ?)`, d1, d2, now); err == nil {
					cableID, _ = cRes.LastInsertId()
				}
			}
			if _, err := tx.Exec(`INSERT INTO links (map_id, src_node_id, dst_node_id, cable_id, master_device_id, slave_device_id, link_type, speed_mbps, oper_status, created_at) VALUES (?, ?, ?, NULLIF(?, 0), NULLIF(?, 0), NULLIF(?, 0), 'ethernet', 1000, 'up', ?)`,
				mapID, n1, n2, cableID, d1, d2, now); err == nil {
				createdLinks++
			}
		}
	}

	if err := tx.Commit(); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":              true,
		"created_devices": createdDevices,
		"merged_devices":  mergedDevices,
		"created_maps":    createdMaps,
		"created_nodes":   createdNodes,
		"created_links":   createdLinks,
		"warnings":        warnings,
	})
}
