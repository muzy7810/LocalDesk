"""Index local metadata. Retrieve one answer only after the user selects a session."""

from contextlib import closing
from datetime import datetime
from pathlib import Path

import json
import os
import re
import sqlite3
from urllib.parse import unquote, urlsplit
from storage import digest, need
import sources


ID = re.compile(r"[0-9a-fA-F]{8}(?:-?[0-9a-fA-F]{4}){3}-?[0-9a-fA-F]{12}")
HOSTS = ("codex", "workbuddy", "dsh")
LABELS = {"codex": "Codex", "workbuddy": "WorkBuddy", "dsh": "DeepSeek Harness"}


def database(host):
    need(host in HOSTS, "不支持此来源")
    if host == "dsh":
        return (
            Path(os.environ.get("DSH_HOME") or Path.home() / ".dsh")
            / "storages/session_projcache/sessions"
        )
    if host == "workbuddy":
        return Path.home() / ".workbuddy/workbuddy.db"
    return (
        Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex") / "state_5.sqlite"
    )


def options(doc):
    return dict(connected=doc.get("historySources", []))


def path_value(value):
    if not value or not isinstance(value, str):
        return ""
    if value.startswith("\\\\?\\") and re.match(r"[a-zA-Z]:\\", value[4:]):
        value = value[4:]
    if value.startswith(("\\\\", "//")) or "\0" in value:
        return ""
    p = Path(value)
    if (
        not p.is_absolute()
        or p.drive.startswith("\\\\")
        or ":" in str(p)[len(p.drive) :]
    ):
        return ""
    return str(p)


def file_info(path):
    return dict(
        name=Path(path).name,
        path=path,
        key=digest(path.encode()),
        status=sources.destination(path),
    )


def excluded_path(value, excluded):
    if not excluded:
        return False
    path = sources.local(value)
    return any(path.is_relative_to(root) for root in excluded)


def indexed_files(index, session, excluded=()):
    path = index / (session + ".json")
    if not path.is_file():
        return []
    need(
        path.resolve().is_relative_to(index.resolve())
        and path.stat().st_size < 4_000_000,
        "文件索引不可读",
    )
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    rows = {}
    for a in data["artifacts"]:
        if not isinstance(a, dict) or not isinstance(a.get("_meta"), dict):
            continue
        if a["_meta"].get("ownerConversationId") != session:
            continue
        uri = urlsplit(a.get("uri", ""))
        if uri.scheme != "file" or uri.netloc or uri.query or uri.fragment:
            continue
        decoded = unquote(uri.path, errors="strict")
        if os.name == "nt" and re.match("^/[a-zA-Z]:/", decoded):
            decoded = decoded[1:]
        value = path_value(decoded)
        if not value or Path(value).suffix.lower() not in sources.DOCUMENTS:
            continue
        if Path(value).name.startswith(("~", ".")):
            continue
        if value not in rows and not excluded_path(value, excluded):
            rows[value] = file_info(value)
    return sorted(rows.values(), key=lambda f: f["status"] != "文件存在")


def available(host):
    return database(host).is_dir() if host == "dsh" else database(host).is_file()


def harness(folder, key=""):
    # Only use the desktop's projection, never expand the conversation archive.
    need(folder.is_dir(), "没有找到会话目录")
    ids = {
        f.parent.name.removeprefix("session-")
        for f in (folder.parents[2] / "sessions").glob(
            "*/session-*/session.v4.jsonl.zstd"
        )
    }
    out = []
    errors = 0
    for f in folder.glob("*.json"):
        sid = f.stem.removeprefix("session-")
        if key and sid != key or sid not in ids or not ID.fullmatch(sid):
            continue
        try:
            need(
                f.stat().st_size < 4000000
                and f.resolve().is_relative_to(folder.resolve()),
                "索引不可用",
            )
            record = json.loads(f.read_bytes())["record"]
            rows = record["rows"]
            meta = rows["sessionListMetadata"]["val"]
            if rows.get("subagent", {}).get("val") or meta.get("blank"):
                continue
            name = rows.get("title", {}).get("val")
            if not name:
                continue
            ts = meta.get("lastPromptAt") or record["identity"]["createdAt"]
            need(
                isinstance(name, str) and name.strip() and type(ts) is int,
                "缺少标题或时间",
            )
            out.append((sid, name, record["identity"]["cwd"], ts / 1000))
        except (KeyError, TypeError, OSError, ValueError, AttributeError, RuntimeError):
            errors += 1
    return sorted(out, key=lambda x: x[3], reverse=True)[:500], errors


