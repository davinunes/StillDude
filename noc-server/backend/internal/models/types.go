package models

// ProbeLabel representa um rótulo dinâmico de serviço/SNMP para exibição no popup do nó.
type ProbeLabel struct {
	Name   string `json:"name"`
	Value  string `json:"value"`
	Status string `json:"status"`
}

// Device representa a entidade global única do equipamento (reutilizável em múltiplos mapas).
type Device struct {
	ID            int64   `json:"id"`
	Name          string  `json:"name"`
	PrimaryIP     string  `json:"primary_ip"`
	DeviceType    string  `json:"device_type"`
	Vendor        string  `json:"vendor"`
	Model         string  `json:"model"`
	ModelID       *int64  `json:"model_id"`
	UHeight       int     `json:"u_height,omitempty"`
	SerialNumber  string  `json:"serial_number"`
	Location      string  `json:"location"`
	Notes         string  `json:"notes"`
	SNMPProfileID *int64   `json:"snmp_profile_id"`
	TenantID      *int64   `json:"tenant_id"`
	Latitude      *float64 `json:"latitude"`
	Longitude     *float64 `json:"longitude"`
	PollIntervalS int      `json:"poll_interval_s"`
	FailThreshold int      `json:"fail_threshold"`
	AlertDelayS   int      `json:"alert_delay_s"`
	Enabled       bool     `json:"enabled"`
	AlertMode     string   `json:"alert_mode"`
	SSHPort       int      `json:"ssh_port"`
	WinboxPort    int      `json:"winbox_port"`
	WebPort       int      `json:"web_port"`
	WebHTTPS      bool     `json:"web_https"`
	Status        string   `json:"status"`
	LastSeenAt    int64    `json:"last_seen_at"`
	LatencyMs     float64  `json:"latency_ms"`
	PacketLoss    float64  `json:"packet_loss"`
	UptimeS       int64    `json:"uptime_s"`
	HasCreds      bool         `json:"has_creds"`
	MapNames      []string     `json:"map_names,omitempty"`
	ProbeCount     int          `json:"probe_count,omitempty"`
	ProbeLabels    []ProbeLabel `json:"probe_labels,omitempty"`
	DownItemsCount int          `json:"down_items_count,omitempty"`
}

// Tenant representa um agrupador lógico (cliente / unidade) de mapas.
type Tenant struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Color       string `json:"color"`
	ParentID    *int64 `json:"parent_id"`
}

// MapLayer representa uma camada visual dentro de um mapa (ex: Física, Lógica).
type MapLayer struct {
	ID        int64  `json:"id"`
	MapID     int64  `json:"map_id"`
	Name      string `json:"name"`
	SortOrder int    `json:"sort_order"`
	Visible   bool   `json:"visible"`
}

// Map representa uma visão topológica.
type Map struct {
	ID           int64   `json:"id"`
	Name         string  `json:"name"`
	Description  string  `json:"description"`
	ParentMapID  *int64   `json:"parent_map_id"`
	TenantID     *int64   `json:"tenant_id"`
	Latitude     *float64 `json:"latitude"`
	Longitude    *float64 `json:"longitude"`
	ViewportX    float64 `json:"viewport_x"`
	ViewportY    float64 `json:"viewport_y"`
	ViewportZoom float64 `json:"viewport_zoom"`
	AlertMode    string  `json:"alert_mode"`
	DeviceCount  int     `json:"device_count"`
	DownCount    int     `json:"down_count"`
}

