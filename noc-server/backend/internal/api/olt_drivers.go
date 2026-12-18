package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/gosnmp/gosnmp"
)

type ponPortSummary struct {
	PonIndex   int64  `json:"pon_index"`
	Name       string `json:"name"`
	OperStatus string `json:"oper_status"`
	Total      int    `json:"total"`
	Online     int    `json:"online"`
	Offline    int    `json:"offline"`
}

type onuScanEntry struct {
	Index      string   `json:"index"`
	IfIndex    int64    `json:"if_index,omitempty"`
	Slot       int64    `json:"slot"`
	Pon        int64    `json:"pon"`
	OnuID      int64    `json:"onu_id"`
	PonName    string   `json:"pon_name,omitempty"`
	Name       string   `json:"name"`
	Serial     string   `json:"serial"`
	MAC        string   `json:"mac"`
	StatusRaw  int64    `json:"status_raw"`
	Online     bool     `json:"online"`
	StatusOID  string   `json:"status_oid"`
	ExpectedUp string   `json:"expected_up,omitempty"`
	LastDown   string   `json:"last_down,omitempty"`
	RxDbm      *float64 `json:"rx_dbm,omitempty"`
	TxDbm      *float64 `json:"tx_dbm,omitempty"`
	OltRssiDbm *float64 `json:"olt_rssi_dbm,omitempty"`
}

var dbmParenRe = regexp.MustCompile(`\((-?\d+(?:\.\d+)?)\s*dBm\)`)

func formatOctetPrintableOrHex(v any) string {
	b, ok := v.([]byte)
	if !ok {
		return strings.TrimSpace(fmt.Sprint(v))
	}
	if len(b) == 0 {
		return ""
	}
	printable := true
	for _, ch := range b {
		if ch < 32 || ch > 126 {
			printable = false
			break
		}
	}
	if printable {
		return strings.TrimSpace(string(b))
	}
	parts := make([]string, len(b))
	for i, ch := range b {
		parts[i] = fmt.Sprintf("%02X", ch)
	}
	return strings.Join(parts, ":")
}

func scaleOpticalCentidBm(raw int64) (float64, bool) {
	if raw == 0 || raw <= -10000 || raw >= 5000 || raw == 2147483647 || raw == -2147483648 {
		return 0, false
	}
	return float64(raw) / 100.0, true
}

func parseVsolDbmString(s string) (float64, bool) {
	if m := dbmParenRe.FindStringSubmatch(s); len(m) == 2 {
		if v, err := strconv.ParseFloat(m[1], 64); err == nil && v > -60 && v < 20 {
			return v, true
		}
	}
	return 0, false
}

func normalizeOltDriver(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	switch {
	case s == "" || s == "auto":
		return "auto"
	case strings.Contains(s, "fiberhome"):
		return "fiberhome"
	case strings.Contains(s, "cdata") || strings.Contains(s, "c-data") || strings.Contains(s, "17409"):
		return "cdata"
	case strings.Contains(s, "vsol") || strings.Contains(s, "v-sol") || strings.Contains(s, "v1600") || strings.Contains(s, "37950"):
		return "vsol"
	case strings.Contains(s, "gigatelco") || strings.Contains(s, "1016") || strings.Contains(s, "33369"):
		return "gigatelco"
	case strings.Contains(s, "huawei") || strings.Contains(s, "ma5800") || strings.Contains(s, "ma5600") || strings.Contains(s, "2011"):
		return "huawei"
	default:
		return s
	}
}

func detectOltDriver(client *gosnmp.GoSNMP, vendorHint string) string {
	if pkt, err := client.Get([]string{".1.3.6.1.2.1.1.2.0"}); err == nil && pkt != nil && len(pkt.Variables) > 0 {
		sysObj := fmt.Sprint(pkt.Variables[0].Value)
		switch {
		case strings.Contains(sysObj, "1.3.6.1.4.1.5875"):
			return "fiberhome"
		case strings.Contains(sysObj, "1.3.6.1.4.1.17409"):
			return "cdata"
		case strings.Contains(sysObj, "1.3.6.1.4.1.37950"):
			return "vsol"
		case strings.Contains(sysObj, "1.3.6.1.4.1.33369"):
			return "gigatelco"
		case strings.Contains(sysObj, "1.3.6.1.4.1.2011"):
			return "huawei"
		}
	}
	if h := normalizeOltDriver(vendorHint); h != "auto" && h != "" {
		return h
	}
	return "fiberhome"
}

