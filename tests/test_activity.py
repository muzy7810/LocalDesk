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
from core import Desk


class History(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.desk = Desk(self.root / 'profile')
        self.enterContext(
            patch.object(activity, 'database', side_effect=lambda k: self.root / (k + '.db'))
        )
        self.desktop = self.enterContext(patch.object(activity, 'desktop', return_value=True))
        self.start = self.enterContext(patch.object(activity.os, 'startfile', create=True))
        self.sid = 'a' * 32
        self.file = self.root / '中文 #1.md'
        self.file.write_text('<script>text</script>', encoding='utf8')
        self.index = self.root / 'artifact-index' / (self.sid + '.json')
        self.index.parent.mkdir()
        self.index.write_text(
            json.dumps(
                dict(
                    artifacts=[
                        {'uri': self.file.as_uri(), '_meta': dict(ownerConversationId=self.sid)},
                        {
                            'uri': (self.root / 'wrong.md').as_uri(),
                            '_meta': dict(ownerConversationId='b' * 32),
                        },
                        {
                            'uri': (self.root / 'run.cmd').as_uri(),
                            '_meta': dict(ownerConversationId=self.sid),
                        },
                        {
                            'uri': 'file://remote/dir/read.txt',
                            '_meta': dict(ownerConversationId=self.sid),
                        },
                    ]
                )
            ),
            encoding='utf8',
        )
        with closing(sqlite3.connect(activity.database('workbuddy'))) as db:
            db.executescript(
                'CREATE TABLE sessions(id,custom_title,title,cwd,last_activity_at,updated_at,deleted_at); CREATE TABLE automation_runs(automation_id,thread_id,created_at,metadata_json);'
            )
            db.execute(
                "INSERT INTO sessions VALUES (?,null,'Test',?,null,1740000000000,null)",
                (self.sid, str(self.root)),
            )
            db.commit()
        with closing(sqlite3.connect(activity.database('codex'))) as db:
            db.execute('CREATE TABLE threads(id,name,cwd,updated_at,archived,source)')
            db.execute(
                "INSERT INTO threads VALUES (?,'Title',?,1740000000,0,'cli')", (self.sid, str(self.root))
            )
            db.execute(
                "INSERT INTO threads VALUES (?,'Hidden',?,1740000000,1,'cli')",
                ('b' * 32, str(self.root)),
            )
            db.commit()

    def op(self, op, **kw):
        return self.desk.request(dict(op=op, base=self.desk.store.read()[1]) | kw)

    def test_opt_in_disconnect_and_stale_version(self):
        before = self.op('activity')
        self.assertEqual(before['items'], [])
        self.op('history', host='workbuddy', value=True)
        self.assertFalse(self.op('history', host='workbuddy', value=True)['changed'])
        (x,) = self.op('activity')['items']
        (f,) = x['files']
        args = dict(id=x['id'], key=f['key'])
        self.assertEqual(self.op('readText', **args)['text'], '<script>text</script>')
        self.assertNotIn('中文', self.desk.store.path.read_text('utf8'))
        with self.assertRaises(ValueError):
            self.op('artifact', base=before['base'], **args)
        self.op('artifact', **args)
        self.start.assert_called_once_with(str(self.file))
        self.file.unlink()
        with self.assertRaises(ValueError):
            self.op('readText', **args)
        self.op('history', host='workbuddy', value=False)
        with self.assertRaises(ValueError):
            self.op('folder', id=x['id'])

    def test_resume_and_draft(self):
        self.op('history', host='codex', value=True)
        (row,) = self.op('activity')['items']
        self.assertEqual(row['files'], [])
        self.op('resume', id=row['id'])
        self.start.assert_called_once_with('codex://threads/' + self.sid)
        text = '检查 &path=other#test\n2+3'
        self.op('draft', prompt=text, folder=str(self.root))
        link = urlsplit(self.start.call_args.args[0])
        self.assertEqual(link.netloc, 'new')
        self.assertEqual(parse_qs(link.query), dict(prompt=[text], path=[str(self.root)]))
        self.desktop.return_value = False
        with self.assertRaises(ValueError):
            self.op('resume', id=row['id'])
        self.assertEqual(self.start.call_count, 2)

    def test_resume_workbuddy_overdue(self):
        self.op('history', host='workbuddy', value=True)
        target = 'workbuddy:' + self.sid
        with patch('activity.registered_app', return_value='app'), patch(
            'local_sources.buddy_overdue', return_value=True
        ):
            self.assertTrue(self.op('resume', id=target)['confirmStart'])
            self.start.assert_not_called()
            self.op('resume', id=target, allowStart=True)
            self.start.assert_called_once_with('workbuddy://chat/' + self.sid)

    def test_invalid_target_and_preview(self):
        self.op('history', host='codex', value=True)
        for op, args in [
            ('folder', {'id': 'codex:../bad'}),
            ('resume', {'id': 'codex:' + 'b' * 32}),
            ('draft', dict(prompt='a', preview=True)),
            ('draft', dict(prompt='a', folder=str(self.file))),
            ('draft', dict(prompt='a' * 8000)),
            ('draft', dict(prompt='a', file=str(self.root / 'absent.txt'))),
        ]:
            with self.assertRaises(ValueError):
                self.op(op, **args)
        self.start.assert_not_called()

    def test_missing_source_and_malformed_index(self):
        for host in ('codex', 'workbuddy'):
            self.op('history', host=host, value=True)
        activity.database('codex').unlink()
        self.index.write_text('{', encoding='utf8')
        data = self.op('activity')
        self.assertEqual(len(data['issues']), 2)
        self.assertEqual(data['items'][0]['files'], [])
        self.assertFalse(activity.database('codex').exists())

    def test_receipt_requires_exact_run(self):
        plan = dict(source='workbuddy', target='task')
        run = dict(id='run', created_at=datetime.fromtimestamp(1740000000).astimezone().isoformat())
        with closing(sqlite3.connect(activity.database('workbuddy'))) as db:
            db.execute(
                "INSERT INTO automation_runs VALUES ('task','run',1740000000000,?)",
                (json.dumps(dict(sessionId=self.sid, resultState='partial_delivered')),),
            )
            db.commit()
        with patch.object(activity.sources, 'observation', return_value=dict(runs=[run], recent=1)):
            self.assertEqual(activity.receipt(plan)['state'], 'partial_delivered')
            self.assertIsNone(activity.receipt(plan | dict(target='different')))
            run['created_at'] = 'mismatch'
            self.assertIsNone(activity.receipt(plan))

    def test_search_cache_is_display_only(self):
        with patch('core.src.scan', return_value=([], [])) as scan:
            for mode in ['skip', 'reuse', 'reuse', 'refresh']:
                self.op('query', discovery=mode)
            self.assertEqual(scan.call_count, 2)
            self.op('history', host='both', value=True)
            self.op('query', discovery='reuse')
            with self.assertRaises(ValueError):
                self.op('detail', section='found', id='missing')
            self.assertEqual(scan.call_count, 4)

    def test_exclusion_and_reversible_correction(self):
        self.op('history', host='workbuddy', value=True)
        (row,) = self.op('activity')['items']
        (f,) = row['files']
        self.op('context', id=row['id'], remove=f['key'], note='已核对', next='交接')
        self.assertFalse(self.op('activity')['items'][0]['files'])
        with self.assertRaises(ValueError):
            self.op('readText', id=row['id'], key=f['key'])
        self.op('context', id=row['id'], reset=True)
        self.assertTrue(self.op('activity')['items'][0]['files'])
        self.op('exclude', path=str(self.root))
        self.assertFalse(self.op('activity')['items'])
        with self.assertRaises(ValueError):
            self.op('folder', id=row['id'])
        self.op('exclude', path=str(self.root), remove=True)
        self.assertEqual(self.op('activity')['items'][0]['next'], '交接')

    def test_answer_link_requires_owned_completed_session(self):
        self.op('history', host='codex', value=True)
        key = 'codex:' + self.sid
        path = self.root / 'sessions' / 'turn.jsonl'
        path.parent.mkdir()
        with closing(sqlite3.connect(activity.database('codex'))) as db:
            db.execute('alter table threads add column rollout_path')
            db.execute('update threads set rollout_path=?', (str(path),))
            db.commit()
        start = dict(type='session_meta', payload=dict(id=self.sid))
        partial = dict(type='event_msg', payload=dict(type='agent_message', message='skip'))
        done = dict(type='event_msg', payload=dict(type='task_complete', last_agent_message='ok'))

        def put(*events):
            path.write_text('\n'.join(map(json.dumps, events)), encoding='utf8')

        put(start, partial)
        with self.assertRaises(ValueError):
            self.op('answer', id=key)
        put(start, partial, done)
        self.assertEqual(self.op('answer', id=key)['body'], 'ok')
        start['payload']['id'] = 'b' * 32
        put(start, done)
        with self.assertRaises(ValueError):
            self.op('answer', id=key)

    def test_dsh_main_threads_only(self):
        folder = self.root / 'store' / 'storages' / 'session_projcache' / 'sessions'
        folder.mkdir(parents=True)
        for i in range(2):
            key = 'session-' + str(i) * 32
            path = folder.parents[2] / 'sessions' / 'x' / key / 'session.v4.jsonl.zstd'
            path.parent.mkdir(parents=True)
            path.touch()
            rows = dict(
                title=dict(val='Example'),
                sessionListMetadata=dict(val={}),
                subagent=dict(val={'identity': 1} if i else {}),
            )
            record = dict(identity=dict(cwd=str(self.root), createdAt=1760000000000), rows=rows)
            (folder / (key + '.json')).write_text(json.dumps(dict(record=record)), encoding='utf8')
        items, errors = activity.harness(folder)
        self.assertEqual((len(items), errors), (1, 0))

    def test_handoff_deduplication(self):
        a = self.op('handoff', target='other', body='中文')
        b = self.op('handoff', target='other', body='中文')
        self.assertEqual(a, b)
        self.assertEqual(Path(a['path']).read_text('utf8'), '中文')
        with self.assertRaises(ValueError):
            self.op('handoff', target='../other', body='x')
        with self.assertRaises(ValueError):
            self.op('handoff', target='other', body='x', preview=True)
        self.start.assert_not_called()

    def test_search_ranking(self):
        import finder

        entries = finder.index(
            [
                dict(name=name, id=str(i), section='cards')
                for i, name in enumerate(('审查并定型工作台', '工作台审查', '工作台审查结果'))
            ],
            [],
            {},
        )
        self.assertEqual([x['id'] for x in finder.find(entries, '工作台审查')], ['1', '2', '0'])
        self.assertEqual(len(finder.find(entries, '工台 审查')), 3)

    def test_exact_monitor_beats_same_title_conversation(self):
        import finder

        plan = dict(name='日报', id='plan', section='plans', last={'conclusion': 'failure'})
        work = dict(
            name='日报',
            id='session',
            project='',
            host='workbuddy',
            note='',
            next='',
            decision='',
            files=[],
        )
        hits = finder.find(finder.index([plan], [work], {}), '日报')
        self.assertEqual([hit['id'] for hit in hits], ['plan', 'session'])

    def test_artifacts_integrity(self):
        import io, zipfile, sources

        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w') as z:
            z.writestr('test.md', '<span>literal</span>')
            z.writestr('ignore.cmd', 'skip')
        data = buf.getvalue()
        meta = dict(size_in_bytes=len(data), digest='sha256:' + sources.digest(data))
        self.assertEqual(len(sources.preview_zip(data, meta)), 1)
        with self.assertRaises(ValueError):
            sources.preview_zip(b'bad', meta)
        run = dict(id=1, html_url='https://github.com/a/b/actions/runs/1')
        with patch.object(
            sources, 'github', return_value=dict(artifacts=[dict(id=2, workflow_run=dict(id=3))])
        ):
            with self.assertRaises(ValueError):
                sources.run_artifacts(dict(url='https://github.com/a/b/actions/workflows/main.yml'), run)

    def test_ack_requires_same_run(self):
        from core import change, plan_links

        plan = dict(source='workbuddy', target='target', id='p')
        d = dict(plans={'p': plan})
        obs = dict(recent=1, runs=[dict(id='a', created_at='time')])
        key = plan_links(d, plan, obs)['runKey']
        ack = dict(op='ack', id='p', runKey=key)
        with patch.object(activity.sources, 'observation', return_value=obs):
            change(d, ack)
            self.assertTrue(plan_links(d, plan, obs)['ack'])
            obs['runs'][0]['id'] = 'b'
            self.assertFalse(plan_links(d, plan, obs)['ack'])
            with self.assertRaises(ValueError):
                change(d, ack)
