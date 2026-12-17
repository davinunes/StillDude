import json
import os
import shutil
import socket
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

CHROME_BIN = (
    os.environ.get("CHROME_BIN")
    or shutil.which("chromium")
    or shutil.which("chromium-browser")
    or shutil.which("google-chrome")
    or "/usr/bin/chromium"
)
TOKEN_FILE = "/tmp/vnc_tokens"
SESSIONS_LOCK = threading.Lock()
SESSIONS = {}  # user_id -> {slot, display, vnc_port, home, xvnc_proc, ob_proc, app_proc, last_used}
IDLE_TIMEOUT_SEC = 1800  # 30 min


def sanitize_uid(raw):
    s = "".join(c for c in str(raw or "default") if c.isalnum() or c in ("-", "_"))
    return s[:32] or "default"


def write_tokens_locked():
    lines = [f"u_{uid}: 127.0.0.1:{s['vnc_port']}\n" for uid, s in SESSIONS.items()]
    tmp = TOKEN_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.writelines(lines)
    os.replace(tmp, TOKEN_FILE)


def wait_port(port, timeout=4.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.25):
                return True
        except OSError:
            time.sleep(0.1)
    return False


def stop_proc(proc):
    if proc is None or proc.poll() is not None:
        return
    try:
        proc.terminate()
        proc.wait(timeout=2)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def has_vnc_client(vnc_port):
    try:
        hex_port = f"{vnc_port:04X}"
        with open("/proc/net/tcp", "r", encoding="utf-8") as f:
            for line in f.readlines()[1:]:
                parts = line.split()
                if len(parts) < 4:
                    continue
                local_addr = parts[1]
                state = parts[3]
                if state == "01" and local_addr.endswith(":" + hex_port):
                    return True
    except Exception:
        pass
    return False


def alloc_slot_locked():
    used = {s["slot"] for s in SESSIONS.values()}
    for slot in range(1, 33):
        if slot not in used:
            return slot
    return None


