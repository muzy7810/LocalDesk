"""All data and GitHub replies in this suite are fixtures."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))
from core import Desk
from storage import digest, encode
from locking import writer
from migrate import snapshot, migrate
import sources


class Case(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name).resolve()
        self.data = self.folder / 'data'
        self.desk = Desk(self.data)
        self.st = self.desk.store

    def op(self, op, **kw):
        return self.desk.request(dict(op=op, base=self.st.read()[1]) | kw)

    def get(self, table, key):
        return self.op('detail', section=table, id=key)['item']

    def skill(self, host):
        folder = self.folder / host
        f = folder / 'weekly' / 'SKILL.md'
        f.parent.mkdir(parents=True)
        f.write_text('---\nname: weekly\ndescription: 汇总\n---\nignored', encoding='utf8')
        root = self.op('root', name=host, kind='skills', path=str(folder))['id']
        return root, f

    def register(self, card=''):
        i = self.op('query', section='found')['items'][0]
        found = self.get('found', i['id'])
        return self.op('register', found=i['id'], sha=found['sha'], prompt='整理笔记', card=card)['id']

    def test_flow_review_roundtrip(self):
        k = self.op('flow', name='交付', steps=[dict(name='写稿', input='资料', output='清单')])['id']
        self.op('flow', id=k, name='准备', steps=[dict(name='写稿')])
        self.assertIn('交付：清单', self.op('playbook', id=k)['body'])
        t = self.op('task', name='实例', keep='双向核对', improve='补充依据', done=True, flow=k)['id']
        self.assertIn('补充依据', self.op('playbook', id=k)['body'])
        self.assertNotIn('双向核对', self.op('playbook', id=k, reuse=False)['body'])
        self.assertIn('SKILL.md', self.op('playbook', id=k, review=True)['body'])
        self.assertEqual(self.op('find', q='双向核对')['matches'][0]['id'], t)
        self.op('archive', section='tasks', id=t, value=True)
        self.assertNotIn('补充依据', self.op('playbook', id=k)['body'])
        self.op('archive', section='flows', id=k, value=True)
        self.assertRaises(ValueError, self.op, 'playbook', id=k)

    def test_paused_flow(self):
        k = self.op('flow', name='暂停', steps=[dict(name='步骤')])['id']
        d, b = self.st.read()
        d['flows'][k]['paused'] = True
        self.st.commit(b, d, 'test', k)
        self.assertRaises(ValueError, self.op, 'playbook', id=k)

    def test_no_host(self):
        with (
            patch('sources.shutil.which', return_value=None),
            patch('sources.github') as gh,
            patch('sources.Path.home', return_value=self.folder),
        ):
            self.assertFalse(self.op('settings')['github'])
            self.assertEqual(self.op('suggest')['items'], [])
            self.assertEqual(self.op('query')['items'], [])
            self.op('card', name='手工工具')
            gh.assert_not_called()
        self.assertRaises(ValueError, Desk, APP / 'private')

    def test_scanning_hosts_detach_and_stale_item(self):
        root, f = self.skill('App1')
        item = self.get('found', self.op('query')['items'][0]['id'])
        f.write_bytes(f.read_bytes() + b'\n')
        with self.assertRaises(ValueError):
            self.op('register', found=item['id'], sha=item['sha'])
        key = self.register()
        self.skill('App2')
        self.assertEqual(len(self.op('query')['items']), 2)
        self.assertEqual(self.register(key), key)
        self.op('card', id=key, aliases='周报，周报')
        self.assertEqual(self.op('query', q='周报')['items'][0]['hosts'], ['App1', 'App2'])
        f.write_bytes(f.read_bytes() + b'\n')
        self.assertEqual(self.get('cards', key)['entries'][0]['availability'], '文件有变化')
        f.unlink()
        self.assertEqual(self.get('cards', key)['entries'][0]['availability'], '路径失效')
        self.op('detach', id=root)
        self.assertEqual(self.get('cards', key)['entries'][0]['availability'], '待改绑')

    def test_cache_versions(self):
        root = self.folder / 'cache'
        for version in ('1.0', 'latest'):
            folder = root / 'examples' / 'sample' / version / '.codex-plugin'
            folder.mkdir(parents=True)
            (folder / 'plugin.json').write_bytes(b'{"name":"sample"}')
        self.op('root', name='App', path=str(root), kind='plugins')
        self.assertEqual(len(self.op('find', q='sample')['matches']), 1)
        versions = self.op('library')['items'][0]['versions']
        self.assertEqual({x['version'] for x in versions}, {'1.0', 'latest'})
        for x in versions:
            self.assertEqual(self.get('found', x['id'])['path'], x['path'])

    def test_plugin_malformed_and_missing(self):
        p = self.folder / 'plugins' / 'demo' / '.codex-plugin'
        p.mkdir(parents=True)
        f = p / 'plugin.json'
        f.write_bytes(b'{')
        self.op('root', name='local', path=str(p.parents[1]), kind='plugins')
        self.assertTrue(self.op('query')['issues'])
        f.write_bytes(b'{"name":"test","command":"ignored"}')
        with patch('sources.subprocess.run') as run:
            c = self.register()
            self.assertEqual(self.get('cards', c)['entries'][0]['execution'], '未验证')
            run.assert_not_called()
        p.parents[1].rename(self.folder / 'moved')
        self.assertTrue(self.op('query')['issues'])

    def test_dependencies_and_flow(self):
        a = self.op('card', name='A')['id']
        b = self.op('card', name='B', requires=[a])['id']
        self.op('flow', name='编写', steps=[dict(name='检查', uses=[a])])
        self.assertIn('编写', self.get('cards', a)['links'])
        with self.assertRaises(ValueError):
            self.op('card', id=a, requires=[b])
        with self.assertRaises(ValueError):
            self.op('archive', section='cards', id=a, value=True)
        self.op('card', id=b, requires=[], related=[a])
        self.op('archive', section='cards', id=a, value=True)
        self.assertTrue(self.get('cards', a)['archived'])
        self.op('archive', section='cards', id=a, value=False)

    def test_task_repeat_rebind_open(self):
        f = self.folder / 'notes.md'
        f.write_bytes(b'notes')
        card = self.op('card', name='notes')['id']
        entry = self.op('entry', card=card, host='App', prompt='整理')['id']
        args = dict(name='notes', files=[str(f)], entries=[entry], card=card, done=True)
        key = self.op('task', **args)['id']
        self.assertFalse(self.op('task', **args)['changed'])
        self.assertFalse(self.op('task', id=key, **args)['changed'])
        moved = f.rename(self.folder / 'new.md')
        self.assertEqual(self.get('tasks', key)['status'], ['文件失效'])
        with patch.object(os, 'startfile', create=True) as opened:
            with self.assertRaises(ValueError):
                self.op('open', section='tasks', id=key, index=0)
            for v in (
                'javascript:alert(1)',
                str(f.with_suffix('.exe')),
                'https://me:password@example.org',
            ):
                with self.assertRaises(ValueError):
                    self.op('task', name='no', files=[v])
            opened.assert_not_called()
            self.op('task', id=key, files=[str(moved)])
            self.desk = Desk(self.data)
            self.assertEqual(self.get('tasks', key)['status'], ['文件存在'])
            self.op('open', section='tasks', id=key, index=0)
            opened.assert_called_once_with(str(moved))
        self.assertEqual(self.get('cards', card)['entries'][0]['execution'], '未验证')

    def test_optimistic_write_and_lock(self):
        r = self.op('card', name='one', preview=True)
        self.assertEqual(self.op('query')['items'], [])
        self.op('card', name='two')
        with self.assertRaises(ValueError):
            self.op('card', name='one', base=r['base'])
        with writer(self.data), self.assertRaises(ValueError):
            self.op('card', name='locked')
        self.assertEqual([i['name'] for i in self.op('query')['items']], ['two'])

    def test_process_dies_before_replace(self):
        self.op('card', name='original')
        old = self.st.path.read_bytes()
        code = """import os,sys
