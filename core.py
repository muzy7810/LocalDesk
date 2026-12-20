"""Shared operations for the GUI and the management skill."""

import copy
from pathlib import Path
import os
import threading
import time
import uuid
from storage import APP, Store, need, now, digest, validate, encode, atomic
import sources as src
import local_sources
import activity
import finder


def confirm_resume(name, source, target):
    import ctypes

    need(os.name == 'nt', '当前系统不支持恢复计划')
    note = f'恢复「{name}」？\n{source} · {target}\n\n原平台将按原计划运行，可能会补跑或对外发送。'
    if source == 'workbuddy':
        note += '\n将打开 WorkBuddy。其他已启用的计划也可能补跑。'
    return ctypes.windll.user32.MessageBoxW(0, note, 'LocalDesk · 恢复计划', 0x10134) == 6


def enable_plan(plan, store, base, doc):
    source = plan['source']
    need(not plan.get('archived') and source != 'manual', '不能恢复此计划')
    src.refresh(plan)
    status = src.observation(plan)
    need(status['state'] in ('已暂停', '已停用', '因不活跃停用'), '计划未暂停或无法确认状态，请刷新')
    if source == 'github':
        repo, _ = src.workflow(plan['url'])
        key = plan['snapshot']['workflow']
        target = plan['url']
        name = plan['name']
    else:
        target = plan['target']
        key = local_sources.resume_identity(source, target)
        name = key[0] if source == 'workbuddy' else plan['name']
    if not confirm_resume(name, source, target):
        return dict(cancelled=True)
    need(store.read()[1] == base, '本机记录已变化，请刷新')
    if source == 'github':
        meta = src.fetch(plan)
        need(meta['workflow'] == key and meta['state'] == plan['snapshot']['state'], '工作流已变化')
        src.github(f'repos/{repo}/actions/workflows/{key}/enable', enable=True)
    else:
        if source == 'workbuddy':
            need(activity.registered_app('workbuddy'), '未找到 WorkBuddy 桌面应用')
            os.startfile('workbuddy://home')
        local_sources.resume_schedule(source, target, key)
    src.refresh(plan)
    obs = src.observation(plan)
    need(obs['state'].startswith('已启用'), '无法确认开启结果，请先刷新核对，避免重复操作')
    return store.commit(base, doc, 'enablePlan', plan['id']) | dict(observation=obs)


def latest_id(plan, obs):
    if obs.get('error') or not obs.get('recent'):
        return ''
    run = obs['runs'][0]
    return digest(
        encode(
            [
                plan['id'],
                plan['source'],
                plan.get('target'),
                plan.get('url'),
                run.get('id'),
                run['created_at'],
                run.get('conclusion'),
            ]
        )
    )


def plan_links(doc, plan, obs):
    run = latest_id(plan, obs)
    path = doc.get('outputs', {}).get(run, '') if run else ''
    return dict(
        runKey=run,
        ack=bool(run and doc.get('acknowledged', {}).get(plan['id']) == run),
        output=path,
        outputStatus=src.destination(path) if path else '',
    )


def live_workbuddy(doc):
    for x in doc['plans'].values():
        if x['source'] == 'workbuddy' and not x.get('archived'):
            src.refresh(x)


def local_document(v):
    need(src.destination(v) == '文件存在', '未找到可打开的文档或图片')
    return str(src.local(v))


def update_context(d, b):
    key = b['id']
    item = activity.selected(d, key)
    c = d.setdefault('continuity', {}).setdefault(key, {})
    for k in ('note', 'decision', 'next'):
        if k in b:
            value = text(b[k])
            need(len(value) <= 1200, '单项进度最多 1200 字')
            c[k] = value
    if 'add' in b:
        value = local_document(b['add'])
        need(not activity.excluded_path(value, d.get('excluded', [])), '文件位于排除目录')
        if value not in c.setdefault('files', []):
            c['files'].append(value)
    if 'remove' in b:
        f = next((f for f in item['files'] if f['key'] == b['remove']), None)
        need(f, '关联已变化')
        if f.get('manual'):
            c['files'].remove(f['path'])
        else:
            c.setdefault('hidden', []).append(f['key'])
    if b.get('reset'):
        c['hidden'] = []
    return key


