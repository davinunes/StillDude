# Engenharia Reversa do MikroTik The Dude Server (v7.23.6)

- **Data:** 2026-11-29
- **Alvo:** `dude-7.23.6.npk`, `dude-install-7.23.6.exe`, `routeros-7.23.6.npk`
- **Objetivo:** Compreender a construção, arquitetura, persistência e protocolo de comunicação do The Dude Server para possibilitar melhorias e evolução após a descontinuação pela MikroTik.

---

## 1. Descompactação e Estrutura dos Arquivos

### 1.1 Pacote `dude-7.23.6.npk`
- **Formato:** Arquivo SquashFS 4.0 (compressão XZ) encapsulado pelo empacotador NPK da MikroTik.
- **Extração efetuada:**
  - `nova/bin/dudes`: Binário executável do daemon do servidor The Dude.
  - `nova/lib/console/1258291200.mem`: Módulo de console CLI para o RouterOS (`/dude ...`).
  - `home/web/webfig/`: Frontend web integrado ao WebFig do RouterOS (`dude-*.jg.gz`, `dude.info`).
  - `win/dude.exe`: Stub executável para clientes.
  - `files/mibs/`: Repositório de centenas de arquivos MIB SNMP (RFC, Cisco, MikroTik, Trango, etc.).
  - `files/images/`: Ícones e gráficos SVG/PNG (roteadores, switches, servidores, APs, etc.).

### 1.2 Pacote do Cliente `dude-install-7.23.6.exe`
- **Formato:** Instalador NSIS (PE32 x86 GUI).
- **Conteúdo:** `dude.exe` acompanhado das bibliotecas gráficas `libcairo-2.dll`, `libglib-2.0-0.dll`, `libxml2-2.dll`, `libpango-1.0-0.dll`, `libgobject-2.0-0.dll` e `libpng12-0.dll`. O cliente oficial é construído em C/C++ utilizando Glib/Cairo/Pango.

---

## 2. Análise do Binário do Servidor (`dudes`)

- **Formato:** ELF 32-bit LSB executable, Intel 80386 (x86).
- **Linguagem:** C++ (compilado com GCC, usando runtime GNU C/C++).
- **Modelo de Processamento:** Subsistema do RouterOS Nova Architecture.

### 2.1 Camada de Persistência (Banco de Dados)
O The Dude Server v6/v7 utiliza **SQLite** com `PRAGMA journal_mode=WAL` (Write-Ahead Logging).

As tabelas centrais identificadas são:
1. **`objs`**:
   ```sql
   CREATE TABLE objs (
     id integer primary key,
     obj blob
   );
   ```
   *Papel:* Armazena todos os objetos gerenciados (Dispositivos, Redes, Links, Probes, Serviços, Mapas, Notificações, Perfis SNMP, Usuários). O campo `obj` é um BLOB contendo a serialização binária tipada do RouterOS Nova.
2. **`outages`**:
   ```sql
   CREATE TABLE outages (
     timeAndServiceID integer primary key,
     serviceID integer,
     deviceID integer,
     mapID integer,
     time integer,
     status integer,
     duration integer
   );
   ```
   *Papel:* Histórico relacional direto de quedas e indisponibilidades.
3. **Tabelas de Gráficos (RRD / Séries Temporais)**:
   - `chart_values_raw (sourceIDandTime integer primary key, value)`
   - `chart_values_10min (sourceIDandTime integer primary key, value)`
   - `chart_values_2hour (sourceIDandTime integer primary key, value)`
   - `chart_values_1day (sourceIDandTime integer primary key, value)`
   *Papel:* Armazenamento hierárquico com agregação temporal de métricas (tráfego de interfaces, ping RTT, CPU, etc.).

### 2.2 Serialização de Dados (Mensagens Nova)
Os dados persistidos na tabela `objs` e transmitidos em rede utilizam o formato binário de tipos primitivos da MikroTik:
- `bool_id`, `u32_id`, `be32_id`, `u64_id`, `string_id`, `addr6_id`, `raw_id`, `message_array_id`, `u32_array_id`, `be32_array_id`.

Tipos de Entidades mapeadas no modelo:
- `Device`, `Network`, `Subnet`, `Link`, `Probe`, `Service`, `Chart`, `Notification`, `Function`, `Tool`, `Snmp Profile`, `Snmp Trap Rule`, `Device Group`, `Device Type`, `Syslog Rule`, `Agent`, `File`, `Panel`.

---

## 3. Protocolo de Comunicação e Transporte

- **Conexão Cliente-Servidor:** O cliente Windows (`dude.exe`) autentica-se e comunica-se primariamente através da porta Winbox (TCP 8291) ou conexões multiplexadas do RouterOS, utilizando o protocolo criptográfico do RouterOS (Curve25519 + MS-CHAP / EC-SRP + AES/RC4).
- O daemon `dudes` expõe handlers IPC locais no RouterOS em `/nova/store/dude/settings` e canais de mensagens Nova.

---

## 4. Oportunidades de Melhoria e Reconstrução

Como a MikroTik descontinuou o The Dude, os maiores gargalos históricos e oportunidades são:
1. **Desacoplamento do RouterOS:** Criar um backend autônomo (Go, Rust ou Node/Python) que rode em qualquer servidor Linux/Docker sem depender da arquitetura proprietária do RouterOS.
2. **Compatibilidade com o Banco Existente (`dude.db`):** Capacidade de ler e importar o arquivo SQLite `objs` e `outages` para não perder topologias e históricos.
3. **Interface Moderna:** Substituir a interface GTK legada do Windows por um frontend Web responsivo (React / Vue + SVG Canvas) ou manter compatibilidade com o protocolo do cliente legado via emulador de serviço.
