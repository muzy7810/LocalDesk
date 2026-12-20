"""Local conversation indexes. Opt-in metadata with explicit per-session answer retrieval."""

from contextlib import closing
from datetime import datetime
from pathlib import Path
import codecs
import json
import os
import re
import sqlite3
from urllib.parse import unquote, urlencode, quote, urlsplit
from storage import digest, need
import sources
import local_sources

ID = re.compile(r'[0-9a-fA-F]{8}(?:-?[0-9a-fA-F]{4}){3}-?[0-9a-fA-F]{12}')
HOSTS = ('codex', 'workbuddy', 'dsh')
LABELS = {'codex': 'Codex', 'workbuddy': 'WorkBuddy', 'dsh': 'DeepSeek Harness'}


def registered_app(scheme):
    if os.name != 'nt':
        return ''
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, scheme) as k:
            winreg.QueryValueEx(k, 'URL Protocol')
            command = winreg.QueryValue(k, r'shell\open\command')
        exe = Path(command.split('"')[1])
        if (
            exe.name.lower() == {'dsh': 'deepseek harness.exe', 'workbuddy': 'workbuddy.exe'}[scheme]
            and exe.is_file()
        ):
            return str(exe)
    except (IndexError, KeyError, OSError):
        pass
    return ''


def desktop():
    if os.name != 'nt':
        return False
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, 'codex') as k:
            winreg.QueryValueEx(k, 'URL Protocol')
            return True
    except OSError:
        return False


def database(host):
    need(host in HOSTS, '不支持此来源')
    if host == 'dsh':
        return (
            Path(os.environ.get('DSH_HOME') or Path.home() / '.dsh')
            / 'storages/session_projcache/sessions'
        )
    if host == 'workbuddy':
        return Path.home() / '.workbuddy/workbuddy.db'
    return Path(os.environ.get('CODEX_HOME') or Path.home() / '.codex') / 'state_5.sqlite'


def options(doc):
    return dict(
        desktop=desktop(),
        resume=[h for h in ('workbuddy', 'dsh') if registered_app(h)],
        connected=doc.get('historySources', []),
        excluded=doc.get('excluded', []),
        available=[h for h in HOSTS if available(h)],
    )


def path_value(value):
    if not value or not isinstance(value, str):
        return ''
    if value.startswith('\\\\?\\') and re.match(r'[a-zA-Z]:\\', value[4:]):
        value = value[4:]
    if value.startswith(('\\\\', '//')) or '\0' in value:
        return ''
    p = Path(value)
    if not p.is_absolute() or p.drive.startswith('\\\\') or ':' in str(p)[len(p.drive) :]:
        return ''
    return str(p)


def file_info(path):
    return dict(
        name=Path(path).name, path=path, key=digest(path.encode()), status=sources.destination(path)
    )


def excluded_path(value, excluded):
    if not excluded:
        return False
    path = sources.local(value)
    return any(path.is_relative_to(root) for root in excluded)


def indexed_files(index, session, excluded=()):
    path = index / (session + '.json')
    if not path.is_file():
        return []
    need(
        path.resolve().is_relative_to(index.resolve()) and path.stat().st_size < 4_000_000,
        '文件索引不可读',
    )
    data = json.loads(path.read_text(encoding='utf-8-sig'))
    rows = {}
    for a in data['artifacts']:
        if not isinstance(a, dict) or not isinstance(a.get('_meta'), dict):
            continue
        if a['_meta'].get('ownerConversationId') != session:
            continue
        uri = urlsplit(a.get('uri', ''))
        if uri.scheme != 'file' or uri.netloc or uri.query or uri.fragment:
            continue
        decoded = unquote(uri.path, errors='strict')
        if os.name == 'nt' and re.match('^/[a-zA-Z]:/', decoded):
            decoded = decoded[1:]
        value = path_value(decoded)
        if not value or Path(value).suffix.lower() not in sources.DOCUMENTS:
            continue
        if Path(value).name.startswith(('~', '.')):
            continue
        if value not in rows and not excluded_path(value, excluded):
            rows[value] = file_info(value)
    return sorted(rows.values(), key=lambda f: f['status'] != '文件存在')


