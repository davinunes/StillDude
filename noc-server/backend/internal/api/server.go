package api

import (
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"noc-server/internal/db"
	"noc-server/internal/importer"
	"noc-server/internal/models"
	"noc-server/internal/vault"
)

type Server struct {
	store  *db.Store
	cipher *vault.Cipher
}

func NewServer(store *db.Store, cipher *vault.Cipher) *Server {
	return &Server{store: store, cipher: cipher}
}

func (s *Server) Router(staticFS http.Handler) http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Use(middleware.RealIP)

	r.Route("/api", func(r chi.Router) {
		r.Get("/health", s.handleHealth)

		// Mapas e topologia completa
		r.Get("/maps", s.handleListMaps)
		r.Post("/maps", s.handleCreateMap)
		r.Get("/maps/{mapID}/topology", s.handleGetTopology)

		// Dispositivos globais (reutilizáveis entre mapas)
		r.Get("/devices", s.handleListDevices)
		r.Post("/devices", s.handleCreateDevice)

		// Nós e Links no mapa
		r.Post("/maps/{mapID}/nodes", s.handleAddMapNode)
		r.Patch("/nodes/{nodeID}/position", s.handleUpdateNodePosition)
		r.Post("/maps/{mapID}/links", s.handleCreateLink)

		// Importador do The Dude (dude.db) e manutenção
		r.Post("/import/dude", s.handleImportDude)
		r.Post("/admin/reset-db", s.handleResetDB)
	})

	// Frontend embutido (SPA fallback)
	if staticFS != nil {
		r.Handle("/*", staticFS)
	}

	return r
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status": "ok",
		"time":   time.Now().Unix(),
	})
}

