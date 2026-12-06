# Plano Estratégico: Plataforma NOC Leve Sucessora do The Dude

- **Data:** 2026-12-04
- **Status:** Planejamento Estratégico (Pré-Execução)
- **Alvo de Implantação:** Container Alpine Linux / Mini Linux (leve, baixo consumo de RAM e CPU)

---

## 1. Visão e Objetivos

Construir uma aplicação moderna, leve e autônoma que preserve a agilidade visual e operacional do **MikroTik The Dude**, porém eliminando suas limitações históricas (descontinuação, dependência do RouterOS, contadores SNMP de 32 bits, clonagem de dispositivos entre mapas, links sem curvas e falta de cofre técnico).

### Por que esta abordagem em vez de patchear um CHR?
- Um CHR modificado ainda fica preso a um binário C++ 32-bit de 2012, sem AES no SNMPv3, sem curvas nos cabos, sem dispositivos compartilhados entre mapas e dependente de atualizações que podem quebrar qualquer patch.
- Uma aplicação própria em **binário único estático + Alpine Linux** ocupa ~30–50 MB de imagem, consome pouca RAM, roda em qualquer VPS/Docker/Proxmox e nos dá controle total para evoluir.

---

## 2. Stack Tecnológica Recomendada (Foco em Leveza)

| Camada | Tecnologia | Justificativa |
| :--- | :--- | :--- |
| **Backend & Poller** | **Go (Golang)** | Compila em um **único binário nativo estático** (~15–20 MB), ideal para Alpine Linux (`scratch` ou `alpine:3.20`). Goroutines permitem milhares de probes ICMP/SNMP/SSH simultâneos consumindo ~30–80 MB de RAM. |
| **Banco de Dados** | **SQLite Dual (`noc.db` + `metrics.db`) em modo WAL** | Separação limpa: `noc.db` guarda topologia, dispositivos e cofre (backup leve e instantâneo); `metrics.db` guarda séries temporais e quedas com retenção/compactação estilo RRD. |
| **Frontend Web (NOC)** | **React + TypeScript + Vite** (embutido no binário Go via `embed.FS`) | Interface única servida pelo próprio binário na porta HTTP/HTTPS. Canvas/SVG interativo com zoom/pan suave a 60 FPS (inspirado no layout Dark NOC). |
| **Tempo Real** | **WebSockets / SSE** | Atualização instantânea de status, tráfego `↓Rx ↑Tx`, potência óptica (dBm) e alertas no mapa sem precisar recarregar a página. |

---

## 3. Requisitos Funcionais & Melhorias Sobre o The Dude

### 3.1 Dispositivos Globais vs. Instâncias em Mapas (Fim da Clonagem)
- **No Dude antigo:** O dispositivo pertencia a um único mapa. Para aparecer em outro mapa, era preciso clonar ou criar um link fantasma.
- **No Novo Sistema:**
  - **`Device` (Entidade Global Única):** Armazena IP/DNS, tipo (Router, Switch, OLT, Servidor, ONU, Nuvem), perfil SNMP, probes, e o **Cofre Técnico**.
  - **`MapNode` (Referência Visual):** Cada mapa apenas posiciona `(device_id, x, y, custom_label)`. Um mesmo roteador de borda pode aparecer no *Mapa Backbone*, no *Mapa POP Central* e no *Mapa Clientes*, compartilhando o mesmo status, histórico e gráficos.

### 3.2 Cofre Técnico por Dispositivo
Cada `Device` suporta metadados completos e criptografados (AES-GCM no backend):
- Usuário, senha e chave privada SSH (para acesso rápido e automações).
- Portas customizadas (Winbox, SSH, HTTP/HTTPS, API RouterOS).
- Notas técnicas, modelo/fabricante, número de série e localização física.

