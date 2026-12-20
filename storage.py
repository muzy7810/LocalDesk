"""A single replace is the commit point. Backups are private and content addressed."""

import hashlib
import json
import os
import re
from datetime import datetime
from pathlib import Path
from tempfile import NamedTemporaryFile
from locking import writer

APP = Path(__file__).resolve().parent
TABLES = ('roots', 'cards', 'flows', 'tasks', 'plans')
ID = re.compile(r'[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}')


def now():
    return datetime.now().astimezone().isoformat(timespec='seconds')


def encode(obj):
    return (
        json.dumps(obj, ensure_ascii=False, sort_keys=True, indent=2, allow_nan=False) + '\n'
    ).encode()


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def need(test, message):
    if not test:
        raise ValueError(message)


def atomic(path, raw):
    with NamedTemporaryFile(dir=path.parent, prefix='.write-', delete=False) as out:
        temp = Path(out.name)
        try:
            out.write(raw)
            out.flush()
            os.fsync(out.fileno())
            out.close()
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def empty():
    return dict(schema=1, revision=0, changes=[], **{k: {} for k in TABLES})


def validate(d):
    need(
        isinstance(d, dict) and d.get('schema') == 1 and type(d.get('revision')) is int,
        '数据格式或版本不支持',
    )
    need(
        isinstance(d.get('changes'), list) and all(isinstance(x, dict) for x in d['changes']),
        '变更记录损坏',
    )
    for table in TABLES:
        need(isinstance(d.get(table), dict), '缺少数据表 ' + table)
        for key, x in d[table].items():
            need(
                ID.fullmatch(key)
                and isinstance(x, dict)
                and x.get('id') == key
                and isinstance(x.get('name'), str)
                and x['name'].strip(),
                '记录不完整 ' + table,
            )
            need(
                all(
                    isinstance(x.get(k, ''), str)
                    for k in (
                        'summary',
                        'host',
                        'note',
                        'card',
                        'updated',
                        'schedule',
                        'prompt',
                        'error',
                    )
                ),
                '字段格式损坏',
            )
            need(
                all(type(x.get(k, False)) is bool for k in ('favorite', 'archived', 'done', 'paused')),
                '标记格式损坏',
            )
    links = d.get('historySources', [])
    need(
        isinstance(links, list)
        and len(links) <= 3
        and all(x in ('codex', 'workbuddy', 'dsh') for x in links),
        '来源设置损坏',
    )
    for k in ('continuity', 'acknowledged', 'outputs'):
        need(isinstance(d.get(k, {}), dict), '工作关联损坏')
    for v in d.get('continuity', {}).values():
        need(
            isinstance(v, dict)
            and all(isinstance(v.get(k, ''), str) for k in ('note', 'next', 'decision'))
            and all(
                isinstance(v.get(k, []), list) and all(isinstance(i, str) for i in v[k])
                for k in ('files', 'hidden')
                if k in v
            ),
            '进度损坏',
        )
    need(
        isinstance(d.get('excluded', []), list)
        and all(isinstance(i, str) and Path(i).is_absolute() for i in d.get('excluded', [])),
        '排除目录损坏',
    )
    need(all(isinstance(v, str) for v in d.get('outputs', {}).values()), '成果关联损坏')
    copies = d.get('copies', {})
    need(
        isinstance(copies, dict)
        and all(isinstance(v, dict) and isinstance(v.get('time'), str) for v in copies.values()),
        '复制记录损坏',
    )
    for root in d['roots'].values():
        need(
            isinstance(root.get('path'), str)
            and root.get('kind') in ('skills', 'plugins', 'files', 'results'),
            '目录设置损坏',
        )
    seen = set()
    for c in d['cards'].values():
        for field in ('aliases', 'requires', 'related', 'entries'):
            need(isinstance(c.get(field), list), '能力字段缺失 ' + field)
        need(
            all(isinstance(a, str) for a in c['aliases'] + c['requires'] + c['related']),
            '别名或关联无效',
        )
        for e in c['entries']:
            need(
                isinstance(e, dict)
                and isinstance(e.get('id'), str)
                and ID.fullmatch(e['id'])
                and e['id'] not in seen,
                '入口标识重复或损坏',
            )
            seen.add(e['id'])
            need(
                e.get('host')
                and e.get('kind')
                and all(
                    isinstance(e.get(k, ''), str) for k in ('host', 'prompt', 'root', 'path', 'url')
                ),
                '入口格式错误',
            )
        for k in c['requires']:
            need(
                k in d['cards'] and (c.get('archived') or not d['cards'][k].get('archived')),
                '请先处理必需依赖 ' + k,
            )
    visited = set()

    def visit(key, stack):
        need(key not in stack, '必需依赖不能成环')
        if key in visited:
            return
        for dep in d['cards'][key]['requires']:
            visit(dep, stack | {key})
        visited.add(key)

    for key in d['cards']:
        visit(key, set())
    for t in d['tasks'].values():
        need(
            all(isinstance(t.get(k, ''), str) for k in ('flow', 'keep', 'improve'))
            and (not t.get('flow') or t['flow'] in d['flows']),
            '复盘记录损坏',
        )
        need(
            isinstance(t.get('files'), list) and all(isinstance(f, str) for f in t['files']),
            '成果引用损坏',
        )
        need(
            isinstance(t.get('history', []), list)
            and all(
                isinstance(e, dict)
                and isinstance(e.get('fields'), list)
                and isinstance(e.get('previous', []), list)
                for e in t.get('history', [])
            ),
            '任务历史损坏',
        )
        need(isinstance(t.get('entries'), list) and set(t['entries']) <= seen, '任务引用了不存在的入口')
    for f in d['flows'].values():
        need(
            isinstance(f.get('steps'), list)
            and all(
                isinstance(s, dict)
                and isinstance(s.get('name'), str)
                and all(
                    isinstance(s.get(k, ''), str)
                    for k in ('purpose', 'input', 'output', 'implementation')
                )
                and isinstance(s.get('uses'), list)
                and set(s['uses']) <= d['cards'].keys()
                for s in f['steps']
            ),
            '流程步骤损坏',
        )
    for p in d['plans'].values():
        need(
            p.get('source') in ('manual', 'github', 'windows', 'workbuddy')
            and isinstance(p.get('url'), str),
            '自动化来源无效',
        )
    return d


