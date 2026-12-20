"""Local assistant metadata discovery."""

import json
import os
from pathlib import Path
import re


from urllib.parse import urlsplit
from storage import digest, need

DOCUMENTS = {
    ".txt",
    ".md",
    ".pdf",
    ".docx",
    ".xlsx",
    ".pptx",
    ".png",
    ".jpg",
    ".jpeg",
    ".csv",
    ".webp",
}
HOSTS = {
    "Codex": ".codex/skills",
    "WorkBuddy": ".workbuddy/skills",
    "DeepSeek Harness": ".dsh/skills",
}


def website(value):
    try:
        p = urlsplit(value)
        return (
            p.scheme in ("http", "https")
            and p.hostname
            and p.username is None
            and not re.search(r"[\s\\\x00-\x1f]", value)
        )
    except ValueError:
        return False


def local(value):
    need(
        value and not value.startswith(("//", "\\\\")) and "\0" not in value,
        "只支持本机绝对路径",
    )
    f = Path(value).expanduser()
    need(
        f.is_absolute()
        and not f.drive.startswith("\\\\")
        and ":" not in str(f)[len(f.drive) :],
        "只支持本机绝对路径",
    )
    return f.resolve()


def destination(value):
    if website(value):
        return "网址 · 未联网核验"
    try:
        f = local(value)
        if (
            f.suffix.lower() not in DOCUMENTS
            or Path(value).suffix.lower() not in DOCUMENTS
        ):
            return "不支持打开"
        return "文件存在" if f.is_file() else "文件失效"
    except (ValueError, OSError, RuntimeError):
        return "路径不可用"


def metadata(f):
    need(f.stat().st_size <= 1024 * 1024, "元数据过大")
    s = f.read_text(encoding="utf-8-sig")
    if f.name == "SKILL.md":
        need(s.startswith("---\n") and "\n---" in s[4:], "缺少头部")
        fields = {}
        for line in s[4:].split("\n---", 1)[0].splitlines():
            k, sep, v = line.partition(":")
            if sep and k in ("name", "description", "version"):
                fields[k] = v.strip().strip("\"'")
    else:
        try:
            fields = json.loads(s)
        except RecursionError:
            raise ValueError("清单层次过深") from None
    need(
        isinstance(fields, dict)
        and isinstance(fields.get("name"), str)
        and fields["name"].strip(),
        "缺少名称",
    )
    desc = str(fields.get("description", ""))
    if desc in (">", "|", ">-", "|-"):
        desc = "多行描述请在原工具查看"
    return fields["name"][:180], desc[:500]


def candidates(folder, kind):
    # Versioned plugin caches have the shape publisher/name/version.
    depth = 3 if kind == "plugins" and folder.name == "cache" else 1
    level = [folder]
    for i in range(depth + 1):
        yield from level
        if i == depth:
            break
        level = [
            p
            for parent in level
            for p in sorted(parent.iterdir())
            if not p.name.startswith((".", "_"))
            and p.is_dir()
            and p.resolve().is_relative_to(folder)
        ]


def scan(d):
    found = []
    issues = []
    seen = {
        (e.get("root"), e.get("path"))
        for c in d["cards"].values()
        for e in c["entries"]
    }
    for r in d["roots"].values():
        try:
            folder = local(r["path"])
            if not folder.is_dir():
                raise ValueError()
            if r["kind"] in ("files", "results"):
                continue
            patterns = (
                ["SKILL.md"]
                if r["kind"] == "skills"
                else [".codex-plugin/plugin.json", ".codebuddy-plugin/plugin.json"]
            )
            for child in candidates(folder, r["kind"]):
                for pattern in patterns:
                    f = child / pattern
                    rel = f.relative_to(folder).as_posix()
                    if (r["id"], rel) in seen:
                        continue
                    try:
                        if not f.is_file() or not f.resolve().is_relative_to(folder):
                            continue
                        name, desc = metadata(f)
                        key = digest((r["id"] + "/" + rel).encode())[:24]
                        found.append(
                            dict(
                                id="found-" + key,
                                name=name,
                                summary=desc,
                                root=r["id"],
                                path=rel,
                                host=r["name"],
                                sha=digest(f.read_bytes()),
                                kind="skill" if pattern == "SKILL.md" else "plugin",
                            )
                        )
                    except (ValueError, OSError, RuntimeError):
                        issues.append(r["name"] + " 有无法读取的元数据，已跳过")
        except (ValueError, OSError, RuntimeError):
            issues.append(r["name"] + " 的目录不可用，请检查路径")
    return found, list(dict.fromkeys(issues))


def suggestions():
    options = [(n, p, "skills") for n, p in HOSTS.items()]
    options.extend(
        [
            ("Codex 插件", ".codex/plugins/cache", "plugins"),
            ("WorkBuddy 插件", ".workbuddy/plugins/cache", "plugins"),
        ]
    )
    return [
        dict(name=n, path=str(Path.home() / p), kind=k)
        for n, p, k in options
        if (Path.home() / p).is_dir()
    ]
