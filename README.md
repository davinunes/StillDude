<p align="center">
  <img src="docs/img/logo.png" alt="StillDude" width="160">
</p>

# StillDude — NOC Topology

**Sucessor espiritual do The Dude da MikroTik.** Plataforma leve de monitoramento e topologia visual de redes, em binário único **Go + SQLite (WAL)** com frontend **React/SVG** embutido.

O StillDude nasceu depois que a MikroTik anunciou a descontinuidade definitiva do The Dude. O objetivo é preservar a agilidade visual dos mapas de topologia, a descoberta SNMP e a compatibilidade com bancos `dude.db`, com uma arquitetura moderna: métricas 64-bit, DDM multi-vendor, RBAC por Tenant, **Terminal SSH Web**, **WinBox v4 Web** e **Navegador Remoto**.

> Neste projeto o desenvolvedor atuou como **Arquiteto de Software e Redes** (visão de produto, regras reais de operação de provedor/NOC e validação em campo). **Toda a codificação, refatoração e testes foram assistidos por IA (Antigravity / Gemini)**, demonstrando a velocidade e a precisão da engenharia assistida por IA.

- Créditos & idealização: **Digital Innovation Tecnologia** — CNPJ 61.733.714/0001-01 (sócio idealizador e patrocinador da iniciativa).
- Repositório: <https://github.com/davinunes/StillDude>
- Wiki & FAQ: [docs/WIKI_FAQ.md](docs/WIKI_FAQ.md)

---

## Arquitetura

| Componente | Imagem | Porta | Função |
| :-- | :-- | :-- | :-- |
| `stilldude` | `<usuario>/stilldude` | 8080 | Servidor principal (API + UI + SQLite) |
| `stilldude-winbox` | `<usuario>/stilldude-winbox` | 6080 (noVNC) / 6081 (launcher) | Sidecar WinBox v4 (Xvfb + openbox + x11vnc + noVNC) |
| `stilldude-browser` | `<usuario>/stilldude-browser` | 6080 (noVNC) / 6081 (launcher) | Sidecar Chromium remoto (mesma pilha gráfica) |

Os sidecars são **opcionais**. Defina as URLs como `disabled` para desativá-los (o servidor principal funciona sozinho).

> **Consumo de recursos dos sidecars:** cada sidecar é **uma única instância compartilhada** (um Xvfb, um x11vnc e um único processo WinBox/Chromium). Um novo "launch" encerra o processo anterior. Ou seja, o custo é fixo por sidecar, e **abrir uma segunda sessão substitui a primeira** — não há uma instância por janela. Para sessões simultâneas, é preciso escalar os sidecars (ver "Limitações").

---

## Variáveis de ambiente

| Variável | Padrão | Descrição |
| :-- | :-- | :-- |
| `NOC_DATA_DIR` | `/data` | Diretório do banco SQLite (`noc.db`) |
| `NOC_LISTEN_ADDR` | `:8080` | Endereço/porta de escuta HTTP |
| `NOC_MASTER_KEY` | — (**obrigatória**) | Chave mestre que cifra o cofre de credenciais. **Troque e guarde-a!** |
| `NOC_ADMIN_USER` | `admin` | Usuário administrador inicial |
| `NOC_ADMIN_PASS` | `admin` | Senha do administrador inicial |
| `NOC_ADMIN_SYNC` | `false` | `true` força a senha da ENV a cada inicialização |
| `NOC_WINBOX_URL` | `http://winbox-web:6080` | noVNC do sidecar WinBox (`disabled` desativa) |
| `NOC_WINBOX_LAUNCHER_URL` | `http://winbox-web:6081` | API de launch do sidecar WinBox |
| `NOC_BROWSER_URL` | `http://browser-web:6080` | noVNC do sidecar Chromium (`disabled` desativa) |
| `NOC_BROWSER_LAUNCHER_URL` | `http://browser-web:6081` | API de launch do sidecar Chromium |
| `TZ` | `America/Sao_Paulo` | Fuso horário |

