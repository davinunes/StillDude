package importer

import (
	"database/sql"
	"fmt"
	"math"
	"strings"
	"time"

	_ "modernc.org/sqlite"

	"noc-server/internal/db"
	"noc-server/internal/vault"
)

// ImportOptions configura exatamente o que e como importar do dude.db.
type ImportOptions struct {
	SelectedMapIDs       []uint32 `json:"selected_map_ids"`
	DedupByIP            bool     `json:"dedup_by_ip"`
	ImportLinks          bool     `json:"import_links"`
	ImportSnmpProfiles   bool     `json:"import_snmp_profiles"`
	ImportNetworks       bool     `json:"import_networks"`
	ImportStatics        bool     `json:"import_statics"`
	ImportServices       bool     `json:"import_services"`
	ImportAlerts         bool     `json:"import_alerts"`
	ImportProbes         bool     `json:"import_probes"`
	CollapseStaticChains bool     `json:"collapse_static_chains"`
	StaticChainMode      string   `json:"static_chain_mode"` // "labels" | "notes" | "discard"
}

func DefaultImportOptions() ImportOptions {
	return ImportOptions{
		DedupByIP:            true,
		ImportLinks:          true,
		ImportSnmpProfiles:   true,
		ImportNetworks:       true,
		ImportStatics:        true,
		ImportServices:       true,
		ImportAlerts:         true,
		ImportProbes:         true,
		CollapseStaticChains: false,
		StaticChainMode:      "labels",
	}
}

type PreviewNode struct {
	ID    uint32  `json:"id"`
	Kind  string  `json:"kind"` // device | submap | static | network
	Label string  `json:"label"`
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
}

type PreviewLink struct {
	SrcID uint32  `json:"src_id"`
	DstID uint32  `json:"dst_id"`
	Curve float64 `json:"curve"`
	Label string  `json:"label,omitempty"`
}

type MapAnalysis struct {
	ID                uint32        `json:"id"`
	Name              string        `json:"name"`
	DeviceCount       int           `json:"device_count"`
	SubmapCount       int           `json:"submap_count"`
	StaticCount       int           `json:"static_count"`
	NetworkCount      int           `json:"network_count"`
	LinkCount         int           `json:"link_count"`
	CollapsibleChains int           `json:"collapsible_chains"`
	RawNodes          []PreviewNode `json:"raw_nodes"`
	RawLinks          []PreviewLink `json:"raw_links"`
	CollapsedNodes    []PreviewNode `json:"collapsed_nodes"`
	CollapsedLinks    []PreviewLink `json:"collapsed_links"`
}

type DudeCounts struct {
	SnmpProfiles  int `json:"snmp_profiles"`
	Maps          int `json:"maps"`
	Devices       int `json:"devices"`
	Links         int `json:"links"`
	Networks      int `json:"networks"`
	Statics       int `json:"statics"`
	Probes        int `json:"probes"`
	Services      int `json:"services"`
	Notifications int `json:"notifications"`
	Notes         int `json:"notes"`
	ParseErrors   int `json:"parse_errors"`
}

type DudeAnalysis struct {
	Counts DudeCounts    `json:"counts"`
	Maps   []MapAnalysis `json:"maps"`
}

type parsedDudeData struct {
	snmpProfiles map[uint32]*M2Object
	maps         map[uint32]*M2Object
	devices      map[uint32]*M2Object
	mapElements  map[uint32]*M2Object
	links        map[uint32]*M2Object
	dataSources  map[uint32]*M2Object
	dudeProbes   map[uint32]*M2Object
	dudeServices map[uint32]*M2Object
	dudeNotifs   map[uint32]*M2Object
	dudeNotes    map[uint32]*M2Object
	otherObjects map[uint32]*M2Object
	parseErrors  int
}

