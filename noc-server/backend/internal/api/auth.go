package api

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"golang.org/x/crypto/bcrypt"
)

type ctxKey string

const authUserKey ctxKey = "auth_user"

type TenantPerm struct {
	TenantID    int64  `json:"tenant_id"`
	AccessLevel string `json:"access_level"` // "read" | "write"
}

type AuthUser struct {
	ID             int64            `json:"id"`
	Username       string           `json:"username"`
	DisplayName    string           `json:"display_name"`
	IsSuperuser    bool             `json:"is_superuser"`
	CanAccessVault bool             `json:"can_access_vault"`
	Active         bool             `json:"active"`
	Permissions    map[int64]string `json:"permissions"`
}

func sessionSecret() []byte {
	k := os.Getenv("NOC_MASTER_KEY")
	if k == "" {
		k = "dev-change-this-master-key-in-prod"
	}
	sum := sha256.Sum256([]byte("stilldude-session|" + k))
	return sum[:]
}

func signSessionToken(userID int64, exp int64) string {
	payload := fmt.Sprintf("%d.%d", userID, exp)
	mac := hmac.New(sha256.New, sessionSecret())
	mac.Write([]byte(payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return payload + "." + sig
}

func verifySessionToken(tok string) (int64, bool) {
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		return 0, false
	}
	uid, err1 := strconv.ParseInt(parts[0], 10, 64)
	exp, err2 := strconv.ParseInt(parts[1], 10, 64)
	if err1 != nil || err2 != nil || uid <= 0 || time.Now().Unix() > exp {
		return 0, false
	}
	payload := parts[0] + "." + parts[1]
	mac := hmac.New(sha256.New, sessionSecret())
	mac.Write([]byte(payload))
	expected := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(parts[2]), []byte(expected)) {
		return 0, false
	}
	return uid, true
}

func (s *Server) loadUserByID(uid int64) (*AuthUser, error) {
	var u AuthUser
	var sup, vault, act int
	err := s.store.Noc.QueryRow(
		`SELECT id, username, display_name, is_superuser, COALESCE(can_access_vault, 0), active FROM users WHERE id = ?`, uid,
	).Scan(&u.ID, &u.Username, &u.DisplayName, &sup, &vault, &act)
	if err != nil {
		return nil, err
	}
	u.IsSuperuser = sup == 1
	u.CanAccessVault = sup == 1 || vault == 1
	u.Active = act == 1
	u.Permissions = make(map[int64]string)
	rows, qerr := s.store.Noc.Query(`SELECT tenant_id, access_level FROM user_tenant_permissions WHERE user_id = ?`, uid)
	if qerr == nil {
		defer rows.Close()
		for rows.Next() {
			var tid int64
			var lvl string
			if rows.Scan(&tid, &lvl) == nil {
				u.Permissions[tid] = lvl
			}
		}
	}
	return &u, nil
}

func (s *Server) userFromRequest(r *http.Request) *AuthUser {
	var tok string
	if c, err := r.Cookie("stilldude_session"); err == nil {
		tok = c.Value
	}
	if tok == "" {
		authHdr := r.Header.Get("Authorization")
		if strings.HasPrefix(authHdr, "Bearer ") {
			tok = strings.TrimSpace(strings.TrimPrefix(authHdr, "Bearer "))
		}
	}
	if tok == "" {
		return nil
	}
	uid, ok := verifySessionToken(tok)
	if !ok {
		return nil
	}
	u, err := s.loadUserByID(uid)
	if err != nil || !u.Active {
		return nil
	}
	return u
}

func currentUser(ctx context.Context) *AuthUser {
	u, _ := ctx.Value(authUserKey).(*AuthUser)
	return u
}

func (s *Server) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := s.userFromRequest(r)
		if u == nil {
			writeErr(w, http.StatusUnauthorized, "não autenticado")
			return
		}
		ctx := context.WithValue(r.Context(), authUserKey, u)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (s *Server) canUseVault(ctx context.Context) bool {
	u := currentUser(ctx)
	return u != nil && (u.IsSuperuser || u.CanAccessVault)
}

func (s *Server) requireVaultAccess(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.canUseVault(r.Context()) {
			writeErr(w, http.StatusForbidden, "usuário sem permissão para Cofre Técnico, SSH ou WinBox")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) requireSuperuser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r.Context())
		if u == nil || !u.IsSuperuser {
			writeErr(w, http.StatusForbidden, "acesso restrito ao Superuser")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) requireAnyWrite(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r.Context())
		if u == nil {
			writeErr(w, http.StatusUnauthorized, "não autenticado")
			return
		}
		if u.IsSuperuser {
			next.ServeHTTP(w, r)
			return
		}
		for _, lvl := range u.Permissions {
			if lvl == "write" {
				next.ServeHTTP(w, r)
				return
			}
		}
		writeErr(w, http.StatusForbidden, "permissão somente leitura")
	})
}

