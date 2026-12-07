# StillDude — Wiki & FAQ Operacional

**StillDude (NOC Topology)** é uma plataforma leve e moderna de monitoramento de redes e topologia visual, projetada como evolução independente do *MikroTik The Dude*, rodando em binário único Go + SQLite WAL com frontend React/TypeScript embutido.

---

## 1. Arquitetura do Sistema

- **Backend (`noc-server/backend`)**: Go (`chi` router, `gosnmp`, `golang.org/x/crypto/ssh`, `gorilla/websocket`).
- **Frontend (`noc-server/frontend`)**: React + TypeScript + Vite, compilado e embutido no binário Go via `go:embed`.
- **Bancos de Dados SQLite (modo WAL)**:
  - `noc.db`: topologia, mapas, tenants, camadas, dispositivos globais, links, LAGs, cofre criptografado (`AES-256-GCM`), probes, canais de alerta, notas relacionais, tipos de dispositivos, tools e configurações globais.
  - `metrics.db`: séries temporais (`metrics_raw`, `metrics_10m`, `metrics_2h`, `metrics_1d`) e histórico de indisponibilidade (`outages`).
- **Segurança**: senhas, chaves SSH, communities SNMP e URLs/Tokens de webhook são criptografados com `AES-256-GCM` antes de serem gravados no banco.

---

## 2. Guia Rápido de Uso

### Importando do The Dude (`dude.db`)
1. Clique em **Importar dude.db** no topo e selecione seu backup `.db` do The Dude.
2. O importador decodifica o formato binário **Nova M2** e importa:
   - Perfis SNMP, Mapas, Dispositivos (deduplicados por IP), Nós, Nuvens/Submapas, Redes e Elementos Estáticos.
   - Links com curvas automáticas para cabos paralelos.
   - Probes (ICMP/TCP), Serviços vinculados aos dispositivos, Notificações *execute on server* (importadas desabilitadas por segurança).
   - **Custom Fields** dos dispositivos (concatenados em *Notas / Detalhes Técnicos*) e **Notes** relacionais anexadas a dispositivos, mapas, links, probes e serviços.

### Trabalhando com Mapas, Tenants e Camadas
- **Tenants (`🏢 Tenants`)**: agrupe mapas por cliente ou unidade. Dispositivos são globais e podem ser conectados entre mapas de tenants diferentes.
- **Camadas (`Camadas: Base | ... | + Camada`)**: separe topologia física, lógica ou de dependências dentro do mesmo mapa. Use `👁` para alternar visibilidade e clique no nome da camada para definir onde novos elementos serão inseridos.
- **Cadeado (`🔓 Livre / 🔒 Travado`)**: trava a posição de nós, zonas e curvas Bezier para evitar arrastes acidentais.
- **Coordenadas (`📍 Lat/Lng`)**: salve latitude e longitude em dispositivos e mapas para futura camada geográfica.

### Links, LAGs e DDM (Sinal Óptico)
- **Conectar cabo**: botão direito no nó de origem → *Conectar Cabo* → clique no nó de destino (pressione `Esc` ou clique no fundo vazio para cancelar).
- **Curva Bezier em tempo real**: clique e arraste o card central de qualquer link para curvar o cabo livremente.
- **Descoberta SNMP**: no painel do Link, selecione Dispositivo Master/Slave e clique em *Descobrir Interfaces (SNMP)* para buscar interfaces via `Select2` colorido por estado (`UP`/`DOWN`).
- **LAG / LACP**: botão direito em um link → *Agregar (LAG)* → clique no 2º link (sugestão automática `lag-<origem>-<destino>-<idx>`). Nas **Configurações Globais (`⚙ Config`)**, escolha entre exibir **Cabos Individuais + Anel** ou **Linha Múltipla Unificada**.
- **DDM / DOM**: ative *Sinal Óptico (DDM)* no painel do Link e escolha o vendor (`auto`, `huawei`, `mikrotik`, etc.). O card do link exibirá `Tx... Rx... dBm` na 2ª linha.
- **Gráficos detalhados**: dê **duplo clique** em qualquer nó, link ou anel de LAG para abrir o modal com janela deslizante (`1h` a `30d`), legenda vertical e abas para alternar entre o agregado e cada link filho.

### Probes, Anti-Flapping e Alertas
- Probes (ICMP, TCP, HTTP, SNMP OID, SSH) usam **anti-flapping padrão de 3 falhas consecutivas** antes de disparar alerta no Telegram/Webhook, enviando também notificação de recuperação (`UP`).
- Canais podem ser criados, editados, testados e ativados/desativados em **Alertas**.

