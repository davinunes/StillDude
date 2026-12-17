package api

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/gorilla/websocket"
)

var guacWSUpgrader = websocket.Upgrader{
	CheckOrigin:  func(r *http.Request) bool { return true },
	Subprotocols: []string{"guacamole"},
}

func guacdAddr() string {
	addr := strings.TrimSpace(os.Getenv("NOC_GUACD_ADDR"))
	if strings.EqualFold(addr, "disabled") || strings.EqualFold(addr, "none") {
		return ""
	}
	if addr == "" {
		return "noc-guacd:4822"
	}
	return addr
}

func encodeGuacInstruction(elems ...string) []byte {
	var buf bytes.Buffer
	for i, e := range elems {
		if i > 0 {
			buf.WriteByte(',')
		}
		buf.WriteString(strconv.Itoa(len(e)))
		buf.WriteByte('.')
		buf.WriteString(e)
	}
	buf.WriteByte(';')
	return buf.Bytes()
}

// readGuacInstruction lê uma instrução completa do protocolo Guacamole (terminada em ';', respeitando comprimentos).
func readGuacInstruction(r *bufio.Reader) (string, []string, error) {
	var raw bytes.Buffer
	var elems []string
	for {
		lenStr, err := r.ReadString('.')
		if err != nil {
			return "", nil, err
		}
		raw.WriteString(lenStr)
		n, err := strconv.Atoi(strings.TrimSuffix(lenStr, "."))
		if err != nil || n < 0 {
			return "", nil, fmt.Errorf("instrução guacamole inválida (len=%q)", lenStr)
		}
		valBuf := make([]byte, n)
		if n > 0 {
			if _, err := io.ReadFull(r, valBuf); err != nil {
				return "", nil, err
			}
			raw.Write(valBuf)
		}
		elems = append(elems, string(valBuf))

		sep, err := r.ReadByte()
		if err != nil {
			return "", nil, err
		}
		raw.WriteByte(sep)
		if sep == ';' {
			return raw.String(), elems, nil
		}
		if sep != ',' {
			return "", nil, fmt.Errorf("separador guacamole inesperado: %q", sep)
		}
	}
}

