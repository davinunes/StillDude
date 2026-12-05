# Plano de Engenharia Reversa e Modernização do The Dude Server

- **Status:** Proposto
- **Data:** 2026-11-29
- **Escopo:** Compreensão aprofundada do The Dude Server e elaboração do roteiro para melhoria/reimplementação.

---

## 1. Objetivos

1. Mapear integralmente a estrutura de serialização binária dos objetos na tabela `objs` do SQLite (`dude.db`).
2. Mapear o protocolo de comunicação cliente-servidor (mensagens trocadas entre `dude.exe` e `dudes`).
3. Definir uma arquitetura moderna, desacoplada do RouterOS, capaz de:
   - Rodar em qualquer Linux/Container Docker.
   - Fornecer alta escalabilidade no polling SNMP, ICMP e agentes remotos.
   - Preservar compatibilidade com mapas, topologias e métricas históricas.

---

## 2. Fases do Projeto

### Fase 1: Análise e Decodificação do Schema `objs` (SQLite)
- **Atividades:**
  - Extrair um banco de dados real ou de demonstração (`dude.db`) contendo registros variados (dispositivos, links, mapas, probes).
  - Escrever um parser em script (Python/Rust/Go) para ler os registros da tabela `objs` e decodificar a tag de cada campo (tipos primitivos Nova: `u32`, `string`, `addr6`, `array`, `be32`).
  - Gerar a especificação JSON/Protobuf correspondente para cada tipo de objeto (`Device`, `Probe`, `Link`, `Map`).

### Fase 2: Análise do Motor de Polling e Probes
- **Atividades:**
  - Analisar no binário `dudes` como são avaliadas as funções de probes (`oid()`, `services_info()`, `snmp_uptime()`, operadores de regex e fórmulas).
  - Reimplementar o avaliador de expressões em um motor moderno de agendamento de tarefas assíncronas (async I/O para SNMP v1/v2c/v3 e ICMP paralelo).

### Fase 3: Desacoplamento e Backend Autônomo
- **Atividades:**
  - Desenvolver o novo daemon servidor:
    - Motor de Polling de Alta Performance (milhares de checagens por segundo).
    - Camada de Banco de Dados: SQLite / PostgreSQL com suporte a TimeSeries.
    - API REST / WebSocket / GraphQL moderna para clientes.
  - Opcional: Provedor de compatibilidade para permitir que o cliente Windows legado (`dude.exe`) se conecte via porta de emulação de protocolo.

### Fase 4: Frontend Web Moderno
- **Atividades:**
  - Desenvolver uma interface web completa (mapa visual em SVG/Canvas interativo, status em tempo real, drill-down de interfaces e gráficos com Zoom).

---

## 3. Plano de Teste e Validação

1. **Validação de Parser:** Testar a leitura de dumps de banco `dude.db` reais e verificar se 100% dos nós, links e mapas são restaurados sem perdas.
2. **Validação de Polling:** Comparar o resultado de probes SNMP e ICMP entre o The Dude original e o novo motor.
3. **Validação de Estresse:** Testar o novo motor com topologias de +1.000 nós e +10.000 serviços.

---

## 4. Perguntas Abertas e Decisões de Alinhamento

1. Você possui algum arquivo de banco de dados real (`dude.db` ou exportação `.duf`) de uma instalação ativa do The Dude para usarmos de amostra na decodificação dos objetos?
2. O foco principal da melhoria é criar um servidor independente que rode em qualquer servidor/Docker (com interface web moderna) ou você gostaria prioritariamente de manter compatibilidade com o software cliente Windows (`dude.exe`) original?
