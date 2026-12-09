#!/usr/bin/env bash
set -euo pipefail

# Uso:
#   ./build-multiarch.sh <seu-usuario-dockerhub> [tag]
#   ./build-multiarch.sh --local   (apenas valida o build multi-arch em cache OCI local, sem push)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

MODE="${1:-}"
TAG="${2:-latest}"

if [ -z "$MODE" ]; then
  echo "Uso:"
  echo "  $0 <usuario-dockerhub> [tag]   # Compila e envia para o Docker Hub"
  echo "  $0 --local                     # Compila multi-arch localmente em OCI tar"
  exit 1
fi

# Garante emulador QEMU arm64 registrado no kernel
if [ ! -f /proc/sys/fs/binfmt_misc/qemu-aarch64 ]; then
  echo ">>> Instalando QEMU binfmt (arm64)..."
  docker run --privileged --rm tonistiigi/binfmt --install arm64 >/dev/null
fi

# Garante builder docker-container para multi-arch
if ! docker buildx inspect stilldude-multiarch >/dev/null 2>&1; then
  echo ">>> Criando builder stilldude-multiarch..."
  docker buildx create --name stilldude-multiarch --driver docker-container --bootstrap >/dev/null
fi
docker buildx use stilldude-multiarch

if [ "$MODE" = "--local" ]; then
  mkdir -p /tmp/stilldude-oci
  echo ">>> [1/3] Build multi-arch (amd64 + arm64): stilldude..."
  docker buildx build --network=host --platform linux/amd64,linux/arm64 \
    -t stilldude:latest \
    --output type=oci,dest=/tmp/stilldude-oci/stilldude-multiarch.tar \
    .

  echo ">>> [2/3] Build multi-arch (amd64 + arm64): stilldude-browser..."
  docker buildx build --network=host --platform linux/amd64,linux/arm64 \
    -t stilldude-browser:latest \
    --output type=oci,dest=/tmp/stilldude-oci/stilldude-browser-multiarch.tar \
    ./browser-sidecar

  echo ">>> [3/3] Build amd64: stilldude-winbox..."
  docker buildx build --network=host --platform linux/amd64 \
    -t stilldude-winbox:latest \
    --output type=oci,dest=/tmp/stilldude-oci/stilldude-winbox-amd64.tar \
    ./winbox-sidecar

  ls -lh /tmp/stilldude-oci/
  echo ">>> Builds concluídos com sucesso!"
else
  USER_NS="$MODE"
  echo ">>> [1/3] Build & Push ${USER_NS}/stilldude:${TAG} (linux/amd64, linux/arm64)..."
  docker buildx build --network=host --platform linux/amd64,linux/arm64 \
    -t "${USER_NS}/stilldude:${TAG}" --push .

  echo ">>> [2/3] Build & Push ${USER_NS}/stilldude-browser:${TAG} (linux/amd64, linux/arm64)..."
  docker buildx build --network=host --platform linux/amd64,linux/arm64 \
    -t "${USER_NS}/stilldude-browser:${TAG}" --push ./browser-sidecar

  echo ">>> [3/3] Build & Push ${USER_NS}/stilldude-winbox:${TAG} (linux/amd64)..."
  docker buildx build --network=host --platform linux/amd64 \
    -t "${USER_NS}/stilldude-winbox:${TAG}" --push ./winbox-sidecar

  echo ">>> Todas as imagens publicadas no Docker Hub em ${USER_NS}/stilldude*:${TAG}!"
fi
