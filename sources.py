"""Opt-in local discovery and GitHub Actions requests."""

import json
import os
from pathlib import Path
import re
import shutil
import local_sources
import subprocess
from datetime import datetime
import urllib.request
from urllib.parse import urlsplit
from storage import digest, encode, need, now

DOCUMENTS = {'.txt', '.md', '.pdf', '.docx', '.xlsx', '.pptx', '.png', '.jpg', '.jpeg', '.csv', '.webp'}
FLOW = re.compile(
    r'https://github\.com/([a-zA-Z0-9_-]+/[a-zA-Z0-9_.-]+)/actions/workflows/([a-zA-Z0-9_.-]+\.ya?ml)'
)
HOSTS = {'Codex': '.codex/skills', 'WorkBuddy': '.workbuddy/skills', 'DeepSeek Harness': '.dsh/skills'}


def website(value):
    try:
        p = urlsplit(value)
        return (
            p.scheme in ('http', 'https')
            and p.hostname
            and p.username is None
            and not re.search(r'[\s\\\x00-\x1f]', value)
        )
    except ValueError:
        return False


def local(value):
    need(value and not value.startswith(('//', '\\\\')) and '\0' not in value, '只支持本机绝对路径')
    f = Path(value).expanduser()
    need(
        f.is_absolute() and not f.drive.startswith('\\\\') and ':' not in str(f)[len(f.drive) :],
        '只支持本机绝对路径',
    )
    return f.resolve()


def destination(value):
    if website(value):
        return '网址 · 未联网核验'
    try:
        f = local(value)
        if f.suffix.lower() not in DOCUMENTS or Path(value).suffix.lower() not in DOCUMENTS:
            return '不支持打开'
        return '文件存在' if f.is_file() else '文件失效'
    except (ValueError, OSError, RuntimeError):
        return '路径不可用'


def location(d, e):
    root = d['roots'].get(e.get('root'))
    if not root or not e.get('path'):
        return None
    folder = local(root['path'])
    part = Path(e['path'])
    need(
        not part.drive and not part.root and '..' not in part.parts and ':' not in str(part), '超出目录'
    )
    path = (folder / part).resolve()
    need(path.is_relative_to(folder), '超出目录')
    return path


def inspect_entry(d, e):
    if e.get('url'):
        return '网址 · 未联网核验' if website(e['url']) else '网址无效'
    try:
        f = location(d, e)
        if not f:
            if not e.get('root') and str(e.get('legacyPath', '')).lower().endswith(
                ('.lnk', '.py', '.ps1', '.bat', '.cmd', '.exe')
            ):
                return '原系统专用'
            return '待改绑' if e.get('legacyPath') or e.get('root') else '手工指令'
        if not f.is_file():
            return '路径失效'
        if e.get('kind') in ('skill', 'plugin'):
            metadata(f)
            if e.get('sha') and digest(f.read_bytes()) != e['sha']:
                return '文件有变化'
        return '文件可读' if os.access(f, os.R_OK) else '不可读取'
    except (ValueError, OSError, RuntimeError):
        return '不可读取或格式不兼容'


def metadata(f):
    need(f.stat().st_size <= 1024 * 1024, '元数据过大')
    s = f.read_text(encoding='utf-8-sig')
    if f.name == 'SKILL.md':
        need(s.startswith('---\n') and '\n---' in s[4:], '缺少头部')
        fields = {}
        for line in s[4:].split('\n---', 1)[0].splitlines():
            k, sep, v = line.partition(':')
            if sep and k in ('name', 'description', 'version'):
                fields[k] = v.strip().strip('"\'')
    else:
        try:
            fields = json.loads(s)
        except RecursionError:
            raise ValueError('清单层次过深') from None
    need(
        isinstance(fields, dict) and isinstance(fields.get('name'), str) and fields['name'].strip(),
        '缺少名称',
    )
    desc = str(fields.get('description', ''))
    if desc in ('>', '|', '>-', '|-'):
        desc = '多行描述请在原工具查看'
    return fields['name'][:180], desc[:500]


def candidates(folder, kind):
    # Versioned plugin caches have the shape publisher/name/version.
    depth = 3 if kind == 'plugins' and folder.name == 'cache' else 1
    level = [folder]
    for i in range(depth + 1):
        yield from level
        if i == depth:
            break
        level = [
            p
            for parent in level
            for p in sorted(parent.iterdir())
            if not p.name.startswith(('.', '_')) and p.is_dir() and p.resolve().is_relative_to(folder)
        ]


