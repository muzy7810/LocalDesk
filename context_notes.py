"""Read-only catalog and explicitly selected project context."""

import os
from pathlib import Path
from storage import need, digest, encode


def mask(text):
    import re

    text = re.sub(r"\[\[.*?\]\]", "【已隐藏】", text, flags=re.S)
    need("[[" not in text and "]]" not in text, "私密段落括号不完整")
    text = re.sub(r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}", "【邮箱】", text)
    text = re.sub(r"(?<!\d)\d{17}[0-9xX](?!\d)", "【证件号】", text)
    text = re.sub(
        r"(?<!\d)(?:\+?86[- ]?)?1[3-9]\d[- ]?\d{4}[- ]?\d{4}(?!\d)", "【手机】", text
    )
    return text


class ReadOnlyWorkspace:
    root = Path(
        os.environ.get("LOCALDESK_DATA")
        or next(
            (
                folder
                for folder in (
                    Path.home() / "Documents/LocalDesk-Private/personal",
                    Path.home() / ".localdesk",
                )
                if (folder / "workspace.json").is_file()
            ),
            Path.home() / ".localdesk",
        )
    )
    path = root / "workspace.json"

    def read(self):
        from storage import parse, empty
        import sources, activity

        if os.environ.get("LOCALDESK_NO_IMPORT") == "1":
            return empty(), digest(encode(empty()))
        if self.path.is_file():
            raw = self.path.read_bytes()
            return parse(raw), digest(raw)
        doc = empty()
        for n, root in enumerate(sources.suggestions()):
            key = f"local-{n}"
            doc["roots"][key] = dict(root, id=key)
        doc["historySources"] = [h for h in activity.HOSTS if activity.available(h)]
        return doc, digest(encode(doc))


def catalog():
    import activity, sources

    doc, version = ReadOnlyWorkspace().read()
    items = []
    for group in ("flows", "cards", "plans", "tasks"):
        for value in doc[group].values():
            if value.get("archived"):
                continue
            item = dict(
                group=group,
                name=value["name"],
                summary=value.get("summary", ""),
                id=value["id"],
            )
            if group == "flows":
                item["paused"] = value.get("paused", False)
                item["steps"] = [
                    {
                        k: step.get(k, "")
                        for k in (
                            "name",
                            "purpose",
                            "input",
                            "output",
                            "implementation",
                        )
                    }
                    for step in value["steps"]
                ]
            if group == "plans":
                item["summary"] = " · ".join(
                    str(value.get(k, ""))
                    for k in ("host", "schedule", "legacyState")
                    if value.get(k)
                )
            if group == "tasks":
                item["summary"] = value.get("note", "")[:300]
            items.append(item)
    history = activity.read(doc)
    for row in history["items"]:
        if not row.get("hidden"):
            items.append(
                dict(
                    group="sessions",
                    name=row["name"],
                    id=row["id"],
                    summary=" · ".join(
                        filter(
                            None,
                            [
                                activity.LABELS[row["host"]],
                                row["time"][:10],
                                row["project"],
                                row.get("decision"),
                                row.get("note"),
                                row.get("next"),
                            ],
                        )
                    ),
                )
            )
    found, issues = sources.scan(doc)
    for row in found:
        items.append(
            dict(
                group="skills",
                name=row["name"],
                id=row["id"],
                summary=row["host"] + " · " + row["summary"],
            )
        )
    return dict(items=items, version=version[:10], issues=issues + history["issues"])
