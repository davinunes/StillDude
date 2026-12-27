package api

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/gosnmp/gosnmp"

	"noc-server/internal/db"
	"noc-server/internal/importer"
	"noc-server/internal/models"
	"noc-server/internal/poller"
	"noc-server/internal/version"
	"noc-server/internal/vault"
)

type Server struct {
	store         *db.Store
	cipher        *vault.Cipher
	stagedMu      sync.Mutex
	stagedImports map[string]string
}

func NewServer(store *db.Store, cipher *vault.Cipher) *Server {
	return &Server{
		store:         store,
		cipher:        cipher,
		stagedImports: make(map[string]string),
	}
}

func (s *Server) Router(staticFS http.Handler) http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Use(middleware.RealIP)

	r.Route("/api", func(r chi.Router) {
		r.Get("/health", s.handleHealth)
		r.Get("/auth/me", s.handleAuthMe)
		r.Post("/auth/login", s.handleAuthLogin)
		r.Post("/auth/logout", s.handleAuthLogout)

		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)

			r.Post("/auth/change-password", s.handleChangePassword)

			// Leitura (filtrada por tenant quando aplicável)
			r.Get("/tenants", s.handleListTenants)
			r.Get("/maps", s.handleListMaps)
			r.Get("/maps/{mapID}/topology", s.handleGetTopology)
			r.Get("/maps/{mapID}/layers", s.handleListLayers)
			r.Get("/devices", s.handleListDevices)
			r.Get("/devices/{deviceID}", s.handleGetDevice)
			r.Get("/devices/{deviceID}/interfaces", s.handleDiscoverInterfaces)
			r.Get("/devices/{deviceID}/snmp-info", s.handleGetDeviceSNMPInfo)
			r.With(s.requireVaultAccess).Get("/devices/{deviceID}/ssh-ws", s.handleDeviceSSHWS)
			r.With(s.requireVaultAccess).Get("/devices/{deviceID}/telnet-ws", s.handleDeviceTelnetWS)
			r.With(s.requireVaultAccess).Get("/devices/{deviceID}/rdp-ws", s.handleDeviceRDPWS)
			r.With(s.requireVaultAccess).Get("/terminal-sessions", s.handleListTerminalSessions)
			r.With(s.requireVaultAccess).Get("/terminal-sessions/{sessionID}/view", s.handleViewTerminalSession)
			r.With(s.requireVaultAccess).Get("/terminal-sessions/{sessionID}/download", s.handleDownloadTerminalSession)
			r.With(s.requireVaultAccess).Delete("/terminal-sessions/{sessionID}", s.handleDeleteTerminalSession)
			r.Get("/devices/{deviceID}/probes", s.handleListDeviceProbes)
			r.Get("/snmp-profiles", s.handleListSNMPProfiles)
			r.Get("/cables", s.handleListCables)
			r.Get("/metrics/sparkline", s.handleSparkline)
			r.Get("/metrics/series", s.handleMetricSeries)
			r.Get("/channels", s.handleListChannels)
			r.Get("/maps/{mapID}/alerts", s.handleGetMapAlerts)
			r.Get("/ssh-keys", s.handleListSSHKeys)
			r.Get("/probes", s.handleListProbes)
			r.Get("/service-templates", s.handleListServiceTemplates)
			r.Get("/service-templates/{tplID}/export", s.handleExportServiceTemplate)
			r.Get("/notes", s.handleListNotes)
			r.Get("/settings", s.handleGetSettings)
			r.Get("/capabilities", s.handleGetCapabilities)
			r.Get("/device-types", s.handleListDeviceTypes)
			r.Get("/gallery", s.handleListGallery)
			r.Get("/gallery/{imageID}/raw", s.handleGetGalleryRaw)
			r.Get("/tools", s.handleListTools)
			r.Get("/outages", s.handleListOutages)
			r.Get("/manufacturers", s.handleListManufacturers)
			r.Get("/device-models", s.handleListDeviceModels)
			r.Get("/module-types", s.handleListModuleTypes)
			r.Get("/devices/{deviceID}/modules", s.handleListDeviceModules)
			r.Get("/racks", s.handleListRacks)
			r.Get("/racks/{rackID}/units", s.handleListRackUnits)
			r.Get("/ipam/folders", s.handleListIpamFolders)
			r.Get("/ipam/prefixes", s.handleListIpamPrefixes)
			r.Get("/ipam/prefixes/{prefixID}/hosts", s.handleGetIpamPrefixHosts)
			r.Post("/devices/{deviceID}/ping", s.handlePingDevice)
			r.Post("/devices/{deviceID}/snmp-walk", s.handleDeviceSNMPWalk)
			r.Post("/devices/{deviceID}/bgp-scan", s.handleDeviceBGPScan)
			r.Post("/devices/{deviceID}/onu-scan", s.handleDeviceONUScan)
			r.Post("/devices/{deviceID}/tools/{toolID}/run", s.handleRunDeviceTool)
			r.With(s.requireVaultAccess).Post("/devices/{deviceID}/winbox-launch", s.handleWinboxLaunch)
			r.Post("/devices/{deviceID}/browser-launch", s.handleBrowserLaunch)

			// Escrita operacional (Superuser ou usuário com permissão 'write' em tenant)
			r.Group(func(r chi.Router) {
				r.Use(s.requireAnyWrite)

				r.Post("/maps", s.handleCreateMap)
				r.Patch("/maps/{mapID}", s.handleUpdateMap)
				r.Delete("/maps/{mapID}", s.handleDeleteMap)
				r.Put("/maps/{mapID}/alerts", s.handleSetMapAlerts)
				r.Post("/maps/{mapID}/layers", s.handleCreateLayer)
				r.Patch("/layers/{layerID}", s.handleUpdateLayer)
				r.Delete("/layers/{layerID}", s.handleDeleteLayer)

				r.Post("/devices", s.handleCreateDevice)
				r.Put("/devices/{deviceID}", s.handleUpdateDevice)
				r.Patch("/devices/{deviceID}/toggle", s.handleToggleDevice)
				r.Delete("/devices/{deviceID}", s.handleDeleteDevice)
				r.Post("/snmp-profiles", s.handleCreateSNMPProfile)
				r.Post("/devices/{deviceID}/probes", s.handleAddDeviceProbe)
				r.Post("/service-templates/{tplID}/apply/{deviceID}", s.handleApplyServiceTemplateToDevice)
				r.Patch("/device-probes/{dpID}", s.handleUpdateDeviceProbe)
				r.Delete("/device-probes/{dpID}", s.handleDeleteDeviceProbe)

				r.Post("/maps/{mapID}/nodes", s.handleAddMapNode)
				r.Patch("/nodes/{nodeID}", s.handleUpdateMapNode)
				r.Patch("/nodes/{nodeID}/position", s.handleUpdateNodePosition)
				r.Patch("/nodes/{nodeID}/size", s.handleUpdateNodeSize)
				r.Post("/nodes/{nodeID}/replace", s.handleReplaceMapNode)
				r.Delete("/nodes/{nodeID}", s.handleDeleteMapNode)
				r.Post("/gallery", s.handleUploadGallery)
				r.Delete("/gallery/{imageID}", s.handleDeleteGallery)
				r.Post("/maps/{mapID}/groups", s.handleCreateGroup)
				r.Patch("/groups/{groupID}", s.handleUpdateGroup)
				r.Delete("/groups/{groupID}", s.handleDeleteGroup)
				r.Post("/maps/{mapID}/links", s.handleCreateLink)
				r.Patch("/links/{linkID}", s.handleUpdateLink)
				r.Post("/links/{linkID}/swap", s.handleSwapLinkNodes)
				r.Delete("/links/{linkID}", s.handleDeleteLink)
				r.Post("/maps/{mapID}/lags", s.handleCreateLag)
				r.Post("/maps/{mapID}/lags/attach", s.handleAttachLagToMap)
				r.Get("/lags", s.handleListLags)
				r.Get("/lags/match", s.handleMatchLags)
				r.Get("/lags/{lagID}/members", s.handleListLagMembers)
				r.Patch("/lags/{lagID}", s.handleUpdateLag)
				r.Delete("/lags/{lagID}", s.handleDeleteLag)
				r.Delete("/lags/{lagID}/links/{linkID}", s.handleRemoveLinkFromLag)
				r.Post("/notes", s.handleCreateNote)
				r.Patch("/notes/{noteID}", s.handleUpdateNote)
				r.Delete("/notes/{noteID}", s.handleDeleteNote)

				// DCIM: Fabricantes, Modelos, Módulos & Racks
				r.Post("/manufacturers", s.handleCreateManufacturer)
				r.Put("/manufacturers/{id}", s.handleUpdateManufacturer)
				r.Delete("/manufacturers/{id}", s.handleDeleteManufacturer)
				r.Post("/device-models", s.handleCreateDeviceModel)
				r.Put("/device-models/{id}", s.handleUpdateDeviceModel)
				r.Delete("/device-models/{id}", s.handleDeleteDeviceModel)
				r.Post("/module-types", s.handleCreateModuleType)
				r.Delete("/module-types/{id}", s.handleDeleteModuleType)
				r.Post("/devices/{deviceID}/modules", s.handleInstallDeviceModule)
				r.Delete("/device-modules/{id}", s.handleRemoveDeviceModule)
				r.Post("/racks", s.handleCreateRack)
				r.Put("/racks/{rackID}", s.handleUpdateRack)
				r.Delete("/racks/{rackID}", s.handleDeleteRack)
				r.Post("/racks/{rackID}/units", s.handleAddRackUnit)
				r.Patch("/rack-units/{unitID}", s.handleMoveRackUnit)
				r.Delete("/rack-units/{unitID}", s.handleDeleteRackUnit)

				// IPAM: Pastas / Redes / Prefixos / Colmeia / Split / Summarize
				r.Post("/ipam/folders", s.handleCreateIpamFolder)
				r.Put("/ipam/folders/{folderID}", s.handleUpdateIpamFolder)
				r.Delete("/ipam/folders/{folderID}", s.handleDeleteIpamFolder)
				r.Post("/ipam/prefixes", s.handleCreateIpamPrefix)
				r.Put("/ipam/prefixes/{prefixID}", s.handleUpdateIpamPrefix)
				r.Delete("/ipam/prefixes/{prefixID}", s.handleDeleteIpamPrefix)
				r.Post("/ipam/prefixes/{prefixID}/addresses", s.handleUpsertIpamAddress)
				r.Delete("/ipam/addresses/{addrID}", s.handleDeleteIpamAddress)
				r.Post("/ipam/prefixes/{prefixID}/split", s.handleSplitIpamPrefix)
				r.Post("/ipam/prefixes/summarize", s.handleSummarizeIpamPrefixes)

				// Integração Zabbix API
				r.Post("/import/zabbix/preview", s.handleZabbixPreview)
				r.Post("/import/zabbix/execute", s.handleZabbixExecute)
			})

			// Administração Global (exclusivo Superuser)
			r.Group(func(r chi.Router) {
				r.Use(s.requireSuperuser)

				r.Get("/users", s.handleListUsers)
				r.Post("/users", s.handleCreateUser)
				r.Put("/users/{userID}", s.handleUpdateUser)
				r.Delete("/users/{userID}", s.handleDeleteUser)

				r.Post("/tenants", s.handleCreateTenant)
				r.Put("/tenants/{tenantID}", s.handleUpdateTenant)
				r.Put("/tenants/{tenantID}/maps", s.handleSetTenantMaps)
				r.Delete("/tenants/{tenantID}", s.handleDeleteTenant)

				r.Post("/devices/merge", s.handleMergeDevices)
				r.Post("/cables/merge", s.handleMergeCables)
				r.Post("/channels", s.handleCreateChannel)
				r.Post("/channels/preview", s.handlePreviewChannel)
				r.Put("/channels/{channelID}", s.handleUpdateChannel)
				r.Delete("/channels/{channelID}", s.handleDeleteChannel)
				r.Post("/channels/{channelID}/test", s.handleTestChannel)
				r.Patch("/channels/{channelID}/toggle", s.handleToggleChannel)
				r.Patch("/channels/{channelID}/toggle-global", s.handleToggleChannelGlobal)
				r.Post("/ssh-keys", s.handleCreateSSHKey)
				r.Delete("/ssh-keys/{keyID}", s.handleDeleteSSHKey)
				r.Post("/probes", s.handleCreateProbe)
				r.Put("/probes/{probeID}", s.handleUpdateProbe)
				r.Delete("/probes/{probeID}", s.handleDeleteProbe)
				r.Post("/service-templates", s.handleCreateServiceTemplate)
				r.Put("/service-templates/{tplID}", s.handleUpdateServiceTemplate)
				r.Delete("/service-templates/{tplID}", s.handleDeleteServiceTemplate)
				r.Post("/service-templates/{tplID}/apply-matching", s.handleApplyServiceTemplateMatching)
				r.Post("/service-templates/import", s.handleImportServiceTemplate)
				r.Put("/settings", s.handleUpdateSettings)
				r.Post("/device-types", s.handleCreateDeviceType)
				r.Put("/device-types/{slug}", s.handleUpdateDeviceType)
				r.Delete("/device-types/{slug}", s.handleDeleteDeviceType)
				r.Post("/tools", s.handleCreateTool)
				r.Put("/tools/{toolID}", s.handleUpdateTool)
				r.Delete("/tools/{toolID}", s.handleDeleteTool)
				r.Post("/import/dude", s.handleImportDude)
				r.Post("/import/dude/analyze", s.handleAnalyzeDude)
				r.Post("/import/dude/execute", s.handleExecuteDudeImport)
				r.Post("/admin/reset-db", s.handleResetDB)
				r.Get("/admin/export-backup", s.handleExportBackup)
				r.Post("/admin/import-backup", s.handleImportBackup)
			})
		})
	})

	// Proxy reverso para o Sidecar WinBox v4 Web (noVNC HTTP + WebSocket)
	winboxURL := strings.TrimRight(os.Getenv("NOC_WINBOX_URL"), "/")
	if winboxURL == "" {
		winboxURL = "http://winbox-web:6080"
	}
	if u, perr := url.Parse(winboxURL); perr == nil {
		proxy := httputil.NewSingleHostReverseProxy(u)
		r.With(s.requireAuth).HandleFunc("/winbox-web/*", func(w http.ResponseWriter, req *http.Request) {
			req.URL.Path = strings.TrimPrefix(req.URL.Path, "/winbox-web")
			if req.URL.Path == "" {
				req.URL.Path = "/"
			}
			proxy.ServeHTTP(w, req)
		})
		r.With(s.requireAuth).HandleFunc("/websockify", func(w http.ResponseWriter, req *http.Request) {
			proxy.ServeHTTP(w, req)
		})
	}

	// Proxy reverso para o Sidecar Chrome Web (noVNC HTTP + WebSocket)
	browserURL := strings.TrimRight(os.Getenv("NOC_BROWSER_URL"), "/")
	if browserURL == "" {
		browserURL = "http://browser-web:6080"
	}
	if bu, berr := url.Parse(browserURL); berr == nil {
		bproxy := httputil.NewSingleHostReverseProxy(bu)
		r.With(s.requireAuth).HandleFunc("/browser-web/*", func(w http.ResponseWriter, req *http.Request) {
			req.URL.Path = strings.TrimPrefix(req.URL.Path, "/browser-web")
			if req.URL.Path == "" {
				req.URL.Path = "/"
			}
			bproxy.ServeHTTP(w, req)
		})
	}

	// Proxy reverso HTTP/HTTPS/WebSocket nativo para acesso web a equipamentos internos
	r.With(s.requireAuth).HandleFunc("/_dp/{deviceID}", s.handleDeviceWebProxy)
	r.With(s.requireAuth).HandleFunc("/_dp/{deviceID}/*", s.handleDeviceWebProxy)

	// Frontend embutido (SPA fallback + Referer fallback para equipamentos via /_dp/{id}/)
	r.HandleFunc("/*", func(w http.ResponseWriter, req *http.Request) {
		p := req.URL.Path
		if !strings.HasPrefix(p, "/api/") && !strings.HasPrefix(p, "/assets/") && !strings.HasPrefix(p, "/winbox-web/") && !strings.HasPrefix(p, "/browser-web/") && !strings.HasPrefix(p, "/_dp/") {
			if devID, ok := extractDeviceProxyIDFromReferer(req.Header.Get("Referer")); ok {
				s.requireAuth(http.HandlerFunc(func(rw http.ResponseWriter, rq *http.Request) {
					s.serveDeviceWebProxy(rw, rq, devID, false)
				})).ServeHTTP(w, req)
				return
			}
		}
		if staticFS != nil {
			staticFS.ServeHTTP(w, req)
			return
		}
		http.NotFound(w, req)
	})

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
		"status":  "ok",
		"version": version.Version,
		"time":    time.Now().Unix(),
	})
}

func (s *Server) handleWinboxLaunch(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil || devID <= 0 {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	var ip string
	var port int
	if err := s.store.Noc.QueryRow(`SELECT primary_ip, COALESCE(winbox_port, 8291) FROM devices WHERE id = ?`, devID).Scan(&ip, &port); err != nil {
		writeErr(w, http.StatusNotFound, "device não encontrado")
		return
	}
	if port <= 0 {
		port = 8291
	}
	target := ip
	if ip != "" && port != 8291 {
		target = net.JoinHostPort(ip, strconv.Itoa(port))
	}

	var username string
	var passEnc []byte
	_ = s.store.Noc.QueryRow(`
		SELECT username, password_enc FROM device_credentials
		WHERE device_id = ?
		LIMIT 1`, devID,
	).Scan(&username, &passEnc)

	password := ""
	if len(passEnc) > 0 && s.cipher != nil {
		if dec, derr := s.cipher.Decrypt(passEnc); derr == nil {
			password = string(dec)
		}
	}

	var bodyReq struct {
		Width  int    `json:"width"`
		Height int    `json:"height"`
		Theme  string `json:"theme"`
	}
	_ = json.NewDecoder(r.Body).Decode(&bodyReq)

	uid := "default"
	if au := currentUser(r.Context()); au != nil && au.ID > 0 {
		uid = strconv.FormatInt(au.ID, 10)
	}

	launcherURL := strings.TrimRight(os.Getenv("NOC_WINBOX_LAUNCHER_URL"), "/")
	if launcherURL == "" {
		launcherURL = "http://winbox-web:6081"
	}
	payload, _ := json.Marshal(map[string]any{
		"user_id":  uid,
		"width":    bodyReq.Width,
		"height":   bodyReq.Height,
		"theme":    bodyReq.Theme,
		"target":   target,
		"username": username,
		"password": password,
	})
	client := &http.Client{Timeout: 8 * time.Second}
	resp, perr := client.Post(launcherURL+"/launch", "application/json", bytes.NewReader(payload))
	if perr != nil {
		writeErr(w, http.StatusBadGateway, "Sidecar WinBox Web indisponível: "+perr.Error())
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		body, _ := io.ReadAll(resp.Body)
		writeErr(w, http.StatusBadGateway, "Falha no launcher WinBox: "+string(body))
		return
	}
	wsPath := url.QueryEscape(fmt.Sprintf("winbox-web/websockify?token=u_%s", uid))
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"vnc_url": fmt.Sprintf("/winbox-web/vnc.html?autoconnect=1&resize=remote&reconnect=1&path=%s", wsPath),
	})
}

func (s *Server) handleBrowserLaunch(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil || devID <= 0 {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	var ip string
	var webPort, webHTTPS int
	if err := s.store.Noc.QueryRow(
		`SELECT primary_ip, COALESCE(web_port, 80), COALESCE(web_https, 0) FROM devices WHERE id = ?`, devID,
	).Scan(&ip, &webPort, &webHTTPS); err != nil {
		writeErr(w, http.StatusNotFound, "device não encontrado")
		return
	}
	if webPort <= 0 {
		if webHTTPS == 1 {
			webPort = 443
		} else {
			webPort = 80
		}
	}
	scheme := "http"
	if webHTTPS == 1 {
		scheme = "https"
	}
	targetURL := fmt.Sprintf("%s://%s:%d", scheme, ip, webPort)

	var bodyReq struct {
		Width  int `json:"width"`
		Height int `json:"height"`
	}
	_ = json.NewDecoder(r.Body).Decode(&bodyReq)

	uid := "default"
	if au := currentUser(r.Context()); au != nil && au.ID > 0 {
		uid = strconv.FormatInt(au.ID, 10)
	}

	launcherURL := strings.TrimRight(os.Getenv("NOC_BROWSER_LAUNCHER_URL"), "/")
	if launcherURL == "" {
		launcherURL = "http://browser-web:6081"
	}
	payload, _ := json.Marshal(map[string]any{
		"user_id": uid,
		"width":   bodyReq.Width,
		"height":  bodyReq.Height,
		"url":     targetURL,
	})
	client := &http.Client{Timeout: 8 * time.Second}
	resp, perr := client.Post(launcherURL+"/launch", "application/json", bytes.NewReader(payload))
	if perr != nil {
		writeErr(w, http.StatusBadGateway, "Sidecar Chrome Web indisponível: "+perr.Error())
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		body, _ := io.ReadAll(resp.Body)
		writeErr(w, http.StatusBadGateway, "Falha no launcher Chrome: "+string(body))
		return
	}
	wsPath := url.QueryEscape(fmt.Sprintf("browser-web/websockify?token=u_%s", uid))
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":         true,
		"target_url": targetURL,
		"vnc_url":    fmt.Sprintf("/browser-web/vnc.html?autoconnect=1&resize=remote&reconnect=1&path=%s", wsPath),
	})
}