func (s *Server) handleListMaps(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`SELECT id, name, description, parent_map_id, viewport_x, viewport_y, viewport_zoom FROM maps ORDER BY id ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	maps := make([]models.Map, 0)
	for rows.Next() {
		var m models.Map
		if err := rows.Scan(&m.ID, &m.Name, &m.Description, &m.ParentMapID, &m.ViewportX, &m.ViewportY, &m.ViewportZoom); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		maps = append(maps, m)
	}
	writeJSON(w, http.StatusOK, maps)
}

func (s *Server) handleCreateMap(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" {
		writeErr(w, http.StatusBadRequest, "nome do mapa é obrigatório")
		return
	}
	now := time.Now().Unix()
	res, err := s.store.Noc.Exec(`INSERT INTO maps (name, description, created_at, updated_at) VALUES (?, ?, ?, ?)`, req.Name, req.Description, now, now)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, models.Map{ID: id, Name: req.Name, Description: req.Description, ViewportZoom: 1.0})
}

func (s *Server) handleGetTopology(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}

	var topo models.MapTopology
	err = s.store.Noc.QueryRow(
		`SELECT id, name, description, parent_map_id, viewport_x, viewport_y, viewport_zoom FROM maps WHERE id = ?`, mapID,
	).Scan(&topo.Map.ID, &topo.Map.Name, &topo.Map.Description, &topo.Map.ParentMapID, &topo.Map.ViewportX, &topo.Map.ViewportY, &topo.Map.ViewportZoom)
	if err != nil {
		writeErr(w, http.StatusNotFound, "mapa não encontrado")
		return
	}

	// Grupos
	gRows, err := s.store.Noc.Query(`SELECT id, map_id, title, x, y, width, height, color FROM map_groups WHERE map_id = ?`, mapID)
	if err == nil {
		defer gRows.Close()
		topo.Groups = make([]models.MapGroup, 0)
		for gRows.Next() {
			var g models.MapGroup
			if err := gRows.Scan(&g.ID, &g.MapID, &g.Title, &g.X, &g.Y, &g.Width, &g.Height, &g.Color); err == nil {
				topo.Groups = append(topo.Groups, g)
			}
		}
	}

	// Nós com dados dos Devices globais, atalhos de submapa (nuvens) ou estáticos
	nRows, err := s.store.Noc.Query(`
		SELECT mn.id, mn.map_id, mn.node_kind, mn.device_id, mn.target_map_id, COALESCE(tm.name, ''),
		       mn.group_id, mn.x, mn.y, mn.custom_label, mn.badge,
		       d.id, d.name, d.primary_ip, d.device_type, d.vendor, d.model, d.status, d.latency_ms, d.ssh_port, d.winbox_port, d.web_port
		FROM map_nodes mn
		LEFT JOIN devices d ON d.id = mn.device_id
		LEFT JOIN maps tm ON tm.id = mn.target_map_id
		WHERE mn.map_id = ?`, mapID)
	if err == nil {
		defer nRows.Close()
		topo.Nodes = make([]models.MapNode, 0)
		for nRows.Next() {
			var n models.MapNode
			var devID sql.NullInt64
			var devName, devIP, devType, devVendor, devModel, devStatus sql.NullString
			var devLat sql.NullFloat64
			var sshPort, winboxPort, webPort sql.NullInt64
			if err := nRows.Scan(&n.ID, &n.MapID, &n.NodeKind, &n.DeviceID, &n.TargetMapID, &n.TargetMapName,
				&n.GroupID, &n.X, &n.Y, &n.CustomLabel, &n.Badge,
				&devID, &devName, &devIP, &devType, &devVendor, &devModel, &devStatus, &devLat, &sshPort, &winboxPort, &webPort); err == nil {
				if devID.Valid {
					n.Device = &models.Device{
						ID:         devID.Int64,
						Name:       devName.String,
						PrimaryIP:  devIP.String,
						DeviceType: devType.String,
						Vendor:     devVendor.String,
						Model:      devModel.String,
						Status:     devStatus.String,
						LatencyMs:  devLat.Float64,
						SSHPort:    int(sshPort.Int64),
						WinboxPort: int(winboxPort.Int64),
						WebPort:    int(webPort.Int64),
					}
				}
				topo.Nodes = append(topo.Nodes, n)
			}
		}
	}

	// Links
	lRows, err := s.store.Noc.Query(`
		SELECT id, map_id, src_node_id, dst_node_id, master_device_id, src_if_index, src_if_name, dst_if_index, dst_if_name,
		       curve_offset, link_type, speed_mbps, ddm_enabled, ddm_vendor, rx_bps, tx_bps, rx_dbm, tx_dbm, oper_status
		FROM links WHERE map_id = ?`, mapID)
	if err == nil {
		defer lRows.Close()
		topo.Links = make([]models.Link, 0)
		for lRows.Next() {
			var l models.Link
			var ddmInt int
			if err := lRows.Scan(&l.ID, &l.MapID, &l.SrcNodeID, &l.DstNodeID, &l.MasterDeviceID, &l.SrcIfIndex, &l.SrcIfName, &l.DstIfIndex, &l.DstIfName,
				&l.CurveOffset, &l.LinkType, &l.SpeedMbps, &ddmInt, &l.DDMVendor, &l.RxBps, &l.TxBps, &l.RxDbm, &l.TxDbm, &l.OperStatus); err == nil {
				l.DDMEnabled = ddmInt == 1
				topo.Links = append(topo.Links, l)
			}
		}
	}

	writeJSON(w, http.StatusOK, topo)
}

func (s *Server) handleListDevices(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`
		SELECT d.id, d.name, d.primary_ip, d.device_type, d.vendor, d.model, d.location, d.poll_interval_s,
		       d.ssh_port, d.winbox_port, d.web_port, d.status, d.latency_ms,
		       EXISTS(SELECT 1 FROM device_credentials dc WHERE dc.device_id = d.id) AS has_creds
		FROM devices d ORDER BY d.name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	list := make([]models.Device, 0)
	for rows.Next() {
		var d models.Device
		var hasCreds int
		if err := rows.Scan(&d.ID, &d.Name, &d.PrimaryIP, &d.DeviceType, &d.Vendor, &d.Model, &d.Location, &d.PollIntervalS,
			&d.SSHPort, &d.WinboxPort, &d.WebPort, &d.Status, &d.LatencyMs, &hasCreds); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		d.HasCreds = hasCreds == 1
		list = append(list, d)
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateDevice(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name       string `json:"name"`
		PrimaryIP  string `json:"primary_ip"`
		DeviceType string `json:"device_type"`
		Vendor     string `json:"vendor"`
		Model      string `json:"model"`
		Notes      string `json:"notes"`
		Username   string `json:"username"`
		Password   string `json:"password"`
		SSHKey     string `json:"ssh_key"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" || req.PrimaryIP == "" {
		writeErr(w, http.StatusBadRequest, "name e primary_ip são obrigatórios")
		return
	}
	if req.DeviceType == "" {
		req.DeviceType = "router"
	}
	now := time.Now().Unix()

	res, err := s.store.Noc.Exec(`
		INSERT INTO devices (name, primary_ip, device_type, vendor, model, notes, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		req.Name, req.PrimaryIP, req.DeviceType, req.Vendor, req.Model, req.Notes, now, now,
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	devID, _ := res.LastInsertId()

	if req.Username != "" || req.Password != "" || req.SSHKey != "" {
		passEnc, err := s.cipher.Encrypt([]byte(req.Password))
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "erro ao criptografar senha")
			return
		}
		keyEnc, err := s.cipher.Encrypt([]byte(req.SSHKey))
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "erro ao criptografar chave SSH")
			return
		}
		_, err = s.store.Noc.Exec(`
			INSERT INTO device_credentials (device_id, username, password_enc, ssh_key_enc, updated_at)
			VALUES (?, ?, ?, ?, ?)`,
			devID, req.Username, passEnc, keyEnc, now,
		)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
	}

	writeJSON(w, http.StatusCreated, map[string]any{"id": devID, "name": req.Name, "primary_ip": req.PrimaryIP})
}