// MapGroup representa uma zona/área pontilhada redimensionável dentro de um mapa.
type MapGroup struct {
	ID     int64   `json:"id"`
	MapID  int64   `json:"map_id"`
	Title  string  `json:"title"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
	Color  string  `json:"color"`
}

// ImageGalleryItem representa uma imagem armazenada na galeria para uso nos mapas.
type ImageGalleryItem struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	MimeType   string `json:"mime_type"`
	Width      int    `json:"width"`
	Height     int    `json:"height"`
	SizeBytes  int64  `json:"size_bytes"`
	Compressed bool   `json:"compressed"`
	CreatedAt  int64  `json:"created_at"`
	URL        string `json:"url"`
}

// MapNode posiciona um Device, atalho de submapa (nuvem) ou elemento estático dentro de um mapa.
type MapNode struct {
	ID            int64   `json:"id"`
	MapID         int64   `json:"map_id"`
	NodeKind      string  `json:"node_kind"`
	DeviceID      *int64  `json:"device_id"`
	TargetMapID   *int64   `json:"target_map_id"`
	TargetMapName        string   `json:"target_map_name,omitempty"`
	TargetMapLat         *float64 `json:"target_map_lat,omitempty"`
	TargetMapLng         *float64 `json:"target_map_lng,omitempty"`
	TargetMapDeviceCount int      `json:"target_map_device_count,omitempty"`
	TargetMapDownCount   int      `json:"target_map_down_count,omitempty"`
	GroupID       *int64   `json:"group_id"`
	LayerID       *int64  `json:"layer_id,omitempty"`
	X             float64 `json:"x"`
	Y             float64 `json:"y"`
	CustomLabel   string   `json:"custom_label"`
	Badge         string   `json:"badge"`
	DeviceType    string   `json:"device_type,omitempty"`
	Vendor        string   `json:"vendor,omitempty"`
	Model         string   `json:"model,omitempty"`
	SerialNumber  string   `json:"serial_number,omitempty"`
	Notes         string   `json:"notes,omitempty"`
	Latitude      *float64 `json:"latitude,omitempty"`
	Longitude     *float64 `json:"longitude,omitempty"`
	ImageID       *int64   `json:"image_id,omitempty"`
	ImageURL      string   `json:"image_url,omitempty"`
	Width         float64  `json:"width,omitempty"`
	Height        float64  `json:"height,omitempty"`
	ShowBorder    bool     `json:"show_border"`
	LockAspect    bool     `json:"lock_aspect"`
	CableID       *int64   `json:"cable_id,omitempty"`
	LagID         *int64   `json:"lag_id,omitempty"`
	ChartHours    int      `json:"chart_hours,omitempty"`
	Device        *Device  `json:"device,omitempty"`
}

// Cable representa o cabo físico/lógico global (SNMP/DDM/métricas) reutilizável entre múltiplos mapas.
type Cable struct {
	ID             int64    `json:"id"`
	MasterDeviceID *int64   `json:"master_device_id"`
	SlaveDeviceID  *int64   `json:"slave_device_id"`
	MasterName     string   `json:"master_name,omitempty"`
	MasterIP       string   `json:"master_ip,omitempty"`
	SlaveName      string   `json:"slave_name,omitempty"`
	SlaveIP        string   `json:"slave_ip,omitempty"`
	SrcIfIndex     int      `json:"src_if_index"`
	SrcIfName      string   `json:"src_if_name"`
	DstIfIndex     int      `json:"dst_if_index"`
	DstIfName      string   `json:"dst_if_name"`
	LinkType       string   `json:"link_type"`
	SpeedMbps      int      `json:"speed_mbps"`
	DDMEnabled     bool     `json:"ddm_enabled"`
	DDMVendor      string   `json:"ddm_vendor"`
	DstDDMEnabled  bool     `json:"dst_ddm_enabled"`
	DstDDMVendor   string   `json:"dst_ddm_vendor"`
	RxBps          float64  `json:"rx_bps"`
	TxBps          float64  `json:"tx_bps"`
	RxDbm          *float64 `json:"rx_dbm"`
	TxDbm          *float64 `json:"tx_dbm"`
	DstRxDbm       *float64 `json:"dst_rx_dbm"`
	DstTxDbm       *float64 `json:"dst_tx_dbm"`
	OperStatus     string   `json:"oper_status"`
	AlertOnDown    bool     `json:"alert_on_down"`
}

// Link conecta dois MapNodes com suporte a múltiplos cabos paralelos e curvas Bezier.
type Link struct {
	ID             int64    `json:"id"`
	MapID          int64    `json:"map_id"`
	CableID        *int64   `json:"cable_id,omitempty"`
	SrcNodeID      int64    `json:"src_node_id"`
	DstNodeID      int64    `json:"dst_node_id"`
	MasterDeviceID *int64   `json:"master_device_id"`
	SlaveDeviceID  *int64   `json:"slave_device_id"`
	SrcIfIndex     int      `json:"src_if_index"`
	SrcIfName      string   `json:"src_if_name"`
	SrcIfLabel     string   `json:"src_if_label"`
	DstIfIndex     int      `json:"dst_if_index"`
	DstIfName      string   `json:"dst_if_name"`
	DstIfLabel     string   `json:"dst_if_label"`
	CurveOffset    float64  `json:"curve_offset"`
	LinkType       string   `json:"link_type"`
	SpeedMbps      int      `json:"speed_mbps"`
	DDMEnabled     bool     `json:"ddm_enabled"`
	DDMVendor      string   `json:"ddm_vendor"`
	DstDDMEnabled  bool     `json:"dst_ddm_enabled"`
	DstDDMVendor   string   `json:"dst_ddm_vendor"`
	RxBps          float64  `json:"rx_bps"`
	TxBps          float64  `json:"tx_bps"`
	RxDbm          *float64 `json:"rx_dbm"`
	TxDbm          *float64 `json:"tx_dbm"`
	DstRxDbm       *float64 `json:"dst_rx_dbm"`
	DstTxDbm       *float64 `json:"dst_tx_dbm"`
	OperStatus     string   `json:"oper_status"`
	AlertOnDown    bool     `json:"alert_on_down"`
	LagID          *int64   `json:"lag_id,omitempty"`
	LagName        string   `json:"lag_name,omitempty"`
	LagColor       string   `json:"lag_color,omitempty"`
	LayerID        *int64   `json:"layer_id,omitempty"`
}

// Lag representa um grupo de links agregados com coleta SNMP opcional da interface lógica.
type Lag struct {
	ID             int64   `json:"id"`
	MapID          int64   `json:"map_id"`
	Name           string  `json:"name"`
	GroupMode      string  `json:"group_mode"`
	Color          string  `json:"color"`
	MasterDeviceID *int64  `json:"master_device_id"`
	IfIndex        int     `json:"if_index"`
	IfName         string  `json:"if_name"`
	RxBps          float64 `json:"rx_bps"`
	TxBps          float64 `json:"tx_bps"`
}

// MapTopology agrega tudo que o Canvas precisa para renderizar um mapa de uma só vez.
type MapTopology struct {
	Map    Map        `json:"map"`
	Groups []MapGroup `json:"groups"`
	Layers []MapLayer `json:"layers"`
	Nodes  []MapNode  `json:"nodes"`
	Links  []Link     `json:"links"`
	Lags   []Lag      `json:"lags"`
}

// Note representa uma anotação relacional vinculada a qualquer entidade (device, service, probe, link, map).
type Note struct {
	ID         int64  `json:"id"`
	EntityType string `json:"entity_type"`
	EntityID   int64  `json:"entity_id"`
	Content    string `json:"content"`
	CreatedAt  int64  `json:"created_at"`
}
