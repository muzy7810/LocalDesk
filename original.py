"""Temporarily block direct reads of a user-selected local original by assistant tokens."""

from contextlib import contextmanager
from pathlib import Path
import threading
from storage import need, digest

lock = threading.Lock()


def inspect_file(name):
    import win32file as wf

    p = Path(name)
    need(
        p.is_absolute()
        and len(p.drive) == 2
        and ":" not in str(p)[2:]
        and p.suffix.lower() in (".txt", ".md", ".csv"),
        "仅支持本地 TXT、MD 和 CSV",
    )
    need(
        wf.GetDriveType(p.anchor) == 3 and p.resolve() == p and not p.is_symlink(),
        "请选择本机实体文件",
    )
    need(p.is_file() and p.stat().st_size <= 72000, "请选择小于 72 KB 的文本")
    raw = p.read_bytes()
    text = raw.decode("utf-8-sig")
    need(len(text) <= 18000 and "\0" not in text, "只支持 18000 字以内的 UTF-8 文本")
    return dict(path=str(p), hash=digest(raw)), text


@contextmanager
def protect_original(source):
    if not source:
        yield
        return
    import win32file as wf

    need(lock.acquire(False), "另一个原件正在受保护，请等它完成后再执行")
    try:
        path = source["path"]
        need(inspect_file(path)[0] == source, "原件已变化，请重新选择")
        # An exclusive handle is released by Windows even on abrupt termination.
        handle = wf.CreateFile(path, 0x80000000, 0, None, 3, 0x00200000, None)
        try:
            _, content = wf.ReadFile(handle, 72001)
            need(digest(content) == source["hash"], "原件已变化，请重新选择")
            yield
        finally:
            handle.Close()
    finally:
        lock.release()
