# Workflow e Arquitetura de Comunicação do The Dude

```mermaid
flowchart TD
    subgraph Cliente["Cliente The Dude (Windows / Web)"]
        WinClient["dude.exe (GTK/Cairo)"]
        WebFig["Navegador Web (WebFig dude.jg.gz)"]
    end

    subgraph RouterOS["MikroTik RouterOS (v7.x)"]
        PortWinbox["Porta 8291 (Winbox / TLS / EC-SRP)"]
        NovaRouter["Nova IPC Message Router"]
        
        subgraph PackageDude["Pacote dude-7.23.6.npk"]
            DaemonDudes["nova/bin/dudes (Servidor C++)"]
            Mibs["files/mibs/ (Base de MIBs SNMP)"]
            Store["/nova/store/dude/settings"]
            SQLiteDB[("SQLite dude.db\n(objs, outages, chart_values)")]
        end
    end

    subgraph RedeMonit["Rede Gerenciada"]
        Device1["Roteadores / Switches (SNMP v1/v2c/v3)"]
        Device2["Servidores / IPs (ICMP Ping / TCP Probes)"]
        Device3["MikroTik Devices (RouterOS API / Btest)"]
    end

    WinClient -->|TCP 8291 Handshake| PortWinbox
    WebFig -->|HTTP/HTTPS 80/443| RouterOS
    PortWinbox --> NovaRouter
    NovaRouter --> DaemonDudes
    DaemonDudes <--> SQLiteDB
    DaemonDudes --> Mibs
    DaemonDudes --> Store

    DaemonDudes -->|ICMP / SNMP / TCP Probes| RedeMonit
```

### Explicação do Fluxo:
1. O cliente **`dude.exe`** ou **WebFig** conecta-se à porta do RouterOS (8291 / 443).
2. O RouterOS faz a autenticação criptográfica (EC-SRP / Curve25519) e encaminha as mensagens internas via **Nova IPC**.
3. O daemon **`nova/bin/dudes`** processa as requisições, agenda os probes assíncronos contra os dispositivos na rede e grava o estado e histórico de gráficos no banco **SQLite (`dude.db`)**.
