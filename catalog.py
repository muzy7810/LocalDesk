"""Private agent batches and local edits. No discovered commands are executed."""

import json, os
from pathlib import Path
from inventory import identifier
from storage import atomic, encode, digest, need
from library import describe, local, inside, definition, SLUG


def flow(raw):
    steps = raw["steps"]
    need(isinstance(steps, list) and 0 < len(steps) <= 60, "Invalid steps")

    def fields(row, names):
        need(isinstance(row, dict), "Invalid record")
        out = {k: row.get(k) if row.get(k) is not None else "" for k in names.split()}
        need(
            all(isinstance(v, str) and len(v) <= 8000 for v in out.values()),
            "Invalid text",
        )
        return out

    f = fields(raw, "id name purpose work")
    need(SLUG.fullmatch(f["id"]) and f["name"].strip(), "Invalid name")
    f["steps"] = [fields(s, "title tool agent prompt file") for s in steps]
    need(all(s["title"].strip() for s in f["steps"]), "Missing step")
    return f


class Catalog:
    def __init__(self, lib):
        self.lib = lib
        self.path = lib.root / "collection.json"
        self.inbox = lib.root / "inbox"
        self.inbox.mkdir(exist_ok=True)
        self.data = (
            json.loads(self.path.read_bytes())
            if self.path.exists()
            else dict(batches={}, ignore={}, edits={}, flows={}, merge={}, prefs={})
        )

    def save(self):
        atomic(self.path, encode(self.data))

    def snapshot(self):
        c = self.data
        issues = []
        result = self.lib.scan()
        refs = c.setdefault("locations", {})
        for row in result["candidates"]:
            row["ref"] = "project-" + identifier(row["path"])
        before = len(refs)
        refs.update({r["ref"]: r["path"] for r in result["candidates"]})
        if len(refs) != before:
            self.save()
        changed = False

        def modified(path):
            try:
                return path.stat().st_mtime_ns
            except OSError:
                return 0

        files = sorted(self.inbox.glob("*.json"), key=modified)
        for p in files:
            try:
                need(
                    p.is_file() and not p.is_symlink() and p.stat().st_size < 1000000,
                    "Invalid batch",
                )
                buf = p.read_bytes()
                h = digest(buf)
                if (
                    c["ignore"].get(p.name) == h
                    or c["batches"].get(p.name, {}).get("hash") == h
                ):
                    continue
                doc = json.loads(buf)
                tools = []
                for v in doc.get("tools", []):
                    root = Path(refs.get(v["root"], v["root"]))
                    need(local(root) and ".." not in root.parts, "Invalid project")
                    x = definition(v)
                    describe(x, root)
                    tools.append(dict(x, root=str(root)))
                flows = [flow(v) for v in doc.get("workflows", [])]
                links = doc.get("links", {})
                need(isinstance(links, dict), "Invalid links")
                for key, row in links.items():
                    need(
                        isinstance(row, dict)
                        and all(isinstance(v, str) for v in row.values()),
                        "Invalid link",
                    )
                need(tools or flows or links, "Empty")
                c["ignore"].pop(p.name, None)
                previous = c["batches"].get(p.name)
                c["undo"] = [p.name, h, previous]
                c["batches"][p.name] = dict(
                    hash=h,
                    tools=tools,
                    flows=flows,
                    links=links,
                    stamp=p.stat().st_mtime_ns,
                )
                changed = True
            except (
                ValueError,
                TypeError,
                AttributeError,
                KeyError,
                OSError,
                RuntimeError,
            ):
                issues.append(p.name)
        if changed:
            self.save()
        items = self.lib.items
        flows = {}
        links = {}
        aliases = {}
        for batch in sorted(c["batches"].values(), key=lambda b: b["stamp"]):
            links.update(batch.get("links", {}))
            for v in batch["tools"]:
                k = "tool:" + v["id"].lower()
                try:
                    x = describe(v, Path(v["root"]))
                    if k in items and items[k]["source"] != "AI":
                        continue
                    duplicate = next(
                        (
                            i
                            for i in items.values()
                            if i["key"] != k
                            and Path(i["root"]) == Path(x["root"])
                            and i["entry"] == x["entry"]
                        ),
                        None,
                    )
                    if duplicate:
                        aliases[k] = duplicate["key"]
                        continue
                    items[k] = dict(x, source="AI")
                except (OSError, ValueError, RuntimeError):
                    issues.append(v["name"])
            for f in batch["flows"]:
                flows[f["id"].casefold()] = f
        for k, x in items.items():
            overrides = c["edits"].get(k, {})
            x.update(overrides)
            if x.get("outputIssue"):
                x["latest"] = []
        flows.update(c["flows"])
        from datetime import datetime

        times = {}
        for x in items.values():
            for name in x["latest"]:
                path = Path(x["root"]) / x["output"] / name
                try:
                    times[str(path).lower()] = datetime.fromtimestamp(
                        path.stat().st_mtime
                    ).isoformat()
                except OSError:
                    pass
        result.update(
            times=times,
            edits=c["edits"],
            items=list(items.values()),
            workflows=flows,
            links=links,
            aliases=aliases,
            merged=c["merge"],
            prefs=c["prefs"],
            inbox=str(self.inbox),
            invalid=issues,
            undoBatch=bool(c.get("undo")),
        )
        return result

    def request(self, b):
        with self.lib.lock:
            op = b["op"]
            key = b.get("id", "")
            c = self.data
            if op == "catalog":
                return self.snapshot()
            if op == "collection-pref":
                need(key in ("welcome", "lang"), "Invalid preference")
                c["prefs"][key] = b["value"]
            elif op == "collection-undo":
                name, h, old = c.pop("undo")
                c["ignore"][name] = h
                if old:
                    c["batches"][name] = old
                else:
                    c["batches"].pop(name, None)
            elif op == "collection-flow":
                f = flow(b["flow"])
                c["flows"][f["id"]] = f
            elif op == "collection-edit":
                need(key in self.lib.items and b["name"].strip(), "Missing tool")
                c["edits"][key] = {
                    k: b[k].strip()[:340] for k in ("name", "purpose", "category")
                }
            elif op == "collection-merge":
                dest = b["target"]
                if dest:
                    need(
                        key in self.lib.items
                        and dest in self.lib.items
                        and key != dest
                        and dest not in c["merge"]
                        and key not in c["merge"].values(),
                        "Invalid merge",
                    )
                    c["merge"][key] = dest
                else:
                    c["merge"].pop(key, None)
            elif op == "collection-file":
                root = Path(self.lib.items[key]["root"])
                p = inside(root, b["file"])
                need(p.is_file(), "File missing")
                if p.suffix.lower() in (
                    ".pdf",
                    ".md",
                    ".txt",
                    ".png",
                    ".jpg",
                    ".docx",
                    ".csv",
                ):
                    os.startfile(str(p))
                else:
                    os.startfile(str(p.parent))
                return {}
            else:
                raise ValueError("Unknown action")
            self.save()
            return self.snapshot()