def text(v):
    need(isinstance(v, str) and len(v) <= 16000, '请检查文本长度和类型')
    return v.strip()


def values(v):
    if isinstance(v, str):
        v = v.replace('，', ',').split(',')
    need(isinstance(v, list), '需要列表')
    return list(dict.fromkeys(text(s) for s in v if text(s)))


def norm(s):
    return ''.join(c for c in s.casefold() if c.isalnum())


def references(d, key):
    return (
        [c['name'] for c in d['cards'].values() if key in c['requires'] + c['related']]
        + [f['name'] for f in d['flows'].values() if any(key in s['uses'] for s in f['steps'])]
        + [p['name'] for p in d['plans'].values() if p.get('card') == key]
        + [t['name'] for t in d['tasks'].values() if t.get('card') == key]
    )


def group_plugins(found):
    """Collapse cache versions in search only. Registration still requires an exact path."""
    groups = {}
    for x in found:
        parts = x['path'].split('/')
        if x['kind'] != 'plugin' or len(parts) != 5:
            yield x
            continue
        key = (x['root'], *parts[:2], x['name'])
        group = groups.get(key)
        if group is None:
            group = groups[key] = dict(x, versions=[])
            yield group
        group['versions'].append(dict(id=x['id'], version=parts[2], path=x['path']))


def playbook(doc, key, goal='', reuse=True):
    flow = doc['flows'][key]
    need(
        not flow.get('paused') and not flow.get('archived') and flow['steps'],
        '工作流已暂停、归档或没有步骤',
    )
    lines = ['请按「' + flow['name'] + '」完整推进，先核对已有进度。' + text(goal)]
    if flow.get('summary'):
        lines.append(flow['summary'])
    lines.append(
        '缺必要材料时一次问清。可独立完成的步骤连续完成。对外发送、投递、发布、付费或更改计划前须本人另行确认。'
    )
    for i, step in enumerate(flow['steps'], 1):
        tools = []
        for tool in step['uses']:
            card = doc['cards'][tool]
            if card.get('archived') or not any(
                not e.get('blocked')
                and src.inspect_entry(doc, e) in ('文件可读', '手工指令', '网址 · 未联网核验')
                for e in card['entries']
            ):
                continue
            tools.append(card['name'] + (f'({tool})' if len(tool) != 32 else ''))
        line = str(i) + '. ' + step['name']
        for k, prefix in [('purpose', ' · '), ('input', '；材料：'), ('output', '；交付：')]:
            if step.get(k):
                line += prefix + step[k]
        if tools:
            line += '；可选：' + '、'.join(tools)
        lines.append(line)
    if reuse:
        prior = [
            t
            for t in doc['tasks'].values()
            if t.get('flow') == key
            and not t.get('archived')
            and t.get('done')
            and (t.get('keep') or t.get('improve'))
        ]
        for t in sorted(prior, key=lambda t: t.get('updated', ''), reverse=True)[:2]:
            lines.append('过往经验（仅供参考） · ' + t['name'][:90])
            for k, label in [('keep', '保留'), ('improve', '改进')]:
                if t.get(k):
                    lines.append(label + '：' + t[k][:240])
    lines.append('结束时核对成果、说明未完成事项，分别给出值得保留和下次改进的做法。')
    return '\n'.join(lines)


