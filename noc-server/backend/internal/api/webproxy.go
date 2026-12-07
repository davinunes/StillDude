package api

import (
	"bytes"
	"compress/gzip"
	"crypto/tls"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

var (
	dpRefererRe = regexp.MustCompile(`/_dp/(\d+)(?:/|$)`)
	dpAttrRe    = regexp.MustCompile(`(?i)\b(href|src|action)\s*=\s*(["'])/([^"'\s>]*)`)
	dpHeadRe    = regexp.MustCompile(`(?i)<head[^>]*>`)
)

var webProxyTransport = &http.Transport{
	TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
	DialContext: (&net.Dialer{
		Timeout:   10 * time.Second,
		KeepAlive: 30 * time.Second,
	}).DialContext,
	ResponseHeaderTimeout: 20 * time.Second,
	IdleConnTimeout:       60 * time.Second,
}

func extractDeviceProxyIDFromReferer(ref string) (int64, bool) {
	if ref == "" {
		return 0, false
	}
	m := dpRefererRe.FindStringSubmatch(ref)
	if len(m) < 2 {
		return 0, false
	}
	id, err := strconv.ParseInt(m[1], 10, 64)
	if err != nil || id <= 0 {
		return 0, false
	}
	return id, true
}

func buildWebProxyShim(prefix string) string {
	return fmt.Sprintf(`<script>(function(){var P=%q;function rw(u){if(typeof u!=='string')return u;if(u.indexOf(P+'/')===0||u===P)return u;if(u.charAt(0)==='/'&&u.charAt(1)!=='/')return P+u;try{var x=new URL(u,location.href);if(x.origin===location.origin&&x.pathname.charAt(0)==='/'&&x.pathname.indexOf(P+'/')!==0&&x.pathname!==P){return P+x.pathname+x.search+x.hash;}}catch(e){}return u;}if(window.fetch){var _f=window.fetch;window.fetch=function(i,n){if(typeof i==='string'){i=rw(i);}else if(i&&typeof i.url==='string'){try{var nu=rw(i.url);if(nu!==i.url)i=new Request(nu,i);}catch(e){}}return _f.call(this,i,n);};}if(window.XMLHttpRequest){var _o=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){var a=Array.prototype.slice.call(arguments);if(typeof u==='string')a[1]=rw(u);return _o.apply(this,a);};}if(window.WebSocket){var _W=window.WebSocket;window.WebSocket=function(u,p){if(typeof u==='string'){if(u.charAt(0)==='/'&&u.charAt(1)!=='/')u=(location.protocol==='https:'?'wss://':'ws://')+location.host+P+u;else{try{var wu=new URL(u,location.href);if(wu.host===location.host&&wu.pathname.indexOf(P+'/')!==0)u=(wu.protocol==='https:'?'wss://':'ws://')+location.host+P+wu.pathname+wu.search;}catch(e){}}}return arguments.length>1?new _W(u,p):new _W(u);};window.WebSocket.prototype=_W.prototype;}})();</script>`, prefix)
}

func (s *Server) serveDeviceWebProxy(w http.ResponseWriter, r *http.Request, devID int64, stripPrefix bool) {
	var ip string
	var webPort int
	var webHTTPS int
	err := s.store.Noc.QueryRow(
		`SELECT primary_ip, web_port, web_https FROM devices WHERE id = ?`, devID,
	).Scan(&ip, &webPort, &webHTTPS)
	if err != nil || strings.TrimSpace(ip) == "" {
		http.Error(w, "Dispositivo não encontrado ou sem IP configurado", http.StatusNotFound)
		return
	}

	scheme := "http"
	if webHTTPS == 1 {
		scheme = "https"
	}
	if webPort <= 0 {
		if webHTTPS == 1 {
			webPort = 443
		} else {
			webPort = 80
		}
	}

	targetStr := fmt.Sprintf("%s://%s:%d", scheme, strings.TrimSpace(ip), webPort)
	target, err := url.Parse(targetStr)
	if err != nil {
		http.Error(w, "Destino inválido", http.StatusBadRequest)
		return
	}

	prefix := fmt.Sprintf("/_dp/%d", devID)
	isWS := strings.EqualFold(r.Header.Get("Upgrade"), "websocket")

	proxy := httputil.NewSingleHostReverseProxy(target)
	proxy.Transport = webProxyTransport

	origDirector := proxy.Director
	proxy.Director = func(req *http.Request) {
		origDirector(req)
		if stripPrefix {
			req.URL.Path = strings.TrimPrefix(req.URL.Path, prefix)
			if req.URL.RawPath != "" {
				req.URL.RawPath = strings.TrimPrefix(req.URL.RawPath, prefix)
			}
		}
		if req.URL.Path == "" {
			req.URL.Path = "/"
		}
		req.Host = target.Host
		if !isWS {
			req.Header.Set("Accept-Encoding", "identity")
		}
		if ref := req.Header.Get("Referer"); ref != "" {
			if ru, rerr := url.Parse(ref); rerr == nil {
				ru.Scheme = target.Scheme
				ru.Host = target.Host
				ru.Path = strings.TrimPrefix(ru.Path, prefix)
				if ru.Path == "" {
					ru.Path = "/"
				}
				req.Header.Set("Referer", ru.String())
			}
		}
		if orig := req.Header.Get("Origin"); orig != "" {
			req.Header.Set("Origin", target.Scheme+"://"+target.Host)
		}
	}

	proxy.ModifyResponse = func(resp *http.Response) error {
		// Reescreve redirects Location para manter dentro de /_dp/{id}/
		if loc := resp.Header.Get("Location"); loc != "" {
			if strings.HasPrefix(loc, "/") && !strings.HasPrefix(loc, prefix+"/") {
				resp.Header.Set("Location", prefix+loc)
			} else if lu, lerr := url.Parse(loc); lerr == nil && lu.Host == target.Host {
				lu.Scheme = ""
				lu.Host = ""
				p := lu.Path
				if !strings.HasPrefix(p, "/") {
					p = "/" + p
				}
				lu.Path = prefix + p
				resp.Header.Set("Location", lu.String())
			}
		}

		// Ajusta cookies do equipamento para o escopo /_dp/{id}/
		if cookies := resp.Header.Values("Set-Cookie"); len(cookies) > 0 {
			resp.Header.Del("Set-Cookie")
			for _, c := range cookies {
				parts := strings.Split(c, ";")
				kept := make([]string, 0, len(parts))
				hasPath := false
				for idx, p := range parts {
					trimmed := strings.TrimSpace(p)
					lower := strings.ToLower(trimmed)
					if idx > 0 && strings.HasPrefix(lower, "domain=") {
						continue
					}
					if idx > 0 && strings.HasPrefix(lower, "path=") {
						hasPath = true
						val := strings.TrimSpace(trimmed[5:])
						if strings.HasPrefix(val, "/") && !strings.HasPrefix(val, prefix) {
							kept = append(kept, "Path="+prefix+val)
						} else {
							kept = append(kept, "Path="+prefix+"/")
						}
						continue
					}
					if idx > 0 && lower == "secure" && r.TLS == nil && r.Header.Get("X-Forwarded-Proto") != "https" {
						continue
					}
					kept = append(kept, trimmed)
				}
				if !hasPath {
					kept = append(kept, "Path="+prefix+"/")
				}
				resp.Header.Add("Set-Cookie", strings.Join(kept, "; "))
			}
		}

		resp.Header.Del("X-Frame-Options")
		resp.Header.Del("Content-Security-Policy")

		ct := strings.ToLower(resp.Header.Get("Content-Type"))
		if !strings.Contains(ct, "text/html") {
			return nil
		}

		var bodyBytes []byte
		if strings.EqualFold(resp.Header.Get("Content-Encoding"), "gzip") {
			gr, gerr := gzip.NewReader(resp.Body)
			if gerr != nil {
				return nil
			}
			bodyBytes, err = io.ReadAll(gr)
			_ = gr.Close()
			_ = resp.Body.Close()
			if err != nil {
				return err
			}
			resp.Header.Del("Content-Encoding")
		} else {
			bodyBytes, err = io.ReadAll(resp.Body)
			_ = resp.Body.Close()
			if err != nil {
				return err
			}
		}

		html := string(bodyBytes)
		html = dpAttrRe.ReplaceAllStringFunc(html, func(match string) string {
			sub := dpAttrRe.FindStringSubmatch(match)
			if len(sub) < 4 {
				return match
			}
			attr, quote, rest := sub[1], sub[2], sub[3]
			if strings.HasPrefix(rest, "/") || strings.HasPrefix(rest, "_dp/") {
				return match
			}
			return attr + "=" + quote + prefix + "/" + rest
		})
		shim := buildWebProxyShim(prefix)
		if loc := dpHeadRe.FindStringIndex(html); loc != nil {
			html = html[:loc[1]] + shim + html[loc[1]:]
		} else {
			html = shim + html
		}

		out := []byte(html)
		resp.Body = io.NopCloser(bytes.NewReader(out))
		resp.ContentLength = int64(len(out))
		resp.Header.Set("Content-Length", strconv.Itoa(len(out)))
		return nil
	}

	proxy.ErrorHandler = func(rw http.ResponseWriter, req *http.Request, perr error) {
		http.Error(rw, fmt.Sprintf("Falha no proxy web para %s: %v", targetStr, perr), http.StatusBadGateway)
	}

	proxy.ServeHTTP(w, r)
}

func (s *Server) handleDeviceWebProxy(w http.ResponseWriter, r *http.Request) {
	devID, err := strconv.ParseInt(chi.URLParam(r, "deviceID"), 10, 64)
	if err != nil || devID <= 0 {
		http.Error(w, "deviceID inválido", http.StatusBadRequest)
		return
	}
	prefix := fmt.Sprintf("/_dp/%d", devID)
	if r.URL.Path == prefix {
		http.Redirect(w, r, prefix+"/", http.StatusFound)
		return
	}
	s.serveDeviceWebProxy(w, r, devID, true)
}
