package main

import (
	"context"
	"embed"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"noc-server/internal/api"
	"noc-server/internal/db"
	"noc-server/internal/poller"
	"noc-server/internal/vault"
)

//go:embed all:webdist
var embeddedFrontend embed.FS

func main() {
	dataDir := getEnv("NOC_DATA_DIR", "/data")
	listenAddr := getEnv("NOC_LISTEN_ADDR", ":8080")
	masterKey := getEnv("NOC_MASTER_KEY", "dev-change-this-master-key-in-prod")

	store, err := db.Open(dataDir)
	if err != nil {
		log.Fatalf("[FATAL] falha ao inicializar bancos SQLite: %v", err)
	}
	defer store.Close()

	cipher, err := vault.NewCipher(masterKey)
	if err != nil {
		log.Fatalf("[FATAL] falha ao inicializar cofre AES-256-GCM: %v", err)
	}

	var staticHandler http.Handler
	if subFS, err := fs.Sub(embeddedFrontend, "webdist"); err == nil {
		staticHandler = http.FileServer(http.FS(subFS))
	}

	srv := api.NewServer(store, cipher)
	pollerCtx, pollerCancel := context.WithCancel(context.Background())
	defer pollerCancel()
	mgr := poller.NewManager(store, cipher)
	go mgr.Start(pollerCtx)

	httpServer := &http.Server{
		Addr:              listenAddr,
		Handler:           srv.Router(staticHandler),
		ReadHeaderTimeout: 15 * time.Second,
		WriteTimeout:      5 * time.Minute,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("[NOC-SERVER] escutando em %s (dados em %s)", listenAddr, dataDir)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[FATAL] erro HTTP: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	log.Println("[NOC-SERVER] encerrando graciosamente...")
	pollerCancel()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(ctx)
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