def lookup(d, found, q='', table=''):
    rows = []
    words = [norm(w) for w in q.split()]
    for section, label in [
        ('cards', '能力'),
        ('flows', '工作流'),
        ('tasks', '任务'),
        ('plans', '自动化'),
        ('found', '发现'),
    ]:
        if table and section != table:
            continue
        for row in found if section == 'found' else d[section].values():
            names = [row['name'], row['id'], *row.get('aliases', [])]
            info = [
                row.get('summary', ''),
                row.get('host', ''),
                row.get('note', ''),
                row.get('prompt', ''),
                row.get('schedule', ''),
                *row.get('files', []),
            ]
            info.extend(i.get('prompt', '') for i in row.get('entries', []) if isinstance(i, dict))
            info.extend([row.get('keep', ''), row.get('improve', '')])
            info.extend(i['name'] for i in row.get('steps', []))
            info.extend(i['host'] for i in row.get('entries', []) if isinstance(i, dict))
            if row.get('card') in d['cards']:
                info.append(d['cards'][row['card']]['name'])
            hay = norm(' '.join(names + info + [label]))
            if not all(w in hay for w in words):
                continue
            exact = bool(q) and norm(q) in map(norm, names)
            data = dict(
                id=row['id'],
                name=row['name'],
                section=section,
                label=label,
                summary=(row.get('summary') or row.get('note') or row.get('schedule', ''))[:160],
                archived=row.get('archived', False),
                favorite=row.get('favorite', False),
                paused=row.get('paused', False),
                time=row.get('updated', ''),
            )
            if section == 'cards':
                recent = d.get('copies', {}).get(row['id'], {})
                data['copied'] = recent.get('time', '')
                data['blocked'] = bool(row['entries']) and all(i.get('blocked') for i in row['entries'])
                data['hosts'] = list(dict.fromkeys(i['host'] for i in row['entries']))
                options = []
                data['issues'] = 0
                for e in row['entries']:
                    if e.get('blocked'):
                        continue
                    status = src.inspect_entry(d, e)
                    if status in (
                        '路径失效',
                        '待改绑',
                        '不可读取或格式不兼容',
                        '文件有变化',
                        '不可读取',
                        '网址无效',
                    ):
                        data['issues'] += 1
                    elif not row.get('archived') and status in (
                        '手工指令',
                        '网址 · 未联网核验',
                        '文件可读',
                    ):
                        action = 'visit' if e.get('url') else 'clip' if e.get('prompt') else ''
                        if action:
                            options.append(dict(id=e['id'], host=e['host'], action=action))
                options.sort(
                    key=lambda item: (item['id'] != recent.get('entry'), item['action'] != 'clip')
                )
                data['quick'] = options[0] if options else None
            elif section == 'tasks':
                data['status'] = [src.destination(x) for x in row['files']]
                data['issues'] = sum(x not in ('文件存在', '网址 · 未联网核验') for x in data['status'])
                data['files'] = [f.replace(chr(92), '/').split('/')[-1] for f in row['files']]
                data['done'] = row.get('done', False)
                for field in ('flow', 'keep', 'improve'):
                    data[field] = row.get(field, '')
            elif section == 'plans':
                obs = src.observation(row)
                data.update(
                    **plan_links(d, row, obs),
                    source=row['source'],
                    host=row.get('host', ''),
                    state=obs['state'],
                    checked=obs['checked'],
                    next=obs.get('next', ''),
                    schedule=row.get('schedule', ''),
                    error=obs['error'],
                    last=obs['runs'][0] if obs['runs'] and obs.get('recent') else None,
                )
            elif section == 'flows':
                data['count'] = len(row['steps'])
                data['steps'] = row['steps']
            elif section == 'found':
                data.update(host=row['host'], kind=row['kind'], path=row['path'])
                if len(row.get('versions', [])) > 1:
                    data['versions'] = row['versions']
            data['rank'] = (int(exact), not data['archived'], data['favorite'], data['time'])
            rows.append(data)
    rows.sort(key=lambda x: x.pop('rank'), reverse=True)
    return rows


def detail(d, found, section, key):
    if section == 'found':
        row = next((x for x in found if x['id'] == key), None)
        need(row, '入口已变化，请重新扫描')
        return row
    need(section in ('cards', 'flows', 'plans', 'tasks', 'roots') and key in d[section], '记录已失效')
    x = copy.deepcopy(d[section][key])
    if section == 'cards':
        for e in x['entries']:
            e['availability'] = src.inspect_entry(d, e)
            e['execution'] = '未验证'
        x['links'] = references(d, key)
        x['preferred'] = d.get('copies', {}).get(key, {}).get('entry')
    if section == 'plans':
        x['observation'] = src.observation(x)
        x.update(plan_links(d, x, x['observation']))
        x.pop('snapshot', None)
    if section == 'tasks':
        x['status'] = [src.destination(v) for v in x['files']]
    return x


def new_id():
    return uuid.uuid4().hex