func (s *Server) handleDeviceONUScan(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil || devID <= 0 {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}

	var req struct {
		Driver string `json:"driver"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	driver := normalizeOltDriver(req.Driver)

	var devVendor, devModel string
	_ = s.store.Noc.QueryRow(`SELECT COALESCE(vendor, ''), COALESCE(model, '') FROM devices WHERE id = ?`, devID).Scan(&devVendor, &devModel)

	client, err := s.dialDeviceSNMP(devID)
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("erro SNMP connect: %v", err))
		return
	}
	defer client.Conn.Close()

	if driver == "auto" {
		driver = detectOltDriver(client, devVendor+" "+devModel)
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

	extractIdx := func(oid, colPrefix string) string {
		clean := oid
		if !strings.HasPrefix(clean, ".") {
			clean = "." + clean
		}
		return strings.TrimPrefix(clean, colPrefix+".")
	}

	var pons []ponPortSummary
	var out []onuScanEntry

	switch driver {
	case "fiberhome":
		pons, out = scanFiberhomeOLT(walkWithFallback, extractIdx)
	case "cdata":
		pons, out = scanCdataOLT(walkWithFallback, extractIdx)
	case "vsol":
		pons, out = scanVsolOLT(client, walkWithFallback, extractIdx)
	case "gigatelco":
		pons, out = scanGigatelcoOLT(walkWithFallback, extractIdx)
	case "huawei":
		pons, out = scanHuaweiOLT(walkWithFallback, extractIdx)
	default:
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("driver OLT '%s' não suportado (use auto, fiberhome, cdata, vsol, gigatelco ou huawei)", driver))
		return
	}

	sort.Slice(pons, func(i, j int) bool {
		if pons[i].PonIndex != pons[j].PonIndex {
			return pons[i].PonIndex < pons[j].PonIndex
		}
		return pons[i].Name < pons[j].Name
	})
	sort.Slice(out, func(i, j int) bool {
		if out[i].Slot != out[j].Slot {
			return out[i].Slot < out[j].Slot
		}
		if out[i].Pon != out[j].Pon {
			return out[i].Pon < out[j].Pon
		}
		if out[i].OnuID != out[j].OnuID {
			return out[i].OnuID < out[j].OnuID
		}
		return out[i].Index < out[j].Index
	})

	writeJSON(w, http.StatusOK, map[string]any{
		"driver": driver,
		"pons":   pons,
		"onus":   out,
	})
}

func scanFiberhomeOLT(walk func(string, gosnmp.WalkFunc), extractIdx func(string, string) string) ([]ponPortSummary, []onuScanEntry) {
	// FIBERHOME-OLT-COMMON-MIB (authOnuListTable): 1.3.6.1.4.1.5875.800.3.10.1.1.<col>.<onuIndex>
	const baseEntry = ".1.3.6.1.4.1.5875.800.3.10.1.1"
	byIdx := make(map[string]*onuScanEntry)
	getOrNew := func(idx string) *onuScanEntry {
		if e, ok := byIdx[idx]; ok {
			return e
		}
		ifIdx, _ := strconv.ParseInt(idx, 10, 64)
		e := &onuScanEntry{
			Index:      idx,
			IfIndex:    ifIdx,
			StatusOID:  baseEntry + ".11." + idx,
			ExpectedUp: "1",
		}
		byIdx[idx] = e
		return e
	}

	walk(baseEntry+".2", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, baseEntry+".2"); idx != "" {
			getOrNew(idx).Slot = gosnmp.ToBigInt(pdu.Value).Int64()
		}
		return nil
	})
	walk(baseEntry+".3", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, baseEntry+".3"); idx != "" {
			getOrNew(idx).Pon = gosnmp.ToBigInt(pdu.Value).Int64()
		}
		return nil
	})
	walk(baseEntry+".4", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, baseEntry+".4"); idx != "" {
			getOrNew(idx).OnuID = gosnmp.ToBigInt(pdu.Value).Int64()
		}
		return nil
	})
	walk(baseEntry+".7", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, baseEntry+".7"); idx != "" {
			getOrNew(idx).Name = formatOctetPrintableOrHex(pdu.Value)
		}
		return nil
	})
	walk(baseEntry+".8", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, baseEntry+".8"); idx != "" {
			getOrNew(idx).Serial = formatOctetPrintableOrHex(pdu.Value)
		}
		return nil
	})
	walk(baseEntry+".10", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, baseEntry+".10"); idx != "" {
			getOrNew(idx).MAC = formatOctetPrintableOrHex(pdu.Value)
		}
		return nil
	})
	walk(baseEntry+".11", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, baseEntry+".11"); idx != "" {
			st := gosnmp.ToBigInt(pdu.Value).Int64()
			e := getOrNew(idx)
			e.StatusRaw = st
			e.Online = st == 1
		}
		return nil
	})

	// Sinais ópticos (onuPonInfoTable): 1.3.6.1.4.1.5875.800.3.9.3.3.1.6 (Rx) e .7 (Tx)
	const ddmEntry = ".1.3.6.1.4.1.5875.800.3.9.3.3.1"
	walk(ddmEntry+".6", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, ddmEntry+".6"); idx != "" {
			if e, ok := byIdx[idx]; ok {
				if v, valid := scaleOpticalCentidBm(gosnmp.ToBigInt(pdu.Value).Int64()); valid {
					e.RxDbm = &v
				}
			}
		}
		return nil
	})
	walk(ddmEntry+".7", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, ddmEntry+".7"); idx != "" {
			if e, ok := byIdx[idx]; ok {
				if v, valid := scaleOpticalCentidBm(gosnmp.ToBigInt(pdu.Value).Int64()); valid {
					e.TxDbm = &v
				}
			}
		}
		return nil
	})

	ponMap := make(map[string]*ponPortSummary)
	out := make([]onuScanEntry, 0, len(byIdx))
	for _, e := range byIdx {
		e.PonName = fmt.Sprintf("PON %d/%d", e.Slot, e.Pon)
		key := fmt.Sprintf("%d/%d", e.Slot, e.Pon)
		ps, ok := ponMap[key]
		if !ok {
			ps = &ponPortSummary{
				PonIndex:   e.Slot*100 + e.Pon,
				Name:       e.PonName,
				OperStatus: "up",
			}
			ponMap[key] = ps
		}
		ps.Total++
		if e.Online {
			ps.Online++
		} else {
			ps.Offline++
		}
		out = append(out, *e)
	}
	pons := make([]ponPortSummary, 0, len(ponMap))
	for _, ps := range ponMap {
		pons = append(pons, *ps)
	}
	return pons, out
}

func scanCdataOLT(walk func(string, gosnmp.WalkFunc), extractIdx func(string, string) string) ([]ponPortSummary, []onuScanEntry) {
	// C-Data FD1208 / NSCRTV (1.3.6.1.4.1.17409.2.3)
	const ponBase = ".1.3.6.1.4.1.17409.2.3.3.1.1"
	ponMap := make(map[int64]*ponPortSummary)
	getOrNewPon := func(ponIdx int64) *ponPortSummary {
		if ps, ok := ponMap[ponIdx]; ok {
			return ps
		}
		ps := &ponPortSummary{
			PonIndex:   ponIdx,
			Name:       fmt.Sprintf("pon0/0/%d", ponIdx),
			OperStatus: "unknown",
		}
		ponMap[ponIdx] = ps
		return ps
	}
	parsePonSuffix := func(sfx string) int64 {
		parts := strings.Split(sfx, ".")
		p, _ := strconv.ParseInt(parts[len(parts)-1], 10, 64)
		return p
	}

	walk(ponBase+".6", func(pdu gosnmp.SnmpPDU) error {
		if sfx := extractIdx(pdu.Name, ponBase+".6"); sfx != "" {
			if p := parsePonSuffix(sfx); p > 0 {
				st := gosnmp.ToBigInt(pdu.Value).Int64()
				if st == 1 {
					getOrNewPon(p).OperStatus = "up"
				} else {
					getOrNewPon(p).OperStatus = "down"
				}
			}
		}
		return nil
	})
	walk(ponBase+".21", func(pdu gosnmp.SnmpPDU) error {
		if sfx := extractIdx(pdu.Name, ponBase+".21"); sfx != "" {
			if p := parsePonSuffix(sfx); p > 0 {
				if nm := formatOctetPrintableOrHex(pdu.Value); nm != "" {
					getOrNewPon(p).Name = nm
				}
			}
		}
		return nil
	})

	const onuBase = ".1.3.6.1.4.1.17409.2.3.4.1.1"
	byIdx := make(map[string]*onuScanEntry)
	getOrNewOnu := func(idx string) *onuScanEntry {
		if e, ok := byIdx[idx]; ok {
			return e
		}
		packed, _ := strconv.ParseInt(idx, 10, 64)
		pon := (packed >> 8) & 0xFF
		onuID := packed & 0xFF
		slot := (packed >> 16) & 0xFF
		e := &onuScanEntry{
			Index:      idx,
			IfIndex:    packed,
			Slot:       slot,
			Pon:        pon,
			OnuID:      onuID,
			PonName:    getOrNewPon(pon).Name,
			StatusOID:  onuBase + ".8." + idx,
			ExpectedUp: "1",
		}
		byIdx[idx] = e
		return e
	}

	walk(onuBase+".2", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, onuBase+".2"); idx != "" {
			getOrNewOnu(idx).Name = formatOctetPrintableOrHex(pdu.Value)
		}
		return nil
	})
	walk(onuBase+".7", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, onuBase+".7"); idx != "" {
			getOrNewOnu(idx).MAC = formatOctetPrintableOrHex(pdu.Value)
		}
		return nil
	})
	walk(onuBase+".8", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, onuBase+".8"); idx != "" {
			st := gosnmp.ToBigInt(pdu.Value).Int64()
			e := getOrNewOnu(idx)
			e.StatusRaw = st
			e.Online = st == 1
		}
		return nil
	})

	// DDM (1.3.6.1.4.1.17409.2.3.4.2.1.<col>.<packedIdx>.0.0): .4 = Rx (0.01 dBm), .5 = Tx (0.01 dBm)
	const ddmBase = ".1.3.6.1.4.1.17409.2.3.4.2.1"
	extractPacked := func(sfx string) string {
		parts := strings.Split(sfx, ".")
		if len(parts) > 0 {
			return parts[0]
		}
		return ""
	}
	walk(ddmBase+".4", func(pdu gosnmp.SnmpPDU) error {
		if sfx := extractIdx(pdu.Name, ddmBase+".4"); sfx != "" {
			if e, ok := byIdx[extractPacked(sfx)]; ok {
				if v, valid := scaleOpticalCentidBm(gosnmp.ToBigInt(pdu.Value).Int64()); valid {
					e.RxDbm = &v
				}
			}
		}
		return nil
	})
	walk(ddmBase+".5", func(pdu gosnmp.SnmpPDU) error {
		if sfx := extractIdx(pdu.Name, ddmBase+".5"); sfx != "" {
			if e, ok := byIdx[extractPacked(sfx)]; ok {
				if v, valid := scaleOpticalCentidBm(gosnmp.ToBigInt(pdu.Value).Int64()); valid {
					e.TxDbm = &v
				}
			}
		}
		return nil
	})

	out := make([]onuScanEntry, 0, len(byIdx))
	for _, e := range byIdx {
		ps := getOrNewPon(e.Pon)
		e.PonName = ps.Name
		ps.Total++
		if e.Online {
			ps.Online++
		} else {
			ps.Offline++
		}
		out = append(out, *e)
	}
	pons := make([]ponPortSummary, 0, len(ponMap))
	for _, ps := range ponMap {
		pons = append(pons, *ps)
	}
	return pons, out
}

func scanVsolOLT(client *gosnmp.GoSNMP, walk func(string, gosnmp.WalkFunc), extractIdx func(string, string) string) ([]ponPortSummary, []onuScanEntry) {
	// V-SOL V1600D (1.3.6.1.4.1.37950.1.1.5.12)
	ponMap := make(map[int64]*ponPortSummary)
	getOrNewPon := func(p int64) *ponPortSummary {
		if ps, ok := ponMap[p]; ok {
			return ps
		}
		ps := &ponPortSummary{
			PonIndex:   p,
			Name:       fmt.Sprintf("EPON0/%d", p),
			OperStatus: "unknown",
		}
		ponMap[p] = ps
		return ps
	}

	// IF-MIB para nome e status operacional das portas EPON0/<n>
	ifDescrByIdx := make(map[string]string)
	walk(".1.3.6.1.2.1.2.2.1.2", func(pdu gosnmp.SnmpPDU) error {
		idx := extractIdx(pdu.Name, ".1.3.6.1.2.1.2.2.1.2")
		descr := formatOctetPrintableOrHex(pdu.Value)
		if strings.HasPrefix(strings.ToUpper(descr), "EPON0/") && !strings.Contains(descr, ":") {
			ifDescrByIdx[idx] = descr
			if p, err := strconv.ParseInt(strings.TrimPrefix(strings.ToUpper(descr), "EPON0/"), 10, 64); err == nil && p > 0 {
				getOrNewPon(p).Name = descr
			}
		}
		return nil
	})
	walk(".1.3.6.1.2.1.2.2.1.8", func(pdu gosnmp.SnmpPDU) error {
		idx := extractIdx(pdu.Name, ".1.3.6.1.2.1.2.2.1.8")
		if descr, ok := ifDescrByIdx[idx]; ok {
			if p, err := strconv.ParseInt(strings.TrimPrefix(strings.ToUpper(descr), "EPON0/"), 10, 64); err == nil && p > 0 {
				st := gosnmp.ToBigInt(pdu.Value).Int64()
				if st == 1 {
					getOrNewPon(p).OperStatus = "up"
				} else {
					getOrNewPon(p).OperStatus = "down"
				}
			}
		}
		return nil
	})

	// onuNumberTable: .1.3.6.1.4.1.37950.1.1.5.12.1.27.1 (.2=total, .3=online)
	const numBase = ".1.3.6.1.4.1.37950.1.1.5.12.1.27.1"
	walk(numBase+".2", func(pdu gosnmp.SnmpPDU) error {
		if p, err := strconv.ParseInt(extractIdx(pdu.Name, numBase+".2"), 10, 64); err == nil && p > 0 {
			ps := getOrNewPon(p)
			ps.Total = int(gosnmp.ToBigInt(pdu.Value).Int64())
			ps.Offline = ps.Total - ps.Online
			if ps.Offline < 0 {
				ps.Offline = 0
			}
		}
		return nil
	})
	walk(numBase+".3", func(pdu gosnmp.SnmpPDU) error {
		if p, err := strconv.ParseInt(extractIdx(pdu.Name, numBase+".3"), 10, 64); err == nil && p > 0 {
			ps := getOrNewPon(p)
			ps.Online = int(gosnmp.ToBigInt(pdu.Value).Int64())
			ps.Offline = ps.Total - ps.Online
			if ps.Offline < 0 {
				ps.Offline = 0
			}
		}
		return nil
	})

	// ONU list table: 1.3.6.1.4.1.37950.1.1.5.12.1.25.1.<col>.<pon>.<onuid>
	const onuBase = ".1.3.6.1.4.1.37950.1.1.5.12.1.25.1"
	byIdx := make(map[string]*onuScanEntry)
	getOrNewOnu := func(idx string) *onuScanEntry {
		if e, ok := byIdx[idx]; ok {
			return e
		}
		parts := strings.Split(idx, ".")
		var pon, onuID int64
		if len(parts) >= 2 {
			pon, _ = strconv.ParseInt(parts[0], 10, 64)
			onuID, _ = strconv.ParseInt(parts[1], 10, 64)
		}
		e := &onuScanEntry{
			Index:      idx,
			IfIndex:    (pon << 8) | onuID,
			Slot:       0,
			Pon:        pon,
			OnuID:      onuID,
			PonName:    getOrNewPon(pon).Name,
			StatusOID:  onuBase + ".4." + idx,
			ExpectedUp: "1",
		}
		byIdx[idx] = e
		return e
	}

	walk(onuBase+".4", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, onuBase+".4"); idx != "" {
			st := gosnmp.ToBigInt(pdu.Value).Int64()
			e := getOrNewOnu(idx)
			e.StatusRaw = st
			e.Online = st == 1
		}
		return nil
	})
	walk(onuBase+".5", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, onuBase+".5"); idx != "" {
			getOrNewOnu(idx).MAC = strings.ToUpper(formatOctetPrintableOrHex(pdu.Value))
		}
		return nil
	})
	walk(onuBase+".6", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, onuBase+".6"); idx != "" {
			nm := formatOctetPrintableOrHex(pdu.Value)
			if !strings.EqualFold(nm, "unknow") && !strings.EqualFold(nm, "unknown") && !strings.EqualFold(nm, "null") {
				getOrNewOnu(idx).Name = nm
			}
		}
		return nil
	})
	walk(onuBase+".19", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, onuBase+".19"); idx != "" {
			getOrNewOnu(idx).LastDown = formatOctetPrintableOrHex(pdu.Value)
		}
		return nil
	})

	// Optical DDM: V-SOL V1600D não suporta WALK em 12.2.1.8.1 e exige GET com col .3 (Temp) + .6 (Tx) + .7 (Rx) por ONU online
	const opmBase = ".1.3.6.1.4.1.37950.1.1.5.12.2.1.8.1"
	out := make([]onuScanEntry, 0, len(byIdx))
	for _, e := range byIdx {
		if e.Online && e.Pon > 0 && e.OnuID > 0 {
			tempOID := fmt.Sprintf("%s.3.%d.%d", opmBase, e.Pon, e.OnuID)
			txOID := fmt.Sprintf("%s.6.%d.%d", opmBase, e.Pon, e.OnuID)
			rxOID := fmt.Sprintf("%s.7.%d.%d", opmBase, e.Pon, e.OnuID)
			if pkt, err := client.Get([]string{tempOID, txOID, rxOID}); err == nil && pkt != nil && len(pkt.Variables) >= 3 {
				if v, valid := parseVsolDbmString(formatOctetPrintableOrHex(pkt.Variables[1].Value)); valid {
					e.TxDbm = &v
				}
				if v, valid := parseVsolDbmString(formatOctetPrintableOrHex(pkt.Variables[2].Value)); valid {
					e.RxDbm = &v
				}
			}
		}
		e.PonName = getOrNewPon(e.Pon).Name
		out = append(out, *e)
	}
	pons := make([]ponPortSummary, 0, len(ponMap))
	for _, ps := range ponMap {
		pons = append(pons, *ps)
	}
	return pons, out
}

func scanGigatelcoOLT(walk func(string, gosnmp.WalkFunc), extractIdx func(string, string) string) ([]ponPortSummary, []onuScanEntry) {
	// Gigatelco 1016-OT GPON (Enterprise 33369): .1.3.6.1.4.1.33369.1.1.1.1.1.2.1.<col>.<shelf>.<slot>.<pon>.<onu>
	const onuBase = ".1.3.6.1.4.1.33369.1.1.1.1.1.2.1"
	byIdx := make(map[string]*onuScanEntry)
	ponMap := make(map[int64]*ponPortSummary)

	getOrNewPon := func(slot, pon int64) *ponPortSummary {
		if ps, ok := ponMap[pon]; ok {
			return ps
		}
		if slot <= 0 {
			slot = 1
		}
		ps := &ponPortSummary{
			PonIndex:   pon,
			Name:       fmt.Sprintf("PON %d/%d", slot, pon),
			OperStatus: "down",
		}
		ponMap[pon] = ps
		return ps
	}

	getOrNewOnu := func(idx string) *onuScanEntry {
		if e, ok := byIdx[idx]; ok {
			return e
		}
		parts := strings.Split(idx, ".")
		var slot, pon, onuID int64
		if len(parts) >= 4 {
			slot, _ = strconv.ParseInt(parts[1], 10, 64)
			pon, _ = strconv.ParseInt(parts[2], 10, 64)
			onuID, _ = strconv.ParseInt(parts[3], 10, 64)
		}
		ps := getOrNewPon(slot, pon)
		e := &onuScanEntry{
			Index:      idx,
			Slot:       slot,
			Pon:        pon,
			OnuID:      onuID,
			PonName:    ps.Name,
			StatusOID:  onuBase + ".11." + idx,
			ExpectedUp: "3", // Validado em CLI: 3 = operational (Online), 1 = added (Offline)
		}
		byIdx[idx] = e
		return e
	}

	walk(onuBase+".2", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, onuBase+".2"); idx != "" {
			getOrNewOnu(idx).IfIndex = gosnmp.ToBigInt(pdu.Value).Int64()
		}
		return nil
	})
	walk(onuBase+".3", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, onuBase+".3"); idx != "" {
			getOrNewOnu(idx).Name = formatOctetPrintableOrHex(pdu.Value)
		}
		return nil
	})
	walk(onuBase+".5", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, onuBase+".5"); idx != "" {
			getOrNewOnu(idx).Serial = formatOctetPrintableOrHex(pdu.Value)
		}
		return nil
	})
	walk(onuBase+".11", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, onuBase+".11"); idx != "" {
			st := gosnmp.ToBigInt(pdu.Value).Int64()
			e := getOrNewOnu(idx)
			e.StatusRaw = st
			e.Online = st == 3
		}
		return nil
	})

	out := make([]onuScanEntry, 0, len(byIdx))
	for _, e := range byIdx {
		ps := getOrNewPon(e.Slot, e.Pon)
		ps.Total++
		if e.Online {
			ps.Online++
			ps.OperStatus = "up"
		} else {
			ps.Offline++
		}
		e.PonName = ps.Name
		out = append(out, *e)
	}
	pons := make([]ponPortSummary, 0, len(ponMap))
	for _, ps := range ponMap {
		pons = append(pons, *ps)
	}
	return pons, out
}

func formatHuaweiSerial(v any) string {
	b, ok := v.([]byte)
	if !ok {
		return formatOctetPrintableOrHex(v)
	}
	if len(b) == 8 {
		vendorOK := true
		for i := 0; i < 4; i++ {
			if b[i] < 32 || b[i] > 126 {
				vendorOK = false
				break
			}
		}
		if vendorOK {
			return fmt.Sprintf("%s%02X%02X%02X%02X", string(b[:4]), b[4], b[5], b[6], b[7])
		}
	}
	return formatOctetPrintableOrHex(v)
}

func scanHuaweiOLT(walk func(string, gosnmp.WalkFunc), extractIdx func(string, string) string) ([]ponPortSummary, []onuScanEntry) {
	// Huawei MA5600/MA5800 (HW-GPON-MIB: 1.3.6.1.4.1.2011.6.128.1.1)
	const (
		ifDescrBase  = ".1.3.6.1.2.1.2.2.1.2"
		ifOperBase   = ".1.3.6.1.2.1.2.2.1.8"
		ontCtrlBase  = ".1.3.6.1.4.1.2011.6.128.1.1.2.43.1"
		ontStateBase = ".1.3.6.1.4.1.2011.6.128.1.1.2.46.1"
		ontDdmBase   = ".1.3.6.1.4.1.2011.6.128.1.1.2.51.1"
	)

	ponMap := make(map[int64]*ponPortSummary)
	ponCoords := make(map[int64][2]int64) // ifIndex -> [slot, pon]

	parsePonLabel := func(descr string) (string, int64, int64, bool) {
		up := strings.ToUpper(descr)
		if !strings.Contains(up, "GPON") {
			return "", 0, 0, false
		}
		// Ex: "Huawei-MA5800-V100R021-GPON_UNI 0/1/0" -> pega o último token "0/1/0"
		fields := strings.Fields(descr)
		last := fields[len(fields)-1]
		parts := strings.Split(last, "/")
		if len(parts) == 3 {
			sl, err1 := strconv.ParseInt(parts[1], 10, 64)
			pn, err2 := strconv.ParseInt(parts[2], 10, 64)
			if err1 == nil && err2 == nil {
				return "GPON " + last, sl, pn, true
			}
		}
		return descr, 0, 0, true
	}

	walk(ifDescrBase, func(pdu gosnmp.SnmpPDU) error {
		idxStr := extractIdx(pdu.Name, ifDescrBase)
		ifIdx, err := strconv.ParseInt(idxStr, 10, 64)
		if err != nil || ifIdx <= 0 {
			return nil
		}
		descr := formatOctetPrintableOrHex(pdu.Value)
		if lbl, sl, pn, isPon := parsePonLabel(descr); isPon {
			ponMap[ifIdx] = &ponPortSummary{
				PonIndex:   ifIdx,
				Name:       lbl,
				OperStatus: "down",
			}
			ponCoords[ifIdx] = [2]int64{sl, pn}
		}
		return nil
	})

	walk(ifOperBase, func(pdu gosnmp.SnmpPDU) error {
		idxStr := extractIdx(pdu.Name, ifOperBase)
		ifIdx, err := strconv.ParseInt(idxStr, 10, 64)
		if err != nil {
			return nil
		}
		if ps, ok := ponMap[ifIdx]; ok {
			if gosnmp.ToBigInt(pdu.Value).Int64() == 1 {
				ps.OperStatus = "up"
			}
		}
		return nil
	})

	getOrNewPon := func(ifIdx int64) *ponPortSummary {
		if ps, ok := ponMap[ifIdx]; ok {
			return ps
		}
		ps := &ponPortSummary{
			PonIndex:   ifIdx,
			Name:       fmt.Sprintf("GPON-%d", ifIdx),
			OperStatus: "unknown",
		}
		ponMap[ifIdx] = ps
		return ps
	}

	byIdx := make(map[string]*onuScanEntry)
	getOrNewOnu := func(idx string) *onuScanEntry {
		if e, ok := byIdx[idx]; ok {
			return e
		}
		parts := strings.Split(idx, ".")
		var ifIdx, ontID int64
		if len(parts) >= 2 {
			ifIdx, _ = strconv.ParseInt(parts[0], 10, 64)
			ontID, _ = strconv.ParseInt(parts[1], 10, 64)
		}
		coords := ponCoords[ifIdx]
		ps := getOrNewPon(ifIdx)
		e := &onuScanEntry{
			Index:      idx,
			IfIndex:    ifIdx,
			Slot:       coords[0],
			Pon:        coords[1],
			OnuID:      ontID,
			PonName:    ps.Name,
			StatusOID:  ontStateBase + ".15." + idx,
			ExpectedUp: "1",
		}
		byIdx[idx] = e
		return e
	}

	walk(ontCtrlBase+".3", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, ontCtrlBase+".3"); idx != "" {
			getOrNewOnu(idx).Serial = formatHuaweiSerial(pdu.Value)
		}
		return nil
	})
	walk(ontCtrlBase+".9", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, ontCtrlBase+".9"); idx != "" {
			getOrNewOnu(idx).Name = formatOctetPrintableOrHex(pdu.Value)
		}
		return nil
	})
	walk(ontStateBase+".15", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, ontStateBase+".15"); idx != "" {
			st := gosnmp.ToBigInt(pdu.Value).Int64()
			e := getOrNewOnu(idx)
			e.StatusRaw = st
			e.Online = st == 1
		}
		return nil
	})
	walk(ontDdmBase+".3", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, ontDdmBase+".3"); idx != "" {
			raw := gosnmp.ToBigInt(pdu.Value).Int64()
			if raw != 2147483647 {
				v := float64(raw) / 100.0
				if v > -40 && v < 20 {
					getOrNewOnu(idx).TxDbm = &v
				}
			}
		}
		return nil
	})
	walk(ontDdmBase+".4", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, ontDdmBase+".4"); idx != "" {
			raw := gosnmp.ToBigInt(pdu.Value).Int64()
			if raw != 2147483647 {
				v := float64(raw) / 100.0
				if v > -60 && v < 20 {
					getOrNewOnu(idx).RxDbm = &v
				}
			}
		}
		return nil
	})
	walk(ontDdmBase+".6", func(pdu gosnmp.SnmpPDU) error {
		if idx := extractIdx(pdu.Name, ontDdmBase+".6"); idx != "" {
			raw := gosnmp.ToBigInt(pdu.Value).Int64()
			if raw != 2147483647 {
				v := float64(raw-10000) / 100.0
				if v > -60 && v < 20 {
					getOrNewOnu(idx).OltRssiDbm = &v
				}
			}
		}
		return nil
	})

	out := make([]onuScanEntry, 0, len(byIdx))
	for _, e := range byIdx {
		ps := getOrNewPon(e.IfIndex)
		ps.Total++
		if e.Online {
			ps.Online++
			ps.OperStatus = "up"
		} else {
			ps.Offline++
		}
		e.PonName = ps.Name
		out = append(out, *e)
	}
	pons := make([]ponPortSummary, 0, len(ponMap))
	for _, ps := range ponMap {
		pons = append(pons, *ps)
	}
	return pons, out
}
