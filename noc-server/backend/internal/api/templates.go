package api

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
)

type serviceTemplateProbeDTO struct {
	ProbeID    int64  `json:"probe_id"`
	Name       string `json:"name"`
	ProbeType  string `json:"probe_type"`
	IntervalS  int    `json:"interval_s"`
	ConfigJSON string `json:"config_json"`
}

type serviceTemplateDTO struct {
	ID          int64                     `json:"id"`
	Name        string                    `json:"name"`
	Description string                    `json:"description"`
	DeviceType  string                    `json:"device_type"`
	VendorMatch string                    `json:"vendor_match"`
	ModelMatch  string                    `json:"model_match"`
	ProbeIDs    []int64                   `json:"probe_ids"`
	Probes      []serviceTemplateProbeDTO `json:"probes"`
}

func (s *Server) handleListServiceTemplates(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`SELECT id, name, description, device_type, vendor_match, model_match FROM service_templates ORDER BY name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	list := make([]serviceTemplateDTO, 0)
	for rows.Next() {
		var t serviceTemplateDTO
		if rows.Scan(&t.ID, &t.Name, &t.Description, &t.DeviceType, &t.VendorMatch, &t.ModelMatch) == nil {
			t.ProbeIDs = make([]int64, 0)
			t.Probes = make([]serviceTemplateProbeDTO, 0)
			list = append(list, t)
		}
	}

	for i := range list {
		pRows, perr := s.store.Noc.Query(`
			SELECT p.id, p.name, p.probe_type, p.interval_s, p.config_json
			FROM service_template_probes stp
			JOIN probes p ON p.id = stp.probe_id
			WHERE stp.template_id = ?
			ORDER BY p.name ASC`, list[i].ID)
		if perr == nil {
			for pRows.Next() {
				var p serviceTemplateProbeDTO
				if pRows.Scan(&p.ProbeID, &p.Name, &p.ProbeType, &p.IntervalS, &p.ConfigJSON) == nil {
					list[i].ProbeIDs = append(list[i].ProbeIDs, p.ProbeID)
					list[i].Probes = append(list[i].Probes, p)
				}
			}
			_ = pRows.Close()
		}
	}

	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateServiceTemplate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name        string  `json:"name"`
		Description string  `json:"description"`
		DeviceType  string  `json:"device_type"`
		VendorMatch string  `json:"vendor_match"`
		ModelMatch  string  `json:"model_match"`
		ProbeIDs    []int64 `json:"probe_ids"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "name é obrigatório")
		return
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO service_templates (name, description, device_type, vendor_match, model_match) VALUES (?, ?, ?, ?, ?)`,
		strings.TrimSpace(req.Name), strings.TrimSpace(req.Description), strings.TrimSpace(req.DeviceType), strings.TrimSpace(req.VendorMatch), strings.TrimSpace(req.ModelMatch),
	)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "erro ao criar template (nome duplicado?): "+err.Error())
		return
	}
	tplID, _ := res.LastInsertId()
	for _, pid := range req.ProbeIDs {
		_, _ = s.store.Noc.Exec(`INSERT OR IGNORE INTO service_template_probes (template_id, probe_id) VALUES (?, ?)`, tplID, pid)
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": tplID})
}

func (s *Server) handleUpdateServiceTemplate(w http.ResponseWriter, r *http.Request) {
	tplID, err := strconv.ParseInt(chi.URLParam(r, "tplID"), 10, 64)
	if err != nil || tplID <= 0 {
		writeErr(w, http.StatusBadRequest, "tplID inválido")
		return
	}
	var req struct {
		Name        string  `json:"name"`
		Description string  `json:"description"`
		DeviceType  string  `json:"device_type"`
		VendorMatch string  `json:"vendor_match"`
		ModelMatch  string  `json:"model_match"`
		ProbeIDs    []int64 `json:"probe_ids"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "name é obrigatório")
		return
	}
	_, err = s.store.Noc.Exec(
		`UPDATE service_templates SET name = ?, description = ?, device_type = ?, vendor_match = ?, model_match = ? WHERE id = ?`,
		strings.TrimSpace(req.Name), strings.TrimSpace(req.Description), strings.TrimSpace(req.DeviceType), strings.TrimSpace(req.VendorMatch), strings.TrimSpace(req.ModelMatch), tplID,
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM service_template_probes WHERE template_id = ?`, tplID)
	for _, pid := range req.ProbeIDs {
		_, _ = s.store.Noc.Exec(`INSERT OR IGNORE INTO service_template_probes (template_id, probe_id) VALUES (?, ?)`, tplID, pid)
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteServiceTemplate(w http.ResponseWriter, r *http.Request) {
	tplID, err := strconv.ParseInt(chi.URLParam(r, "tplID"), 10, 64)
	if err != nil || tplID <= 0 {
		writeErr(w, http.StatusBadRequest, "tplID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM service_templates WHERE id = ?`, tplID)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) bindTemplateToDevice(tplID, devID int64) int {
	rows, err := s.store.Noc.Query(`SELECT probe_id, COALESCE(interval_s, 0), COALESCE(NULLIF(fail_threshold, 0), 3) FROM service_template_probes WHERE template_id = ?`, tplID)
	if err != nil {
		return 0
	}
	defer rows.Close()
	added := 0
	for rows.Next() {
		var pid int64
		var iv, ft int
		if rows.Scan(&pid, &iv, &ft) == nil {
			res, err := s.store.Noc.Exec(
				`INSERT OR IGNORE INTO device_probes (device_id, probe_id, enabled, interval_s, fail_threshold, status) VALUES (?, ?, 1, ?, ?, 'unknown')`,
				devID, pid, iv, ft,
			)
			if err == nil {
				if aff, _ := res.RowsAffected(); aff > 0 {
					added++
				}
			}
		}
	}
	return added
}