def available(host):
    return database(host).is_dir() if host == 'dsh' else database(host).is_file()


def harness(folder, key=''):
    # Only use the desktop's projection, never expand the conversation archive.
    need(folder.is_dir(), '没有找到会话目录')
    ids = {
        f.parent.name.removeprefix('session-')
        for f in (folder.parents[2] / 'sessions').glob('*/session-*/session.v4.jsonl.zstd')
    }
    out = []
    errors = 0
    for f in folder.glob('*.json'):
        sid = f.stem.removeprefix('session-')
        if key and sid != key or sid not in ids or not ID.fullmatch(sid):
            continue
        try:
            need(
                f.stat().st_size < 4000000 and f.resolve().is_relative_to(folder.resolve()), '索引不可用'
            )
            record = json.loads(f.read_bytes())['record']
            rows = record['rows']
            meta = rows['sessionListMetadata']['val']
            if rows.get('subagent', {}).get('val') or meta.get('blank'):
                continue
            name = rows['title']['val']
            ts = meta.get('lastPromptAt') or record['identity']['createdAt']
            need(isinstance(name, str) and name.strip() and type(ts) is int, '缺少标题或时间')
            out.append((sid, name, record['identity']['cwd'], ts / 1000))
        except (KeyError, TypeError, OSError, ValueError, AttributeError, RuntimeError):
            errors += 1
    return sorted(out, key=lambda x: x[3], reverse=True)[:500], errors


def sessions(host, key='', excluded=()):
    path = database(host)
    if host == 'codex':
        sql = """SELECT id, name, cwd, updated_at FROM threads
               WHERE archived=0 AND source IN ('cli','vscode','appServer')
               AND name IS NOT NULL AND length(trim(name))>0"""
    else:
        sql = """SELECT id,coalesce(nullif(custom_title,''),title),cwd,coalesce(last_activity_at,updated_at)/1000
               FROM sessions WHERE deleted_at IS NULL"""
    if key:
        sql += ' AND id=?'
    sql += ' ORDER BY 4 DESC LIMIT 500'
    errors = 0
    if host == 'dsh':
        rows, errors = harness(path, key)
    else:
        with closing(sqlite3.connect(path.as_uri() + '?mode=ro', uri=True, timeout=1)) as db:
            db.execute('PRAGMA query_only=ON')
            rows = db.execute(sql, (key,) if key else ()).fetchall()
    items = []
    for sid, name, cwd, ts in rows:
        if (
            not isinstance(sid, str)
            or not ID.fullmatch(sid)
            or not isinstance(name, str)
            or not name.strip()
        ):
            continue
        try:
            when = datetime.fromtimestamp(ts).astimezone().isoformat()
            folder = path_value(cwd)
            if folder and excluded_path(folder, excluded):
                continue
            item = dict(
                id=host + ':' + sid,
                host=host,
                name=name.strip()[:180],
                time=when,
                folder=folder,
                project=Path(folder).name if folder else '',
                files=[],
            )
            items.append(item)
            if host == 'workbuddy':
                item['files'] = indexed_files(path.parent / 'artifact-index', sid, excluded)
        except (OSError, KeyError, AttributeError, TypeError, ValueError, OverflowError, RuntimeError):
            errors += 1
    return items, errors


def read(doc):
    result = options(doc)
    items = []
    issues = []
    for host in result['connected']:
        try:
            rows, errors = sessions(host, excluded=doc.get('excluded', ()))
            for item in rows:
                decorate(doc, item)
            items.extend(rows)
            if errors:
                issues.append(LABELS[host] + ' 部分文件索引无法读取，已跳过')
        except (OSError, sqlite3.Error, ValueError):
            issues.append(LABELS[host] + ' 的本机索引不可用，请检查安装、权限或版本')
    items.sort(key=lambda x: x['time'], reverse=True)
    return result | dict(items=items, issues=issues)


