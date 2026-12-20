"""One-way legacy import. Only a verified copy can be used as input."""

import json
from pathlib import Path
from storage import APP, atomic, digest, encode, need, validate
from sources import workflow, website, local


def snapshot(source, dest, extra):
    source = Path(source).resolve()
    dest = Path(dest).resolve()
    need(not dest.is_relative_to(APP), '请把私有副本放在源码之外')
    need(not dest.is_relative_to(source), '请把副本放在旧工作区之外')
    dest.mkdir(parents=True, exist_ok=False)
    files = [source / 'registry.json']
    for item in (
        'templates',
        'scripts',
        'sources/personal-ai-workspace-manager',
        'records/desk/preferences.json',
    ):
        p = source / item
        if p.is_dir():
            files.extend(f for f in p.rglob('*') if f.is_file() and '__pycache__' not in f.parts)
        elif p.is_file():
            files.append(p)
    pairs = [(f, f.relative_to(source)) for f in files]
    for n, folder in enumerate(extra):
        p = Path(folder).resolve()
        need(p.is_dir() and (p / 'SKILL.md').is_file(), '附加管理 Skill 目录不完整')
        pairs.extend(
            (f, Path('managers') / str(n) / f.relative_to(p)) for f in p.rglob('*') if f.is_file()
        )
    manifest = {}
    for f, rel in pairs:
        out = dest / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        data = f.read_bytes()
        atomic(out, data)
        manifest[rel.as_posix()] = digest(data)
    reg = json.loads((dest / 'registry.json').read_text(encoding='utf-8-sig'))
    refs = {
        i['id']: dict(entry=i['entry'], verification=i.get('verification'))
        for c in reg['capabilities']
        for i in c['instances']
    }
    refs.update({a['id']: dict(evidence=a.get('evidence')) for a in reg['automations']})
    atomic(dest / 'references.json', encode(refs))
    manifest['references.json'] = digest(encode(refs))
    for f, rel in pairs:
        need(digest(f.read_bytes()) == manifest[rel.as_posix()], '制作副本期间源数据已变化')
    atomic(dest / 'manifest.json', encode(manifest))
    verify(dest)
    return dict(files=len(manifest), registry=manifest['registry.json'], references=len(refs))


def verify(folder):
    folder = Path(folder).resolve()
    manifest = json.loads((folder / 'manifest.json').read_text(encoding='utf8'))
    need('registry.json' in manifest and 'references.json' in manifest, '不是迁移副本')
    for rel, sha in manifest.items():
        f = (folder / rel).resolve()
        need(f.is_relative_to(folder) and digest(f.read_bytes()) == sha, '副本校验失败')
    raw = (folder / 'registry.json').read_bytes()
    need(digest(raw) == manifest['registry.json'], '登记副本已变化')
    reg = json.loads(raw.decode('utf-8-sig'))
    need(reg.get('schemaVersion') == 1, '不支持的旧登记版本')
    return reg


def legacy(proof):
    return {k: proof.get(k) for k in ('status', 'level', 'checkedOn', 'ref', 'scope')}


def convert(folder, roots):
    r = verify(folder)
    out = {k: {} for k in ('cards', 'flows', 'plans', 'roots')}
    report = []

    def add(table, row):
        need(row['id'] not in out[table], '旧库含重复标识')
        out[table][row['id']] = row

    for root in roots:
        root = {k: root[k] for k in ('id', 'name', 'path', 'kind')}
        path = local(root['path'])
        need(path.is_dir(), '映射根目录不可用 ' + root['name'])
        root['path'] = str(path)
        add('roots', root)
    for c in r['capabilities']:
        card = dict(
            id=c['id'],
            name=c['name'],
            summary=c['summary'],
            aliases=c['aliases'],
            favorite=bool(c.get('favorite')),
            archived=c['lifecycle'] == 'archived',
            lifecycle=c['lifecycle'],
            requires=c['dependencies']['requires'],
            related=c['dependencies']['related'],
            entries=[],
        )
        for i in c['instances']:
            raw = i['entry']['locator']
            e = dict(
                id=i['id'],
                host=r['environments'].get(i['environment'], i['environment']),
                kind=i['entry']['kind'],
                prompt=i['example'],
                legacy=legacy(i['verification']),
                legacyEnabled=i['enabled'],
                blocked=i['enabled'] is False or i['install'] not in ('present', 'available'),
            )
            if website(raw):
                e['url'] = raw
            else:
                e['legacyPath'] = raw
                for root in sorted(out['roots'].values(), key=lambda x: -len(x['path'])):
                    original = Path(raw)
                    if not original.is_relative_to(root['path']):
                        continue
                    loc = local(raw)
                    if loc.is_relative_to(root['path']):
                        e.update(root=root['id'], path=loc.relative_to(root['path']).as_posix())
                        if i.get('fingerprint', {}).get('sha256'):
                            e['sha'] = i['fingerprint']['sha256']
                        break
            card['entries'].append(e)
            report.append(
                dict(
                    type='entries',
                    id=e['id'],
                    result='已映射' if e.get('root') or e.get('url') else '待改绑',
                    blocked=e['blocked'],
                )
            )
        add('cards', card)
    for w in r['workflows']:
        add(
            'flows',
            dict(
                id=w['id'],
                name=w['name'],
                summary=w['currentSummary'],
                paused=w['state'] == 'paused',
                steps=[
                    {
                        k: s[k]
                        for k in ('name', 'uses', 'mode', 'purpose', 'input', 'output', 'implementation')
                        if k in s
                    }
                    for s in w['steps']
                ],
            ),
        )
    for a in r['automations']:
        url = a.get('locator', '')
        if not website(url):
            url = ''
        source = 'manual'
        if a['environment'] == 'actions' and url:
            try:
                workflow(url)
                source = 'github'
            except ValueError:
                pass
        add(
            'plans',
            dict(
                id=a['id'],
                name=a['name'],
                source=source,
                url=url,
                host=a['environment'],
                card=a.get('relatedCapabilityId', ''),
                schedule=a['schedule'],
                legacyState=a['state'],
                observed=a['observedAt'],
                legacy=legacy(a['evidence']),
            ),
        )
    for k in ('rules', 'resources'):
        report.extend(dict(type=k, id=x['id'], result='留在原系统') for x in r[k])
    return out, report


def migrate(st, folder, roots, token=None):
    d, base = st.read()
    selected, items = convert(folder, roots)
    conflicts = []
    for table, rows in selected.items():
        for k, x in rows.items():
            old = d[table].get(k)
            if old is None:
                d[table][k] = x
                result = '导入'
            elif all(old.get(field) == v for field, v in x.items()) and not (
                set(old) - set(x) - {'snapshot', 'checksum', 'error', 'attempt'}
            ):
                result = '已存在'
            else:
                result = '冲突'
                conflicts.append(k)
            items.append(dict(type=table, id=k, result=result))
    validate(d)
    expected = digest(encode([base, selected, items]))
    result = dict(token=expected, base=base, conflicts=conflicts, items=items)
    if token:
        need(expected == token, '预览已过期，副本、映射或目标数据已变化')
        need(not conflicts, '存在冲突，未覆盖本地记录')
        result.update(st.commit(base, d, 'import', 'legacy'))
    return result