def sessions(host, key="", excluded=()):
    path = database(host)
    if host == "codex":
        sql = """SELECT id, name, cwd, updated_at FROM threads
               WHERE archived=0 AND source IN ('cli','vscode','appServer')
               AND name IS NOT NULL AND length(trim(name))>0"""
    else:
        sql = """SELECT id,coalesce(nullif(custom_title,''),title),cwd,coalesce(last_activity_at,updated_at)/1000
               FROM sessions WHERE deleted_at IS NULL"""
    if key:
        sql += " AND id=?"
    sql += " ORDER BY 4 DESC LIMIT 500"
    errors = 0
    if host == "dsh":
        rows, errors = harness(path, key)
    else:
        with closing(
            sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=1)
        ) as db:
            db.execute("PRAGMA query_only=ON")
            rows = db.execute(sql, (key,) if key else ()).fetchall()
    items = []
    for sid, name, cwd, ts in rows:
        if (
            not isinstance(sid, str)
            or not ID.fullmatch(sid)
            or not isinstance(name, str)
            or not name.strip()
        ):
            continue
        try:
            when = datetime.fromtimestamp(ts).astimezone().isoformat()
            folder = path_value(cwd)
            if folder and excluded_path(folder, excluded):
                continue
            item = dict(
                id=host + ":" + sid,
                host=host,
                name=name.strip()[:180],
                time=when,
                folder=folder,
                project=Path(folder).name if folder else "",
                files=[],
            )
            items.append(item)
            if host == "workbuddy":
                item["files"] = indexed_files(
                    path.parent / "artifact-index", sid, excluded
                )
        except (
            OSError,
            KeyError,
            AttributeError,
            TypeError,
            ValueError,
            OverflowError,
            RuntimeError,
        ):
            errors += 1
    return items, errors


def read(doc):
    result = options(doc)
    items = []
    issues = []
    for host in result["connected"]:
        try:
            rows, errors = sessions(host, excluded=doc.get("excluded", ()))
            for item in rows:
                decorate(doc, item)
            items.extend(rows)
            if errors:
                issues.append(LABELS[host] + " 部分文件索引无法读取，已跳过")
        except (OSError, sqlite3.Error, ValueError):
            issues.append(LABELS[host] + " 的本机索引不可用，请检查安装、权限或版本")
    items.sort(key=lambda x: x["time"], reverse=True)
    return result | dict(items=items, issues=issues)


def selected(doc, item_id):
    host, _, sid = item_id.partition(":")
    need(host in doc.get("historySources", []) and ID.fullmatch(sid), "会话来源未连接")
    rows, _ = sessions(host, sid, doc.get("excluded", ()))
    need(len(rows) == 1 and rows[0]["id"] == item_id, "记录已移除，请刷新")
    decorate(doc, rows[0])
    return rows[0]


def decorate(doc, item):
    note = doc.get("continuity", {}).get(item["id"], {})
    item.update(
        note=note.get("note", ""),
        next=note.get("next", ""),
        decision=note.get("decision", ""),
    )
    hide = note.get("hidden", [])
    item["hidden"] = sum(f["key"] in hide for f in item["files"])
    item["files"] = [f for f in item["files"] if f["key"] not in hide]
    for path in note.get("files", []):
        if not excluded_path(path, doc.get("excluded", ())) and not any(
            f["path"] == path for f in item["files"]
        ):
            item["files"].insert(0, file_info(path) | dict(manual=True))


