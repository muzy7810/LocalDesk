"""Temporary host indexes only. Native launches are intercepted."""

from contextlib import closing
from datetime import datetime
from pathlib import Path
import json
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import activity


class History(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.enterContext(
            patch.object(
                activity, "database", side_effect=lambda k: self.root / (k + ".db")
            )
        )
        self.sid = "a" * 32
        with closing(sqlite3.connect(activity.database("codex"))) as db:
            db.execute("create table threads(id,name,cwd,updated_at,archived,source)")
            db.execute(
                "insert into threads values(?,?,?,?,0,'cli')",
                (self.sid, "Title", str(self.root), 1760000000),
            )
            db.commit()

    def test_buddy_ownership(self):
        item = "workbuddy:" + self.sid
        folder = self.root / "projects" / "sample"
        folder.mkdir(parents=True)
        file = folder / (self.sid + ".jsonl")
        with patch.object(activity, "selected"):
            for key in [self.sid, "b" * 32]:
                file.write_text(
                    json.dumps(
                        dict(
                            type="message",
                            sessionId=key,
                            role="assistant",
                            content=[
                                dict(type="output_text", text="answer"),
                                dict(type="other", text="hidden"),
                            ],
                        )
                    )
                )
                text = activity.selected_text({}, item)
                self.assertEqual("answer" in text, key == self.sid)
                self.assertNotIn("hidden", text)

    def test_answer_link_requires_owned_completed_session(self):
        doc = dict(historySources=["codex"])
        key = "codex:" + self.sid
        path = self.root / "sessions" / "turn.jsonl"
        path.parent.mkdir()
        with closing(sqlite3.connect(activity.database("codex"))) as db:
            db.execute("alter table threads add column rollout_path")
            db.execute("update threads set rollout_path=?", (str(path),))
            db.commit()
        start = dict(type="session_meta", payload=dict(id=self.sid))
        partial = dict(
            type="event_msg", payload=dict(type="agent_message", message="skip")
        )
        done = dict(
            type="event_msg",
            payload=dict(type="task_complete", last_agent_message="ok"),
        )

        def put(*events):
            path.write_text("\n".join(map(json.dumps, events)), encoding="utf8")

        put(start, partial)
        with self.assertRaises(ValueError):
            activity.previous_answer(doc, key)
        put(start, partial, done)
        self.assertEqual(activity.previous_answer(doc, key)["body"], "ok")
        start["payload"]["id"] = "b" * 32
        put(start, done)
        with self.assertRaises(ValueError):
            activity.previous_answer(doc, key)

    def test_dsh_main_threads_only(self):
        folder = self.root / "store" / "storages" / "session_projcache" / "sessions"
        folder.mkdir(parents=True)
        for i in range(2):
            key = "session-" + str(i) * 32
            path = folder.parents[2] / "sessions" / "x" / key / "session.v4.jsonl.zstd"
            path.parent.mkdir(parents=True)
            path.touch()
            rows = dict(
                title=dict(val="Example"),
                sessionListMetadata=dict(val={}),
                subagent=dict(val={"identity": 1} if i else {}),
            )
            record = dict(
                identity=dict(cwd=str(self.root), createdAt=1760000000000), rows=rows
            )
            (folder / (key + ".json")).write_text(
                json.dumps(dict(record=record)), encoding="utf8"
            )
        items, errors = activity.harness(folder)
        self.assertEqual((len(items), errors), (1, 0))
