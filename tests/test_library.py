import json, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import library


class Shelf(unittest.TestCase):
    def setUp(self):
        self.base = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.root = self.base / "tool"
        self.root.mkdir()
        self.reg = dict(
            name="Timer",
            id="timer-1",
            purpose="Count time",
            entry="index.html",
            output="out",
        )
        (self.root / "index.html").write_text("original")
        self.file = self.root / library.MANIFEST
        self.write()
        self.app = library.Library(self.base)
        self.app.projects = {self.root}

    def write(self):
        self.file.write_text(json.dumps(self.reg))

    def test_restart_move_and_duplicate(self):
        key = self.app.scan()["items"][0]["key"]
        self.app.request(dict(op="shelf-pref", field="stars", id=key))
        fresh = library.Library(self.base)
        self.assertEqual(fresh.scan()["stars"], [key])
        new = self.root.rename(self.base / "moved")
        self.assertTrue(fresh.scan()["items"][0]["problem"])
        self.assertFalse(
            fresh.request(dict(op="shelf-folder", id=str(new)))["items"][0]["problem"]
        )
        self.root.mkdir()
        self.write()
        fresh.projects = {self.root}
        result = fresh.scan()
        self.assertEqual(len(result["items"]), 1)
        self.assertEqual(result["items"][0]["root"], str(new))
        self.assertTrue(result["issues"])

    def test_no_commands_or_escape(self):
        for entry in (
            "../other.exe",
            "C:/app.exe",
            "cmd.exe /c echo ok",
            "javascript:bad",
            "https://user:pass@example.org",
        ):
            self.reg["entry"] = entry
            self.write()
            self.assertFalse(self.app.scan()["items"])

    def test_trust_is_content_bound(self):
        f = self.root / "sample.exe"
        f.write_bytes(b"test")
        self.reg.update(entry=f.name, command="ignored")
        self.write()
        x = self.app.scan()["items"][0]
        with patch("library.subprocess.Popen") as run:
            grant = self.app.open(x, {})
            run.assert_not_called()
            self.app.open(x, grant)
            run.assert_called_once()
            f.write_bytes(b"changed")
            self.assertNotEqual(grant, self.app.open(x, grant))
            run.assert_called_once()

    def test_safe_change_and_restore(self):
        key = self.app.scan()["items"][0]["key"]
        f = self.root / "index.html"
        with patch.object(
            self.app,
            "ask",
            return_value=dict(result="<!doctype html><html>new</html>", decision="ok"),
        ):
            draft = self.app.request(dict(op="shelf-draft", id=key, goal="edit"))
            self.assertEqual(f.read_text(), "original")
            f.write_text("other")
            with self.assertRaises(ValueError):
                self.app.request(dict(op="shelf-apply", id=key, token=draft["token"]))
            f.write_text("original")
            self.app.request(dict(op="shelf-apply", id=key, token=draft["token"]))
            self.assertIn("new", f.read_text())
            self.app.request(dict(op="shelf-restore", id=key))
            self.assertEqual(f.read_text(), "original")

    def test_dependency_and_output(self):
        self.reg.update(requires=["python"])
        self.write()
        with patch.object(library, "executable", return_value=None):
            x = self.app.scan()["items"][0]
            self.assertIn("python", x["problem"])
            self.assertTrue(x["outputIssue"])
            with self.assertRaises(ValueError):
                self.app.open(x, {})
        (self.root / "out").mkdir()
        (self.root / "out/note.txt").write_text("note")
        self.assertEqual(self.app.scan()["items"][0]["latest"], ["note.txt"])
