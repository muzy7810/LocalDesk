"""Discover installed skill definitions and project roots without executing them."""

from pathlib import Path
import os, sqlite3, json, re
from contextlib import closing
from storage import digest, need
import activity

HOME = Path.home()
HOSTS = {
    "Codex": Path(os.getenv("CODEX_HOME") or HOME / ".codex"),
    "DeepSeek": Path(os.getenv("DSH_HOME") or HOME / ".dsh"),
    "WorkBuddy": HOME / ".workbuddy",
    "Agents": HOME / ".agents",
    "Claude": HOME / ".claude",
    "CodeBuddy": HOME / ".codebuddy",
}


def read_json(f):
    return json.loads(f.read_bytes())


def database(p):
    return closing(sqlite3.connect(p.as_uri() + "?mode=ro", uri=True, timeout=2))


def identifier(s):
    return digest(str(s).casefold().encode())[:20]


def definition(path):
    need(
        path.is_file() and path.stat().st_size <= 1024 * 1024,
        "技能文件已移动或超过 1 MB",
    )
    text = path.read_text(encoding="utf-8-sig")
    need(text.strip(), "技能内容为空")
    meta = {}
    if text.startswith("---\n"):
        header = text.partition("\n---\n")[0]
        for k, v in re.findall(r"(?m)^([a-z_]+):[ \t]*(.*)$", header):
            meta[k] = v.strip().strip("'\"")
    name = meta.get("name") or path.parent.name
    desc = meta.get("description", "")
    if desc in (">", "|", ">-", "|-"):
        desc = " ".join(
            x.strip()
            for x in header.split("description:", 1)[1].splitlines()[1:]
            if x.startswith(" ")
        )
    return name, meta.get("display_name") or name, desc, text