sys.path.insert(0,sys.argv[1])
from core import Desk
d=Desk(sys.argv[2])
replace=os.replace
def crash(src,dest):
    if dest==d.store.path: os._exit(35)
    replace(src,dest)
os.replace=crash
d.request(dict(op='card',name='interrupted',base=d.store.read()[1]))
"""
        r = subprocess.run([sys.executable, '-I', '-S', '-B', '-c', code, str(APP), str(self.data)])
        self.assertEqual(r.returncode, 35)
        self.assertEqual(self.st.path.read_bytes(), old)
        self.assertTrue(self.op('card', name='after')['changed'])

    def test_backup_damage_restore_missing(self):
        self.op('card', name='original')
        key = self.op('backup')['key']
        path = self.st.path
        path.write_bytes(b'{broken')
        with self.assertRaises(ValueError):
            Desk(self.data).request(dict(op='query'))
        self.assertEqual(path.read_bytes(), b'{broken')
        for i in range(2):
            if i:
                path.unlink()
            app = Desk(self.data)
            base = app.request(dict(op='backups'))['base']
            app.request(dict(op='restore', key=key, base=base))
            self.assertEqual(digest(path.read_bytes()), key)
        self.assertEqual(next(self.data.glob('damaged-*.bin')).read_bytes(), b'{broken')
        (self.st.backups / (key + '.json')).write_bytes(b'{}')
        with self.assertRaises(ValueError):
            self.op('restore', key=key)
        self.assertEqual(digest(path.read_bytes()), key)

    def test_legacy(self):
        old = self.folder / 'legacy'
        prefs = old / 'records/desk'
        prefs.mkdir(parents=True)
        (prefs / 'preferences.json').write_bytes(b'{')
        (old / 'proof.json').write_bytes(b'{}')
        i = dict(
            id='local',
            entry=dict(kind='skill', locator=str(old / 'lost')),
            environment='app',
            example='hi',
            verification=dict(status='verified', ref='proof.json'),
            enabled=True,
            install='present',
        )
        c = dict(
            id='test',
            name='test',
            summary='',
            aliases=['demo'],
            lifecycle='active',
            dependencies=dict(requires=[], related=[]),
            instances=[i],
        )
        reg = dict(
            schemaVersion=1,
            capabilities=[c],
            environments={},
            automations=[],
            workflows=[],
            rules=[],
            resources=[dict(id='ref')],
        )
        (old / 'registry.json').write_bytes(encode(reg))
        backup = self.folder / 'copy'
        snapshot(old, backup, [])
        preview = migrate(self.st, backup, [])
        first = migrate(self.st, backup, [], preview['token'])
        self.assertEqual((prefs / 'preferences.json').read_bytes(), b'{')
        e = self.get('cards', 'test')['entries'][0]
        self.assertEqual((e['availability'], e['execution']), ('待改绑', '未验证'))
        self.assertEqual(e['legacy']['status'], 'verified')
        with self.assertRaises(ValueError):
            migrate(self.st, backup, [], preview['token'])
        self.assertFalse(migrate(self.st, backup, [], migrate(self.st, backup, [])['token'])['changed'])
        self.op('card', id='test', name='local')
        with self.assertRaises(ValueError):
            migrate(self.st, backup, [], migrate(self.st, backup, [])['token'])
        self.op('restore', key=first['backup'])
        self.assertEqual(self.op('query')['items'], [])
        (backup / 'registry.json').write_bytes(b'{}')
        with self.assertRaises(ValueError):
            migrate(self.st, backup, [])


class Actions(unittest.TestCase):
    def setUp(self):
        self.plan = dict(
            source='github', url='https://github.com/example/demo/actions/workflows/main.yml'
        )
        self.meta = dict(
            id=2,
            url='https://api.github.com/repos/example/demo/actions/workflows/2',
            path='.github/workflows/main.yml',
            state='active',
        )
        self.run_info = dict(
            id=7,
            workflow_id=2,
            html_url='https://github.com/example/demo/actions/runs/7',
            created_at='2025-01-01T00:01:00Z',
            updated_at='2025-01-01T00:02:00Z',
            status='completed',
            conclusion='success',
            event='schedule',
        )

    def read(self, *runs):
        with patch('sources.github', side_effect=[self.meta, dict(workflow_runs=list(runs))]):
            sources.refresh(self.plan)
        return sources.observation(self.plan)

    def test_enable_github_requires_recheck(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = Desk(Path(tmp) / 'desk')

            def call(op, **kw):
                return d.request(dict(op=op, base=d.store.read()[1], **kw))

            k = call('plan', name='Demo', **self.plan)['id']
            off = self.meta | dict(state='disabled_manually')
            runs = dict(workflow_runs=[])
            with (
                patch(
                    'sources.github', side_effect=[off, runs, off, runs, None, self.meta, runs]
                ) as api,
                patch('core.confirm_resume', return_value=True),
            ):
                self.assertEqual(call('enablePlan', id=k)['observation']['state'], '已启用')
                self.assertEqual(
                    api.call_args_list[4].args[0], 'repos/example/demo/actions/workflows/2/enable'
                )
                self.assertTrue(api.call_args_list[4].kwargs['enable'])
            with (
                patch('sources.github', side_effect=[off, runs, self.meta, runs]) as api,
                patch('core.confirm_resume', return_value=True),
            ):
                self.assertRaises(ValueError, call, 'enablePlan', id=k)
                self.assertEqual(api.call_count, 4)

    def test_invalid_proof(self):
        for r in [
            {},
            self.run_info | dict(workflow_id=3),
            self.run_info | dict(html_url=''),
            self.run_info | dict(status='queued'),
            self.run_info | dict(conclusion=None),
            self.run_info | dict(updated_at=''),
        ]:
            self.assertFalse(self.read(r)['runs'])
        self.meta['path'] = '.github/workflows/another.yml'
        self.assertFalse(self.read(self.run_info)['runs'])

    def test_status_history_and_tamper(self):
        self.meta['state'] = 'disabled_manually'
        self.assertEqual(self.read(self.run_info)['state'], '已停用')
        o = self.read(self.run_info | dict(conclusion='cancelled'))
        self.assertEqual([r['conclusion'] for r in o['runs']], ['cancelled'])
        self.assertEqual(self.read()['recent'], 0)
        self.plan['snapshot']['runs'][0]['conclusion'] = 'success'
        self.assertFalse(sources.observation(self.plan)['runs'])

    def test_missing_gh_and_timeout(self):
        with patch('sources.shutil.which', return_value=None):
            self.assertIn('未找到 gh', sources.refresh(self.plan)['error'])
        self.read(self.run_info)
        with (
            patch('sources.shutil.which', return_value='gh'),
            patch('sources.subprocess.run', side_effect=subprocess.TimeoutExpired('gh', 14)),
        ):
            o = sources.observation(sources.refresh(self.plan))
        self.assertEqual(o['state'], '本次未核验')
        self.assertIn('超时', o['error'])
        self.assertEqual(len(o['runs']), 1)


if __name__ == '__main__':
    unittest.main()
