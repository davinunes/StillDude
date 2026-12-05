package api

import (
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/gorilla/websocket"
	"golang.org/x/crypto/ssh"
)

var wsUpgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool { return true },
}

func (s *Server) handleDeviceSSHWS(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "deviceID inválido")
		return
	}

	var ip string
	var sshPort int
	if err := s.store.Noc.QueryRow(`SELECT primary_ip, ssh_port FROM devices WHERE id = ?`, devID).Scan(&ip, &sshPort); err != nil || ip == "" {
		writeErr(w, http.StatusNotFound, "dispositivo não encontrado")
		return
	}
	if sshPort <= 0 {
		sshPort = 22
	}

	var username, password, sshKey string
	var uEnc, pEnc, kEnc []byte
	if err := s.store.Noc.QueryRow(`SELECT username_enc, password_enc, ssh_key_enc FROM device_credentials WHERE device_id = ?`, devID).Scan(&uEnc, &pEnc, &kEnc); err == nil {
		if dec, derr := s.cipher.Decrypt(uEnc); derr == nil {
			username = string(dec)
		}
		if dec, derr := s.cipher.Decrypt(pEnc); derr == nil {
			password = string(dec)
		}
		if dec, derr := s.cipher.Decrypt(kEnc); derr == nil {
			sshKey = string(dec)
		}
	}

	// Permite sobrescrever usuário via query string se o cofre ainda não tiver
	if qUser := r.URL.Query().Get("user"); qUser != "" {
		username = qUser
	}
	if username == "" {
		username = "admin"
	}

	conn, err := wsUpgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()

	var authMethods []ssh.AuthMethod
	if sshKey != "" {
		normKey := strings.TrimSpace(strings.ReplaceAll(sshKey, "\r\n", "\n")) + "\n"
		if signer, serr := ssh.ParsePrivateKey([]byte(normKey)); serr == nil {
			authMethods = append(authMethods, ssh.PublicKeys(signer))
		} else {
			_ = conn.WriteMessage(websocket.TextMessage, []byte(fmt.Sprintf("[AVISO] Chave SSH inválida ou com passphrase: %v\r\n", serr)))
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
			ssh.KeyAlgoRSASHA512,
			ssh.KeyAlgoRSASHA256,
			ssh.KeyAlgoRSA,
			ssh.KeyAlgoECDSA256,
		},
		Timeout: 6 * time.Second,
	}

	addr := fmt.Sprintf("%s:%d", ip, sshPort)
	_ = conn.WriteMessage(websocket.TextMessage, []byte(fmt.Sprintf("Conectando SSH em %s@%s...\r\n", username, addr)))

	client, err := ssh.Dial("tcp", addr, cfg)
	if err != nil {
		_ = conn.WriteMessage(websocket.TextMessage, []byte(fmt.Sprintf("\r\n[ERRO SSH] %v\r\nVerifique usuário/senha/chave no Cofre Técnico.\r\n", err)))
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