def parse(raw):
    try:
        return validate(json.loads(raw.decode('utf-8-sig')))
    except (ValueError, TypeError, KeyError, AttributeError, RecursionError) as exc:
        raise ValueError('工作区文件损坏或版本不支持，已停止写入。可从设置恢复已校验的备份。') from exc


class Store:
    def __init__(self, root):
        self.root = Path(root).expanduser().resolve()
        need(not self.root.is_relative_to(APP), '请选择源码目录以外的数据位置')
        self.root.mkdir(parents=True, exist_ok=True)
        self.path = self.root / 'workspace.json'
        self.backups = self.root / 'backups'
        self.backups.mkdir(exist_ok=True)
        with writer(self.root):
            if not self.path.exists() and not any(self.backups.glob('*.json')):
                atomic(self.path, encode(empty()))

    def read(self):
        need(self.path.is_file(), '工作区文件丢失，请从备份恢复')
        raw = self.path.read_bytes()
        return parse(raw), digest(raw)

    def save_copy(self, raw):
        key = digest(raw)
        path = self.backups / (key + '.json')
        if not path.exists():
            atomic(path, raw)
        need(digest(path.read_bytes()) == key, '备份校验失败，原件未覆盖')
        return key

    def backup(self):
        with writer(self.root):
            raw = self.path.read_bytes()
            parse(raw)
            return self.save_copy(raw)

    def copies(self):
        return [
            dict(
                hash=f.stem,
                time=datetime.fromtimestamp(f.stat().st_mtime)
                .astimezone()
                .isoformat(timespec='seconds'),
            )
            for f in sorted(self.backups.glob('*.json'), key=lambda x: x.stat().st_mtime, reverse=True)
            if re.fullmatch('[a-f0-9]{64}', f.stem)
        ]

    def commit(self, base, doc, action, target):
        validate(doc)
        with writer(self.root):
            raw = self.path.read_bytes()
            need(digest(raw) == base, '数据已变化，请刷新后重新确认')
            old = parse(raw)
            if old == doc:
                return dict(changed=False, base=base)
            backup = self.save_copy(raw)
            doc['revision'] = old['revision'] + 1
            history = old['changes']
            if (
                action in ('refresh', 'copied')
                and history
                and history[-1].get('action') == action
                and history[-1].get('target') == target
            ):
                history = history[:-1]
            doc['changes'] = (history + [dict(time=now(), action=action, target=target, before=backup)])[
                -150:
            ]
            data = encode(doc)
            need(digest(self.path.read_bytes()) == base, '写入前数据发生变化')
            atomic(self.path, data)
            return dict(changed=True, base=digest(data), backup=backup)

    def restore(self, key, base):
        need(re.fullmatch('[a-f0-9]{64}', key), '无效的备份编号')
        data = (self.backups / (key + '.json')).read_bytes()
        need(digest(data) == key, '备份内容与校验值不一致')
        doc = parse(data)
        with writer(self.root):
            raw = self.path.read_bytes() if self.path.is_file() else b''
            need(digest(raw) == base, '恢复前数据已变化')
            if raw == data:
                return dict(changed=False, base=base)
            try:
                parse(raw)
            except ValueError:
                if raw:
                    atomic(self.root / ('damaged-' + base + '.bin'), raw)
            else:
                self.save_copy(raw)
            atomic(self.path, data)
            return dict(changed=True, base=key)
