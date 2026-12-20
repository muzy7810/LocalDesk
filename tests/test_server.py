"""Start a real isolated server without site packages or access to a user's home."""

import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import unittest
from urllib.parse import urlsplit

APP = Path(__file__).resolve().parents[1]


class Server(unittest.TestCase):
    def test_clean_start_collision_headers_and_cli(self):
        with tempfile.TemporaryDirectory() as temp, socket.socket() as busy:
            busy.bind(('127.0.0.1', 0))
            busy.listen()
            port = busy.getsockname()[1]
            env = {
                k: v
                for k, v in os.environ.items()
                if k.upper() in ('SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'SYSTEMDRIVE')
            }
            env.update(
                USERPROFILE=temp,
                HOME=temp,
                LOCALAPPDATA=temp,
                APPDATA=temp,
                PATH=os.path.join(env.get('SYSTEMROOT', '/'), 'System32'),
            )
            cmd = [sys.executable, '-I', '-S', '-B', str(APP / 'desk.py')]
            p = subprocess.Popen(
                cmd + ['serve', '--port', str(port), '--no-open'],
                cwd=temp,
                env=env,
                stdout=subprocess.PIPE,
            )
            try:
                url = p.stdout.readline().decode().strip()
                self.assertEqual(urlsplit(url).hostname, '127.0.0.1')
                self.assertNotEqual(urlsplit(url).port, port)

                def call(path='/', data=None, **headers):
                    conn = http.client.HTTPConnection(urlsplit(url).netloc, timeout=5)
                    try:
                        hdr = {
                            'Origin': url,
                            'X-Desk': 'local',
                            'Content-Type': 'application/json',
                        } | headers
                        conn.request(
                            'GET' if data is None else 'POST',
                            path,
                            None if data is None else json.dumps(data),
                            hdr,
                        )
                        r = conn.getresponse()
                        return r.status, r.read()
                    finally:
                        conn.close()

                for path in ('/', '/desk.js', '/desk.css', '/health'):
                    self.assertEqual(call(path)[0], 200)
                self.assertEqual(call('/workspace.json')[0], 404)
                ident = json.loads(call('/health')[1])
                self.assertEqual(ident['app'], 'LocalDesk')
                self.assertEqual(
                    call('/api', dict(op='settings'), **{'X-Desk-Instance': 'other'})[0], 409
                )
                self.assertEqual(call('/api', dict(op='settings'), **{'X-Desk-Build': 'prior'})[0], 409)
                again = subprocess.check_output(
                    cmd + ['serve', '--no-open'], cwd=temp, env=env, timeout=6
                )
                self.assertEqual(again.decode().strip(), url)
                self.assertEqual(call(Host='example.org')[0], 403)
                self.assertEqual(call('/api', dict(op='settings'), Origin='https://example.org')[0], 403)
                self.assertEqual(call('/api', {}, **{'X-Desk': ''})[0], 403)
                self.assertEqual(call('/action', {})[0], 403)

                def request(op, **kw):
                    code, body = call('/api', dict(op=op, **kw))
                    self.assertEqual(code, 200, body)
                    return json.loads(body)

                self.assertFalse(request('settings')['github'])
                self.assertEqual(request('suggest')['items'], [])
                q = request('query')
                self.assertEqual(q['items'], [])
                local = Path(temp) / '.localdesk'
                self.assertEqual(Path(request('settings')['directory']), local.resolve())
                skill = Path(temp) / 'skills' / 'local-desk-manager'
                skill.mkdir(parents=True)
                (skill / 'SKILL.md').write_text('---\nname: local-desk-manager\ndescription: Test fixture\n---\n', encoding='utf8')
                request('root', base=q['base'], name='packaged', kind='skills', path=str(skill.parent))
                q = request('query')
                self.assertEqual(q['items'][0]['name'], 'local-desk-manager')

                def cli(**kw):
                    return json.loads(
                        subprocess.check_output(
                            cmd + ['request'], env=env, cwd=temp, input=json.dumps(kw).encode()
                        )
                    )

                change = dict(op='card', name='分析', base=q['base'])
                self.assertTrue(cli(**change, preview=True)['preview'])
                self.assertEqual(request('query')['base'], q['base'])
                cid = cli(**change)['id']
                self.assertEqual(request('query', q='分析')['items'][0]['id'], cid)
                self.assertEqual(call('/api', change)[0], 400)
                self.assertEqual(request('query')['revision'], 2)
            finally:
                p.terminate()
                p.wait(timeout=6)
                p.stdout.close()