def assign(row, b, *keys):
    for k in keys:
        if k in b:
            row[k] = text(b[k])


def change(d, b):
    op = b['op']
    section = {'root': 'roots', 'card': 'cards', 'flow': 'flows', 'task': 'tasks', 'plan': 'plans'}.get(
        op
    )
    if op == 'context':
        return update_context(d, b)
    if op == 'exclude':
        path = str(src.local(b['path']))
        existing = d.setdefault('excluded', [])
        if b.get('remove'):
            need(path in existing, '目录已移除')
            existing.remove(path)
        elif path not in existing:
            need(Path(path).is_dir(), '请选择本机目录')
            existing.append(path)
        return 'history'
    if op in ('ack', 'output'):
        x = d['plans'][b['id']]
        need(not x.get('archived'), '计划已归档')
        key = latest_id(x, src.observation(x))
        need(key and b['runKey'] == key, '运行已变化，请刷新再操作')
        if op == 'ack':
            if b.get('undo'):
                d.setdefault('acknowledged', {}).pop(x['id'], None)
            else:
                d.setdefault('acknowledged', {})[x['id']] = key
        elif b.get('remove'):
            d.setdefault('outputs', {}).pop(key, None)
        else:
            d.setdefault('outputs', {})[key] = local_document(b['path'])
        return x['id']
    if op == 'history':
        targets = ('codex', 'workbuddy') if b['host'] == 'both' else (b['host'],)
        need(all(h in activity.HOSTS for h in targets) and type(b['value']) is bool, '来源设置无效')
        hosts = set(d.get('historySources', []))
        if b['value']:
            need(all(activity.available(h) for h in targets), '没有找到本机数据')
            hosts.update(targets)
        else:
            hosts.difference_update(targets)
        d['historySources'] = sorted(hosts)
        return b['host']
    if op == 'copied':
        key = b['id']
        c = d['cards'][key]
        e = next(x for x in c['entries'] if x['id'] == b['entry'])
        need(
            not c.get('archived')
            and not e.get('blocked')
            and e.get('prompt')
            and src.inspect_entry(d, e) in ('手工指令', '文件可读', '网址 · 未联网核验'),
            '入口已变化，请重新检查',
        )
        d.setdefault('copies', {})[key] = dict(entry=e['id'], time=now())
        return key
    if op == 'connect':
        roots = b['items']
        need(roots and all(item in src.suggestions() for item in roots), '目录已变化，请重新选择')
        for item in roots:
            key = change(d, dict(op='root', **item))
        return key
    if op == 'detach':
        return d['roots'].pop(b['id'])['id']
    if op == 'archive':
        need(
            b['section'] in ('cards', 'flows', 'tasks', 'plans') and type(b['value']) is bool,
            '归档参数不正确',
        )
        x = d[b['section']][b['id']]
        x['archived'] = b['value']
        return x['id']
    if op == 'register':
        item = detail(d, src.scan(d)[0], 'found', b['found'])
        need(item['sha'] == b['sha'], '入口已变化，请重新查看')
        if b.get('card'):
            c = d['cards'][b['card']]
            need(not c.get('archived'), '请先恢复这项能力')
        else:
            c = dict(
                name=item['name'],
                summary=item['summary'],
                id=new_id(),
                aliases=[],
                entries=[],
                requires=[],
                related=[],
            )
            d['cards'][c['id']] = c
        c['entries'].append(
            {k: item[k] for k in ('root', 'path', 'host', 'kind', 'sha')}
            | dict(id=new_id(), prompt=text(b.get('prompt', '')))
        )
        return c['id']
    if op == 'entry':
        row = d['cards'][b['card']]
        e = next((i for i in row['entries'] if i['id'] == b.get('id')), None)
        if not e:
            need(not b.get('id'), '入口不存在')
            e = dict(id=new_id(), kind='manual', host='', prompt='')
            row['entries'].append(e)
        assign(e, b, 'host', 'prompt', 'url', 'root', 'path')
        if e['kind'] in ('skill', 'plugin'):
            need(e.get('root') and e.get('path'), '此入口须绑定原类型的文件')
        if e['kind'] == 'manual':
            need(e.get('prompt') or e.get('url') or e.get('path'), '请提供可使用的指令或地址')
        need(e['host'], '请填写宿主')
        if e.get('url'):
            need(src.website(e['url']), '请输入 http(s) 链接')
        if e.get('root') or e.get('path'):
            need(not e.get('url') and src.location(d, e) is not None, '文件入口须选择授权目录和相对路径')
            if ('root' in b or 'path' in b) and src.location(d, e).is_file():
                need(
                    not any(
                        i is not e and (i.get('root'), i.get('path')) == (e['root'], e['path'])
                        for c in d['cards'].values()
                        for i in c['entries']
                    ),
                    '该入口已登记',
                )
                if e['kind'] in ('skill', 'plugin'):
                    f = src.location(d, e)
                    need(
                        f.name == ('SKILL.md' if e['kind'] == 'skill' else 'plugin.json'),
                        '请核对入口类型',
                    )
                    src.metadata(f)
                    e['sha'] = digest(f.read_bytes())
        return e['id']
    need(section, '不支持的操作')
    key = b.get('id') or new_id()
    exists = key in d[section]
    need(exists or not b.get('id'), '记录已不存在')
    x = d[section].setdefault(key, dict(id=key))
    original = x.copy()
    assign(x, b, 'name')
    need(x.get('name'), '名称不能为空')
    if op == 'root':
        assign(x, b, 'kind', 'path')
        path = src.local(x['path'])
        need(path.is_dir(), '请选择存在的目录')
        x['path'] = str(path)
        need(
            not any(
                i != key and src.local(r['path']) == path and r['kind'] == x['kind']
                for i, r in d['roots'].items()
            ),
            '此目录已添加',
        )
    if op == 'card':
        if not exists:
            x.update(entries=[], aliases=[], requires=[], related=[])
            if b.get('prompt') or b.get('url'):
                change(
                    d,
                    dict(
                        op='entry',
                        card=key,
                        host=b.get('host') or '任意对话工具',
                        prompt=b.get('prompt', ''),
                        url=b.get('url', ''),
                    ),
                )
            need(
                not any(norm(c['name']) == norm(x['name']) and c is not x for c in d['cards'].values()),
                '已存在同名能力，请给原卡添加入口',
            )
        assign(x, b, 'summary')
        for k in ('aliases', 'requires', 'related'):
            if k in b:
                x[k] = values(b[k])
        if 'favorite' in b:
            need(type(b['favorite']) is bool, '收藏设置无效')
            x['favorite'] = b['favorite']
    if op == 'flow':
        assign(x, b, 'summary')
        if not exists:
            x['steps'] = []
        if 'steps' in b:
            steps = [
                dict(name=text(step['name']), uses=values(step.get('uses', []))) for step in b['steps']
            ]
            for step, raw in zip(steps, b['steps']):
                old = next((s for s in x.get('steps', []) if s['name'] == step['name']), {})
                if old.get('mode'):
                    step['mode'] = old['mode']
                for k in ('purpose', 'input', 'output', 'implementation'):
                    if k in raw or k in old:
                        step[k] = text(raw.get(k, old.get(k, '')))
            x['steps'] = steps
            need(
                all(s['name'] and set(s['uses']) <= d['cards'].keys() for s in x['steps']),
                '步骤或关联能力无效',
            )
    if op in ('task', 'plan'):
        assign(x, b, 'card')
        need(not x.get('card') or x['card'] in d['cards'], '请重新选择能力')
    if op == 'task':
        assign(x, b, 'note', 'prompt', 'flow', 'keep', 'improve')
        need(not x.get('flow') or x['flow'] in d['flows'], '所选工作流不存在')
        x.setdefault('created', now())
        if 'done' in b:
            need(type(b['done']) is bool, '请确认手工完成状态')
            x['done'] = b['done']
        if 'entries' in b:
            x['entries'] = values(b['entries'])
        x.setdefault('entries', [])
        if 'files' in b:
            x['files'] = values(b['files'])
            for v in x['files']:
                need(
                    src.destination(v) in ('文件存在', '文件失效', '网址 · 未联网核验'),
                    '仅可关联普通文档、图片或 http(s) 链接',
                )
        x.setdefault('files', [])
        if not exists:
            same = next(
                (
                    i
                    for i, t in d['tasks'].items()
                    if i != key
                    and not t.get('archived')
                    and all(
                        t.get(k) == x.get(k)
                        for k in (
                            'name',
                            'entries',
                            'card',
                            'note',
                            'prompt',
                            'files',
                            'done',
                            'flow',
                            'keep',
                            'improve',
                        )
                    )
                ),
                None,
            )
            if same:
                del d['tasks'][key]
                return same
        if original != x:
            x['updated'] = now()
            if exists:
                fields = {
                    'files': '成果',
                    'note': '备注',
                    'name': '名称',
                    'prompt': '指令',
                    'entries': '入口',
                    'card': '能力',
                    'done': '完成标记',
                    'keep': '保留做法',
                    'improve': '下次改进',
                    'flow': '工作流',
                }
                changed = [v for k, v in fields.items() if original.get(k) != x.get(k)]
                if changed:
                    event = dict(time=x['updated'], fields=changed)
                    if '成果' in changed:
                        event['previous'] = [f for f in original['files'] if f not in x['files']]
                    x['history'] = (original.get('history', []) + [event])[-12:]
    if op == 'plan':
        before = (x.get('source'), x.get('url'), x.get('target'))
        assign(x, b, 'source', 'url', 'schedule', 'note')
        x.setdefault('url', '')
        if x['source'] in local_sources.KINDS:
            assign(x, b, 'target')
            local_sources.validate_target(x['source'], x.get('target'))
            x['url'] = ''
            need(
                not any(
                    p is not x
                    and p.get('source') == x['source']
                    and p.get('target', '').casefold() == x['target'].casefold()
                    for p in d['plans'].values()
                ),
                '该计划已关联',
            )
        else:
            x.pop('target', None)
        if x['source'] == 'github':
            src.workflow(x['url'])
            need(
                not any(
                    p is not x and p['url'].casefold() == x['url'].casefold()
                    for p in d['plans'].values()
                ),
                '该工作流已关联',
            )
        elif x['url']:
            need(src.website(x['url']), '网址格式错误')
        if before != (x['source'], x['url'], x.get('target')):
            for k in ('snapshot', 'checksum', 'attempt', 'error'):
                x.pop(k, None)
    return key


