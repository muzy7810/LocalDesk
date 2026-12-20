"""LocalDesk. Python 3.11+, no installation or host required."""

import argparse
import hashlib
import http.client
import secrets
from pathlib import Path
import json
import os
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from storage import APP, need, encode, atomic
from locking import writer
from core import Desk
from migrate import snapshot, migrate

ASSETS = {
    '/': ('index.html', 'text/html'),
    '/desk.css': ('desk.css', 'text/css'),
    '/desk.js': ('desk.js', 'text/javascript'),
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, body, status=200, mime='application/json'):
        raw = body if isinstance(body, bytes) else encode(body)
        self.send_response(status)
        self.send_header('Content-Type', mime + '; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header(
            'Content-Security-Policy',
            "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        )
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.headers.get('Host') != self.server.host:
            return self.send({}, 403)
        if self.path == '/health':
            self.server.last = time.monotonic()
            return self.send(self.server.identity)
        if self.path not in ASSETS:
            return self.send({}, 404)
        filename, mime = ASSETS[self.path]
        self.send(self.server.assets[filename], mime=mime)

    def do_POST(self):
        if (
            self.path != '/api'
            or self.headers.get('Host') != self.server.host
            or self.headers.get('Origin') != 'http://' + self.server.host
            or self.headers.get('X-Desk') != 'local'
            or self.headers.get_content_type() != 'application/json'
        ):
            return self.send({}, 403)
        if (
            self.headers.get('X-Desk-Instance', self.server.identity['instance'])
            != self.server.identity['instance']
        ):
            return self.send(dict(error='工作区已切换。请从快捷方式重新打开，未执行刚才的操作。'), 409)
        if (
            self.headers.get('X-Desk-Build', self.server.identity['build'])
            != self.server.identity['build']
        ):
            return self.send(dict(error='LocalDesk 已更新。请重新加载页面，刚才的操作未执行。'), 409)
        try:
            size = int(self.headers.get('Content-Length', 0))
            need(0 < size <= 100000, '请求长度超限')
            obj = json.loads(self.rfile.read(size))
            need(isinstance(obj, dict), '请求格式无效')
            self.server.last = time.monotonic()
            value = self.server.desk.request(obj)
        except Exception as exc:
            return self.send(dict(error=message(exc)), 400)
        self.send(value)


def message(exc):
    if isinstance(exc, ValueError) and not isinstance(exc, (json.JSONDecodeError, UnicodeError)):
        return str(exc)[:240]
    if isinstance(exc, OSError):
        return '无法读取或写入本地文件，请检查路径、权限和磁盘空间。'
    return '输入不完整或来源格式异常，操作未获确认。'


VERSION = '0.3.4'


def key_for(path):
    return hashlib.sha256(os.path.normcase(str(path)).encode()).hexdigest()[:16]


def profile_file():
    return (
        Path(os.getenv('LOCALAPPDATA') or Path.home() / '.local') / 'LocalDesk' / (key_for(APP) + '.txt')
    )


def default_profile():
    pointer = profile_file()
    if not pointer.is_file():
        return Path.home() / '.localdesk'
    folder = Path(pointer.read_text(encoding='utf-8-sig').strip())
    need(
        folder.is_absolute()
        and ((folder / 'workspace.json').is_file() or any((folder / 'backups').glob('*.json'))),
        '当前工作区已移动，请检查 ' + str(pointer),
    )
    return folder


def existing(file, identity):
    if not file.is_file():
        return
    try:
        entry = json.loads(file.read_bytes())
        if any(entry['identity'].get(k) != identity[k] for k in ('app', 'version', 'instance', 'build')):
            return
        port = int(entry['port'])
        conn = http.client.HTTPConnection('127.0.0.1', port, timeout=0.6)
        try:
            conn.request('GET', '/health')
            res = conn.getresponse()
            if res.status == 200 and json.loads(res.read(2048)) == entry['identity']:
                return 'http://127.0.0.1:' + str(port)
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


def serve(desk, port, open_browser=True):
    root = desk.store.root
    stamp = hashlib.sha256()
    for file in sorted([*APP.glob('*.py'), APP / 'desktop.ps1', *(APP / 'web').glob('*.*')]):
        if file.is_file():
            stamp.update(file.read_bytes())
    identity = dict(
        app='LocalDesk',
        version=VERSION,
        instance=key_for(root),
        build=stamp.hexdigest()[:12],
        token=secrets.token_hex(16),
    )
    runtime = profile_file().parent / 'runtime' / key_for(root)
    runtime.mkdir(parents=True, exist_ok=True)
    info = runtime / 'server.json'
    with writer(runtime):
        url = existing(info, identity)
        if url:
            if sys.stdout:
                print(url, flush=True)
            if open_browser:
                webbrowser.open(url)
            return
        try:
            server = ThreadingHTTPServer(('127.0.0.1', port), Handler)
        except OSError:
            server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        server.identity = identity
        atomic(info, encode(dict(port=server.server_port, identity=identity)))
    server.assets = {name: (APP / 'web' / name).read_bytes() for name, _ in ASSETS.values()}
    server.host = '127.0.0.1:' + str(server.server_port)
    server.desk = desk
    server.timeout = 5
    server.last = time.monotonic()
    server.daemon_threads = False
    url = 'http://' + server.host
    if sys.stdout:
        print(url, flush=True)
    if open_browser:
        webbrowser.open(url)
    with server:
        while time.monotonic() - server.last < 3600:
            server.handle_request()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--data', default=os.environ.get('LOCALDESK_DATA'))
    sub = parser.add_subparsers(dest='command')
    server = sub.add_parser('serve')
    server.add_argument('--port', type=int, default=17866)
    server.add_argument('--no-open', action='store_true')
    search = sub.add_parser('query')
    search.add_argument('words', nargs='?', default='')
    search.add_argument('--section', default='')
    sub.add_parser('find').add_argument('words')
    sub.add_parser('request', help='Read one UTF-8 JSON operation from stdin')
    capture = sub.add_parser('snapshot')
    capture.add_argument('source')
    capture.add_argument('destination')
    capture.add_argument('--manager', action='append', default=[])
    imp = sub.add_parser('import-copy')
    imp.add_argument('folder')
    imp.add_argument('--roots')
    imp.add_argument('--apply')
    sub.add_parser('backup')
    sub.add_parser('backups')
    recover = sub.add_parser('restore')
    recover.add_argument('key')
    recover.add_argument('--base', required=True)
    a = parser.parse_args()
    if a.command == 'snapshot':
        return snapshot(a.source, a.destination, a.manager)
    desk = Desk(a.data or default_profile())
    if a.command in (None, 'serve'):
        return serve(desk, getattr(a, 'port', 17866), not getattr(a, 'no_open', False))
    if a.command == 'import-copy':
        roots = json.loads(Path(a.roots).read_text(encoding='utf-8-sig')) if a.roots else []
        return migrate(desk.store, a.folder, roots, a.apply)
    if a.command == 'request':
        return desk.request(json.loads(sys.stdin.buffer.read().decode('utf-8-sig')))
    if a.command == 'find':
        return desk.request(dict(op='find', q=a.words))
    if a.command == 'query':
        return desk.request(dict(op='query', q=a.words, section=a.section))
    if a.command == 'restore':
        return desk.request(dict(op='restore', key=a.key, base=a.base))
    return desk.request(dict(op=a.command))


if __name__ == '__main__':
    try:
        result = main()
        if result is not None:
            sys.stdout.buffer.write(encode(result))
    except KeyboardInterrupt:
        pass
    except Exception as exc:
        if sys.stderr:
            sys.stderr.buffer.write(encode(dict(error=message(exc))))
        elif os.name == 'nt':
            import ctypes

            ctypes.windll.user32.MessageBoxW(0, message(exc), 'LocalDesk', 16)
        sys.exit(1)