def selected(doc, item_id):
    host, _, sid = item_id.partition(':')
    need(host in doc.get('historySources', []) and ID.fullmatch(sid), '会话来源未连接')
    rows, _ = sessions(host, sid, doc.get('excluded', ()))
    need(len(rows) == 1 and rows[0]['id'] == item_id, '记录已移除，请刷新')
    decorate(doc, rows[0])
    return rows[0]


def decorate(doc, item):
    note = doc.get('continuity', {}).get(item['id'], {})
    item.update(note=note.get('note', ''), next=note.get('next', ''), decision=note.get('decision', ''))
    hide = note.get('hidden', [])
    item['hidden'] = sum(f['key'] in hide for f in item['files'])
    item['files'] = [f for f in item['files'] if f['key'] not in hide]
    for path in note.get('files', []):
        if not excluded_path(path, doc.get('excluded', ())) and not any(
            f['path'] == path for f in item['files']
        ):
            item['files'].insert(0, file_info(path) | dict(manual=True))


def draft_link(prompt, folder=''):
    need(isinstance(prompt, str) and prompt.strip() and '\0' not in prompt, '请写下要处理的事')
    params = {'prompt': prompt.strip()}
    if folder:
        folder = sources.local(folder)
        need(folder.is_dir(), '项目目录已失效，可取消关联后重试')
        params['path'] = str(folder)
    link = 'codex://new?' + urlencode(params, quote_via=quote)
    need(len(link) <= 7600, '草稿过长，请减少材料或改用复制')
    return link


def launch(doc, b):
    op = b['op']
    if op == 'draft' or (op == 'resume' and b['id'].startswith('codex:')):
        need(desktop(), '未检测到支持本机链接的 Codex 桌面应用')
    if op == 'draft':
        if b.get('file'):
            need(sources.destination(b['file']) == '文件存在', '关联文件已失效，请取消选择或刷新')
        link = draft_link(b['prompt'], b.get('folder', ''))
        os.startfile(link)
        return dict(message='已请求打开 Codex 草稿。请核对后自行发送。')
    row = selected(doc, b['id'])
    if op == 'resume':
        sid = row['id'].split(':')[1]
        if row['host'] == 'workbuddy':
            need(registered_app('workbuddy'), '未找到 WorkBuddy 桌面入口')
            if local_sources.buddy_overdue() and b.get('allowStart') is not True:
                return dict(confirmStart=True)
            os.startfile('workbuddy://chat/' + sid)
        elif row['host'] == 'dsh':
            exe = registered_app('dsh')
            need(exe, '未找到 DeepSeek Harness 桌面入口')
            title = row['name']
            matches = [
                x for x in sessions('dsh')[0] if x['name'] == title or x['name'].startswith(title + ' ')
            ]
            need(len(matches) == 1 and len(title) < 180, '会话重名或标题过长，请到原应用核对')
            os.startfile('dsh://open')
            state = local_sources.desktop_action(op='dsh', exe=exe, title=title)
            need(state != 'busy', '请先结束 DeepSeek Harness 中的搜索')
            need(state == 'opened', '未能核对窗口标题，请在 DeepSeek Harness 内按标题查找')
            return dict(message='已核对 DeepSeek Harness 窗口标题')
        else:
            os.startfile('codex://threads/' + sid)
    elif op in ('artifact', 'readText'):
        f = next((f for f in row['files'] if f['key'] == b['key']), None)
        need(f and f['status'] == '文件存在', '文件已失效或不再关联')
        path = sources.local(f['path'])
        if op == 'readText':
            return read_document(f['path'])
        os.startfile(str(path))
    elif op == 'folder':
        folder = sources.local(row['folder'])
        need(folder.is_dir(), '项目目录已失效')
        os.startfile(str(folder))
    return dict(message='已请求系统打开，请在原应用核对。')


