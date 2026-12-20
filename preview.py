"""Loopback entry for the Windows desktop workspace."""

import json, secrets, sys, time, webbrowser
from http.server import ThreadingHTTPServer
import desk
from storage import APP, atomic, encode
from projects import Projects
import guard
from locking import writer

ROOT = guard.ROOT


class Preview(desk.Handler):
    def do_POST(self):
        if self.headers.get("X-Preview") != self.server.access:
            return self.send({}, 403)
        super().do_POST()


def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    identity = dict(
        app="LocalDesk",
        version="1.0.0",
        instance=desk.key_for(ROOT),
        build="release-1",
        token=secrets.token_hex(24),
    )
    info = ROOT / "server.json"

    def show(url):
        if sys.stdout:
            print(url, flush=True)
        if "--no-open" not in sys.argv:
            key = json.loads(info.read_bytes())["access"]
            webbrowser.open(url + "/#access=" + key)

    url = desk.existing(info, identity)
    if url:
        return show(url)
    # Another launch may still be binding its port after a restart.
    from contextlib import ExitStack

    with ExitStack() as stack:
        try:
            stack.enter_context(writer(ROOT))
        except ValueError:
            for _ in range(10):
                time.sleep(0.15)
                url = desk.existing(info, identity)
                if url:
                    return show(url)
            raise
        with ThreadingHTTPServer(("127.0.0.1", 0), Preview) as server:
            server.host = "127.0.0.1:" + str(server.server_port)
            server.identity = identity
            server.access = secrets.token_urlsafe(32)
            guard.protect()
            server.desk = Projects(ROOT)
            desk.ASSETS["/classic"] = desk.ASSETS["/"]
            for ext, mime in [
                ("html", "text/html"),
                ("js", "text/javascript"),
                ("css", "text/css"),
            ]:
                name = "project." + ext
                desk.ASSETS["/" if ext == "html" else "/" + name] = (name, mime)
            desk.ASSETS["/context.js"] = ("context.js", "text/javascript")
            server.assets = {
                name: (APP / "web" / name).read_bytes()
                for name, _ in desk.ASSETS.values()
            }
            server.assets["index.html"] = server.assets["index.html"].replace(
                b"<nav aria-label=",
                '<a href="/">返回项目 · 当前只读</a><nav aria-label='.encode(),
            )
            server.assets["desk.js"] = (
                server.assets["desk.js"]
                .replace(
                    b"'X-Desk': 'local',",
                    b"'X-Desk': 'local','X-Preview':sessionStorage.getItem('access'),",
                )
                .replace(
                    b"JSON.stringify({ op, ...data })",
                    b'JSON.stringify({ op:"classic", request:{op,...data} })',
                )
            )
            atomic(
                info,
                encode(
                    dict(
                        port=server.server_port, identity=identity, access=server.access
                    )
                ),
            )
            show("http://" + server.host)
            server.last = time.monotonic()
            server.timeout = 5
            while time.monotonic() - server.last < 3600 or server.desk.active:
                server.handle_request()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
