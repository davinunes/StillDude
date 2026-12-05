# Engenharia Reversa Profunda do Binário `nova/bin/dudes`

- **Data:** 2026-12-04
- **Alvo:** `e:\DEV\mikrotik\extracted\dude-server\nova\bin\dudes` (ELF 32-bit LSB i386, 1.460.456 bytes)
- **Objetivo:** Mapear a arquitetura interna, dependências de bibliotecas, módulos C++ originais, suporte a SNMP/Counter64 e funcionamento da coleta de interfaces.

---

## 1. Estrutura ELF e Dependências Dinâmicas (`DT_NEEDED`)

O binário `dudes` não é estático puro; ele depende de 6 bibliotecas compartilhadas do ambiente RouterOS (Nova):

| Biblioteca | Função no Binário |
| :--- | :--- |
| `libumsg.so` | Barramento de mensagens IPC Nova (`nv::Looper`, `nv::Handler`, `nv::message`, `nv::AMapMirror`, `nv::RemoteObject`, `nv::Timer`, `nv::ThinRunner`). |
| `libubox.so` | Estruturas de dados base da MikroTik (`string`, `vector`, `tree_base`, `list_base`, `IPAddr6`). |
| `libuc++.so` | Runtime C++ customizado do RouterOS. |
| `libucrypto.so` | Primitivas criptográficas (`SHA1`, `SHA256`, etc.). |
| `libz.so` | Compressão/descompressão (`deflate`/`inflate` para backups e WebFig). |
| `libc.so` | Biblioteca C padrão do RouterOS (445 símbolos dinâmicos importados no total, sendo 150 funções C/POSIX padrão). |

### Bibliotecas Embutidas Estaticamente no Binário:
- **Net-SNMP** (`0x80bd000..0x80e0xxx`): Compilado estaticamente dentro de `dudes` (suporta `Counter32`, `Counter64`, `opaque_counter64`, SNMPv1/v2c/v3; nota em `0x80d313f`: `"DES (AES support not available)"`, indicando ausência de criptografia AES no SNMPv3).
- **libxml2** (`0x80e3000..0x80e9xxx`): Parser XML usado para importação/exportação de arquivos `.duf`/XML.
- **SQLite 3** (`0x8110000..0x8148xxx`): Motor SQLite completo com WAL (`dude.db-wal`) e FTS/porter.

---

## 2. Arquitetura Modular Original (C++)

A partir das strings de asserção e RTTI em `.rodata`, os arquivos-fonte originais do servidor foram mapeados:

- `base/enum.cpp`, `base/object.cpp`: Sistema de reflexão (`ObjectInterface::add`) para mapear propriedades de objetos para a UI e serialização Nova.
- `common/dbobjs.cpp`, `common/filetool.cpp`: Serialização de objetos para BLOBs no SQLite.
- `server/server.cpp`, `server/config.cpp`: Ciclo de vida do servidor (`Server`, `ConfigWork`) e persistência em `/nova/store/dude/settings`.
- `server/db.cpp`, `server/dbchart.cpp`: Thread dedicada de banco (`DBThread`, `DBTransaction`) e agregação de séries temporais (`ChartManager`).
- `server/datasource.cpp`: Gerenciador de fontes de dados (`DataSources::getSource`).
- `server/evaluate.cpp`: Avaliador de expressões e funções (`ImmediateCalc::perform`, `Functions`).
- `server/msgmap.cpp`, `server/netmap.cpp`: Mapas de rede (`NetMapWork`) e gerenciamento de objetos em memória (`AMsgMap`).
- `server/outage.cpp`: Controle de quedas (`Outages`).

---

## 3. Prova Binária: Como o `dudes` Coleta Interfaces SNMP

Ao rastrear os OIDs empilhados via `nv::vect(...)` na seção `.text`, identificamos todas as tabelas SNMP consultadas nativamente pelo servidor:
- `0x80a8b08`: `1.3.6.1.2.1.2.2.1` — **`ifEntry`** (`Snmp Interface`)
- `0x80a8e50`: `1.3.6.1.2.1.4.20.1` — `ipAddrEntry`
- `0x80a8fd2`: `1.3.6.1.2.1.25.2.3` — `hrStorageEntry`
- `0x80aa5d4`: `1.3.6.1.2.1.4.21.1` — `ipRouteEntry`
- `0x80aa811`: `1.3.6.1.2.1.4.22.1` — `ipNetToMediaEntry` (ARP)
- `0x80aa976`: `1.3.6.1.2.1.17.4.3` — `dot1dTpFdbEntry` (Bridge FDB)

### Detalhe do Mapeamento da `ifEntry` (`0x80a8b48 .. 0x80a8d54`)
Logo após construir o prefixo `1.3.6.1.2.1.2.2.1`, o binário executa **exatamente 22 chamadas sequenciais** para a rotina `0x80baf70` (registradora de colunas SNMP), passando:
- `ecx` = Tipo ASN.1 SNMP
- `edx` = Índice da coluna (`1` a `22`)
- `[esp]` = Offset na struct `SnmpInterface`

As colunas de tráfego registradas são:
- **Coluna 10 (`0x0a` = `ifInOctets`):** `ecx = 0x41` (`ASN_COUNTER` / **Counter32**), offset `0x68`
- **Coluna 16 (`0x10` = `ifOutOctets`):** `ecx = 0x41` (`ASN_COUNTER` / **Counter32**), offset `0x80`

**Conclusão Definitiva:** Não há registro da tabela `ifXEntry` (`1.3.6.1.2.1.31.1.1.1`) nem uso de `ASN_COUNTER64` (`0x46`) nas interfaces SNMP padrão do `dudes`. O motor de descoberta e monitoramento de links do The Dude está compilado para ler exclusivamente os contadores de 32 bits da `ifEntry`.

---

## 4. Implicações para Reconstrução / Melhoria

1. **Dependência Forte do RouterOS:** O `dudes` não é um binário Linux isolado — ele depende diretamente de `libumsg.so`, `libubox.so`, `libuc++.so` e `libucrypto.so` (além do broker IPC Nova do RouterOS para autenticação Winbox na porta 8291 e leitura de `/nova/store/dude/settings`).
2. **Motor Interno Independente:** Por outro lado, toda a inteligência de monitoramento (Net-SNMP, SQLite, libxml2, avaliador de expressões, agregador de gráficos) está **contida dentro do próprio `dudes`**.
3. **Caminho mais viável para evolução:**
   - Para um servidor moderno fora do RouterOS, o ideal é reimplementar o motor (em Go/Rust/Python) mantendo compatibilidade com o schema SQLite (`dude.db`) e adicionando suporte automático a `ifXTable` (64-bit).
   - Caso queira rodar o próprio `dudes` patcheado em um ambiente controlado (ex: VM CHR x86), sabemos exatamente os endereços onde as colunas SNMP e o avaliador de funções operam.
