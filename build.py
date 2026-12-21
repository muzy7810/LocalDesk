"""Build the portable Windows x64 release. Run from the source root."""

import hashlib
import tempfile
import shutil
import urllib.request
import zipfile
from pathlib import Path

build = Path("build")
build.mkdir(exist_ok=True)
target = Path(tempfile.mkdtemp(dir=build)) / "LocalDesk"
runtime = target / "runtime"
runtime.mkdir(parents=True, exist_ok=True)


def fetch(name, url, expected):
    path = build / name
    if not path.exists():
        urllib.request.urlretrieve(url, path)
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f"Checksum failed: {path}")
    return zipfile.ZipFile(path)


with fetch(
    "py.zip",
    "https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip",
    "52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964",
) as python:
    python.extractall(runtime)
(runtime / "python314._pth").write_text("python314.zip\n.\n..\n", encoding="ascii")
with fetch(
    "win.whl",
    "https://files.pythonhosted.org/packages/21/82/3bf86d2e2808902013132e1ce905a7da0da53790f3836c64bf44d55e24f3/pywin32-312-cp314-cp314-win_amd64.whl",
    "a4dd3a848290ef724347b19f301045831d8e802fa4464f491b98b1e0a081432e",
) as wheel:
    for mod in (
        "win32api",
        "win32security",
        "win32event",
        "win32job",
        "win32process",
        "win32file",
    ):
        (runtime / (mod + ".pyd")).write_bytes(wheel.read("win32/" + mod + ".pyd"))
    (runtime / "pywintypes314.dll").write_bytes(
        wheel.read("pywin32_system32/pywintypes314.dll")
    )
    (runtime / "pywin32-LICENSE.txt").write_bytes(wheel.read("win32/License.txt"))

for name in (
    "inventory.py",
    "hub.py",
    "schedules.py",
    "buddy.ps1",
    "library.py",
    "catalog.py",
    "skills/localdesk-register/SKILL.md",
    "web/shelf.js",
    "web/shelf.css",
    "activity.py",
    "background.py",
    "codex_run.py",
    "context_notes.py",
    "desk.py",
    "folders.py",
    "guard.py",
    "locking.py",
    "preview.py",
    "projects.py",
    "sources.py",
    "storage.py",
    "text-only.yml",
    "LocalDesk.cmd",
    "README.md",
    "README.zh-CN.md",
    "LICENSE",
    "web/index.html",
    "web/app.js",
    "web/app.css",
    "docs/home.png",
    "docs/workflow.png",
    "docs/demo.gif",
):
    dest = target / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(name, dest)
print(
    shutil.make_archive(
        str(build / "LocalDesk-Windows-x64"), "zip", target.parent, "LocalDesk"
    )
)
# Build a self-extracting, per-user Windows launcher using the system .NET Framework compiler.
import subprocess
import os
from PIL import Image, ImageDraw

icon = Image.new("RGBA", (128, 128))
pen = ImageDraw.Draw(icon)
pen.rounded_rectangle((0, 0, 127, 127), radius=30, fill="#1b4947")
pen.line([(34, 30), (34, 93), (97, 93)], fill="white", width=12)
pen.line([(61, 34), (61, 66), (96, 66)], fill="white", width=12)
icon.save(
    build / "app.ico",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128)],
)
compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
subprocess.run(
    [
        str(compiler),
        "/nologo",
        "/target:winexe",
        "/platform:x64",
        "/win32icon:build/app.ico",
        "/out:build/LocalDesk-Windows-x64.exe",
        "/resource:build/LocalDesk-Windows-x64.zip,payload",
        "/r:System.IO.Compression.dll",
        "/r:System.IO.Compression.FileSystem.dll",
        "/r:Microsoft.CSharp.dll",
        "Launcher.cs",
    ],
    check=True,
)
(build / "SHA256SUMS.txt").write_text(
    "".join(
        hashlib.sha256(p.read_bytes()).hexdigest() + "  " + p.name + "\n"
        for p in (
            build / "LocalDesk-Windows-x64.exe",
            build / "LocalDesk-Windows-x64.zip",
        )
    ),
    encoding="ascii",
)