class Desk:
    def __init__(self, path, *, store=None):
        self.store = store if store is not None else Store(path)
        self.refresh_lock = threading.Lock()
        self.scan_lock = threading.Lock()
        self.index_lock = threading.Lock()
        self.catalog = None
        self.last_scan = None

    def discovery(self, doc, base, mode):
        # Only interactive search may reuse metadata. Detail and write paths re-read the source.
        if mode == 'skip':
            return [], []
        if mode not in ('reuse', 'refresh'):
            return src.scan(doc)
        with self.scan_lock:
            old = self.last_scan
            if mode == 'reuse' and old and old[0] == base and time.monotonic() - old[1] < 45:
                return old[2]
            result = src.scan(doc)
            self.last_scan = (base, time.monotonic(), result)
            return result

    def library(self, d, base, b):
        with self.index_lock:
            if (
                b.get('force')
                or not self.catalog
                or self.catalog[0] != base
                or time.monotonic() - self.catalog[1] > 45
            ):
                found, issues = self.discovery(d, base, 'refresh' if b.get('force') else 'reuse')
                live_workbuddy(d)
                rows = lookup(d, list(group_plugins(found)))
                history = activity.read(d)
                index = finder.index(rows, history['items'], d)
                self.catalog = (
                    base,
                    time.monotonic(),
                    dict(
                        items=rows, history=history, issues=issues, base=base, stamp=time.monotonic_ns()
                    ),
                    index,
                )
            return (
                self.catalog[2]
                if b['op'] == 'library'
                else dict(
                    base=base,
                    stamp=self.catalog[2]['stamp'],
                    matches=finder.find(self.catalog[3], text(b['q'])),
                )
            )

    def request(self, b):
        op = b['op']
        st = self.store
        if op == 'backups':
            return dict(
                base=digest(st.path.read_bytes()) if st.path.exists() else digest(b''),
                copies=st.copies(),
            )
        if op == 'restore' and b.get('preview'):
            raise ValueError('请先核对备份清单')
        if op == 'restore':
            return st.restore(b['key'], b['base'])
        if op == 'backup':
            return dict(key=st.backup())
        d, base = st.read()
        if op in ('library', 'find'):
            return self.library(d, base, b)
        if op in ('handoff', 'handoffFolder'):
            need(base == b.get('base') and not b.get('preview'), '请核对最新工作区')
            folder = st.root / 'handovers'
            need(folder.resolve().parent == st.root and not folder.is_symlink(), '交接目录不可用')
            if op == 'handoffFolder':
                need(folder.is_dir(), '尚未保存交接单')
                os.startfile(str(folder))
                return dict(message='已请求打开交接目录')
            dest = b.get('target')
            need(dest in ('codex', 'workbuddy', 'dsh', 'other'), '请选择交接目标')
            content = text(b.get('body', ''))
            need(content and '\0' not in content, '请检查交接内容')
            raw = content.encode('utf8')
            folder.mkdir(exist_ok=True)
            path = folder / (dest + '-' + digest(raw)[:16] + '.md')
            if not path.exists():
                atomic(path, raw)
            need(not path.is_symlink() and path.read_bytes() == raw, '交接单内容与原件不一致')
            return dict(path=str(path), hash=digest(raw))
        if op == 'artifacts':
            need(base == b.get('base') and not b.get('preview'), '请先核对当前记录')
            plan = d['plans'][b['id']]
            obs = src.observation(plan)
            need(
                plan['source'] == 'github'
                and not plan.get('archived')
                and b.get('runKey')
                and latest_id(plan, obs) == b['runKey'],
                '运行已变化，需重新核对',
            )
            return src.run_artifacts(plan, obs['runs'][0])
        if op == 'answer':
            need(base == b.get('base'), '请刷新工作区')
            return activity.previous_answer(d, b['id'])
        if op == 'pickFile':
            return dict(path=local_sources.powershell(local_sources.FILE_PICKER, timeout=90))
        if op == 'purge':
            with self.index_lock:
                self.catalog = None
                self.last_scan = None
            return dict(cleared=True)
        if op in ('ack', 'output', 'planResult', 'openOutput') or (
            op == 'detail' and b.get('section') == 'plans'
        ):
            plan = d['plans'][b['id']]
            if plan['source'] == 'workbuddy' and not plan.get('archived'):
                src.refresh(plan)
            if op == 'openOutput':
                need(base == b.get('base') and not b.get('preview'), '请重新核对运行')
                need(
                    b.get('runKey') and b['runKey'] == latest_id(plan, src.observation(plan)),
                    '运行已变化',
                )
                path = local_document(d.get('outputs', {}).get(b['runKey'], ''))
                os.startfile(path)
                return dict(message='已请求打开成果')
        if op == 'playbook':
            need(base == b.get('base'), '工作流有变化，请刷新')
            body = playbook(d, b['id'], b.get('goal', ''), b.get('reuse', True))
            if b.get('review') is True:
                manager = APP / 'skills' / 'local-desk-manager' / 'SKILL.md'
                body += (
                    f"\n项目完成后，请按本机 {manager} 将成果和复盘保存到 {st.root}，"
                    f"关联工作流 {b['id']}。无法写入时交付复盘文字，说明未入库。"
                )
            return dict(body=body)
        if op == 'activity':
            return activity.read(d) | dict(base=base)
        if op == 'planResult':
            need(base == b.get('base'), '数据已变化，请刷新后重新确认')
            need('workbuddy' in d.get('historySources', []), '请先连接 WorkBuddy')
            plan = d['plans'][b['id']]
            if 'runKey' in b:
                need(b['runKey'] == latest_id(plan, src.observation(plan)), '运行已变化，请刷新')
            return dict(receipt=activity.receipt(plan))
        if op == 'suggest':
            return dict(
                items=[
                    x
                    for x in src.suggestions()
                    if not any(
                        r['path'].casefold() == x['path'].casefold() and r['kind'] == x['kind']
                        for r in d['roots'].values()
                    )
                ]
            )
        if op == 'browse':
            return dict(path=local_sources.powershell(local_sources.PICKER, timeout=90))
        if op == 'schedules':
            return dict(items=local_sources.read(b['source']))
        if op == 'results':
            return src.results(d)

        if op == 'query':
            found, issues = (
                self.discovery(d, base, b.get('discovery'))
                if b.get('section', '') in ('', 'found')
                else ([], [])
            )
            if b.get('section', '') in ('', 'plans'):
                live_workbuddy(d)
            rows = lookup(d, found, text(b.get('q', '')), b.get('section', ''))
            imported = any('legacyState' in p for p in d['plans'].values()) or any(
                'lifecycle' in c for c in d['cards'].values()
            )
            return dict(base=base, items=rows, issues=issues, revision=d['revision'], imported=imported)
        if op == 'detail':
            found = src.scan(d)[0] if b['section'] == 'found' else []
            return dict(base=base, item=detail(d, found, b['section'], b['id']))
        if op == 'settings':
            return dict(
                base=base,
                roots=list(d['roots'].values()),
                directory=str(st.root),
                manager=str(APP / 'skills' / 'local-desk-manager' / 'SKILL.md'),
                changes=d['changes'][-30:][::-1],
                github=bool(src.shutil.which('gh')),
            )
        if op == 'choices':
            return dict(
                base=base,
                cards=[
                    dict(
                        id=c['id'],
                        name=c['name'],
                        entries=[dict(id=e['id'], host=e['host']) for e in c['entries']],
                    )
                    for c in d['cards'].values()
                ],
                roots=list(d['roots'].values()),
            )
        need(base == b.get('base'), '数据已变化，请刷新后重新确认')
        if b.get('preview') and op in ('open', 'refresh'):
            raise ValueError('只支持预览本地数据变更')
        if op in ('resume', 'draft', 'artifact', 'folder', 'readText'):
            need(not b.get('preview'), '预览不会打开原工具')
            return activity.launch(d, b)
        if op == 'open':
            need(b['section'] in ('tasks', 'plans', 'cards'), '不能打开此类型')
            row = d[b['section']][b['id']]
            if b['section'] == 'tasks':
                index = int(b['index'])
                need(0 <= index < len(row['files']), '成果索引无效')
                v = row['files'][index]
            elif b['section'] == 'plans':
                v = row['url']
            else:
                e = next(i for i in row['entries'] if i['id'] == b['entry'])
                need(not row.get('archived') and not e.get('blocked'), '该入口已停用')
                need(src.inspect_entry(d, e) in ('文件可读', '网址 · 未联网核验'), '文件需核对')
                v = e.get('url') or str(src.location(d, e))
            need(src.destination(v) in ('文件存在', '网址 · 未联网核验'), '文件失效或类型不受支持')
            if (
                b['section'] == 'tasks'
                and b.get('view')
                and not src.website(v)
                and v.lower().endswith(('.md', '.txt'))
            ):
                return activity.read_document(v)
            os.startfile(v if src.website(v) else str(src.local(v)))
            return dict(message='已请求系统打开，未验证执行结果')
        if op == 'enablePlan':
            need(not b.get('preview'), '预览不会更改计划')
            need(self.refresh_lock.acquire(False), '有一项操作正在进行')
            try:
                return enable_plan(d['plans'][b['id']], st, base, d)
            finally:
                self.refresh_lock.release()
        if op == 'refresh':
            x = d['plans'][b['id']]
            need(x['source'] != 'manual' and not x.get('archived'), '此来源只支持手工记录')
            need(self.refresh_lock.acquire(False), '刷新进行中')
            try:
                src.refresh(x)
                return st.commit(base, d, op, x['id']) | dict(observation=src.observation(x))
            finally:
                self.refresh_lock.release()
        key = change(d, b)
        validate(d)
        if b.get('preview'):
            return dict(
                base=base,
                id=key,
                action=op,
                preview=True,
                after=next(
                    (
                        t[key]
                        for t in [d[k] for k in ('cards', 'tasks', 'plans', 'roots', 'flows')]
                        if key in t
                    ),
                    d['cards'].get(b.get('card')),
                ),
                references=references(d, key),
            )
        return st.commit(base, d, op, key) | dict(id=key)
