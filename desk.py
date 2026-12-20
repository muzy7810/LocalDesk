"""Local-only HTTP transport."""

import time, os, hashlib, json, http.client
from pathlib import Path
from http.server import BaseHTTPRequestHandler
from storage import encode, need

ASSETS = {
    "/shelf.js": ("shelf.js","text/javascript"),
    "/shelf.css": ("shelf.css","text/css"),
    "/": ("index.html", "text/html"),
    "/app.js": ("app.js", "text/javascript"),
    "/app.css": ("app.css", "text/css"),
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, body, status=200, mime="application/json"):
        raw = body if isinstance(body, bytes) else encode(body)
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        )
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.headers.get("Host") != self.server.host:
            return self.send({}, 403)
        if self.path == "/health":
            self.server.last = time.monotonic()
            return self.send(self.server.identity)
        if self.path not in ASSETS:
            return self.send({}, 404)
        filename, mime = ASSETS[self.path]
        self.send(self.server.assets[filename], mime=mime)

    def do_POST(self):
        if (
            self.path != "/api"
            or self.headers.get("Host") != self.server.host
            or self.headers.get("Origin") != "http://" + self.server.host
            or self.headers.get("X-Desk") != "local"
            or self.headers.get_content_type() != "application/json"
        ):
            return self.send({}, 403)
        try:
            size = int(self.headers.get("Content-Length", 0))
            need(0 < size <= 300000, "请求长度超限")
            obj = json.loads(self.rfile.read(size))
            need(isinstance(obj, dict), "请求格式无效")
            self.server.last = time.monotonic()
            value = self.server.desk.request(obj)
        except Exception as exc:
            return self.send(dict(error=message(exc)), 400)
        self.send(value)


def message(exc):
    if isinstance(exc, ValueError) and not isinstance(
        exc, (json.JSONDecodeError, UnicodeError)
    ):
        return str(exc)[:240]
    if isinstance(exc, OSError):
        return "无法读取或写入本地文件，请检查路径、权限和磁盘空间。"
    return "输入不完整或来源格式异常，操作未获确认。"


def key_for(path):
    return hashlib.sha256(os.path.normcase(str(path)).encode()).hexdigest()[:16]


def existing(file, identity):
    if not file.is_file():
        return
    try:
        entry = json.loads(file.read_bytes())
        if any(
            entry["identity"].get(k) != identity[k]
            for k in ("app", "version", "instance", "build")
        ):
            return
        port = int(entry["port"])
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=0.6)
        try:
            conn.request("GET", "/health")
            res = conn.getresponse()
            if res.status == 200 and json.loads(res.read(2048)) == entry["identity"]:
                return "http://127.0.0.1:" + str(port)
        finally:
            conn.close()
    except (
        OSError,
        ValueError,
        TypeError,
        KeyError,
        AttributeError,
        http.client.HTTPException,
        OverflowError,
    ):
        return
