-- Schema do banco principal de configuração e topologia: noc.db
-- SQLite em modo WAL com foreign keys habilitadas.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

-- ============================================================================
-- 1. DISPOSITIVOS GLOBAIS (Entidade única, reutilizável em N mapas)
-- ============================================================================
CREATE TABLE IF NOT EXISTS devices (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL,
    primary_ip      TEXT NOT NULL,
    device_type     TEXT NOT NULL DEFAULT 'router', -- router, switch, olt, onu, server, cloud, generic
    vendor          TEXT DEFAULT '',
    model           TEXT DEFAULT '',
    serial_number   TEXT DEFAULT '',
    location        TEXT DEFAULT '',
    notes           TEXT DEFAULT '',

    -- Perfil de monitoramento
    snmp_profile_id INTEGER REFERENCES snmp_profiles(id) ON DELETE SET NULL,
    poll_interval_s INTEGER NOT NULL DEFAULT 10,
    enabled         INTEGER NOT NULL DEFAULT 1,
    alert_mode      TEXT NOT NULL DEFAULT 'inherit', -- inherit | custom | disabled

    -- Portas de acesso rápido / ferramentas
    ssh_port        INTEGER NOT NULL DEFAULT 22,
    winbox_port     INTEGER NOT NULL DEFAULT 8291,
    web_port        INTEGER NOT NULL DEFAULT 80,
    web_https       INTEGER NOT NULL DEFAULT 0,

    -- Estado atual consolidado (atualizado em memória/banco pelo Poller)
    status          TEXT NOT NULL DEFAULT 'unknown', -- unknown, up, warning, down
    last_seen_at    INTEGER DEFAULT 0,
    latency_ms      REAL DEFAULT 0,
    packet_loss     REAL DEFAULT 0,
    fail_streak     INTEGER NOT NULL DEFAULT 0,
    alerted_down    INTEGER NOT NULL DEFAULT 0,

    -- Metadados de migração do The Dude (opcional)
    legacy_dude_id  INTEGER,

    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_devices_ip ON devices(primary_ip);
CREATE INDEX IF NOT EXISTS idx_devices_legacy ON devices(legacy_dude_id);

-- ============================================================================
-- 2. COFRE TÉCNICO CRIPTOGRAFADO (Credenciais por dispositivo)
-- ============================================================================
CREATE TABLE IF NOT EXISTS ssh_keys (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL UNIQUE,
    key_enc         BLOB NOT NULL,
    created_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS device_credentials (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id       INTEGER NOT NULL UNIQUE REFERENCES devices(id) ON DELETE CASCADE,
    username        TEXT DEFAULT '',
    password_enc    BLOB, -- Criptografado com AES-256-GCM
    ssh_key_enc     BLOB, -- Chave privada SSH criptografada com AES-256-GCM
    ssh_key_id      INTEGER REFERENCES ssh_keys(id) ON DELETE SET NULL,
    ssh_pass_enc    BLOB, -- Passphrase da chave SSH (se houver)
    enable_pass_enc BLOB, -- Senha enable (Cisco/Huawei/OLT)
    updated_at      INTEGER NOT NULL
);

-- ============================================================================
-- 3. PERFIS SNMP (Suporte completo v1, v2c e v3 com AES/DES)
-- ============================================================================
CREATE TABLE IF NOT EXISTS snmp_profiles (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL UNIQUE,
    version         TEXT NOT NULL DEFAULT 'v2c', -- v1, v2c, v3
    port            INTEGER NOT NULL DEFAULT 161,
    community_enc   BLOB, -- Community v1/v2c criptografada
    v3_username     TEXT DEFAULT '',
    v3_sec_level    TEXT DEFAULT 'authPriv', -- noAuthNoPriv, authNoPriv, authPriv
    v3_auth_proto   TEXT DEFAULT 'SHA',      -- MD5, SHA, SHA256
    v3_auth_pass_enc BLOB,
    v3_priv_proto   TEXT DEFAULT 'AES',      -- DES, AES, AES192, AES256
    v3_priv_pass_enc BLOB,
    timeout_ms      INTEGER NOT NULL DEFAULT 2000,
    retries         INTEGER NOT NULL DEFAULT 2,
    legacy_dude_id  INTEGER
);

-- ============================================================================
-- 4. MAPAS, GRUPOS (Zonas pontilhadas) E NÓS VISUAIS
-- ============================================================================
CREATE TABLE IF NOT EXISTS maps (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL,
    description     TEXT DEFAULT '',
    parent_map_id   INTEGER REFERENCES maps(id) ON DELETE SET NULL,
    viewport_x      REAL NOT NULL DEFAULT 0,
    viewport_y      REAL NOT NULL DEFAULT 0,
    viewport_zoom   REAL NOT NULL DEFAULT 1.0,
    alert_mode      TEXT NOT NULL DEFAULT 'inherit', -- inherit | custom | disabled
    legacy_dude_id  INTEGER,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS map_groups (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    map_id          INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    x               REAL NOT NULL DEFAULT 0,
    y               REAL NOT NULL DEFAULT 0,
    width           REAL NOT NULL DEFAULT 320,
    height          REAL NOT NULL DEFAULT 240,
    color           TEXT NOT NULL DEFAULT '#3b82f6'
);

CREATE TABLE IF NOT EXISTS image_gallery (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    mime_type     TEXT NOT NULL,
    data          BLOB NOT NULL,
    width         INTEGER NOT NULL DEFAULT 0,
    height        INTEGER NOT NULL DEFAULT 0,
    size_bytes    INTEGER NOT NULL DEFAULT 0,
    compressed    INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS map_nodes (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    map_id          INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    node_kind       TEXT NOT NULL DEFAULT 'device', -- device | submap | static | network | hub | image
    device_id       INTEGER REFERENCES devices(id) ON DELETE CASCADE,
    target_map_id   INTEGER REFERENCES maps(id) ON DELETE CASCADE,
    group_id        INTEGER REFERENCES map_groups(id) ON DELETE SET NULL,
    layer_id        INTEGER,
    x               REAL NOT NULL DEFAULT 0,
    y               REAL NOT NULL DEFAULT 0,
    custom_label    TEXT DEFAULT '',
    badge           TEXT DEFAULT '', -- ex: NEW, CORE, BORDA
    device_type     TEXT DEFAULT '',
    vendor          TEXT DEFAULT '',
    model           TEXT DEFAULT '',
    serial_number   TEXT DEFAULT '',
    notes           TEXT DEFAULT '',
    latitude        REAL,
    longitude       REAL,
    image_id        INTEGER REFERENCES image_gallery(id) ON DELETE SET NULL,
    width           REAL NOT NULL DEFAULT 160,
    height          REAL NOT NULL DEFAULT 120,
    show_border     INTEGER NOT NULL DEFAULT 1,
    lock_aspect     INTEGER NOT NULL DEFAULT 1,
    cable_id        INTEGER REFERENCES cables(id) ON DELETE CASCADE,
    lag_id          INTEGER REFERENCES lags(id) ON DELETE CASCADE,
    chart_hours     INTEGER NOT NULL DEFAULT 6
);

CREATE INDEX IF NOT EXISTS idx_map_nodes_map ON map_nodes(map_id);
CREATE INDEX IF NOT EXISTS idx_map_nodes_device ON map_nodes(device_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_map_nodes_unique_dev_layer ON map_nodes(map_id, device_id, COALESCE(layer_id, 0)) WHERE device_id IS NOT NULL;

-- ============================================================================
-- 5. LINKS / CONEXÕES (Múltiplos cabos paralelos + Curvas Bezier + DDM Óptico)
-- ============================================================================
CREATE TABLE IF NOT EXISTS lags (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    map_id           INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    name             TEXT NOT NULL,
    color            TEXT NOT NULL DEFAULT '#a855f7',
    master_device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
    if_index         INTEGER NOT NULL DEFAULT 0,
    if_name          TEXT NOT NULL DEFAULT '',
    rx_bps           REAL NOT NULL DEFAULT 0,
    tx_bps           REAL NOT NULL DEFAULT 0,
    created_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cables (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    master_device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
    slave_device_id  INTEGER REFERENCES devices(id) ON DELETE SET NULL,
    src_if_index     INTEGER DEFAULT 0,
    src_if_name      TEXT DEFAULT '',
    dst_if_index     INTEGER DEFAULT 0,
    dst_if_name      TEXT DEFAULT '',
    link_type        TEXT NOT NULL DEFAULT 'fiber',
    speed_mbps       INTEGER NOT NULL DEFAULT 1000,
    ddm_enabled      INTEGER NOT NULL DEFAULT 0,
    ddm_vendor       TEXT DEFAULT 'auto',
    dst_ddm_enabled  INTEGER NOT NULL DEFAULT 0,
    dst_ddm_vendor   TEXT DEFAULT 'auto',
    rx_bps           REAL NOT NULL DEFAULT 0,
    tx_bps           REAL NOT NULL DEFAULT 0,
    rx_dbm           REAL,
    tx_dbm           REAL,
    dst_rx_dbm       REAL,
    dst_tx_dbm       REAL,
    oper_status      TEXT NOT NULL DEFAULT 'unknown',
    created_at       INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cables_master ON cables(master_device_id);
CREATE INDEX IF NOT EXISTS idx_cables_slave ON cables(slave_device_id);

CREATE TABLE IF NOT EXISTS links (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    map_id          INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    cable_id        INTEGER REFERENCES cables(id) ON DELETE SET NULL,
    lag_id          INTEGER REFERENCES lags(id) ON DELETE SET NULL,
    src_node_id     INTEGER NOT NULL REFERENCES map_nodes(id) ON DELETE CASCADE,
    dst_node_id     INTEGER NOT NULL REFERENCES map_nodes(id) ON DELETE CASCADE,

    -- Qual dispositivo e interface SNMP/SSH fornece as métricas deste cabo
    master_device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
    src_if_index     INTEGER DEFAULT 0,
    src_if_name      TEXT DEFAULT '',
    src_if_label     TEXT DEFAULT '',
    dst_if_index     INTEGER DEFAULT 0,
    dst_if_name      TEXT DEFAULT '',
    dst_if_label     TEXT DEFAULT '',

    -- Geometria visual (sem gambiarras!)
    curve_offset    REAL NOT NULL DEFAULT 0, -- 0 = reto; +/- N = curvatura Bezier suave
    link_type       TEXT NOT NULL DEFAULT 'fiber', -- fiber, utp, wireless, lag
    speed_mbps      INTEGER NOT NULL DEFAULT 1000, -- 1000 = 1G, 10000 = 10G, 40000 = 40G

    -- Coleta de Sinal Óptico (SFP DDM/DOM)
    ddm_enabled     INTEGER NOT NULL DEFAULT 0,
    ddm_vendor      TEXT DEFAULT 'auto', -- auto, mikrotik, huawei, cisco, datacom, zte

    -- Estado em tempo real (última leitura)
    rx_bps          REAL NOT NULL DEFAULT 0,
    tx_bps          REAL NOT NULL DEFAULT 0,
    rx_dbm          REAL,
    tx_dbm          REAL,
    oper_status     TEXT NOT NULL DEFAULT 'unknown',

    legacy_dude_id  INTEGER,
    created_at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_links_map ON links(map_id);

-- ============================================================================
-- 6. PROBES E SERVIÇOS MONITORADOS
-- ============================================================================
CREATE TABLE IF NOT EXISTS probes (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL UNIQUE,
    probe_type      TEXT NOT NULL, -- icmp, tcp, http, snmp_oid, ssh_cmd
    config_json     TEXT NOT NULL DEFAULT '{}', -- porta, OID, regex, timeout, threshold
    interval_s      INTEGER NOT NULL DEFAULT 15,
    builtin         INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS device_probes (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id       INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    probe_id        INTEGER NOT NULL REFERENCES probes(id) ON DELETE CASCADE,
    enabled         INTEGER NOT NULL DEFAULT 1,
    status          TEXT NOT NULL DEFAULT 'unknown', -- up, down, unknown
    last_value      TEXT DEFAULT '',
    last_error      TEXT DEFAULT '',
    fail_streak     INTEGER NOT NULL DEFAULT 0,
    last_check_at   INTEGER DEFAULT 0,
    UNIQUE(device_id, probe_id)
);

CREATE TABLE IF NOT EXISTS service_templates (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL UNIQUE,
    description  TEXT NOT NULL DEFAULT '',
    device_type  TEXT NOT NULL DEFAULT '',
    vendor_match TEXT NOT NULL DEFAULT '',
    model_match  TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS service_template_probes (
    template_id    INTEGER NOT NULL REFERENCES service_templates(id) ON DELETE CASCADE,
    probe_id       INTEGER NOT NULL REFERENCES probes(id) ON DELETE CASCADE,
    interval_s     INTEGER NOT NULL DEFAULT 0,
    fail_threshold INTEGER NOT NULL DEFAULT 3,
    PRIMARY KEY (template_id, probe_id)
);

-- ============================================================================
-- 7. REGRAS DE ALARME & WEBHOOKS HTTP (Telegram, Discord, etc.)
-- ============================================================================
CREATE TABLE IF NOT EXISTS notification_channels (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL,
    channel_type    TEXT NOT NULL DEFAULT 'webhook', -- webhook, telegram
    url_enc         BLOB NOT NULL, -- URL / Bot Token criptografados
    method          TEXT NOT NULL DEFAULT 'POST',
    headers_json    TEXT NOT NULL DEFAULT '{}',
    body_template   TEXT NOT NULL DEFAULT '{"device":"{{.DeviceName}}","ip":"{{.DeviceIP}}","status":"{{.Status}}","message":"{{.Message}}"}',
    enabled         INTEGER NOT NULL DEFAULT 1,
    is_global       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS map_alert_channels (
    map_id      INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    channel_id  INTEGER NOT NULL REFERENCES notification_channels(id) ON DELETE CASCADE,
    PRIMARY KEY (map_id, channel_id)
);

CREATE TABLE IF NOT EXISTS device_alert_channels (
    device_id   INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    channel_id  INTEGER NOT NULL REFERENCES notification_channels(id) ON DELETE CASCADE,
    PRIMARY KEY (device_id, channel_id)
);

CREATE TABLE IF NOT EXISTS alert_rules (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL,
    channel_id      INTEGER NOT NULL REFERENCES notification_channels(id) ON DELETE CASCADE,
    min_fail_streak INTEGER NOT NULL DEFAULT 3, -- Evita falso positivo em 1 pacote perdido
    notify_recovery INTEGER NOT NULL DEFAULT 1, -- Notificar quando voltar (UP)
    enabled         INTEGER NOT NULL DEFAULT 1
);

-- ============================================================================
-- 8. NOTAS RELACIONAIS (Polimórfico: device, service, probe, link, map)
-- ============================================================================
CREATE TABLE IF NOT EXISTS notes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL, -- device | service | probe | link | map
    entity_id   INTEGER NOT NULL,
    content     TEXT NOT NULL,
    created_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notes_entity ON notes(entity_type, entity_id);

-- ============================================================================
-- 9. CONFIGURAÇÕES GLOBAIS DO SISTEMA
-- ============================================================================
CREATE TABLE IF NOT EXISTS global_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- ============================================================================
-- 10. TIPOS DE DISPOSITIVOS CUSTOMIZÁVEIS E ÍCONES
-- ============================================================================
CREATE TABLE IF NOT EXISTS device_types (
    slug       TEXT PRIMARY KEY,
    label      TEXT NOT NULL,
    shape      TEXT NOT NULL DEFAULT 'rounded', -- rounded, circle, hexagon, diamond
    color      TEXT NOT NULL DEFAULT '#38bdf8',
    icon_image TEXT NOT NULL DEFAULT ''
);

-- ============================================================================
-- 11. TENANTS E CAMADAS DE MAPA
-- ============================================================================
CREATE TABLE IF NOT EXISTS tenants (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL UNIQUE,
    description TEXT DEFAULT '',
    color       TEXT NOT NULL DEFAULT '#38bdf8',
    parent_id   INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
    created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS map_layers (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    map_id     INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    visible    INTEGER NOT NULL DEFAULT 1
);

-- ============================================================================
-- 12. TOOLS & TEMPLATES PERSONALIZADOS POR TIPO DE DISPOSITIVO
-- ============================================================================
CREATE TABLE IF NOT EXISTS device_tools (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL UNIQUE,
    tool_type    TEXT NOT NULL DEFAULT 'ssh_cmd', -- ssh_cmd | url | ping | traceroute
    device_types TEXT NOT NULL DEFAULT '*', -- '*' ou slugs separados por vírgula
    command      TEXT NOT NULL DEFAULT '',
    description  TEXT DEFAULT ''
);

-- ============================================================================
-- 13. USUÁRIOS E CONTROLE DE ACESSO POR TENANT (RBAC)
-- ============================================================================
CREATE TABLE IF NOT EXISTS users (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    username         TEXT NOT NULL UNIQUE,
    display_name     TEXT NOT NULL DEFAULT '',
    password_hash    TEXT NOT NULL,
    is_superuser     INTEGER NOT NULL DEFAULT 0,
    can_access_vault INTEGER NOT NULL DEFAULT 0,
    active           INTEGER NOT NULL DEFAULT 1,
    created_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_tenant_permissions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id    INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    access_level TEXT NOT NULL DEFAULT 'read', -- read | write
    UNIQUE(user_id, tenant_id)
);