func loadDudeObjects(dudeDBPath string) (*parsedDudeData, error) {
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

	d := &parsedDudeData{
		snmpProfiles: make(map[uint32]*M2Object),
		maps:         make(map[uint32]*M2Object),
		devices:      make(map[uint32]*M2Object),
		mapElements:  make(map[uint32]*M2Object),
		links:        make(map[uint32]*M2Object),
		dataSources:  make(map[uint32]*M2Object),
		dudeProbes:   make(map[uint32]*M2Object),
		dudeServices: make(map[uint32]*M2Object),
		dudeNotifs:   make(map[uint32]*M2Object),
		dudeNotes:    make(map[uint32]*M2Object),
		otherObjects: make(map[uint32]*M2Object),
	}

	for rows.Next() {
		var id uint32
		var blob []byte
		if err := rows.Scan(&id, &blob); err != nil {
			continue
		}
		m2, err := ParseM2(blob)
		if err != nil {
			d.parseErrors++
			continue
		}
		switch m2.TypeID {
		case dudeTypeSnmpProf:
			d.snmpProfiles[id] = m2
		case dudeTypeMap:
			d.maps[id] = m2
		case dudeTypeDevice:
			d.devices[id] = m2
		case dudeTypeMapElement:
			d.mapElements[id] = m2
		case dudeTypeLink:
			d.links[id] = m2
		case dudeTypeDataSource:
			d.dataSources[id] = m2
		case dudeTypeProbe:
			d.dudeProbes[id] = m2
		case dudeTypeService:
			d.dudeServices[id] = m2
		case dudeTypeNotif:
			d.dudeNotifs[id] = m2
		case dudeTypeNote:
			d.dudeNotes[id] = m2
		default:
			d.otherObjects[id] = m2
		}
	}
	return d, nil
}

type rawMapNode struct {
	elemID      uint32
	kind        string // device | submap | static | network
	itemID      uint32
	label       string
	x           float64
	y           float64
}

type rawMapLink struct {
	elemID      uint32
	dudeLinkID  uint32
	firstElem   uint32
	secondElem  uint32
}

type collapsedChain struct {
	srcElemID     uint32
	dstElemID     uint32
	staticElemIDs []uint32
	staticLabels  []string
	linkIDs       []uint32
	curveOffset   float64
}

func extractMapTopology(d *parsedDudeData, dudeMapID uint32) (map[uint32]*rawMapNode, []rawMapLink) {
	nodes := make(map[uint32]*rawMapNode)
	var links []rawMapLink

	for elemID, elem := range d.mapElements {
		mID, _ := elem.U32(tagElemMapID)
		if mID != dudeMapID {
			continue
		}
		if dudeLinkID, okLinkTag := elem.U32(tagElemLinkID); okLinkTag && dudeLinkID != 0xffffffff {
			if _, okLink := d.links[dudeLinkID]; okLink {
				firstID, _ := elem.U32(tagElemFirstID)
				secondID, _ := elem.U32(tagElemSecondID)
				links = append(links, rawMapLink{
					elemID:     elemID,
					dudeLinkID: dudeLinkID,
					firstElem:  firstID,
					secondElem: secondID,
				})
			}
			continue
		}

		dudeItemID, okItem := elem.U32(tagElemItemID)
		x, _ := elem.I32(tagElemX)
		y, _ := elem.I32(tagElemY)

		if devObj, okDev := d.devices[dudeItemID]; okDev {
			lbl := strings.TrimSpace(devObj.Str(tagName))
			if lbl == "" {
				lbl = fmt.Sprintf("Device-%d", dudeItemID)
			}
			nodes[elemID] = &rawMapNode{elemID: elemID, kind: "device", itemID: dudeItemID, label: lbl, x: float64(x), y: float64(y)}
			continue
		}
		if mapObj, okTarget := d.maps[dudeItemID]; okTarget {
			lbl := strings.TrimSpace(elem.Str(tagName))
			if lbl == "" || strings.Contains(lbl, "[NetMap.") {
				lbl = strings.TrimSpace(mapObj.Str(tagName))
			}
			if lbl == "" {
				lbl = fmt.Sprintf("Mapa %d", dudeItemID)
			}
			nodes[elemID] = &rawMapNode{elemID: elemID, kind: "submap", itemID: dudeItemID, label: lbl, x: float64(x), y: float64(y)}
			continue
		}
		if okItem && dudeItemID == 0xffffffff {
			firstID, okFirst := elem.U32(tagElemFirstID)
			secondID, okSecond := elem.U32(tagElemSecondID)
			if (!okFirst || firstID == 0xffffffff) && (!okSecond || secondID == 0xffffffff) {
				lbl := strings.TrimSpace(elem.Str(tagName))
				if lbl == "" {
					lbl = "Static"
				}
				nodes[elemID] = &rawMapNode{elemID: elemID, kind: "static", itemID: dudeItemID, label: lbl, x: float64(x), y: float64(y)}
			}
			continue
		}
		if targetObj, okOther := d.otherObjects[dudeItemID]; okOther {
			firstID, okFirst := elem.U32(tagElemFirstID)
			secondID, okSecond := elem.U32(tagElemSecondID)
			if (!okFirst || firstID == 0xffffffff) && (!okSecond || secondID == 0xffffffff) {
				lbl := strings.TrimSpace(targetObj.Str(tagName))
				if lbl == "" {
					lbl = strings.TrimSpace(elem.Str(tagName))
				}
				if lbl == "" {
					lbl = fmt.Sprintf("Network #%d", dudeItemID)
				}
				nodes[elemID] = &rawMapNode{elemID: elemID, kind: "network", itemID: dudeItemID, label: lbl, x: float64(x), y: float64(y)}
			}
		}
	}
	return nodes, links
}