def receipt(plan):
    """Only attach business evidence when both the exact run and task match."""
    obs = sources.observation(plan)
    if plan['source'] != 'workbuddy' or not obs.get('recent') or not obs['runs'] or obs.get('error'):
        return None
    run = obs['runs'][0]
    try:
        with closing(
            sqlite3.connect(database('workbuddy').as_uri() + '?mode=ro', uri=True, timeout=1)
        ) as db:
            rows = db.execute(
                """SELECT created_at,json_extract(metadata_json,'$.resultState'),
              json_extract(metadata_json,'$.sessionId') FROM automation_runs
              WHERE automation_id=? AND thread_id=? LIMIT 2""",
                (plan['target'], run['id']),
            ).fetchall()
        if len(rows) != 1:
            return None
        ms, state, sid = rows[0]
        if datetime.fromtimestamp(ms / 1000).astimezone().isoformat() != run['created_at']:
            return None
        if state not in ('delivered', 'partial_delivered'):
            return None
        return dict(
            state=state, id='workbuddy:' + sid if isinstance(sid, str) and ID.fullmatch(sid) else ''
        )
    except (sqlite3.Error, OSError, ValueError, TypeError, OverflowError):
        return None


def read_document(value):
    path = sources.local(value)
    need(
        path.suffix.lower() in ('.md', '.txt') and Path(value).suffix.lower() in ('.md', '.txt'),
        '只支持预览文本',
    )
    with path.open('rb') as stream:
        data = stream.read(65537)
    try:
        content = codecs.getincrementaldecoder('utf-8-sig')().decode(
            data[:65536], final=len(data) <= 65536
        )
    except UnicodeError:
        content = ''
    return dict(path=value, name=path.name, text=content, truncated=len(data) > 65536)


def previous_answer(doc, key):
    """One explicitly selected Codex turn. Never use partial messages or tool output."""
    item = selected(doc, key)
    need(item['host'] == 'codex', '只支持在 Codex 中读取上次答复')
    sid = key.partition(':')[2]
    db = database('codex')
    with closing(sqlite3.connect(db.as_uri() + '?mode=ro', uri=True, timeout=1)) as conn:
        row = conn.execute(
            'SELECT rollout_path FROM threads WHERE archived=0 AND id=?', (sid,)
        ).fetchone()
    need(row and path_value(row[0]), '没有本机会话文件')
    path = sources.local(path_value(row[0]))
    need(
        path.suffix == '.jsonl'
        and path.is_relative_to((db.parent / 'sessions').resolve())
        and not excluded_path(path, doc.get('excluded', [])),
        '会话文件不在允许的位置',
    )
    with path.open('rb') as stream:
        header = json.loads(stream.readline(65536))
        need(
            header.get('type') == 'session_meta' and header['payload'].get('id') == sid, '会话归属不一致'
        )
        stream.seek(max(0, path.stat().st_size - 524288))
        lines = stream.read(524288).splitlines()[1:]
    for line in reversed(lines):
        if b'task_complete' not in line:
            continue
        try:
            msg = json.loads(line)
        except (ValueError, UnicodeError):
            continue
        event = msg.get('payload', {})
        if msg.get('type') != 'event_msg' or event.get('type') != 'task_complete':
            continue
        body = event.get('last_agent_message')
        if not isinstance(body, str) or not body.strip():
            break
        body = body.split('<oai-mem-citation>')[0].strip()
        files = {}
        for v in re.findall(r'\]\(<?([^<>\n)]+)>?\)', body)[:20]:
            v = unquote(v)
            if os.name == 'nt' and re.match('^/[a-zA-Z]:/', v):
                v = v[1:]
            v = path_value(v)
            if (
                v
                and not excluded_path(v, doc.get('excluded', []))
                and sources.destination(v) == '文件存在'
            ):
                files[v] = file_info(v)
        return dict(
            body=body[:5000],
            truncated=len(body) > 5000,
            time=msg.get('timestamp', ''),
            files=list(files.values()),
        )
    raise ValueError('近期没有找到完整答复，可回到原对话查看。')