def scan(d):
    found = []
    issues = []
    seen = {(e.get('root'), e.get('path')) for c in d['cards'].values() for e in c['entries']}
    for r in d['roots'].values():
        try:
            folder = local(r['path'])
            if not folder.is_dir():
                raise ValueError()
            if r['kind'] in ('files', 'results'):
                continue
            patterns = (
                ['SKILL.md']
                if r['kind'] == 'skills'
                else ['.codex-plugin/plugin.json', '.codebuddy-plugin/plugin.json']
            )
            for child in candidates(folder, r['kind']):
                for pattern in patterns:
                    f = child / pattern
                    rel = f.relative_to(folder).as_posix()
                    if (r['id'], rel) in seen:
                        continue
                    try:
                        if not f.is_file() or not f.resolve().is_relative_to(folder):
                            continue
                        name, desc = metadata(f)
                        key = digest((r['id'] + '/' + rel).encode())[:24]
                        found.append(
                            dict(
                                id='found-' + key,
                                name=name,
                                summary=desc,
                                root=r['id'],
                                path=rel,
                                host=r['name'],
                                sha=digest(f.read_bytes()),
                                kind='skill' if pattern == 'SKILL.md' else 'plugin',
                            )
                        )
                    except (ValueError, OSError, RuntimeError):
                        issues.append(r['name'] + ' 有无法读取的元数据，已跳过')
        except (ValueError, OSError, RuntimeError):
            issues.append(r['name'] + ' 的目录不可用，请检查路径')
    return found, list(dict.fromkeys(issues))


def suggestions():
    options = [(n, p, 'skills') for n, p in HOSTS.items()]
    options.extend(
        [
            ('Codex 插件', '.codex/plugins/cache', 'plugins'),
            ('WorkBuddy 插件', '.workbuddy/plugins/cache', 'plugins'),
        ]
    )
    return [
        dict(name=n, path=str(Path.home() / p), kind=k)
        for n, p, k in options
        if (Path.home() / p).is_dir()
    ]


def workflow(url):
    match = FLOW.fullmatch(url)
    need(match and '..' not in url, '需要完整的 github.com 工作流页面地址')
    return match.groups()


def github(path, *, binary=False, enable=False):
    exe = shutil.which('gh')
    need(exe, '未找到 gh，可在原平台查看。其他功能不受影响')
    env = os.environ | dict(GH_PROMPT_DISABLED='1', GH_NO_UPDATE_NOTIFIER='1')
    proxy = urllib.request.getproxies().get('https')
    if proxy:
        env['HTTPS_PROXY'] = proxy
    try:
        result = subprocess.run(
            [exe, 'api', '--hostname', 'github.com', '-X', 'PUT' if enable else 'GET', path],
            capture_output=True,
            timeout=14,
            env=env,
            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
        )
    except subprocess.TimeoutExpired:
        raise ValueError('GitHub 查询超时，请检查网络后重试') from None
    if result.returncode:
        reason = (result.stderr or b'').lower()
        if b'auth login' in reason or b'401' in reason:
            raise ValueError('GitHub 登录无效，请在本机检查 gh 登录')
        if b'403' in reason or b'404' in reason:
            raise ValueError('GitHub 无法访问工作流，请核对地址和读取权限')
        raise ValueError('GitHub 无法读取，请检查 gh 登录、访问权限和网络')
    if enable:
        return
    if binary:
        return result.stdout
    try:
        return json.loads(result.stdout)
    except ValueError:
        raise ValueError('GitHub 返回了无法识别的数据') from None