// detectStaticChains identifica cadeias lineares AnchorA -- [Static(s)] -- AnchorB e calcula curvatura Bezier equivalente.
func detectStaticChains(nodes map[uint32]*rawMapNode, links []rawMapLink) ([]collapsedChain, map[uint32]bool, map[uint32]bool) {
	type adjEdge struct {
		linkIdx int
		peer    uint32
	}
	adj := make(map[uint32][]adjEdge)
	for i, lk := range links {
		if nodes[lk.firstElem] == nil || nodes[lk.secondElem] == nil {
			continue
		}
		adj[lk.firstElem] = append(adj[lk.firstElem], adjEdge{linkIdx: i, peer: lk.secondElem})
		adj[lk.secondElem] = append(adj[lk.secondElem], adjEdge{linkIdx: i, peer: lk.firstElem})
	}

	removedStatics := make(map[uint32]bool)
	consumedLinks := make(map[uint32]bool)
	var chains []collapsedChain

	for _, lk := range links {
		if consumedLinks[lk.elemID] {
			continue
		}
		n1 := nodes[lk.firstElem]
		n2 := nodes[lk.secondElem]
		if n1 == nil || n2 == nil {
			continue
		}
		// Inicia caminhada apenas a partir de uma âncora (não-static) entrando em um static de grau 2
		var anchorA, curStatic uint32
		if n1.kind != "static" && n2.kind == "static" && len(adj[n2.elemID]) == 2 {
			anchorA = n1.elemID
			curStatic = n2.elemID
		} else if n2.kind != "static" && n1.kind == "static" && len(adj[n1.elemID]) == 2 {
			anchorA = n2.elemID
			curStatic = n1.elemID
		} else {
			continue
		}

		prev := anchorA
		var chainStatics []uint32
		var chainLabels []string
		var chainLinkIDs []uint32
		var chainLinkElems []uint32
		chainLinkIDs = append(chainLinkIDs, lk.dudeLinkID)
		chainLinkElems = append(chainLinkElems, lk.elemID)
		valid := false
		var anchorB uint32

		for steps := 0; steps < 25; steps++ {
			stNode := nodes[curStatic]
			if stNode == nil || stNode.kind != "static" || len(adj[curStatic]) != 2 {
				break
			}
			chainStatics = append(chainStatics, curStatic)
			if stNode.label != "" && stNode.label != "Static" {
				chainLabels = append(chainLabels, stNode.label)
			}

			var nextEdge *adjEdge
			for idx := range adj[curStatic] {
				e := &adj[curStatic][idx]
				if e.peer != prev {
					nextEdge = e
					break
				}
			}
			if nextEdge == nil {
				break
			}
			chainLinkIDs = append(chainLinkIDs, links[nextEdge.linkIdx].dudeLinkID)
			chainLinkElems = append(chainLinkElems, links[nextEdge.linkIdx].elemID)

			peerNode := nodes[nextEdge.peer]
			if peerNode == nil {
				break
			}
			if peerNode.kind != "static" {
				anchorB = peerNode.elemID
				valid = anchorB != anchorA
				break
			}
			prev = curStatic
			curStatic = peerNode.elemID
		}

		if !valid || len(chainStatics) == 0 {
			continue
		}

		// Calcula curvatura Bezier média a partir da distância perpendicular dos estáticos em relação à reta A->B
		nA := nodes[anchorA]
		nB := nodes[anchorB]
		dx := nB.x - nA.x
		dy := nB.y - nA.y
		segLen := math.Hypot(dx, dy)
		var curve float64
		if segLen > 1 {
			nx := -dy / segLen
			ny := dx / segLen
			var maxSigned float64
			for _, sid := range chainStatics {
				sn := nodes[sid]
				dist := (sn.x-(nA.x+nB.x)/2)*nx + (sn.y-(nA.y+nB.y)/2)*ny
				if math.Abs(dist) > math.Abs(maxSigned) {
					maxSigned = dist
				}
			}
			curve = math.Round((2*maxSigned)/5.0) * 5.0
		}

		for _, sid := range chainStatics {
			removedStatics[sid] = true
		}
		for _, le := range chainLinkElems {
			consumedLinks[le] = true
		}
		chains = append(chains, collapsedChain{
			srcElemID:     anchorA,
			dstElemID:     anchorB,
			staticElemIDs: chainStatics,
			staticLabels:  chainLabels,
			linkIDs:       chainLinkIDs,
			curveOffset:   curve,
		})
	}

	return chains, removedStatics, consumedLinks
}

