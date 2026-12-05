# Stage 1: Build Frontend (React + Vite)
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json ./
RUN npm install
COPY frontend/ ./
RUN mkdir -p /app/backend/cmd/noc-server/webdist && npm run build

# Stage 2: Build Backend Go (Binário único estático com frontend embutido)
FROM golang:1.23-alpine AS backend-builder
WORKDIR /app/backend
COPY backend/go.mod ./
RUN go mod download
COPY backend/ ./
COPY --from=frontend-builder /app/backend/cmd/noc-server/webdist ./cmd/noc-server/webdist
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /noc-server ./cmd/noc-server

# Stage 3: Imagem Final Ultra-Leve (Alpine Linux)
FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata iputils
WORKDIR /app
COPY --from=backend-builder /noc-server /usr/local/bin/noc-server

ENV NOC_DATA_DIR=/data
ENV NOC_LISTEN_ADDR=:8080

VOLUME ["/data"]
EXPOSE 8080

ENTRYPOINT ["/usr/local/bin/noc-server"]
