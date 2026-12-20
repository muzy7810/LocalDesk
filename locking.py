"""A per-project OS lock. The sentinel stays; the OS releases the lock on exit."""

from contextlib import contextmanager
import os


@contextmanager
def writer(root):
    records = root / "records"
    records.mkdir(exist_ok=True)
    with (records / "writer.lock").open("a+b") as lock:
        lock.seek(0)
        try:
            if os.name == "nt":
                import msvcrt

                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise ValueError("另一项维护正在提交，请稍后重新读取登记与预览。") from exc
        yield