// AnalyzeDudeDB realiza a pré-análise completa do dude.db sem gravar nada no noc.db.
func AnalyzeDudeDB(dudeDBPath string) (*DudeAnalysis, error) {
	d, err := loadDudeObjects(dudeDBPath)
	if err != nil {
		return nil, err
	}

	res := &DudeAnalysis{
		Counts: DudeCounts{
			SnmpProfiles:  len(d.snmpProfiles),
			Maps:          len(d.maps),
			Devices:       len(d.devices),
			Links:         len(d.links),
			Probes:        len(d.dudeProbes),
			Services:      len(d.dudeServices),
			Notifications: len(d.dudeNotifs),
			Notes:         len(d.dudeNotes),
			ParseErrors:   d.parseErrors,
		},
	}

	for mapID, mObj := range d.maps {
		mName := strings.TrimSpace(mObj.Str(tagName))
		if mName == "" {
			mName = fmt.Sprintf("Mapa %d", mapID)
		}
		nodes, links := extractMapTopology(d, mapID)
		ma := MapAnalysis{
			ID:        mapID,
			Name:      mName,
			LinkCount: len(links),
		}
		for _, n := range nodes {
			switch n.kind {
			case "device":
				ma.DeviceCount++
			case "submap":
				ma.SubmapCount++
			case "static":
				ma.StaticCount++
				res.Counts.Statics++
			case "network":
				ma.NetworkCount++
				res.Counts.Networks++
			}
			ma.RawNodes = append(ma.RawNodes, PreviewNode{
				ID: n.elemID, Kind: n.kind, Label: n.label, X: n.x, Y: n.y,
			})
		}
		for _, lk := range links {
			if nodes[lk.firstElem] != nil && nodes[lk.secondElem] != nil {
				ma.RawLinks = append(ma.RawLinks, PreviewLink{
					SrcID: lk.firstElem, DstID: lk.secondElem,
				})
			}
		}

		chains, removedStatics, consumedLinks := detectStaticChains(nodes, links)
		ma.CollapsibleChains = len(chains)
		for _, n := range nodes {
			if removedStatics[n.elemID] {
				continue
			}
			ma.CollapsedNodes = append(ma.CollapsedNodes, PreviewNode{
				ID: n.elemID, Kind: n.kind, Label: n.label, X: n.x, Y: n.y,
			})
		}
		for _, lk := range links {
			if consumedLinks[lk.elemID] {
				continue
			}
			if nodes[lk.firstElem] != nil && nodes[lk.secondElem] != nil {
				ma.CollapsedLinks = append(ma.CollapsedLinks, PreviewLink{
					SrcID: lk.firstElem, DstID: lk.secondElem,
				})
			}
		}
		for _, ch := range chains {
			ma.CollapsedLinks = append(ma.CollapsedLinks, PreviewLink{
				SrcID: ch.srcElemID, DstID: ch.dstElemID, Curve: ch.curveOffset, Label: strings.Join(ch.staticLabels, " / "),
			})
		}

		res.Maps = append(res.Maps, ma)
	}

	return res, nil
}

