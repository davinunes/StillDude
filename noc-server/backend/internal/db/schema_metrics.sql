-- Schema do banco dedicado de séries temporais e quedas: metrics.db
-- Separado de noc.db para manter backups de topologia leves e permitir
-- compactação/retenção automática estilo RRD (Raw 48h -> 10m -> 2h -> 1d).

PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

-- ============================================================================
-- 1. MÉTRICAS DE TRÁFEGO E PROBES (Compactação Hierárquica)
-- source_type: 'link_rx', 'link_tx', 'link_rx_dbm', 'link_tx_dbm', 'device_rtt', 'probe_val'
-- ============================================================================

-- Alta definição (Raw 5s/10s) - Retenção padrão: 48 horas
CREATE TABLE IF NOT EXISTS metrics_raw (
    source_type TEXT NOT NULL,
    source_id   INTEGER NOT NULL,
    ts          INTEGER NOT NULL, -- Unix timestamp em segundos
    val         REAL NOT NULL,
    PRIMARY KEY (source_type, source_id, ts)
) WITHOUT ROWID;

-- Agregação 10 minutos - Retenção padrão: 30 dias
CREATE TABLE IF NOT EXISTS metrics_10m (
    source_type TEXT NOT NULL,
    source_id   INTEGER NOT NULL,
    ts          INTEGER NOT NULL,
    val_avg     REAL NOT NULL,
    val_min     REAL NOT NULL,
    val_max     REAL NOT NULL,
    PRIMARY KEY (source_type, source_id, ts)
) WITHOUT ROWID;

-- Agregação 2 horas - Retenção padrão: 180 dias
CREATE TABLE IF NOT EXISTS metrics_2h (
    source_type TEXT NOT NULL,
    source_id   INTEGER NOT NULL,
    ts          INTEGER NOT NULL,
    val_avg     REAL NOT NULL,
    val_min     REAL NOT NULL,
    val_max     REAL NOT NULL,
    PRIMARY KEY (source_type, source_id, ts)
) WITHOUT ROWID;

-- Agregação 1 dia - Retenção longa: 5 anos+
CREATE TABLE IF NOT EXISTS metrics_1d (
    source_type TEXT NOT NULL,
    source_id   INTEGER NOT NULL,
    ts          INTEGER NOT NULL,
    val_avg     REAL NOT NULL,
    val_min     REAL NOT NULL,
    val_max     REAL NOT NULL,
    PRIMARY KEY (source_type, source_id, ts)
) WITHOUT ROWID;

-- ============================================================================
-- 2. HISTÓRICO DE QUEDAS (OUTAGES)
-- ============================================================================
CREATE TABLE IF NOT EXISTS outages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id   INTEGER NOT NULL,
    probe_id    INTEGER NOT NULL DEFAULT 0,
    started_at  INTEGER NOT NULL,
    ended_at    INTEGER DEFAULT 0, -- 0 = ainda fora do ar
    duration_s  INTEGER DEFAULT 0,
    reason      TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_outages_device_time ON outages(device_id, started_at DESC);
