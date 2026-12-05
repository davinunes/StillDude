# Walkthrough - Etapa 1: Fundação do Projeto `noc-server`

- **Data:** 2026-12-04
- **Escopo:** Estrutura base do projeto, modelagem SQLite dual (`noc.db` + `metrics.db`), cofre criptográfico AES-256-GCM, API REST inicial, Frontend Dark NOC e empacotamento Alpine Linux.

---

## Arquivos Criados

### Backend (Go 1.23)
- `noc-server/backend/go.mod`: Dependências mínimas (`chi/v5` e `modernc.org/sqlite` Pure Go sem CGO).
- `noc-server/backend/internal/db/schema_noc.sql`: Tabelas de `devices` (globais), `device_credentials` (cofre), `snmp_profiles` (v1/v2c/v3 AES), `maps`, `map_groups`, `map_nodes`, `links` (com `curve_offset` e `ddm_enabled`), `probes`, `device_probes`, `notification_channels` e `alert_rules`.
- `noc-server/backend/internal/db/schema_metrics.sql`: Tabelas `metrics_raw`, `metrics_10m`, `metrics_2h`, `metrics_1d` (`WITHOUT ROWID`) e `outages`.
- `noc-server/backend/internal/db/store.go`: Abertura em modo WAL, aplicação automática dos schemas via `embed` e seed de probes básicos + mapa inicial.
- `noc-server/backend/internal/vault/cipher.go`: Criptografia autenticada AES-256-GCM para credenciais e tokens.
- `noc-server/backend/internal/models/types.go`: Structs de domínio e `MapTopology`.
- `noc-server/backend/internal/api/server.go`: Endpoints `/api/health`, `/api/maps`, `/api/maps/{id}/topology`, `/api/devices`, `/api/maps/{id}/nodes`, `/api/nodes/{id}/position`, `/api/maps/{id}/links`.
- `noc-server/backend/cmd/noc-server/main.go`: Servidor HTTP com frontend embutido via `go:embed` e graceful shutdown.

### Frontend (React + TypeScript + Vite)
- `noc-server/frontend/package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`
- `noc-server/frontend/src/App.tsx`: Base da interface Dark NOC com grid pontilhado, seletor de mapas e renderizador SVG com suporte a grupos pontilhados, nós circulares por status e curvas Bezier suaves.

### Deploy (Alpine Linux)
- `noc-server/Dockerfile`: Build multi-stage gerando imagem final `alpine:3.20` contendo apenas o binário estático `noc-server`.
- `noc-server/docker-compose.yml`: Configuração pronta para subir em servidor remoto com volume `/data` e `cap_add: NET_RAW`.
