package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/gosnmp/gosnmp"
)

type onuScanEntry struct {
	Index     string `json:"index"`
	Slot      int64  `json:"slot"`
	Pon       int64  `json:"pon"`
	OnuID     int64  `json:"onu_id"`
	Name      string `json:"name"`
	Serial    string `json:"serial"`
	MAC       string `json:"mac"`
	StatusRaw int64  `json:"status_raw"`
	Online    bool   `json:"online"`
	StatusOID string `json:"status_oid"`
}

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
	driver := strings.ToLower(strings.TrimSpace(req.Driver))
	if driver == "" {
		driver = "fiberhome"
	}

	client, err := s.dialDeviceSNMP(devID)
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("erro SNMP connect: %v", err))
		return
	}
	defer client.Conn.Close()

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

	switch driver {
	case "fiberhome", "fiberhome_olt":
		// FIBERHOME-OLT-COMMON-MIB (authOnuListTable): 1.3.6.1.4.1.5875.800.3.10.1.1.<col>.<onuIndex>
		const baseEntry = ".1.3.6.1.4.1.5875.800.3.10.1.1"
		byIdx := make(map[string]*onuScanEntry)
		getOrNew := func(idx string) *onuScanEntry {
			if e, ok := byIdx[idx]; ok {
				return e
			}
			e := &onuScanEntry{
				Index:     idx,
				StatusOID: baseEntry + ".11." + idx,
			}
			byIdx[idx] = e
			return e
		}
		extractIdx := func(oid, colPrefix string) string {
			clean := oid
			if !strings.HasPrefix(clean, ".") {
				clean = "." + clean
			}
			return strings.TrimPrefix(clean, colPrefix+".")
		}

		// .2 = authOnuListSlot
		col2 := baseEntry + ".2"
		walkWithFallback(col2, func(pdu gosnmp.SnmpPDU) error {
			idx := extractIdx(pdu.Name, col2)
			if idx != "" {
				getOrNew(idx).Slot = gosnmp.ToBigInt(pdu.Value).Int64()
			}
			return nil
		})
		// .3 = authOnuListPon
		col3 := baseEntry + ".3"
		walkWithFallback(col3, func(pdu gosnmp.SnmpPDU) error {
			idx := extractIdx(pdu.Name, col3)
			if idx != "" {
				getOrNew(idx).Pon = gosnmp.ToBigInt(pdu.Value).Int64()
			}
			return nil
		})
		// .4 = authOnuListOnuid
		col4 := baseEntry + ".4"
		walkWithFallback(col4, func(pdu gosnmp.SnmpPDU) error {
			idx := extractIdx(pdu.Name, col4)
			if idx != "" {
				getOrNew(idx).OnuID = gosnmp.ToBigInt(pdu.Value).Int64()
			}
			return nil
		})
		// .7 = authOnuListName
		col7 := baseEntry + ".7"
		walkWithFallback(col7, func(pdu gosnmp.SnmpPDU) error {
			idx := extractIdx(pdu.Name, col7)
			if idx != "" {
				getOrNew(idx).Name = formatOctetPrintableOrHex(pdu.Value)
			}
			return nil
		})
		// .8 = authOnuListSnLoid
		col8 := baseEntry + ".8"
		walkWithFallback(col8, func(pdu gosnmp.SnmpPDU) error {
			idx := extractIdx(pdu.Name, col8)
			if idx != "" {
				getOrNew(idx).Serial = formatOctetPrintableOrHex(pdu.Value)
			}
			return nil
		})
		// .10 = authOnuListMac
		col10 := baseEntry + ".10"
		walkWithFallback(col10, func(pdu gosnmp.SnmpPDU) error {
			idx := extractIdx(pdu.Name, col10)
			if idx != "" {
				getOrNew(idx).MAC = formatOctetPrintableOrHex(pdu.Value)
			}
			return nil
		})
		// .11 = onuStatus (1 = online, 0 = offline)
		col11 := baseEntry + ".11"
		walkWithFallback(col11, func(pdu gosnmp.SnmpPDU) error {
			idx := extractIdx(pdu.Name, col11)
			if idx != "" {
				st := gosnmp.ToBigInt(pdu.Value).Int64()
				e := getOrNew(idx)
				e.StatusRaw = st
				e.Online = st == 1
			}
			return nil
		})

		out := make([]onuScanEntry, 0, len(byIdx))
		for _, e := range byIdx {
			out = append(out, *e)
		}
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
		writeJSON(w, http.StatusOK, map[string]any{"driver": driver, "onus": out})

	default:
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("driver OLT '%s' ainda não implementado", driver))
	}
}