def check_run(url, wid, r):
    repo, _ = workflow(url)
    need(
        isinstance(r, dict)
        and type(wid) is int
        and wid > 0
        and type(r.get('workflow_id')) is int
        and r.get('workflow_id') == wid,
        '运行与工作流不符',
    )
    rid = r.get('id')
    need(
        type(rid) is int
        and rid > 0
        and r.get('html_url') == f'https://github.com/{repo}/actions/runs/{rid}',
        '运行来源或编号不符',
    )
    need(isinstance(r.get('event'), str) and r['event'].strip(), '缺少触发来源')
    start = datetime.fromisoformat(r['created_at'])
    end = datetime.fromisoformat(r['updated_at'])
    need(start.tzinfo and end.tzinfo and end >= start, '运行时间无效')
    status = r.get('status')
    conclusion = r.get('conclusion')
    need(
        status in ('completed', 'in_progress', 'queued', 'pending', 'waiting', 'requested'),
        '运行状态未知',
    )
    if status == 'completed':
        need(
            conclusion
            in (
                'success',
                'failure',
                'cancelled',
                'timed_out',
                'action_required',
                'skipped',
                'neutral',
                'stale',
                'startup_failure',
            ),
            '缺少有效结论',
        )
    else:
        need(not conclusion, '未结束的运行不能有结论')
    return {
        k: r.get(k)
        for k in (
            'id',
            'workflow_id',
            'html_url',
            'created_at',
            'updated_at',
            'status',
            'conclusion',
            'event',
        )
    }


def fetch(plan):
    repo, file = workflow(plan['url'])
    prefix = f'repos/{repo}/actions/workflows/{file}'
    meta = github(prefix)
    need(
        isinstance(meta, dict)
        and type(meta.get('id')) is int
        and meta.get('url') == f"https://api.github.com/repos/{repo}/actions/workflows/{meta['id']}"
        and meta['id'] > 0
        and meta.get('path') == '.github/workflows/' + file,
        '工作流身份无法确认',
    )
    state = meta.get('state')
    need(
        state in ('active', 'disabled_manually', 'disabled_inactivity', 'disabled_fork', 'deleted'),
        '无法确认计划状态',
    )
    result = github(prefix + '/runs?per_page=15')
    need(isinstance(result, dict) and isinstance(result.get('workflow_runs'), list), '运行记录格式不符')
    runs = [check_run(plan['url'], meta['id'], r) for r in result['workflow_runs']]
    need(len({r['id'] for r in runs}) == len(runs), '重复运行编号')
    runs.sort(key=lambda r: datetime.fromisoformat(r['created_at']), reverse=True)
    return dict(
        recent=len(runs),
        url=plan['url'],
        workflow=meta['id'],
        api=meta['url'],
        path=meta['path'],
        checked=now(),
        state=state,
        runs=runs,
    )


def refresh(plan):
    try:
        local_plan = plan['source'] in local_sources.KINDS
        receipt = local_sources.fetch(plan) if local_plan else fetch(plan)
        past = plan.get('snapshot', {})
        if (
            not local_plan
            and isinstance(past, dict)
            and past.get('url') == plan['url']
            and past.get('workflow') == receipt['workflow']
            and observation(plan)['checked']
        ):
            newest = {r['id'] for r in receipt['runs']}
            receipt['runs'] = (receipt['runs'] + [r for r in past['runs'] if r['id'] not in newest])[:60]
        plan.update(
            snapshot=receipt, checksum=digest(encode(receipt)), error='', attempt=receipt['checked']
        )
    except (ValueError, TypeError, KeyError, OSError, AttributeError, OverflowError) as exc:
        plan.update(
            attempt=now(),
            error=(
                str(exc)[:120]
                if type(exc) is ValueError
                and str(exc).startswith(
                    ('GitHub', '未找到 gh', 'Windows', 'WorkBuddy', '未找到 WorkBuddy', '此功能需要')
                )
                else '来源不可用或证据不完整，未能确认'
            ),
        )
    return plan


