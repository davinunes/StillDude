# Walkthrough - Etapa 2: Importador `dude.db` (Parser M2) & Mapa Interativo

- **Data:** 2026-12-04
- **Escopo:** Decodificação do formato binário Nova M2 do The Dude, importador para `noc.db` sem clonagem de dispositivos, e interatividade inicial no canvas (pan, zoom e drag-and-drop de nós).

---

## O que foi entregue

### 1. Parser Binário Nova `M2` ([m2.go](file:///e:/DEV/mikrotik/noc-server/backend/internal/importer/m2.go))
- Decodifica todos os tipos M2 usados pelo The Dude (`bool`, `u8`, `u32`, `u64`, `addr6`, `str8`, `str16`, `raw8`, `raw16`, e arrays `arr_u32`, `arr_addr6`, `arr_str`, `arr_raw`).
- Validado previamente em Python contra os **3.481 objetos** reais de `bkp-dude-29-05-2025` (`dude.db`) com 0 erros.

### 2. Importador `dude.db` ([dude_importer.go](file:///e:/DEV/mikrotik/noc-server/backend/internal/importer/dude_importer.go))
- Importa **Perfis SNMP** (Type 58), criptografando a `community` no cofre AES-256-GCM.
- Importa **Dispositivos** (Type 15) deduplicando automaticamente por `primary_ip`, evitando clones entre mapas, e migrando usuário/senha para `device_credentials`.
- Importa **Mapas** (Type 10) e **Nós** (Type 74 -> `itemType=15`) com suas coordenadas `(x, y)`.
- Importa **Links** (Type 74 `itemType=31` + objeto Type 31), extraindo interface (`src_if_name`), velocidade (`speed_mbps`) e calculando `curve_offset` automático para múltiplos cabos paralelos.

### 3. API e Frontend Interativo ([server.go](file:///e:/DEV/mikrotik/noc-server/backend/internal/api/server.go), [App.tsx](file:///e:/DEV/mikrotik/noc-server/frontend/src/App.tsx))
- Endpoint `POST /api/import/dude` (via upload `multipart/form-data` ou `path` local).
- Canvas SVG com **Pan** (arrastar o fundo), **Zoom** (scroll do mouse), **Arrastar Nós** com persistência automática (`PATCH /api/nodes/{id}/position`), **Cards centrais** nos cabos e botão **Importar dude.db** no topo.
- Compilado e implantado na VM `192.168.4.3:8080`.
