"""Isolated schedule replies and real file operations; no host or cloud access."""

import subprocess
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from core import Desk
import local_sources as local
import sources


class Usage(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name).resolve()
        self.app = Desk(self.path / 'profile')

    def call(self, op, **args):
        return self.app.request(dict(op=op, base=self.app.store.read()[1], **args))

    def test_copy_no_execution_or_fake_task(self):
        key = self.call('card', name='Notes', prompt='summarize', host='App')['id']
        e = self.call('detail', section='cards', id=key)['item']['entries'][0]
        self.call('copied', id=key, entry=e['id'])
        items = self.call('query', q='summarize')['items']
        self.assertEqual(len(items), 1)
        self.assertTrue(items[0]['copied'])
        self.assertEqual(
            self.call('detail', section='cards', id=key)['item']['entries'][0]['execution'], '未验证'
        )
        self.call('archive', section='cards', id=key, value=True)
        with self.assertRaises(ValueError):
            self.call('copied', id=key, entry=e['id'])

    def test_quick_action_uses_available_recent_choice(self):
        key = self.call('card', name='Notes', prompt='Draft', host='One')['id']
        alt = self.call('entry', card=key, host='Two', prompt='Outline')['id']
        get = lambda: self.call('query', q='Notes')['items'][0]['quick']
        self.assertEqual(get()['host'], 'One')
        self.call('copied', id=key, entry=alt)
        self.assertEqual(get()['host'], 'Two')
        root = self.call('root', kind='files', name='Documents', path=str(self.path))['id']
        self.call('entry', card=key, id=alt, root=root, path='absent.md')
        self.assertEqual(get()['host'], 'One')
        self.call('archive', section='cards', id=key, value=True)
        self.assertIsNone(get())

    def test_result_lookup_distinguishes_bad_file(self):
        a = self.path / 'draft.md'
        a.write_text('hello')
        self.call('task', name='notes', files=[str(a), str(self.path / 'missing.md')])
        item = self.call('query', q='draft.md')['items'][0]
        self.assertEqual(item['status'], ['文件存在', '文件失效'])
        self.assertEqual(item['files'], ['draft.md', 'missing.md'])

    def test_results_permission_move_and_history(self):
        a = self.path / 'a.md'
        a.write_bytes(b'demo')
        (self.path / 'evil.exe').write_bytes(b'none')
        self.assertFalse(self.call('results')['items'])
        root = self.call('root', name='output', kind='results', path=str(self.path))['id']
        self.assertEqual([x['name'] for x in self.call('results')['items']], ['a.md'])
        i = self.call('task', name='work', files=[str(a)])['id']
        b = a.rename(self.path / 'b.md')
        self.assertEqual(self.call('query', q='a.md')['items'][0]['issues'], 1)
        self.call('task', id=i, files=[str(b)])
        self.assertEqual(
            self.call('detail', section='tasks', id=i)['item']['history'][0]['previous'], [str(a)]
        )
        self.call('detach', id=root)
        self.assertEqual(self.call('results')['items'], [])
        self.assertEqual(self.call('query', q='b.md')['items'][0]['issues'], 0)

    def test_multi_root_atomic(self):
        roots = [
            dict(name='A', path=str(self.path), kind='skills'),
            dict(name='B', path=str(self.path / 'missing'), kind='plugins'),
        ]
        with patch('sources.suggestions', return_value=roots):
            with self.assertRaises(ValueError):
                self.call('connect', items=roots)
        self.assertEqual(self.call('settings')['roots'], [])

    def test_windows_status_and_mismatch(self):
        t = r'\Test'
        row = dict(target=t, state=3, enabled=True, last=None, next=None, code=0)
        self.assertFalse(local.interpret('windows', t, row)['runs'])
        row.update(last='2026-01-01T12:00:00+08:00')
        for status, code, expected in [
            (4, 0, 'in_progress'),
            (3, 0, 'success'),
            (3, 1, 'failure'),
            (3, 267010, 'unknown'),
        ]:
            obs = local.interpret('windows', t, row | dict(state=status, code=code))
            self.assertEqual(obs['runs'][0]['conclusion'], expected)
        with self.assertRaises(ValueError):
            local.interpret('windows', r'\Other', row)
        with self.assertRaises(ValueError):
            local.interpret('windows', t, row | dict(code=None))

    def test_buddy_enable_needs_exact_switch_and_receipt(self):
        with patch('local_sources.buddy_identity', return_value=('a', 'b', 1)), patch(
            'local_sources.desktop_action', return_value='requested'
        ) as act, patch('local_sources.workbuddy', return_value=dict(state='ACTIVE')):
            self.assertRaises(ValueError, local.resume_schedule, 'workbuddy', 'a', ('a', 'b', 0))
            act.assert_not_called()
            local.resume_schedule('workbuddy', 'a', ('a', 'b', 1))
            act.assert_called_once()
            act.return_value = 'unknown'
            self.assertRaises(ValueError, local.resume_schedule, 'workbuddy', 'a', ('a', 'b', 1))

    def test_workbuddy_read_only(self):
        folder = self.path / '.workbuddy'
        folder.mkdir()
        f = folder / 'workbuddy.db'
        db = sqlite3.connect(f)
        db.executescript(
            """
            create table automations(id,name,status,deleted_at);
            insert into automations values ('x','Demo','PAUSED',null);
            create table automation_runs(automation_id,thread_id,created_at,result_success,failure_code,reason_code);
            insert into automation_runs values ('x','1',1768000000000,1,null,'interrupted');
            insert into automation_runs values ('x','2',1767000000000,null,null,null);
        """
        )
        db.close()
        old = f.read_bytes()
        with patch('local_sources.Path.home', return_value=self.path):
            key = self.call('plan', name='Demo', source='workbuddy', target='x')['id']
            o = self.call('refresh', id=key)['observation']
            self.assertEqual(o['state'], '已暂停')
            self.assertEqual([r['conclusion'] for r in o['runs']], ['cancelled', 'unknown'])
            self.assertEqual(f.read_bytes(), old)
            f.rename(folder / 'old.db')
            o = self.call('refresh', id=key)['observation']
            self.assertTrue(o['error'])
            self.assertEqual(o['state'], '本次未核验')
            self.call('plan', id=key, source='manual')
            self.assertFalse(self.call('detail', section='plans', id=key)['item']['observation']['runs'])

    def test_github_access_error_redacted(self):
        for raw, hint in [(b'gh auth login', '登录'), (b'HTTP 404', '权限')]:
            reply = subprocess.CompletedProcess(['gh'], 1, b'', raw + b' private')
            with (
                patch('sources.shutil.which', return_value='gh'),
                patch('sources.subprocess.run', return_value=reply),
            ):
                with self.assertRaisesRegex(ValueError, hint) as cm:
                    sources.github('test')
                self.assertNotIn('private', str(cm.exception))

    def test_bad_snapshot_and_duplicates(self):
        key = self.call('plan', name='Job', source='windows', target=r'\Work')['id']
        with self.assertRaises(ValueError):
            self.call('plan', name='Other', source='windows', target=r'\work')
        with patch(
            'local_sources.read',
            return_value=dict(target=r'\Work', enabled=True, state=3, last=None, next=None, code=0),
        ):
            self.call('refresh', id=key)
        doc = self.app.store.read()[0]
        x = doc['plans'][key]
        x['snapshot']['raw']['code'] = 5
        self.assertFalse(sources.observation(x)['checked'])
        with self.assertRaises(ValueError):
            self.call('refresh', id=key, preview=True)