func (s *Server) handleListMaps(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	rows, err := s.store.Noc.Query(`
		SELECT m.id, m.name, m.description, m.parent_map_id, m.tenant_id, m.latitude, m.longitude, m.viewport_x, m.viewport_y, m.viewport_zoom,
		       COALESCE(NULLIF(m.alert_mode, ''), 'inherit'),
		       (SELECT COUNT(DISTINCT mn.device_id) FROM map_nodes mn WHERE mn.map_id = m.id AND mn.device_id IS NOT NULL) AS device_count,
		       (SELECT COUNT(DISTINCT d.id) FROM map_nodes mn JOIN devices d ON d.id = mn.device_id WHERE mn.map_id = m.id AND d.enabled = 1 AND (d.status = 'down' OR EXISTS(SELECT 1 FROM cables c WHERE (c.master_device_id = d.id OR c.slave_device_id = d.id) AND c.oper_status = 'down' AND c.alert_on_down = 1))) AS down_count
		FROM maps m ORDER BY m.id ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	maps := make([]models.Map, 0)
	for rows.Next() {
		var m models.Map
		if err := rows.Scan(&m.ID, &m.Name, &m.Description, &m.ParentMapID, &m.TenantID, &m.Latitude, &m.Longitude, &m.ViewportX, &m.ViewportY, &m.ViewportZoom, &m.AlertMode, &m.DeviceCount, &m.DownCount); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		if u != nil && !u.IsSuperuser {
			if m.TenantID == nil {
				continue
			}
			if _, ok := u.Permissions[*m.TenantID]; !ok {
				continue
			}
		}
		maps = append(maps, m)
	}
	writeJSON(w, http.StatusOK, maps)
}

func (s *Server) handleCreateMap(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		TenantID    *int64 `json:"tenant_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" {
		writeErr(w, http.StatusBadRequest, "nome do mapa é obrigatório")
		return
	}
	now := time.Now().Unix()
	res, err := s.store.Noc.Exec(`INSERT INTO maps (name, description, tenant_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`, req.Name, req.Description, req.TenantID, now, now)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, models.Map{ID: id, Name: req.Name, Description: req.Description, TenantID: req.TenantID, ViewportZoom: 1.0})
}