### 3.3 Topologia Visual Moderna (Inspirada nas Referências)
- **Tema Dark NOC** com grid pontilhado sutil e ícones vetoriais limpos com anel de status (Verde = UP, Vermelho = DOWN, Laranja = Alerta, Azul = Link/ONU).
- **Grupos/Zonas no Mapa (`MapGroup`):** Contêineres pontilhados redimensionáveis com título (ex: `📍 CENTRAL`, `📍 Servidores (VMs)`), facilitando organizar POPs inteiros dentro de um mesmo mapa.
- **Múltiplos Cabos & Curvas Suaves (Bezier):**
  - Suporte nativo a **N conexões simultâneas** entre os mesmos dois dispositivos (ex: dois links LACP `Te0/0/1` e `Te0/0/0`), cada um com `curve_offset` automático ou ajustável pelo mouse (zero gambiarras com nós estáticos).
  - **Etiquetas nas pontas** (nome da interface de origem e destino) e **Card Central** exibindo:
    - Taxa em tempo real (`↓51M ↑697M`), capacidade da porta e % de uso (`10G · 7%`).
    - **Leitura Óptica SFP/DDM** direta no cabo (`Rx -2.5 dBm / Tx -3.7 dBm`), inclusive múltiplos pares para interfaces agregadas (LAG/Eth-Trunk).

### 3.4 Motor de Coleta SNMP (64-bit Nativo) & SSH
- **SNMP v1 / v2c / v3 (MD5/SHA + DES/AES):**
  - Uso **automático** da `ifXTable` (`1.3.6.1.2.1.31.1.1.1.6` `ifHCInOctets` e `.10` `ifHCOutOctets` — **Counter64**) para eliminar de vez o rollover de 3G/7G em links de 10G, 40G e 100G, com fallback automático para `ifTable` apenas em dispositivos legados.
  - Coleta de `ifHighSpeed`, `ifOperStatus`, `ifAlias` e OIDs ópticos (Huawei, MikroTik, Cisco, Juniper, Datacom, Fiberhome, ZTE, VSOL).
- **Coleta via SSH:** Execução agendada ou sob demanda de comandos em equipamentos sem suporte SNMP completo (ex: OLTs ou servidores Linux).

### 3.5 Probes, Alarmes e Integrações HTTP
- **Probes nativos:** ICMP Ping (RTT/Perda), TCP Port Check, HTTP/HTTPS Check, SNMP OID Threshold, SSH Check.
- **Motor de Notificações (Webhooks):**
  - Envio de alertas configuráveis via **HTTP POST/GET (JSON/Template)** para **Telegram Bot**, Discord, Slack, WhatsApp API ou sistemas externos (IXC, Zabbix, etc.).
  - Controle de *flap/hysteresis* (ex: só alertar após N falhas seguidas) e notificação de recuperação (`UP` novamente).
- *(Fora de escopo propositalmente: servidor Syslog, mantendo o sistema leve.)*

### 3.6 Menu de Contexto & Ferramentas Operacionais
Botão direito no dispositivo ou no link:
- **SSH:** Abrir **Terminal Web SSH** integrado no navegador (`xterm.js` via WebSocket, usando credenciais do cofre) **ou** disparar cliente local (`ssh://` / PuTTY).
- **Winbox:** Disparar protocolo local (`winbox://`) **ou** abrir **Winbox v4 no navegador** via sidecar container opcional (KasmVNC/noVNC passando IP/porta/credenciais sob demanda).
- Ações rápidas: **Ping em tempo real**, **Traceroute**, **SNMP Walk / Descoberta de Interfaces**, **Abrir Web UI**.

### 3.7 Importador Direto de `dude.db`
Ferramenta de migração capaz de ler um arquivo `dude.db` (SQLite) original:
- Decodificar os BLOBs Nova da tabela `objs` (`Device`, `Network`, `Link`, `Snmp Profile`, `Probe`).
- Deduplicar dispositivos clonados em múltiplos mapas durante a importação.
- Opcionalmente importar histórico de `outages` e séries temporais de `chart_values_*`.

---

## 4. Roadmap de Execução em Etapas

### Etapa 1: Fundação, Modelo de Dados e Container Alpine
- Criar estrutura do projeto (Backend Go + Frontend React/TS).
- Definir schema SQLite (`devices`, `credentials`, `maps`, `map_nodes`, `map_groups`, `links`, `probes`, `alerts`, `metrics`).
- Configurar `Dockerfile` multi-stage gerando imagem Alpine mínima.