def observation(plan):
    snap = plan.get('snapshot')
    unknown = dict(state='未核验', checked='', runs=[], error=plan.get('error', ''))
    if not snap:
        return unknown
    try:
        need(plan.get('checksum') == digest(encode(snap)), '回执校验失败')
        if plan['source'] in local_sources.KINDS:
            need(
                snap['kind'] == plan['source'] and datetime.fromisoformat(snap['checked']).tzinfo,
                '来源不符',
            )
            result = local_sources.interpret(snap['kind'], plan['target'], snap['raw'])
            return result | dict(
                state='本次未核验' if plan.get('error') else result['previous'],
                checked=snap['checked'],
                error=plan.get('error', ''),
            )
        need(type(snap['recent']) is int and 0 <= snap['recent'] <= len(snap['runs']), '回执数量无效')
        need(
            plan['source'] == 'github'
            and snap['url'] == plan['url']
            and datetime.fromisoformat(snap['checked']).tzinfo,
            '来源不匹配',
        )
        repo, file = workflow(plan['url'])
        need(
            snap['api'] == f"https://api.github.com/repos/{repo}/actions/workflows/{snap['workflow']}"
            and snap['path'] == '.github/workflows/' + file
            and type(snap['workflow']) is int
            and snap['workflow'] > 0,
            '工作流身份失效',
        )
        runs = [check_run(snap['url'], snap['workflow'], r) for r in snap['runs']]
        state = {
            'active': '已启用',
            'disabled_manually': '已停用',
            'disabled_inactivity': '因不活跃停用',
            'disabled_fork': '已停用',
            'deleted': '已删除',
        }[snap['state']]
        return dict(
            state='本次未核验' if plan.get('error') else state,
            previous=state,
            recent=snap['recent'],
            checked=snap['checked'],
            runs=runs,
            error=plan.get('error', ''),
        )
    except (ValueError, KeyError, TypeError, AttributeError, OverflowError, OSError):
        return unknown | dict(error='旧回执无法核实，请重新查询')


def results(d):
    items = {}
    issues = []
    for r in d['roots'].values():
        if r['kind'] != 'results':
            continue
        try:
            folder = local(r['path'])
            for path in folder.iterdir():
                if path.name.startswith(('.', '~')) or path.suffix.lower() not in DOCUMENTS:
                    continue
                if (
                    path.is_file()
                    and path.resolve().is_relative_to(folder)
                    and destination(str(path)) == '文件存在'
                ):
                    items[str(path)] = dict(
                        name=path.name,
                        path=str(path),
                        root=r['name'],
                        time=datetime.fromtimestamp(path.stat().st_mtime).astimezone().isoformat(),
                    )
        except (OSError, ValueError, RuntimeError):
            issues.append(r['name'] + ' 读取不完整，请检查授权路径')
    return dict(items=sorted(items.values(), key=lambda x: x['time'], reverse=True)[:50], issues=issues)


def run_artifacts(plan, run):
    """Only the explicit GET for a validated run may fetch remote material."""
    repo, _ = workflow(plan['url'])
    rid = run['id']
    result = github(f'repos/{repo}/actions/runs/{rid}/artifacts?per_page=50')
    need(isinstance(result, dict) and isinstance(result.get('artifacts'), list), '无法读取成果列表')
    items = []
    for row in result['artifacts']:
        need(
            isinstance(row, dict)
            and isinstance(row.get('workflow_run'), dict)
            and row['workflow_run'].get('id') == rid
            and type(row.get('id')) is int
            and row['id'] > 0
            and isinstance(row.get('name'), str)
            and type(row.get('expired')) is bool,
            '成果所属运行无法核对',
        )
        items.append(
            dict(
                name=row['name'],
                expired=row['expired'],
                url=run['html_url'] + '/artifacts/' + str(row['id']),
            )
        )
    live = [r for r in result['artifacts'] if not r['expired']]
    previews = []
    issue = ''
    if len(live) == 1:
        x = live[0]
        if (
            type(x.get('size_in_bytes')) is int
            and 0 < x['size_in_bytes'] <= 2_000_000
            and x.get('digest')
        ):
            data = github(f"repos/{repo}/actions/artifacts/{x['id']}/zip", binary=True)
            previews = preview_zip(data, x)
        else:
            issue = '成果包较大或缺少摘要，请在 GitHub 查看。'
    return dict(items=items, previews=previews, issue=issue)


def preview_zip(data, meta):
    import io
    import zipfile

    need(
        len(data) == meta['size_in_bytes'] and 'sha256:' + digest(data) == meta['digest'],
        '成果包校验不通过',
    )
    out = []
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for f in z.infolist()[:80]:
                if (
                    not f.filename.lower().endswith(('.md', '.txt'))
                    or f.flag_bits & 1
                    or not 0 < f.file_size <= 131072
                ):
                    continue
                with z.open(f) as stream:
                    raw = stream.read(131073)
                if len(raw) != f.file_size:
                    continue
                try:
                    content = raw.decode('utf-8-sig')
                except UnicodeError:
                    continue
                out.append(dict(name=f.filename, text=content))
                if len(out) == 3:
                    break
    except (ValueError, zipfile.BadZipFile, RuntimeError, NotImplementedError, EOFError):
        raise ValueError('无法安全预览此成果包') from None
    return out