func (s *Server) handleUpdateMap(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil || mapID <= 0 {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	if !s.canAccessMap(r.Context(), mapID, true) {
		writeErr(w, http.StatusForbidden, "sem permissão de escrita neste mapa")
		return
	}
	var req struct {
		Name      *string  `json:"name"`
		TenantID  *int64   `json:"tenant_id"`
		ClearTen  bool     `json:"clear_tenant"`
		Latitude  *float64 `json:"latitude"`
		Longitude *float64 `json:"longitude"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		_, _ = s.store.Noc.Exec(`UPDATE maps SET name = ?, updated_at = ? WHERE id = ?`, strings.TrimSpace(*req.Name), time.Now().Unix(), mapID)
	}
	if req.Latitude != nil || req.Longitude != nil {
		_, _ = s.store.Noc.Exec(`UPDATE maps SET latitude = ?, longitude = ?, updated_at = ? WHERE id = ?`, req.Latitude, req.Longitude, time.Now().Unix(), mapID)
	}
	if req.ClearTen {
		_, _ = s.store.Noc.Exec(`UPDATE maps SET tenant_id = NULL, updated_at = ? WHERE id = ?`, time.Now().Unix(), mapID)
	} else if req.TenantID != nil {
		_, _ = s.store.Noc.Exec(`UPDATE maps SET tenant_id = ?, updated_at = ? WHERE id = ?`, *req.TenantID, time.Now().Unix(), mapID)
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteMap(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil || mapID <= 0 {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	if !s.canAccessMap(r.Context(), mapID, true) {
		writeErr(w, http.StatusForbidden, "sem permissão de escrita neste mapa")
		return
	}
	deleteOrphans := r.URL.Query().Get("delete_orphan_devices") == "1" || r.URL.Query().Get("delete_orphan_devices") == "true"
	var orphanIDs []int64
	if deleteOrphans {
		if rows, qerr := s.store.Noc.Query(`
			SELECT DISTINCT mn.device_id
			FROM map_nodes mn
			WHERE mn.map_id = ?
			  AND mn.device_id IS NOT NULL
			  AND mn.device_id NOT IN (
				SELECT DISTINCT mn2.device_id FROM map_nodes mn2 WHERE mn2.map_id != ? AND mn2.device_id IS NOT NULL
			  )`, mapID, mapID); qerr == nil {
			defer rows.Close()
			for rows.Next() {
				var did int64
				if rows.Scan(&did) == nil && did > 0 {
					orphanIDs = append(orphanIDs, did)
				}
			}
		}
	}
	if _, err := s.store.Noc.Exec(`DELETE FROM maps WHERE id = ?`, mapID); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	deletedDevices := 0
	for _, did := range orphanIDs {
		if res, derr := s.store.Noc.Exec(`DELETE FROM devices WHERE id = ?`, did); derr == nil {
			if aff, _ := res.RowsAffected(); aff > 0 {
				deletedDevices++
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted_devices": deletedDevices})
}

func (s *Server) handleGetMapAlerts(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil || mapID <= 0 {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	if !s.canAccessMap(r.Context(), mapID, false) {
		writeErr(w, http.StatusForbidden, "sem permissão para visualizar este mapa")
		return
	}
	var mode string
	if err := s.store.Noc.QueryRow(`SELECT COALESCE(NULLIF(alert_mode, ''), 'inherit') FROM maps WHERE id = ?`, mapID).Scan(&mode); err != nil {
		writeErr(w, http.StatusNotFound, "mapa não encontrado")
		return
	}
	ids := make([]int64, 0)
	if rows, rerr := s.store.Noc.Query(`SELECT channel_id FROM map_alert_channels WHERE map_id = ? ORDER BY channel_id`, mapID); rerr == nil {
		defer rows.Close()
		for rows.Next() {
			var cid int64
			if rows.Scan(&cid) == nil {
				ids = append(ids, cid)
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"alert_mode": mode, "channel_ids": ids})
}

func (s *Server) handleSetMapAlerts(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil || mapID <= 0 {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	if !s.canAccessMap(r.Context(), mapID, true) {
		writeErr(w, http.StatusForbidden, "sem permissão de escrita neste mapa")
		return
	}
	var req struct {
		AlertMode  string  `json:"alert_mode"`
		ChannelIDs []int64 `json:"channel_ids"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if req.AlertMode != "inherit" && req.AlertMode != "custom" && req.AlertMode != "disabled" {
		req.AlertMode = "inherit"
	}
	_, err = s.store.Noc.Exec(`UPDATE maps SET alert_mode = ?, updated_at = ? WHERE id = ?`, req.AlertMode, time.Now().Unix(), mapID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM map_alert_channels WHERE map_id = ?`, mapID)
	if req.AlertMode == "custom" {
		for _, cid := range req.ChannelIDs {
			_, _ = s.store.Noc.Exec(`INSERT OR IGNORE INTO map_alert_channels (map_id, channel_id) VALUES (?, ?)`, mapID, cid)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "alert_mode": req.AlertMode})
}

func (s *Server) handleGetTopology(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	if !s.canAccessMap(r.Context(), mapID, false) {
		writeErr(w, http.StatusForbidden, "sem permissão para visualizar este mapa")
		return
	}

	var topo models.MapTopology
	err = s.store.Noc.QueryRow(
		`SELECT id, name, description, parent_map_id, tenant_id, latitude, longitude, viewport_x, viewport_y, viewport_zoom FROM maps WHERE id = ?`, mapID,
	).Scan(&topo.Map.ID, &topo.Map.Name, &topo.Map.Description, &topo.Map.ParentMapID, &topo.Map.TenantID, &topo.Map.Latitude, &topo.Map.Longitude, &topo.Map.ViewportX, &topo.Map.ViewportY, &topo.Map.ViewportZoom)
	if err != nil {
		writeErr(w, http.StatusNotFound, "mapa não encontrado")
		return
	}

	// Camadas do mapa
	topo.Layers = make([]models.MapLayer, 0)
	if lyRows, lyErr := s.store.Noc.Query(`SELECT id, map_id, name, sort_order, visible FROM map_layers WHERE map_id = ? ORDER BY sort_order ASC, id ASC`, mapID); lyErr == nil {
		defer lyRows.Close()
		for lyRows.Next() {
			var ly models.MapLayer
			var visInt int
			if lyRows.Scan(&ly.ID, &ly.MapID, &ly.Name, &ly.SortOrder, &visInt) == nil {
				ly.Visible = visInt == 1
				topo.Layers = append(topo.Layers, ly)
			}
		}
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
		SELECT mn.id, mn.map_id, mn.node_kind, mn.device_id, mn.target_map_id, COALESCE(tm.name, ''), tm.latitude, tm.longitude,
		       COALESCE((SELECT COUNT(DISTINCT mn2.device_id) FROM map_nodes mn2 WHERE mn2.map_id = mn.target_map_id AND mn2.device_id IS NOT NULL), 0),
		       COALESCE((SELECT COUNT(DISTINCT d2.id) FROM map_nodes mn2 JOIN devices d2 ON d2.id = mn2.device_id WHERE mn2.map_id = mn.target_map_id AND d2.enabled = 1 AND (d2.status = 'down' OR EXISTS(SELECT 1 FROM cables c2 WHERE (c2.master_device_id = d2.id OR c2.slave_device_id = d2.id) AND c2.oper_status = 'down' AND c2.alert_on_down = 1))), 0),
		       mn.group_id, mn.layer_id, mn.x, mn.y, mn.custom_label, mn.badge, COALESCE(mn.device_type, ''),
		       COALESCE(mn.vendor, ''), COALESCE(mn.model, ''), COALESCE(mn.serial_number, ''), COALESCE(mn.notes, ''), mn.latitude, mn.longitude,
		       mn.image_id, COALESCE(mn.width, 160), COALESCE(mn.height, 120), COALESCE(mn.show_border, 1), COALESCE(mn.lock_aspect, 1),
		       mn.cable_id, mn.lag_id, COALESCE(mn.chart_hours, 6),
		       d.id, d.name, d.primary_ip, d.device_type, d.vendor, d.model, d.status, d.latency_ms, COALESCE(d.uptime_s, 0), d.latitude, d.longitude, d.ssh_port, d.winbox_port, d.web_port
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
			var devLatMs, devLat, devLng sql.NullFloat64
			var sshPort, winboxPort, webPort, devUptimeS sql.NullInt64
			var showBorderInt, lockAspectInt int
			if err := nRows.Scan(&n.ID, &n.MapID, &n.NodeKind, &n.DeviceID, &n.TargetMapID, &n.TargetMapName, &n.TargetMapLat, &n.TargetMapLng,
				&n.TargetMapDeviceCount, &n.TargetMapDownCount,
				&n.GroupID, &n.LayerID, &n.X, &n.Y, &n.CustomLabel, &n.Badge, &n.DeviceType,
				&n.Vendor, &n.Model, &n.SerialNumber, &n.Notes, &n.Latitude, &n.Longitude,
				&n.ImageID, &n.Width, &n.Height, &showBorderInt, &lockAspectInt,
				&n.CableID, &n.LagID, &n.ChartHours,
				&devID, &devName, &devIP, &devType, &devVendor, &devModel, &devStatus, &devLatMs, &devUptimeS, &devLat, &devLng, &sshPort, &winboxPort, &webPort); err == nil {
				n.ShowBorder = showBorderInt != 0
				n.LockAspect = lockAspectInt != 0
				if n.ImageID != nil && *n.ImageID > 0 {
					n.ImageURL = fmt.Sprintf("/api/gallery/%d/raw", *n.ImageID)
				}
				if devID.Valid {
					var latPtr, lngPtr *float64
					if devLat.Valid {
						v := devLat.Float64
						latPtr = &v
					}
					if devLng.Valid {
						v := devLng.Float64
						lngPtr = &v
					}
					n.Device = &models.Device{
						ID:         devID.Int64,
						Name:       devName.String,
						PrimaryIP:  devIP.String,
						DeviceType: devType.String,
						Vendor:     devVendor.String,
						Model:      devModel.String,
						Status:     devStatus.String,
						LatencyMs:  devLatMs.Float64,
						UptimeS:    devUptimeS.Int64,
						Latitude:   latPtr,
						Longitude:  lngPtr,
						SSHPort:    int(sshPort.Int64),
						WinboxPort: int(winboxPort.Int64),
						WebPort:    int(webPort.Int64),
					}
				}
				topo.Nodes = append(topo.Nodes, n)
			}
		}
		// Carrega rótulos de serviços/probes ativos e cabos DOWN para exibir no popup e badge do nó
		labelsByDev := make(map[int64][]models.ProbeLabel)
		downCntByDev := make(map[int64]int)
		if lRows, lerr := s.store.Noc.Query(`
			SELECT dp.device_id, p.name, dp.last_value, dp.status
			FROM device_probes dp
			JOIN probes p ON p.id = dp.probe_id
			JOIN map_nodes mn ON mn.device_id = dp.device_id
			WHERE mn.map_id = ? AND dp.enabled = 1
			ORDER BY p.name ASC`, mapID); lerr == nil {
			for lRows.Next() {
				var did int64
				var lb models.ProbeLabel
				if lRows.Scan(&did, &lb.Name, &lb.Value, &lb.Status) == nil {
					if lb.Status == "down" {
						downCntByDev[did]++
					}
					if lb.Value != "" || lb.Status == "down" {
						if lb.Value == "" {
							lb.Value = "DOWN"
						}
						labelsByDev[did] = append(labelsByDev[did], lb)
					}
				}
			}
			lRows.Close()
		}
		if cRows, cerr := s.store.Noc.Query(`
			SELECT DISTINCT c.master_device_id, COALESCE(c.slave_device_id, 0), COALESCE(NULLIF(c.src_if_name, ''), 'Cabo #' || c.id)
			FROM cables c
			JOIN map_nodes mn ON (mn.device_id = c.master_device_id OR mn.device_id = c.slave_device_id)
			WHERE mn.map_id = ? AND c.oper_status = 'down' AND c.alert_on_down = 1`, mapID); cerr == nil {
			for cRows.Next() {
				var mID, sID int64
				var ifNm string
				if cRows.Scan(&mID, &sID, &ifNm) == nil {
					lb := models.ProbeLabel{Name: "Cabo " + ifNm, Value: "DOWN", Status: "down"}
					if mID > 0 {
						downCntByDev[mID]++
						labelsByDev[mID] = append(labelsByDev[mID], lb)
					}
					if sID > 0 && sID != mID {
						downCntByDev[sID]++
						labelsByDev[sID] = append(labelsByDev[sID], lb)
					}
				}
			}
			cRows.Close()
		}
		for idx := range topo.Nodes {
			if topo.Nodes[idx].Device != nil {
				did := topo.Nodes[idx].Device.ID
				if lbs, ok := labelsByDev[did]; ok {
					topo.Nodes[idx].Device.ProbeLabels = lbs
				}
				if cnt := downCntByDev[did]; cnt > 0 {
					topo.Nodes[idx].Device.DownItemsCount = cnt
				}
			}
		}
	}

	// Links (com suporte a cabos globais reutilizáveis e LAGs)
	lRows, err := s.store.Noc.Query(`
		SELECT l.id, l.map_id, l.cable_id, l.src_node_id, l.dst_node_id,
		       COALESCE(c.master_device_id, l.master_device_id),
		       COALESCE(c.slave_device_id, l.slave_device_id),
		       COALESCE(c.src_if_index, l.src_if_index),
		       COALESCE(c.src_if_name, l.src_if_name),
		       COALESCE(l.src_if_label, ''),
		       COALESCE(c.dst_if_index, l.dst_if_index),
		       COALESCE(c.dst_if_name, l.dst_if_name),
		       COALESCE(l.dst_if_label, ''),
		       l.curve_offset,
		       COALESCE(c.link_type, l.link_type),
		       COALESCE(c.speed_mbps, l.speed_mbps),
		       COALESCE(c.ddm_enabled, l.ddm_enabled),
		       COALESCE(c.ddm_vendor, l.ddm_vendor),
		       COALESCE(c.dst_ddm_enabled, 0),
		       COALESCE(c.dst_ddm_vendor, 'auto'),
		       COALESCE(c.rx_bps, l.rx_bps),
		       COALESCE(c.tx_bps, l.tx_bps),
		       COALESCE(c.rx_dbm, l.rx_dbm),
		       COALESCE(c.tx_dbm, l.tx_dbm),
		       c.dst_rx_dbm,
		       c.dst_tx_dbm,
		       COALESCE(c.oper_status, l.oper_status),
		       COALESCE(c.alert_on_down, l.alert_on_down, 0),
		       l.lag_id, COALESCE(lg.name, ''), COALESCE(lg.color, ''), l.layer_id
		FROM links l
		LEFT JOIN cables c ON c.id = l.cable_id
		LEFT JOIN lags lg ON lg.id = l.lag_id
		WHERE l.map_id = ?`, mapID)
	if err == nil {
		defer lRows.Close()
		topo.Links = make([]models.Link, 0)
		for lRows.Next() {
			var l models.Link
			var ddmInt, dstDdmInt, alertOnInt int
			var lagID sql.NullInt64
			if err := lRows.Scan(&l.ID, &l.MapID, &l.CableID, &l.SrcNodeID, &l.DstNodeID, &l.MasterDeviceID, &l.SlaveDeviceID, &l.SrcIfIndex, &l.SrcIfName, &l.SrcIfLabel, &l.DstIfIndex, &l.DstIfName, &l.DstIfLabel,
				&l.CurveOffset, &l.LinkType, &l.SpeedMbps, &ddmInt, &l.DDMVendor, &dstDdmInt, &l.DstDDMVendor, &l.RxBps, &l.TxBps, &l.RxDbm, &l.TxDbm, &l.DstRxDbm, &l.DstTxDbm, &l.OperStatus, &alertOnInt,
				&lagID, &l.LagName, &l.LagColor, &l.LayerID); err == nil {
				l.DDMEnabled = ddmInt == 1
				l.DstDDMEnabled = dstDdmInt == 1
				l.AlertOnDown = alertOnInt == 1
				if lagID.Valid {
					v := lagID.Int64
					l.LagID = &v
				}
				topo.Links = append(topo.Links, l)
			}
		}
	}

	// LAGs do mapa (inclui LAGs criados neste mapa ou reaproveitados por links deste mapa)
	lgRows, err := s.store.Noc.Query(`
		SELECT id, map_id, name, COALESCE(NULLIF(group_mode, ''), 'lag'), color, master_device_id, if_index, if_name, rx_bps, tx_bps
		FROM lags
		WHERE map_id = ? OR id IN (SELECT DISTINCT lag_id FROM links WHERE map_id = ? AND lag_id IS NOT NULL)`, mapID, mapID)
	if err == nil {
		defer lgRows.Close()
		topo.Lags = make([]models.Lag, 0)
		for lgRows.Next() {
			var lg models.Lag
			if lgRows.Scan(&lg.ID, &lg.MapID, &lg.Name, &lg.GroupMode, &lg.Color, &lg.MasterDeviceID, &lg.IfIndex, &lg.IfName, &lg.RxBps, &lg.TxBps) == nil {
				topo.Lags = append(topo.Lags, lg)
			}
		}
	}

	writeJSON(w, http.StatusOK, topo)
}

func (s *Server) handleListDevices(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`
		SELECT d.id, d.name, d.primary_ip, d.device_type, d.vendor, d.model, d.model_id, COALESCE(dm.u_height, 1), d.serial_number, d.location,
		       d.poll_interval_s, COALESCE(NULLIF(d.fail_threshold, 0), 3), COALESCE(d.alert_delay_s, -1), d.enabled,
		       d.ssh_port, d.winbox_port, d.web_port, d.web_https, d.status, d.last_seen_at, d.latency_ms, d.packet_loss, COALESCE(d.uptime_s, 0),
		       EXISTS(SELECT 1 FROM device_credentials dc WHERE dc.device_id = d.id) AS has_creds,
		       (SELECT COUNT(*) FROM device_probes dp WHERE dp.device_id = d.id AND dp.enabled = 1) AS probe_count,
		       COALESCE((SELECT GROUP_CONCAT(DISTINCT m.name) FROM map_nodes mn JOIN maps m ON m.id = mn.map_id WHERE mn.device_id = d.id), '') AS map_names
		FROM devices d
		LEFT JOIN device_models dm ON dm.id = d.model_id
		ORDER BY d.name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	list := make([]models.Device, 0)
	for rows.Next() {
		var d models.Device
		var modelID sql.NullInt64
		var enabledInt, webHTTPSInt, hasCreds int
		var mapNamesStr string
		if err := rows.Scan(&d.ID, &d.Name, &d.PrimaryIP, &d.DeviceType, &d.Vendor, &d.Model, &modelID, &d.UHeight, &d.SerialNumber, &d.Location,
			&d.PollIntervalS, &d.FailThreshold, &d.AlertDelayS, &enabledInt,
			&d.SSHPort, &d.WinboxPort, &d.WebPort, &webHTTPSInt, &d.Status, &d.LastSeenAt, &d.LatencyMs, &d.PacketLoss, &d.UptimeS,
			&hasCreds, &d.ProbeCount, &mapNamesStr); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		if modelID.Valid {
			v := modelID.Int64
			d.ModelID = &v
		}
		d.Enabled = enabledInt == 1
		d.WebHTTPS = webHTTPSInt == 1
		d.HasCreds = hasCreds == 1
		if mapNamesStr != "" {
			d.MapNames = strings.Split(mapNamesStr, ",")
		}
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
		NodeKind    string  `json:"node_kind"`
		DeviceID    int64   `json:"device_id"`
		TargetMapID *int64  `json:"target_map_id"`
		LayerID     *int64  `json:"layer_id"`
		X           float64 `json:"x"`
		Y           float64 `json:"y"`
		CustomLabel  string  `json:"custom_label"`
		Badge        string  `json:"badge"`
		DeviceType   string  `json:"device_type"`
		Vendor       string  `json:"vendor"`
		Model        string  `json:"model"`
		SerialNumber string   `json:"serial_number"`
		Notes        string   `json:"notes"`
		Latitude     *float64 `json:"latitude"`
		Longitude    *float64 `json:"longitude"`
		ImageID      *int64   `json:"image_id"`
		Width        float64  `json:"width"`
		Height       float64  `json:"height"`
		ShowBorder   *bool    `json:"show_border"`
		LockAspect   *bool    `json:"lock_aspect"`
		CableID      *int64   `json:"cable_id"`
		LagID        *int64   `json:"lag_id"`
		ChartHours   int      `json:"chart_hours"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if req.NodeKind == "submap" {
		if req.TargetMapID == nil || *req.TargetMapID <= 0 {
			writeErr(w, http.StatusBadRequest, "target_map_id é obrigatório para submap")
			return
		}
		res, err := s.store.Noc.Exec(
			`INSERT INTO map_nodes (map_id, node_kind, target_map_id, layer_id, x, y, custom_label, badge, device_type) VALUES (?, 'submap', ?, ?, ?, ?, ?, ?, ?)`,
			mapID, *req.TargetMapID, req.LayerID, req.X, req.Y, strings.TrimSpace(req.CustomLabel), strings.TrimSpace(req.Badge), strings.TrimSpace(req.DeviceType),
		)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		id, _ := res.LastInsertId()
		writeJSON(w, http.StatusCreated, map[string]any{"id": id})
		return
	}
	if req.NodeKind == "cable_chart" {
		if (req.CableID == nil || *req.CableID <= 0) && (req.LagID == nil || *req.LagID <= 0) {
			writeErr(w, http.StatusBadRequest, "cable_id ou lag_id é obrigatório para nó gráfico de cabo")
			return
		}
		wVal := req.Width
		if wVal <= 0 {
			wVal = 290
		}
		hVal := req.Height
		if hVal <= 0 {
			hVal = 150
		}
		chHours := req.ChartHours
		if chHours <= 0 {
			chHours = 6
		}
		res, err := s.store.Noc.Exec(
			`INSERT INTO map_nodes (map_id, node_kind, layer_id, x, y, custom_label, width, height, cable_id, lag_id, chart_hours) VALUES (?, 'cable_chart', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			mapID, req.LayerID, req.X, req.Y, strings.TrimSpace(req.CustomLabel), wVal, hVal, req.CableID, req.LagID, chHours,
		)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		id, _ := res.LastInsertId()
		writeJSON(w, http.StatusCreated, map[string]any{"id": id})
		return
	}
	if req.NodeKind == "image" {
		if req.ImageID == nil || *req.ImageID <= 0 {
			writeErr(w, http.StatusBadRequest, "image_id é obrigatório para nó de imagem")
			return
		}
		wVal := req.Width
		if wVal <= 0 {
			wVal = 160
		}
		hVal := req.Height
		if hVal <= 0 {
			hVal = 120
		}
		showBorder := 1
		if req.ShowBorder != nil && !*req.ShowBorder {
			showBorder = 0
		}
		lockAspect := 1
		if req.LockAspect != nil && !*req.LockAspect {
			lockAspect = 0
		}
		res, err := s.store.Noc.Exec(
			`INSERT INTO map_nodes (map_id, node_kind, layer_id, x, y, custom_label, notes, image_id, width, height, show_border, lock_aspect) VALUES (?, 'image', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			mapID, req.LayerID, req.X, req.Y, strings.TrimSpace(req.CustomLabel), strings.TrimSpace(req.Notes), *req.ImageID, wVal, hVal, showBorder, lockAspect,
		)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		id, _ := res.LastInsertId()
		writeJSON(w, http.StatusCreated, map[string]any{"id": id})
		return
	}
	if req.NodeKind == "static" || req.NodeKind == "network" || req.NodeKind == "hub" {
		lbl := strings.TrimSpace(req.CustomLabel)
		if lbl == "" {
			if req.NodeKind == "network" {
				lbl = "Network"
			} else if req.NodeKind == "hub" {
				lbl = "Hub / Bridge"
			} else {
				lbl = "Nota"
			}
		}
		res, err := s.store.Noc.Exec(
			`INSERT INTO map_nodes (map_id, node_kind, layer_id, x, y, custom_label, badge, device_type, vendor, model, serial_number, notes, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			mapID, req.NodeKind, req.LayerID, req.X, req.Y, lbl, strings.TrimSpace(req.Badge), strings.TrimSpace(req.DeviceType),
			strings.TrimSpace(req.Vendor), strings.TrimSpace(req.Model), strings.TrimSpace(req.SerialNumber), strings.TrimSpace(req.Notes), req.Latitude, req.Longitude,
		)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		id, _ := res.LastInsertId()
		writeJSON(w, http.StatusCreated, map[string]any{"id": id})
		return
	}
	if req.DeviceID == 0 {
		writeErr(w, http.StatusBadRequest, "device_id é obrigatório")
		return
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO map_nodes (map_id, node_kind, device_id, layer_id, x, y, custom_label, badge) VALUES (?, 'device', ?, ?, ?, ?, ?, ?)`,
		mapID, req.DeviceID, req.LayerID, req.X, req.Y, req.CustomLabel, strings.TrimSpace(req.Badge),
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

func (s *Server) handleUpdateNodeSize(w http.ResponseWriter, r *http.Request) {
	nodeID, err := strconv.ParseInt(chi.URLParam(r, "nodeID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "nodeID inválido")
		return
	}
	var req struct {
		Width  float64 `json:"width"`
		Height float64 `json:"height"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "payload inválido")
		return
	}
	if req.Width < 16 {
		req.Width = 16
	}
	if req.Height < 16 {
		req.Height = 16
	}
	if _, err := s.store.Noc.Exec(`UPDATE map_nodes SET width = ?, height = ? WHERE id = ?`, req.Width, req.Height, nodeID); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "updated"})
}

func (s *Server) handleReplaceMapNode(w http.ResponseWriter, r *http.Request) {
	fromID, err := strconv.ParseInt(chi.URLParam(r, "nodeID"), 10, 64)
	if err != nil || fromID <= 0 {
		writeErr(w, http.StatusBadRequest, "nodeID inválido")
		return
	}
	var req struct {
		TargetNodeID   int64 `json:"target_node_id"`
		TargetMapID    int64 `json:"target_map_id"`
		TargetDeviceID int64 `json:"target_device_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || (req.TargetNodeID <= 0 && req.TargetMapID <= 0 && req.TargetDeviceID <= 0) {
		writeErr(w, http.StatusBadRequest, "target_node_id, target_map_id ou target_device_id é obrigatório")
		return
	}
	if req.TargetNodeID > 0 && fromID == req.TargetNodeID {
		writeErr(w, http.StatusBadRequest, "selecione um nó diferente para substituir")
		return
	}

	var map1 int64
	var x1, y1 float64
	var layer1, group1 sql.NullInt64
	if err := s.store.Noc.QueryRow(`SELECT map_id, x, y, layer_id, group_id FROM map_nodes WHERE id = ?`, fromID).Scan(&map1, &x1, &y1, &layer1, &group1); err != nil {
		writeErr(w, http.StatusNotFound, "nó de origem não encontrado")
		return
	}
	if !s.canAccessMap(r.Context(), map1, true) {
		writeErr(w, http.StatusForbidden, "sem permissão de escrita neste mapa")
		return
	}

	tx, err := s.store.Noc.Begin()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	targetNodeID := req.TargetNodeID
	if targetNodeID > 0 {
		var map2 int64
		var x2, y2 float64
		var layer2, group2 sql.NullInt64
		if err := tx.QueryRow(`SELECT map_id, x, y, layer_id, group_id FROM map_nodes WHERE id = ?`, targetNodeID).Scan(&map2, &x2, &y2, &layer2, &group2); err != nil {
			writeErr(w, http.StatusNotFound, "nó de destino não encontrado")
			return
		}
		if map1 != map2 {
			writeErr(w, http.StatusBadRequest, "os dois nós devem pertencer ao mesmo mapa")
			return
		}
		// Troca posições/camadas/grupos: o nó substituto assume o lugar do anterior sem deletar o anterior
		if _, err := tx.Exec(`UPDATE map_nodes SET x = ?, y = ?, layer_id = ?, group_id = ? WHERE id = ?`, x1, y1, layer1, group1, targetNodeID); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		if _, err := tx.Exec(`UPDATE map_nodes SET x = ?, y = ?, layer_id = ?, group_id = ? WHERE id = ?`, x2, y2, layer2, group2, fromID); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
	} else if req.TargetMapID > 0 {
		var exists int64
		if err := tx.QueryRow(`SELECT id FROM maps WHERE id = ?`, req.TargetMapID).Scan(&exists); err != nil {
			writeErr(w, http.StatusNotFound, "mapa de destino não encontrado")
			return
		}
		res, err := tx.Exec(
			`INSERT INTO map_nodes (map_id, node_kind, target_map_id, layer_id, group_id, x, y, custom_label, badge, device_type) VALUES (?, 'submap', ?, ?, ?, ?, ?, '', '', '')`,
			map1, req.TargetMapID, layer1, group1, x1, y1,
		)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		targetNodeID, _ = res.LastInsertId()
		if _, err := tx.Exec(`UPDATE map_nodes SET x = ?, y = ? WHERE id = ?`, x1+70, y1+50, fromID); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
	} else if req.TargetDeviceID > 0 {
		var exists int64
		if err := tx.QueryRow(`SELECT id FROM devices WHERE id = ?`, req.TargetDeviceID).Scan(&exists); err != nil {
			writeErr(w, http.StatusNotFound, "dispositivo de destino não encontrado")
			return
		}
		res, err := tx.Exec(
			`INSERT INTO map_nodes (map_id, node_kind, device_id, layer_id, group_id, x, y, custom_label, badge) VALUES (?, 'device', ?, ?, ?, ?, ?, '', '')`,
			map1, req.TargetDeviceID, layer1, group1, x1, y1,
		)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		targetNodeID, _ = res.LastInsertId()
		if _, err := tx.Exec(`UPDATE map_nodes SET x = ?, y = ? WHERE id = ?`, x1+70, y1+50, fromID); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
	}

	// Se houver link direto entre fromID e targetNodeID, inverte as pontas para evitar self-loop
	if _, err := tx.Exec(
		`UPDATE links SET src_node_id = CASE WHEN src_node_id = ? THEN ? ELSE ? END, dst_node_id = CASE WHEN dst_node_id = ? THEN ? ELSE ? END WHERE map_id = ? AND ((src_node_id = ? AND dst_node_id = ?) OR (src_node_id = ? AND dst_node_id = ?))`,
		fromID, targetNodeID, fromID,
		fromID, targetNodeID, fromID,
		map1, fromID, targetNodeID, targetNodeID, fromID,
	); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	// Transfere todos os demais cabos de fromID para targetNodeID
	if _, err := tx.Exec(`UPDATE links SET src_node_id = ? WHERE map_id = ? AND src_node_id = ? AND dst_node_id != ?`, targetNodeID, map1, fromID, targetNodeID); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if _, err := tx.Exec(`UPDATE links SET dst_node_id = ? WHERE map_id = ? AND dst_node_id = ? AND src_node_id != ?`, targetNodeID, map1, fromID, targetNodeID); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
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
		CableID     *int64  `json:"cable_id"`
		LayerID     *int64  `json:"layer_id"`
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
	var cableID int64
	if req.CableID != nil && *req.CableID > 0 {
		cableID = *req.CableID
	} else {
		cRes, cerr := s.store.Noc.Exec(`
			INSERT INTO cables (src_if_name, dst_if_name, link_type, speed_mbps, created_at)
			VALUES (?, ?, ?, ?, ?)`,
			req.SrcIfName, req.DstIfName, req.LinkType, req.SpeedMbps, now,
		)
		if cerr != nil {
			writeErr(w, http.StatusInternalServerError, cerr.Error())
			return
		}
		cableID, _ = cRes.LastInsertId()
	}

	res, err := s.store.Noc.Exec(`
		INSERT INTO links (map_id, cable_id, layer_id, src_node_id, dst_node_id, src_if_name, dst_if_name, curve_offset, link_type, speed_mbps, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		mapID, cableID, req.LayerID, req.SrcNodeID, req.DstNodeID, req.SrcIfName, req.DstIfName, req.CurveOffset, req.LinkType, req.SpeedMbps, now,
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "cable_id": cableID})
}

func (s *Server) handleAnalyzeDude(w http.ResponseWriter, r *http.Request) {
	mr, err := r.MultipartReader()
	if err != nil {
		writeErr(w, http.StatusBadRequest, "erro ao ler upload multipart: "+err.Error())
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
		tmp, err := os.CreateTemp("", "dude-stage-*.db")
		if err != nil {
			_ = part.Close()
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		tmpPath = tmp.Name()
		_, cpErr := io.Copy(tmp, part)
		_ = tmp.Close()
		_ = part.Close()
		if cpErr != nil {
			_ = os.Remove(tmpPath)
			writeErr(w, http.StatusInternalServerError, "erro ao salvar arquivo: "+cpErr.Error())
			return
		}
		break
	}
	if tmpPath == "" {
		writeErr(w, http.StatusBadRequest, "arquivo 'file' não enviado")
		return
	}

	analysis, err := importer.AnalyzeDudeDB(tmpPath)
	if err != nil {
		_ = os.Remove(tmpPath)
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	token := fmt.Sprintf("imp-%d", time.Now().UnixNano())
	s.stagedMu.Lock()
	if s.stagedImports == nil {
		s.stagedImports = make(map[string]string)
	}
	// Limpa eventuais uploads antigos não executados para não acumular temporários
	for k, p := range s.stagedImports {
		_ = os.Remove(p)
		delete(s.stagedImports, k)
	}
	s.stagedImports[token] = tmpPath
	s.stagedMu.Unlock()

	writeJSON(w, http.StatusOK, map[string]any{
		"token":    token,
		"analysis": analysis,
	})
}

func (s *Server) handleExecuteDudeImport(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token        string                 `json:"token"`
		IgnoreWizard bool                   `json:"ignore_wizard"`
		Options      importer.ImportOptions `json:"options"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Token) == "" {
		writeErr(w, http.StatusBadRequest, "token inválido")
		return
	}
	s.stagedMu.Lock()
	tmpPath, ok := s.stagedImports[req.Token]
	if ok {
		delete(s.stagedImports, req.Token)
	}
	s.stagedMu.Unlock()
	if !ok || tmpPath == "" {
		writeErr(w, http.StatusNotFound, "sessão de importação expirada ou não encontrada")
		return
	}
	defer func() { _ = os.Remove(tmpPath) }()

	var (
		summary *importer.ImportSummary
		err     error
	)
	if req.IgnoreWizard {
		summary, err = importer.ImportDudeDB(tmpPath, s.store, s.cipher)
	} else {
		summary, err = importer.ImportDudeDBWithOptions(tmpPath, s.store, s.cipher, req.Options)
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, summary)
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
		"links", "lags", "map_nodes", "map_groups", "maps",
		"device_credentials", "ssh_keys", "device_probes", "probes", "alert_rules",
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

func (s *Server) handleImportBackup(w http.ResponseWriter, r *http.Request) {
	mr, err := r.MultipartReader()
	if err != nil {
		writeErr(w, http.StatusBadRequest, "erro ao ler upload multipart: "+err.Error())
		return
	}
	tmpDir, err := os.MkdirTemp("", "stilldude-restore-*")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer os.RemoveAll(tmpDir)

	var archivePath string
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			writeErr(w, http.StatusBadRequest, "erro no upload: "+err.Error())
			return
		}
		if part.FormName() != "file" {
			_ = part.Close()
			continue
		}
		archivePath = filepath.Join(tmpDir, "backup.tar.gz")
		outF, ferr := os.Create(archivePath)
		if ferr != nil {
			_ = part.Close()
			writeErr(w, http.StatusInternalServerError, ferr.Error())
			return
		}
		_, cpErr := io.Copy(outF, part)
		_ = outF.Close()
		_ = part.Close()
		if cpErr != nil {
			writeErr(w, http.StatusInternalServerError, "erro ao gravar arquivo: "+cpErr.Error())
			return
		}
		break
	}
	if archivePath == "" {
		writeErr(w, http.StatusBadRequest, "arquivo 'file' não enviado")
		return
	}

	af, err := os.Open(archivePath)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer af.Close()

	gz, err := gzip.NewReader(af)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "arquivo inválido (não é .tar.gz): "+err.Error())
		return
	}
	defer gz.Close()

	tr := tar.NewReader(gz)
	var nocExtracted, metExtracted string
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			writeErr(w, http.StatusBadRequest, "erro ao ler pacote tar: "+err.Error())
			return
		}
		if hdr.Typeflag != tar.TypeReg {
			continue
		}
		cleanName := filepath.Clean(hdr.Name)
		if strings.Contains(cleanName, "..") {
			continue
		}
		base := filepath.Base(cleanName)
		if cleanName == "noc.db" || base == "noc.db" {
			dst := filepath.Join(tmpDir, "noc.db")
			if f, ferr := os.Create(dst); ferr == nil {
				_, _ = io.Copy(f, tr)
				_ = f.Close()
				nocExtracted = dst
			}
		} else if cleanName == "metrics.db" || base == "metrics.db" {
			dst := filepath.Join(tmpDir, "metrics.db")
			if f, ferr := os.Create(dst); ferr == nil {
				_, _ = io.Copy(f, tr)
				_ = f.Close()
				metExtracted = dst
			}
		}
	}

	if nocExtracted == "" {
		writeErr(w, http.StatusBadRequest, "noc.db não encontrado dentro do pacote de backup")
		return
	}

	// Valida integridade básica do noc.db antes de substituir o banco ativo
	checkDB, cerr := sql.Open("sqlite", fmt.Sprintf("file:%s?mode=ro", nocExtracted))
	if cerr != nil {
		writeErr(w, http.StatusBadRequest, "noc.db inválido: "+cerr.Error())
		return
	}
	var mapCnt int
	qErr := checkDB.QueryRow(`SELECT COUNT(*) FROM maps`).Scan(&mapCnt)
	_ = checkDB.Close()
	if qErr != nil {
		writeErr(w, http.StatusBadRequest, "noc.db corrompido ou incompatível: "+qErr.Error())
		return
	}

	if err := s.store.ReplaceFromBackup(nocExtracted, metExtracted); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"status":      "ok",
		"has_metrics": metExtracted != "",
		"maps":        mapCnt,
	})
}

func (s *Server) handleExportBackup(w http.ResponseWriter, r *http.Request) {
	includeIcons := r.URL.Query().Get("include_icons") == "1" || r.URL.Query().Get("include_icons") == "true"
	includeMetrics := r.URL.Query().Get("include_metrics") == "1" || r.URL.Query().Get("include_metrics") == "true"
	includeLogs := r.URL.Query().Get("include_logs") == "1" || r.URL.Query().Get("include_logs") == "true"
	tmpDir, err := os.MkdirTemp("", "stilldude-bkp-*")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer os.RemoveAll(tmpDir)

	nocSnap := filepath.Join(tmpDir, "noc.db")
	metSnap := filepath.Join(tmpDir, "metrics.db")
	if _, err := s.store.Noc.Exec(`VACUUM INTO ?`, nocSnap); err != nil {
		writeErr(w, http.StatusInternalServerError, "erro ao exportar noc.db: "+err.Error())
		return
	}
	if includeMetrics {
		if _, err := s.store.Metrics.Exec(`VACUUM INTO ?`, metSnap); err != nil {
			writeErr(w, http.StatusInternalServerError, "erro ao exportar metrics.db: "+err.Error())
			return
		}
	}

	nocName := "stilldude"
	var cfgName string
	if s.store.Noc.QueryRow(`SELECT value FROM global_settings WHERE key = 'noc_name'`).Scan(&cfgName) == nil && strings.TrimSpace(cfgName) != "" {
		nocName = strings.ToLower(sanitizeLogPart(cfgName))
	}
	tsName := time.Now().Format("20060102-150405")
	w.Header().Set("Content-Type", "application/gzip")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-backup-%s.tar.gz"`, nocName, tsName))

	gz := gzip.NewWriter(w)
	defer gz.Close()
	tw := tar.NewWriter(gz)
	defer tw.Close()

	addFileToTar := func(srcPath, tarName string) error {
		st, err := os.Stat(srcPath)
		if err != nil {
			return err
		}
		f, err := os.Open(srcPath)
		if err != nil {
			return err
		}
		defer f.Close()
		hdr := &tar.Header{
			Name:    tarName,
			Size:    st.Size(),
			Mode:    0644,
			ModTime: st.ModTime(),
		}
		if err := tw.WriteHeader(hdr); err != nil {
			return err
		}
		_, err = io.Copy(tw, f)
		return err
	}

	_ = addFileToTar(nocSnap, "noc.db")
	_ = os.Remove(nocSnap)
	if includeMetrics {
		_ = addFileToTar(metSnap, "metrics.db")
		_ = os.Remove(metSnap)
	}
	if includeLogs {
		logDir := filepath.Join(s.store.DataDir, "terminal_logs")
		if entries, lerr := os.ReadDir(logDir); lerr == nil {
			for _, ent := range entries {
				if !ent.IsDir() {
					_ = addFileToTar(filepath.Join(logDir, ent.Name()), "terminal_logs/"+ent.Name())
				}
			}
		}
	}

	if includeIcons {
		if rows, err := s.store.Noc.Query(`SELECT slug, label, shape, color, icon_image FROM device_types`); err == nil {
			defer rows.Close()
			var list []deviceTypeRow
			for rows.Next() {
				var dt deviceTypeRow
				if rows.Scan(&dt.Slug, &dt.Label, &dt.Shape, &dt.Color, &dt.IconImage) == nil {
					list = append(list, dt)
					if strings.HasPrefix(dt.IconImage, "data:") {
						if comma := strings.IndexByte(dt.IconImage, ','); comma > 0 {
							meta := dt.IconImage[:comma]
							rawB64 := dt.IconImage[comma+1:]
							if data, derr := base64.StdEncoding.DecodeString(rawB64); derr == nil {
								ext := ".png"
								if strings.Contains(meta, "svg") {
									ext = ".svg"
								} else if strings.Contains(meta, "jpeg") || strings.Contains(meta, "jpg") {
									ext = ".jpg"
								}
								hdr := &tar.Header{
									Name:    "icons/" + dt.Slug + ext,
									Size:    int64(len(data)),
									Mode:    0644,
									ModTime: time.Now(),
								}
								if tw.WriteHeader(hdr) == nil {
									_, _ = tw.Write(data)
								}
							}
						}
					}
				}
			}
			if rawJSON, jerr := json.MarshalIndent(list, "", "  "); jerr == nil {
				hdr := &tar.Header{
					Name:    "icons/device_types.json",
					Size:    int64(len(rawJSON)),
					Mode:    0644,
					ModTime: time.Now(),
				}
				if tw.WriteHeader(hdr) == nil {
					_, _ = tw.Write(rawJSON)
				}
			}
		}
	}
}

func (s *Server) handleMergeDevices(w http.ResponseWriter, r *http.Request) {
	var req struct {
		TargetID  int64   `json:"target_id"`
		SourceIDs []int64 `json:"source_ids"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.TargetID <= 0 || len(req.SourceIDs) == 0 {
		writeErr(w, http.StatusBadRequest, "target_id e source_ids são obrigatórios")
		return
	}
	tx, err := s.store.Noc.Begin()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	var targetNotes string
	_ = tx.QueryRow(`SELECT COALESCE(notes, '') FROM devices WHERE id = ?`, req.TargetID).Scan(&targetNotes)

	merged := 0
	for _, srcID := range req.SourceIDs {
		if srcID <= 0 || srcID == req.TargetID {
			continue
		}
		var srcNotes string
		_ = tx.QueryRow(`SELECT COALESCE(notes, '') FROM devices WHERE id = ?`, srcID).Scan(&srcNotes)
		if strings.TrimSpace(srcNotes) != "" && !strings.Contains(targetNotes, strings.TrimSpace(srcNotes)) {
			if strings.TrimSpace(targetNotes) != "" {
				targetNotes = strings.TrimSpace(targetNotes) + "\n" + strings.TrimSpace(srcNotes)
			} else {
				targetNotes = strings.TrimSpace(srcNotes)
			}
		}

		_, _ = tx.Exec(`UPDATE OR IGNORE map_nodes SET device_id = ? WHERE device_id = ?`, req.TargetID, srcID)
		_, _ = tx.Exec(`DELETE FROM map_nodes WHERE device_id = ?`, srcID)
		_, _ = tx.Exec(`UPDATE links SET master_device_id = ? WHERE master_device_id = ?`, req.TargetID, srcID)
		_, _ = tx.Exec(`UPDATE links SET slave_device_id = ? WHERE slave_device_id = ?`, req.TargetID, srcID)
		_, _ = tx.Exec(`UPDATE cables SET master_device_id = ? WHERE master_device_id = ?`, req.TargetID, srcID)
		_, _ = tx.Exec(`UPDATE cables SET slave_device_id = ? WHERE slave_device_id = ?`, req.TargetID, srcID)
		_, _ = tx.Exec(`UPDATE lags SET master_device_id = ? WHERE master_device_id = ?`, req.TargetID, srcID)
		_, _ = tx.Exec(`UPDATE OR IGNORE device_probes SET device_id = ? WHERE device_id = ?`, req.TargetID, srcID)
		_, _ = tx.Exec(`DELETE FROM device_probes WHERE device_id = ?`, srcID)
		_, _ = tx.Exec(`UPDATE notes SET entity_id = ? WHERE entity_type = 'device' AND entity_id = ?`, req.TargetID, srcID)
		_, _ = tx.Exec(`DELETE FROM device_credentials WHERE device_id = ?`, srcID)
		if res, derr := tx.Exec(`DELETE FROM devices WHERE id = ?`, srcID); derr == nil {
			if aff, _ := res.RowsAffected(); aff > 0 {
				merged++
			}
		}
	}
	_, _ = tx.Exec(`UPDATE devices SET notes = ?, updated_at = ? WHERE id = ?`, targetNotes, time.Now().Unix(), req.TargetID)
	if err := tx.Commit(); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "merged": merged})
}

func (s *Server) handleGetDevice(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}

	var d models.Device
	var snmpID, tenantID, modelID sql.NullInt64
	var enabledInt, webHTTPSInt int
	err = s.store.Noc.QueryRow(`
		SELECT d.id, d.name, d.primary_ip, d.device_type, d.vendor, d.model, d.model_id, COALESCE(dm.u_height, 1), d.serial_number, d.location, d.notes,
		       d.snmp_profile_id, d.tenant_id, d.latitude, d.longitude, d.poll_interval_s, COALESCE(NULLIF(d.fail_threshold, 0), 3), COALESCE(d.alert_delay_s, -1), d.enabled, COALESCE(NULLIF(d.alert_mode, ''), 'inherit'), d.ssh_port, d.winbox_port, d.web_port, d.web_https,
		       d.status, d.last_seen_at, d.latency_ms, d.packet_loss, COALESCE(d.uptime_s, 0)
		FROM devices d
		LEFT JOIN device_models dm ON dm.id = d.model_id
		WHERE d.id = ?`, devID,
	).Scan(&d.ID, &d.Name, &d.PrimaryIP, &d.DeviceType, &d.Vendor, &d.Model, &modelID, &d.UHeight, &d.SerialNumber, &d.Location, &d.Notes,
		&snmpID, &tenantID, &d.Latitude, &d.Longitude, &d.PollIntervalS, &d.FailThreshold, &d.AlertDelayS, &enabledInt, &d.AlertMode, &d.SSHPort, &d.WinboxPort, &d.WebPort, &webHTTPSInt,
		&d.Status, &d.LastSeenAt, &d.LatencyMs, &d.PacketLoss, &d.UptimeS)
	if err != nil {
		writeErr(w, http.StatusNotFound, "dispositivo não encontrado")
		return
	}
	if modelID.Valid {
		v := modelID.Int64
		d.ModelID = &v
	}
	if snmpID.Valid {
		v := snmpID.Int64
		d.SNMPProfileID = &v
	}
	if tenantID.Valid {
		v := tenantID.Int64
		d.TenantID = &v
	}
	d.Enabled = enabledInt == 1
	d.WebHTTPS = webHTTPSInt == 1

	var username string
	var hasPass, hasKey bool
	var pEnc, kEnc []byte
	var sshKeyID sql.NullInt64
	if err := s.store.Noc.QueryRow(`SELECT username, password_enc, ssh_key_enc, ssh_key_id FROM device_credentials WHERE device_id = ?`, devID).Scan(&username, &pEnc, &kEnc, &sshKeyID); err == nil {
		hasPass = len(pEnc) > 0
		hasKey = len(kEnc) > 0
		d.HasCreds = username != "" || hasPass || hasKey || (sshKeyID.Valid && sshKeyID.Int64 > 0)
	}
	var keyIDVal *int64
	if sshKeyID.Valid {
		v := sshKeyID.Int64
		keyIDVal = &v
	}

	mapNames := make([]string, 0)
	if mRows, merr := s.store.Noc.Query(`SELECT DISTINCT m.name FROM map_nodes mn JOIN maps m ON m.id = mn.map_id WHERE mn.device_id = ? ORDER BY m.name`, devID); merr == nil {
		defer mRows.Close()
		for mRows.Next() {
			var mn string
			if mRows.Scan(&mn) == nil {
				mapNames = append(mapNames, mn)
			}
		}
	}

	vaultAllowed := s.canUseVault(r.Context())
	if !vaultAllowed {
		username = ""
		hasPass = false
		hasKey = false
		keyIDVal = nil
	}

	alertChannelIDs := make([]int64, 0)
	if aRows, aerr := s.store.Noc.Query(`SELECT channel_id FROM device_alert_channels WHERE device_id = ? ORDER BY channel_id`, devID); aerr == nil {
		defer aRows.Close()
		for aRows.Next() {
			var cid int64
			if aRows.Scan(&cid) == nil {
				alertChannelIDs = append(alertChannelIDs, cid)
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"device":            d,
		"username":          username,
		"has_password":      hasPass,
		"has_ssh_key":       hasKey,
		"ssh_key_id":        keyIDVal,
		"vault_restricted":  !vaultAllowed,
		"maps":              mapNames,
		"alert_channel_ids": alertChannelIDs,
	})
}

func (s *Server) handleUpdateDevice(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	var req struct {
		Name          string `json:"name"`
		PrimaryIP     string `json:"primary_ip"`
		DeviceType    string `json:"device_type"`
		Vendor        string `json:"vendor"`
		Model         string `json:"model"`
		ModelID       *int64 `json:"model_id"`
		SerialNumber  string `json:"serial_number"`
		Location      string `json:"location"`
		Notes         string `json:"notes"`
		PollIntervalS int    `json:"poll_interval_s"`
		FailThreshold int    `json:"fail_threshold"`
		AlertDelayS   *int   `json:"alert_delay_s"`
		SNMPProfileID *int64   `json:"snmp_profile_id"`
		TenantID      *int64   `json:"tenant_id"`
		Latitude      *float64 `json:"latitude"`
		Longitude     *float64 `json:"longitude"`
		Enabled         *bool    `json:"enabled"`
		AlertMode       string   `json:"alert_mode"`
		AlertChannelIDs []int64  `json:"alert_channel_ids"`
		SSHPort         int      `json:"ssh_port"`
		WinboxPort    int    `json:"winbox_port"`
		WebPort       int    `json:"web_port"`
		WebHTTPS      bool   `json:"web_https"`
		Username      string `json:"username"`
		Password      string `json:"password"`
		SSHKey        string `json:"ssh_key"`
		SSHKeyID      *int64 `json:"ssh_key_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if req.PollIntervalS <= 0 {
		req.PollIntervalS = 10
	}
	if req.FailThreshold <= 0 {
		req.FailThreshold = 3
	}
	if req.SSHPort <= 0 {
		req.SSHPort = 22
	}
	if req.WinboxPort <= 0 {
		req.WinboxPort = 8291
	}
	if req.WebPort <= 0 {
		req.WebPort = 80
	}

	enabledInt := 1
	if req.Enabled != nil && !*req.Enabled {
		enabledInt = 0
	}
	webHTTPSInt := 0
	if req.WebHTTPS {
		webHTTPSInt = 1
	}

	if req.AlertMode != "inherit" && req.AlertMode != "custom" && req.AlertMode != "disabled" {
		req.AlertMode = ""
	}
	if req.AlertMode != "" {
		_, err = s.store.Noc.Exec(`
			UPDATE devices
			SET name = ?, primary_ip = ?, device_type = ?, vendor = ?, model = ?, model_id = ?, serial_number = ?, location = ?, notes = ?,
			    poll_interval_s = ?, fail_threshold = ?, snmp_profile_id = ?, tenant_id = ?, latitude = ?, longitude = ?, enabled = ?, alert_mode = ?, ssh_port = ?, winbox_port = ?, web_port = ?, web_https = ?, updated_at = ?
			WHERE id = ?`,
			req.Name, req.PrimaryIP, req.DeviceType, req.Vendor, req.Model, req.ModelID, req.SerialNumber, req.Location, req.Notes,
			req.PollIntervalS, req.FailThreshold, req.SNMPProfileID, req.TenantID, req.Latitude, req.Longitude, enabledInt, req.AlertMode, req.SSHPort, req.WinboxPort, req.WebPort, webHTTPSInt, time.Now().Unix(), devID,
		)
	} else {
		_, err = s.store.Noc.Exec(`
			UPDATE devices
			SET name = ?, primary_ip = ?, device_type = ?, vendor = ?, model = ?, model_id = ?, serial_number = ?, location = ?, notes = ?,
			    poll_interval_s = ?, fail_threshold = ?, snmp_profile_id = ?, tenant_id = ?, latitude = ?, longitude = ?, enabled = ?, ssh_port = ?, winbox_port = ?, web_port = ?, web_https = ?, updated_at = ?
			WHERE id = ?`,
			req.Name, req.PrimaryIP, req.DeviceType, req.Vendor, req.Model, req.ModelID, req.SerialNumber, req.Location, req.Notes,
			req.PollIntervalS, req.FailThreshold, req.SNMPProfileID, req.TenantID, req.Latitude, req.Longitude, enabledInt, req.SSHPort, req.WinboxPort, req.WebPort, webHTTPSInt, time.Now().Unix(), devID,
		)
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if req.AlertDelayS != nil {
		ad := *req.AlertDelayS
		if ad < -1 {
			ad = -1
		}
		_, _ = s.store.Noc.Exec(`UPDATE devices SET alert_delay_s = ? WHERE id = ?`, ad, devID)
	}
	if req.AlertMode != "" {
		_, _ = s.store.Noc.Exec(`DELETE FROM device_alert_channels WHERE device_id = ?`, devID)
		if req.AlertMode == "custom" {
			for _, cid := range req.AlertChannelIDs {
				_, _ = s.store.Noc.Exec(`INSERT OR IGNORE INTO device_alert_channels (device_id, channel_id) VALUES (?, ?)`, devID, cid)
			}
		}
	}

	if s.canUseVault(r.Context()) && (req.Username != "" || req.Password != "" || req.SSHKey != "" || req.SSHKeyID != nil) {
		var curUser string
		var pEnc, kEnc []byte
		var curKeyID sql.NullInt64
		_ = s.store.Noc.QueryRow(`SELECT username, password_enc, ssh_key_enc, ssh_key_id FROM device_credentials WHERE device_id = ?`, devID).Scan(&curUser, &pEnc, &kEnc, &curKeyID)
		if req.Username != "" {
			curUser = req.Username
		}
		if req.Password != "" {
			pEnc, _ = s.cipher.Encrypt([]byte(req.Password))
		}
		if req.SSHKey != "" {
			kEnc, _ = s.cipher.Encrypt([]byte(req.SSHKey))
		}
		var newKeyID any
		if req.SSHKeyID != nil {
			if *req.SSHKeyID > 0 {
				newKeyID = *req.SSHKeyID
			} else {
				newKeyID = nil
			}
		} else if curKeyID.Valid {
			newKeyID = curKeyID.Int64
		}
		if _, cerr := s.store.Noc.Exec(`
			INSERT INTO device_credentials (device_id, username, password_enc, ssh_key_enc, ssh_key_id, updated_at)
			VALUES (?, ?, ?, ?, ?, ?)
			ON CONFLICT(device_id) DO UPDATE SET
				username     = excluded.username,
				password_enc = excluded.password_enc,
				ssh_key_enc  = excluded.ssh_key_enc,
				ssh_key_id   = excluded.ssh_key_id,
				updated_at   = excluded.updated_at`,
			devID, curUser, pEnc, kEnc, newKeyID, time.Now().Unix(),
		); cerr != nil {
			writeErr(w, http.StatusInternalServerError, cerr.Error())
			return
		}
	}

	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handlePingDevice(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	var ip string
	if err := s.store.Noc.QueryRow(`SELECT primary_ip FROM devices WHERE id = ?`, devID).Scan(&ip); err != nil || ip == "" {
		writeErr(w, http.StatusNotFound, "IP não encontrado")
		return
	}
	pingArgs := []string{"-c", "3", "-W", "1", ip}
	if strings.Contains(ip, ":") {
		pingArgs = []string{"-6", "-c", "3", "-W", "1", ip}
	}
	out, err := exec.CommandContext(r.Context(), "ping", pingArgs...).CombinedOutput()
	writeJSON(w, http.StatusOK, map[string]any{
		"ip":     ip,
		"ok":     err == nil,
		"output": string(out),
	})
}

func (s *Server) handleDeleteMapNode(w http.ResponseWriter, r *http.Request) {
	nodeID, err := strconv.ParseInt(chi.URLParam(r, "nodeID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "nodeID inválido")
		return
	}

	var mapID int64
	var nodeKind string
	_ = s.store.Noc.QueryRow(`SELECT map_id, node_kind FROM map_nodes WHERE id = ?`, nodeID).Scan(&mapID, &nodeKind)

	mergedP2P := false
	removedLinks := 0
	if nodeKind == "hub" {
		type hubLink struct {
			id      int64
			srcID   int64
			dstID   int64
			cableID sql.NullInt64
		}
		var conn []hubLink
		if rows, lerr := s.store.Noc.Query(`SELECT id, src_node_id, dst_node_id, cable_id FROM links WHERE map_id = ? AND (src_node_id = ? OR dst_node_id = ?) ORDER BY id ASC`, mapID, nodeID, nodeID); lerr == nil {
			for rows.Next() {
				var hl hubLink
				if rows.Scan(&hl.id, &hl.srcID, &hl.dstID, &hl.cableID) == nil {
					conn = append(conn, hl)
				}
			}
			rows.Close()
		}
		if len(conn) == 2 {
			otherA := conn[0].srcID
			if otherA == nodeID {
				otherA = conn[0].dstID
			}
			otherB := conn[1].srcID
			if otherB == nodeID {
				otherB = conn[1].dstID
			}
			if otherA != otherB && otherA > 0 && otherB > 0 {
				var keepCable any
				if conn[0].cableID.Valid && conn[0].cableID.Int64 > 0 {
					keepCable = conn[0].cableID.Int64
				} else if conn[1].cableID.Valid && conn[1].cableID.Int64 > 0 {
					keepCable = conn[1].cableID.Int64
				}
				_, _ = s.store.Noc.Exec(`UPDATE links SET src_node_id = ?, dst_node_id = ?, cable_id = COALESCE(?, cable_id) WHERE id = ?`, otherA, otherB, keepCable, conn[0].id)
				_, _ = s.store.Noc.Exec(`DELETE FROM links WHERE id = ?`, conn[1].id)
				mergedP2P = true
			}
		}
		if !mergedP2P && len(conn) > 0 {
			res, _ := s.store.Noc.Exec(`DELETE FROM links WHERE map_id = ? AND (src_node_id = ? OR dst_node_id = ?)`, mapID, nodeID, nodeID)
			if res != nil {
				if n, _ := res.RowsAffected(); n > 0 {
					removedLinks = int(n)
				}
			}
		}
	}

	if _, err := s.store.Noc.Exec(`DELETE FROM map_nodes WHERE id = ?`, nodeID); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":        "ok",
		"merged_p2p":    mergedP2P,
		"removed_links": removedLinks,
	})
}

func (s *Server) handleListCables(w http.ResponseWriter, r *http.Request) {
	dev1, _ := strconv.ParseInt(r.URL.Query().Get("dev1"), 10, 64)
	dev2, _ := strconv.ParseInt(r.URL.Query().Get("dev2"), 10, 64)

	rows, err := s.store.Noc.Query(`
		SELECT c.id, c.master_device_id, c.slave_device_id,
		       COALESCE(md.name, ''), COALESCE(md.primary_ip, ''),
		       COALESCE(sd.name, ''), COALESCE(sd.primary_ip, ''),
		       c.src_if_index, COALESCE(c.src_if_name, ''), COALESCE(c.dst_if_index, 0), COALESCE(c.dst_if_name, ''),
		       c.link_type, c.speed_mbps, c.ddm_enabled, COALESCE(c.ddm_vendor, 'auto'),
		       COALESCE(c.dst_ddm_enabled, 0), COALESCE(c.dst_ddm_vendor, 'auto'),
		       c.rx_bps, c.tx_bps, c.rx_dbm, c.tx_dbm, c.dst_rx_dbm, c.dst_tx_dbm, c.oper_status
		FROM cables c
		LEFT JOIN devices md ON md.id = c.master_device_id
		LEFT JOIN devices sd ON sd.id = c.slave_device_id
		ORDER BY c.id DESC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	matched := make([]models.Cable, 0)
	others := make([]models.Cable, 0)
	for rows.Next() {
		var c models.Cable
		var ddmInt, dstDdmInt int
		if err := rows.Scan(
			&c.ID, &c.MasterDeviceID, &c.SlaveDeviceID,
			&c.MasterName, &c.MasterIP, &c.SlaveName, &c.SlaveIP,
			&c.SrcIfIndex, &c.SrcIfName, &c.DstIfIndex, &c.DstIfName,
			&c.LinkType, &c.SpeedMbps, &ddmInt, &c.DDMVendor,
			&dstDdmInt, &c.DstDDMVendor,
			&c.RxBps, &c.TxBps, &c.RxDbm, &c.TxDbm, &c.DstRxDbm, &c.DstTxDbm, &c.OperStatus,
		); err != nil {
			continue
		}
		c.DDMEnabled = ddmInt == 1
		c.DstDDMEnabled = dstDdmInt == 1
		mID := int64(0)
		sID := int64(0)
		if c.MasterDeviceID != nil {
			mID = *c.MasterDeviceID
		}
		if c.SlaveDeviceID != nil {
			sID = *c.SlaveDeviceID
		}
		isMatch := false
		if dev1 > 0 && dev2 > 0 {
			isMatch = (mID == dev1 && sID == dev2) || (mID == dev2 && sID == dev1)
		} else if dev1 > 0 {
			isMatch = mID == dev1 || sID == dev1
		}
		if isMatch {
			matched = append(matched, c)
		} else {
			others = append(others, c)
		}
	}
	// Se filtrou por dev1/dev2, retorna primeiro os que batem e depois os demais
	out := append(matched, others...)
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleMergeCables(w http.ResponseWriter, r *http.Request) {
	var req struct {
		KeepID    int64   `json:"keep_id"`
		RemoveIDs []int64 `json:"remove_ids"`
		AutoDedup bool    `json:"auto_dedup"`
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

	mergedGroups := 0
	removedCables := 0

	if req.AutoDedup {
		type cand struct {
			id      int64
			key     string
			score   int
		}
		rows, qerr := tx.Query(`
			SELECT id, master_device_id, src_if_index, COALESCE(src_if_name, ''),
			       slave_device_id, ddm_enabled, dst_ddm_enabled, rx_bps, tx_bps
			FROM cables
			WHERE master_device_id IS NOT NULL AND master_device_id > 0
			  AND (src_if_index > 0 OR TRIM(COALESCE(src_if_name, '')) != '')
			ORDER BY id ASC`)
		if qerr != nil {
			writeErr(w, http.StatusInternalServerError, qerr.Error())
			return
		}
		groups := make(map[string][]cand)
		for rows.Next() {
			var id, masterID int64
			var ifIdx, ddm, dstDdm int
			var ifName string
			var slaveID sql.NullInt64
			var rx, txB float64
			if rows.Scan(&id, &masterID, &ifIdx, &ifName, &slaveID, &ddm, &dstDdm, &rx, &txB) != nil {
				continue
			}
			k := ""
			if ifIdx > 0 {
				k = fmt.Sprintf("%d|idx:%d", masterID, ifIdx)
			} else {
				k = fmt.Sprintf("%d|name:%s", masterID, strings.ToLower(strings.TrimSpace(ifName)))
			}
			sc := 0
			if ddm == 1 {
				sc += 4
			}
			if dstDdm == 1 {
				sc += 2
			}
			if slaveID.Valid && slaveID.Int64 > 0 {
				sc += 2
			}
			if rx > 0 || txB > 0 {
				sc += 1
			}
			groups[k] = append(groups[k], cand{id: id, key: k, score: sc})
		}
		rows.Close()

		for _, list := range groups {
			if len(list) <= 1 {
				continue
			}
			best := list[0]
			for _, c := range list[1:] {
				if c.score > best.score {
					best = c
				}
			}
			mergedGroups++
			for _, c := range list {
				if c.id == best.id {
					continue
				}
				_, _ = tx.Exec(`UPDATE links SET cable_id = ? WHERE cable_id = ?`, best.id, c.id)
				if res, derr := tx.Exec(`DELETE FROM cables WHERE id = ?`, c.id); derr == nil {
					if aff, _ := res.RowsAffected(); aff > 0 {
						removedCables++
					}
				}
			}
		}
		// Remove cabos órfãos sem links apontando para eles
		if res, derr := tx.Exec(`DELETE FROM cables WHERE id NOT IN (SELECT DISTINCT cable_id FROM links WHERE cable_id IS NOT NULL)`); derr == nil {
			if aff, _ := res.RowsAffected(); aff > 0 {
				removedCables += int(aff)
			}
		}
	} else {
		if req.KeepID <= 0 || len(req.RemoveIDs) == 0 {
			writeErr(w, http.StatusBadRequest, "keep_id e remove_ids são obrigatórios")
			return
		}
		mergedGroups = 1
		for _, rid := range req.RemoveIDs {
			if rid <= 0 || rid == req.KeepID {
				continue
			}
			_, _ = tx.Exec(`UPDATE links SET cable_id = ? WHERE cable_id = ?`, req.KeepID, rid)
			if res, derr := tx.Exec(`DELETE FROM cables WHERE id = ?`, rid); derr == nil {
				if aff, _ := res.RowsAffected(); aff > 0 {
					removedCables++
				}
			}
		}
	}

	if err := tx.Commit(); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":             true,
		"merged_groups":  mergedGroups,
		"removed_cables": removedCables,
	})
}

func (s *Server) handleUpdateLink(w http.ResponseWriter, r *http.Request) {
	linkID, err := strconv.ParseInt(chi.URLParam(r, "linkID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "linkID inválido")
		return
	}
	var req struct {
		CableID        *int64  `json:"cable_id"`
		SrcIfName      string  `json:"src_if_name"`
		SrcIfLabel     string  `json:"src_if_label"`
		DstIfName      string  `json:"dst_if_name"`
		DstIfLabel     string  `json:"dst_if_label"`
		SrcIfIndex     *int    `json:"src_if_index"`
		DstIfIndex     *int    `json:"dst_if_index"`
		MasterDeviceID *int64  `json:"master_device_id"`
		SlaveDeviceID  *int64  `json:"slave_device_id"`
		LinkType       string  `json:"link_type"`
		SpeedMbps      int     `json:"speed_mbps"`
		CurveOffset    float64 `json:"curve_offset"`
		DDMEnabled     bool    `json:"ddm_enabled"`
		DDMVendor      string  `json:"ddm_vendor"`
		DstDDMEnabled  bool    `json:"dst_ddm_enabled"`
		DstDDMVendor   string  `json:"dst_ddm_vendor"`
		AlertOnDown    bool    `json:"alert_on_down"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}

	// Modo 1: Vincular este link visual do mapa a um cabo global já existente
	if req.CableID != nil && *req.CableID > 0 {
		var masterID sql.NullInt64
		if err := s.store.Noc.QueryRow(`SELECT master_device_id FROM cables WHERE id = ?`, *req.CableID).Scan(&masterID); err != nil {
			writeErr(w, http.StatusNotFound, "Cabo global não encontrado")
			return
		}
		var oldCableID sql.NullInt64
		_ = s.store.Noc.QueryRow(`SELECT cable_id FROM links WHERE id = ?`, linkID).Scan(&oldCableID)
		if _, err := s.store.Noc.Exec(`UPDATE links SET cable_id = ?, curve_offset = ? WHERE id = ?`, *req.CableID, req.CurveOffset, linkID); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		if oldCableID.Valid && oldCableID.Int64 > 0 && oldCableID.Int64 != *req.CableID {
			var refs int
			if err := s.store.Noc.QueryRow(`SELECT COUNT(*) FROM links WHERE cable_id = ?`, oldCableID.Int64).Scan(&refs); err == nil && refs == 0 {
				_, _ = s.store.Noc.Exec(`DELETE FROM cables WHERE id = ?`, oldCableID.Int64)
			}
		}
		if masterID.Valid && masterID.Int64 > 0 {
			mVal := masterID.Int64
			req.MasterDeviceID = &mVal
		}
	} else {
		if req.LinkType == "" {
			req.LinkType = "fiber"
		}
		if req.DDMVendor == "" {
			req.DDMVendor = "auto"
		}
		if req.DstDDMVendor == "" {
			req.DstDDMVendor = "auto"
		}
		ddmInt := 0
		if req.DDMEnabled {
			ddmInt = 1
		}
		dstDdmInt := 0
		if req.DstDDMEnabled {
			dstDdmInt = 1
		}
		alertOnInt := 0
		if req.AlertOnDown {
			alertOnInt = 1
		}
		var curCableID sql.NullInt64
		_ = s.store.Noc.QueryRow(`SELECT cable_id FROM links WHERE id = ?`, linkID).Scan(&curCableID)

		if curCableID.Valid && curCableID.Int64 > 0 {
			if _, err := s.store.Noc.Exec(
				`UPDATE cables SET src_if_name = ?, dst_if_name = ?, src_if_index = COALESCE(?, src_if_index), dst_if_index = COALESCE(?, dst_if_index), master_device_id = COALESCE(?, master_device_id), slave_device_id = COALESCE(?, slave_device_id), link_type = ?, speed_mbps = ?, ddm_enabled = ?, ddm_vendor = ?, dst_ddm_enabled = ?, dst_ddm_vendor = ?, alert_on_down = ?, rx_dbm = CASE WHEN ?=0 THEN NULL ELSE rx_dbm END, tx_dbm = CASE WHEN ?=0 THEN NULL ELSE tx_dbm END, dst_rx_dbm = CASE WHEN ?=0 THEN NULL ELSE dst_rx_dbm END, dst_tx_dbm = CASE WHEN ?=0 THEN NULL ELSE dst_tx_dbm END WHERE id = ?`,
				req.SrcIfName, req.DstIfName, req.SrcIfIndex, req.DstIfIndex, req.MasterDeviceID, req.SlaveDeviceID, req.LinkType, req.SpeedMbps, ddmInt, req.DDMVendor, dstDdmInt, req.DstDDMVendor, alertOnInt, ddmInt, ddmInt, dstDdmInt, dstDdmInt, curCableID.Int64,
			); err != nil {
				writeErr(w, http.StatusInternalServerError, err.Error())
				return
			}
		}
		if _, err := s.store.Noc.Exec(
			`UPDATE links SET src_if_name = ?, src_if_label = ?, dst_if_name = ?, dst_if_label = ?, src_if_index = COALESCE(?, src_if_index), dst_if_index = COALESCE(?, dst_if_index), master_device_id = COALESCE(?, master_device_id), slave_device_id = COALESCE(?, slave_device_id), link_type = ?, speed_mbps = ?, curve_offset = ?, ddm_enabled = ?, ddm_vendor = ?, alert_on_down = ? WHERE id = ?`,
			req.SrcIfName, req.SrcIfLabel, req.DstIfName, req.DstIfLabel, req.SrcIfIndex, req.DstIfIndex, req.MasterDeviceID, req.SlaveDeviceID, req.LinkType, req.SpeedMbps, req.CurveOffset, ddmInt, req.DDMVendor, alertOnInt, linkID,
		); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	// Se o link conecta dois dispositivos diretos e o Master escolhido for o nó destino, alinha src_node_id -> Master
	if req.MasterDeviceID != nil && *req.MasterDeviceID > 0 {
		var srcNodeID, dstNodeID int64
		var srcDevID, dstDevID sql.NullInt64
		if err := s.store.Noc.QueryRow(`
			SELECT l.src_node_id, l.dst_node_id, sn.device_id, dn.device_id
			FROM links l
			JOIN map_nodes sn ON sn.id = l.src_node_id
			JOIN map_nodes dn ON dn.id = l.dst_node_id
			WHERE l.id = ?`, linkID,
		).Scan(&srcNodeID, &dstNodeID, &srcDevID, &dstDevID); err == nil {
			if dstDevID.Valid && dstDevID.Int64 == *req.MasterDeviceID && (!srcDevID.Valid || srcDevID.Int64 != *req.MasterDeviceID) {
				_, _ = s.store.Noc.Exec(`UPDATE links SET src_node_id = ?, dst_node_id = ?, curve_offset = -curve_offset WHERE id = ?`, dstNodeID, srcNodeID, linkID)
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleSwapLinkNodes(w http.ResponseWriter, r *http.Request) {
	linkID, err := strconv.ParseInt(chi.URLParam(r, "linkID"), 10, 64)
	if err != nil || linkID <= 0 {
		writeErr(w, http.StatusBadRequest, "linkID inválido")
		return
	}
	var srcNodeID, dstNodeID int64
	if err := s.store.Noc.QueryRow(`SELECT src_node_id, dst_node_id FROM links WHERE id = ?`, linkID).Scan(&srcNodeID, &dstNodeID); err != nil {
		writeErr(w, http.StatusNotFound, "link não encontrado")
		return
	}
	if _, err := s.store.Noc.Exec(`UPDATE links SET src_node_id = ?, dst_node_id = ?, curve_offset = -curve_offset WHERE id = ?`, dstNodeID, srcNodeID, linkID); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteLink(w http.ResponseWriter, r *http.Request) {
	linkID, err := strconv.ParseInt(chi.URLParam(r, "linkID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "linkID inválido")
		return
	}
	if _, err := s.store.Noc.Exec(`DELETE FROM links WHERE id = ?`, linkID); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleCreateGroup(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	var req struct {
		Title  string  `json:"title"`
		X      float64 `json:"x"`
		Y      float64 `json:"y"`
		Width  float64 `json:"width"`
		Height float64 `json:"height"`
		Color  string  `json:"color"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Title) == "" {
		writeErr(w, http.StatusBadRequest, "title é obrigatório")
		return
	}
	if req.Width <= 0 {
		req.Width = 300
	}
	if req.Height <= 0 {
		req.Height = 200
	}
	if req.Color == "" {
		req.Color = "#3b82f6"
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO map_groups (map_id, title, x, y, width, height, color) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		mapID, req.Title, req.X, req.Y, req.Width, req.Height, req.Color,
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleUpdateGroup(w http.ResponseWriter, r *http.Request) {
	groupID, err := strconv.ParseInt(chi.URLParam(r, "groupID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "groupID inválido")
		return
	}
	var req struct {
		Title  string  `json:"title"`
		X      float64 `json:"x"`
		Y      float64 `json:"y"`
		Width  float64 `json:"width"`
		Height float64 `json:"height"`
		Color  string  `json:"color"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if req.Width < 100 {
		req.Width = 100
	}
	if req.Height < 80 {
		req.Height = 80
	}
	if req.Color == "" {
		req.Color = "#3b82f6"
	}
	if _, err := s.store.Noc.Exec(
		`UPDATE map_groups SET title = ?, x = ?, y = ?, width = ?, height = ?, color = ? WHERE id = ?`,
		req.Title, req.X, req.Y, req.Width, req.Height, req.Color, groupID,
	); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleDeleteGroup(w http.ResponseWriter, r *http.Request) {
	groupID, err := strconv.ParseInt(chi.URLParam(r, "groupID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "groupID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM map_groups WHERE id = ?`, groupID)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleSparkline(w http.ResponseWriter, r *http.Request) {
	kind := r.URL.Query().Get("type")
	id, err := strconv.ParseInt(r.URL.Query().Get("id"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "id inválido")
		return
	}

	cutoff6h := time.Now().Unix() - 6*3600
	querySeries := func(st string) []float64 {
		// Buckets de 30s (até 720 pontos nas últimas 6h) para exibir variação imediatamente
		rows, qerr := s.store.Metrics.Query(
			`SELECT AVG(val) FROM metrics_raw WHERE source_type = ? AND source_id = ? AND ts >= ? GROUP BY (ts / 30) ORDER BY ts ASC`,
			st, id, cutoff6h,
		)
		if qerr != nil {
			return nil
		}
		defer rows.Close()
		var pts []float64
		for rows.Next() {
			var v float64
			if rows.Scan(&v) == nil {
				pts = append(pts, v)
			}
		}
		return pts
	}

	if kind == "link" {
		var cid sql.NullInt64
		if err := s.store.Noc.QueryRow(`SELECT cable_id FROM links WHERE id = ?`, id).Scan(&cid); err == nil && cid.Valid && cid.Int64 > 0 {
			id = cid.Int64
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"rx": querySeries("link_rx"),
			"tx": querySeries("link_tx"),
		})
		return
	}
	if kind == "lag" {
		writeJSON(w, http.StatusOK, map[string]any{
			"rx": querySeries("lag_rx"),
			"tx": querySeries("lag_tx"),
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"rtt": querySeries("device_rtt"),
	})
}

func (s *Server) handleMetricSeries(w http.ResponseWriter, r *http.Request) {
	kind := r.URL.Query().Get("type")
	id, err := strconv.ParseInt(r.URL.Query().Get("id"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "id inválido")
		return
	}
	hours, _ := strconv.Atoi(r.URL.Query().Get("hours"))
	if hours <= 0 {
		hours = 6
	}
	if hours > 720 {
		hours = 720
	}

	if kind == "link" {
		var cid sql.NullInt64
		if err := s.store.Noc.QueryRow(`SELECT cable_id FROM links WHERE id = ?`, id).Scan(&cid); err == nil && cid.Valid && cid.Int64 > 0 {
			id = cid.Int64
		}
	}

	cutoff := time.Now().Unix() - int64(hours)*3600
	bucket := 30
	if hours > 24 {
		bucket = 300
	} else if hours > 6 {
		bucket = 120
	}

	type pt struct {
		Ts  int64   `json:"ts"`
		Val float64 `json:"val"`
	}
	queryPts := func(st string) []pt {
		var q string
		if hours > 48 {
			q = `SELECT ts, val_avg FROM metrics_10m WHERE source_type = ? AND source_id = ? AND ts >= ? ORDER BY ts ASC`
		} else {
			q = fmt.Sprintf(`SELECT (ts / %d) * %d AS b, AVG(val) FROM metrics_raw WHERE source_type = ? AND source_id = ? AND ts >= ? GROUP BY b ORDER BY b ASC`, bucket, bucket)
		}
		rows, qerr := s.store.Metrics.Query(q, st, id, cutoff)
		if qerr != nil {
			return []pt{}
		}
		defer rows.Close()
		res := make([]pt, 0)
		for rows.Next() {
			var p pt
			if rows.Scan(&p.Ts, &p.Val) == nil {
				res = append(res, p)
			}
		}
		return res
	}

	if kind == "link" {
		writeJSON(w, http.StatusOK, map[string]any{
			"rx":         queryPts("link_rx"),
			"tx":         queryPts("link_tx"),
			"rx_dbm":     queryPts("link_rx_dbm"),
			"tx_dbm":     queryPts("link_tx_dbm"),
			"dst_rx_dbm": queryPts("link_dst_rx_dbm"),
			"dst_tx_dbm": queryPts("link_dst_tx_dbm"),
		})
		return
	}
	if kind == "lag" {
		writeJSON(w, http.StatusOK, map[string]any{"rx": queryPts("lag_rx"), "tx": queryPts("lag_tx")})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rtt": queryPts("device_rtt")})
}

func (s *Server) handleListSNMPProfiles(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`SELECT id, name, version, port, community_enc FROM snmp_profiles ORDER BY name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]map[string]any, 0)
	for rows.Next() {
		var id, port int64
		var name, version string
		var commEnc []byte
		if rows.Scan(&id, &name, &version, &port, &commEnc) == nil {
			comm := ""
			if len(commEnc) > 0 {
				if dec, derr := s.cipher.Decrypt(commEnc); derr == nil {
					comm = string(dec)
				}
			}
			out = append(out, map[string]any{
				"id":        id,
				"name":      name,
				"version":   version,
				"port":      port,
				"community": comm,
			})
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateSNMPProfile(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name      string `json:"name"`
		Version   string `json:"version"`
		Port      int    `json:"port"`
		Community string `json:"community"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "name é obrigatório")
		return
	}
	if req.Version == "" {
		req.Version = "v2c"
	}
	if req.Port <= 0 {
		req.Port = 161
	}
	if req.Community == "" {
		req.Community = "public"
	}
	commEnc, err := s.cipher.Encrypt([]byte(req.Community))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "erro ao criptografar community")
		return
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO snmp_profiles (name, version, port, community_enc) VALUES (?, ?, ?, ?)`,
		strings.TrimSpace(req.Name), req.Version, req.Port, commEnc,
	)
	if err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "name": strings.TrimSpace(req.Name)})
}

func (s *Server) handleListChannels(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`SELECT id, name, channel_type, method, body_template, enabled, COALESCE(is_global, 1) FROM notification_channels ORDER BY id DESC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]map[string]any, 0)
	for rows.Next() {
		var id, en, isGlob int64
		var name, cType, method, body string
		if rows.Scan(&id, &name, &cType, &method, &body, &en, &isGlob) == nil {
			out = append(out, map[string]any{
				"id":            id,
				"name":          name,
				"channel_type":  cType,
				"method":        method,
				"body_template": body,
				"enabled":       en == 1,
				"is_global":     isGlob == 1,
			})
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateChannel(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name         string `json:"name"`
		ChannelType  string `json:"channel_type"`
		URL          string `json:"url"`
		BodyTemplate string `json:"body_template"`
		IsGlobal     *bool  `json:"is_global"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" || req.URL == "" {
		writeErr(w, http.StatusBadRequest, "name e url são obrigatórios")
		return
	}
	if req.ChannelType == "" {
		req.ChannelType = "webhook"
	}
	if req.BodyTemplate == "" {
		req.BodyTemplate = `{"device":"{{.DeviceName}}","ip":"{{.DeviceIP}}","status":"{{.Status}}","message":"{{.Message}}"}`
	}
	isGlob := 1
	if req.IsGlobal != nil && !*req.IsGlobal {
		isGlob = 0
	}
	urlEnc, err := s.cipher.Encrypt([]byte(req.URL))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "erro ao criptografar URL")
		return
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO notification_channels (name, channel_type, url_enc, method, body_template, enabled, is_global) VALUES (?, ?, ?, 'POST', ?, 1, ?)`,
		req.Name, req.ChannelType, urlEnc, req.BodyTemplate, isGlob,
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleUpdateChannel(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "channelID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "channelID inválido")
		return
	}
	var req struct {
		Name         string `json:"name"`
		ChannelType  string `json:"channel_type"`
		URL          string `json:"url"`
		BodyTemplate string `json:"body_template"`
		IsGlobal     *bool  `json:"is_global"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "name é obrigatório")
		return
	}
	if req.ChannelType == "" {
		req.ChannelType = "webhook"
	}
	if strings.TrimSpace(req.URL) != "" {
		urlEnc, err := s.cipher.Encrypt([]byte(strings.TrimSpace(req.URL)))
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "erro ao criptografar URL")
			return
		}
		_, err = s.store.Noc.Exec(
			`UPDATE notification_channels SET name = ?, channel_type = ?, url_enc = ?, body_template = ? WHERE id = ?`,
			strings.TrimSpace(req.Name), req.ChannelType, urlEnc, req.BodyTemplate, id,
		)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
	} else {
		_, err = s.store.Noc.Exec(
			`UPDATE notification_channels SET name = ?, channel_type = ?, body_template = ? WHERE id = ?`,
			strings.TrimSpace(req.Name), req.ChannelType, req.BodyTemplate, id,
		)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	if req.IsGlobal != nil {
		isGlob := 0
		if *req.IsGlobal {
			isGlob = 1
		}
		_, _ = s.store.Noc.Exec(`UPDATE notification_channels SET is_global = ? WHERE id = ?`, isGlob, id)
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleDeleteChannel(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "channelID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "channelID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM notification_channels WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleTestChannel(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "channelID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "channelID inválido")
		return
	}
	var urlEnc []byte
	var body string
	if err := s.store.Noc.QueryRow(`SELECT url_enc, body_template FROM notification_channels WHERE id = ?`, id).Scan(&urlEnc, &body); err != nil {
		writeErr(w, http.StatusNotFound, "canal não encontrado")
		return
	}
	decURL, err := s.cipher.Decrypt(urlEnc)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "erro ao descriptografar URL")
		return
	}
	payload := poller.RenderAlertPayload(body, "NOC-TESTE", "127.0.0.1", "ICMP Ping", "UP", "2m 15s", "Link Borda Teste", "Teste de alarme do NOC Topology")

	client := &http.Client{Timeout: 6 * time.Second}
	resp, err := client.Post(string(decURL), "application/json", bytes.NewBufferString(payload))
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	defer resp.Body.Close()
	writeJSON(w, http.StatusOK, map[string]any{"http_status": resp.StatusCode})
}

func (s *Server) handlePreviewChannel(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ChannelType  string `json:"channel_type"`
		BodyTemplate string `json:"body_template"`
		Scenario     string `json:"scenario"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "payload inválido")
		return
	}

	devName, devIP := "SW-CORE-01", "10.0.0.1"
	dstName, dstIP := "", ""
	probeName := "ICMP Ping"
	status := "down"
	downtime := ""
	techNotes := "Switch core do rack principal\nUplink 10G via SFP+1"
	notesList := "• Fonte B desconectada\n• Manutenção preventiva agendada"
	msg := "timeout after 3000ms"
	cableRx, cableTx, lastSignal := "", "", ""
	rebooted, upBefore, upNow := "false", "", ""

	switch req.Scenario {
	case "device_up":
		status = "up"
		downtime = "4m 32s"
		msg = "recovered"
		rebooted = "true"
		upBefore = "45d 12h 3m"
		upNow = "1m 15s"
	case "cable_down":
		dstName, dstIP = "OLT-HUAWEI-01", "10.0.0.2"
		probeName = "Cabo Uplink-OLT (ether1 -> 0/1/0)"
		notesList = "• Fibra 12 cores - Rota Centro\n• Fusão caixa 04"
		msg = "interface link down"
		cableRx = "-28.45 dBm"
		cableTx = "-2.10 dBm"
		lastSignal = "Rx: -28.45 dBm | Tx: -2.10 dBm"
	case "cable_up":
		dstName, dstIP = "OLT-HUAWEI-01", "10.0.0.2"
		probeName = "Cabo Uplink-OLT (ether1 -> 0/1/0)"
		status = "up"
		downtime = "2m 15s"
		notesList = "• Fibra 12 cores - Rota Centro\n• Fusão caixa 04"
		msg = "link up"
		cableRx = "-17.80 dBm"
		cableTx = "-2.05 dBm"
		lastSignal = "Rx: -17.80 dBm | Tx: -2.05 dBm"
	}

	rendered, err := poller.RenderAlertPayloadWithError(
		req.BodyTemplate,
		devName, devIP, probeName, status, downtime, techNotes, msg,
		notesList, dstName, dstIP, cableRx, cableTx, lastSignal, rebooted, upBefore, upNow,
	)
	if err != nil {
		fallback := poller.RenderAlertPayload(
			req.BodyTemplate,
			devName, devIP, probeName, status, downtime, techNotes, msg,
			notesList, dstName, dstIP, cableRx, cableTx, lastSignal, rebooted, upBefore, upNow,
		)
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":               false,
			"error":            err.Error(),
			"rendered_payload": fallback,
		})
		return
	}

	renderedText := rendered
	if req.ChannelType == "telegram" {
		var obj map[string]any
		if json.Unmarshal([]byte(rendered), &obj) == nil {
			if t, ok := obj["text"].(string); ok {
				renderedText = t
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":               true,
		"rendered_payload": rendered,
		"rendered_text":    renderedText,
	})
}

func (s *Server) handleUpdateMapNode(w http.ResponseWriter, r *http.Request) {
	nodeID, err := strconv.ParseInt(chi.URLParam(r, "nodeID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "nodeID inválido")
		return
	}
	var req struct {
		CustomLabel  string   `json:"custom_label"`
		TargetMapID  *int64   `json:"target_map_id"`
		Badge        string   `json:"badge"`
		DeviceType   string   `json:"device_type"`
		Vendor       string   `json:"vendor"`
		Model        string   `json:"model"`
		SerialNumber string   `json:"serial_number"`
		Notes        string   `json:"notes"`
		Latitude     *float64 `json:"latitude"`
		Longitude    *float64 `json:"longitude"`
		ImageID      *int64   `json:"image_id"`
		Width        *float64 `json:"width"`
		Height       *float64 `json:"height"`
		ShowBorder   *bool    `json:"show_border"`
		LockAspect   *bool    `json:"lock_aspect"`
		CableID      *int64   `json:"cable_id"`
		LagID        *int64   `json:"lag_id"`
		ChartHours   *int     `json:"chart_hours"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if _, err := s.store.Noc.Exec(
		`UPDATE map_nodes SET custom_label = ?, target_map_id = ?, badge = ?, device_type = ?, vendor = ?, model = ?, serial_number = ?, notes = ?, latitude = ?, longitude = ?,
		 image_id = COALESCE(?, image_id),
		 width = COALESCE(?, width),
		 height = COALESCE(?, height),
		 show_border = COALESCE(?, show_border),
		 lock_aspect = COALESCE(?, lock_aspect),
		 cable_id = COALESCE(?, cable_id),
		 lag_id = COALESCE(?, lag_id),
		 chart_hours = COALESCE(?, chart_hours)
		 WHERE id = ?`,
		req.CustomLabel, req.TargetMapID, req.Badge, req.DeviceType, req.Vendor, req.Model, req.SerialNumber, req.Notes, req.Latitude, req.Longitude,
		req.ImageID, req.Width, req.Height, req.ShowBorder, req.LockAspect, req.CableID, req.LagID, req.ChartHours, nodeID,
	); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleListSSHKeys(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`SELECT id, name, created_at FROM ssh_keys ORDER BY name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]map[string]any, 0)
	for rows.Next() {
		var id, createdAt int64
		var name string
		if rows.Scan(&id, &name, &createdAt) == nil {
			out = append(out, map[string]any{"id": id, "name": name, "created_at": createdAt})
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateSSHKey(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name       string `json:"name"`
		PrivateKey string `json:"private_key"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" || strings.TrimSpace(req.PrivateKey) == "" {
		writeErr(w, http.StatusBadRequest, "name e private_key são obrigatórios")
		return
	}
	keyEnc, err := s.cipher.Encrypt([]byte(req.PrivateKey))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "erro ao criptografar chave")
		return
	}
	res, err := s.store.Noc.Exec(`INSERT INTO ssh_keys (name, key_enc, created_at) VALUES (?, ?, ?)`, strings.TrimSpace(req.Name), keyEnc, time.Now().Unix())
	if err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "name": strings.TrimSpace(req.Name)})
}

func (s *Server) handleDeleteSSHKey(w http.ResponseWriter, r *http.Request) {
	keyID, err := strconv.ParseInt(chi.URLParam(r, "keyID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "keyID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM ssh_keys WHERE id = ?`, keyID)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleListProbes(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`SELECT id, name, probe_type, config_json, interval_s, builtin FROM probes ORDER BY builtin DESC, name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]map[string]any, 0)
	for rows.Next() {
		var id, intervalS, builtin int64
		var name, pType, cfg string
		if rows.Scan(&id, &name, &pType, &cfg, &intervalS, &builtin) == nil {
			out = append(out, map[string]any{
				"id":          id,
				"name":        name,
				"probe_type":  pType,
				"config_json": cfg,
				"interval_s":  intervalS,
				"builtin":     builtin == 1,
			})
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateProbe(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name       string `json:"name"`
		ProbeType  string `json:"probe_type"`
		ConfigJSON string `json:"config_json"`
		IntervalS  int    `json:"interval_s"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" || req.ProbeType == "" {
		writeErr(w, http.StatusBadRequest, "name e probe_type são obrigatórios")
		return
	}
	if req.IntervalS <= 0 {
		req.IntervalS = 15
	}
	if req.ConfigJSON == "" {
		req.ConfigJSON = "{}"
	}
	res, err := s.store.Noc.Exec(`INSERT INTO probes (name, probe_type, config_json, interval_s, builtin) VALUES (?, ?, ?, ?, 0)`, strings.TrimSpace(req.Name), req.ProbeType, req.ConfigJSON, req.IntervalS)
	if err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleUpdateProbe(w http.ResponseWriter, r *http.Request) {
	probeID, err := strconv.ParseInt(chi.URLParam(r, "probeID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "probeID inválido")
		return
	}
	var req struct {
		Name       string `json:"name"`
		ProbeType  string `json:"probe_type"`
		ConfigJSON string `json:"config_json"`
		IntervalS  int    `json:"interval_s"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" || req.ProbeType == "" {
		writeErr(w, http.StatusBadRequest, "name e probe_type são obrigatórios")
		return
	}
	if req.IntervalS <= 0 {
		req.IntervalS = 15
	}
	if req.ConfigJSON == "" {
		req.ConfigJSON = "{}"
	}
	if _, err := s.store.Noc.Exec(
		`UPDATE probes SET name = ?, probe_type = ?, config_json = ?, interval_s = ? WHERE id = ?`,
		strings.TrimSpace(req.Name), req.ProbeType, req.ConfigJSON, req.IntervalS, probeID,
	); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleDeleteProbe(w http.ResponseWriter, r *http.Request) {
	probeID, err := strconv.ParseInt(chi.URLParam(r, "probeID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "probeID inválido")
		return
	}
	var builtin int
	_ = s.store.Noc.QueryRow(`SELECT builtin FROM probes WHERE id = ?`, probeID).Scan(&builtin)
	if builtin == 1 {
		writeErr(w, http.StatusBadRequest, "serviços nativos (builtin) não podem ser excluídos")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM probes WHERE id = ?`, probeID)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleDeviceSNMPWalk(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	var req struct {
		OID     string `json:"oid"`
		MaxRows int    `json:"max_rows"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	rootOID := strings.TrimSpace(req.OID)
	if rootOID == "" {
		rootOID = ".1.3.6.1.2.1.1"
	}
	if !strings.HasPrefix(rootOID, ".") {
		rootOID = "." + rootOID
	}
	maxRows := req.MaxRows
	if maxRows <= 0 || maxRows > 2000 {
		maxRows = 500
	}

	client, err := s.dialDeviceSNMP(devID)
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("erro SNMP connect: %v", err))
		return
	}
	defer client.Conn.Close()

	type walkRow struct {
		OID      string `json:"oid"`
		Type     string `json:"type"`
		Value    string `json:"value"`
		RawValue string `json:"raw_value"`
	}
	formatPDU := func(pdu gosnmp.SnmpPDU) walkRow {
		var valStr, typeStr string
		rawStr := fmt.Sprint(pdu.Value)
		switch pdu.Type {
		case gosnmp.OctetString:
			typeStr = "String"
			if b, ok := pdu.Value.([]byte); ok {
				printable := true
				for _, ch := range b {
					if (ch < 32 || ch > 126) && ch != '\t' && ch != '\r' && ch != '\n' {
						printable = false
						break
					}
				}
				if printable {
					valStr = strings.TrimSpace(string(b))
				} else {
					parts := make([]string, len(b))
					for i, ch := range b {
						parts[i] = fmt.Sprintf("%02x", ch)
					}
					valStr = strings.Join(parts, ":")
				}
			} else {
				valStr = rawStr
			}
		case gosnmp.Integer:
			typeStr = "Integer"
			valStr = gosnmp.ToBigInt(pdu.Value).String()
		case gosnmp.Counter32, gosnmp.Counter64:
			typeStr = "Counter"
			valStr = gosnmp.ToBigInt(pdu.Value).String()
		case gosnmp.Gauge32, gosnmp.Uinteger32:
			typeStr = "Gauge"
			valStr = gosnmp.ToBigInt(pdu.Value).String()
		case gosnmp.TimeTicks:
			typeStr = "TimeTicks"
			valStr = gosnmp.ToBigInt(pdu.Value).String()
		case gosnmp.ObjectIdentifier:
			typeStr = "OID"
			valStr = rawStr
		case gosnmp.IPAddress:
			typeStr = "IP"
			valStr = rawStr
		default:
			typeStr = fmt.Sprintf("%v", pdu.Type)
			valStr = rawStr
		}
		return walkRow{
			OID:      pdu.Name,
			Type:     typeStr,
			Value:    valStr,
			RawValue: rawStr,
		}
	}
	results := make([]walkRow, 0)
	walkErr := client.BulkWalk(rootOID, func(pdu gosnmp.SnmpPDU) error {
		if len(results) >= maxRows {
			return fmt.Errorf("limit_reached")
		}
		results = append(results, formatPDU(pdu))
		return nil
	})
	if walkErr != nil && walkErr.Error() != "limit_reached" && len(results) == 0 {
		_ = client.Walk(rootOID, func(pdu gosnmp.SnmpPDU) error {
			if len(results) >= maxRows {
				return fmt.Errorf("limit_reached")
			}
			results = append(results, formatPDU(pdu))
			return nil
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"oid":       rootOID,
		"truncated": len(results) >= maxRows,
		"rows":      results,
	})
}

func (s *Server) handleDeviceBGPScan(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	client, err := s.dialDeviceSNMP(devID)
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("erro SNMP connect: %v", err))
		return
	}
	defer client.Conn.Close()

	type bgpPeer struct {
		PeerIP     string `json:"peer_ip"`
		RemoteAS   int64  `json:"remote_as"`
		ASName     string `json:"as_name"`
		State      int64  `json:"state"`
		StateLabel string `json:"state_label"`
		UptimeS    int64  `json:"uptime_s"`
		OID        string `json:"oid"`
	}

	stateName := func(st int64) string {
		switch st {
		case 1:
			return "Idle"
		case 2:
			return "Connect"
		case 3:
			return "Active"
		case 4:
			return "OpenSent"
		case 5:
			return "OpenConfirm"
		case 6:
			return "Established"
		default:
			return fmt.Sprintf("Unknown(%d)", st)
		}
	}

	extractPeerIP := func(oid string) string {
		parts := strings.Split(strings.TrimPrefix(oid, "."), ".")
		if len(parts) < 4 {
			return ""
		}
		last4 := parts[len(parts)-4:]
		for _, p := range last4 {
			if n, cerr := strconv.Atoi(p); cerr != nil || n < 0 || n > 255 {
				return ""
			}
		}
		return strings.Join(last4, ".")
	}

	peers := make(map[string]*bgpPeer)
	getPeer := func(ip string) *bgpPeer {
		if p, ok := peers[ip]; ok {
			return p
		}
		p := &bgpPeer{
			PeerIP: ip,
			OID:    ".1.3.6.1.2.1.15.3.1.2." + ip,
		}
		peers[ip] = p
		return p
	}

	walkWithFallback := func(oid string, fn gosnmp.WalkFunc) {
		count := 0
		wrapped := func(pdu gosnmp.SnmpPDU) error {
			count++
			return fn(pdu)
		}
		if client.Version != gosnmp.Version1 {
			if err := client.BulkWalk(oid, wrapped); err == nil && count > 0 {
				return
			}
		}
		_ = client.Walk(oid, fn)
	}

	// bgpPeerState (.1.3.6.1.2.1.15.3.1.2.<peerIP>)
	walkWithFallback(".1.3.6.1.2.1.15.3.1.2", func(pdu gosnmp.SnmpPDU) error {
		ip := extractPeerIP(pdu.Name)
		if ip == "" {
			return nil
		}
		st := gosnmp.ToBigInt(pdu.Value).Int64()
		p := getPeer(ip)
		p.State = st
		p.StateLabel = stateName(st)
		return nil
	})

	// bgpPeerRemoteAs (.1.3.6.1.2.1.15.3.1.9.<peerIP>)
	walkWithFallback(".1.3.6.1.2.1.15.3.1.9", func(pdu gosnmp.SnmpPDU) error {
		ip := extractPeerIP(pdu.Name)
		if ip == "" {
			return nil
		}
		if p, ok := peers[ip]; ok {
			p.RemoteAS = gosnmp.ToBigInt(pdu.Value).Int64()
		}
		return nil
	})

	// bgpPeerFsmEstablishedTime (.1.3.6.1.2.1.15.3.1.16.<peerIP>)
	walkWithFallback(".1.3.6.1.2.1.15.3.1.16", func(pdu gosnmp.SnmpPDU) error {
		ip := extractPeerIP(pdu.Name)
		if ip == "" {
			return nil
		}
		if p, ok := peers[ip]; ok {
			p.UptimeS = gosnmp.ToBigInt(pdu.Value).Int64()
		}
		return nil
	})

	out := make([]bgpPeer, 0, len(peers))
	asnSet := make(map[int64]bool)
	for _, p := range peers {
		if p.RemoteAS > 0 {
			asnSet[p.RemoteAS] = true
		}
		out = append(out, *p)
	}
	// Resolve nomes de ASN em paralelo (api.badblock.net.br com fallback bgpview.io) com cache
	if len(asnSet) > 0 {
		resolved := make(map[int64]string)
		var rMu sync.Mutex
		var wg sync.WaitGroup
		sem := make(chan struct{}, 6)
		for asn := range asnSet {
			wg.Add(1)
			go func(a int64) {
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()
				name := resolveASNName(a)
				if name != "" {
					rMu.Lock()
					resolved[a] = name
					rMu.Unlock()
				}
			}(asn)
		}
		wg.Wait()
		for i := range out {
			if out[i].RemoteAS > 0 {
				out[i].ASName = resolved[out[i].RemoteAS]
			}
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].PeerIP < out[j].PeerIP
	})
	writeJSON(w, http.StatusOK, map[string]any{"peers": out})
}

var (
	asnNameCacheMu sync.RWMutex
	asnNameCache   = make(map[int64]string)
)

func resolveASNName(asn int64) string {
	if asn <= 0 {
		return ""
	}
	// ASNs privados (64512-65534 / 4200000000+)
	if (asn >= 64512 && asn <= 65534) || asn >= 4200000000 {
		return "ASN Privado"
	}
	asnNameCacheMu.RLock()
	if cached, ok := asnNameCache[asn]; ok {
		asnNameCacheMu.RUnlock()
		return cached
	}
	asnNameCacheMu.RUnlock()

	client := &http.Client{Timeout: 2500 * time.Millisecond}
	var name string

	// 1. API NIC.br / Registro.br via badblock.net.br
	if resp, err := client.Get(fmt.Sprintf("https://api.badblock.net.br/cgibr/asn/%d", asn)); err == nil {
		if resp.StatusCode == 200 {
			var res struct {
				Name string `json:"name"`
			}
			if json.NewDecoder(resp.Body).Decode(&res) == nil && strings.TrimSpace(res.Name) != "" {
				name = strings.TrimSpace(res.Name)
			}
		}
		_ = resp.Body.Close()
	}

	// 2. Fallback global (bgpview.io) para ASNs internacionais fora do NIC.br
	if name == "" {
		if resp, err := client.Get(fmt.Sprintf("https://api.bgpview.io/asn/%d", asn)); err == nil {
			if resp.StatusCode == 200 {
				var res struct {
					Data struct {
						Name             string `json:"name"`
						DescriptionShort string `json:"description_short"`
					} `json:"data"`
				}
				if json.NewDecoder(resp.Body).Decode(&res) == nil {
					if strings.TrimSpace(res.Data.DescriptionShort) != "" {
						name = strings.TrimSpace(res.Data.DescriptionShort)
					} else if strings.TrimSpace(res.Data.Name) != "" {
						name = strings.TrimSpace(res.Data.Name)
					}
				}
			}
			_ = resp.Body.Close()
		}
	}

	if name != "" {
		asnNameCacheMu.Lock()
		asnNameCache[asn] = name
		asnNameCacheMu.Unlock()
	}
	return name
}

func (s *Server) handleListDeviceProbes(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	rows, err := s.store.Noc.Query(`
		SELECT dp.id, dp.probe_id, p.name, p.probe_type, dp.enabled, dp.interval_s, p.interval_s,
		       COALESCE(NULLIF(dp.fail_threshold, 0), 3), COALESCE(dp.alert_delay_s, -1), dp.status, dp.last_value, dp.last_error, dp.fail_streak, dp.last_check_at
		FROM device_probes dp
		JOIN probes p ON p.id = dp.probe_id
		WHERE dp.device_id = ?
		ORDER BY p.name ASC`, devID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]map[string]any, 0)
	for rows.Next() {
		var id, probeID, failStreak, lastCheck int64
		var enabledInt, intervalS, probeIntervalS, failThreshold, alertDelayS int
		var name, pType, status, lastVal, lastErr string
		if rows.Scan(&id, &probeID, &name, &pType, &enabledInt, &intervalS, &probeIntervalS, &failThreshold, &alertDelayS, &status, &lastVal, &lastErr, &failStreak, &lastCheck) == nil {
			out = append(out, map[string]any{
				"id":                id,
				"probe_id":          probeID,
				"name":              name,
				"probe_type":        pType,
				"enabled":           enabledInt == 1,
				"interval_s":        intervalS,
				"probe_interval_s":  probeIntervalS,
				"fail_threshold":    failThreshold,
				"alert_delay_s":     alertDelayS,
				"status":            status,
				"last_value":        lastVal,
				"last_error":        lastErr,
				"fail_streak":       failStreak,
				"last_check_at":     lastCheck,
			})
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleUpdateDeviceProbe(w http.ResponseWriter, r *http.Request) {
	dpID, err := strconv.ParseInt(chi.URLParam(r, "dpID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "dpID inválido")
		return
	}
	var req struct {
		Enabled       *bool `json:"enabled"`
		IntervalS     *int  `json:"interval_s"`
		FailThreshold *int  `json:"fail_threshold"`
		AlertDelayS   *int  `json:"alert_delay_s"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if req.Enabled != nil {
		en := 0
		if *req.Enabled {
			en = 1
		}
		_, _ = s.store.Noc.Exec(`UPDATE device_probes SET enabled = ? WHERE id = ?`, en, dpID)
	}
	if req.IntervalS != nil {
		iv := *req.IntervalS
		if iv < 0 {
			iv = 0
		}
		_, _ = s.store.Noc.Exec(`UPDATE device_probes SET interval_s = ? WHERE id = ?`, iv, dpID)
	}
	if req.FailThreshold != nil {
		ft := *req.FailThreshold
		if ft <= 0 {
			ft = 3
		}
		_, _ = s.store.Noc.Exec(`UPDATE device_probes SET fail_threshold = ? WHERE id = ?`, ft, dpID)
	}
	if req.AlertDelayS != nil {
		ad := *req.AlertDelayS
		if ad < -1 {
			ad = -1
		}
		_, _ = s.store.Noc.Exec(`UPDATE device_probes SET alert_delay_s = ? WHERE id = ?`, ad, dpID)
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleToggleDevice(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	en := 0
	if req.Enabled {
		en = 1
	}
	_, _ = s.store.Noc.Exec(`UPDATE devices SET enabled = ?, updated_at = ? WHERE id = ?`, en, time.Now().Unix(), devID)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleDeleteDevice(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM devices WHERE id = ?`, devID)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleListOutages(w http.ResponseWriter, r *http.Request) {
	statusFilter := r.URL.Query().Get("status")
	devIDFilter, _ := strconv.ParseInt(r.URL.Query().Get("device_id"), 10, 64)
	mapIDFilter, _ := strconv.ParseInt(r.URL.Query().Get("map_id"), 10, 64)
	limit := 250
	if lStr := r.URL.Query().Get("limit"); lStr != "" {
		if lv, err := strconv.Atoi(lStr); err == nil && lv > 0 && lv <= 1000 {
			limit = lv
		}
	}

	clauses := make([]string, 0, 3)
	args := make([]any, 0, 16)
	switch statusFilter {
	case "active":
		clauses = append(clauses, "ended_at = 0")
	case "resolved":
		clauses = append(clauses, "ended_at > 0")
	}
	if devIDFilter > 0 {
		clauses = append(clauses, "device_id = ?")
		args = append(args, devIDFilter)
	}
	if mapIDFilter > 0 {
		var mapDevIDs []int64
		if mRows, merr := s.store.Noc.Query(`SELECT DISTINCT device_id FROM map_nodes WHERE map_id = ? AND device_id IS NOT NULL`, mapIDFilter); merr == nil {
			defer mRows.Close()
			for mRows.Next() {
				var did int64
				if mRows.Scan(&did) == nil && did > 0 {
					mapDevIDs = append(mapDevIDs, did)
				}
			}
		}
		if len(mapDevIDs) == 0 {
			writeJSON(w, http.StatusOK, []any{})
			return
		}
		ph := make([]string, len(mapDevIDs))
		for i, did := range mapDevIDs {
			ph[i] = "?"
			args = append(args, did)
		}
		clauses = append(clauses, "device_id IN ("+strings.Join(ph, ",")+")")
	}
	where := ""
	if len(clauses) > 0 {
		where = "WHERE " + strings.Join(clauses, " AND ")
	}
	args = append(args, limit)

	rows, err := s.store.Metrics.Query(
		`SELECT id, device_id, started_at, ended_at, duration_s, COALESCE(reason, '') FROM outages `+where+` ORDER BY started_at DESC LIMIT ?`,
		args...,
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	// Mapa de dispositivos em memória para enriquecer os eventos sem cruzar DBs em N+1 queries
	devInfo := map[int64]struct {
		name string
		ip   string
		kind string
	}{}
	if dRows, derr := s.store.Noc.Query(`SELECT id, name, primary_ip, device_type FROM devices`); derr == nil {
		defer dRows.Close()
		for dRows.Next() {
			var id int64
			var nm, ip, kd string
			if dRows.Scan(&id, &nm, &ip, &kd) == nil {
				devInfo[id] = struct {
					name string
					ip   string
					kind string
				}{name: nm, ip: ip, kind: kd}
			}
		}
	}

	now := time.Now().Unix()
	out := make([]map[string]any, 0)
	for rows.Next() {
		var id, devID, startedAt, endedAt, durS int64
		var reason string
		if rows.Scan(&id, &devID, &startedAt, &endedAt, &durS, &reason) == nil {
			if endedAt == 0 && startedAt > 0 {
				durS = now - startedAt
			}
			di := devInfo[devID]
			if di.name == "" {
				di.name = fmt.Sprintf("Device #%d", devID)
			}
			out = append(out, map[string]any{
				"id":          id,
				"device_id":   devID,
				"device_name": di.name,
				"device_ip":   di.ip,
				"device_type": di.kind,
				"started_at":  startedAt,
				"ended_at":    endedAt,
				"duration_s":  durS,
				"reason":      reason,
			})
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleAddDeviceProbe(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	var req struct {
		ProbeID int64 `json:"probe_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.ProbeID <= 0 {
		writeErr(w, http.StatusBadRequest, "probe_id é obrigatório")
		return
	}
	res, err := s.store.Noc.Exec(`INSERT OR IGNORE INTO device_probes (device_id, probe_id, enabled) VALUES (?, ?, 1)`, devID, req.ProbeID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleDeleteDeviceProbe(w http.ResponseWriter, r *http.Request) {
	dpID, err := strconv.ParseInt(chi.URLParam(r, "dpID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "dpID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM device_probes WHERE id = ?`, dpID)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleListLags(w http.ResponseWriter, r *http.Request) {
	dev1, _ := strconv.ParseInt(r.URL.Query().Get("dev1"), 10, 64)
	dev2, _ := strconv.ParseInt(r.URL.Query().Get("dev2"), 10, 64)

	rows, err := s.store.Noc.Query(`
		SELECT lg.id, lg.name, COALESCE(NULLIF(lg.group_mode, ''), 'lag'), lg.color, lg.map_id, COALESCE(m.name, ''), lg.master_device_id,
		       COALESCE(md.name, ''), lg.if_index, COALESCE(lg.if_name, '')
		FROM lags lg
		LEFT JOIN maps m ON m.id = lg.map_id
		LEFT JOIN devices md ON md.id = lg.master_device_id
		ORDER BY lg.id DESC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	type lagSummary struct {
		id         int64
		name       string
		groupMode  string
		color      string
		mapID      int64
		mapName    string
		masterID   *int64
		masterName string
		ifIndex    int
		ifName     string
	}
	var lags []lagSummary
	for rows.Next() {
		var item lagSummary
		var mID sql.NullInt64
		if rows.Scan(&item.id, &item.name, &item.groupMode, &item.color, &item.mapID, &item.mapName, &mID, &item.masterName, &item.ifIndex, &item.ifName) == nil {
			if mID.Valid {
				v := mID.Int64
				item.masterID = &v
			}
			lags = append(lags, item)
		}
	}

	out := make([]map[string]any, 0, len(lags))
	for _, lg := range lags {
		cRows, cerr := s.store.Noc.Query(`
			SELECT COALESCE(c.id, 0),
			       COALESCE(NULLIF(c.src_if_name, ''), l.src_if_name, ''),
			       COALESCE(NULLIF(c.dst_if_name, ''), l.dst_if_name, ''),
			       COALESCE(NULLIF(c.speed_mbps, 0), l.speed_mbps, 1000),
			       COALESCE(c.master_device_id, 0),
			       COALESCE(c.slave_device_id, 0)
			FROM links l
			LEFT JOIN cables c ON c.id = l.cable_id
			WHERE l.lag_id = ?
			GROUP BY COALESCE(NULLIF(c.id, 0), -l.id)
			ORDER BY MIN(l.id) ASC`, lg.id)
		cables := make([]map[string]any, 0)
		score := 0
		if lg.masterID != nil && (dev1 > 0 && *lg.masterID == dev1 || dev2 > 0 && *lg.masterID == dev2) {
			score += 2
		}
		if cerr == nil {
			for cRows.Next() {
				var cid, mDev, sDev int64
				var sIf, dIf string
				var spd int
				if cRows.Scan(&cid, &sIf, &dIf, &spd, &mDev, &sDev) == nil {
					if dev1 > 0 && dev2 > 0 && ((mDev == dev1 && sDev == dev2) || (mDev == dev2 && sDev == dev1)) {
						score += 10
					} else if dev1 > 0 && (mDev == dev1 || sDev == dev1) {
						score += 3
					} else if dev2 > 0 && (mDev == dev2 || sDev == dev2) {
						score += 3
					}
					cables = append(cables, map[string]any{
						"cable_id":    cid,
						"src_if_name": sIf,
						"dst_if_name": dIf,
						"speed_mbps":  spd,
					})
				}
			}
			cRows.Close()
		}
		if len(cables) == 0 {
			continue
		}
		out = append(out, map[string]any{
			"id":               lg.id,
			"name":             lg.name,
			"group_mode":       lg.groupMode,
			"color":            lg.color,
			"map_id":           lg.mapID,
			"map_name":         lg.mapName,
			"master_device_id": lg.masterID,
			"master_name":      lg.masterName,
			"if_index":         lg.ifIndex,
			"if_name":          lg.ifName,
			"cables":           cables,
			"score":            score,
		})
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleAttachLagToMap(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	var req struct {
		LagID     int64  `json:"lag_id"`
		SrcNodeID int64  `json:"src_node_id"`
		DstNodeID int64  `json:"dst_node_id"`
		LayerID   *int64 `json:"layer_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.LagID <= 0 || req.SrcNodeID <= 0 || req.DstNodeID <= 0 || req.SrcNodeID == req.DstNodeID {
		writeErr(w, http.StatusBadRequest, "lag_id, src_node_id e dst_node_id válidos são obrigatórios")
		return
	}

	rows, err := s.store.Noc.Query(`
		SELECT COALESCE(c.id, 0),
		       COALESCE(c.master_device_id, l.master_device_id, 0),
		       COALESCE(c.slave_device_id, l.slave_device_id, 0),
		       COALESCE(c.src_if_index, l.src_if_index, 0),
		       COALESCE(NULLIF(c.src_if_name, ''), l.src_if_name, ''),
		       COALESCE(c.dst_if_index, l.dst_if_index, 0),
		       COALESCE(NULLIF(c.dst_if_name, ''), l.dst_if_name, ''),
		       COALESCE(NULLIF(c.link_type, ''), l.link_type, 'fiber'),
		       COALESCE(NULLIF(c.speed_mbps, 0), l.speed_mbps, 1000)
		FROM links l
		LEFT JOIN cables c ON c.id = l.cable_id
		WHERE l.lag_id = ?
		GROUP BY COALESCE(NULLIF(c.id, 0), -l.id)
		ORDER BY MIN(l.id) ASC`, req.LagID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	type memberSpec struct {
		cableID   int64
		masterID  int64
		slaveID   int64
		srcIfIdx  int
		srcIfName string
		dstIfIdx  int
		dstIfName string
		linkType  string
		speedMbps int
	}
	var members []memberSpec
	for rows.Next() {
		var m memberSpec
		if rows.Scan(&m.cableID, &m.masterID, &m.slaveID, &m.srcIfIdx, &m.srcIfName, &m.dstIfIdx, &m.dstIfName, &m.linkType, &m.speedMbps) == nil {
			members = append(members, m)
		}
	}
	rows.Close()

	if len(members) == 0 {
		writeErr(w, http.StatusBadRequest, "Este LAG não possui cabos membros para inserir")
		return
	}

	// Gera offsets suaves para que os cabos paralelos do LAG não fiquem sobrepostos
	n := len(members)
	now := time.Now().Unix()
	createdIDs := make([]int64, 0, n)
	for i, m := range members {
		offset := (float64(i) - float64(n-1)/2.0) * 20.0
		var cableArg, masterArg, slaveArg any
		if m.cableID > 0 {
			cableArg = m.cableID
		}
		if m.masterID > 0 {
			masterArg = m.masterID
		}
		if m.slaveID > 0 {
			slaveArg = m.slaveID
		}
		res, ierr := s.store.Noc.Exec(`
			INSERT INTO links (map_id, src_node_id, dst_node_id, cable_id, lag_id, layer_id, master_device_id, slave_device_id, src_if_index, src_if_name, dst_if_index, dst_if_name, link_type, speed_mbps, curve_offset, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			mapID, req.SrcNodeID, req.DstNodeID, cableArg, req.LagID, req.LayerID, masterArg, slaveArg, m.srcIfIdx, m.srcIfName, m.dstIfIdx, m.dstIfName, m.linkType, m.speedMbps, offset, now,
		)
		if ierr == nil {
			if id, _ := res.LastInsertId(); id > 0 {
				createdIDs = append(createdIDs, id)
			}
		}
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"lag_id":      req.LagID,
		"created_ids": createdIDs,
		"count":       len(createdIDs),
	})
}

func (s *Server) handleMatchLags(w http.ResponseWriter, r *http.Request) {
	raw := strings.TrimSpace(r.URL.Query().Get("cable_ids"))
	if raw == "" {
		writeJSON(w, http.StatusOK, []any{})
		return
	}
	var ids []int64
	for _, part := range strings.Split(raw, ",") {
		if id, err := strconv.ParseInt(strings.TrimSpace(part), 10, 64); err == nil && id > 0 {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		writeJSON(w, http.StatusOK, []any{})
		return
	}
	placeholders := strings.TrimRight(strings.Repeat("?,", len(ids)), ",")
	args := make([]any, len(ids))
	for i, id := range ids {
		args[i] = id
	}
	q := fmt.Sprintf(`
		SELECT DISTINCT lg.id, lg.name, lg.color, lg.map_id, COALESCE(m.name, ''), lg.master_device_id, lg.if_index, COALESCE(lg.if_name, ''), lg.rx_bps, lg.tx_bps
		FROM lags lg
		JOIN links l ON l.lag_id = lg.id
		LEFT JOIN maps m ON m.id = lg.map_id
		WHERE l.cable_id IN (%s)
		ORDER BY lg.id ASC`, placeholders)
	rows, err := s.store.Noc.Query(q, args...)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]map[string]any, 0)
	for rows.Next() {
		var id, mapID int64
		var name, color, mapName, ifName string
		var masterID sql.NullInt64
		var ifIndex int
		var rx, tx float64
		if rows.Scan(&id, &name, &color, &mapID, &mapName, &masterID, &ifIndex, &ifName, &rx, &tx) == nil {
			var mPtr *int64
			if masterID.Valid {
				v := masterID.Int64
				mPtr = &v
			}
			out = append(out, map[string]any{
				"id":               id,
				"name":             name,
				"color":            color,
				"map_id":           mapID,
				"map_name":         mapName,
				"master_device_id": mPtr,
				"if_index":         ifIndex,
				"if_name":          ifName,
				"rx_bps":           rx,
				"tx_bps":           tx,
			})
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleListLagMembers(w http.ResponseWriter, r *http.Request) {
	lagID, err := strconv.ParseInt(chi.URLParam(r, "lagID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "lagID inválido")
		return
	}
	rows, err := s.store.Noc.Query(`
		SELECT COALESCE(c.id, 0),
		       COALESCE(NULLIF(c.src_if_name, ''), l.src_if_name, ''),
		       COALESCE(NULLIF(c.dst_if_name, ''), l.dst_if_name, ''),
		       COALESCE(NULLIF(c.speed_mbps, 0), l.speed_mbps, 1000),
		       GROUP_CONCAT(DISTINCT m.name)
		FROM links l
		LEFT JOIN cables c ON c.id = l.cable_id
		LEFT JOIN maps m ON m.id = l.map_id
		WHERE l.lag_id = ?
		GROUP BY COALESCE(NULLIF(c.id, 0), -l.id)
		ORDER BY MIN(l.id) ASC`, lagID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	out := make([]map[string]any, 0)
	for rows.Next() {
		var cableID int64
		var srcIf, dstIf, mapNames string
		var speedMbps int
		if rows.Scan(&cableID, &srcIf, &dstIf, &speedMbps, &mapNames) == nil {
			out = append(out, map[string]any{
				"cable_id":    cableID,
				"src_if_name": srcIf,
				"dst_if_name": dstIf,
				"speed_mbps":  speedMbps,
				"map_names":   mapNames,
			})
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateLag(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	var req struct {
		Name       string  `json:"name"`
		GroupMode  string  `json:"group_mode"`
		Color      string  `json:"color"`
		LinkIDs    []int64 `json:"link_ids"`
		ReuseLagID *int64  `json:"reuse_lag_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || len(req.LinkIDs) < 1 {
		writeErr(w, http.StatusBadRequest, "informe ao menos 1 link_id")
		return
	}
	if req.ReuseLagID != nil && *req.ReuseLagID > 0 {
		for _, lid := range req.LinkIDs {
			_, _ = s.store.Noc.Exec(`UPDATE links SET lag_id = ? WHERE id = ? AND map_id = ?`, *req.ReuseLagID, lid, mapID)
		}
		// Também vincula automaticamente outros links deste mapa cujos cabos já pertencem a esse LAG globalmente
		resSync, _ := s.store.Noc.Exec(`
			UPDATE links
			SET lag_id = ?
			WHERE map_id = ?
			  AND (lag_id IS NULL OR lag_id = 0)
			  AND cable_id IN (
				SELECT DISTINCT l2.cable_id FROM links l2 WHERE l2.lag_id = ? AND l2.cable_id IS NOT NULL AND l2.cable_id > 0
			  )`, *req.ReuseLagID, mapID, *req.ReuseLagID)
		extra := int64(0)
		if resSync != nil {
			extra, _ = resSync.RowsAffected()
		}
		writeJSON(w, http.StatusOK, map[string]any{"id": *req.ReuseLagID, "reused": true, "extra_linked": extra})
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		req.Name = "LAG"
	}
	if req.GroupMode != "ecmp" {
		req.GroupMode = "lag"
	}
	if req.Color == "" {
		if req.GroupMode == "ecmp" {
			req.Color = "#06b6d4"
		} else {
			req.Color = "#a855f7"
		}
	}
	res, err := s.store.Noc.Exec(`INSERT INTO lags (map_id, name, group_mode, color, created_at) VALUES (?, ?, ?, ?, ?)`, mapID, strings.TrimSpace(req.Name), req.GroupMode, req.Color, time.Now().Unix())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	lagID, _ := res.LastInsertId()
	for _, lid := range req.LinkIDs {
		_, _ = s.store.Noc.Exec(`UPDATE links SET lag_id = ? WHERE id = ? AND map_id = ?`, lagID, lid, mapID)
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": lagID, "name": req.Name})
}

func (s *Server) handleUpdateLag(w http.ResponseWriter, r *http.Request) {
	lagID, err := strconv.ParseInt(chi.URLParam(r, "lagID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "lagID inválido")
		return
	}
	var req struct {
		Name           string `json:"name"`
		GroupMode      string `json:"group_mode"`
		Color          string `json:"color"`
		MasterDeviceID *int64 `json:"master_device_id"`
		IfIndex        int    `json:"if_index"`
		IfName         string `json:"if_name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		req.Name = "LAG"
	}
	if req.GroupMode != "ecmp" {
		req.GroupMode = "lag"
	}
	if req.Color == "" {
		req.Color = "#a855f7"
	}
	if _, err := s.store.Noc.Exec(
		`UPDATE lags SET name = ?, group_mode = ?, color = ?, master_device_id = ?, if_index = ?, if_name = ? WHERE id = ?`,
		strings.TrimSpace(req.Name), req.GroupMode, req.Color, req.MasterDeviceID, req.IfIndex, req.IfName, lagID,
	); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleDeleteLag(w http.ResponseWriter, r *http.Request) {
	lagID, err := strconv.ParseInt(chi.URLParam(r, "lagID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "lagID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`UPDATE links SET lag_id = NULL WHERE lag_id = ?`, lagID)
	_, _ = s.store.Noc.Exec(`DELETE FROM lags WHERE id = ?`, lagID)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleToggleChannel(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "channelID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "channelID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`UPDATE notification_channels SET enabled = CASE WHEN enabled = 1 THEN 0 ELSE 1 END WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleToggleChannelGlobal(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "channelID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "channelID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`UPDATE notification_channels SET is_global = CASE WHEN COALESCE(is_global, 1) = 1 THEN 0 ELSE 1 END WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) dialDeviceSNMP(devID int64) (*gosnmp.GoSNMP, error) {
	var ip, version string
	var commEnc []byte
	var port int
	err := s.store.Noc.QueryRow(`
		SELECT d.primary_ip, COALESCE(sp.version, 'v2c'), sp.community_enc, COALESCE(sp.port, 161)
		FROM devices d
		LEFT JOIN snmp_profiles sp ON sp.id = d.snmp_profile_id
		WHERE d.id = ?`, devID).Scan(&ip, &version, &commEnc, &port)
	if err != nil || ip == "" {
		return nil, fmt.Errorf("dispositivo sem IP")
	}
	comm := "public"
	if len(commEnc) > 0 {
		if dec, derr := s.cipher.Decrypt(commEnc); derr == nil && len(dec) > 0 {
			comm = string(dec)
		}
	}
	ver := gosnmp.Version2c
	if strings.EqualFold(version, "v1") {
		ver = gosnmp.Version1
	}
	client := &gosnmp.GoSNMP{
		Target:    ip,
		Port:      uint16(port),
		Community: comm,
		Version:   ver,
		Timeout:   2 * time.Second,
		Retries:   1,
	}
	if err := client.Connect(); err != nil {
		return nil, err
	}
	return client, nil
}

func (s *Server) handleGetDeviceSNMPInfo(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	client, err := s.dialDeviceSNMP(devID)
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("erro SNMP: %v", err))
		return
	}
	defer client.Conn.Close()

	oids := []string{".1.3.6.1.2.1.1.1.0", ".1.3.6.1.2.1.1.5.0", ".1.3.6.1.2.1.1.6.0"}
	pkt, err := client.Get(oids)
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("erro SNMP GET: %v", err))
		return
	}
	var sysDescr, sysName, sysLocation string
	for _, v := range pkt.Variables {
		b, ok := v.Value.([]byte)
		if !ok {
			continue
		}
		val := strings.TrimSpace(string(b))
		switch v.Name {
		case ".1.3.6.1.2.1.1.1.0":
			sysDescr = val
		case ".1.3.6.1.2.1.1.5.0":
			sysName = val
		case ".1.3.6.1.2.1.1.6.0":
			sysLocation = val
		}
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"sys_descr":    sysDescr,
		"sys_name":     sysName,
		"sys_location": sysLocation,
	})
}

func (s *Server) handleDiscoverInterfaces(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	client, err := s.dialDeviceSNMP(devID)
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("erro SNMP connect: %v", err))
		return
	}
	defer client.Conn.Close()

	type ifInfo struct {
		IfIndex   int    `json:"if_index"`
		Name      string `json:"name"`
		SpeedMbps int    `json:"speed_mbps"`
		Status    string `json:"status"`
	}
	byIdx := make(map[int]*ifInfo)
	getOrNew := func(idx int) *ifInfo {
		if v, ok := byIdx[idx]; ok {
			return v
		}
		v := &ifInfo{IfIndex: idx, SpeedMbps: 1000, Status: "unknown"}
		byIdx[idx] = v
		return v
	}

	walkWithFallback := func(oid string, fn gosnmp.WalkFunc) {
		count := 0
		wrapped := func(pdu gosnmp.SnmpPDU) error {
			count++
			return fn(pdu)
		}
		if client.Version != gosnmp.Version1 {
			if err := client.BulkWalk(oid, wrapped); err == nil && count > 0 {
				return
			}
		}
		_ = client.Walk(oid, fn)
	}

	// Walk ifName (.1.3.6.1.2.1.31.1.1.1.1), fallback ifDescr (.1.3.6.1.2.1.2.2.1.2)
	walkWithFallback(".1.3.6.1.2.1.31.1.1.1.1", func(pdu gosnmp.SnmpPDU) error {
		parts := strings.Split(pdu.Name, ".")
		if idx, convErr := strconv.Atoi(parts[len(parts)-1]); convErr == nil {
			if b, ok := pdu.Value.([]byte); ok {
				getOrNew(idx).Name = strings.TrimSpace(string(b))
			}
		}
		return nil
	})
	if len(byIdx) == 0 {
		walkWithFallback(".1.3.6.1.2.1.2.2.1.2", func(pdu gosnmp.SnmpPDU) error {
			parts := strings.Split(pdu.Name, ".")
			if idx, convErr := strconv.Atoi(parts[len(parts)-1]); convErr == nil {
				if b, ok := pdu.Value.([]byte); ok {
					getOrNew(idx).Name = strings.TrimSpace(string(b))
				}
			}
			return nil
		})
	}
	gotSpeed := false
	walkWithFallback(".1.3.6.1.2.1.31.1.1.1.15", func(pdu gosnmp.SnmpPDU) error {
		parts := strings.Split(pdu.Name, ".")
		if idx, convErr := strconv.Atoi(parts[len(parts)-1]); convErr == nil {
			if it, ok := byIdx[idx]; ok {
				if spd := gosnmp.ToBigInt(pdu.Value).Int64(); spd > 0 {
					it.SpeedMbps = int(spd)
					gotSpeed = true
				}
			}
		}
		return nil
	})
	if !gotSpeed {
		walkWithFallback(".1.3.6.1.2.1.2.2.1.5", func(pdu gosnmp.SnmpPDU) error {
			parts := strings.Split(pdu.Name, ".")
			if idx, convErr := strconv.Atoi(parts[len(parts)-1]); convErr == nil {
				if it, ok := byIdx[idx]; ok {
					if bps := gosnmp.ToBigInt(pdu.Value).Int64(); bps > 0 {
						mbps := int(bps / 1_000_000)
						if mbps > 0 {
							it.SpeedMbps = mbps
						}
					}
				}
			}
			return nil
		})
	}
	walkWithFallback(".1.3.6.1.2.1.2.2.1.8", func(pdu gosnmp.SnmpPDU) error {
		parts := strings.Split(pdu.Name, ".")
		if idx, convErr := strconv.Atoi(parts[len(parts)-1]); convErr == nil {
			if it, ok := byIdx[idx]; ok {
				if gosnmp.ToBigInt(pdu.Value).Int64() == 1 {
					it.Status = "up"
				} else {
					it.Status = "down"
				}
			}
		}
		return nil
	})

	out := make([]ifInfo, 0, len(byIdx))
	for _, it := range byIdx {
		if it.Name != "" {
			out = append(out, *it)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].IfIndex < out[j].IfIndex
	})
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleRemoveLinkFromLag(w http.ResponseWriter, r *http.Request) {
	lagID, err1 := strconv.ParseInt(chi.URLParam(r, "lagID"), 10, 64)
	linkID, err2 := strconv.ParseInt(chi.URLParam(r, "linkID"), 10, 64)
	if err1 != nil || err2 != nil || lagID <= 0 || linkID <= 0 {
		writeErr(w, http.StatusBadRequest, "IDs inválidos")
		return
	}
	if _, err := s.store.Noc.Exec(`UPDATE links SET lag_id = NULL WHERE id = ? AND lag_id = ?`, linkID, lagID); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func isValidNoteEntityType(t string) bool {
	switch t {
	case "device", "service", "probe", "link", "map":
		return true
	default:
		return false
	}
}

func (s *Server) handleListNotes(w http.ResponseWriter, r *http.Request) {
	entityType := strings.TrimSpace(r.URL.Query().Get("entity_type"))
	entityID, err := strconv.ParseInt(r.URL.Query().Get("entity_id"), 10, 64)
	if !isValidNoteEntityType(entityType) || err != nil || entityID <= 0 {
		writeErr(w, http.StatusBadRequest, "entity_type e entity_id válidos são obrigatórios")
		return
	}
	rows, err := s.store.Noc.Query(
		`SELECT id, entity_type, entity_id, content, created_at FROM notes WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC, id DESC`,
		entityType, entityID,
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]models.Note, 0)
	for rows.Next() {
		var n models.Note
		if rows.Scan(&n.ID, &n.EntityType, &n.EntityID, &n.Content, &n.CreatedAt) == nil {
			out = append(out, n)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateNote(w http.ResponseWriter, r *http.Request) {
	var req struct {
		EntityType string `json:"entity_type"`
		EntityID   int64  `json:"entity_id"`
		Content    string `json:"content"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	req.EntityType = strings.TrimSpace(req.EntityType)
	req.Content = strings.TrimSpace(req.Content)
	if !isValidNoteEntityType(req.EntityType) || req.EntityID <= 0 || req.Content == "" {
		writeErr(w, http.StatusBadRequest, "entity_type, entity_id e content são obrigatórios")
		return
	}
	now := time.Now().Unix()
	res, err := s.store.Noc.Exec(
		`INSERT INTO notes (entity_type, entity_id, content, created_at) VALUES (?, ?, ?, ?)`,
		req.EntityType, req.EntityID, req.Content, now,
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, models.Note{
		ID:         id,
		EntityType: req.EntityType,
		EntityID:   req.EntityID,
		Content:    req.Content,
		CreatedAt:  now,
	})
}

func (s *Server) handleUpdateNote(w http.ResponseWriter, r *http.Request) {
	noteID, err := strconv.ParseInt(chi.URLParam(r, "noteID"), 10, 64)
	if err != nil || noteID <= 0 {
		writeErr(w, http.StatusBadRequest, "noteID inválido")
		return
	}
	var req struct {
		Content string `json:"content"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	req.Content = strings.TrimSpace(req.Content)
	if req.Content == "" {
		writeErr(w, http.StatusBadRequest, "content é obrigatório")
		return
	}
	if _, err := s.store.Noc.Exec(`UPDATE notes SET content = ? WHERE id = ?`, req.Content, noteID); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteNote(w http.ResponseWriter, r *http.Request) {
	noteID, err := strconv.ParseInt(chi.URLParam(r, "noteID"), 10, 64)
	if err != nil || noteID <= 0 {
		writeErr(w, http.StatusBadRequest, "noteID inválido")
		return
	}
	if _, err := s.store.Noc.Exec(`DELETE FROM notes WHERE id = ?`, noteID); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func defaultGlobalSettings() map[string]string {
	return map[string]string{
		"noc_name":             "StillDude",
		"lag_display_mode":     "individual",
		"link_appearance":      "standard",
		"map_refresh_sec":      "5",
		"probe_fail_threshold": "3",
		"alert_delay_s":        "0",
		"show_badges":          "false",
		"show_uptime_pill":     "true",
		"sound_alerts":         "true",
		"save_ddm_metrics":     "true",
		"aura_min_opacity":     "0.10",
		"aura_max_opacity":     "0.35",
		"aura_width":           "24",
		"aura_pulse_sec":       "4",
		"aura_flow_sec":        "3.5",
		"aura_blur_px":         "15",
		"aura_amp_pct":         "20",
	}
}

func probeSidecarAvailable(envName, defaultURL string) bool {
	raw := strings.TrimSpace(os.Getenv(envName))
	if strings.EqualFold(raw, "disabled") || strings.EqualFold(raw, "off") || raw == "0" || strings.EqualFold(raw, "false") {
		return false
	}
	if raw == "" {
		raw = defaultURL
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return false
	}
	host := u.Host
	if !strings.Contains(host, ":") {
		if u.Scheme == "https" {
			host += ":443"
		} else {
			host += ":80"
		}
	}
	conn, err := net.DialTimeout("tcp", host, 350*time.Millisecond)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

func (s *Server) handleGetCapabilities(w http.ResponseWriter, r *http.Request) {
	var winboxOK, browserOK, rdpOK bool
	var wg sync.WaitGroup
	wg.Add(3)
	go func() {
		defer wg.Done()
		winboxOK = probeSidecarAvailable("NOC_WINBOX_URL", "http://winbox-web:6080")
	}()
	go func() {
		defer wg.Done()
		browserOK = probeSidecarAvailable("NOC_BROWSER_URL", "http://browser-web:6080")
	}()
	go func() {
		defer wg.Done()
		if gAddr := guacdAddr(); gAddr != "" {
			if c, err := net.DialTimeout("tcp", gAddr, 800*time.Millisecond); err == nil {
				_ = c.Close()
				rdpOK = true
			}
		}
	}()
	wg.Wait()
	writeJSON(w, http.StatusOK, map[string]bool{
		"winbox_web":  winboxOK,
		"browser_web": browserOK,
		"rdp_web":     rdpOK,
	})
}

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request) {
	out := defaultGlobalSettings()
	rows, err := s.store.Noc.Query(`SELECT key, value FROM global_settings`)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var k, v string
			if rows.Scan(&k, &v) == nil {
				out[k] = v
			}
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request) {
	var req map[string]string
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	allowed := defaultGlobalSettings()
	for k, v := range req {
		if _, ok := allowed[k]; !ok {
			continue
		}
		_, _ = s.store.Noc.Exec(`INSERT OR REPLACE INTO global_settings (key, value) VALUES (?, ?)`, k, strings.TrimSpace(v))
	}
	s.handleGetSettings(w, r)
}

type deviceTypeRow struct {
	Slug      string `json:"slug"`
	Label     string `json:"label"`
	Shape     string `json:"shape"`
	Color     string `json:"color"`
	IconImage string `json:"icon_image"`
}

func (s *Server) handleListDeviceTypes(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`SELECT slug, label, shape, color, icon_image FROM device_types ORDER BY label ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]deviceTypeRow, 0)
	for rows.Next() {
		var it deviceTypeRow
		if rows.Scan(&it.Slug, &it.Label, &it.Shape, &it.Color, &it.IconImage) == nil {
			out = append(out, it)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateDeviceType(w http.ResponseWriter, r *http.Request) {
	var req deviceTypeRow
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	req.Slug = strings.ToLower(strings.TrimSpace(req.Slug))
	req.Label = strings.TrimSpace(req.Label)
	if req.Slug == "" || req.Label == "" {
		writeErr(w, http.StatusBadRequest, "slug e label são obrigatórios")
		return
	}
	if req.Shape == "" {
		req.Shape = "rounded"
	}
	if req.Color == "" {
		req.Color = "#38bdf8"
	}
	if _, err := s.store.Noc.Exec(
		`INSERT INTO device_types (slug, label, shape, color, icon_image) VALUES (?, ?, ?, ?, ?)`,
		req.Slug, req.Label, req.Shape, req.Color, req.IconImage,
	); err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, req)
}

func (s *Server) handleUpdateDeviceType(w http.ResponseWriter, r *http.Request) {
	slug := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "slug")))
	var req deviceTypeRow
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Label) == "" {
		writeErr(w, http.StatusBadRequest, "label é obrigatório")
		return
	}
	if req.Shape == "" {
		req.Shape = "rounded"
	}
	if req.Color == "" {
		req.Color = "#38bdf8"
	}
	if _, err := s.store.Noc.Exec(
		`UPDATE device_types SET label = ?, shape = ?, color = ?, icon_image = ? WHERE slug = ?`,
		strings.TrimSpace(req.Label), req.Shape, req.Color, req.IconImage, slug,
	); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	req.Slug = slug
	writeJSON(w, http.StatusOK, req)
}

func (s *Server) handleDeleteDeviceType(w http.ResponseWriter, r *http.Request) {
	slug := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "slug")))
	_, _ = s.store.Noc.Exec(`DELETE FROM device_types WHERE slug = ?`, slug)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListTenants(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	rows, err := s.store.Noc.Query(`SELECT id, name, description, color, parent_id FROM tenants ORDER BY name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]models.Tenant, 0)
	for rows.Next() {
		var t models.Tenant
		var parentID sql.NullInt64
		if rows.Scan(&t.ID, &t.Name, &t.Description, &t.Color, &parentID) == nil {
			if parentID.Valid {
				v := parentID.Int64
				t.ParentID = &v
			}
			if u != nil && !u.IsSuperuser {
				if _, ok := u.Permissions[t.ID]; !ok {
					continue
				}
			}
			out = append(out, t)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateTenant(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		Color       string `json:"color"`
		ParentID    *int64 `json:"parent_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "name é obrigatório")
		return
	}
	if req.Color == "" {
		req.Color = "#38bdf8"
	}
	if req.ParentID != nil && *req.ParentID <= 0 {
		req.ParentID = nil
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO tenants (name, description, color, parent_id, created_at) VALUES (?, ?, ?, ?, ?)`,
		strings.TrimSpace(req.Name), req.Description, req.Color, req.ParentID, time.Now().Unix(),
	)
	if err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, models.Tenant{ID: id, Name: strings.TrimSpace(req.Name), Description: req.Description, Color: req.Color, ParentID: req.ParentID})
}

func (s *Server) handleUpdateTenant(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "tenantID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "tenantID inválido")
		return
	}
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		Color       string `json:"color"`
		ParentID    *int64 `json:"parent_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "name é obrigatório")
		return
	}
	if req.Color == "" {
		req.Color = "#38bdf8"
	}
	if req.ParentID != nil && (*req.ParentID <= 0 || *req.ParentID == id) {
		req.ParentID = nil
	}
	if _, err := s.store.Noc.Exec(
		`UPDATE tenants SET name = ?, description = ?, color = ?, parent_id = ? WHERE id = ?`,
		strings.TrimSpace(req.Name), req.Description, req.Color, req.ParentID, id,
	); err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteTenant(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "tenantID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "tenantID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM tenants WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleSetTenantMaps(w http.ResponseWriter, r *http.Request) {
	tenantID, err := strconv.ParseInt(chi.URLParam(r, "tenantID"), 10, 64)
	if err != nil || tenantID <= 0 {
		writeErr(w, http.StatusBadRequest, "tenantID inválido")
		return
	}
	var req struct {
		MapIDs []int64 `json:"map_ids"`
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
	_, _ = tx.Exec(`UPDATE maps SET tenant_id = NULL WHERE tenant_id = ?`, tenantID)
	for _, mid := range req.MapIDs {
		_, _ = tx.Exec(`UPDATE maps SET tenant_id = ? WHERE id = ?`, tenantID, mid)
	}
	if err := tx.Commit(); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListLayers(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil || mapID <= 0 {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	rows, err := s.store.Noc.Query(`SELECT id, map_id, name, sort_order, visible FROM map_layers WHERE map_id = ? ORDER BY sort_order ASC, id ASC`, mapID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]models.MapLayer, 0)
	for rows.Next() {
		var ly models.MapLayer
		var visInt int
		if rows.Scan(&ly.ID, &ly.MapID, &ly.Name, &ly.SortOrder, &visInt) == nil {
			ly.Visible = visInt == 1
			out = append(out, ly)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateLayer(w http.ResponseWriter, r *http.Request) {
	mapID, err := strconv.ParseInt(chi.URLParam(r, "mapID"), 10, 64)
	if err != nil || mapID <= 0 {
		writeErr(w, http.StatusBadRequest, "mapID inválido")
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "name é obrigatório")
		return
	}
	res, err := s.store.Noc.Exec(`INSERT INTO map_layers (map_id, name, sort_order, visible) VALUES (?, ?, 0, 1)`, mapID, strings.TrimSpace(req.Name))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, models.MapLayer{ID: id, MapID: mapID, Name: strings.TrimSpace(req.Name), Visible: true})
}

func (s *Server) handleUpdateLayer(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "layerID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "layerID inválido")
		return
	}
	var req struct {
		Name    *string `json:"name"`
		Visible *bool   `json:"visible"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		_, _ = s.store.Noc.Exec(`UPDATE map_layers SET name = ? WHERE id = ?`, strings.TrimSpace(*req.Name), id)
	}
	if req.Visible != nil {
		vis := 0
		if *req.Visible {
			vis = 1
		}
		_, _ = s.store.Noc.Exec(`UPDATE map_layers SET visible = ? WHERE id = ?`, vis, id)
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteLayer(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "layerID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "layerID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM map_layers WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type deviceToolRow struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	ToolType    string `json:"tool_type"`
	DeviceTypes string `json:"device_types"`
	Command     string `json:"command"`
	Description string `json:"description"`
}

func (s *Server) handleListTools(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`SELECT id, name, tool_type, device_types, command, description FROM device_tools ORDER BY name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]deviceToolRow, 0)
	for rows.Next() {
		var tl deviceToolRow
		if rows.Scan(&tl.ID, &tl.Name, &tl.ToolType, &tl.DeviceTypes, &tl.Command, &tl.Description) == nil {
			out = append(out, tl)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateTool(w http.ResponseWriter, r *http.Request) {
	var req deviceToolRow
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "name é obrigatório")
		return
	}
	if req.ToolType == "" {
		req.ToolType = "ssh_cmd"
	}
	if strings.TrimSpace(req.DeviceTypes) == "" {
		req.DeviceTypes = "*"
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO device_tools (name, tool_type, device_types, command, description) VALUES (?, ?, ?, ?, ?)`,
		strings.TrimSpace(req.Name), req.ToolType, strings.TrimSpace(req.DeviceTypes), req.Command, req.Description,
	)
	if err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	req.ID, _ = res.LastInsertId()
	writeJSON(w, http.StatusCreated, req)
}

func (s *Server) handleUpdateTool(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "toolID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "toolID inválido")
		return
	}
	var req deviceToolRow
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "name é obrigatório")
		return
	}
	if strings.TrimSpace(req.DeviceTypes) == "" {
		req.DeviceTypes = "*"
	}
	if _, err := s.store.Noc.Exec(
		`UPDATE device_tools SET name = ?, tool_type = ?, device_types = ?, command = ?, description = ? WHERE id = ?`,
		strings.TrimSpace(req.Name), req.ToolType, strings.TrimSpace(req.DeviceTypes), req.Command, req.Description, id,
	); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	req.ID = id
	writeJSON(w, http.StatusOK, req)
}

func (s *Server) handleDeleteTool(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "toolID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "toolID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM device_tools WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleRunDeviceTool(w http.ResponseWriter, r *http.Request) {
	devID, err1 := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	toolID, err2 := strconv.ParseInt(chi.URLParam(r, "toolID"), 10, 64)
	if err1 != nil || err2 != nil || devID <= 0 || toolID <= 0 {
		writeErr(w, http.StatusBadRequest, "IDs inválidos")
		return
	}
	var devName, devIP string
	if err := s.store.Noc.QueryRow(`SELECT name, primary_ip FROM devices WHERE id = ?`, devID).Scan(&devName, &devIP); err != nil {
		writeErr(w, http.StatusNotFound, "dispositivo não encontrado")
		return
	}
	var tName, tType, cmdTpl string
	if err := s.store.Noc.QueryRow(`SELECT name, tool_type, command FROM device_tools WHERE id = ?`, toolID).Scan(&tName, &tType, &cmdTpl); err != nil {
		writeErr(w, http.StatusNotFound, "tool não encontrada")
		return
	}
	cmdRendered := strings.ReplaceAll(cmdTpl, "{{.IP}}", devIP)
	cmdRendered = strings.ReplaceAll(cmdRendered, "{{.Name}}", devName)

	switch tType {
	case "url":
		writeJSON(w, http.StatusOK, map[string]any{"tool": tName, "type": "url", "url": cmdRendered, "ok": true})
	case "ping":
		pingArgs := []string{"-c", "4", "-W", "1", devIP}
		if strings.Contains(devIP, ":") {
			pingArgs = []string{"-6", "-c", "4", "-W", "1", devIP}
		}
		out, err := exec.CommandContext(r.Context(), "ping", pingArgs...).CombinedOutput()
		writeJSON(w, http.StatusOK, map[string]any{"tool": tName, "type": "output", "ok": err == nil, "output": string(out)})
	case "traceroute":
		trArgs := []string{"-n", "-m", "15", "-w", "1", devIP}
		if strings.Contains(devIP, ":") {
			trArgs = []string{"-6", "-n", "-m", "15", "-w", "1", devIP}
		}
		out, err := exec.CommandContext(r.Context(), "traceroute", trArgs...).CombinedOutput()
		if err != nil && len(out) == 0 {
			out, err = exec.CommandContext(r.Context(), "busybox", append([]string{"traceroute"}, trArgs...)...).CombinedOutput()
		}
		writeJSON(w, http.StatusOK, map[string]any{"tool": tName, "type": "output", "ok": err == nil, "output": string(out)})
	case "ssh_cmd":
		if !s.canUseVault(r.Context()) {
			writeErr(w, http.StatusForbidden, "usuário sem permissão para executar comandos SSH (Cofre Técnico)")
			return
		}
		out, err := s.runDeviceSSHCommand(devID, cmdRendered)
		msg := out
		if err != nil {
			if msg != "" {
				msg += "\n"
			}
			msg += fmt.Sprintf("[ERRO] %v", err)
		}
		writeJSON(w, http.StatusOK, map[string]any{"tool": tName, "type": "output", "ok": err == nil, "output": msg})
	default:
		writeErr(w, http.StatusBadRequest, "tipo de tool não suportado")
	}
}

func (s *Server) handleListGallery(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`SELECT id, name, mime_type, width, height, size_bytes, compressed, created_at FROM image_gallery ORDER BY id DESC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]models.ImageGalleryItem, 0)
	for rows.Next() {
		var it models.ImageGalleryItem
		var compInt int
		if rows.Scan(&it.ID, &it.Name, &it.MimeType, &it.Width, &it.Height, &it.SizeBytes, &compInt, &it.CreatedAt) == nil {
			it.Compressed = compInt != 0
			it.URL = fmt.Sprintf("/api/gallery/%d/raw", it.ID)
			out = append(out, it)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleGetGalleryRaw(w http.ResponseWriter, r *http.Request) {
	imgID, err := strconv.ParseInt(chi.URLParam(r, "imageID"), 10, 64)
	if err != nil || imgID <= 0 {
		writeErr(w, http.StatusBadRequest, "imageID inválido")
		return
	}
	var mimeType string
	var data []byte
	if err := s.store.Noc.QueryRow(`SELECT mime_type, data FROM image_gallery WHERE id = ?`, imgID).Scan(&mimeType, &data); err != nil {
		writeErr(w, http.StatusNotFound, "imagem não encontrada")
		return
	}
	if mimeType == "" {
		mimeType = "application/octet-stream"
	}
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleUploadGallery(w http.ResponseWriter, r *http.Request) {
	// Permite uploads grandes (até 64 MiB) quando o usuário opta por não comprimir
	r.Body = http.MaxBytesReader(w, r.Body, 64<<20)
	if err := r.ParseMultipartForm(16 << 20); err != nil {
		writeErr(w, http.StatusBadRequest, "erro ao ler upload (máx. 64 MB): "+err.Error())
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "campo 'file' é obrigatório")
		return
	}
	defer file.Close()

	raw, err := io.ReadAll(file)
	if err != nil || len(raw) == 0 {
		writeErr(w, http.StatusBadRequest, "arquivo vazio ou ilegível")
		return
	}
	mimeType := strings.TrimSpace(header.Header.Get("Content-Type"))
	if mimeType == "" || mimeType == "application/octet-stream" {
		mimeType = http.DetectContentType(raw)
	}
	if !strings.HasPrefix(mimeType, "image/") {
		lower := strings.ToLower(string(raw[:minInt(len(raw), 512)]))
		if strings.Contains(lower, "<svg") {
			mimeType = "image/svg+xml"
		} else {
			writeErr(w, http.StatusBadRequest, "apenas arquivos de imagem são permitidos ("+mimeType+")")
			return
		}
	}
	name := strings.TrimSpace(r.FormValue("name"))
	if name == "" {
		name = strings.TrimSpace(header.Filename)
	}
	if name == "" {
		name = "imagem"
	}
	width, _ := strconv.Atoi(r.FormValue("width"))
	height, _ := strconv.Atoi(r.FormValue("height"))
	compressed := 0
	if r.FormValue("compressed") == "1" || r.FormValue("compressed") == "true" {
		compressed = 1
	}
	now := time.Now().Unix()
	res, err := s.store.Noc.Exec(
		`INSERT INTO image_gallery (name, mime_type, data, width, height, size_bytes, compressed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		name, mimeType, raw, width, height, int64(len(raw)), compressed, now,
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, models.ImageGalleryItem{
		ID:         id,
		Name:       name,
		MimeType:   mimeType,
		Width:      width,
		Height:     height,
		SizeBytes:  int64(len(raw)),
		Compressed: compressed != 0,
		CreatedAt:  now,
		URL:        fmt.Sprintf("/api/gallery/%d/raw", id),
	})
}

func (s *Server) handleDeleteGallery(w http.ResponseWriter, r *http.Request) {
	imgID, err := strconv.ParseInt(chi.URLParam(r, "imageID"), 10, 64)
	if err != nil || imgID <= 0 {
		writeErr(w, http.StatusBadRequest, "imageID inválido")
		return
	}
	if _, err := s.store.Noc.Exec(`DELETE FROM image_gallery WHERE id = ?`, imgID); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
