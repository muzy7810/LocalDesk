"""Isolated provider contracts. No live schedule changes or network requests."""

import json, sqlite3, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from contextlib import closing

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import hub, inventory, schedules


class Connections(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.hosts = {name: self.root / name for name in inventory.HOSTS}
        self.enterContext(patch.dict(inventory.HOSTS, self.hosts))
        self.enterContext(patch.object(inventory, "HOME", self.root))
        self.enterContext(
            patch.object(inventory.activity, "available", return_value=False)
        )
        self.app = hub.Hub(self.root)

    def test_brief_follows_current_profile(self):
        for user in ("Example", "新用户 B"):
            home = self.root / user
            data = self.root / "alternate" / user
            home.mkdir()
            data.mkdir(parents=True)
            with patch.object(Path, "home", return_value=home):
                app = hub.Hub(data)
                app.local_state = {"plans": [
                    {"source": "Windows", "name": "Unrelated system task"},
                    {"source": "Codex", "name": "User schedule"}
                ]}
                self.assertEqual(app.request({"op": "prepare"}), {"ready": True})
                locator = home / ".localdesk/LOCALDESK.md"
                path = Path(locator.read_text(encoding="utf8").splitlines()[-1])
                self.assertEqual(path.parent, data)
                brief = path.read_text(encoding="utf8")
                self.assertIn(json.dumps(str(data / "inbox/library.json"), ensure_ascii=False), brief)
                self.assertNotIn("Unrelated system task", brief)
                self.assertIn("User schedule", brief)
                locator.write_text("user notes")
                with self.assertRaises(ValueError):
                    app.prepare()
                self.assertEqual(locator.read_text(), "user notes")

    def test_skill_versions_are_preserved(self):
        for name in ("WorkBuddy", "Codex"):
            f = self.hosts[name] / "skills/demo/SKILL.md"
            f.parent.mkdir(parents=True)
            f.write_text("---\nname: example\ndescription: demo\n---\n" + name)
        items = inventory.skills([], [], [])
        self.assertEqual(len(items), 1)
        self.assertEqual(len(items[0]["copies"]), 2)
        self.assertNotEqual(*[x["hash"] for x in items[0]["copies"]])
        c = items[0]["copies"][0]
        with self.assertRaises(ValueError):
            inventory.prompt(c, "../../private.md")
        Path(c["path"]).write_text("changed")
        with self.assertRaises(ValueError):
            inventory.content(c)

    def test_buddy_failure_not_success(self):
        p = self.hosts["WorkBuddy"] / "workbuddy.db"
        p.parent.mkdir()
        with closing(sqlite3.connect(p)) as db:
            db.executescript(
                """
            create table automations(id,name,status,prompt,rrule,last_run_at,next_run_at,deleted_at);
            insert into automations values('a','Weekly','ACTIVE','Check','FREQ=DAILY',1790000000000,1790000100000,NULL);
            create table automation_runtime_state(automation_id,running);
            create table automation_runs(automation_id,runs_json,thread_id,created_at,updated_at,result_success,status);
            insert into automation_runs values('a','[{"output":"interrupted"}]','s',1790000000000,1790000100000,0,'ACCEPTED');"""
            )
        plans, records = schedules.buddy()
        self.assertEqual(plans[0]["status"], "ACTIVE")
        self.assertEqual(records[0]["state"], "error")
        self.assertEqual(records[0]["plan"], plans[0]["id"])

    def test_broken_remote_is_distinct_from_no_records(self):
        self.app.discover = True
        with patch("schedules.github", side_effect=ValueError("offline")):
            res = self.app.snapshot(True)
            self.assertEqual(res["sources"][0]["status"], "读取失败")
        with patch("schedules.github", return_value=None):
            self.assertEqual(self.app.snapshot(True)["sources"][0]["status"], "未接入")

    def test_unregistered_native_action_denied(self):
        with self.assertRaises(ValueError):
            self.app.request({"op": "native", "id": "anything"})
        with self.assertRaises(ValueError):
            self.app.request({"op": "control", "id": "missing"})

    def test_first_launch_does_not_start_anything(self):
        with patch.object(self.app, "discover", False), patch(
            "background.available", return_value={}
        ), patch.dict("os.environ", {"LOCALDESK_NO_IMPORT": "1"}):
            self.assertEqual(self.app.request({"op": "refresh"})["skills"], [])
            self.assertFalse(self.app.request({"op": "list"})["tasks"])
            self.assertFalse(self.app.request({"op": "inventory"})["events"])
