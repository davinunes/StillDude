package api

import (
	"compress/gzip"
	"database/sql"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/gorilla/websocket"
	"golang.org/x/crypto/ssh"
)

var wsUpgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool { return true },
}

var safeFilenameRe = regexp.MustCompile(`[^a-zA-Z0-9._-]+`)

func sanitizeLogPart(s string) string {
	s = strings.TrimSpace(s)
	s = safeFilenameRe.ReplaceAllString(s, "_")
	s = strings.Trim(s, "_")
	if s == "" {
		return "unknown"
	}
	if len(s) > 40 {
		s = s[:40]
	}
	return s
}

type termRecorder struct {
	mu       sync.Mutex
	file     *os.File
	rawPath  string
	sessID   int64
	storeDir string
	server   *Server
}

func (s *Server) startTermRecorder(devID int64, proto, username, startedBy string) *termRecorder {
	var devName, devIP string
	_ = s.store.Noc.QueryRow(`SELECT name, primary_ip FROM devices WHERE id = ?`, devID).Scan(&devName, &devIP)
	logDir := filepath.Join(s.store.DataDir, "terminal_logs")
	if err := os.MkdirAll(logDir, 0o750); err != nil {
		return nil
	}
	now := time.Now()
	fname := fmt.Sprintf("dev%d_%s_%s_%s_%s.log",
		devID,
		sanitizeLogPart(devName),
		sanitizeLogPart(devIP),
		now.Format("20060102-150405"),
		sanitizeLogPart(proto),
	)
	fullPath := filepath.Join(logDir, fname)
	f, err := os.OpenFile(fullPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o640)
	if err != nil {
		return nil
	}
	_, _ = fmt.Fprintf(f, "=== StillDude Terminal Session (%s) ===\nDevice: %s (%s) [ID %d]\nUser: %s | Operator: %s\nStarted: %s\n==========================================\n\n",
		strings.ToUpper(proto), devName, devIP, devID, username, startedBy, now.Format(time.RFC3339))

	res, err := s.store.Noc.Exec(
		`INSERT INTO terminal_sessions (device_id, device_name, device_ip, protocol, username, started_by, started_at, file_path, size_bytes, compressed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
		devID, devName, devIP, proto, username, startedBy, now.Unix(), fname,
	)
	var sid int64
	if err == nil {
		sid, _ = res.LastInsertId()
	}
	return &termRecorder{
		file:     f,
		rawPath:  fullPath,
		sessID:   sid,
		storeDir: logDir,
		server:   s,
	}
}

func (tr *termRecorder) Write(p []byte) {
	if tr == nil || len(p) == 0 {
		return
	}
	tr.mu.Lock()
	defer tr.mu.Unlock()
	if tr.file != nil {
		_, _ = tr.file.Write(p)
	}
}

func (tr *termRecorder) CloseAndCompress() {
	if tr == nil {
		return
	}
	tr.mu.Lock()
	f := tr.file
	tr.file = nil
	tr.mu.Unlock()

	if f != nil {
		_ = f.Close()
	}

	ended := time.Now().Unix()
	gzPath := tr.rawPath + ".gz"
	compressed := 0
	finalName := filepath.Base(tr.rawPath)
	var finalSize int64

	if src, err := os.Open(tr.rawPath); err == nil {
		if dst, cerr := os.OpenFile(gzPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o640); cerr == nil {
			gw := gzip.NewWriter(dst)
			_, cpErr := io.Copy(gw, src)
			_ = gw.Close()
			_ = dst.Close()
			_ = src.Close()
			if cpErr == nil {
				_ = os.Remove(tr.rawPath)
				compressed = 1
				finalName = filepath.Base(gzPath)
				if st, serr := os.Stat(gzPath); serr == nil {
					finalSize = st.Size()
				}
			} else {
				_ = os.Remove(gzPath)
			}
		} else {
			_ = src.Close()
		}
	}
	if compressed == 0 {
		if st, serr := os.Stat(tr.rawPath); serr == nil {
			finalSize = st.Size()
		}
	}

	if tr.sessID > 0 && tr.server != nil {
		_, _ = tr.server.store.Noc.Exec(
			`UPDATE terminal_sessions SET ended_at = ?, file_path = ?, size_bytes = ?, compressed = ? WHERE id = ?`,
			ended, finalName, finalSize, compressed, tr.sessID,
		)
	}
}

func (s *Server) buildDeviceSSHConfig(devID int64, userOverride string) (string, *ssh.ClientConfig, string, error) {
	var ip string
	var sshPort int
	if err := s.store.Noc.QueryRow(`SELECT primary_ip, ssh_port FROM devices WHERE id = ?`, devID).Scan(&ip, &sshPort); err != nil || ip == "" {
		return "", nil, "", fmt.Errorf("dispositivo não encontrado")
	}
	if sshPort <= 0 {
		sshPort = 22
	}

	var username, password, sshKey string
	var pEnc, kEnc []byte
	var keyID sql.NullInt64
	if err := s.store.Noc.QueryRow(`SELECT username, password_enc, ssh_key_enc, ssh_key_id FROM device_credentials WHERE device_id = ?`, devID).Scan(&username, &pEnc, &kEnc, &keyID); err == nil {
		if dec, derr := s.cipher.Decrypt(pEnc); derr == nil {
			password = string(dec)
		}
		if len(kEnc) > 0 {
			if dec, derr := s.cipher.Decrypt(kEnc); derr == nil {
				sshKey = string(dec)
			}
		} else if keyID.Valid && keyID.Int64 > 0 {
			var gkEnc []byte
			if err := s.store.Noc.QueryRow(`SELECT key_enc FROM ssh_keys WHERE id = ?`, keyID.Int64).Scan(&gkEnc); err == nil {
				if dec, derr := s.cipher.Decrypt(gkEnc); derr == nil {
					sshKey = string(dec)
				}
			}
		}
	}

	if userOverride != "" {
		username = userOverride
	}
	if username == "" {
		username = "admin"
	}

	var authMethods []ssh.AuthMethod
	var warn string
	if sshKey != "" {
		normKey := strings.TrimSpace(strings.ReplaceAll(sshKey, "\r\n", "\n")) + "\n"
		if signer, serr := ssh.ParsePrivateKey([]byte(normKey)); serr == nil {
			authMethods = append(authMethods, ssh.PublicKeys(signer))
		} else {
			warn = fmt.Sprintf("[AVISO] Chave SSH inválida ou com passphrase: %v", serr)
		}
	}
	if password != "" {
		authMethods = append(authMethods, ssh.Password(password))
		authMethods = append(authMethods, ssh.KeyboardInteractive(func(user, instruction string, questions []string, echos []bool) ([]string, error) {
			ans := make([]string, len(questions))
			for i := range questions {
				ans[i] = password
			}
			return ans, nil
		}))
	}

	cfg := &ssh.ClientConfig{
		User:            username,
		Auth:            authMethods,
		HostKeyCallback: ssh.InsecureIgnoreHostKey(),
		HostKeyAlgorithms: []string{
			ssh.KeyAlgoED25519,
			ssh.KeyAlgoECDSA521,
			ssh.KeyAlgoECDSA384,
			ssh.KeyAlgoECDSA256,
			ssh.KeyAlgoRSASHA512,
			ssh.KeyAlgoRSASHA256,
			ssh.KeyAlgoRSA,
		},
		Timeout: 6 * time.Second,
	}
	return net.JoinHostPort(ip, strconv.Itoa(sshPort)), cfg, warn, nil
}

func (s *Server) runDeviceSSHCommand(devID int64, cmd string) (string, error) {
	addr, cfg, warn, err := s.buildDeviceSSHConfig(devID, "")
	if err != nil {
		return "", err
	}
	client, err := ssh.Dial("tcp", addr, cfg)
	if err != nil {
		if warn != "" {
			return "", fmt.Errorf("%s\n%w", warn, err)
		}
		return "", err
	}
	defer client.Close()

	session, err := client.NewSession()
	if err != nil {
		return "", err
	}
	defer session.Close()

	out, err := session.CombinedOutput(cmd)
	return string(out), err
}

func (s *Server) handleDeviceSSHWS(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}

	addr, cfg, warn, err := s.buildDeviceSSHConfig(devID, r.URL.Query().Get("user"))
	if err != nil {
		writeErr(w, http.StatusNotFound, err.Error())
		return
	}

	conn, err := wsUpgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()

	opUser := "system"
	if au := currentUser(r.Context()); au != nil {
		opUser = au.Username
	}
	rec := s.startTermRecorder(devID, "ssh", cfg.User, opUser)
	defer rec.CloseAndCompress()

	if warn != "" {
		_ = conn.WriteMessage(websocket.TextMessage, []byte(warn+"\r\n"))
		rec.Write([]byte(warn + "\r\n"))
	}
	banner := fmt.Sprintf("Conectando SSH em %s@%s...\r\n", cfg.User, addr)
	_ = conn.WriteMessage(websocket.TextMessage, []byte(banner))
	rec.Write([]byte(banner))

	client, err := ssh.Dial("tcp", addr, cfg)
	if err != nil {
		errMsg := fmt.Sprintf("\r\n[ERRO SSH] %v\r\nVerifique usuário/senha/chave no Cofre Técnico.\r\n", err)
		_ = conn.WriteMessage(websocket.TextMessage, []byte(errMsg))
		rec.Write([]byte(errMsg))
		return
	}
	defer client.Close()

	session, err := client.NewSession()
	if err != nil {
		_ = conn.WriteMessage(websocket.TextMessage, []byte(fmt.Sprintf("\r\n[ERRO SESSÃO] %v\r\n", err)))
		return
	}
	defer session.Close()

	modes := ssh.TerminalModes{ssh.ECHO: 1, ssh.TTY_OP_ISPEED: 14400, ssh.TTY_OP_OSPEED: 14400}
	if err := session.RequestPty("xterm", 32, 100, modes); err != nil {
		_ = conn.WriteMessage(websocket.TextMessage, []byte(fmt.Sprintf("\r\n[ERRO PTY] %v\r\n", err)))
		return
	}

	stdin, err := session.StdinPipe()
	if err != nil {
		return
	}
	stdout, err := session.StdoutPipe()
	if err != nil {
		return
	}
	stderr, err := session.StderrPipe()
	if err != nil {
		return
	}

	if err := session.Shell(); err != nil {
		_ = conn.WriteMessage(websocket.TextMessage, []byte(fmt.Sprintf("\r\n[ERRO SHELL] %v\r\n", err)))
		return
	}

	pumpOut := func(rd io.Reader) {
		buf := make([]byte, 4096)
		for {
			n, rerr := rd.Read(buf)
			if n > 0 {
				rec.Write(buf[:n])
				if werr := conn.WriteMessage(websocket.TextMessage, buf[:n]); werr != nil {
					return
				}
			}
			if rerr != nil {
				return
			}
		}
	}
	go pumpOut(stdout)
	go pumpOut(stderr)

	for {
		_, msg, rerr := conn.ReadMessage()
		if rerr != nil {
			break
		}
		if _, werr := stdin.Write(msg); werr != nil {
			break
		}
	}
}

func (s *Server) handleDeviceTelnetWS(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}
	var ip string
	if err := s.store.Noc.QueryRow(`SELECT primary_ip FROM devices WHERE id = ?`, devID).Scan(&ip); err != nil || ip == "" {
		writeErr(w, http.StatusNotFound, "dispositivo não encontrado")
		return
	}
	port := 23
	if p, perr := strconv.Atoi(r.URL.Query().Get("port")); perr == nil && p > 0 && p <= 65535 {
		port = p
	}
	addr := net.JoinHostPort(ip, strconv.Itoa(port))

	conn, err := wsUpgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()

	opUser := "system"
	if au := currentUser(r.Context()); au != nil {
		opUser = au.Username
	}
	rec := s.startTermRecorder(devID, "telnet", "", opUser)
	defer rec.CloseAndCompress()

	banner := fmt.Sprintf("Conectando Telnet em %s...\r\n", addr)
	_ = conn.WriteMessage(websocket.TextMessage, []byte(banner))
	rec.Write([]byte(banner))

	tconn, err := net.DialTimeout("tcp", addr, 6*time.Second)
	if err != nil {
		errMsg := fmt.Sprintf("\r\n[ERRO TELNET] %v\r\n", err)
		_ = conn.WriteMessage(websocket.TextMessage, []byte(errMsg))
		rec.Write([]byte(errMsg))
		return
	}
	defer tconn.Close()

	// Negociação básica Telnet IAC (0xFF)
	go func() {
		buf := make([]byte, 4096)
		for {
			n, rerr := tconn.Read(buf)
			if n > 0 {
				clean := make([]byte, 0, n)
				for i := 0; i < n; i++ {
					if buf[i] == 0xFF && i+2 < n {
						cmd := buf[i+1]
						opt := buf[i+2]
						if cmd == 253 { // DO -> WONT
							_, _ = tconn.Write([]byte{0xFF, 252, opt})
						} else if cmd == 251 { // WILL -> DO (para ECHO/SGA) ou DONT
							if opt == 1 || opt == 3 {
								_, _ = tconn.Write([]byte{0xFF, 253, opt})
							} else {
								_, _ = tconn.Write([]byte{0xFF, 254, opt})
							}
						}
						i += 2
						continue
					}
					clean = append(clean, buf[i])
				}
				if len(clean) > 0 {
					rec.Write(clean)
					if werr := conn.WriteMessage(websocket.TextMessage, clean); werr != nil {
						return
					}
				}
			}
			if rerr != nil {
				_ = conn.WriteMessage(websocket.TextMessage, []byte("\r\n[Conexão Telnet encerrada]\r\n"))
				return
			}
		}
	}()

	for {
		_, msg, rerr := conn.ReadMessage()
		if rerr != nil {
			break
		}
		if _, werr := tconn.Write(msg); werr != nil {
			break
		}
	}
}

type terminalSessionRow struct {
	ID         int64  `json:"id"`
	DeviceID   int64  `json:"device_id"`
	DeviceName string `json:"device_name"`
	DeviceIP   string `json:"device_ip"`
	Protocol   string `json:"protocol"`
	Username   string `json:"username"`
	StartedBy  string `json:"started_by"`
	StartedAt  int64  `json:"started_at"`
	EndedAt    int64  `json:"ended_at"`
	FileName   string `json:"file_name"`
	SizeBytes  int64  `json:"size_bytes"`
	Compressed bool   `json:"compressed"`
}

func (s *Server) handleListTerminalSessions(w http.ResponseWriter, r *http.Request) {
	devFilter := r.URL.Query().Get("device_id")
	q := `SELECT id, device_id, device_name, device_ip, protocol, username, started_by, started_at, ended_at, file_path, size_bytes, compressed FROM terminal_sessions`
	var args []any
	if devFilter != "" {
		if did, err := strconv.ParseInt(devFilter, 10, 64); err == nil && did > 0 {
			q += ` WHERE device_id = ?`
			args = append(args, did)
		}
	}
	q += ` ORDER BY started_at DESC, id DESC LIMIT 300`
	rows, err := s.store.Noc.Query(q, args...)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	list := make([]terminalSessionRow, 0)
	for rows.Next() {
		var row terminalSessionRow
		var compInt int
		if rows.Scan(&row.ID, &row.DeviceID, &row.DeviceName, &row.DeviceIP, &row.Protocol, &row.Username, &row.StartedBy, &row.StartedAt, &row.EndedAt, &row.FileName, &row.SizeBytes, &compInt) == nil {
			row.Compressed = compInt == 1
			list = append(list, row)
		}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleViewTerminalSession(w http.ResponseWriter, r *http.Request) {
	sid, err := strconv.ParseInt(chi.URLParam(r, "sessionID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "sessionID inválido")
		return
	}
	var fname string
	var comp int
	if err := s.store.Noc.QueryRow(`SELECT file_path, compressed FROM terminal_sessions WHERE id = ?`, sid).Scan(&fname, &comp); err != nil {
		writeErr(w, http.StatusNotFound, "sessão não encontrada")
		return
	}
	fullPath := filepath.Join(s.store.DataDir, "terminal_logs", filepath.Base(fname))
	f, err := os.Open(fullPath)
	if err != nil {
		writeErr(w, http.StatusNotFound, "arquivo de log não encontrado")
		return
	}
	defer f.Close()
	var rd io.Reader = f
	if comp == 1 || strings.HasSuffix(fname, ".gz") {
		gz, gerr := gzip.NewReader(f)
		if gerr != nil {
			writeErr(w, http.StatusInternalServerError, gerr.Error())
			return
		}
		defer gz.Close()
		rd = gz
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = io.Copy(w, io.LimitReader(rd, 2*1024*1024))
}

func (s *Server) handleDownloadTerminalSession(w http.ResponseWriter, r *http.Request) {
	sid, err := strconv.ParseInt(chi.URLParam(r, "sessionID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "sessionID inválido")
		return
	}
	var fname string
	if err := s.store.Noc.QueryRow(`SELECT file_path FROM terminal_sessions WHERE id = ?`, sid).Scan(&fname); err != nil {
		writeErr(w, http.StatusNotFound, "sessão não encontrada")
		return
	}
	cleanName := filepath.Base(fname)
	fullPath := filepath.Join(s.store.DataDir, "terminal_logs", cleanName)
	f, err := os.Open(fullPath)
	if err != nil {
		writeErr(w, http.StatusNotFound, "arquivo de log não encontrado")
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, cleanName))
	_, _ = io.Copy(w, f)
}

func (s *Server) handleDeleteTerminalSession(w http.ResponseWriter, r *http.Request) {
	sid, err := strconv.ParseInt(chi.URLParam(r, "sessionID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "sessionID inválido")
		return
	}
	var fname string
	if err := s.store.Noc.QueryRow(`SELECT file_path FROM terminal_sessions WHERE id = ?`, sid).Scan(&fname); err == nil && fname != "" {
		_ = os.Remove(filepath.Join(s.store.DataDir, "terminal_logs", filepath.Base(fname)))
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM terminal_sessions WHERE id = ?`, sid)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