func (s *Server) handleApplyServiceTemplateToDevice(w http.ResponseWriter, r *http.Request) {
	tplID, err1 := strconv.ParseInt(chi.URLParam(r, "tplID"), 10, 64)
	devID, err2 := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err1 != nil || err2 != nil || tplID <= 0 || devID <= 0 {
		writeErr(w, http.StatusBadRequest, "parâmetros inválidos")
		return
	}
	added := s.bindTemplateToDevice(tplID, devID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "added_probes": added})
}

func (s *Server) handleApplyServiceTemplateMatching(w http.ResponseWriter, r *http.Request) {
	tplID, err := strconv.ParseInt(chi.URLParam(r, "tplID"), 10, 64)
	if err != nil || tplID <= 0 {
		writeErr(w, http.StatusBadRequest, "tplID inválido")
		return
	}
	var devType, vendorMatch, modelMatch string
	if err := s.store.Noc.QueryRow(`SELECT device_type, vendor_match, model_match FROM service_templates WHERE id = ?`, tplID).Scan(&devType, &vendorMatch, &modelMatch); err != nil {
		writeErr(w, http.StatusNotFound, "template não encontrado")
		return
	}
	devType = strings.TrimSpace(strings.ToLower(devType))
	vendorMatch = strings.TrimSpace(strings.ToLower(vendorMatch))
	modelMatch = strings.TrimSpace(strings.ToLower(modelMatch))
	if devType == "" && vendorMatch == "" && modelMatch == "" {
		writeErr(w, http.StatusBadRequest, "defina ao menos um critério (Tipo, Fabricante ou Modelo) para aplicar em lote")
		return
	}

	rows, err := s.store.Noc.Query(`SELECT id, LOWER(device_type), LOWER(vendor), LOWER(model) FROM devices`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	var matchedIDs []int64
	for rows.Next() {
		var did int64
		var dt, v, m string
		if rows.Scan(&did, &dt, &v, &m) == nil {
			if devType != "" && devType != "*" && dt != devType {
				continue
			}
			if vendorMatch != "" && !strings.Contains(v, vendorMatch) {
				continue
			}
			if modelMatch != "" && !strings.Contains(m, modelMatch) {
				continue
			}
			matchedIDs = append(matchedIDs, did)
		}
	}

	totalAdded := 0
	for _, did := range matchedIDs {
		totalAdded += s.bindTemplateToDevice(tplID, did)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":              true,
		"matched_devices": len(matchedIDs),
		"added_probes":    totalAdded,
	})
}