### Etapa 2: Importador / Parser do `dude.db`
- Transformar o conhecimento da nossa engenharia reversa em um parser completo de BLOBs Nova.
- Validar a extração completa contra o banco real `bkp-dude-29-05-2025` (dispositivos, mapas, links e IPs).

### Etapa 3: Motor de Coleta (SNMP 64-bit, ICMP, TCP, SSH) & Séries Temporais
- Implementar poller assíncrono de alta performance.
- Implementar coleta automática `ifHCInOctets` / `ifHCOutOctets` (64 bits) e perfis ópticos DDM.
- Implementar gravação eficiente de histórico e downsampling (raw → 10min → 2h → 1d) + gráficos com zoom.

### Etapa 4: Canvas Interativo de Topologia (Frontend Dark NOC)
- Renderizador SVG/Canvas com zoom/pan, grid pontilhado, nós circulares com status ao vivo.
- Grupos pontilhados redimensionáveis (`MapGroup`).
- Múltiplos cabos com **curvas Bezier suaves**, etiquetas nas pontas e card central (tráfego + dBm).
- Painel lateral de propriedades + Cofre Técnico do Device.

### Etapa 5: Probes, Alertas HTTP (Telegram) e Ferramentas de Contexto
- Motor de regras de alarme com templates HTTP/Webhook.
- Menu de contexto com Ping, Traceroute, SNMP Walk e Terminal SSH integrado no navegador.

### Etapa 6: Empacotamento Final & Testes de Carga
- Testes de estresse (500+ dispositivos, 1.000+ links em 5s de polling em Alpine Linux).
- Build final da imagem Docker pronta para produção.

### Etapa 7: Serviços (Probes), Anti-Flapping, Chaves SSH Globais & UX de Links
- **Probes / Serviços (`probes` + `device_probes`):** ICMP, TCP, HTTP, SNMP OID com regra **anti-flapping** (`min_fail_streak = 3` falhas consecutivas antes de disparar alerta Telegram/Webhook).
- **Cofre Reutilizável de Chaves SSH (`ssh_keys`):** cadastro global e seleção rápida nos dispositivos.
- **UX de Conexão:** linha elástica presa ao ponteiro do mouse ao clicar em *Conectar Cabo* / *Agregar Link*, e **Links Agregados (LAGs)** com destaque visual (anel/cor) e soma de tráfego.
- **Minigráfico (Sparkline):** janela ampliada com visão das últimas **6 horas**.

### Etapa 8: Tipos de Dispositivo, Repositório de Imagens, Tools & Configurações Globais
- **Repositório de Imagens (`/data/assets`):** upload e galeria de ícones/imagens (PNG/SVG/JPG) estilo The Dude + ícones SVG nativos.
- **Tipos de Dispositivos Customizáveis:** shape, cor, tamanho, imagem e **Templates de Serviços/Tools/Functions** exibidos conforme o tipo do equipamento.
- **Menu de Configurações Globais:** intervalos padrão, retenção, anti-flapping global, backup/restore do banco, chaves, **modo de exibição de LAGs** (cabos individuais com anel vs linha única múltipla com filhos no popup) e **aparência dos links** (padrão vs animado com mapa de calor por % de ocupação da banda).
- **Fechamento completo do Importador `dude.db`** + criação 100% do zero sem depender do Dude.

### Etapa 9: Pós-Dude (Sidebar Retrátil, Tenants, Camadas & Enriquecimento)
- **Sidebar Retrátil:** navegação inspirada no The Dude (árvore de Mapas, Devices, Probes, Gráficos) sem poluir a tela.
- **Tenants:** agrupamento de mapas por cliente/operação, mantendo suporte a conexões inter-tenants.
- **Camadas (Layers) & Dependência Pai/Filho:** separação de camada física/lógica e supressão inteligente de alertas quando o dispositivo pai cair.
- **Enriquecimento de Cadastros:** rodada dedicada para detalhar atributos técnicos de cada elemento (Device, Link, Rede, Nuvem, Zona).

