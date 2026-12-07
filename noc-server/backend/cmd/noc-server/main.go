package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"embed"
	"encoding/pem"
	"flag"
	"io/fs"
	"log"
	"math/big"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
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
	rekeyMode := flag.Bool("rekey", false, "Rotaciona a NOC_MASTER_KEY recriptografando segredos em noc.db e encerra")
	oldKeyFlag := flag.String("old-key", "", "Chave mestra atual (opcional: usa NOC_MASTER_KEY do ambiente se omitida)")
	newKeyFlag := flag.String("new-key", "", "Nova chave mestra a ser aplicada")
	flag.Parse()

	dataDir := getEnv("NOC_DATA_DIR", "/data")
	listenAddr := getEnv("NOC_LISTEN_ADDR", ":8080")
	masterKey := getEnv("NOC_MASTER_KEY", "dev-change-this-master-key-in-prod")

	store, err := db.Open(dataDir)
	if err != nil {
		log.Fatalf("[FATAL] falha ao inicializar bancos SQLite: %v", err)
	}
	defer store.Close()

	if *rekeyMode {
		oldK := *oldKeyFlag
		if oldK == "" {
			oldK = masterKey
		}
		if *newKeyFlag == "" {
			log.Fatalf("[FATAL] informe -new-key=\"NOVA_CHAVE\" ao usar -rekey")
		}
		oldCipher, err := vault.NewCipher(oldK)
		if err != nil {
			log.Fatalf("[FATAL] chave antiga inválida: %v", err)
		}
		newCipher, err := vault.NewCipher(*newKeyFlag)
		if err != nil {
			log.Fatalf("[FATAL] nova chave inválida: %v", err)
		}
		sum, err := db.RekeyNocDB(store.Noc, oldCipher, newCipher)
		if err != nil {
			log.Fatalf("[FATAL] falha na rotação de chave: %v", err)
		}
		log.Printf("[REKEY] Sucesso! Recriptografados: %d credenciais, %d chaves SSH, %d perfis SNMP, %d canais de alerta.",
			sum.Credentials, sum.SSHKeys, sum.SNMPProfiles, sum.Notifications)
		log.Printf("[REKEY] Agora atualize NOC_MASTER_KEY para a nova chave no docker-compose.yml e execute: docker compose up -d")
		return
	}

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

	router := srv.Router(staticHandler)
	httpServer := &http.Server{
		Addr:              listenAddr,
		Handler:           router,
		ReadHeaderTimeout: 15 * time.Second,
		WriteTimeout:      5 * time.Minute,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("[NOC-SERVER] HTTP escutando em %s (dados em %s)", listenAddr, dataDir)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[FATAL] erro HTTP: %v", err)
		}
	}()

	var httpsServer *http.Server
	if tlsAddr := os.Getenv("NOC_TLS_ADDR"); tlsAddr != "" {
		certPath, keyPath, err := ensureSelfSignedTLS(dataDir)
		if err != nil {
			log.Printf("[WARN] falha ao preparar TLS em %s: %v", tlsAddr, err)
		} else {
			httpsServer = &http.Server{
				Addr:              tlsAddr,
				Handler:           router,
				ReadHeaderTimeout: 15 * time.Second,
				WriteTimeout:      5 * time.Minute,
				IdleTimeout:       120 * time.Second,
			}
			go func() {
				log.Printf("[NOC-SERVER] HTTPS escutando em %s", tlsAddr)
				if err := httpsServer.ListenAndServeTLS(certPath, keyPath); err != nil && err != http.ErrServerClosed {
					log.Printf("[WARN] erro HTTPS: %v", err)
				}
			}()
		}
	}

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	log.Println("[NOC-SERVER] encerrando graciosamente...")
	pollerCancel()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(ctx)
	if httpsServer != nil {
		_ = httpsServer.Shutdown(ctx)
	}
}

func ensureSelfSignedTLS(dataDir string) (string, string, error) {
	certPath := filepath.Join(dataDir, "tls-cert.pem")
	keyPath := filepath.Join(dataDir, "tls-key.pem")
	if _, err := os.Stat(certPath); err == nil {
		if _, kerr := os.Stat(keyPath); kerr == nil {
			return certPath, keyPath, nil
		}
	}
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return "", "", err
	}
	serial, _ := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	tmpl := x509.Certificate{
		SerialNumber: serial,
		Subject:      pkix.Name{CommonName: "StillDude NOC"},
		NotBefore:    time.Now().Add(-1 * time.Hour),
		NotAfter:     time.Now().Add(10 * 365 * 24 * time.Hour),
		KeyUsage:     x509.KeyUsageKeyEncipherment | x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		IPAddresses:  []net.IP{net.ParseIP("127.0.0.1")},
		DNSNames:     []string{"localhost", "stilldude"},
	}
	der, err := x509.CreateCertificate(rand.Reader, &tmpl, &tmpl, &priv.PublicKey, priv)
	if err != nil {
		return "", "", err
	}
	cf, err := os.OpenFile(certPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return "", "", err
	}
	_ = pem.Encode(cf, &pem.Block{Type: "CERTIFICATE", Bytes: der})
	_ = cf.Close()

	kb, err := x509.MarshalECPrivateKey(priv)
	if err != nil {
		return "", "", err
	}
	kf, err := os.OpenFile(keyPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return "", "", err
	}
	_ = pem.Encode(kf, &pem.Block{Type: "EC PRIVATE KEY", Bytes: kb})
	_ = kf.Close()
	return certPath, keyPath, nil
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
