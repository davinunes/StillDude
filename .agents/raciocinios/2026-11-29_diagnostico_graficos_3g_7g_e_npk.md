# Diagnóstico Técnico: Limitação de 3G/7G nos Gráficos e Viabilidade de Modificação de NPK

- **Data:** 2026-11-29
- **Tópico:** Rollover de Tráfego em 10G (3G vs 7G) e Assinatura de Pacotes NPK no MikroTik RouterOS

---

## 1. Por que o Gráfico do The Dude Roleta em 3G (e em 7G em outra instalação)?

### 1.1 A Causa Raiz Matemática
A anomalia relatada pelo usuário:
> *"Parece que o dude roleta os valores em 3G. Ou seja, um consumo de uma interface em 10G, em vez de mostrar 10G, mostra 1G (3 + 3 + 3 + 1). Entretanto, por algum motivo, tenho uma unica instalação onde ele consegue mostrar até 7G. Fazendo com que um consumo de 10G apareça como 3G."*

Essa é a clássica limitação de **SNMP Counter32** (RFC 1213) combinada com o **Intervalo de Polling (Polling Interval)** do The Dude!

Um contador SNMP de 32 bits (`Counter32`) armazena valores de $0$ a $2^{32} - 1$ octetos (bytes):
$$2^{32} = 4.294.967.296 \text{ bytes}$$

Se convertermos esses bytes para bits:
$$4.294.967.296 \times 8 = 34.359.738.368 \text{ bits} \approx 34,36 \text{ Gb}$$

### 1.2 O Impacto do Intervalo de Polling
O The Dude calcula a taxa de tráfego (`InBitRate` / `OutBitRate`) calculando o delta entre duas coletas consecutivas dividido pelo tempo decorrido $\Delta t$:
$$\text{Taxa Máxima sem Overflow} = \frac{2^{32} \times 8}{\Delta t}$$

1. **Instalação com Polling Padrão de 10 segundos ($\Delta t = 10\text{s}$):**
   $$\text{Taxa Máxima} = \frac{34,359 \text{ Gb}}{10 \text{ s}} = \mathbf{3,435 \text{ Gbps} \approx 3,4\text{G}}$$
   - Quando o tráfego atinge **10 Gbps**, em 10 segundos trafegam 100 Gb ($\approx 12,5$ GB).
   - O contador de 32 bits transborda quase 3 vezes completas ($3 \times 3,435\text{G} = 10,3\text{G}$).
   - O The Dude calcula apenas a diferença residual: $10\text{G} - 3 \times 3,435\text{G}$, resultando exatamente em **~1 Gbps exibido** no gráfico!

2. **Instalação com Polling Reduzido para 5 segundos ($\Delta t = 5\text{s}$):**
   $$\text{Taxa Máxima} = \frac{34,359 \text{ Gb}}{5 \text{ s}} = \frac{34,359 \text{ Gb}}{5 \text{ s}} = \mathbf{6,872 \text{ Gbps} \approx 7\text{G}}$$
   - O contador agora aguenta até **6,87 Gbps (~7G)** antes de transbordar entre duas coletas consecutivas.
   - Em um tráfego de **10 Gbps**, o contador transborda 1 vez ($10\text{G} - 6,87\text{G} = \mathbf{3,13\text{G}}$ exibido no gráfico)!

### 1.3 A Solução Técnica
Para interfaces 10G, 40G ou 100G:
1. O dispositivo deve estar usando **SNMP v2c ou v3** (o SNMP v1 não suporta contadores de 64 bits).
2. O The Dude deve ser configurado para usar contadores **Counter64** (`ifHCInOctets` / `ifHCOutOctets` sob OID `1.3.6.1.2.1.31.1.1.1.6` e `1.3.6.1.2.1.31.1.1.1.10` da RFC 2863 / IF-MIB).
3. Isso pode ser resolvido por meio de:
   - Configuração de **Data Source** ou **Function** customizada no The Dude (`snmp_get_64` ou probe com OID HC).
   - Ajuste das propriedades dos Links de 10G no The Dude para apontar para os contadores High Capacity.

---

## 2. É possível modificar o pacote NPK e reinstalar no RouterOS?

### 2.1 A Proteção de Assinatura Digital do RouterOS
- Os arquivos `.npk` contêm uma assinatura digital criptográfica (RSA / Ed25519) emitida pela MikroTik.
- Ao reiniciar o RouterOS com um pacote novo ou atualizado em `/`, o bootloader (`RouterBOOT`) e o kernel validam a assinatura contra a chave pública gravada na memória de boot.
- Se descompactarmos o NPK, alterarmos o binário `dudes` e empacotarmos novamente sem a chave privada da MikroTik, o RouterOS rejeita o pacote na inicialização com status de **pacote quebrado / assinatura inválida**.

### 2.2 Alternativas Viáveis
1. **Ambiente CHR (Cloud Hosted Router) em VM:**
   - Em uma VM x86/KVM, a partição do sistema pode ser montada externamente para substituir o binário `dudes` diretamente no filesystem raiz do RouterOS, contornando a validação de instalação do NPK.
2. **Container Docker nativo do RouterOS v7 (`/container`):**
   - O RouterOS v7 tem suporte nativo a containers OCI. Podemos rodar um servidor de monitoramento aprimorado em um container dentro do próprio RouterOS.
3. **Servidor Externo Linux/Docker:**
   - Executar o servidor modificado em uma VM Linux dedicada, que lê o banco `dude.db` e atende aos clientes com performance e escalabilidade muito superiores.