// ImportDudeDBWithOptions executa a importação granular configurada pelo assistente.
func ImportDudeDBWithOptions(dudeDBPath string, store *db.Store, cipher *vault.Cipher, opts ImportOptions) (*ImportSummary, error) {
	d, err := loadDudeObjects(dudeDBPath)
	if err != nil {
		return nil, err
	}

	selectedMapSet := make(map[uint32]bool)
	for _, mid := range opts.SelectedMapIDs {
		selectedMapSet[mid] = true
	}
	filterMaps := len(selectedMapSet) > 0

	summary := &ImportSummary{ParseErrors: d.parseErrors}
	now := time.Now().Unix()

	tx, err := store.Noc.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	// 1. Perfis SNMP
	snmpIDMap := make(map[uint32]int64)
	if opts.ImportSnmpProfiles {
		for legacyID, obj := range d.snmpProfiles {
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
			if err := tx.QueryRow(`SELECT id FROM snmp_profiles WHERE name = ?`, name).Scan(&newID); err != nil {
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
	}

	// 2. Mapas selecionados
	mapIDMap := make(map[uint32]int64)
	for legacyID, obj := range d.maps {
		if filterMaps && !selectedMapSet[legacyID] {
			continue
		}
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

	// Quais devices são referenciados pelos mapas selecionados?
	referencedDevs := make(map[uint32]bool)
	if filterMaps {
		for _, elem := range d.mapElements {
			mID, _ := elem.U32(tagElemMapID)
			if !selectedMapSet[mID] {
				continue
			}
			if itemID, ok := elem.U32(tagElemItemID); ok {
				if _, isDev := d.devices[itemID]; isDev {
					referencedDevs[itemID] = true
				}
			}
		}
	}

	// 3. Dispositivos Globais (Deduplicação opcional por IP)
	ipToDeviceID := make(map[string]int64)
	dudeDevToNewID := make(map[uint32]int64)
	if opts.DedupByIP {
		if existingRows, err := tx.Query(`SELECT id, primary_ip FROM devices`); err == nil {
			for existingRows.Next() {
				var did int64
				var dip string
				if existingRows.Scan(&did, &dip) == nil {
					ipToDeviceID[dip] = did
				}
			}
			existingRows.Close()
		}
	}

	for legacyID, obj := range d.devices {
		if filterMaps && !referencedDevs[legacyID] {
			continue
		}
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

		if opts.DedupByIP && primaryIP != "0.0.0.0" {
			if existingID, found := ipToDeviceID[primaryIP]; found {
				dudeDevToNewID[legacyID] = existingID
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
		if opts.DedupByIP && primaryIP != "0.0.0.0" {
			ipToDeviceID[primaryIP] = newDevID
		}
		dudeDevToNewID[legacyID] = newDevID
		summary.DevicesNew++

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

	// 4. Nós e Links por Mapa (com Achatamento Inteligente opcional)
	elemToNodeID := make(map[uint32]int64)
	pairCount := make(map[string]int)

	for dudeMapID, newMapID := range mapIDMap {
		rawNodes, rawLinks := extractMapTopology(d, dudeMapID)
		var chains []collapsedChain
		removedStatics := make(map[uint32]bool)
		consumedLinks := make(map[uint32]bool)
		if opts.CollapseStaticChains {
			chains, removedStatics, consumedLinks = detectStaticChains(rawNodes, rawLinks)
		}

		// 4a. Inserir Nós
		for elemID, rn := range rawNodes {
			switch rn.kind {
			case "device":
				newDevID := dudeDevToNewID[rn.itemID]
				if newDevID == 0 {
					continue
				}
				res, err := tx.Exec(
					`INSERT OR IGNORE INTO map_nodes (map_id, node_kind, device_id, x, y) VALUES (?, 'device', ?, ?, ?)`,
					newMapID, newDevID, rn.x, rn.y,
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
			case "submap":
				targetMapID := mapIDMap[rn.itemID]
				if targetMapID == 0 {
					continue
				}
				res, err := tx.Exec(
					`INSERT INTO map_nodes (map_id, node_kind, target_map_id, x, y, custom_label) VALUES (?, 'submap', ?, ?, ?, ?)`,
					newMapID, targetMapID, rn.x, rn.y, rn.label,
				)
				if err == nil {
					if nodeID, _ := res.LastInsertId(); nodeID > 0 {
						elemToNodeID[elemID] = nodeID
						summary.Nodes++
					}
				}
			case "static":
				if !opts.ImportStatics || removedStatics[elemID] {
					continue
				}
				res, err := tx.Exec(
					`INSERT INTO map_nodes (map_id, node_kind, x, y, custom_label) VALUES (?, 'static', ?, ?, ?)`,
					newMapID, rn.x, rn.y, rn.label,
				)
				if err == nil {
					if nodeID, _ := res.LastInsertId(); nodeID > 0 {
						elemToNodeID[elemID] = nodeID
						summary.Nodes++
					}
				}
			case "network":
				if !opts.ImportNetworks {
					continue
				}
				res, err := tx.Exec(
					`INSERT INTO map_nodes (map_id, node_kind, x, y, custom_label, badge) VALUES (?, 'network', ?, ?, ?, 'NET')`,
					newMapID, rn.x, rn.y, rn.label,
				)
				if err == nil {
					if nodeID, _ := res.LastInsertId(); nodeID > 0 {
						elemToNodeID[elemID] = nodeID
						summary.Nodes++
					}
				}
			}
		}

		// 4b. Inserir Links normais + Cadeias colapsadas
		if opts.ImportLinks {
			insertOneLink := func(srcNodeID, dstNodeID int64, dudeLinkID uint32, curveOverride *float64, srcLbl, dstLbl string) {
				if srcNodeID == 0 || dstNodeID == 0 {
					return
				}
				linkObj := d.links[dudeLinkID]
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
						if ds, exists := d.dataSources[txDataID]; exists {
							ifName = extractIfName(ds.Str(tagName))
						}
					}
				}

				a, b := srcNodeID, dstNodeID
				if a > b {
					a, b = b, a
				}
				pairKey := fmt.Sprintf("%d:%d:%d", newMapID, a, b)
				cnt := pairCount[pairKey]
				pairCount[pairKey] = cnt + 1

				var curveOffset float64
				if curveOverride != nil && *curveOverride != 0 {
					curveOffset = *curveOverride
				} else if cnt > 0 {
					sign := 1.0
					if cnt%2 == 0 {
						sign = -1.0
					}
					step := float64((cnt + 1) / 2)
					curveOffset = sign * step * 55.0
				}

				resLink, err := tx.Exec(`
					INSERT INTO links (map_id, src_node_id, dst_node_id, master_device_id, src_if_index, src_if_name, src_if_label, dst_if_label, curve_offset, speed_mbps, legacy_dude_id, created_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					newMapID, srcNodeID, dstNodeID, masterDevID, ifIndex, ifName, srcLbl, dstLbl, curveOffset, speedMbps, dudeLinkID, now,
				)
				if err == nil {
					summary.Links++
					_ = resLink
				}
			}

			for _, lk := range rawLinks {
				if consumedLinks[lk.elemID] {
					continue
				}
				insertOneLink(elemToNodeID[lk.firstElem], elemToNodeID[lk.secondElem], lk.dudeLinkID, nil, "", "")
			}

			for _, ch := range chains {
				srcNodeID := elemToNodeID[ch.srcElemID]
				dstNodeID := elemToNodeID[ch.dstElemID]
				if srcNodeID == 0 || dstNodeID == 0 {
					continue
				}
				// Escolhe o primeiro link da cadeia que possui dados SNMP
				chosenLinkID := ch.linkIDs[0]
				for _, lid := range ch.linkIDs {
					if lo := d.links[lid]; lo != nil {
						if _, hasM := lo.U32(tagLinkMasterDev); hasM {
							chosenLinkID = lid
							break
						}
					}
				}
				var srcLbl, dstLbl string
				if opts.StaticChainMode == "labels" && len(ch.staticLabels) > 0 {
					srcLbl = ch.staticLabels[0]
					if len(ch.staticLabels) > 1 {
						dstLbl = ch.staticLabels[len(ch.staticLabels)-1]
					}
				} else if opts.StaticChainMode == "notes" && len(ch.staticLabels) > 0 {
					noteTxt := "Estáticos colapsados: " + strings.Join(ch.staticLabels, " → ")
					if srcRn := rawNodes[ch.srcElemID]; srcRn != nil && srcRn.kind == "device" {
						if devID := dudeDevToNewID[srcRn.itemID]; devID > 0 {
							_, _ = tx.Exec(`INSERT INTO notes (entity_type, entity_id, content, created_at) VALUES ('device', ?, ?, ?)`, devID, noteTxt, now)
						}
					}
				}
				cv := ch.curveOffset
				insertOneLink(srcNodeID, dstNodeID, chosenLinkID, &cv, srcLbl, dstLbl)
			}
		}
	}

	// 5. Probes & Services
	dudeProbeToNewID := make(map[uint32]int64)
	if opts.ImportProbes {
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
		for legacyProbeID, pobj := range d.dudeProbes {
			pname := strings.TrimSpace(pobj.Str(tagName))
			if pname == "" {
				continue
			}
			low := strings.ToLower(pname)
			if existingPID, exists := probeNameToID[low]; exists {
				dudeProbeToNewID[legacyProbeID] = existingPID
				continue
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
			if res, perr := tx.Exec(`INSERT OR IGNORE INTO probes (name, probe_type, config_json, interval_s, builtin) VALUES (?, ?, ?, 15, 0)`, pname, pType, cfgJSON); perr == nil {
				if pid, _ := res.LastInsertId(); pid > 0 {
					dudeProbeToNewID[legacyProbeID] = pid
					probeNameToID[low] = pid
					summary.Probes++
				}
			}
		}
	}

	if opts.ImportServices {
		for _, sobj := range d.dudeServices {
			legacyDevID, okD := sobj.U32(tagSvcDeviceID)
			legacyProbeID, okP := sobj.U32(tagSvcProbeID)
			if !okD || !okP {
				continue
			}
			newDevID := dudeDevToNewID[legacyDevID]
			newProbeID := dudeProbeToNewID[legacyProbeID]
			if newDevID == 0 || newProbeID == 0 {
				continue
			}
			if res, serr := tx.Exec(`INSERT OR IGNORE INTO device_probes (device_id, probe_id, enabled) VALUES (?, ?, 1)`, newDevID, newProbeID); serr == nil {
				if aff, _ := res.RowsAffected(); aff > 0 {
					summary.Services++
				}
			}
		}
	}

	// 6. Notificações / Alertas
	if opts.ImportAlerts {
		for _, nobj := range d.dudeNotifs {
			kind, _ := nobj.U32(tagNotifKind)
			if kind != 7 {
				continue
			}
			nName := strings.TrimSpace(nobj.Str(tagName))
			cmdStr := nobj.Str(tagNotifCmd)
			if nName == "" || cmdStr == "" {
				continue
			}
			var chType, targetURL, bodyTpl string
			if mKey := tgKeyRegex.FindStringSubmatch(cmdStr); len(mKey) == 2 {
				chType = "telegram"
				targetURL = fmt.Sprintf("https://api.telegram.org/bot%s/sendMessage", mKey[1])
				chatID := ""
				if mChat := tgChatRegex.FindStringSubmatch(cmdStr); len(mChat) == 2 {
					chatID = mChat[1]
				}
				bodyTpl = fmt.Sprintf(`{"chat_id":"%s","parse_mode":"Markdown","text":"👨‍💻 *NOC Topology*\n\nDispositivo: *{{.DeviceName}}* ({{.DeviceIP}})\n💬 {{.Notes}}\n{{.ProbeName}}: *{{.Status}}*\nTempo fora: {{.Downtime}}\n{{.Emoji}}"}`, chatID)
			} else if u := httpUrlRegex.FindString(cmdStr); u != "" {
				chType = "webhook"
				targetURL = u
				bodyTpl = `{"device":"{{.DeviceName}}","ip":"{{.DeviceIP}}","probe":"{{.ProbeName}}","status":"{{.Status}}","message":"{{.Message}}"}`
			} else {
				continue
			}
			var exist int
			if tx.QueryRow(`SELECT COUNT(*) FROM notification_channels WHERE name = ?`, nName).Scan(&exist) == nil && exist > 0 {
				continue
			}
			urlEnc, cerr := cipher.Encrypt([]byte(targetURL))
			if cerr != nil {
				continue
			}
			if _, cerr := tx.Exec(
				`INSERT INTO notification_channels (name, channel_type, url_enc, method, body_template, enabled) VALUES (?, ?, ?, 'POST', ?, 0)`,
				nName, chType, urlEnc, bodyTpl,
			); cerr == nil {
				summary.Notifications++
			}
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return summary, nil
}