### Tools & Tipos de Dispositivos
- **Tipos & Ícones (`🧩`)**: personalize formato (`rounded`, `circle`, `hexagon`, `diamond`), cor e imagem PNG/SVG por tipo de equipamento.
- **Tools & Templates (`🛠`)**: crie comandos SSH, URLs, Ping ou Traceroute associados a tipos específicos (ex: RouterOS apenas em `router,switch`), evitando listas gigantes em todos os equipamentos.

---

## 3. Perguntas Frequentes (FAQ)

- **Posso usar o mesmo dispositivo em vários mapas ou camadas?**  
  Sim. O dispositivo é global (IP único) e pode ser inserido em múltiplos mapas e em múltiplas camadas do mesmo mapa sem duplicar credenciais ou histórico.
- **Como resetar o banco para testar uma nova importação do `dude.db`?**  
  Use o botão **Limpar DB** no cabeçalho (remove mapas, devices, links e métricas, preservando configurações globais e tipos).
- **As senhas ficam em texto puro no banco?**  
  Não. Todas as senhas, chaves SSH privadas e tokens de bot são criptografados com `AES-256-GCM`.
- **Qual porta o servidor web e WebSocket SSH utilizam?**  
  Por padrão a porta `8080` (`NOC_LISTEN_ADDR=:8080`). Em deploy de produção (ex: Alpine Linux), você pode apontar `NOC_LISTEN_ADDR=:80` e ativar HTTPS nativo definindo `NOC_TLS_ADDR=:443` (um certificado ECDSA autoassinado é gerado automaticamente em `/data/tls-cert.pem` e `/data/tls-key.pem`).

---

## 4. Recursos Avançados & Administração

### Assistente Inteligente de Importação (`dude.db`)
- Em **`🛠️ Sistema ▾ → 📥 Importar dude.db`**, o sistema faz a pré-análise do arquivo antes de gravar qualquer dado e exibe:
  - Seleção individual de submapas + **Preview SVG** antes de importar.
  - Opção de usar ou não o IP primário para deduplicar dispositivos.
  - **Achatamento Inteligente de Estáticos (*Chain Collapsing*)**: detecta estáticos usados no Dude para fazer curvas ou rotular interfaces (`x3`, `4X5`, `ett110`), gerando um cabo contínuo com curva Bezier e convertendo os textos em rótulos de interface ou notas.
  - Botão **`⚡ Ignorar Assistente (Importar Tudo)`** para importação direta completa.

### ECMP, Hubs/Bridges Burros & Indicadores de Queda
- **ECMP (`🔀 Agregar como ECMP`)**: soma automaticamente o tráfego (`Rx` / `Tx`) das coletas individuais de todos os cabos membros (sem precisar de interface lógica SNMP).
- **Hub / Bridge Burro**: nó passivo sem IP que aceita inventário (marca, modelo, SN, anotações e coordenadas) e conecta cabos P2P/PTMP; ao remover um Hub P2P (2 cabos), os dois trechos são fundidos automaticamente em um cabo contínuo.
- **Indicador de Submapa com DOWN**: nuvens de submapa que possuem um ou mais dispositivos `DOWN` ficam destacadas com **neon vermelho** e contador de falhas (no mapa lógico, na Camada Geográfica e na Sidebar).

### Backup, Restauração & Rotação da Chave Mestra (`NOC_MASTER_KEY`)
- **Exportar / Restaurar Backup (`.tar.gz`)**: em **`⚙ Config`**, você pode exportar o pacote completo (`noc.db` + `metrics.db` + ícones) e restaurar um backup `.tar.gz` diretamente pela interface web.
- **Deploy Seco (sem sidecars gráficos)**: basta definir `NOC_WINBOX_URL=disabled` e `NOC_BROWSER_URL=disabled`. O sistema detecta automaticamente via `/api/capabilities` e oculta os menus de Winbox/Browser Web, mantendo SSH Web, `winbox://` e `ssh://`.
- **Como trocar a `NOC_MASTER_KEY` sem perder senhas/communities já salvas (`-rekey`)**:
  1. Com o container rodando na chave atual, execute:
     ```sh
     docker exec stilldude noc-server -rekey -new-key="SUA_NOVA_CHAVE_FORTE"
     ```
     *(Se estiver rodando fora da chave atual, passe também `-old-key="CHAVE_ANTIGA"`.)*
  2. Atualize `NOC_MASTER_KEY` no `docker-compose.yml` com a nova chave.
  3. Recrie o container:
     ```sh
     docker compose up -d
     ```