def selected_text(doc, key):
    host, _, sid = key.partition(":")
    if host == "codex":
        answer = previous_answer(doc, key)
        return answer["body"] + ("（只取前 5000 字）" if answer["truncated"] else "")
    selected(doc, key)
    if host == "dsh":
        folder = database(host)
        for name in [sid, "session-" + sid]:
            path = folder / (name + ".json")
            if (
                not path.is_file()
                or path.resolve().parent != folder.resolve()
                or path.stat().st_size > 4000000
            ):
                continue
            rows = json.loads(path.read_bytes())["record"]["rows"]
            turns = rows.get("turnOutline", {}).get("val", {}).get("turns", [])
            if (
                turns
                and isinstance(turns[-1].get("response"), str)
                and turns[-1]["response"].strip()
            ):
                return "最近一轮摘要\n" + turns[-1]["response"][:5000]
    if host == "workbuddy":
        folder = database(host).parent / "projects"
        paths = list(folder.glob("*/" + sid + ".jsonl"))
        if (
            len(paths) == 1
            and paths[0].resolve().is_relative_to(folder.resolve())
            and not excluded_path(str(paths[0]), doc.get("excluded", []))
        ):
            path = paths[0]
            with path.open("rb") as stream:
                offset = max(0, path.stat().st_size - 1048576)
                stream.seek(offset)
                lines = stream.read(1048576).splitlines()[int(offset > 0) :]
            for line in reversed(lines):
                if not line.strip():
                    continue
                msg = json.loads(line)
                if msg.get("type") != "message":
                    continue
                if (
                    msg.get("sessionId") != sid
                    or msg.get("role") != "assistant"
                    or msg.get("status") not in (None, "completed")
                ):
                    break
                body = "\n".join(
                    part["text"]
                    for part in msg.get("content", [])
                    if isinstance(part, dict)
                    and part.get("type") == "output_text"
                    and isinstance(part.get("text"), str)
                )
                if body.strip():
                    return body[:5000] + (
                        "（只取前 5000 字）" if len(body) > 5000 else ""
                    )
                break
    return "只有对话信息，没有可接续的答复。"


def previous_answer(doc, key):
    """One explicitly selected Codex turn. Never use partial messages or tool output."""
    item = selected(doc, key)
    need(item["host"] == "codex", "只支持在 Codex 中读取上次答复")
    sid = key.partition(":")[2]
    db = database("codex")
    with closing(
        sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=1)
    ) as conn:
        row = conn.execute(
            "SELECT rollout_path FROM threads WHERE archived=0 AND id=?", (sid,)
        ).fetchone()
    need(row and path_value(row[0]), "没有本机会话文件")
    path = sources.local(path_value(row[0]))
    need(
        path.suffix == ".jsonl"
        and path.is_relative_to((db.parent / "sessions").resolve())
        and not excluded_path(path, doc.get("excluded", [])),
        "会话文件不在允许的位置",
    )
    with path.open("rb") as stream:
        header = json.loads(stream.readline(65536))
        need(
            header.get("type") == "session_meta" and header["payload"].get("id") == sid,
            "会话归属不一致",
        )
        stream.seek(max(0, path.stat().st_size - 524288))
        lines = stream.read(524288).splitlines()[1:]
    for line in reversed(lines):
        if b"task_complete" not in line:
            continue
        try:
            msg = json.loads(line)
        except (ValueError, UnicodeError):
            continue
        event = msg.get("payload", {})
        if msg.get("type") != "event_msg" or event.get("type") != "task_complete":
            continue
        body = event.get("last_agent_message")
        if not isinstance(body, str) or not body.strip():
            break
        body = body.split("<oai-mem-citation>")[0].strip()
        files = {}
        for v in re.findall(r"\]\(<?([^<>\n)]+)>?\)", body)[:20]:
            v = unquote(v)
            if os.name == "nt" and re.match("^/[a-zA-Z]:/", v):
                v = v[1:]
            v = path_value(v)
            if (
                v
                and not excluded_path(v, doc.get("excluded", []))
                and sources.destination(v) == "文件存在"
            ):
                files[v] = file_info(v)
        return dict(
            body=body[:5000],
            truncated=len(body) > 5000,
            time=msg.get("timestamp", ""),
            files=list(files.values()),
        )
    raise ValueError("近期没有找到完整答复，可回到原对话查看。")
