# StillDude — Instruções do Repositório para Agentes (Claude / OpenCode / Cline)

Antes de qualquer alteração neste projeto, **leia obrigatoriamente**:
1. `.agents/skills/stilldude_guidelines/SKILL.md` (regras de ambiente remoto, arquitetura, segurança e build).
2. `identidade visual/identidade.md` (design system, paleta semântica e diretrizes visuais).

Resumo rápido:
- Editamos código localmente no Windows; **não rode compiladores (`go`, `npm`, `tsc`) localmente** a menos que seja pedido no chat.
- Builds e testes rodam na VM Docker (`/opt/noc-server/`).
- Responda e documente em **Português (Brasil)**.
