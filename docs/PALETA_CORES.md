# Paleta de Cores Oficial — StillDude (NOC Topology)

Este documento descreve todas as cores utilizadas nos temas **Escuro (`dark`)** e **Claro (`light`)**, definidas em `noc-server/frontend/src/theme.ts` e aplicadas nos componentes SVG e de interface.

---

## 1. Tokens Estruturais de Interface e Canvas

| Elemento | Token (`ThemeTokens`) | Tema Escuro (`dark`) | Tema Claro (`light`) | Uso |
| :--- | :--- | :--- | :--- | :--- |
| Fundo do Canvas / Mapa | `bg` | `#080817` | `#E2E8F0` | Fundo principal da área de topologia (no claro, cinza fosco médio para evitar brilho excessivo). |
| Grade de Pontos | `gridDot` | `#1e1e42` | `#CBD5E1` | Pontilhado de referência do canvas. |
| Cabeçalho Superior | `headerBg` | `#0c0c20` | `#F1F5F9` | Barra superior (logo, seletor de mapa, botões globais). |
| Painéis Laterais / Modais | `panelBg` | `#101027` | `#F8FAFC` | Sidebar, painel de propriedades e modais. |
| Campos de Entrada / Botões | `inputBg` | `#141432` | `#FFFFFF` | Inputs, selects e botões secundários. |
| Bordas Gerais | `border` | `#272752` | `#94A3B8` | Contornos de painéis, inputs e cards de interface/tráfego. |
| Texto Principal | `text` | `#F1F5F9` | `#0F172A` | Nomes de dispositivos, títulos e textos primários. |
| Texto Secundário / Interfaces | `muted` | `#94A3B8` | `#475569` | Nomes de interfaces nos cabos, subtítulos e placeholders. |

---

## 2. Nós da Topologia

| Elemento | Token / Regra | Tema Escuro (`dark`) | Tema Claro (`light`) | Observações |
| :--- | :--- | :--- | :--- | :--- |
| **Device (Fundo da forma)** | `nodeFill` | `#101027` | `#FFFFFF` | Preenchimento interno de círculo, quadrado arredondado, hexágono e losango. |
| **Device (Borda UP)** | `dt.color` / `#22c55e` | `#38bdf8` / `#22c55e` | `#38bdf8` / `#22c55e` | Usa a cor configurada no tipo de dispositivo ou verde operacional. |
| **Device (Borda DOWN)** | Status crítico | `#ef4444` | `#ef4444` | Vermelho estrito de indisponibilidade. |
| **Device (IP)** | `trafficText` | `#38bdf8` | `#0369A1` | Azul-royal escuro no modo claro para alto contraste. |
| **Device (Latência)** | Status UP | `#22c55e` | `#22c55e` | Exibida abaixo do IP quando o dispositivo está UP. |
| **Submapa / Nuvem (Fundo)** | `submapFill` | `#141436` | `#FFFFFF` | Fundo branco sólido no modo claro para destaque sobre `#E2E8F0`. |
| **Submapa / Nuvem (Borda)** | `submapStroke` | `#818cf8` | `#2563EB` | Azul saturado no modo claro; fica `#ef4444` com glow se houver devices DOWN dentro. |
| **Submapa / Nuvem (Texto)** | `submapText` | `#c7d2fe` | `#1E40AF` | Nome do submapa abaixo da nuvem. |
| **Network / Sub-rede (Fundo)** | `networkFill` | `#0a2540` | `#FFFFFF` | Caixa arredondada com borda ciano (`#06b6d4`). |
| **Network / Sub-rede (Título)** | `networkText` | `#67E8F9` | `#0369A1` | Nome do bloco de rede. |
| **Network (CIDRs)** | Fixo | `#67e8f9` | `#67e8f9` / `#0369A1` | Sub-redes listadas dentro do card. |
| **Hub / Bridge Burro (Fundo)** | `nodeFill` / `#1e293b` | `#101027` / `#1e293b` | `#FFFFFF` / `#1e293b` | Borda tracejada `3 2` quando sem tipo de ícone customizado. |
| **Elemento Estático (Fundo)** | `staticFill` | `#101027` | `#FFFFFF` | Caixa de texto tracejada (`4 3`). |
| **Elemento Estático (Texto)** | `staticText` | `#cbd5e1` | `#1E293B` | Rótulo multi-linha do elemento estático. |
| **Zona / Grupo (Área)** | `groupFill` | `rgba(16, 16, 39, 0.42)` | `rgba(37, 99, 235, 0.08)` | Área translúcida que agrupa nós. |
| **Zona / Grupo (Título)** | `groupTitleBg` / `groupTitleText` | `#101027` / `#22D3EE` | `#FFFFFF` / `#1D4ED8` | Etiqueta superior da zona. |
| **Badges** | Fixo | `#762BEB` (fundo) / `#fff` (texto) | `#762BEB` (fundo) / `#fff` (texto) | Etiqueta violeta da marca StillDude. |

---

## 3. Cabos, LAG / ECMP e Semântica de Estado

| Elemento | Token / Regra | Tema Escuro (`dark`) | Tema Claro (`light`) | Uso |
| :--- | :--- | :--- | :--- | :--- |
| **Cabo Idle / Sem tráfego** | `linkIdle` | `#475569` | `#475569` | Cabo sem coleta ativa ou sem status definido. |
| **Cabo DOWN** | Semântica estrita | `#ef4444` | `#ef4444` | Link/porta operacionalmente caída. |
| **Cabo em Degradação / Atenção** | Semântica estrita | `#f59e0b` | `#f59e0b` | Latência/atenção/sinal óptico degradado. |
| **Cabo Operacional / UP** | Semântica estrita | `#22c55e` (ou gradiente de carga) | `#22c55e` (ou gradiente de carga) | Cabo ativo e saudável. |
| **Card de Tráfego / Interface** | `linkBoxFill` | `rgba(16, 16, 39, 0.94)` | `rgba(255, 255, 255, 0.96)` | Fundo das plaquinhas de consumo e portas no cabo. |
| **Métrica de Tráfego (bps)** | `trafficText` | `#38bdf8` | `#0369A1` | Valores `Rx/Tx` dentro da plaquinha do cabo. |
| **LAG (Link Agregado)** | `lagStroke` | `#a855f7` | `#7E22CE` | Violeta/roxo exclusivo de agregação LACP/LAG (nunca usado para DOWN). |
| **ECMP** | Fixo | `#22d3ee` | `#22d3ee` / `#0369A1` | Agrupamento ECMP sem porta mestre única. |
| **Identidade da Marca** | Fixo | `#762BEB` / `#A855F7` | `#762BEB` / `#7E22CE` | Logo, destaques e badges StillDude. |