def ensure_session(uid, width, height):
    with SESSIONS_LOCK:
        sess = SESSIONS.get(uid)
        if sess is not None and sess["xvnc_proc"].poll() is None:
            sess["last_used"] = time.time()
            return sess

        if sess is not None:
            stop_proc(sess.get("app_proc"))
            stop_proc(sess.get("ob_proc"))
            stop_proc(sess.get("xvnc_proc"))
            SESSIONS.pop(uid, None)

        slot = alloc_slot_locked()
        if slot is None:
            raise RuntimeError("Limite máximo de sessões simultâneas atingido")

        display_num = 100 + slot
        vnc_port = 5900 + slot
        home_dir = f"/tmp/sessions/browser_{uid}"
        os.makedirs(os.path.join(home_dir, ".config", "openbox"), exist_ok=True)
        if os.path.exists("/root/.config/openbox/rc.xml"):
            shutil.copy2("/root/.config/openbox/rc.xml", os.path.join(home_dir, ".config", "openbox", "rc.xml"))

        lock_file = f"/tmp/.X{display_num}-lock"
        if os.path.exists(lock_file):
            try:
                os.remove(lock_file)
            except OSError:
                pass

        xvnc_cmd = [
            "Xvnc",
            f":{display_num}",
            "-geometry", f"{width}x{height}",
            "-depth", "24",
            "-SecurityTypes", "None",
            "-AlwaysShared",
            "-AcceptSetDesktopSize=1",
            "-rfbport", str(vnc_port),
            "-localhost",
            "-pn",
        ]
        xvnc_proc = subprocess.Popen(xvnc_cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if not wait_port(vnc_port, timeout=4.5):
            stop_proc(xvnc_proc)
            raise RuntimeError("Falha ao iniciar Xvnc")

        env = os.environ.copy()
        env["DISPLAY"] = f":{display_num}"
        env["HOME"] = home_dir
        env["_JAVA_AWT_WM_NONREPARENTING"] = "1"
        env["XMODIFIERS"] = ""
        ob_proc = subprocess.Popen(["openbox"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(0.35)
        try:
            subprocess.run(["setxkbmap", "us"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2)
        except Exception:
            pass

        sess = {
            "slot": slot,
            "display": f":{display_num}",
            "vnc_port": vnc_port,
            "home": home_dir,
            "xvnc_proc": xvnc_proc,
            "ob_proc": ob_proc,
            "app_proc": None,
            "last_used": time.time(),
        }
        SESSIONS[uid] = sess
        write_tokens_locked()
        return sess


def reaper_loop():
    while True:
        time.sleep(60)
        now = time.time()
        with SESSIONS_LOCK:
            expired = []
            for uid, s in SESSIONS.items():
                if s["xvnc_proc"].poll() is not None:
                    expired.append(uid)
                elif (now - s["last_used"] > IDLE_TIMEOUT_SEC) and not has_vnc_client(s["vnc_port"]):
                    expired.append(uid)
            for uid in expired:
                s = SESSIONS.pop(uid, None)
                if s:
                    stop_proc(s.get("app_proc"))
                    stop_proc(s.get("ob_proc"))
                    stop_proc(s.get("xvnc_proc"))
            if expired:
                write_tokens_locked()


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            with SESSIONS_LOCK:
                cnt = len(SESSIONS)
            self._send(200, {"status": "ok", "active_sessions": cnt})
            return
        self._send(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/launch":
            self._send(404, {"error": "not found"})
            return
        length = int(self.headers.get("Content-Length", "0") or "0")
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send(400, {"error": "invalid json"})
            return

        uid = sanitize_uid(data.get("user_id", "default"))
        width = max(480, min(3840, int(data.get("width") or 1360)))
        height = max(360, min(2160, int(data.get("height") or 820)))
        target_url = str(data.get("url", "")).strip() or "about:blank"

        try:
            sess = ensure_session(uid, width, height)
        except Exception as exc:
            self._send(500, {"error": str(exc)})
            return

        with SESSIONS_LOCK:
            stop_proc(sess.get("app_proc"))
            profile_dir = os.path.join(sess["home"], "chrome-profile")
            args = [
                CHROME_BIN,
                "--no-sandbox",
                "--test-type",
                "--disable-dev-shm-usage",
                "--disable-gpu",
                "--ignore-certificate-errors",
                "--no-first-run",
                "--no-default-browser-check",
                "--start-maximized",
                f"--user-data-dir={profile_dir}",
                target_url,
            ]

            env = os.environ.copy()
            env["DISPLAY"] = sess["display"]
            env["HOME"] = sess["home"]
            env["JAVA_HOME"] = "/opt/jre8"

            proc = subprocess.Popen(
                args,
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            sess["app_proc"] = proc
            sess["last_used"] = time.time()

        def ensure_maximized(disp_env):
            for delay in (0.7, 1.4, 2.4):
                time.sleep(delay)
                subprocess.run(
                    ["wmctrl", "-r", ":ACTIVE:", "-b", "add,maximized_vert,maximized_horz"],
                    env=disp_env,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )

        threading.Thread(target=ensure_maximized, args=(env,), daemon=True).start()
        self._send(200, {"ok": True, "pid": proc.pid, "token": f"u_{uid}"})

    def log_message(self, format, *args):
        return


def is_jnlp_file(path):
    name = os.path.basename(path).lower()
    if name.endswith(".crdownload") or name.endswith(".tmp") or name.endswith(".part"):
        return False
    if ".jnlp" in name:
        return True
    try:
        with open(path, "rb") as f:
            head = f.read(256)
        return b"<jnlp" in head.lower()
    except Exception:
        return False


def jnlp_watcher_loop():
    seen = set()
    while True:
        time.sleep(1.0)
        with SESSIONS_LOCK:
            snapshot = [(uid, s["display"], s["home"]) for uid, s in SESSIONS.items()]
        for uid, disp, home_dir in snapshot:
            dl_dir = os.path.join(home_dir, "Downloads")
            if not os.path.isdir(dl_dir):
                continue
            try:
                entries = os.listdir(dl_dir)
            except OSError:
                continue
            for fname in entries:
                fpath = os.path.join(dl_dir, fname)
                if fpath in seen or not os.path.isfile(fpath):
                    continue
                try:
                    if os.path.getsize(fpath) == 0:
                        continue
                except OSError:
                    continue
                if not is_jnlp_file(fpath):
                    seen.add(fpath)
                    continue
                seen.add(fpath)
                env = os.environ.copy()
                env["DISPLAY"] = disp
                env["HOME"] = home_dir
                itw_cfg = os.path.join(home_dir, ".config", "icedtea-web")
                os.makedirs(itw_cfg, exist_ok=True)
                dep_prop = os.path.join(itw_cfg, "deployment.properties")
                if not os.path.exists(dep_prop):
                    try:
                        with open(dep_prop, "w", encoding="utf-8") as df:
                            df.write("deployment.security.level=ALLOW_UNSIGNED\n")
                            df.write("deployment.security.askgrantdialog.notinca=false\n")
                            df.write("deployment.security.askgrantdialog.show=false\n")
                    except OSError:
                        pass
                subprocess.Popen(
                    ["/usr/bin/javaws", "-Xtrustall", fpath],
                    env=env,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )


if __name__ == "__main__":
    threading.Thread(target=reaper_loop, daemon=True).start()
    threading.Thread(target=jnlp_watcher_loop, daemon=True).start()
    server = HTTPServer(("0.0.0.0", 6081), Handler)
    server.serve_forever()