def skills(roots, extra, issues, excluded=(), known=None):
    items = {}
    seen = set()
    projects = set()

    def add(p, host, kind, disabled=False, origin="", provider="", cached=False):
        try:
            if not p.is_file():
                return
            path = p.resolve()
            if str(path).startswith("\\\\") or any(
                path.is_relative_to(x) for x in excluded
            ):
                return
            pair = (str(path).casefold(), host.split(" · ")[0])
            if pair in seen:
                return
            seen.add(pair)
            name, title, desc, text = definition(p)
            key = identifier(name)
            group = items.setdefault(
                key,
                dict(
                    id=key,
                    name=name,
                    title=title,
                    description=desc[:300],
                    kind=kind,
                    copies=[],
                ),
            )
            header = text.partition("\n---\n")[0] if text.startswith("---\n") else ""
            repo = re.search(
                r"""(?m)^\s*(?:official_repository|repository|homepage):\s*['"]?(https://github\.com/[\w.-]+/[\w.-]+)""",
                header,
            )
            if repo:
                origin = repo[1]
            group["copies"].append(
                dict(
                    path=str(p),
                    host=host,
                    origin=origin,
                    provider=provider,
                    cached=cached,
                    description=desc[:320],
                    kind=kind,
                    disabled=bool(disabled),
                    hash=digest(text.encode()),
                    id=identifier(str(p) + host),
                )
            )
        except (OSError, ValueError, RuntimeError):
            issues.append("技能无法读取 · " + p.parent.name)

    def folder(p, host, kind):
        if p.is_dir():
            for f in p.glob("*/SKILL.md"):
                add(f, host, kind)

    for host, p in HOSTS.items():
        folder(p / "skills", host, "个人")
        folder(
            p / "skills/.system",
            host,
            (
                "内置"
                if (p / "skills/.system/.codex-system-skills.marker").is_file()
                else "个人"
            ),
        )
    for r in roots:
        if r.get("kind") == "skills":
            p = Path(r["path"])
            if not any(
                p in (v / "skills", v / "skills/.system") for v in HOSTS.values()
            ):
                folder(p, r["name"], "个人")
    for host in ("workbuddy", "codex", "dsh"):
        if not activity.available(host):
            continue
        try:
            for row in activity.sessions(host, excluded=excluded)[0]:
                if row["folder"]:
                    projects.add(Path(row["folder"]))
            if host == "workbuddy":
                with database(activity.database(host)) as db:
                    for f, source, disabled in db.execute(
                        "select file_path,source,disabled from local_skills"
                    ):
                        p = Path(f)
                        add(
                            p,
                            "WorkBuddy",
                            "内置" if source in ("builtin", "connector") else "个人",
                            disabled,
                        )
                        if source:
                            for g in items.values():
                                for c in g["copies"]:
                                    if c["path"] == str(p):
                                        c["disabled"] = bool(disabled)
                                        c["provider"] = source
                                        if source in ("builtin", "connector"):
                                            c["kind"] = "内置"
        except (OSError, sqlite3.Error, ValueError, KeyError):
            issues.append(host + " 项目索引读取失败")
    for base in [
        HOME / "WorkBuddy",
        HOME / "Documents/ChatGPT",
        HOME / "Documents/Codex",
        HOME / "Desktop",
        HOME / "Projects",
        HOME / "Documents/Projects",
        HOME / "Documents/GitHub",
        HOME / "source/repos",
    ]:
        if base.is_dir():
            projects.update(
                x for x in base.glob("*") if x.is_dir() and not x.is_junction()
            )
    if known is not None:
        known.update(
            p
            for p in projects
            if p != HOME
            and len(p.drive) == 2
            and not any(p.is_relative_to(x) for x in excluded)
        )
    for base in sorted(projects):
        if (
            not base.is_absolute()
            or len(base.drive) != 2
            or base == HOME
            or base == Path(base.anchor)
            or not base.is_relative_to(HOME)
            and not base.drive
        ):
            continue
        for host, p in HOSTS.items():
            folder(base / p.name / "skills", host + " · " + base.name, "项目")
        folder(base / "skills", base.name, "项目")
        for p in base.glob("*/workbuddy-skill/SKILL.md"):
            add(p, base.name, "项目")
    for v in extra:
        p = Path(v)
        if not p.is_dir():
            issues.append("技能目录不可用 · " + p.name)
            continue
        for base, dirs, files in os.walk(p):
            dirs[:] = [
                x
                for x in dirs
                if x not in (".git", "node_modules", "__pycache__", ".venv", "runtime")
                and not (Path(base) / x).is_junction()
            ]
            if "SKILL.md" in files:
                add(Path(base) / "SKILL.md", p.name, "项目")
    for host, p in HOSTS.items():
        cache = p / "plugins/cache"
        if cache.is_dir():

            def manifest(name):
                try:
                    data = read_json(p / "plugins" / name)
                    return data if isinstance(data, dict) else {}
                except (ValueError, OSError):
                    return {}

            markets = manifest("known_marketplaces.json")
            builtin = {
                (v.get("marketplaceName"), v.get("name"))
                for v in manifest("configured-plugins.json").get(
                    "builtInMarketPlugins", []
                )
                if isinstance(v, dict)
            }
            installed = manifest("installed_plugins.json").get("plugins", {})
            paths = (
                {
                    Path(v["installPath"])
                    for rows in installed.values()
                    if isinstance(rows, list)
                    for v in rows
                    if isinstance(v, dict) and isinstance(v.get("installPath"), str)
                }
                if isinstance(installed, dict)
                else set()
            )
            for f in cache.glob("*/*/*/skills/*/SKILL.md"):
                market, plugin = f.relative_to(cache).parts[:2]
                meta = markets.get(market) or {}
                system = (
                    (market, plugin) in builtin
                    or (
                        isinstance(meta, dict)
                        and (
                            meta.get("isBuiltIn") is True
                            or meta.get("type") == "provider"
                        )
                    )
                    or (
                        host == "Codex"
                        and market in ("openai-bundled", "openai-primary-runtime")
                    )
                )
                add(
                    f,
                    host,
                    "内置" if system else "插件",
                    provider=market + "/" + plugin,
                    cached=not system and f.parents[2] not in paths,
                )
    return sorted(
        items.values(),
        key=lambda g: (
            ["个人", "项目", "内置", "插件"].index(g["kind"]),
            g["name"].lower(),
        ),
    )


def content(c):
    p = Path(c["path"])
    *_, text = definition(p)
    need(digest(text.encode()) == c["hash"], "技能内容已变化，请刷新后再用")
    return text


def prompt(c, reference=""):
    text = content(c)
    base = Path(c["path"]).parent
    if reference:
        f = (base / reference).resolve()
        need(
            f.is_relative_to(base.resolve())
            and f.suffix == ".md"
            and f.is_file()
            and f.stat().st_size < 50000,
            "缺少技能参考文件",
        )
        text += "\n" + f.read_text("utf-8-sig")
    need(len(text) < 70000, "技能过长，无法用于本次任务")
    return text
