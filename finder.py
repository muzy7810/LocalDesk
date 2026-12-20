"""Small personal catalogs fit in memory. Keep search and ranking identical in the CLI and UI."""

from datetime import datetime
import unicodedata


def norm(s):
    return ''.join(c for c in unicodedata.normalize('NFKC', s).casefold() if c.isalnum())


def index(rows, sessions, doc):
    items = []

    def add(kind, x, name, context, key='', valid=True, monitored=False):
        when = x.get('time') or x.get('checked')
        try:
            at = datetime.fromisoformat(when).timestamp() if when else 0
        except ValueError:
            at = 0
        items.append(
            (
                norm(name),
                norm(' '.join(filter(None, context))),
                at,
                dict(
                    kind=kind,
                    id=x['id'],
                    name=name,
                    key=key,
                    available=valid,
                    monitored=monitored,
                    archived=x.get('archived', False),
                ),
            )
        )

    seen = set()
    for x in sessions:
        add(
            'session',
            x,
            x['name'],
            [
                x['project'],
                x['host'],
                x['note'],
                x['next'],
                x['decision'],
                '深度求索 DeepSeek Harness' if x['host'] == 'dsh' else '',
            ],
        )
        for f in x['files']:
            path = f['path'].casefold()
            if path in seen:
                continue
            seen.add(path)
            add('file', x, f['name'], [x['name'], x['project']], f['key'], f['status'] == '文件存在')
    for x in rows:
        section = x['section']
        record = doc.get(section, {}).get(x['id'], {})
        add(
            section,
            x,
            x['name'],
            [
                x.get('summary', '')[:300],
                x.get('host'),
                *x.get('files', []),
                *x.get('hosts', []),
                *record.get('aliases', []),
                record.get('note', '')[:600],
                record.get('keep', ''),
                record.get('improve', ''),
                doc.get('flows', {}).get(record.get('flow'), {}).get('name', ''),
                *(s['name'] for s in record.get('steps', [])),
                x.get('output', ''),
                '自动化 计划' if section == 'plans' else '',
            ],
            monitored=section == 'plans' and bool(x.get('last') or x.get('error')),
        )
    return items


def score(term, name, context):
    if term == name:
        return 130
    if name.startswith(term):
        return 105
    if term in name:
        return 93
    if term in context:
        return 58
    if 4 <= len(term) <= 16 and all('\u4e00' <= c <= '\u9fff' for c in term):
        for i in range(2, len(term) - 1):
            if term[:i] in name and term[i:] in name:
                return 75
    if 1 < len(term) <= 30:
        pos = -1
        for ch in term:
            i = name.find(ch, pos + 1)
            if i < 0 or (pos >= 0 and i - pos > 7):
                return 0
            pos = i
        return 42
    return 0


def find(entries, q):
    terms = list(filter(None, map(norm, q.split())))
    if not terms or len(terms) > 20:
        return []
    hits = []
    for name, context, at, item in entries:
        points = [score(t, name, context) for t in terms]
        if min(points) == 0:
            continue
        rank = sum(points) / len(points) + {'session': 5, 'cards': 4, 'found': -6}.get(item['kind'], 0)
        # A run and its generated conversations can share the exact same title.
        if item['monitored'] and ''.join(terms) == name:
            rank += 10
        if item['archived']:
            rank -= 130
        if not item['available']:
            rank -= 80
        hits.append((rank, at, item))
    hits.sort(key=lambda r: r[:2], reverse=True)
    return [r[2] for r in hits]