O container principal precisa da capability `NET_RAW` (ping ICMP).

> ⚠️ Em produção, troque `NOC_MASTER_KEY` e a senha padrão `admin/admin` no primeiro acesso.

---

## Deploy

Acesso padrão após subir: `http://<host>:8080` — usuário `admin`, senha `admin` (ou o que definir em `NOC_ADMIN_*`).

### 1. Docker (imagens do Docker Hub)

Servidor isolado, sem sidecars:

```bash
docker run -d --name stilldude --restart unless-stopped \
  -p 8080:8080 \
  -v stilldude_data:/data \
  --cap-add NET_RAW \
  -e TZ=America/Sao_Paulo \
  -e NOC_MASTER_KEY='troque-por-uma-chave-forte' \
  -e NOC_ADMIN_USER=admin -e NOC_ADMIN_PASS='troque-a-senha' \
  -e NOC_WINBOX_URL=disabled -e NOC_BROWSER_URL=disabled \
  <usuario>/stilldude:latest
```

### 2. Docker Compose / Portainer (com sidecars)

Arquivo pronto: [`noc-server/deploy/portainer-stack.yml`](noc-server/deploy/portainer-stack.yml) (cole em *Stacks → Web editor* no Portainer ou use `docker compose`).

```yaml
services:
  stilldude:
    image: ${DOCKERHUB_USER:-seuusuario}/stilldude:${TAG:-latest}
    container_name: stilldude
    restart: unless-stopped
    ports:
      - "${STILLDUDE_PORT:-8080}:8080"
    volumes:
      - stilldude_data:/data
    environment:
      - TZ=${TZ:-America/Sao_Paulo}
      - NOC_DATA_DIR=/data
      - NOC_LISTEN_ADDR=:8080
      - NOC_MASTER_KEY=${NOC_MASTER_KEY:?Defina NOC_MASTER_KEY}
      - NOC_ADMIN_USER=${NOC_ADMIN_USER:-admin}
      - NOC_ADMIN_PASS=${NOC_ADMIN_PASS:-admin}
      - NOC_ADMIN_SYNC=${NOC_ADMIN_SYNC:-false}
      - NOC_WINBOX_URL=http://stilldude-winbox:6080
      - NOC_WINBOX_LAUNCHER_URL=http://stilldude-winbox:6081
      - NOC_BROWSER_URL=http://stilldude-browser:6080
      - NOC_BROWSER_LAUNCHER_URL=http://stilldude-browser:6081
    cap_add: [NET_RAW]
    depends_on: [stilldude-winbox, stilldude-browser]

  stilldude-winbox:
    image: ${DOCKERHUB_USER:-seuusuario}/stilldude-winbox:${TAG:-latest}
    container_name: stilldude-winbox
    restart: unless-stopped
    shm_size: "512m"

  stilldude-browser:
    image: ${DOCKERHUB_USER:-seuusuario}/stilldude-browser:${TAG:-latest}
    container_name: stilldude-browser
    restart: unless-stopped
    shm_size: "1g"

volumes:
  stilldude_data:
```

```bash
export DOCKERHUB_USER=seuusuario NOC_MASTER_KEY='chave-forte'
docker compose -f noc-server/deploy/portainer-stack.yml up -d
```

