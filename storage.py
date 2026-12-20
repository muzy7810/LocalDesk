"""Atomic writes and validation of the read-only v1 workspace."""

import hashlib
import json
import os
import re
from datetime import datetime
from pathlib import Path
from tempfile import NamedTemporaryFile


APP = Path(__file__).resolve().parent
TABLES = ("roots", "cards", "flows", "tasks", "plans")
ID = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}")


def now():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def encode(obj):
    return (
        json.dumps(obj, ensure_ascii=False, sort_keys=True, indent=2, allow_nan=False)
        + "\n"
    ).encode()


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def need(test, message):
    if not test:
        raise ValueError(message)


def atomic(path, raw):
    with NamedTemporaryFile(dir=path.parent, prefix=".write-", delete=False) as out:
        temp = Path(out.name)
        try:
            out.write(raw)
            out.flush()
            os.fsync(out.fileno())
            out.close()
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def empty():
    return dict(schema=1, revision=0, changes=[], **{k: {} for k in TABLES})


def validate(d):
    need(
        isinstance(d, dict) and d.get("schema") == 1 and type(d.get("revision")) is int,
        "数据格式或版本不支持",
    )
    need(
        isinstance(d.get("changes"), list)
        and all(isinstance(x, dict) for x in d["changes"]),
        "变更记录损坏",
    )
    for table in TABLES:
        need(isinstance(d.get(table), dict), "缺少数据表 " + table)
        for key, x in d[table].items():
            need(
                ID.fullmatch(key)
                and isinstance(x, dict)
                and x.get("id") == key
                and isinstance(x.get("name"), str)
                and x["name"].strip(),
                "记录不完整 " + table,
            )
            need(
                all(
                    isinstance(x.get(k, ""), str)
                    for k in (
                        "summary",
                        "host",
                        "note",
                        "card",
                        "updated",
                        "schedule",
                        "prompt",
                        "error",
                    )
                ),
                "字段格式损坏",
            )
            need(
                all(
                    type(x.get(k, False)) is bool
                    for k in ("favorite", "archived", "done", "paused")
                ),
                "标记格式损坏",
            )
    links = d.get("historySources", [])
    need(
        isinstance(links, list)
        and len(links) <= 3
        and all(x in ("codex", "workbuddy", "dsh") for x in links),
        "来源设置损坏",
    )
    for k in ("continuity", "acknowledged", "outputs"):
        need(isinstance(d.get(k, {}), dict), "工作关联损坏")
    for v in d.get("continuity", {}).values():
        need(
            isinstance(v, dict)
            and all(isinstance(v.get(k, ""), str) for k in ("note", "next", "decision"))
            and all(
                isinstance(v.get(k, []), list) and all(isinstance(i, str) for i in v[k])
                for k in ("files", "hidden")
                if k in v
            ),
            "进度损坏",
        )
    need(
        isinstance(d.get("excluded", []), list)
        and all(
            isinstance(i, str) and Path(i).is_absolute() for i in d.get("excluded", [])
        ),
        "排除目录损坏",
    )
    need(all(isinstance(v, str) for v in d.get("outputs", {}).values()), "成果关联损坏")
    copies = d.get("copies", {})
    need(
        isinstance(copies, dict)
        and all(
            isinstance(v, dict) and isinstance(v.get("time"), str)
            for v in copies.values()
        ),
        "复制记录损坏",
    )
    for root in d["roots"].values():
        need(
            isinstance(root.get("path"), str)
            and root.get("kind") in ("skills", "plugins", "files", "results"),
            "目录设置损坏",
        )
    seen = set()
    for c in d["cards"].values():
        for field in ("aliases", "requires", "related", "entries"):
            need(isinstance(c.get(field), list), "能力字段缺失 " + field)
        need(
            all(
                isinstance(a, str) for a in c["aliases"] + c["requires"] + c["related"]
            ),
            "别名或关联无效",
        )
        for e in c["entries"]:
            need(
                isinstance(e, dict)
                and isinstance(e.get("id"), str)
                and ID.fullmatch(e["id"])
                and e["id"] not in seen,
                "入口标识重复或损坏",
            )
            seen.add(e["id"])
            need(
                e.get("host")
                and e.get("kind")
                and all(
                    isinstance(e.get(k, ""), str)
                    for k in ("host", "prompt", "root", "path", "url")
                ),
                "入口格式错误",
            )
        for k in c["requires"]:
            need(
                k in d["cards"]
                and (c.get("archived") or not d["cards"][k].get("archived")),
                "请先处理必需依赖 " + k,
            )
    visited = set()

    def visit(key, stack):
        need(key not in stack, "必需依赖不能成环")
        if key in visited:
            return
        for dep in d["cards"][key]["requires"]:
            visit(dep, stack | {key})
        visited.add(key)

    for key in d["cards"]:
        visit(key, set())
    for t in d["tasks"].values():
        need(
            all(isinstance(t.get(k, ""), str) for k in ("flow", "keep", "improve"))
            and (not t.get("flow") or t["flow"] in d["flows"]),
            "复盘记录损坏",
        )
        need(
            isinstance(t.get("files"), list)
            and all(isinstance(f, str) for f in t["files"]),
            "成果引用损坏",
        )
        need(
            isinstance(t.get("history", []), list)
            and all(
                isinstance(e, dict)
                and isinstance(e.get("fields"), list)
                and isinstance(e.get("previous", []), list)
                for e in t.get("history", [])
            ),
            "任务历史损坏",
        )
        need(
            isinstance(t.get("entries"), list) and set(t["entries"]) <= seen,
            "任务引用了不存在的入口",
        )
    for f in d["flows"].values():
        need(
            isinstance(f.get("steps"), list)
            and all(
                isinstance(s, dict)
                and isinstance(s.get("name"), str)
                and all(
                    isinstance(s.get(k, ""), str)
                    for k in ("purpose", "input", "output", "implementation")
                )
                and isinstance(s.get("uses"), list)
                and set(s["uses"]) <= d["cards"].keys()
                for s in f["steps"]
            ),
            "流程步骤损坏",
        )
    for p in d["plans"].values():
        need(
            p.get("source") in ("manual", "github", "windows", "workbuddy")
            and isinstance(p.get("url"), str),
            "自动化来源无效",
        )
    return d


def parse(raw):
    try:
        return validate(json.loads(raw.decode("utf-8-sig")))
    except (ValueError, TypeError, KeyError, AttributeError, RecursionError) as exc:
        raise ValueError(
            "工作区文件损坏或版本不支持，已停止写入。请检查旧工作区文件。"
        ) from exc
