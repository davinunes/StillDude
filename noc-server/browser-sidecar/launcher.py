import json
import os
import shutil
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
CURRENT_PROC = None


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
            self._send(200, {"status": "ok"})
            return
        self._send(404, {"error": "not found"})

    def do_POST(self):
        global CURRENT_PROC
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

        target_url = str(data.get("url", "")).strip() or "about:blank"

        if CURRENT_PROC is not None and CURRENT_PROC.poll() is None:
            try:
                CURRENT_PROC.terminate()
                CURRENT_PROC.wait(timeout=2)
            except Exception:
                try:
                    CURRENT_PROC.kill()
                except Exception:
                    pass

        args = [
            CHROME_BIN,
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu",
            "--ignore-certificate-errors",
            "--no-first-run",
            "--no-default-browser-check",
            "--start-maximized",
            "--user-data-dir=/tmp/chrome-profile",
            target_url,
        ]

        env = os.environ.copy()
        env["DISPLAY"] = ":99"

        CURRENT_PROC = subprocess.Popen(
            args,
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        def ensure_maximized():
            for delay in (0.8, 1.5, 2.5):
                time.sleep(delay)
                subprocess.run(
                    ["wmctrl", "-r", ":ACTIVE:", "-b", "add,maximized_vert,maximized_horz"],
                    env=env,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )

        threading.Thread(target=ensure_maximized, daemon=True).start()
        self._send(200, {"ok": True, "pid": CURRENT_PROC.pid})

    def log_message(self, format, *args):
        return


if __name__ == "__main__":
    server = HTTPServer(("0.0.0.0", 6081), Handler)
    server.serve_forever()
