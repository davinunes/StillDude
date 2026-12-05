---
name: stilldude_guidelines
description: Diretrizes mandatórias de arquitetura, ambiente de build remoto, identidade visual StillDude, segurança e padrões de desenvolvimento para qualquer agente trabalhando neste repositório.
---

# StillDude — Diretrizes Mandatórias para Agentes

Estas regras são **obrigatórias** para qualquer agente de código (Antigravity, Claude Code, OpenCode, Cline, Cursor, etc.) que atuar neste repositório.

## 1. Ambiente de Desenvolvimento vs. Compilação (CRÍTICO)
- **Desenvolvimento local (Windows)**: editamos **somente o código-fonte** localmente.
- **NÃO execute compiladores locais** (`go`, `npm`, `tsc`, `vite`, `maven`, `php`, etc.) no Windows, a menos que o usuário peça explicitamente no chat.
- **Compilação e testes reais**: acontecem no servidor/VM remoto Linux via Docker (`docker compose build` e `docker compose up -d` em `/opt/noc-server/`).
- **Idioma**: toda comunicação, planos de implementação, comentários novos relevantes e textos da UI devem ser em **Português (Brasil)**.

## 2. Estrutura do Repositório
- `noc-server/backend/`: API REST/WebSocket e Poller em Go.
  - `cmd/noc-server/main.go`: entrypoint com `go:embed` do frontend (`webdist`).
  - `internal/db/schema_noc.sql` e `internal/db/store.go`: schema e migrações idempotentes (`ALTER TABLE` / `CREATE INDEX IF NOT EXISTS`).
  - `internal/models/types.go`: structs de domínio JSON/SQL.
  - `internal/api/server.go` e `ssh_ws.go`: handlers HTTP (`chi`) e terminal SSH WebSocket.
  - `internal/poller/`: coleta assíncrona ICMP/TCP/SNMP/DDM, compactação de métricas e alertas anti-flapping.
  - `internal/importer/`: decodificador M2 (`m2.go`) e importador de `dude.db` (`dude_importer.go`).
  - `internal/vault/cipher.go`: criptografia `AES-256-GCM`.
- `noc-server/frontend/src/`: SPA em React + TypeScript.
- `identidade visual/`: especificação oficial da marca (`identidade.md`, `Logo.png`, `Icone.png`).
- `docs/WIKI_FAQ.md`: documentação funcional e FAQ do sistema.

## 3. Regras de Identidade Visual (StillDude)
Consulte sempre `identidade visual/identidade.md` antes de criar ou alterar interfaces:
- **Produto**: **StillDude** (`NOC Topology`).
- **Tokens centralizados**: use `THEMES` em `noc-server/frontend/src/theme.ts` e CSS variables (`--noc-bg`, `--noc-header`, `--noc-panel`, `--noc-input`, `--noc-border`, `--noc-text`, `--noc-muted`). Evite cores hardcoded isoladas e **preserve sempre o Modo Claro**.
- **Semântica estrita de cores**:
  - **Verde** (`#22c55e`): operacional / UP.
  - **Âmbar** (`#f59e0b`): atenção / degradação.
  - **Vermelho** (`#ef4444`): indisponibilidade / DOWN.
  - **Violeta/Roxo** (`#762BEB`, `#A855F7`): identidade da plataforma e **LACP/LAG** — **nunca** use roxo para representar indisponibilidade.
- **Logo**: não use rostos, mascotes ou setas externas. Mantenha o símbolo da esfera tecnológica com as duas meias-luas (`StillDudeLogo.tsx` / `public/favicon.svg`).

## 4. Segurança e Banco de Dados
- **Nunca** commite chaves privadas (`*.priv`, `id_rsa*`), tokens reais, senhas reais ou arquivos `.db`.
- Qualquer nova credencial, token ou URL sensível deve ser criptografada com `s.cipher.Encrypt(...)` antes de ir para o SQLite.
- Mantenha migrações em `store.go` **idempotentes** para não quebrar bancos `noc.db` já existentes em produção.
- Preserve compatibilidade total com a importação de `dude.db`.

## 5. Qualidade e Escopo
- Mantenha a arquitetura enxuta (binário único + SQLite WAL). Não introduza dependências pesadas (Redis, Postgres, filas externas) sem aprovação explícita.
- Reutilize helpers existentes (`dialDeviceSNMP`, `buildDeviceSSHConfig`, `SearchSelect`, `NotesBox`).
- Após alterações, sincronize os arquivos modificados para a VM de build, valide `/api/health` e só então faça commit/push se solicitado.
