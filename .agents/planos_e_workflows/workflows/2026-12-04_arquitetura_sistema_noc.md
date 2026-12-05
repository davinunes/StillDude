# Arquitetura da Plataforma NOC Leve (Sucessora do The Dude)

```mermaid
flowchart TB
    subgraph Browser["Frontend Web (React + TypeScript + SVG/Canvas)"]
        MapCanvas["Mapa Topológico Dark NOC\n(Nós Globais, Grupos, Curvas Bezier, Cards dBm/Bps)"]
        Charts["Gráficos 64-bit sem Rollover\n(Raw, 10m, 2h, 1d)"]
        ContextTools["Menu de Contexto\n(SSH Web xterm.js, Ping, Traceroute, Snmpwalk)"]
        VaultUI["Cadastro Técnico & Cofre\n(Usuário, Senha, Chave SSH, Notas)"]
    end

    subgraph AlpineContainer["Container Alpine Linux (Binário Único Go ~20MB)"]
        API["API REST + WebSocket\n(embed.FS serve o Frontend)"]
        
        subgraph Collectors["Motor Assíncrono de Coleta (Goroutines)"]
            SNMP["Poller SNMP v1/v2c/v3\n(ifXTable 64-bit + DDM Óptico)"]
            Probes["Motor de Probes\n(ICMP, TCP, HTTP, SSH)"]
        end

        AlertEngine["Motor de Alarmes & Webhooks\n(Telegram, Discord, HTTP Custom)"]
        Importer["Importador dude.db\n(Parser de BLOBs Nova)"]
        VaultCrypto["Cofre Criptografado\n(AES-256-GCM)"]
        NocDB[("noc.db (SQLite WAL)\n• devices, maps, nodes, groups\n• links, probes, alerts, cofre")]
        MetricsDB[("metrics.db (SQLite WAL)\n• raw (48h HD) -> 10m -> 2h -> 1d\n• outages")]
    end

    SidecarWinbox["Sidecar Opcional\n(Winbox v4 via noVNC/KasmVNC)"]

    subgraph Network["Rede Gerenciada"]
        BGP["Roteadores Borda\n(MikroTik, Cisco, Huawei)"]
        Switches["Switches 10G/40G\n(Nexus, S6730, CRS)"]
        OLTs["OLTs / ONUs\n(ZTE, Fiberhome, VSOL)"]
    end

    Browser <-->|HTTP / WebSocket| API
    Browser <-->|noVNC Web| SidecarWinbox
    API -->|Provisiona sessão| SidecarWinbox
    API <--> NocDB
    API <--> MetricsDB
    API <--> VaultCrypto
    Importer -->|Migração| NocDB
    Collectors -->|Grava métricas/quedas| MetricsDB
    Collectors -->|Eventos de queda/alta| AlertEngine
    AlertEngine -->|HTTP POST| Telegram["Telegram / Webhooks"]
    SNMP <-->|SNMP 64-bit| Network
    Probes <-->|ICMP / TCP / SSH| Network
```

### Pilares Arquiteturais:
1. **Entidade `Device` desacoplada de `MapNode`:** Um dispositivo é cadastrado uma única vez e referenciado em múltiplos mapas.
2. **Suporte nativo a múltiplos links paralelos:** Cada link armazena sua própria interface de origem, interface de destino e parâmetro de curvatura Bezier (`curve_offset`).
3. **Coleta 64-bit nativa:** Elimina o limite de 3G/7G presente no binário `dudes` original da MikroTik.
4. **Zero dependências externas:** Um único binário Go + arquivo SQLite rodando dentro de um container Alpine Linux minimalista.