func (s *Server) handleExportServiceTemplate(w http.ResponseWriter, r *http.Request) {
	tplID, err := strconv.ParseInt(chi.URLParam(r, "tplID"), 10, 64)
	if err != nil || tplID <= 0 {
		writeErr(w, http.StatusBadRequest, "tplID inválido")
		return
	}
	var out struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		DeviceType  string `json:"device_type"`
		VendorMatch string `json:"vendor_match"`
		ModelMatch  string `json:"model_match"`
		Probes      []struct {
			Name       string `json:"name"`
			ProbeType  string `json:"probe_type"`
			IntervalS  int    `json:"interval_s"`
			ConfigJSON string `json:"config_json"`
		} `json:"probes"`
	}
	if err := s.store.Noc.QueryRow(`SELECT name, description, device_type, vendor_match, model_match FROM service_templates WHERE id = ?`, tplID).
		Scan(&out.Name, &out.Description, &out.DeviceType, &out.VendorMatch, &out.ModelMatch); err != nil {
		writeErr(w, http.StatusNotFound, "template não encontrado")
		return
	}
	rows, err := s.store.Noc.Query(`
		SELECT p.name, p.probe_type, p.interval_s, p.config_json
		FROM service_template_probes stp
		JOIN probes p ON p.id = stp.probe_id
		WHERE stp.template_id = ?
		ORDER BY p.name ASC`, tplID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var p struct {
				Name       string `json:"name"`
				ProbeType  string `json:"probe_type"`
				IntervalS  int    `json:"interval_s"`
				ConfigJSON string `json:"config_json"`
			}
			if rows.Scan(&p.Name, &p.ProbeType, &p.IntervalS, &p.ConfigJSON) == nil {
				out.Probes = append(out.Probes, p)
			}
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleImportServiceTemplate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		DeviceType  string `json:"device_type"`
		VendorMatch string `json:"vendor_match"`
		ModelMatch  string `json:"model_match"`
		Probes      []struct {
			Name       string `json:"name"`
			ProbeType  string `json:"probe_type"`
			IntervalS  int    `json:"interval_s"`
			ConfigJSON string `json:"config_json"`
		} `json:"probes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "JSON de template inválido (name obrigatório)")
		return
	}

	var tplID int64
	err := s.store.Noc.QueryRow(`SELECT id FROM service_templates WHERE name = ?`, strings.TrimSpace(req.Name)).Scan(&tplID)
	if err != nil {
		res, ierr := s.store.Noc.Exec(
			`INSERT INTO service_templates (name, description, device_type, vendor_match, model_match) VALUES (?, ?, ?, ?, ?)`,
			strings.TrimSpace(req.Name), strings.TrimSpace(req.Description), strings.TrimSpace(req.DeviceType), strings.TrimSpace(req.VendorMatch), strings.TrimSpace(req.ModelMatch),
		)
		if ierr != nil {
			writeErr(w, http.StatusInternalServerError, ierr.Error())
			return
		}
		tplID, _ = res.LastInsertId()
	} else {
		_, _ = s.store.Noc.Exec(
			`UPDATE service_templates SET description = ?, device_type = ?, vendor_match = ?, model_match = ? WHERE id = ?`,
			strings.TrimSpace(req.Description), strings.TrimSpace(req.DeviceType), strings.TrimSpace(req.VendorMatch), strings.TrimSpace(req.ModelMatch), tplID,
		)
	}

	for _, p := range req.Probes {
		pName := strings.TrimSpace(p.Name)
		if pName == "" {
			continue
		}
		var pid int64
		if s.store.Noc.QueryRow(`SELECT id FROM probes WHERE name = ?`, pName).Scan(&pid) != nil {
			iv := p.IntervalS
			if iv <= 0 {
				iv = 15
			}
			pt := strings.TrimSpace(p.ProbeType)
			if pt == "" {
				pt = "snmp"
			}
			cfg := strings.TrimSpace(p.ConfigJSON)
			if cfg == "" {
				cfg = "{}"
			}
			res, perr := s.store.Noc.Exec(
				`INSERT INTO probes (name, probe_type, interval_s, config_json, builtin) VALUES (?, ?, ?, ?, 0)`,
				pName, pt, iv, cfg,
			)
			if perr == nil {
				pid, _ = res.LastInsertId()
			}
		}
		if pid > 0 {
			_, _ = s.store.Noc.Exec(`INSERT OR IGNORE INTO service_template_probes (template_id, probe_id) VALUES (?, ?)`, tplID, pid)
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": tplID})
}
