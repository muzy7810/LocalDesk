import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from projects import Projects
from context_notes import compose


class Release(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.app = Projects(self.root)
        self.call = self.app.request
        self.key = self.call(dict(op="draft", goal="Summarize", source="Old input"))[
            "id"
        ]
        self.old = self.app.data["projects"][self.key]
        self.old.update(
            state="disputed",
            primary="Codex",
            reviewer="DeepSeek",
            third=True,
            answer="Old answer",
            review=dict(note="Correct the count", **{"pass": False}),
            finalReview={"pass": False, "note": "Check identifiers"},
        )

    def test_flow_reopens_with_new_input_only(self):
        key = self.call(
            dict(op="saveFlow", id=self.key, name="Notes", goal="Summarize")
        )["id"]
        app = Projects(self.root)
        flow = app.data["flows"][key]
        self.assertEqual(set(flow), {"name", "goal", "primary", "reviewer", "third"})
        result = app.request(
            dict(op="draft", flow=key, goal=flow["goal"], source="New input")
        )
        item = app.data["projects"][result["id"]]
        self.assertEqual(
            (item["primary"], item["reviewer"], item["third"]),
            ("Codex", "DeepSeek", True),
        )
        self.assertEqual(item["state"], "plan")
        self.assertNotIn("Old", json.dumps(item))
        app.request(dict(op="removeFlow", key=key))
        self.assertIn(self.key, app.data["projects"])

    def test_revision_is_separate_and_requires_confirmation(self):
        key = self.call(dict(op="revise", id=self.key, rev=0))["id"]
        draft = self.app.data["projects"][key]
        prompt = compose(self.app.data, draft)
        for part in (
            "Old answer",
            "Old input",
            "Correct the count",
            "Check identifiers",
        ):
            self.assertIn(part, prompt)
        self.assertEqual(draft["state"], "plan")
        self.assertFalse(draft.get("review"))
        draft.update(answer="Corrected", state="delivered")
        for ref, text in ((self.key, "Old answer"), (key, "Corrected")):
            path = self.call(dict(op="saveText", id=ref, rev=0))["path"]
            self.assertEqual(Path(path).read_text(encoding="utf-8-sig"), text)

    def test_lock_released_if_process_dies(self):
        path = self.root / "sample.txt"
        path.write_text("original", encoding="utf8")
        code = """import sys, original, time
source, _=original.inspect_file(sys.argv[1])
with original.protect_original(source):
    print('locked',flush=True)
    time.sleep(15)"""
        with subprocess.Popen(
            [sys.executable, "-B", "-c", code, str(path)], stdout=subprocess.PIPE
        ) as proc:
            try:
                self.assertEqual(proc.stdout.readline().strip(), b"locked")
                with self.assertRaises(OSError):
                    path.read_bytes()
            finally:
                proc.kill()
        self.assertEqual(path.read_bytes(), b"original")
