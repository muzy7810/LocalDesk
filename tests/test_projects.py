import json, sys, tempfile, time, unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from projects import Projects, prompt, validate, counts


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

    def plan(self, table="A", parent=""):
        key = self.app.request(
            dict(op="plan", goal="给出三条建议", table=table, parent=parent)
        )["id"]
        return self.app.data["projects"][key]

    def rule(self, value):
        self.app.request(dict(op="rule", value=value))

    def result(self, p):
        return dict(counts(p), fixes=[[i, q, "建议"] for i, u, q in p["rows"][-3:]])

    def test_method(self):
        self.rule("reject")
        self.assertFalse(self.plan()["rule"])
        self.rule("adopt")
        self.app = Projects(self.root)
        a = self.plan()
        self.assertEqual(counts(a), dict(rows=4, people=3))
        a["report"] = self.result(a)
        b = self.plan("B", a["id"])
        self.assertEqual(counts(b), dict(rows=5, people=4))
        self.assertNotIn("闪退", prompt(b, "analysis"))
        self.rule("ask")
        self.assertFalse(self.plan()["rule"])
        self.assertTrue(b["rule"])

    def test_missing_and_false_quotes(self):
        self.rule("adopt")
        p = self.plan("C")
        d = self.result(p)
        self.assertIsNone(validate(p, "analysis", d)["people"])
        with self.assertRaises(ValueError):
            validate(p, "analysis", dict(d, people=2))
        d["fixes"][0][1] = "伪造"
        with self.assertRaises(ValueError):
            validate(p, "analysis", d)

    def test_restart(self):
        p = self.plan()
        self.app.change(p, "running")
        app = Projects(self.root)
        recovered = app.data["projects"][p["id"]]
        self.assertEqual(recovered["state"], "unknown")
        with self.assertRaises(ValueError):
            app.request(
                dict(
                    op="start",
                    id=p["id"],
                    rev=recovered["rev"],
                    scope="all",
                    rule=False,
                )
            )

    @patch("projects.execute")
    def test_interrupted_review(self, execute):
        p = self.plan()
        execute.side_effect = [json.dumps(self.result(p)), TimeoutError()]
        request = dict(op="start", id=p["id"], rev=0, scope="all", rule=False)
        self.app.request(request)
        with self.assertRaises(ValueError):
            self.app.request(request)
        for _ in range(100):
            if not self.app.active:
                break
            time.sleep(0.02)
        recovered = Projects(self.root).data["projects"][p["id"]]
        self.assertEqual(recovered["state"], "unknown")
        self.assertEqual(recovered["report"], self.result(p))
        self.assertEqual(execute.call_count, 2)
        self.assertIn("待核报告", execute.call_args.args[1])

    def test_project_memory_and_handoff(self):
        from context_notes import compose

        def draft(**kwargs):
            key = self.app.request(
                dict(op="draft", goal="test", source="public", **kwargs)
            )["id"]
            return self.app.data["projects"][key]

        p = draft()
        p["answer"] = "first result"
        self.app.request(dict(op="remember", scope=p["id"], text="unique-method"))
        self.app = Projects(self.root)
        child = draft(parent=p["id"], previous=False)
        self.assertIn("unique-method", compose(self.app.data, child))
        self.assertNotIn("first result", compose(self.app.data, child))
        self.assertNotIn("unique-method", compose(self.app.data, draft()))
        ref = dict(id=p["id"], rev=0)
        key = self.app.request(dict(op="handoff", **ref))["key"]
        result = {"ref": key, "pass": True, "note": "fixture"}
        with self.assertRaises(ValueError):
            self.app.request(
                dict(
                    op="importReview",
                    value=json.dumps(dict(result, ref="wrong")),
                    **ref
                )
            )
        self.app.request(dict(op="importReview", value=json.dumps(result), **ref))
        self.assertEqual(self.app.data["projects"][p["id"]]["external"][0]["ref"], key)
        self.app.request(dict(op="forget", key=self.app.data["memory"][0]["id"]))
        self.assertNotIn("unique-method", compose(self.app.data, child))

    def test_hidden_data_and_proposal(self):
        import context_notes

        req = self.app.request
        key = req(
            dict(
                op="draft",
                goal="test [[UNSENT]]",
                source="[[NEVER-SEND]] 13800001234 user@example.com",
            )
        )["id"]
        p = self.app.data["projects"][key]
        p["answer"] = "draft"
        p["candidate"] = "核对实际依据"
        self.app.save()
        body = context_notes.handoff(self.app.data, p)[
            "text"
        ] + self.app.file.read_text(encoding="utf8")
        for value in ("NEVER-SEND", "13800001234", "user@example.com", "UNSENT"):
            self.assertNotIn(value, body)
        with self.assertRaises(ValueError):
            req(
                dict(
                    op="start",
                    id=key,
                    rev=0,
                    primary="DeepSeek",
                    scope="analysis",
                    rule=False,
                )
            )
        self.assertNotIn(p["candidate"], context_notes.instructions(self.app.data, p))
        req(dict(op="decide", choice="project", id=key, rev=0))
        self.assertIn(
            p["candidate"], context_notes.instructions(Projects(self.root).data, p)
        )
        self.assertNotIn(
            p["candidate"], context_notes.instructions(self.app.data, self.plan())
        )

    def test_windows_guard_denies_project_file(self):
        import guard, subprocess

        with patch.object(guard, "ROOT", self.root):
            blocked = subprocess.run(
                guard.command([sys.executable, "-I", "-c", "print(42)"]),
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=10,
            )
            self.assertIn(b"PermissionError", blocked.stderr)
            self.assertEqual(blocked.stdout, b"")
            guard.protect()
            self.plan()
            with self.app.file.open("rb") as f:
                self.assertTrue(f.read(1))
            result = subprocess.run(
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
            self.assertIn(b"PermissionError", result.stderr)

    @patch("projects.background.run")
    @patch("projects.execute")
    def test_login_block_and_resume(self, execute, other):
        import background

        execute.side_effect = [
            json.dumps(dict(answer="kept", lesson="draft method")),
            json.dumps({"pass": True, "note": "verified"}),
        ]
        other.side_effect = background.LoginRequired("login")
        req = self.app.request
        key = req(dict(op="draft", goal="write", source="public"))["id"]

        def settle():
            for _ in range(120):
                if not self.app.active:
                    break
                time.sleep(0.025)
            return self.app.data["projects"][key]

        req(
            dict(
                op="start",
                id=key,
                rev=0,
                scope="analysis",
                reviewer="WorkBuddy",
                public=True,
            )
        )
        p = settle()
        self.assertEqual(
            (p["state"], p["answer"], p["candidate"]),
            ("blocked", "kept", "draft method"),
        )
        self.assertEqual(execute.call_count, 1)
        req(dict(op="resumeCheck", id=key, rev=p["rev"], reviewer="Codex"))
        self.assertEqual(settle()["state"], "done")
        self.assertEqual([r["step"] for r in p["runs"]], ["write", "check", "check"])

    def test_original_restore_and_stale_file(self):
        import original, win32security as sec

        path = self.root / "original.txt"
        path.write_text("example", encoding="utf8")

        def descriptor():
            return sec.ConvertSecurityDescriptorToStringSecurityDescriptor(
                sec.GetFileSecurity(str(path), 4), 1, 4
            )

        source, _ = original.inspect_file(path)
        old = descriptor()
        with self.assertRaises(TimeoutError):
            with original.protect_original(source):
                with self.assertRaises(OSError):
                    path.read_text()
                self.assertEqual(descriptor(), old)
                raise TimeoutError()
        self.assertEqual(descriptor(), old)
        path.write_text("changed", encoding="utf8")
        with self.assertRaises(ValueError):
            with original.protect_original(source):
                self.fail("changed original accepted")

    @patch("projects.background.run")
    @patch("projects.execute")
    def test_resume_final_only(self, execute, other):
        import background

        req = self.app.request
        execute.return_value = json.dumps(dict(answer="draft", lesson="check source"))
        other.side_effect = [
            json.dumps({"pass": True, "note": "review"}),
            background.LoginRequired("login"),
            json.dumps({"pass": True, "note": "final"}),
        ]
        key = req(dict(op="draft", goal="test", source="public"))["id"]

        def settle():
            for _ in range(100):
                if not self.app.active:
                    break
                time.sleep(0.025)
            return self.app.data["projects"][key]

        req(
            dict(
                op="start",
                id=key,
                rev=0,
                scope="analysis",
                reviewer="DeepSeek",
                public=True,
                third=True,
            )
        )
        p = settle()
        self.assertEqual(p["state"], "blocked")
        req(
            dict(
                op="resumeCheck",
                id=key,
                rev=p["rev"],
                reviewer="WorkBuddy",
                public=True,
            )
        )
        self.assertEqual(settle()["finalReview"]["note"], "final")
        self.assertEqual(execute.call_count, 1)
        self.assertEqual(
            [r["step"] for r in p["runs"]], ["write", "check", "final", "final"]
        )
        self.assertIn("review", other.call_args.args[2])