Para HTTPS automático (Let's Encrypt) use o `noc-server/docker-compose.yml` + [`Caddyfile`](noc-server/Caddyfile), que inclui o container `caddy`. Defina `CADDY_DOMAINS` no `.env` (ver [`.env.example`](noc-server/.env.example)). Os sidecars **não devem** ser expostos diretamente à internet: o acesso passa pelo servidor principal, que valida a sessão.

### 3. Build das imagens (multi-arch amd64/arm64)

```bash
cd noc-server
./build-multiarch.sh <usuario-dockerhub> [tag]   # compila e envia ao Docker Hub
```

Ou localmente: `docker compose -f noc-server/docker-compose.yml up -d --build`.

### 4. Kubernetes / k3s

Manifesto único (PVC + Deployments + Services): [`noc-server/deploy/k8s-all-in-one.yaml`](noc-server/deploy/k8s-all-in-one.yaml).

```bash
# Ajuste image: seuusuario/... e NOC_MASTER_KEY (ideal: usar Secret)
kubectl create namespace stilldude
kubectl -n stilldude apply -f noc-server/deploy/k8s-all-in-one.yaml
kubectl -n stilldude get pods,svc
kubectl -n stilldude port-forward svc/stilldude 8080:8080   # teste rápido
```

No k3s, exponha com o Traefik embutido via `Ingress` apontando para o Service `stilldude:8080` (o modo `Recreate` + PVC `ReadWriteOnce` exige **1 réplica**). Se quiser os sidecars desligados, remova seus Deployments/Services e use `disabled` nas variáveis `NOC_*_URL`.

### 5. Bare-metal (sem Docker)

Requisitos de build: **Node 22+** e **Go 1.23+**.

```bash
git clone https://github.com/davinunes/StillDude.git && cd StillDude/noc-server

# 1) Frontend -> gera backend/cmd/noc-server/webdist
cd frontend && npm install && npm run build && cd ..

# 2) Backend (binário único, sem CGO)
cd backend && CGO_ENABLED=0 go build -ldflags="-s -w" -o ../noc-server ./cmd/noc-server && cd ..

# 3) Execução
export NOC_DATA_DIR=/var/lib/stilldude NOC_LISTEN_ADDR=:8080 \
       NOC_MASTER_KEY='chave-forte' NOC_WINBOX_URL=disabled NOC_BROWSER_URL=disabled
mkdir -p $NOC_DATA_DIR
sudo setcap cap_net_raw+ep ./noc-server   # permite ICMP sem root
./noc-server
```

Exemplo de serviço `systemd` (`/etc/systemd/system/stilldude.service`):

```ini
[Unit]
Description=StillDude NOC
After=network-online.target

[Service]
ExecStart=/opt/stilldude/noc-server
Environment=NOC_DATA_DIR=/var/lib/stilldude NOC_LISTEN_ADDR=:8080
Environment=NOC_MASTER_KEY=chave-forte NOC_WINBOX_URL=disabled NOC_BROWSER_URL=disabled
AmbientCapabilities=CAP_NET_RAW
Restart=always

[Install]
WantedBy=multi-user.target
```

Os sidecars (WinBox/Chromium) são recomendados via Docker; rodá-los sem container exige replicar os Dockerfiles em [`winbox-sidecar`](noc-server/winbox-sidecar) e [`browser-sidecar`](noc-server/browser-sidecar).

### Verificação e backup

```bash
curl -sS http://localhost:8080/api/health
```

Todo o estado fica em `NOC_DATA_DIR` (`noc.db`). Faça backup desse diretório **e guarde a `NOC_MASTER_KEY`** — sem ela as credenciais do cofre não podem ser decifradas.

---

## Apoie o projeto ☕

Se o StillDude ajuda a manter sua rede no ar, considere apoiar a evolução contínua do projeto via **PIX**:

<p align="center">
  <img src="docs/img/pix-qrcode.png" alt="QR Code PIX StillDude" width="220">
</p>

- **Chave PIX (aleatória):** `add68b02-adfc-49a8-be03-9f24d2dfe86c`
- **Favorecido:** Digital Innovation Tec — Brasília
- **PIX Copia e Cola:** [docs/img/pix-copia-e-cola.txt](docs/img/pix-copia-e-cola.txt)

```
00020126920014br.gov.bcb.pix0136add68b02-adfc-49a8-be03-9f24d2dfe86c0230Contribuicao projeto StillDude5204000053039865802BR5922DIGITAL INNOVATION TEC6008BRASILIA62130509STILLDUDE6304FFB9
```

---

## Documentação

- [Wiki & FAQ operacional](docs/WIKI_FAQ.md)
- [Paleta de cores / identidade visual](docs/PALETA_CORES.md)