func (s *Server) canAccessMap(ctx context.Context, mapID int64, needWrite bool) bool {
	u := currentUser(ctx)
	if u == nil {
		return false
	}
	if u.IsSuperuser {
		return true
	}
	var tid sql.NullInt64
	if err := s.store.Noc.QueryRow(`SELECT tenant_id FROM maps WHERE id = ?`, mapID).Scan(&tid); err != nil {
		return false
	}
	if !tid.Valid {
		return false
	}
	lvl, ok := u.Permissions[tid.Int64]
	if !ok {
		return false
	}
	if needWrite {
		return lvl == "write"
	}
	return lvl == "read" || lvl == "write"
}

func (s *Server) handleAuthMe(w http.ResponseWriter, r *http.Request) {
	u := s.userFromRequest(r)
	if u == nil {
		writeJSON(w, http.StatusOK, map[string]any{"authenticated": false})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"authenticated": true,
		"user":          u,
	})
}

func (s *Server) handleAuthLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Username) == "" {
		writeErr(w, http.StatusBadRequest, "usuário e senha são obrigatórios")
		return
	}
	var uid int64
	var hash string
	var active int
	err := s.store.Noc.QueryRow(
		`SELECT id, password_hash, active FROM users WHERE LOWER(username) = LOWER(?)`,
		strings.TrimSpace(req.Username),
	).Scan(&uid, &hash, &active)
	if err != nil || active != 1 {
		writeErr(w, http.StatusUnauthorized, "usuário ou senha inválidos")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(req.Password)) != nil {
		writeErr(w, http.StatusUnauthorized, "usuário ou senha inválidos")
		return
	}
	exp := time.Now().Add(7 * 24 * time.Hour).Unix()
	tok := signSessionToken(uid, exp)
	http.SetCookie(w, &http.Cookie{
		Name:     "stilldude_session",
		Value:    tok,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   7 * 24 * 3600,
	})
	u, _ := s.loadUserByID(uid)
	writeJSON(w, http.StatusOK, map[string]any{
		"authenticated": true,
		"user":          u,
	})
}

