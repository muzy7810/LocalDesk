"""Loopback entry for the Windows desktop workspace."""

import os, json, secrets, sys, time, webbrowser
from pathlib import Path
from http.server import ThreadingHTTPServer
import desk
from storage import APP, atomic, encode
from hub import Hub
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
    old = ROOT.parent / "desk-34"
    if not old.is_dir():
        old = ROOT.parent / "desk-33"
    if not old.is_dir():
        old = ROOT.parent / "desk-32"
    if not old.is_dir():
        old = ROOT.parent / "desk-3"
    if not old.is_dir():
        old = ROOT.parent / "desk-beta"
    if not old.is_dir():
        old = ROOT.parent / "console-v2"
    if (
        ROOT.name == "workspace"
        and not os.environ.get("LOCALDESK_HOME")
        and not (ROOT / "projects.json").exists()
        and old.is_dir()
        and not (ROOT / "upgraded").exists()
    ):
        import shutil

        for name in ("tools", "backups", "inbox", "records"):
            if (old / name).is_dir() and not (ROOT / name).exists():
                shutil.copytree(old / name, ROOT / name)
        if (old / "results").is_dir():
            shutil.copytree(old / "results", ROOT / "results", dirs_exist_ok=True)
        for file in (
            "library.json",
            "collection.json",
            "register-v1.md",
            "preferences.json",
            "connector.py",
            "connector.json",
            "projects.json",
        ):
            if (old / file).is_file() and not (ROOT / file).exists():
                atomic(ROOT / file, (old / file).read_bytes())
        atomic(ROOT / "upgraded", b"1")
    identity = dict(
        app="LocalDesk",
        version="3.0.0-beta.6",
        instance=desk.key_for(ROOT),
        build="library-3",
        token=secrets.token_hex(24),
    )
    info = ROOT / "server.json"

    def show(url):
        if sys.stdout:
            print(url, flush=True)
        if "--no-open" not in sys.argv:
            key = json.loads(info.read_bytes())["access"]
            import os, subprocess

            full = url + "/#access=" + key
            for drive in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
                edge = (
                    Path(os.environ.get(drive, ""))
                    / "Microsoft/Edge/Application/msedge.exe"
                )
                if edge.is_absolute() and edge.is_file():
                    subprocess.Popen(
                        [str(edge), "--app=" + full, "--window-size=1440,940"]
                    )
                    return
            webbrowser.open(full)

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
            server.desk = Hub(ROOT)
            server.assets = {
                name: (APP / "web" / name).read_bytes()
                for name, _ in desk.ASSETS.values()
            }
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
