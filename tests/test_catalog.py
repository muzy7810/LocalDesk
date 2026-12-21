import json
import tempfile
import unittest
from pathlib import Path

from catalog import Catalog
from library import Library


class Registration(unittest.TestCase):
    def test_batch_update_recovery(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        project = root / "Brief"
        project.mkdir()
        (project / "index.html").write_text("Ready")
        (project / "README.md").write_text("Meeting actions")
        lib = Library(root)
        lib.projects = {project}
        cat = Catalog(lib)
        ref = cat.snapshot()["candidates"][0]["ref"]
        file = cat.inbox / "library.json"
        tool = dict(
            id="actions",
            name="Actions",
            purpose="Review notes",
            root=ref,
            entry="index.html",
        )
        flow = dict(
            id="review", name="Review", steps=[dict(title="Read", tool="actions")]
        )

        def write():
            file.write_text(json.dumps(dict(tools=[tool], workflows=[flow])))
            return cat.snapshot()

        first = write()
        self.assertEqual(first["items"][0]["root"], str(project))
        self.assertEqual(first["workflows"]["review"]["steps"][0]["tool"], "actions")
        tool["name"] = "Updated"
        self.assertEqual(len(write()["items"]), 1)
        file.write_text("{")
        self.assertEqual(cat.snapshot()["invalid"], [file.name])
        self.assertEqual(cat.snapshot()["items"][0]["name"], "Updated")
        write()
        cat.request(dict(op="collection-undo"))
        self.assertEqual(Catalog(lib).snapshot()["items"][0]["name"], "Actions")
        tool["entry"] = "../outside.exe"
        self.assertTrue(write()["invalid"] or cat.snapshot()["items"][0]["problem"])

    def test_three_updates_keep_preferences_and_missing_step_fields(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        project = root / "drafts"
        project.mkdir()
        (project / "index.html").write_text("ready")
        tool = dict(
            id="writer",
            name="Draft",
            root=str(project),
            entry="index.html",
            purpose="Edit",
        )
        step = dict(title="Review", agent=None, prompt="Read the draft")
        flow = dict(id="review", name="Review", steps=[step])
        lib = Library(root)
        cat = Catalog(lib)
        for n in range(3):
            tool["purpose"] = "Edit " + str(n)
            doc = dict(
                tools=[tool, dict(tool, id="duplicate")],
                workflows=[flow],
                links={"review": {"work": "tool:writer"}},
            )
            (cat.inbox / "library.json").write_text(json.dumps(doc))
            snap = cat.snapshot()
            self.assertEqual(len(snap["items"]), 1)
            self.assertEqual(snap["aliases"]["tool:duplicate"], "tool:writer")
            self.assertEqual(snap["workflows"]["review"]["steps"][0]["agent"], "")
            if not n:
                for field in ("stars", "hidden"):
                    lib.request(dict(op="shelf-pref", field=field, id="tool:writer"))
                cat.request(
                    dict(
                        op="collection-edit",
                        id="tool:writer",
                        name="Mine",
                        purpose="Write",
                        category="",
                    )
                )
        after = Catalog(Library(root)).snapshot()
        self.assertEqual(after["stars"], after["hidden"])
        self.assertEqual(after["stars"], ["tool:writer"])
        self.assertEqual(after["items"][0]["name"], "Mine")

    def test_skill_sources_and_versions(self):
        import inventory
        from unittest.mock import patch

        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        hosts = {"Codex": root / "A", "Claude": root / "B"}
        for host, p in hosts.items():
            skill = p / "skills" / "example" / "SKILL.md"
            skill.parent.mkdir(parents=True)
            skill.write_text(
                "---\nname: desk-example\nrepository: https://github.com/example/example\n---\n"
                + host
            )
        with patch.object(inventory, "HOSTS", hosts), patch.object(
            inventory, "HOME", root
        ), patch.object(inventory.activity, "available", return_value=False):
            result = inventory.skills([], [], [])
        self.assertEqual(len(result), 1)
        self.assertEqual(len({c["hash"] for c in result[0]["copies"]}), 2)
        self.assertEqual(
            result[0]["copies"][0]["origin"], "https://github.com/example/example"
        )
