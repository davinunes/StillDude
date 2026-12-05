# Walkthrough — Etapas 3, 4 e 5: Poller ICMP/SNMP, Edição/Cofre, Context Menu, Sparklines, SSH Web e Alertas

**Data:** 05/12/2026  
**Ambiente de Testes:** VM Ubuntu `192.168.4.3` (`/opt/noc-server`, container `noc-server` na porta `8080`)

---

## 1. O que foi entregue e validado

### Correções no Importador do The Dude (`dude.db`)
- **Links (`0x105ddd`)**: corrigido o mapeamento da tag `tagElemLinkID` (`0x105ddd`) nos objetos `Type 74`, importando os links reais e calculando `curve_offset` automático para cabos paralelos.
- **Nuvens (Submapas `Type 10`) e Estáticos (`0xffffffff`)**: `map_nodes` passou a suportar `node_kind` (`device`, `submap`, `static`) e `target_map_id`, com deduplicação em reimportações e limpeza automática dos templates `[NetMap.Name]...`.
- **Escala Visual (`SPREAD = 1.65`)** + botão **Limpar DB** (`POST /api/admin/reset-db`) com confirmação no topo.

### Etapa 3: Motor de Coleta & Séries Temporais
- **ICMP + Fallback TCP (`poller.go`)**: pool concorrente de 32 workers atualizando `status`, `latency_ms`, `packet_loss` e registrando quedas em `outages`.
- **SNMP 64-bit / 32-bit (`gosnmp`)**: pool independente de 16 workers consultando `ifHCInOctets`/`ifHCOutOctets` (fallback `ifInOctets`/`ifOutOctets`) e `ifOperStatus` nos links, alimentando `metrics_raw`. Validado em produção com tráfego ao vivo (`↓RX ↑TX`).
- **Compactação RRD (`compactor.go`)**: worker periódico para compactar `metrics_raw` (>48h) → `metrics_10m` (>30d) → `metrics_2h` (>180d) → `metrics_1d`.

### Etapa 4: Edição, Cofre Técnico & Menu de Contexto
- **Painel Lateral do Device (`DevicePanel.tsx`)**: edição de dados técnicos, notas, intervalo de polling, portas (`SSH`, `Winbox`, `Web`), **Cofre AES-256-GCM** (usuário/senha/chave SSH) e botões **Ping**, **SSH Web**, **Winbox**, **PuTTY/SSH** e **Web**.
- **Painel do Link (`LinkPanel.tsx`)**: edição de interface, velocidade, ajuste de **curva Bezier** (`curve_offset`) e exclusão.
- **Reutilização Global**: modal **+ Device** permite inserir um equipamento já existente de outro mapa sem clonar.

### Etapa 5: Context Menu no Canvas, Sparklines, Alertas & SSH Web
- **Menu de Contexto nas áreas vazias do mapa**: adicionar dispositivo na coordenada do clique, adicionar **Zona / Grupo** (agora arrastável, redimensionável, renomeável e excluível), adicionar **Nota Estática** e centralizar mapa.
- **Sparkline Hover (`SparklineTooltip.tsx`)**: mini gráfico SVG ao passar o mouse em Links (RX/TX) e Devices (RTT ms).
- **Alarmes HTTP & Telegram (`AlertsModal.tsx` / `alerter.go`)**: cadastro de canais criptografados com teste manual (`POST /api/channels/{id}/test`) e disparo automático em quedas/retornos.
- **Terminal SSH Web (`ssh_ws.go` / `SshTerminalModal.tsx`)**: WebSocket + `golang.org/x/crypto/ssh` com suporte a chave privada normalizada (`\n`), `Password`, `KeyboardInteractive` e algoritmos `ed25519` / `rsa-sha2-512` / `rsa-sha2-256` / `ssh-rsa`.

---

## 2. Pendências e Próximos Passos para Retomada
1. **Validar Chave Privada SSH & Alertas Telegram em rede real:**
   - Testar login SSH com chave privada no `SshTerminalModal` (agora com normalização de `\r\n` e aviso caso a chave tenha passphrase).
   - Cadastrar Bot Token + Chat ID em **Alertas** e validar o botão **Testar** e o disparo automático.
2. **DDM Óptico (`Rx/Tx dBm` nos Links):**
   - Implementar leitura SNMP de transceivers SFP/DDM (MikroTik `mtxrOpticalRxPower`/`TxPower`, Huawei/Cisco DOM) e exibir nos cards dos links.
3. **Probes Customizados & Gráficos Completos:**
   - CRUD de `probes` (Ping, TCP, HTTP, SNMP OID) vinculados aos devices + modal de gráfico completo com zoom temporal (`48h`, `30d`, `6m`, `1a`) usando `metrics_raw`/`10m`/`2h`/`1d`.
4. **Winbox v4 Web (Sidecar opcional):**
   - Container sob demanda (`noVNC`/`KasmVNC`) mapeado para abrir Winbox v4 dentro do navegador.
