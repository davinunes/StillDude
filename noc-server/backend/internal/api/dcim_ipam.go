package api

import (
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

// ==================== FABRICANTES ====================

type Manufacturer struct {
	ID    int64  `json:"id"`
	Name  string `json:"name"`
	Notes string `json:"notes"`
}

func (s *Server) handleListManufacturers(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`SELECT id, name, COALESCE(notes, '') FROM manufacturers ORDER BY name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	list := make([]Manufacturer, 0)
	for rows.Next() {
		var m Manufacturer
		if rows.Scan(&m.ID, &m.Name, &m.Notes) == nil {
			list = append(list, m)
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateManufacturer(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name  string `json:"name"`
		Notes string `json:"notes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "nome do fabricante é obrigatório")
		return
	}
	res, err := s.store.Noc.Exec(`INSERT INTO manufacturers (name, notes) VALUES (?, ?)`, strings.TrimSpace(req.Name), strings.TrimSpace(req.Notes))
	if err != nil {
		writeErr(w, http.StatusConflict, "fabricante já existe ou erro: "+err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, Manufacturer{ID: id, Name: strings.TrimSpace(req.Name), Notes: strings.TrimSpace(req.Notes)})
}

func (s *Server) handleUpdateManufacturer(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "id inválido")
		return
	}
	var req struct {
		Name  string `json:"name"`
		Notes string `json:"notes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "nome é obrigatório")
		return
	}
	if _, err := s.store.Noc.Exec(`UPDATE manufacturers SET name = ?, notes = ? WHERE id = ?`, strings.TrimSpace(req.Name), strings.TrimSpace(req.Notes), id); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteManufacturer(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "id inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM manufacturers WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// ==================== MODELOS DE EQUIPAMENTO ====================

type DeviceModel struct {
	ID               int64  `json:"id"`
	ManufacturerID   int64  `json:"manufacturer_id"`
	ManufacturerName string `json:"manufacturer_name"`
	Name             string `json:"name"`
	UHeight          int    `json:"u_height"`
	InterfaceCount   int    `json:"interface_count"`
	IsChassis        bool   `json:"is_chassis"`
	RackWidth        string `json:"rack_width"`
	Notes            string `json:"notes"`
}

func (s *Server) handleListDeviceModels(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`
		SELECT dm.id, dm.manufacturer_id, COALESCE(m.name, ''), dm.name, dm.u_height, dm.interface_count, dm.is_chassis, COALESCE(dm.rack_width, '19'), COALESCE(dm.notes, '')
		FROM device_models dm
		LEFT JOIN manufacturers m ON m.id = dm.manufacturer_id
		ORDER BY m.name ASC, dm.name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	list := make([]DeviceModel, 0)
	for rows.Next() {
		var dm DeviceModel
		var isCh int
		if rows.Scan(&dm.ID, &dm.ManufacturerID, &dm.ManufacturerName, &dm.Name, &dm.UHeight, &dm.InterfaceCount, &isCh, &dm.RackWidth, &dm.Notes) == nil {
			dm.IsChassis = isCh == 1
			list = append(list, dm)
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateDeviceModel(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ManufacturerID int64  `json:"manufacturer_id"`
		Name           string `json:"name"`
		UHeight        int    `json:"u_height"`
		InterfaceCount int    `json:"interface_count"`
		IsChassis      bool   `json:"is_chassis"`
		RackWidth      string `json:"rack_width"`
		Notes          string `json:"notes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.ManufacturerID <= 0 || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "manufacturer_id e name são obrigatórios")
		return
	}
	if req.UHeight <= 0 {
		req.UHeight = 1
	}
	if req.RackWidth != "10" && req.RackWidth != "both" {
		req.RackWidth = "19"
	}
	chInt := 0
	if req.IsChassis {
		chInt = 1
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO device_models (manufacturer_id, name, u_height, interface_count, is_chassis, rack_width, notes) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		req.ManufacturerID, strings.TrimSpace(req.Name), req.UHeight, req.InterfaceCount, chInt, req.RackWidth, strings.TrimSpace(req.Notes),
	)
	if err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleUpdateDeviceModel(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "id inválido")
		return
	}
	var req struct {
		ManufacturerID int64  `json:"manufacturer_id"`
		Name           string `json:"name"`
		UHeight        int    `json:"u_height"`
		InterfaceCount int    `json:"interface_count"`
		IsChassis      bool   `json:"is_chassis"`
		RackWidth      string `json:"rack_width"`
		Notes          string `json:"notes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.ManufacturerID <= 0 || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "manufacturer_id e name são obrigatórios")
		return
	}
	if req.UHeight <= 0 {
		req.UHeight = 1
	}
	if req.RackWidth != "10" && req.RackWidth != "both" {
		req.RackWidth = "19"
	}
	chInt := 0
	if req.IsChassis {
		chInt = 1
	}
	if _, err := s.store.Noc.Exec(
		`UPDATE device_models SET manufacturer_id = ?, name = ?, u_height = ?, interface_count = ?, is_chassis = ?, rack_width = ?, notes = ? WHERE id = ?`,
		req.ManufacturerID, strings.TrimSpace(req.Name), req.UHeight, req.InterfaceCount, chInt, req.RackWidth, strings.TrimSpace(req.Notes), id,
	); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteDeviceModel(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "id inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM device_models WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// ==================== MÓDULOS (CHASSIS) ====================

type ModuleType struct {
	ID               int64  `json:"id"`
	ManufacturerID   *int64 `json:"manufacturer_id"`
	ManufacturerName string `json:"manufacturer_name"`
	Name             string `json:"name"`
	InterfaceCount   int    `json:"interface_count"`
	SlotType         string `json:"slot_type"`
	Notes            string `json:"notes"`
}

func (s *Server) handleListModuleTypes(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`
		SELECT mt.id, mt.manufacturer_id, COALESCE(m.name, ''), mt.name, mt.interface_count, COALESCE(mt.slot_type, ''), COALESCE(mt.notes, '')
		FROM module_types mt
		LEFT JOIN manufacturers m ON m.id = mt.manufacturer_id
		ORDER BY m.name ASC, mt.name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	list := make([]ModuleType, 0)
	for rows.Next() {
		var mt ModuleType
		if rows.Scan(&mt.ID, &mt.ManufacturerID, &mt.ManufacturerName, &mt.Name, &mt.InterfaceCount, &mt.SlotType, &mt.Notes) == nil {
			list = append(list, mt)
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateModuleType(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ManufacturerID *int64 `json:"manufacturer_id"`
		Name           string `json:"name"`
		InterfaceCount int    `json:"interface_count"`
		SlotType       string `json:"slot_type"`
		Notes          string `json:"notes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "nome do módulo é obrigatório")
		return
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO module_types (manufacturer_id, name, interface_count, slot_type, notes) VALUES (?, ?, ?, ?, ?)`,
		req.ManufacturerID, strings.TrimSpace(req.Name), req.InterfaceCount, strings.TrimSpace(req.SlotType), strings.TrimSpace(req.Notes),
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleDeleteModuleType(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "id inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM module_types WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type InstalledModule struct {
	ID             int64  `json:"id"`
	DeviceID       int64  `json:"device_id"`
	ModuleTypeID   int64  `json:"module_type_id"`
	ModuleName     string `json:"module_name"`
	InterfaceCount int    `json:"interface_count"`
	SlotLabel      string `json:"slot_label"`
	Notes          string `json:"notes"`
}

func (s *Server) handleListDeviceModules(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil || devID <= 0 {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	rows, err := s.store.Noc.Query(`
		SELECT dim.id, dim.device_id, dim.module_type_id, mt.name, mt.interface_count, dim.slot_label, dim.notes
		FROM device_installed_modules dim
		JOIN module_types mt ON mt.id = dim.module_type_id
		WHERE dim.device_id = ?
		ORDER BY dim.slot_label ASC, dim.id ASC`, devID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	list := make([]InstalledModule, 0)
	for rows.Next() {
		var im InstalledModule
		if rows.Scan(&im.ID, &im.DeviceID, &im.ModuleTypeID, &im.ModuleName, &im.InterfaceCount, &im.SlotLabel, &im.Notes) == nil {
			list = append(list, im)
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleInstallDeviceModule(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil || devID <= 0 {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	var req struct {
		ModuleTypeID int64  `json:"module_type_id"`
		SlotLabel    string `json:"slot_label"`
		Notes        string `json:"notes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.ModuleTypeID <= 0 {
		writeErr(w, http.StatusBadRequest, "module_type_id é obrigatório")
		return
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO device_installed_modules (device_id, module_type_id, slot_label, notes) VALUES (?, ?, ?, ?)`,
		devID, req.ModuleTypeID, strings.TrimSpace(req.SlotLabel), strings.TrimSpace(req.Notes),
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleRemoveDeviceModule(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "id inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM device_installed_modules WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// ==================== RACKS (DCIM) ====================

type Rack struct {
	ID               int64  `json:"id"`
	MapID            *int64 `json:"map_id"`
	Name             string `json:"name"`
	UHeight          int    `json:"u_height"`
	WidthInches      int    `json:"width_inches"`
	NumberingDir     string `json:"numbering_dir"` // "asc" (1 embaixo) | "desc" (1 em cima)
	ManufacturerID   *int64 `json:"manufacturer_id"`
	ManufacturerName string `json:"manufacturer_name"`
	ModelName        string `json:"model_name"`
	Location         string `json:"location"`
	Notes            string `json:"notes"`
	UsedUnits        int    `json:"used_units"`
}

type RackUnit struct {
	ID         int64  `json:"id"`
	RackID     int64  `json:"rack_id"`
	Face       string `json:"face"` // "front" | "rear"
	UStart     int    `json:"u_start"`
	UHeight    int    `json:"u_height"`
	DeviceID   *int64 `json:"device_id"`
	DeviceName string `json:"device_name"`
	DeviceIP   string `json:"device_ip"`
	DeviceStat string `json:"device_status"`
	ModelName  string `json:"model_name"`
	CustomLbl  string `json:"custom_label"`
	Color      string `json:"color"`
}

func (s *Server) handleListRacks(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`
		SELECT rk.id, rk.map_id, rk.name, rk.u_height, rk.width_inches, rk.numbering_dir,
		       rk.manufacturer_id, COALESCE(m.name, ''), rk.model_name, rk.location, rk.notes,
		       COALESCE((SELECT SUM(ru.u_height) FROM rack_units ru WHERE ru.rack_id = rk.id), 0)
		FROM racks rk
		LEFT JOIN manufacturers m ON m.id = rk.manufacturer_id
		ORDER BY rk.name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	list := make([]Rack, 0)
	for rows.Next() {
		var rk Rack
		if rows.Scan(&rk.ID, &rk.MapID, &rk.Name, &rk.UHeight, &rk.WidthInches, &rk.NumberingDir,
			&rk.ManufacturerID, &rk.ManufacturerName, &rk.ModelName, &rk.Location, &rk.Notes, &rk.UsedUnits) == nil {
			list = append(list, rk)
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateRack(w http.ResponseWriter, r *http.Request) {
	var req struct {
		MapID          *int64 `json:"map_id"`
		Name           string `json:"name"`
		UHeight        int    `json:"u_height"`
		WidthInches    int    `json:"width_inches"`
		NumberingDir   string `json:"numbering_dir"`
		ManufacturerID *int64 `json:"manufacturer_id"`
		ModelName      string `json:"model_name"`
		Location       string `json:"location"`
		Notes          string `json:"notes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "nome do rack é obrigatório")
		return
	}
	if req.UHeight <= 0 || req.UHeight > 80 {
		req.UHeight = 42
	}
	if req.WidthInches != 10 {
		req.WidthInches = 19
	}
	if req.NumberingDir != "desc" {
		req.NumberingDir = "asc"
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO racks (map_id, name, u_height, width_inches, numbering_dir, manufacturer_id, model_name, location, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		req.MapID, strings.TrimSpace(req.Name), req.UHeight, req.WidthInches, req.NumberingDir, req.ManufacturerID, strings.TrimSpace(req.ModelName), strings.TrimSpace(req.Location), strings.TrimSpace(req.Notes),
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleUpdateRack(w http.ResponseWriter, r *http.Request) {
	rackID, err := strconv.ParseInt(chi.URLParam(r, "rackID"), 10, 64)
	if err != nil || rackID <= 0 {
		writeErr(w, http.StatusBadRequest, "rackID inválido")
		return
	}
	var req struct {
		MapID          *int64 `json:"map_id"`
		Name           string `json:"name"`
		UHeight        int    `json:"u_height"`
		WidthInches    int    `json:"width_inches"`
		NumberingDir   string `json:"numbering_dir"`
		ManufacturerID *int64 `json:"manufacturer_id"`
		ModelName      string `json:"model_name"`
		Location       string `json:"location"`
		Notes          string `json:"notes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "nome é obrigatório")
		return
	}
	if req.UHeight <= 0 || req.UHeight > 80 {
		req.UHeight = 42
	}
	if req.WidthInches != 10 {
		req.WidthInches = 19
	}
	if req.NumberingDir != "desc" {
		req.NumberingDir = "asc"
	}
	if _, err := s.store.Noc.Exec(
		`UPDATE racks SET map_id = ?, name = ?, u_height = ?, width_inches = ?, numbering_dir = ?, manufacturer_id = ?, model_name = ?, location = ?, notes = ? WHERE id = ?`,
		req.MapID, strings.TrimSpace(req.Name), req.UHeight, req.WidthInches, req.NumberingDir, req.ManufacturerID, strings.TrimSpace(req.ModelName), strings.TrimSpace(req.Location), strings.TrimSpace(req.Notes), rackID,
	); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteRack(w http.ResponseWriter, r *http.Request) {
	rackID, err := strconv.ParseInt(chi.URLParam(r, "rackID"), 10, 64)
	if err != nil || rackID <= 0 {
		writeErr(w, http.StatusBadRequest, "rackID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM racks WHERE id = ?`, rackID)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListRackUnits(w http.ResponseWriter, r *http.Request) {
	rackID, err := strconv.ParseInt(chi.URLParam(r, "rackID"), 10, 64)
	if err != nil || rackID <= 0 {
		writeErr(w, http.StatusBadRequest, "rackID inválido")
		return
	}
	rows, err := s.store.Noc.Query(`
		SELECT ru.id, ru.rack_id, ru.face, ru.u_start, ru.u_height, ru.device_id,
		       COALESCE(d.name, ''), COALESCE(d.primary_ip, ''), COALESCE(d.status, ''),
		       COALESCE(dm.name, d.model, ''), ru.custom_label, ru.color
		FROM rack_units ru
		LEFT JOIN devices d ON d.id = ru.device_id
		LEFT JOIN device_models dm ON dm.id = d.model_id
		WHERE ru.rack_id = ?
		ORDER BY ru.face ASC, ru.u_start ASC`, rackID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	list := make([]RackUnit, 0)
	for rows.Next() {
		var ru RackUnit
		if rows.Scan(&ru.ID, &ru.RackID, &ru.Face, &ru.UStart, &ru.UHeight, &ru.DeviceID,
			&ru.DeviceName, &ru.DeviceIP, &ru.DeviceStat, &ru.ModelName, &ru.CustomLbl, &ru.Color) == nil {
			list = append(list, ru)
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleAddRackUnit(w http.ResponseWriter, r *http.Request) {
	rackID, err := strconv.ParseInt(chi.URLParam(r, "rackID"), 10, 64)
	if err != nil || rackID <= 0 {
		writeErr(w, http.StatusBadRequest, "rackID inválido")
		return
	}
	var req struct {
		Face        string `json:"face"`
		UStart      int    `json:"u_start"`
		UHeight     int    `json:"u_height"`
		DeviceID    *int64 `json:"device_id"`
		CustomLabel string `json:"custom_label"`
		Color       string `json:"color"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if req.Face != "rear" {
		req.Face = "front"
	}
	var rackMaxU int
	if err := s.store.Noc.QueryRow(`SELECT u_height FROM racks WHERE id = ?`, rackID).Scan(&rackMaxU); err != nil {
		writeErr(w, http.StatusNotFound, "rack não encontrado")
		return
	}
	uHeight := req.UHeight
	if uHeight <= 0 && req.DeviceID != nil && *req.DeviceID > 0 {
		_ = s.store.Noc.QueryRow(`
			SELECT COALESCE(dm.u_height, 1)
			FROM devices d
			LEFT JOIN device_models dm ON dm.id = d.model_id
			WHERE d.id = ?`, *req.DeviceID).Scan(&uHeight)
	}
	if uHeight <= 0 {
		uHeight = 1
	}
	if req.UStart < 1 || req.UStart+uHeight-1 > rackMaxU {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("slot fora dos limites do rack (1..%dU)", rackMaxU))
		return
	}
	var overlap int
	_ = s.store.Noc.QueryRow(`
		SELECT COUNT(*) FROM rack_units
		WHERE rack_id = ? AND face = ?
		  AND NOT (u_start + u_height - 1 < ? OR u_start > ?)`,
		rackID, req.Face, req.UStart, req.UStart+uHeight-1,
	).Scan(&overlap)
	if overlap > 0 {
		writeErr(w, http.StatusConflict, "já existe um equipamento ocupando parte desse slot")
		return
	}
	color := strings.TrimSpace(req.Color)
	if color == "" {
		color = "#1e3a8a"
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO rack_units (rack_id, face, u_start, u_height, device_id, custom_label, color) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		rackID, req.Face, req.UStart, uHeight, req.DeviceID, strings.TrimSpace(req.CustomLabel), color,
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleMoveRackUnit(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "unitID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "unitID inválido")
		return
	}
	var req struct {
		Face   string `json:"face"`
		UStart int    `json:"u_start"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	var rackID int64
	var curFace string
	var uHeight int
	if err := s.store.Noc.QueryRow(`SELECT rack_id, face, u_height FROM rack_units WHERE id = ?`, id).Scan(&rackID, &curFace, &uHeight); err != nil {
		writeErr(w, http.StatusNotFound, "item do rack não encontrado")
		return
	}
	face := curFace
	if req.Face == "front" || req.Face == "rear" {
		face = req.Face
	}
	var rackMaxU int
	if err := s.store.Noc.QueryRow(`SELECT u_height FROM racks WHERE id = ?`, rackID).Scan(&rackMaxU); err != nil {
		writeErr(w, http.StatusNotFound, "rack não encontrado")
		return
	}
	if req.UStart < 1 || req.UStart+uHeight-1 > rackMaxU {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("posição fora dos limites do rack (1..%dU para %dU)", rackMaxU, uHeight))
		return
	}
	var overlap int
	_ = s.store.Noc.QueryRow(`
		SELECT COUNT(*) FROM rack_units
		WHERE rack_id = ? AND face = ? AND id != ?
		  AND NOT (u_start + u_height - 1 < ? OR u_start > ?)`,
		rackID, face, id, req.UStart, req.UStart+uHeight-1,
	).Scan(&overlap)
	if overlap > 0 {
		writeErr(w, http.StatusConflict, "já existe um equipamento ocupando parte desse slot")
		return
	}
	if _, err := s.store.Noc.Exec(`UPDATE rack_units SET face = ?, u_start = ? WHERE id = ?`, face, req.UStart, id); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteRackUnit(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "unitID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "unitID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM rack_units WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// ==================== IPAM (IPv4 / IPv6) ====================

type IpamPrefix struct {
	ID          int64  `json:"id"`
	NetworkName string `json:"network_name"`
	CIDR        string `json:"cidr"`
	Family      int    `json:"family"`
	ParentID    *int64 `json:"parent_id"`
	Description string `json:"description"`
	TenantID    *int64 `json:"tenant_id"`
	VlanID      int    `json:"vlan_id"`
	Status      string `json:"status"`
	UsedCount   int    `json:"used_count"`
	TotalHosts  string `json:"total_hosts"`
}

func prefixTotalHosts(pfx netip.Prefix) string {
	bits := 32
	if pfx.Addr().Is6() {
		bits = 128
	}
	hostBits := bits - pfx.Bits()
	if hostBits <= 0 {
		return "1"
	}
	if hostBits > 62 {
		return fmt.Sprintf("2^%d", hostBits)
	}
	return fmt.Sprintf("%d", uint64(1)<<hostBits)
}

type IpamFolder struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	PrefixCount int    `json:"prefix_count"`
}

func (s *Server) handleListIpamFolders(w http.ResponseWriter, r *http.Request) {
	_, _ = s.store.Noc.Exec(`INSERT OR IGNORE INTO ipam_folders (name, created_at) SELECT DISTINCT network_name, strftime('%s','now') FROM ipam_prefixes WHERE network_name != ''`)
	rows, err := s.store.Noc.Query(`
		SELECT f.id, f.name, f.description,
		       (SELECT COUNT(*) FROM ipam_prefixes p WHERE p.network_name = f.name) AS prefix_count
		FROM ipam_folders f
		ORDER BY f.name ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	list := make([]IpamFolder, 0)
	for rows.Next() {
		var f IpamFolder
		if rows.Scan(&f.ID, &f.Name, &f.Description, &f.PrefixCount) == nil {
			list = append(list, f)
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateIpamFolder(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		writeErr(w, http.StatusBadRequest, "nome da pasta é obrigatório")
		return
	}
	res, err := s.store.Noc.Exec(`INSERT INTO ipam_folders (name, description, created_at) VALUES (?, ?, ?)`, name, strings.TrimSpace(req.Description), time.Now().Unix())
	if err != nil {
		writeErr(w, http.StatusConflict, "pasta já existe ou erro: "+err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "name": name})
}

func (s *Server) handleUpdateIpamFolder(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "folderID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "folderID inválido")
		return
	}
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	newName := strings.TrimSpace(req.Name)
	if newName == "" {
		writeErr(w, http.StatusBadRequest, "nome da pasta é obrigatório")
		return
	}
	var oldName string
	if err := s.store.Noc.QueryRow(`SELECT name FROM ipam_folders WHERE id = ?`, id).Scan(&oldName); err != nil {
		writeErr(w, http.StatusNotFound, "pasta não encontrada")
		return
	}
	tx, err := s.store.Noc.Begin()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.Exec(`UPDATE ipam_folders SET name = ?, description = ? WHERE id = ?`, newName, strings.TrimSpace(req.Description), id); err != nil {
		writeErr(w, http.StatusConflict, "já existe uma pasta com este nome")
		return
	}
	if oldName != newName {
		_, _ = tx.Exec(`UPDATE ipam_prefixes SET network_name = ? WHERE network_name = ?`, newName, oldName)
	}
	if err := tx.Commit(); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "name": newName})
}

func (s *Server) handleDeleteIpamFolder(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "folderID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "folderID inválido")
		return
	}
	var name string
	if err := s.store.Noc.QueryRow(`SELECT name FROM ipam_folders WHERE id = ?`, id).Scan(&name); err != nil {
		writeErr(w, http.StatusNotFound, "pasta não encontrada")
		return
	}
	var cnt int
	_ = s.store.Noc.QueryRow(`SELECT COUNT(*) FROM ipam_prefixes WHERE network_name = ?`, name).Scan(&cnt)
	if cnt > 0 {
		writeErr(w, http.StatusConflict, fmt.Sprintf("existem %d sub-rede(s) nesta pasta; mova ou exclua-as antes", cnt))
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM ipam_folders WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) loadAllDeviceIPs() []struct {
	id     int64
	name   string
	ip     netip.Addr
	status string
} {
	var out []struct {
		id     int64
		name   string
		ip     netip.Addr
		status string
	}
	rows, err := s.store.Noc.Query(`SELECT id, name, primary_ip, status FROM devices WHERE primary_ip != ''`)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var name, ipStr, st string
		if rows.Scan(&id, &name, &ipStr, &st) == nil {
			if addr, aerr := netip.ParseAddr(strings.TrimSpace(ipStr)); aerr == nil {
				out = append(out, struct {
					id     int64
					name   string
					ip     netip.Addr
					status string
				}{id: id, name: name, ip: addr, status: st})
			}
		}
	}
	return out
}

func (s *Server) handleListIpamPrefixes(w http.ResponseWriter, r *http.Request) {
	devIPs := s.loadAllDeviceIPs()
	rows, err := s.store.Noc.Query(`
		SELECT p.id, p.network_name, p.cidr, p.family, p.parent_id, p.description, p.tenant_id, p.vlan_id, p.status,
		       (SELECT COUNT(*) FROM ipam_addresses a WHERE a.prefix_id = p.id)
		FROM ipam_prefixes p
		ORDER BY p.family ASC, p.network_name ASC, p.cidr ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	list := make([]IpamPrefix, 0)
	for rows.Next() {
		var p IpamPrefix
		var manualCount int
		if rows.Scan(&p.ID, &p.NetworkName, &p.CIDR, &p.Family, &p.ParentID, &p.Description, &p.TenantID, &p.VlanID, &p.Status, &manualCount) == nil {
			if pfx, perr := netip.ParsePrefix(p.CIDR); perr == nil {
				p.TotalHosts = prefixTotalHosts(pfx)
				seen := make(map[netip.Addr]bool)
				for _, d := range devIPs {
					if pfx.Contains(d.ip) {
						seen[d.ip] = true
					}
				}
				p.UsedCount = len(seen) + manualCount
			}
			list = append(list, p)
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateIpamPrefix(w http.ResponseWriter, r *http.Request) {
	var req struct {
		NetworkName string `json:"network_name"`
		CIDR        string `json:"cidr"`
		Description string `json:"description"`
		TenantID    *int64 `json:"tenant_id"`
		VlanID      int    `json:"vlan_id"`
		Status      string `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	pfx, err := netip.ParsePrefix(strings.TrimSpace(req.CIDR))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "CIDR inválido (ex: 10.0.0.0/24 ou 2804:1234::/48)")
		return
	}
	pfx = pfx.Masked()
	fam := 4
	if pfx.Addr().Is6() {
		fam = 6
	}
	netName := strings.TrimSpace(req.NetworkName)
	if netName == "" {
		netName = "Default"
	}
	st := strings.TrimSpace(req.Status)
	if st == "" {
		st = "active"
	}
	res, err := s.store.Noc.Exec(
		`INSERT INTO ipam_prefixes (network_name, cidr, family, description, tenant_id, vlan_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		netName, pfx.String(), fam, strings.TrimSpace(req.Description), req.TenantID, req.VlanID, st, time.Now().Unix(),
	)
	if err != nil {
		writeErr(w, http.StatusConflict, "prefixo já cadastrado ou erro: "+err.Error())
		return
	}
	id, _ := res.LastInsertId()
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "cidr": pfx.String(), "family": fam})
}

func (s *Server) handleUpdateIpamPrefix(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "prefixID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "prefixID inválido")
		return
	}
	var req struct {
		NetworkName string `json:"network_name"`
		CIDR        string `json:"cidr"`
		Description string `json:"description"`
		VlanID      int    `json:"vlan_id"`
		Status      string `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	pfx, err := netip.ParsePrefix(strings.TrimSpace(req.CIDR))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "CIDR inválido (ex: 10.0.0.0/24 ou 2804:1234::/48)")
		return
	}
	pfx = pfx.Masked()
	fam := 4
	if pfx.Addr().Is6() {
		fam = 6
	}
	netName := strings.TrimSpace(req.NetworkName)
	if netName == "" {
		netName = "Default"
	}
	st := strings.TrimSpace(req.Status)
	if st == "" {
		st = "active"
	}
	if _, err := s.store.Noc.Exec(
		`UPDATE ipam_prefixes SET network_name=?, cidr=?, family=?, description=?, vlan_id=?, status=? WHERE id=?`,
		netName, pfx.String(), fam, strings.TrimSpace(req.Description), req.VlanID, st, id,
	); err != nil {
		writeErr(w, http.StatusConflict, "erro ao atualizar prefixo: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "cidr": pfx.String(), "family": fam})
}

func (s *Server) handleDeleteIpamPrefix(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "prefixID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "prefixID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM ipam_prefixes WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type IpamHostItem struct {
	ID          int64  `json:"id,omitempty"`
	IP          string `json:"ip"`
	Source      string `json:"source"` // "device" | "manual"
	Hostname    string `json:"hostname"`
	Description string `json:"description"`
	Status      string `json:"status"`
	DeviceID    *int64 `json:"device_id,omitempty"`
	DeviceStat  string `json:"device_status,omitempty"`
}

func (s *Server) handleGetIpamPrefixHosts(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "prefixID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "prefixID inválido")
		return
	}
	var cidr, netName, desc, st string
	var fam, vlan int
	if err := s.store.Noc.QueryRow(`SELECT cidr, network_name, family, description, vlan_id, status FROM ipam_prefixes WHERE id = ?`, id).
		Scan(&cidr, &netName, &fam, &desc, &vlan, &st); err != nil {
		writeErr(w, http.StatusNotFound, "prefixo não encontrado")
		return
	}
	pfx, err := netip.ParsePrefix(cidr)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	hosts := make([]IpamHostItem, 0)
	seen := make(map[string]bool)

	for _, d := range s.loadAllDeviceIPs() {
		if pfx.Contains(d.ip) {
			did := d.id
			ipStr := d.ip.String()
			seen[ipStr] = true
			hosts = append(hosts, IpamHostItem{
				IP:         ipStr,
				Source:     "device",
				Hostname:   d.name,
				Status:     "active",
				DeviceID:   &did,
				DeviceStat: d.status,
			})
		}
	}

	rows, _ := s.store.Noc.Query(`SELECT id, ip, hostname, description, status, device_id FROM ipam_addresses WHERE prefix_id = ? ORDER BY ip ASC`, id)
	if rows != nil {
		defer rows.Close()
		for rows.Next() {
			var h IpamHostItem
			var did sql.NullInt64
			if rows.Scan(&h.ID, &h.IP, &h.Hostname, &h.Description, &h.Status, &did) == nil {
				if did.Valid {
					v := did.Int64
					h.DeviceID = &v
				}
				h.Source = "manual"
				if !seen[h.IP] {
					hosts = append(hosts, h)
				}
			}
		}
	}

	// Se IPv4 <= /22 (máx 1024 IPs), gera lista completa; para redes maiores (/21../8), pagina em fatias /24 (256 IPs)
	var grid []string
	gridPage := 0
	gridTotalPages := 1
	gridSliceCIDR := pfx.String()
	if fam == 4 {
		if pfx.Bits() >= 22 {
			cur := pfx.Masked().Addr()
			for pfx.Contains(cur) {
				grid = append(grid, cur.String())
				cur = cur.Next()
			}
		} else {
			totalIPs := uint64(1) << (32 - pfx.Bits())
			const pageSize = 256
			gridTotalPages = int(totalIPs / pageSize)
			if gridTotalPages < 1 {
				gridTotalPages = 1
			}
			if p, err := strconv.Atoi(r.URL.Query().Get("page")); err == nil && p >= 0 {
				gridPage = p
			}
			if gridPage >= gridTotalPages {
				gridPage = gridTotalPages - 1
			}
			a4 := pfx.Masked().Addr().As4()
			baseU32 := binary.BigEndian.Uint32(a4[:])
			startU32 := baseU32 + uint32(uint64(gridPage)*pageSize)
			grid = make([]string, 0, pageSize)
			for i := 0; i < pageSize; i++ {
				v := startU32 + uint32(i)
				ip := netip.AddrFrom4([4]byte{byte(v >> 24), byte(v >> 16), byte(v >> 8), byte(v)})
				if pfx.Contains(ip) {
					grid = append(grid, ip.String())
				}
			}
			if len(grid) > 0 {
				gridSliceCIDR = fmt.Sprintf("%s/24", grid[0])
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"prefix_id":        id,
		"cidr":             pfx.String(),
		"bits":             pfx.Bits(),
		"network_name":     netName,
		"family":           fam,
		"description":      desc,
		"vlan_id":          vlan,
		"status":           st,
		"total_hosts":      prefixTotalHosts(pfx),
		"hosts":            hosts,
		"grid":             grid,
		"grid_page":        gridPage,
		"grid_total_pages": gridTotalPages,
		"grid_slice_cidr":  gridSliceCIDR,
	})
}

func (s *Server) handleUpsertIpamAddress(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "prefixID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "prefixID inválido")
		return
	}
	var cidr string
	if err := s.store.Noc.QueryRow(`SELECT cidr FROM ipam_prefixes WHERE id = ?`, id).Scan(&cidr); err != nil {
		writeErr(w, http.StatusNotFound, "prefixo não encontrado")
		return
	}
	pfx, err := netip.ParsePrefix(cidr)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	var req struct {
		IP          string `json:"ip"`
		Hostname    string `json:"hostname"`
		Description string `json:"description"`
		Status      string `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	addr, err := netip.ParseAddr(strings.TrimSpace(req.IP))
	if err != nil || !pfx.Contains(addr) {
		writeErr(w, http.StatusBadRequest, "IP inválido ou fora do prefixo "+cidr)
		return
	}
	st := strings.TrimSpace(req.Status)
	if st == "" {
		st = "reserved"
	}
	_, err = s.store.Noc.Exec(
		`INSERT INTO ipam_addresses (prefix_id, ip, hostname, description, status, created_at)
		 VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT(prefix_id, ip) DO UPDATE SET hostname = excluded.hostname, description = excluded.description, status = excluded.status`,
		id, addr.String(), strings.TrimSpace(req.Hostname), strings.TrimSpace(req.Description), st, time.Now().Unix(),
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteIpamAddress(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "addrID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "addrID inválido")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM ipam_addresses WHERE id = ?`, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleSplitIpamPrefix(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "prefixID"), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "prefixID inválido")
		return
	}
	var req struct {
		SubCIDR      string `json:"sub_cidr"`
		Description  string `json:"description"`
		VlanID       *int   `json:"vlan_id"`
		Status       string `json:"status"`
		NewPrefixLen int    `json:"new_prefix_len"`
		DeleteParent bool   `json:"delete_parent"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	var cidr, netName, desc string
	var fam, vlan int
	var tenantID sql.NullInt64
	if err := s.store.Noc.QueryRow(`SELECT cidr, network_name, family, description, tenant_id, vlan_id FROM ipam_prefixes WHERE id = ?`, id).
		Scan(&cidr, &netName, &fam, &desc, &tenantID, &vlan); err != nil {
		writeErr(w, http.StatusNotFound, "prefixo não encontrado")
		return
	}
	pfx, err := netip.ParsePrefix(cidr)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if subStr := strings.TrimSpace(req.SubCIDR); subStr != "" {
		subPfx, err := netip.ParsePrefix(subStr)
		if err != nil {
			writeErr(w, http.StatusBadRequest, "sub-rede CIDR inválida")
			return
		}
		subPfx = subPfx.Masked()
		if subPfx.Addr().BitLen() != pfx.Addr().BitLen() || subPfx.Bits() <= pfx.Bits() || !pfx.Contains(subPfx.Addr()) {
			writeErr(w, http.StatusBadRequest, fmt.Sprintf("a sub-rede %s precisa estar contida dentro de %s e ser mais específica", subPfx.String(), pfx.String()))
			return
		}
		subDesc := strings.TrimSpace(req.Description)
		if subDesc == "" {
			subDesc = desc
		}
		subVlan := vlan
		if req.VlanID != nil {
			subVlan = *req.VlanID
		}
		subStatus := strings.TrimSpace(req.Status)
		if subStatus == "" {
			subStatus = "active"
		}
		_, _ = s.store.Noc.Exec(`UPDATE ipam_prefixes SET status = 'container' WHERE id = ? AND status = 'active'`, id)
		res, err := s.store.Noc.Exec(
			`INSERT INTO ipam_prefixes (network_name, cidr, family, parent_id, description, tenant_id, vlan_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			netName, subPfx.String(), fam, id, subDesc, tenantID, subVlan, subStatus, time.Now().Unix(),
		)
		if err != nil {
			writeErr(w, http.StatusConflict, "sub-rede já cadastrada ou erro: "+err.Error())
			return
		}
		subID, _ := res.LastInsertId()
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": subID, "created": []string{subPfx.String()}})
		return
	}
	maxBits := 32
	if pfx.Addr().Is6() {
		maxBits = 128
	}
	diff := req.NewPrefixLen - pfx.Bits()
	if diff <= 0 || req.NewPrefixLen > maxBits || diff > 8 {
		writeErr(w, http.StatusBadRequest, "novo tamanho de prefixo inválido (máximo de 256 sub-redes por divisão)")
		return
	}

	count := 1 << diff
	startInt := new(big.Int).SetBytes(pfx.Masked().Addr().AsSlice())
	step := new(big.Int).Lsh(big.NewInt(1), uint(maxBits-req.NewPrefixLen))

	tx, err := s.store.Noc.Begin()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	if req.DeleteParent {
		_, _ = tx.Exec(`DELETE FROM ipam_prefixes WHERE id = ?`, id)
	} else {
		_, _ = tx.Exec(`UPDATE ipam_prefixes SET status = 'container' WHERE id = ?`, id)
	}

	created := make([]string, 0, count)
	byteLen := 4
	if fam == 6 {
		byteLen = 16
	}
	for i := 0; i < count; i++ {
		curInt := new(big.Int).Add(startInt, new(big.Int).Mul(big.NewInt(int64(i)), step))
		raw := curInt.Bytes()
		buf := make([]byte, byteLen)
		copy(buf[byteLen-len(raw):], raw)
		addr, _ := netip.AddrFromSlice(buf)
		sub := netip.PrefixFrom(addr, req.NewPrefixLen)
		var parentPtr any = id
		if req.DeleteParent {
			parentPtr = nil
		}
		_, _ = tx.Exec(
			`INSERT OR IGNORE INTO ipam_prefixes (network_name, cidr, family, parent_id, description, tenant_id, vlan_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
			netName, sub.String(), fam, parentPtr, desc, tenantID, vlan, time.Now().Unix(),
		)
		created = append(created, sub.String())
	}
	if err := tx.Commit(); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "created": created})
}

func (s *Server) handleSummarizeIpamPrefixes(w http.ResponseWriter, r *http.Request) {
	var req struct {
		PrefixIDs    []int64 `json:"prefix_ids"`
		DeleteSource bool    `json:"delete_source"`
		Description  string  `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || len(req.PrefixIDs) < 2 {
		writeErr(w, http.StatusBadRequest, "selecione ao menos 2 prefixos para sumarizar")
		return
	}

	var parsed []netip.Prefix
	var netName string
	var fam int
	for _, pid := range req.PrefixIDs {
		var cidr, nn string
		var f int
		if err := s.store.Noc.QueryRow(`SELECT cidr, network_name, family FROM ipam_prefixes WHERE id = ?`, pid).Scan(&cidr, &nn, &f); err != nil {
			writeErr(w, http.StatusNotFound, "um dos prefixos não foi encontrado")
			return
		}
		p, err := netip.ParsePrefix(cidr)
		if err != nil {
			writeErr(w, http.StatusBadRequest, "CIDR inválido: "+cidr)
			return
		}
		if len(parsed) == 0 {
			fam = f
			netName = nn
		} else if f != fam {
			writeErr(w, http.StatusBadRequest, "todos os prefixos devem ser da mesma família (IPv4 ou IPv6)")
			return
		}
		parsed = append(parsed, p.Masked())
	}

	// Calcula o menor supernet comum (longest common prefix) entre todos os prefixos selecionados
	minBits := parsed[0].Bits()
	for _, p := range parsed[1:] {
		if p.Bits() < minBits {
			minBits = p.Bits()
		}
	}
	b0 := parsed[0].Addr().AsSlice()
	commonBits := minBits
	for _, p := range parsed[1:] {
		b1 := p.Addr().AsSlice()
		match := 0
		for byteIdx := 0; byteIdx < len(b0) && match < commonBits; byteIdx++ {
			xor := b0[byteIdx] ^ b1[byteIdx]
			if xor == 0 {
				match += 8
			} else {
				for bit := 7; bit >= 0 && match < commonBits; bit-- {
					if (xor>>bit)&1 == 1 {
						break
					}
					match++
				}
				break
			}
		}
		if match < commonBits {
			commonBits = match
		}
	}
	supernet := netip.PrefixFrom(parsed[0].Addr(), commonBits).Masked()
	desc := strings.TrimSpace(req.Description)
	if desc == "" {
		desc = fmt.Sprintf("Sumarização de %d prefixos", len(parsed))
	}

	tx, err := s.store.Noc.Begin()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	if req.DeleteSource {
		for _, pid := range req.PrefixIDs {
			_, _ = tx.Exec(`DELETE FROM ipam_prefixes WHERE id = ?`, pid)
		}
	}
	res, err := tx.Exec(
		`INSERT OR IGNORE INTO ipam_prefixes (network_name, cidr, family, description, status, created_at) VALUES (?, ?, ?, ?, 'active', ?)`,
		netName, supernet.String(), fam, desc, time.Now().Unix(),
	)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	newID, _ := res.LastInsertId()
	if err := tx.Commit(); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": newID, "cidr": supernet.String()})
}
