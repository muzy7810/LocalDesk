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