func (s *Server) handleAuthLogout(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     "stilldude_session",
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	if u == nil {
		writeErr(w, http.StatusUnauthorized, "não autenticado")
		return
	}
	var req struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || len(req.NewPassword) < 4 {
		writeErr(w, http.StatusBadRequest, "nova senha deve ter ao menos 4 caracteres")
		return
	}
	var hash string
	if err := s.store.Noc.QueryRow(`SELECT password_hash FROM users WHERE id = ?`, u.ID).Scan(&hash); err != nil {
		writeErr(w, http.StatusNotFound, "usuário não encontrado")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(req.CurrentPassword)) != nil {
		writeErr(w, http.StatusUnauthorized, "senha atual incorreta")
		return
	}
	newHash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	_, _ = s.store.Noc.Exec(`UPDATE users SET password_hash = ? WHERE id = ?`, string(newHash), u.ID)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListUsers(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Noc.Query(`SELECT id, username, display_name, is_superuser, COALESCE(can_access_vault, 0), active FROM users ORDER BY id ASC`)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	out := make([]AuthUser, 0)
	for rows.Next() {
		var u AuthUser
		var sup, vault, act int
		if rows.Scan(&u.ID, &u.Username, &u.DisplayName, &sup, &vault, &act) == nil {
			u.IsSuperuser = sup == 1
			u.CanAccessVault = sup == 1 || vault == 1
			u.Active = act == 1
			u.Permissions = make(map[int64]string)
			pRows, pErr := s.store.Noc.Query(`SELECT tenant_id, access_level FROM user_tenant_permissions WHERE user_id = ?`, u.ID)
			if pErr == nil {
				for pRows.Next() {
					var tid int64
					var lvl string
					if pRows.Scan(&tid, &lvl) == nil {
						u.Permissions[tid] = lvl
					}
				}
				pRows.Close()
			}
			out = append(out, u)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateUser(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username       string       `json:"username"`
		DisplayName    string       `json:"display_name"`
		Password       string       `json:"password"`
		IsSuperuser    bool         `json:"is_superuser"`
		CanAccessVault bool         `json:"can_access_vault"`
		Active         bool         `json:"active"`
		Permissions    []TenantPerm `json:"permissions"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Username) == "" || len(req.Password) < 4 {
		writeErr(w, http.StatusBadRequest, "username e senha (>=4 caracteres) são obrigatórios")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	sup, vlt, act := 0, 0, 0
	if req.IsSuperuser {
		sup = 1
		vlt = 1
	} else if req.CanAccessVault {
		vlt = 1
	}
	if req.Active {
		act = 1
	}
	tx, err := s.store.Noc.Begin()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.Exec(
		`INSERT INTO users (username, display_name, password_hash, is_superuser, can_access_vault, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		strings.TrimSpace(req.Username), strings.TrimSpace(req.DisplayName), string(hash), sup, vlt, act, time.Now().Unix(),
	)
	if err != nil {
		writeErr(w, http.StatusConflict, "usuário já existe ou erro ao criar: "+err.Error())
		return
	}
	uid, _ := res.LastInsertId()
	for _, p := range req.Permissions {
		if p.TenantID <= 0 || (p.AccessLevel != "read" && p.AccessLevel != "write") {
			continue
		}
		_, _ = tx.Exec(
			`INSERT OR REPLACE INTO user_tenant_permissions (user_id, tenant_id, access_level) VALUES (?, ?, ?)`,
			uid, p.TenantID, p.AccessLevel,
		)
	}
	if err := tx.Commit(); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	u, _ := s.loadUserByID(uid)
	writeJSON(w, http.StatusCreated, u)
}

func (s *Server) handleUpdateUser(w http.ResponseWriter, r *http.Request) {
	uid, err := strconv.ParseInt(chi.URLParam(r, "userID"), 10, 64)
	if err != nil || uid <= 0 {
		writeErr(w, http.StatusBadRequest, "userID inválido")
		return
	}
	var req struct {
		DisplayName    string       `json:"display_name"`
		Password       string       `json:"password"`
		IsSuperuser    bool         `json:"is_superuser"`
		CanAccessVault bool         `json:"can_access_vault"`
		Active         bool         `json:"active"`
		Permissions    []TenantPerm `json:"permissions"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	me := currentUser(r.Context())
	if me != nil && me.ID == uid && (!req.IsSuperuser || !req.Active) {
		writeErr(w, http.StatusBadRequest, "você não pode remover seu próprio status de Superuser ou desativar a própria conta")
		return
	}
	sup, vlt, act := 0, 0, 0
	if req.IsSuperuser {
		sup = 1
		vlt = 1
	} else if req.CanAccessVault {
		vlt = 1
	}
	if req.Active {
		act = 1
	}
	tx, err := s.store.Noc.Begin()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer func() { _ = tx.Rollback() }()

	_, _ = tx.Exec(`UPDATE users SET display_name = ?, is_superuser = ?, can_access_vault = ?, active = ? WHERE id = ?`,
		strings.TrimSpace(req.DisplayName), sup, vlt, act, uid)
	if strings.TrimSpace(req.Password) != "" {
		if len(req.Password) < 4 {
			writeErr(w, http.StatusBadRequest, "senha deve ter ao menos 4 caracteres")
			return
		}
		if hash, herr := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost); herr == nil {
			_, _ = tx.Exec(`UPDATE users SET password_hash = ? WHERE id = ?`, string(hash), uid)
		}
	}
	_, _ = tx.Exec(`DELETE FROM user_tenant_permissions WHERE user_id = ?`, uid)
	for _, p := range req.Permissions {
		if p.TenantID <= 0 || (p.AccessLevel != "read" && p.AccessLevel != "write") {
			continue
		}
		_, _ = tx.Exec(
			`INSERT OR REPLACE INTO user_tenant_permissions (user_id, tenant_id, access_level) VALUES (?, ?, ?)`,
			uid, p.TenantID, p.AccessLevel,
		)
	}
	if err := tx.Commit(); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	u, _ := s.loadUserByID(uid)
	writeJSON(w, http.StatusOK, u)
}

func (s *Server) handleDeleteUser(w http.ResponseWriter, r *http.Request) {
	uid, err := strconv.ParseInt(chi.URLParam(r, "userID"), 10, 64)
	if err != nil || uid <= 0 {
		writeErr(w, http.StatusBadRequest, "userID inválido")
		return
	}
	me := currentUser(r.Context())
	if me != nil && me.ID == uid {
		writeErr(w, http.StatusBadRequest, "você não pode excluir o próprio usuário")
		return
	}
	_, _ = s.store.Noc.Exec(`DELETE FROM users WHERE id = ?`, uid)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
