---
name: infra_vms_ssh
description: Mapa de VMs, IPs, acessos SSH, diretórios remotos e fluxo exato de build e deploy para produção (Alpine) e servidor local (Docker) do StillDude.
---

# Infraestrutura, VMs e Acessos SSH — StillDude

Este documento centraliza os acessos e procedimentos operacionais das VMs usadas no desenvolvimento, build e produção do **StillDude**.

> [!CAUTION]
> **Segurança:** A chave privada `id_rsa.priv` fica apenas na raiz local do workspace (`e:\DEV\mikrotik\id_rsa.priv`) e **nunca** deve ser commitada no repositório Git.

---

## 1. Resumo das Máquinas

| Função | Host / IP | OS | Usuário | Chave SSH | Diretório Remoto |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Build & Dev Local** | `192.168.4.3` | Linux | `root` | `e:\DEV\mikrotik\id_rsa.priv` | `/opt/noc-server` |
| **Produção (Alpine)** | `172.24.211.249` | Alpine Linux | `root` | `e:\DEV\mikrotik\id_rsa.priv` | `/opt/stilldude` |

### Domínios e IPs Públicos (Produção)
- **FQDNs configurados no Caddy:** `dude.davinunes.eti.br`, `dude.digitalinovation.com.br`
- **IPv4 público:** `143.208.72.6`
- **IPv6 público:** `2804:2b28:0:8::d6de`

---

## 2. VM de Build e Dev Local (`192.168.4.3`)

- **Acesso SSH:**
  ```powershell
  ssh -i e:\DEV\mikrotik\id_rsa.priv -o StrictHostKeyChecking=no root@192.168.4.3
  ```
- **Serviços ativos:** `noc-server` (`0.0.0.0:8080->8080`), `winbox-web`, `browser-web`.
- **Observações importantes:**
  - `/opt/noc-server` **não é** um repositório Git; os arquivos editados no Windows devem ser sincronizados via `scp`.
  - É nesta VM que rodam `docker build` (Node/Vite + Go) e `docker save`.

### Sincronizar arquivos e compilar imagem
```powershell
# Exemplo enviando arquivo alterado para a VM de build
scp -i e:\DEV\mikrotik\id_rsa.priv -o StrictHostKeyChecking=no e:\DEV\mikrotik\noc-server\frontend\src\App.tsx root@192.168.4.3:/opt/noc-server/frontend/src/App.tsx

# Compilar imagem Docker e gerar tarball
ssh -i e:\DEV\mikrotik\id_rsa.priv -o StrictHostKeyChecking=no root@192.168.4.3 "cd /opt/noc-server && docker build --network=host -t noc-server-noc-server:latest . && docker save noc-server-noc-server:latest | gzip > /tmp/noc-server.tar.gz"
```

---

## 3. Servidor de Produção Alpine (`172.24.211.249`)

- **Acesso SSH:**
  ```powershell
  ssh -i e:\DEV\mikrotik\id_rsa.priv -o StrictHostKeyChecking=no root@172.24.211.249
  ```
- **Containers:**
  - `noc-caddy` (`caddy:2-alpine`): portas `80/tcp`, `443/tcp`, `443/udp`, proxy reverso SSL automático (Let's Encrypt) usando `/opt/stilldude/Caddyfile`.
  - `stilldude` (`noc-server-noc-server:latest`): escuta em `127.0.0.1:8080:8080` (`NOC_LISTEN_ADDR=:8080`), com sidecars desabilitados (`NOC_WINBOX_URL=disabled`, `NOC_BROWSER_URL=disabled`).
- **Banco de dados:** `/opt/stilldude/data/noc.db` (SQLite com `sqlite3` instalado no host).

> [!IMPORTANT]
> **SCP no Alpine (`172.24.211.249`):** Use **sempre `scp -O`** (protocolo legado). O SFTP padrão trava neste host Alpine.

### Pipeline de Deploy (Build VM -> Windows -> Alpine Prod)
```powershell
scp -i e:\DEV\mikrotik\id_rsa.priv -o StrictHostKeyChecking=no root@192.168.4.3:/tmp/noc-server.tar.gz $env:TEMP\noc-server.tar.gz
scp -O -i e:\DEV\mikrotik\id_rsa.priv -o StrictHostKeyChecking=no $env:TEMP\noc-server.tar.gz root@172.24.211.249:/tmp/noc-server.tar.gz
Remove-Item $env:TEMP\noc-server.tar.gz -ErrorAction SilentlyContinue

ssh -i e:\DEV\mikrotik\id_rsa.priv -o StrictHostKeyChecking=no root@172.24.211.249 "gunzip -c /tmp/noc-server.tar.gz | docker load && rm -f /tmp/noc-server.tar.gz && cd /opt/stilldude && docker compose up -d --force-recreate noc-server && docker image prune -f && docker ps --format '{{.Names}} {{.Status}}'"
```

### Validação pós-deploy
```powershell
curl.exe -sS https://dude.davinunes.eti.br/api/health
curl.exe -sS https://dude.digitalinovation.com.br/api/health
```
