# Stage 1: Build Frontend (React + Vite) na plataforma do host para velocidade máxima
FROM --platform=$BUILDPLATFORM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json ./
RUN npm install
COPY frontend/ ./
RUN mkdir -p /app/backend/cmd/noc-server/webdist && npm run build

# Stage 2: Build Backend Go (Cross-compile nativo para amd64 / arm64)
FROM --platform=$BUILDPLATFORM golang:1.23-alpine AS backend-builder
ARG TARGETOS
ARG TARGETARCH
WORKDIR /app/backend
COPY backend/ ./
COPY --from=frontend-builder /app/backend/cmd/noc-server/webdist ./cmd/noc-server/webdist
RUN echo "Building noc-server for ${TARGETOS}/${TARGETARCH}" && \
    go mod tidy && \
    CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} go build -ldflags="-s -w" -o /noc-server ./cmd/noc-server

# Stage 3: Imagem Final Ultra-Leve (Alpine Linux multi-arch)
FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata iputils
WORKDIR /app
COPY --from=backend-builder /noc-server /usr/local/bin/noc-server

ENV TZ=America/Sao_Paulo \
    NOC_DATA_DIR=/data \
    NOC_LISTEN_ADDR=:8080

VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health >/dev/null 2>&1 || exit 1

ENTRYPOINT ["/usr/local/bin/noc-server"]