### Etapa 10: Gestão de Usuários (RBAC por Tenant) & Alerta Sonoro
- **Autenticação & Gestão de Usuários:** tela de login, sessão segura (JWT/Cookie HttpOnly), hash de senhas (`bcrypt`/`argon2`) e cadastro de usuários.
- **RBAC por Tenant & Superuser:**
  - Perfil **Superuser**: acesso total administrativo, configurações globais, usuários e todos os tenants.
  - Permissões granulares por **Tenant**: controle de **visibilidade** (quais tenants/mapas o usuário enxerga) e nível de acesso (**Leitura** vs **Leitura e Escrita**).
- **Alerta Sonoro:** notificações sonoras configuráveis no painel (Web Audio API / arquivos de áudio por severidade) quando dispositivos ou links entrarem em falha (`down`) ou recuperarem, com opção de mudo rápido na barra superior.

### Etapa 11: Assistente Inteligente de Importação (`dude.db`)
- **Pré-análise & Modal Largo:** em vez de importar tudo automaticamente, pré-analisa o arquivo `dude.db` e abre um assistente largo para configurar o que importar.
- **Seleção Granular:** escolha de quais submapas importar; opção de usar ou não o IP primário como critério de deduplicação de dispositivos; toggles individuais para importar Cabos, Perfis SNMP, Networks, Estáticos, Services, Alertas e Probes.
- **Achatamento Inteligente de Estáticos (*Chain Collapsing*):** detecta cadeias `Device/Submap -- [Estático(s)] -- Device/Submap` usadas no The Dude para simular curvas ou rotular interfaces (`x3`, `4X5`, `ett110`, etc.), colapsando a cadeia em um cabo contínuo com curvatura Bezier automática e convertendo os textos dos estáticos em `src_if_label`/`dst_if_label` ou notas nos devices/cabos (descartando os estáticos intermediários).
- **Preview Topológico SVG:** renderização prévia em SVG do resultado topológico de cada mapa selecionado antes de confirmar a importação.

### Etapa 12: Preview de Submapa no Hover & Reaproveitamento Global de LAGs
- **Preview de Submapa ao Pausar o Mouse:** ao manter o cursor sobre um atalho de submapa (`submap`) ou item da Sidebar, exibe um mini-SVG flutuante em tempo real com os nós (status UP/DOWN) e cabos internos daquele submapa.
- **Reaproveitamento Global de LAGs:** quando o usuário reaproveitar cabos (`cable_id`) que já pertencem a um LAG em outro mapa ou tentar agregar cabos já vinculados a um LAG existente, o sistema sugere vincular ao LAG já cadastrado (compartilhando coleta SNMP da interface agregada e histórico sem duplicar).

---

### Etapa 13: Reorganização de Menus (Sidebar & Barra Superior)
- **Despoluição Visual & Agrupamento:** consolidar ações redundantes hoje duplicadas entre a Sidebar e a Barra Superior, agrupando ferramentas e configurações em menus mais enxutos para maximizar a área útil da topologia.

## 5. Decisões Arquiteturais Definidas
1. **Acesso Remoto Híbrido (Web + Local):**
   - **SSH:** Terminal Web integrado (`xterm.js`) como padrão, mantendo opção no menu de contexto para chamar PuTTY/cliente local (`ssh://`).
   - **Winbox:** Suporte a link local (`winbox://`) + arquitetura preparada para sidecar opcional com **Winbox v4 Web** (container noVNC/KasmVNC sob demanda).
2. **Persistência & Retenção de Métricas (Separação `noc.db` vs `metrics.db`):**
   - `noc.db`: Configurações, mapas, dispositivos globais, links, probes e cofre criptografado (arquivo pequeno, backup instantâneo).
   - `metrics.db`: Séries temporais com **compactação automática estilo RRD/Dude**:
     - **Raw (5s/10s):** Alta definição nas últimas 48h.
     - **10 min (avg/min/max):** Retenção intermediária (ex: 30 dias).
     - **2 horas (avg/min/max):** Retenção média (ex: 6 meses).
     - **1 dia (avg/min/max):** Retenção longa (anos), mantendo disco enxuto.
