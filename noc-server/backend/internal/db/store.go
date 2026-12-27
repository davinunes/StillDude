package db

import (
	"database/sql"
	_ "embed"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
	_ "modernc.org/sqlite"
)

//go:embed schema_noc.sql
var schemaNocSQL string

//go:embed schema_metrics.sql
var schemaMetricsSQL string

// Store agrupa os dois bancos SQLite separados: configuração/topologia e séries temporais.
type Store struct {
	DataDir string
	Noc     *sql.DB
	Metrics *sql.DB
}

// Open inicializa noc.db e metrics.db em modo WAL no diretório especificado.
func Open(dataDir string) (*Store, error) {
	if err := os.MkdirAll(dataDir, 0o750); err != nil {
		return nil, fmt.Errorf("erro ao criar diretório de dados %s: %w", dataDir, err)
	}

	nocPath := filepath.Join(dataDir, "noc.db")
	metricsPath := filepath.Join(dataDir, "metrics.db")

	nocDB, err := openSQLite(nocPath)
	if err != nil {
		return nil, fmt.Errorf("erro ao abrir noc.db: %w", err)
	}
	if _, err := nocDB.Exec(schemaNocSQL); err != nil {
		_ = nocDB.Close()
		return nil, fmt.Errorf("erro ao aplicar schema de noc.db: %w", err)
	}

	// Migrações idempotentes para bancos já existentes
	_, _ = nocDB.Exec(`ALTER TABLE devices ADD COLUMN fail_streak INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE devices ADD COLUMN alerted_down INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE device_credentials ADD COLUMN ssh_key_id INTEGER REFERENCES ssh_keys(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`ALTER TABLE links ADD COLUMN lag_id INTEGER REFERENCES lags(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`ALTER TABLE lags ADD COLUMN master_device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`ALTER TABLE lags ADD COLUMN if_index INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE lags ADD COLUMN if_name TEXT NOT NULL DEFAULT ''`)
	_, _ = nocDB.Exec(`ALTER TABLE lags ADD COLUMN rx_bps REAL NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE lags ADD COLUMN tx_bps REAL NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE maps ADD COLUMN tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`ALTER TABLE maps ADD COLUMN latitude REAL`)
	_, _ = nocDB.Exec(`ALTER TABLE maps ADD COLUMN longitude REAL`)
	_, _ = nocDB.Exec(`ALTER TABLE devices ADD COLUMN tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`ALTER TABLE devices ADD COLUMN latitude REAL`)
	_, _ = nocDB.Exec(`ALTER TABLE devices ADD COLUMN longitude REAL`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN layer_id INTEGER REFERENCES map_layers(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`ALTER TABLE links ADD COLUMN layer_id INTEGER REFERENCES map_layers(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`ALTER TABLE links ADD COLUMN slave_device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`ALTER TABLE links ADD COLUMN cable_id INTEGER REFERENCES cables(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`ALTER TABLE cables ADD COLUMN dst_if_index INTEGER DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE cables ADD COLUMN dst_ddm_enabled INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE cables ADD COLUMN dst_ddm_vendor TEXT DEFAULT 'auto'`)
	_, _ = nocDB.Exec(`ALTER TABLE cables ADD COLUMN dst_rx_dbm REAL`)
	_, _ = nocDB.Exec(`ALTER TABLE cables ADD COLUMN dst_tx_dbm REAL`)
	_, _ = nocDB.Exec(`ALTER TABLE users ADD COLUMN can_access_vault INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`UPDATE users SET can_access_vault = 1 WHERE is_superuser = 1`)
	_, _ = nocDB.Exec(`ALTER TABLE links ADD COLUMN src_if_label TEXT DEFAULT ''`)
	_, _ = nocDB.Exec(`ALTER TABLE links ADD COLUMN dst_if_label TEXT DEFAULT ''`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN device_type TEXT DEFAULT ''`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN vendor TEXT DEFAULT ''`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN model TEXT DEFAULT ''`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN serial_number TEXT DEFAULT ''`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN notes TEXT DEFAULT ''`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN latitude REAL`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN longitude REAL`)
	_, _ = nocDB.Exec(`ALTER TABLE lags ADD COLUMN group_mode TEXT NOT NULL DEFAULT 'lag'`)
	_, _ = nocDB.Exec(`ALTER TABLE devices ADD COLUMN fail_threshold INTEGER NOT NULL DEFAULT 3`)
	_, _ = nocDB.Exec(`ALTER TABLE devices ADD COLUMN alert_delay_s INTEGER NOT NULL DEFAULT -1`)
	_, _ = nocDB.Exec(`ALTER TABLE device_probes ADD COLUMN interval_s INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE device_probes ADD COLUMN fail_threshold INTEGER NOT NULL DEFAULT 3`)
	_, _ = nocDB.Exec(`ALTER TABLE device_probes ADD COLUMN alert_delay_s INTEGER NOT NULL DEFAULT -1`)
	_, _ = nocDB.Exec(`ALTER TABLE device_probes ADD COLUMN alerted_down INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE notification_channels ADD COLUMN is_global INTEGER NOT NULL DEFAULT 1`)
	_, _ = nocDB.Exec(`ALTER TABLE maps ADD COLUMN alert_mode TEXT NOT NULL DEFAULT 'inherit'`)
	_, _ = nocDB.Exec(`ALTER TABLE devices ADD COLUMN alert_mode TEXT NOT NULL DEFAULT 'inherit'`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS map_alert_channels (map_id INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE, channel_id INTEGER NOT NULL REFERENCES notification_channels(id) ON DELETE CASCADE, PRIMARY KEY (map_id, channel_id))`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS device_alert_channels (device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE, channel_id INTEGER NOT NULL REFERENCES notification_channels(id) ON DELETE CASCADE, PRIMARY KEY (device_id, channel_id))`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS service_templates (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '', device_type TEXT NOT NULL DEFAULT '', vendor_match TEXT NOT NULL DEFAULT '', model_match TEXT NOT NULL DEFAULT '')`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS service_template_probes (template_id INTEGER NOT NULL REFERENCES service_templates(id) ON DELETE CASCADE, probe_id INTEGER NOT NULL REFERENCES probes(id) ON DELETE CASCADE, interval_s INTEGER NOT NULL DEFAULT 0, fail_threshold INTEGER NOT NULL DEFAULT 3, PRIMARY KEY (template_id, probe_id))`)
	_, _ = nocDB.Exec(`ALTER TABLE tenants ADD COLUMN parent_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS image_gallery (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, mime_type TEXT NOT NULL, data BLOB NOT NULL, width INTEGER NOT NULL DEFAULT 0, height INTEGER NOT NULL DEFAULT 0, size_bytes INTEGER NOT NULL DEFAULT 0, compressed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN image_id INTEGER REFERENCES image_gallery(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN width REAL NOT NULL DEFAULT 160`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN height REAL NOT NULL DEFAULT 120`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN show_border INTEGER NOT NULL DEFAULT 1`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN lock_aspect INTEGER NOT NULL DEFAULT 1`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN cable_id INTEGER REFERENCES cables(id) ON DELETE CASCADE`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN lag_id INTEGER REFERENCES lags(id) ON DELETE CASCADE`)
	_, _ = nocDB.Exec(`ALTER TABLE map_nodes ADD COLUMN chart_hours INTEGER NOT NULL DEFAULT 6`)
	_, _ = nocDB.Exec(`ALTER TABLE cables ADD COLUMN alert_on_down INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE cables ADD COLUMN alerted_down INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE cables ADD COLUMN down_since INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`ALTER TABLE links ADD COLUMN alert_on_down INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS terminal_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, device_id INTEGER NOT NULL, device_name TEXT NOT NULL DEFAULT '', device_ip TEXT NOT NULL DEFAULT '', protocol TEXT NOT NULL DEFAULT 'ssh', username TEXT NOT NULL DEFAULT '', started_by TEXT NOT NULL DEFAULT '', started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL DEFAULT 0, file_path TEXT NOT NULL DEFAULT '', size_bytes INTEGER NOT NULL DEFAULT 0, compressed INTEGER NOT NULL DEFAULT 0)`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS manufacturers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, notes TEXT NOT NULL DEFAULT '')`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS device_models (id INTEGER PRIMARY KEY AUTOINCREMENT, manufacturer_id INTEGER NOT NULL REFERENCES manufacturers(id) ON DELETE CASCADE, name TEXT NOT NULL, u_height INTEGER NOT NULL DEFAULT 1, interface_count INTEGER NOT NULL DEFAULT 0, is_chassis INTEGER NOT NULL DEFAULT 0, rack_width TEXT NOT NULL DEFAULT '19', notes TEXT NOT NULL DEFAULT '', UNIQUE(manufacturer_id, name))`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS module_types (id INTEGER PRIMARY KEY AUTOINCREMENT, manufacturer_id INTEGER REFERENCES manufacturers(id) ON DELETE SET NULL, name TEXT NOT NULL, interface_count INTEGER NOT NULL DEFAULT 0, slot_type TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '')`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS device_installed_modules (id INTEGER PRIMARY KEY AUTOINCREMENT, device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE, module_type_id INTEGER NOT NULL REFERENCES module_types(id) ON DELETE CASCADE, slot_label TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '')`)
	_, _ = nocDB.Exec(`ALTER TABLE devices ADD COLUMN model_id INTEGER REFERENCES device_models(id) ON DELETE SET NULL`)
	_, _ = nocDB.Exec(`ALTER TABLE devices ADD COLUMN uptime_s INTEGER NOT NULL DEFAULT 0`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS racks (id INTEGER PRIMARY KEY AUTOINCREMENT, map_id INTEGER REFERENCES maps(id) ON DELETE SET NULL, name TEXT NOT NULL, u_height INTEGER NOT NULL DEFAULT 42, width_inches INTEGER NOT NULL DEFAULT 19, numbering_dir TEXT NOT NULL DEFAULT 'asc', manufacturer_id INTEGER REFERENCES manufacturers(id) ON DELETE SET NULL, model_name TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '')`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS rack_units (id INTEGER PRIMARY KEY AUTOINCREMENT, rack_id INTEGER NOT NULL REFERENCES racks(id) ON DELETE CASCADE, face TEXT NOT NULL DEFAULT 'front', u_start INTEGER NOT NULL, u_height INTEGER NOT NULL DEFAULT 1, device_id INTEGER REFERENCES devices(id) ON DELETE CASCADE, custom_label TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#1e3a8a')`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS ipam_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT 0)`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS ipam_prefixes (id INTEGER PRIMARY KEY AUTOINCREMENT, network_name TEXT NOT NULL DEFAULT 'Default', cidr TEXT NOT NULL UNIQUE, family INTEGER NOT NULL DEFAULT 4, parent_id INTEGER REFERENCES ipam_prefixes(id) ON DELETE SET NULL, description TEXT NOT NULL DEFAULT '', tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL, vlan_id INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL DEFAULT 0)`)
	_, _ = nocDB.Exec(`INSERT OR IGNORE INTO ipam_folders (name, created_at) SELECT DISTINCT network_name, strftime('%s','now') FROM ipam_prefixes WHERE network_name != ''`)
	_, _ = nocDB.Exec(`CREATE TABLE IF NOT EXISTS ipam_addresses (id INTEGER PRIMARY KEY AUTOINCREMENT, prefix_id INTEGER NOT NULL REFERENCES ipam_prefixes(id) ON DELETE CASCADE, ip TEXT NOT NULL, hostname TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'reserved', device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL, created_at INTEGER NOT NULL DEFAULT 0, UNIQUE(prefix_id, ip))`)
	// Migração automática e idempotente: promove links legados para cabos globais mantendo os mesmos IDs (preserva metrics.db)
	_, _ = nocDB.Exec(`INSERT OR IGNORE INTO cables (id, master_device_id, slave_device_id, src_if_index, src_if_name, dst_if_name, link_type, speed_mbps, ddm_enabled, ddm_vendor, rx_bps, tx_bps, rx_dbm, tx_dbm, oper_status, created_at)
		SELECT id, master_device_id, slave_device_id, src_if_index, COALESCE(src_if_name, ''), COALESCE(dst_if_name, ''), link_type, speed_mbps, ddm_enabled, COALESCE(ddm_vendor, 'auto'), rx_bps, tx_bps, rx_dbm, tx_dbm, oper_status, created_at
		FROM links WHERE cable_id IS NULL`)
	_, _ = nocDB.Exec(`UPDATE links SET cable_id = id WHERE cable_id IS NULL`)
	_, _ = nocDB.Exec(`DROP INDEX IF EXISTS idx_map_nodes_unique_dev`)
	_, _ = nocDB.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_map_nodes_unique_dev_layer ON map_nodes(map_id, device_id, COALESCE(layer_id, 0)) WHERE device_id IS NOT NULL`)

	metricsDB, err := openSQLite(metricsPath)
	if err != nil {
		_ = nocDB.Close()
		return nil, fmt.Errorf("erro ao abrir metrics.db: %w", err)
	}
	if _, err := metricsDB.Exec(schemaMetricsSQL); err != nil {
		_ = nocDB.Close()
		_ = metricsDB.Close()
		return nil, fmt.Errorf("erro ao aplicar schema de metrics.db: %w", err)
	}

	store := &Store{
		DataDir: dataDir,
		Noc:     nocDB,
		Metrics: metricsDB,
	}

	if err := store.seedDefaults(); err != nil {
		_ = store.Close()
		return nil, fmt.Errorf("erro ao semear dados iniciais: %w", err)
	}

	return store, nil
}

func openSQLite(path string) (*sql.DB, error) {
	// _busy_timeout evita erros de SQLITE_BUSY sob concorrência do poller + API
	dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)", path)
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	// SQLite WAL permite leituras concorrentes com 1 escritor serializado
	db.SetMaxOpenConns(4)
	db.SetMaxIdleConns(2)
	return db, db.Ping()
}

func (s *Store) Close() error {
	var errNoc, errMet error
	if s.Noc != nil {
		errNoc = s.Noc.Close()
	}
	if s.Metrics != nil {
		errMet = s.Metrics.Close()
	}
	if errNoc != nil {
		return errNoc
	}
	return errMet
}

func copyFileOverwrite(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o640)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	return out.Close()
}

// ReplaceFromBackup fecha os bancos atuais, substitui pelos arquivos do backup e reabre aplicando migrações idempotentes.
func (s *Store) ReplaceFromBackup(nocSrcPath, metricsSrcPath string) error {
	_ = s.Close()

	nocDst := filepath.Join(s.DataDir, "noc.db")
	_ = os.Remove(nocDst + "-wal")
	_ = os.Remove(nocDst + "-shm")
	if err := copyFileOverwrite(nocSrcPath, nocDst); err != nil {
		return fmt.Errorf("erro ao restaurar noc.db: %w", err)
	}

	if metricsSrcPath != "" {
		metDst := filepath.Join(s.DataDir, "metrics.db")
		_ = os.Remove(metDst + "-wal")
		_ = os.Remove(metDst + "-shm")
		if err := copyFileOverwrite(metricsSrcPath, metDst); err != nil {
			return fmt.Errorf("erro ao restaurar metrics.db: %w", err)
		}
	}

	fresh, err := Open(s.DataDir)
	if err != nil {
		return fmt.Errorf("erro ao reabrir banco restaurado: %w", err)
	}
	s.Noc = fresh.Noc
	s.Metrics = fresh.Metrics
	return nil
}

// seedDefaults cria probes básicos e um mapa inicial caso o banco esteja vazio.
func (s *Store) seedDefaults() error {
	defaultProbes := []struct {
		name      string
		probeType string
		cfg       string
		interval  int
	}{
		{"Ping (ICMP)", "icmp", `{"count":3,"timeout_ms":1000}`, 10},
		{"SSH (TCP 22)", "tcp", `{"port":22,"timeout_ms":2000}`, 30},
		{"Winbox (TCP 8291)", "tcp", `{"port":8291,"timeout_ms":2000}`, 30},
		{"HTTP (TCP 80)", "http", `{"port":80,"path":"/","expected_code":200}`, 30},
		{"HTTPS (TCP 443)", "tcp", `{"port":443,"timeout_ms":2000}`, 30},
	}

	for _, p := range defaultProbes {
		_, err := s.Noc.Exec(
			`INSERT OR IGNORE INTO probes (name, probe_type, config_json, interval_s, builtin) VALUES (?, ?, ?, ?, 1)`,
			p.name, p.probeType, p.cfg, p.interval,
		)
		if err != nil {
			return err
		}
	}

	defaultTypes := []struct {
		slug  string
		label string
		shape string
		color string
	}{
		{"router", "Roteador", "rounded", "#38bdf8"},
		{"switch", "Switch", "rounded", "#818cf8"},
		{"olt", "OLT", "hexagon", "#a855f7"},
		{"onu", "ONU / CPE", "circle", "#22c55e"},
		{"server", "Servidor", "rounded", "#f59e0b"},
		{"wireless", "Rádio / AP", "diamond", "#06b6d4"},
	}
	for _, dt := range defaultTypes {
		_, _ = s.Noc.Exec(
			`INSERT OR IGNORE INTO device_types (slug, label, shape, color, icon_image) VALUES (?, ?, ?, ?, '')`,
			dt.slug, dt.label, dt.shape, dt.color,
		)
	}

	defaultTools := []struct {
		name, tType, dTypes, cmd, desc string
	}{
		{"Ping (4x)", "ping", "*", "", "Teste rápido de latência ICMP"},
		{"Traceroute", "traceroute", "*", "", "Rastreamento de rota até o dispositivo"},
		{"MikroTik Resources", "ssh_cmd", "router,switch,wireless", "/system resource print", "CPU, memória e uptime RouterOS"},
		{"MikroTik Interfaces", "ssh_cmd", "router,switch", "/interface print brief", "Lista interfaces e status no RouterOS"},
		{"MikroTik BGP/OSPF", "ssh_cmd", "router", "/routing ospf neighbor print", "Vizinhos OSPF ativos"},
		{"Linux Uptime & RAM", "ssh_cmd", "server", "uptime && free -h", "Carga e memória em servidores Linux"},
		{"Web Admin", "url", "*", "http://{{.IP}}", "Abrir interface web em nova aba"},
	}
	for _, tl := range defaultTools {
		_, _ = s.Noc.Exec(
			`INSERT OR IGNORE INTO device_tools (name, tool_type, device_types, command, description) VALUES (?, ?, ?, ?, ?)`,
			tl.name, tl.tType, tl.dTypes, tl.cmd, tl.desc,
		)
	}

	var mapCount int
	if err := s.Noc.QueryRow(`SELECT COUNT(*) FROM maps`).Scan(&mapCount); err != nil {
		return err
	}
	if mapCount == 0 {
		now := time.Now().Unix()
		_, err := s.Noc.Exec(
			`INSERT INTO maps (name, description, created_at, updated_at) VALUES (?, ?, ?, ?)`,
			"Backbone Principal", "Mapa inicial criado automaticamente", now, now,
		)
		if err != nil {
			return err
		}
	}

	adminUser := strings.TrimSpace(os.Getenv("NOC_ADMIN_USER"))
	if adminUser == "" {
		adminUser = "admin"
	}
	adminPass := os.Getenv("NOC_ADMIN_PASS")
	if adminPass == "" {
		adminPass = os.Getenv("NOC_ADMIN_PASSWORD")
	}

	var userCount int
	if err := s.Noc.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&userCount); err == nil && userCount == 0 {
		if adminPass == "" {
			adminPass = "admin"
		}
		if hash, herr := bcrypt.GenerateFromPassword([]byte(adminPass), bcrypt.DefaultCost); herr == nil {
			_, _ = s.Noc.Exec(
				`INSERT INTO users (username, display_name, password_hash, is_superuser, can_access_vault, active, created_at) VALUES (?, ?, ?, 1, 1, 1, ?)`,
				adminUser, "Administrador", string(hash), time.Now().Unix(),
			)
		}
	} else if adminPass != "" && (os.Getenv("NOC_ADMIN_SYNC") == "1" || strings.EqualFold(os.Getenv("NOC_ADMIN_SYNC"), "true")) {
		if hash, herr := bcrypt.GenerateFromPassword([]byte(adminPass), bcrypt.DefaultCost); herr == nil {
			_, _ = s.Noc.Exec(`UPDATE users SET password_hash = ? WHERE username = ?`, string(hash), adminUser)
		}
	}
	return nil
}
