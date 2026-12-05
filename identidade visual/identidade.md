# STILLDUDE — Visual Identity & Design System
## Brand Definition · UI/UX Guidelines · Design Language

### 1. IDENTIDADE DO PRODUTO

**Nome:** StillDude  
**Categoria:** Network Monitoring & Topology Management Platform  
**Assinatura:** NOC Topology

**Conceito da marca:**

StillDude é uma plataforma moderna de monitoramento, descoberta e visualização de infraestrutura de redes.

Sua identidade combina três conceitos fundamentais:

- **Network:** conectividade, equipamentos, nós, enlaces e infraestrutura.
- **Orbit:** visão integrada, relacionamento entre dispositivos e topologia.
- **Continuity:** monitoramento contínuo, disponibilidade e evolução tecnológica.

O nome StillDude carrega uma referência bem-humorada ao legado do The Dude, mas o produto deve possuir identidade visual independente, moderna e própria.

Não deve parecer uma cópia da interface original do MikroTik The Dude.

### 2. SÍMBOLO PRINCIPAL — BRAND MARK

Utilizar a última imagem de referência fornecida como matriz visual do símbolo.

O elemento central é uma esfera tecnológica tridimensional, representando uma infraestrutura de rede global.

**Características obrigatórias:**

1. Uma esfera circular com iluminação volumétrica.
2. Gradiente cromático entre violeta, roxo, azul e ciano.
3. Linhas orbitais envolvendo a esfera, representando conectividade e infraestrutura.
4. Nós luminosos distribuídos pelas órbitas, representando equipamentos e pontos de conexão.
5. Conexões internas sutis, formando uma representação abstrata de uma topologia de rede.
6. Duas meias-luas translúcidas no centro da esfera, preservando uma referência reinterpretada ao símbolo original do The Dude.
7. Iluminação neon controlada, com aparência tecnológica e acabamento premium.

**Importante:**

- Não utilizar rostos, personagens ou mascotes.
- Não utilizar setas circulares externas.
- Não transformar o símbolo em um planeta genérico.
- As duas meias-luas devem permanecer visíveis e reconhecíveis.
- A esfera deve ser o elemento predominante da identidade.
- Evitar excesso de partículas, efeitos e elementos decorativos.

O resultado deve transmitir uma esfera de conectividade inteligente, e não simplesmente uma ilustração espacial.

### 3. PALETA DE CORES

A identidade deve ser construída em torno de uma paleta escura com acentos neon.

#### Cores principais

| Cor | Código | Aplicação |
|---|---|---|
| Deep Space | #080817 | Fundo principal |
| Midnight Navy | #101027 | Superfícies secundárias |
| Cosmic Purple | #762BEB | Cor primária |
| Electric Violet | #A855F7 | Destaques e interações |
| Neon Magenta | #D946EF | Acentos luminosos |
| Electric Cyan | #22D3EE | Conectividade e dados |
| Ice Blue | #67E8F9 | Estados de destaque |
| Soft White | #F1F5F9 | Textos principais |
| Muted Slate | #94A3B8 | Textos secundários |

#### Cores funcionais

As cores funcionais devem ser independentes da identidade decorativa.

- Verde: operacional / saudável.
- Amarelo ou âmbar: atenção / degradação.
- Vermelho: falha / indisponibilidade.
- Azul: informação / descoberta.
- Roxo: identidade da plataforma e elementos especiais de topologia.

**Regra:** não utilizar roxo para representar indisponibilidade. A identidade visual e o estado operacional devem ser semanticamente distintos.

### 4. LINGUAGEM VISUAL

A interface deve seguir uma estética:

- Dark futuristic.
- Premium technology.
- Network observability.
- Subtle neon.
- Glassmorphism moderado.
- Clean technical interface.

A interface deve parecer um produto profissional de monitoramento de infraestrutura, não um painel gamer ou uma interface cyberpunk exagerada.

#### Fundos

Utilizar fundos escuros com pequenas variações de tonalidade.

Gradientes radiais muito discretos podem ser utilizados em áreas de destaque.

Evitar:
- Gradientes excessivamente coloridos em grandes superfícies.
- Fundos com estrelas ou galáxias na interface operacional.
- Texturas que prejudiquem a leitura.
- Brilhos intensos em todos os componentes.

#### Superfícies

Cards, painéis e modais devem utilizar:

- Tons de navy e grafite.
- Bordas discretas.
- Cantos suavemente arredondados.
- Sombras leves.
- Separação visual clara entre áreas.

Glassmorphism pode ser utilizado em elementos flutuantes, tooltips e painéis sobrepostos, mas não deve comprometer a legibilidade.

### 5. TIPOGRAFIA

Adotar uma tipografia moderna, técnica e de excelente legibilidade.

Sugestões:

- Inter: interface geral.
- Manrope: títulos e elementos de destaque.
- JetBrains Mono: endereços IP, MAC, interfaces, métricas e informações técnicas.

Hierarquia:

- Títulos: peso 600 ou 700.
- Subtítulos: peso 500 ou 600.
- Textos: peso 400.
- Informações técnicas: fonte monoespaçada.

Evitar tipografias futuristas excessivamente estilizadas.

### 6. IDENTIDADE DA TOPOLOGIA

A topologia é o principal elemento funcional e visual do StillDude.

Ela deve ter uma identidade própria, preservando a liberdade de organização espacial.

#### Equipamentos

Cada equipamento deve apresentar:

- Ícone representativo de sua categoria.
- Nome.
- Endereço IP.
- Estado operacional.
- Indicador de latência, quando disponível.

Estados visuais:

- Online: indicador verde.
- Warning: indicador âmbar.
- Offline: indicador vermelho.
- Unknown: indicador cinza.