func (s *Server) handleAddMapNode(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	var req struct {
		DeviceID    int64   `json:"device_id"`
		X           float64 `json:"x"`
		Y           float64 `json:"y"`
		CustomLabel string  `json:"custom_label"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.DeviceID == 0 {
		writeErr(w, http.StatusBadRequest, "device_id é obrigatório")
		return
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO map_nodes (map_id, device_id, x, y, custom_label) VALUES (?, ?, ?, ?, ?)`,
		mapID, req.DeviceID, req.X, req.Y, req.CustomLabel,
	)
	if err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleUpdateNodePosition(w http.ResponseWriter, r *http.Request) {
	nodeID, err := strconv.ParseInt(chi.URLParam(r, "nodeID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "nodeID inválido")
		return
	}
	var req struct {
		X float64 `json:"x"`
		Y float64 `json:"y"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "payload inválido")
		return
	}
	_, err = s.store.Noc.Exec(`UPDATE map_nodes SET x = ?, y = ? WHERE id = ?`, req.X, req.Y, nodeID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "updated"})
}

func (s *Server) handleCreateLink(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	var req struct {
		SrcNodeID   int64   `json:"src_node_id"`
		DstNodeID   int64   `json:"dst_node_id"`
		SrcIfName   string  `json:"src_if_name"`
		DstIfName   string  `json:"dst_if_name"`
		CurveOffset float64 `json:"curve_offset"`
		SpeedMbps   int     `json:"speed_mbps"`
		LinkType    string  `json:"link_type"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.SrcNodeID == 0 || req.DstNodeID == 0 {
		writeErr(w, http.StatusBadRequest, "src_node_id e dst_node_id são obrigatórios")
		return
	}
	if req.SpeedMbps == 0 {
		req.SpeedMbps = 1000
	}
	if req.LinkType == "" {
		req.LinkType = "fiber"
	}

	now := time.Now().Unix()
	res, err := s.store.Noc.Exec(`
		INSERT INTO links (map_id, src_node_id, dst_node_id, src_if_name, dst_if_name, curve_offset, link_type, speed_mbps, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		mapID, req.SrcNodeID, req.DstNodeID, req.SrcIfName, req.DstIfName, req.CurveOffset, req.LinkType, req.SpeedMbps, now,
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleImportDude(w http.ResponseWriter, r *http.Request) {
	ct := r.Header.Get("Content-Type")
	var dbPath string

	if strings.HasPrefix(ct, "multipart/form-data") {
		mr, err := r.MultipartReader()
		if err != nil {
			writeErr(w, http.StatusBadRequest, "erro ao iniciar leitura multipart: "+err.Error())
			return
		}

		var tmpPath string
		for {
			part, err := mr.NextPart()
			if err == io.EOF {
				break
			}
			if err != nil {
				writeErr(w, http.StatusBadRequest, "erro no stream de upload: "+err.Error())
				return
			}
			if part.FormName() != "file" {
				_ = part.Close()
				continue
			}

			tmp, err := os.CreateTemp("", "dude-import-*.db")
			if err != nil {
				_ = part.Close()
				writeErr(w, http.StatusInternalServerError, err.Error())
				return
			}
			tmpPath = tmp.Name()
			buf := make([]byte, 256*1024)
			_, copyErr := io.CopyBuffer(tmp, part, buf)
			_ = part.Close()
			_ = tmp.Close()
			if copyErr != nil {
				_ = os.Remove(tmpPath)
				writeErr(w, http.StatusInternalServerError, "erro ao gravar arquivo: "+copyErr.Error())
				return
			}
			break
		}

		if tmpPath == "" {
			writeErr(w, http.StatusBadRequest, "campo 'file' não encontrado")
			return
		}
		defer os.Remove(tmpPath)
		dbPath = tmpPath
	} else {
		var req struct {
			Path string `json:"path"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Path == "" {
			writeErr(w, http.StatusBadRequest, "informe 'path' no JSON ou envie arquivo via multipart/form-data")
			return
		}
		dbPath = req.Path
	}

	summary, err := importer.ImportDudeDB(dbPath, s.store, s.cipher)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, summary)
}

func (s *Server) handleResetDB(w http.ResponseWriter, r *http.Request) {
	nocTables := []string{
		"links", "map_nodes", "map_groups", "maps",
		"device_credentials", "probes", "alert_rules",
		"devices", "snmp_profiles",
	}
	tx, err := s.store.Noc.Begin()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	for _, t := range nocTables {
		if _, err := tx.Exec("DELETE FROM " + t); err != nil {
			_ = tx.Rollback()
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	_, _ = tx.Exec("DELETE FROM sqlite_sequence")
	if err := tx.Commit(); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	metricTables := []string{"metrics_raw", "metrics_10m", "metrics_2h", "metrics_1d", "outages"}
	for _, t := range metricTables {
		_, _ = s.store.Metrics.Exec("DELETE FROM " + t)
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
