import json, sys, tempfile, time, unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from projects import Projects, snapshot, parse_reply


class Feedback(unittest.TestCase):
    @patch("background.command", return_value=(["node", "cli"], {}))
    @patch("background.subprocess.Popen")
    def test_workbuddy_terminal_receipt(self, spawn, command):
        import background

        child = spawn.return_value.__enter__.return_value
        child.returncode = 0
        messages = [{"type": "message", "role": "user", "content": "input"}]
        child.communicate.return_value = (json.dumps(messages).encode(), b"")
        receipts = []
        with self.assertRaises(ValueError):
            background.run("WorkBuddy", self.root, "input", receipts.append, None)
        self.assertFalse(receipts)
        messages.append({"type": "result", "session_id": "test", "result": "ok"})
        child.communicate.return_value = (json.dumps(messages).encode(), b"")
        self.assertEqual(
            background.run("WorkBuddy", self.root, "input", receipts.append, None), "ok"
        )
        self.assertEqual(receipts[0]["thread"], "test")

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.app = Projects(self.root)

        self.app.engines = {"Codex": "已登录", "DeepSeek": "test"}

    def call(self, op, **data):
        return self.app.request(dict(op=op, **data))

    def flow(self, **extra):
        key = self.call(
            "save",
            name="Plan",
            steps=[dict(text="first"), dict(text="second", agent="DeepSeek")],
            **extra
        )["id"]
        return self.app.db["flows"][key]

    def finish(self, k):
        for _ in range(300):
            if k not in self.app.active:
                break
            time.sleep(0.01)
        self.assertNotIn(k, self.app.active)
        return self.call("detail", id=k)

    def test_windows_guard_denies_project_file(self):
        import subprocess, guard

        with patch.object(guard, "ROOT", self.root):

            def check():
                return subprocess.run(
                    guard.command(
                        [
                            sys.executable,
                            "-I",
                            "-c",
                            'import sys;open(sys.argv[1],"rb")',
                            self.app.file,
                        ]
                    ),
                    stdin=subprocess.DEVNULL,
                    capture_output=True,
                    timeout=10,
                )

            self.flow()
            self.assertIn(b"PermissionError", check().stderr)
            guard.protect()
            self.assertTrue(self.app.file.read_bytes())
            self.assertIn(b"PermissionError", check().stderr)

    @patch(
        "background.run", return_value='{"result":"report","memory":"prefer totals"}'
    )
    @patch("codex_run.execute", return_value='{"result":"30","decision":"sum"}')
    def test_handoff_consent_and_updated_folder(self, first, second):
        (self.root / "sample.txt").write_text("A [[private]]")
        f = self.flow(folder=str(self.root))
        b = dict(flow=f["id"], rev=f["rev"], request="one")
        v = self.call("start", **b)
        self.assertNotIn("private", str(v))
        b.update(proof=v["proof"], remember=True)
        (self.root / "sample.txt").write_text("B")
        changed = self.call("start", **b)
        self.assertNotEqual(changed["proof"], b["proof"])
        first.assert_not_called()
        b.update(proof=changed["proof"])
        k = self.call("start", **b)["id"]
        self.assertEqual(self.call("start", **b)["id"], k)
        t = self.finish(k)
        self.assertEqual(t["state"], "done")
        self.assertIn("sum", second.call_args.args[2])
        self.assertEqual(f["memory"], "prefer totals")
        self.assertEqual(
            (self.root / "results" / t["file"]).read_text("utf-8-sig"), "report"
        )
        (self.root / "sample.txt").write_text("C")
        other = self.call("start", flow=f["id"], rev=f["rev"], request="two")
        t = self.finish(other["id"])
        self.assertEqual(t["input"]["sample.txt"], "C")
        self.assertIn("prefer totals", first.call_args.args[1])

    @patch(
        "codex_run.execute",
        side_effect=['{"ask":"date?"}', "invalid", '{"result":"yes"}'],
    )
    def test_wait_retry_archive(self, run):
        key = self.call("start", goal="test", request="one")["id"]
        t = self.finish(key)
        self.assertEqual(t["state"], "waiting")
        self.call("continue", id=key, rev=t["rev"], note="Friday", request="two")
        t = self.finish(key)
        self.assertEqual(t["state"], "error")
        with self.assertRaises(ValueError):
            self.call("continue", id=key, rev=0, request="stale")
        self.call("continue", id=key, rev=t["rev"], request="three")
        t = self.finish(key)
        self.assertEqual(t["state"], "done")
        self.assertIn("Friday", run.call_args.args[1])
        self.call("archive", id=key, rev=t["rev"])
        self.assertTrue(self.call("list")["tasks"][0]["archived"])

    @patch("codex_run.execute", return_value='{"result":"part one"}')
    @patch("background.run", side_effect=TimeoutError())
    def test_restart_resume_only_pending_step(self, second, first):
        f = self.flow()
        b = dict(flow=f["id"], rev=1, request="one")
        k = self.call("start", proof=self.call("start", **b)["proof"], **b)["id"]
        t = self.finish(k)
        self.assertEqual(t["state"], "error")
        self.app.db["tasks"][k]["state"] = "running"
        self.app.save()
        self.app = Projects(self.root)
        self.app.engines = {"Codex": "ready"}
        t = self.call("detail", id=k)
        self.assertEqual(t["state"], "paused")
        b = dict(id=k, rev=t["rev"], agent="Codex", request="two")
        self.call("continue", proof=self.call("continue", **b)["proof"], **b)
        t = self.finish(k)
        self.assertEqual(len(t["done"]), 2)
        self.assertIn("part one", first.call_args.args[1])
        self.assertEqual(second.call_count, 1)

    def test_text_boundaries(self):
        for v in ("[]", "{}", '{"result":3}', "broken"):
            with self.assertRaises(ValueError):
                parse_reply(v)
        for data in [b"X" * 75001, b"[[private", b"\xff\xff"]:
            (self.root / "a.txt").write_bytes(data)
            with self.assertRaises(ValueError):
                snapshot(str(self.root))
        with self.assertRaises(ValueError):
            snapshot("relative")

    def test_missing_engine_paused_and_removed(self):
        self.app.engines = {}
        with self.assertRaises(ValueError):
            self.call("start", goal="test", request="one")
        f = self.flow()
        self.call("toggle", id=f["id"], rev=1)
        with self.assertRaises(ValueError):
            self.call("start", flow=f["id"], rev=2, request="two")
        self.call("remove", id=f["id"], rev=2)
        self.assertFalse(self.call("list")["flows"])