Os equipamentos devem ser visualmente limpos, sem excesso de informações permanentes.

Informações adicionais devem aparecer em tooltips ou painéis de detalhes.

#### Conexões

As conexões devem ser semanticamente diferenciadas.

Sugestão de identidade:

- Ethernet convencional: azul/ciano.
- LACP: violeta.
- Fibra óptica: ciano luminoso.
- Wireless: azul claro com representação diferenciada.
- Conexões indisponíveis: vermelho.
- Conexões degradadas: âmbar.

#### LACP

O LACP merece tratamento visual especial.

Representar o agregado como uma conexão lógica, permitindo visualizar seus membros físicos.

Características:

- Identificação do LAG.
- Quantidade de membros.
- Estado individual de cada membro.
- Capacidade nominal agregada.
- Tráfego de entrada e saída.
- Estado operacional do agregado.

Utilizar o violeta como identidade visual do LACP.

A representação deve deixar evidente a diferença entre a conexão lógica e os enlaces físicos.

#### Fluxo de tráfego

Quando houver dados disponíveis, utilizar animações sutis para representar o fluxo de tráfego.

A intensidade da animação poderá acompanhar a utilização do enlace.

Não utilizar animações constantes e exageradas que prejudiquem a leitura da topologia.

### 7. COMPONENTES DA INTERFACE

Todos os componentes React devem respeitar a identidade visual.

Isso inclui:

- Sidebar.
- Header.
- Dashboard.
- Cards.
- Tabelas.
- Modais.
- Formulários.
- Botões.
- Menus.
- Tooltips.
- Gráficos.
- Painéis de detalhes.
- Indicadores de disponibilidade.
- Componentes de topologia.

Estabelecer tokens de design centralizados para:

- Cores.
- Tipografia.
- Espaçamentos.
- Bordas.
- Raios.
- Sombras.
- Estados.
- Animações.

Evitar estilos isolados e cores hardcoded em componentes.

### 8. DASHBOARD E MONITORAMENTO

O dashboard deve transmitir a sensação de uma central de operações de rede moderna.

Priorizar:

- Visão geral da infraestrutura.
- Quantidade de equipamentos monitorados.
- Disponibilidade.
- Equipamentos com falha.
- Alertas recentes.
- Tráfego agregado.
- Interfaces e enlaces críticos.
- Indicadores históricos.

Utilizar gráficos limpos, com cores coerentes com a identidade.

O roxo e o ciano devem funcionar como cores de destaque, sem dominar todos os gráficos.

### 9. ICONOGRAFIA

Adotar ícones lineares, minimalistas e consistentes.

Preferência por Lucide Icons ou biblioteca equivalente já utilizada pelo projeto.

Os ícones devem ter:

- Traços uniformes.
- Aparência técnica.
- Boa legibilidade em tamanhos pequenos.
- Estados visuais coerentes.

Não misturar estilos de ícones diferentes.

### 10. ANIMAÇÕES E MICROINTERAÇÕES

Utilizar animações para reforçar a percepção de atividade e conectividade.

Exemplos:

- Pulsação discreta dos nós operacionais.
- Transições suaves entre estados.
- Fluxo animado em enlaces com tráfego.
- Destaque temporário em equipamentos selecionados.
- Transições suaves em painéis e modais.

As animações devem ser leves e eficientes.

Respeitar a preferência por redução de movimento do sistema operacional.

### 11. RESPONSIVIDADE E APLICAÇÃO DO LOGO

A identidade deve funcionar em diferentes contextos.

Preparar três versões conceituais do símbolo:

**Versão completa**
- Esfera com iluminação, órbitas e nós.
- Utilizada em apresentações, página institucional e splash screen.

**Versão simplificada**
- Esfera com duas meias-luas e poucos nós.
- Utilizada como ícone da aplicação.

**Versão monocromática**
- Símbolo em uma única cor.
- Utilizada em contextos com restrições visuais.

A versão simplificada deve continuar reconhecível em 32×32 pixels.

Não depender de efeitos de brilho para reconhecer o símbolo.

### 12. DIRETRIZES DE IMPLEMENTAÇÃO

Aplicar esta identidade visual ao projeto React existente.

Antes de modificar a interface:

1. Analisar a estrutura atual do frontend.
2. Identificar os componentes compartilhados.
3. Identificar os estilos e tokens já existentes.
4. Planejar a aplicação da nova identidade sem comprometer funcionalidades.
5. Centralizar os tokens de design.
6. Refatorar os componentes progressivamente.

Não reescrever funcionalidades existentes apenas para alterar a aparência.

Não modificar contratos de API, regras de negócio, estruturas de dados ou integrações sem necessidade.

Preservar a compatibilidade com as funcionalidades existentes, incluindo a importação de bancos exportados do MikroTik The Dude.

### 13. RESULTADO ESPERADO

O StillDude deve transmitir:

- Modernidade.
- Confiabilidade.
- Inteligência de rede.
- Observabilidade.
- Conectividade.
- Continuidade.
- Independência tecnológica.

A interface deve ter aparência de um produto comercial maduro, capaz de ser utilizado por provedores de internet, administradores de redes e equipes NOC.

**Diretriz final:**

A identidade visual deve ser reconhecível sem precisar exibir o nome StillDude.

A esfera tecnológica, suas duas meias-luas e sua rede de conexões devem constituir uma assinatura visual única.

Não transformar a aplicação em uma representação literal da imagem do logo. A imagem deve inspirar o sistema de design, e não ser reproduzida como decoração em todos os componentes.

O objetivo é construir uma plataforma consistente, profissional, elegante e funcional, na qual cada elemento visual tenha uma finalidade.