func (s *Server) handleDeviceRDPWS(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil || devID <= 0 {
		http.Error(w, "device_id inválido", http.StatusBadRequest)
		return
	}

	gAddr := guacdAddr()
	if gAddr == "" {
		http.Error(w, "Sidecar guacd desabilitado (NOC_GUACD_ADDR=disabled)", http.StatusServiceUnavailable)
		return
	}

	var devIP string
	if err := s.store.Noc.QueryRow(`SELECT primary_ip FROM devices WHERE id = ?`, devID).Scan(&devIP); err != nil || strings.TrimSpace(devIP) == "" {
		http.Error(w, "Dispositivo não encontrado ou sem IP primário", http.StatusNotFound)
		return
	}
	devIP = strings.TrimSpace(devIP)

	// Busca credenciais salvas no cofre do dispositivo (com override opcional via query)
	var vaultUser, vaultPass string
	var pEnc []byte
	if err := s.store.Noc.QueryRow(`SELECT username, password_enc FROM device_credentials WHERE device_id = ?`, devID).Scan(&vaultUser, &pEnc); err == nil {
		if len(pEnc) > 0 {
			if dec, derr := s.cipher.Decrypt(pEnc); derr == nil {
				vaultPass = string(dec)
			}
		}
	}

	q := r.URL.Query()
	rdpUser := strings.TrimSpace(q.Get("username"))
	if rdpUser == "" {
		rdpUser = vaultUser
	}
	rdpPass := q.Get("password")
	if rdpPass == "" {
		rdpPass = vaultPass
	}
	rdpPort := strings.TrimSpace(q.Get("port"))
	if rdpPort == "" {
		rdpPort = "3389"
	}
	rdpDomain := strings.TrimSpace(q.Get("domain"))
	width := strings.TrimSpace(q.Get("width"))
	if width == "" {
		width = "1280"
	}
	height := strings.TrimSpace(q.Get("height"))
	if height == "" {
		height = "720"
	}
	dpi := strings.TrimSpace(q.Get("dpi"))
	if dpi == "" {
		dpi = "96"
	}

	wsConn, err := guacWSUpgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer wsConn.Close()

	tcpConn, err := net.DialTimeout("tcp", gAddr, 5*time.Second)
	if err != nil {
		_ = wsConn.WriteMessage(websocket.TextMessage, encodeGuacInstruction("error", fmt.Sprintf("Falha ao conectar no guacd (%s): %v", gAddr, err), "512"))
		return
	}
	defer tcpConn.Close()

	// Handshake Guacamole: select -> args -> size/audio/video/image/timezone/connect -> ready
	if _, err := tcpConn.Write(encodeGuacInstruction("select", "rdp")); err != nil {
		_ = wsConn.WriteMessage(websocket.TextMessage, encodeGuacInstruction("error", err.Error(), "512"))
		return
	}

	reader := bufio.NewReaderSize(tcpConn, 64*1024)
	_, argsElems, err := readGuacInstruction(reader)
	if err != nil || len(argsElems) == 0 || argsElems[0] != "args" {
		_ = wsConn.WriteMessage(websocket.TextMessage, encodeGuacInstruction("error", "Resposta inválida do guacd no handshake (args)", "512"))
		return
	}

	if _, err := tcpConn.Write(encodeGuacInstruction("size", width, height, dpi)); err != nil {
		return
	}
	if _, err := tcpConn.Write(encodeGuacInstruction("audio")); err != nil {
		return
	}
	if _, err := tcpConn.Write(encodeGuacInstruction("video")); err != nil {
		return
	}
	if _, err := tcpConn.Write(encodeGuacInstruction("image", "image/png", "image/jpeg", "image/webp")); err != nil {
		return
	}
	if _, err := tcpConn.Write(encodeGuacInstruction("timezone", "America/Sao_Paulo")); err != nil {
		return
	}

	paramMap := map[string]string{
		"hostname":        devIP,
		"port":            rdpPort,
		"username":        rdpUser,
		"password":        rdpPass,
		"domain":          rdpDomain,
		"security":        "any",
		"ignore-cert":     "true",
		"resize-method":   "display-update",
		"width":           width,
		"height":          height,
		"dpi":             dpi,
		"color-depth":     "24",
		"enable-wallpaper": "true",
		"enable-font-smoothing": "true",
	}

	connectArgs := make([]string, 0, len(argsElems))
	connectArgs = append(connectArgs, "connect")
	for _, argName := range argsElems[1:] {
		connectArgs = append(connectArgs, paramMap[argName])
	}
	if _, err := tcpConn.Write(encodeGuacInstruction(connectArgs...)); err != nil {
		return
	}

	rawReady, readyElems, err := readGuacInstruction(reader)
	if err != nil {
		_ = wsConn.WriteMessage(websocket.TextMessage, encodeGuacInstruction("error", "Falha no connect RDP: "+err.Error(), "512"))
		return
	}
	if len(readyElems) > 0 && readyElems[0] == "error" {
		_ = wsConn.WriteMessage(websocket.TextMessage, []byte(rawReady))
		return
	}
	// Envia a instrução ready (ou primeira resposta) para o cliente guacamole-common-js
	if err := wsConn.WriteMessage(websocket.TextMessage, []byte(rawReady)); err != nil {
		return
	}

	done := make(chan struct{})
	// guacd -> WebSocket
	go func() {
		defer close(done)
		for {
			rawInst, _, rerr := readGuacInstruction(reader)
			if rerr != nil {
				return
			}
			if werr := wsConn.WriteMessage(websocket.TextMessage, []byte(rawInst)); werr != nil {
				return
			}
		}
	}()

	// WebSocket -> guacd
	for {
		select {
		case <-done:
			return
		default:
		}
		_, msg, rerr := wsConn.ReadMessage()
		if rerr != nil {
			return
		}
		if len(msg) > 0 {
			if _, werr := tcpConn.Write(msg); werr != nil {
				return
			}
		}
	}
}
