'use strict'
const $ = (s) => document.querySelector(s),
  dialog = $('dialog')
const esc = (x) =>
  String(x ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const btn = (act, name, id = '', cls = '') =>
  '<button data-a="' + act + '" data-id="' + esc(id) + '" class="' + cls + '">' + esc(name) + '</button>'
const tag = (label, style = '') => '<span class="tag ' + style + '">' + esc(label) + '</span>'
const p = (t) => (t ? '<p>' + esc(t) + '</p>' : '')
const h = (t) => '<h3>' + esc(t) + '</h3>'
const panel = (t) => '<div class="panel">' + t + '</div>'
const actions = (...arr) => '<div class="actions">' + arr.join('') + '</div>'
const input = (id, name, value = '', multi = false) =>
  '<label>' +
  esc(name) +
  (multi
    ? '<textarea rows="3" id="' + id + '">' + esc(value) + '</textarea>'
    : '<input id="' + id + '" value="' + esc(value) + '">') +
  '</label>'
const select = (id, name, items, value = '') =>
  '<label>' +
  esc(name) +
  '<select id="' +
  id +
  '">' +
  items
    .map(
      ([k, v]) =>
        '<option value="' + esc(k) + '" ' + (k === value ? 'selected' : '') + '>' + esc(v) + '</option>',
    )
    .join('') +
  '</select></label>'
const val = (id) => $('#' + id).value.trim()
const line = (act, id, title, info = '', badge = '') =>
  '<button class="line" data-a="' +
  act +
  '" data-id="' +
  esc(id) +
  '"><span class="grow"><b>' +
  esc(title) +
  '</b><small>' +
  esc(info) +
  '</small></span>' +
  badge +
  ' ›</button>'
const list = (rows) => '<div class="list">' + rows.join('') + '</div>'
const stamp = (t) => (t ? new Date(t).toLocaleString('zh-CN', { hour12: false }) : '')
const ops = { cards: 'card', plans: 'plan', tasks: 'task', flows: 'flow', roots: 'root' }
const names = { cards: '工具', tasks: '工作记录', flows: '工作流', plans: '自动化', roots: '目录' }
const scheduleText = (s) =>
  (s || '').replace(
    /^FREQ=DAILY;BYHOUR=(\d{1,2});BYMINUTE=(\d{1,2})$/,
    (_, h, m) => '每天 ' + h.padStart(2, '0') + ':' + m.padStart(2, '0'),
  )
const runLabel = (r) =>
  r.event === 'interrupted'
    ? '执行中断'
    : {
        unknown: '无有效结论',
        success: '运行成功',
        failure: '运行失败',
        timed_out: '超时',
        cancelled: '已取消',
        skipped: '跳过',
        in_progress: '运行中',
        queued: '排队中',
        action_required: '需介入',
        waiting: '等待中',
        pending: '待定',
        neutral: '无结论',
        startup_failure: '启动失败',
        stale: '过期',
      }[r.conclusion || r.status] || '未验证'
let page = 'home',
  base = '',
  choices = {},
  current = {},
  section = '',
  busy = false,
  seq = 0,
  timer
async function api(op, data = {}) {
  let r
  try {
    r = await fetch('/api', {
      method: 'POST',
      headers: {
        'X-Desk': 'local',
        'Content-Type': 'application/json',
        ...(identity ? { 'X-Desk-Instance': identity.instance, 'X-Desk-Build': identity.build } : {}),
      },
      body: JSON.stringify({ op, ...data }),
    })
  } catch {
    throw Error('与本机服务的连接已断开。请重新打开 LocalDesk，并核对上次修改是否保存。')
  }
  const x = await r.json()
  if (!r.ok) throw Error(x.error || '操作未完成')
  return x
}
function notice(text) {
  clearTimeout(toastTimer)
  const target = $(dialog.open ? '#notice' : '#status')
  target.textContent = text
  if (!dialog.open) toastTimer = setTimeout(() => (target.textContent = ''), 5000)
}
function show(title, html) {
  $('dialog h2').textContent = title
  $('#notice').textContent = ''
  $('#detail').innerHTML = html
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
const providers = {
  manual: '手工登记',
  github: 'GitHub Actions',
  windows: 'Windows',
  workbuddy: 'WorkBuddy',
}
const issue = (x) =>
  x.ack
    ? false
    : x.issues ||
      x.error ||
      ['failure', 'timed_out', 'action_required', 'cancelled', 'startup_failure'].includes(
        x.last?.conclusion,
      )
const short = (t) =>
  stamp(t)
    .replace(/^\d{4}\//, '')
    .slice(0, -3)
const glyphs = {
  dsh: 'M5 4h7a8 8 0 1 1 0 16H5zM5 11h6a2 2 0 1 1 0 4H5',
  codex: 'M4 6q0-3 3-3h10q3 0 3 3v12q0 3-3 3H7q-3 0-3-3zM8 9l3 3-3 3m5 0h3',
  workbuddy: 'M2 7l5 12 5-10 5 10 5-12M12 4v1',
  files: 'M3 7h6l2 3h10l-2 10H4zM6 4h6l2 3h5',

  flows: 'M4 3h6v6H4zM14 15h6v6h-6zM10 6h5a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h5',
  home: 'M3 10 12 3l9 7v10h-6v-6H9v6H3z',
  cards: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  tasks: 'M3 6a2 2 0 0 1 2-2h5l3 3h8v13H3z M3 11h18',
  plans: 'M2 12h5l3-9 4 18 3-9h5',
  settings: 'M4 6h4m4 0h8M4 12h10m4 0h2M4 18h2m4 0h10M8 4h4v4H8zM14 10h4v4h-4zM6 16h4v4H6z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  plus: 'M12 5v14M5 12h14',
  clip: 'M9 8h11v13H9z M15 5V3H4v13h2',
  more: 'M9 6l6 6-6 6',
  refresh: 'M3 10a9 9 0 0 1 16-4l2 3m0-6v6h-6M21 14a9 9 0 0 1-16 4l-2-3m0 6v-6h6',
  warn: 'M12 7v6m0 3v.2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  clock: 'M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  file: 'M6 2h8l5 5v15H5V2z M14 2v6h5M9 13h6m-6 4h4',
  image: 'M3 4h18v16H3z M3 16l5-5 4 4 4-3 5 5M15 8h1',
  link: 'M14 3h7v7M21 3 10 14M11 5H4v15h15v-7',
  steps: 'M3 4h6v5H3zM15 15h6v5h-6zM6 9v8h6m6-2V6h-6',
  pen: 'M4 15 16 3l5 5L9 20l-6 1zM13 6l5 5M3 21l5-2',
  layers: 'M2 7 12 2l10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M8 16l2-6 6-2-2 6z',
  case: 'M2 7h20v13H2zM8 7V4h8v3 M2 11q10 4 20 0M12 12v3',
  star: 'M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z',
  edit: 'M11 5H4v15h15v-7 M10 12l9-9 2 2-9 9-3 1z',
  grid: 'M3 4h18v16H3zM3 9h18M8 10v10',
  check: 'M4 12l5 5L20 6',
}
const ico = (k, n = 18) =>
  '<svg aria-hidden="true" width="' +
  n +
  '" height="' +
  n +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  glyphs[k] +
  '"/></svg>'
const control = (a, id, html, cls = '', title = '') =>
  '<button data-a="' +
  a +
  '" data-id="' +
  esc(id) +
  '" class="' +
  cls +
  '" ' +
  (title ? 'aria-label="' + esc(title) + '" title="' + esc(title) + '"' : '') +
  '>' +
  html +
  '</button>'
const head = (title, right = '') => '<div class="head"><h2>' + esc(title) + '</h2>' + right + '</div>'
const attrs = (x) => x.section + '|' + x.id
const empty = (t, sub, controls = '') =>
  '<div class="empty"><h3>' + esc(t) + '</h3>' + p(sub) + controls + '</div>'
const details = (label, body) => '<details><summary>' + esc(label) + '</summary>' + body + '</details>'
const fold = (title, items) =>
  items.length ? details(title + ' · ' + items.length, items.map(searchRow).join('')) : ''
let filter = '',
  recentFiles = [],
  managerText = '',
  plans = [],
  toastTimer,
  highlight = -1
const template =
  '请整理下面的会议记录，分别列出已确认的决定、待办事项和未决问题。待办请注明负责人和截止日期，原文没写的标为待确认。\n\n会议记录：'
const navNames = {
  home: '继续工作',
  flows: '工作流',
  files: '文件与记录',
  plans: '自动化',
  cards: '工具',
  settings: '设置',
}
const dateText = (t) =>
  new Date(t).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })
function badge(x) {
  const name = x.name
  const k =
    x.section === 'plans'
      ? 'plans'
      : x.section === 'flows'
        ? 'steps'
        : x.section === 'tasks'
          ? 'tasks'
          : /润色|写作|编辑|改写/.test(name)
            ? 'pen'
            : /面试|简历|投递|求职/.test(name)
              ? 'case'
              : /浏览|查询|搜索|找|调研/.test(name)
                ? 'compass'
                : /学习|备考|课程/.test(name)
                  ? 'book'
                  : /管理|配置/.test(name)
                    ? 'settings'
                    : /日报|报表|文档/.test(name)
                      ? 'file'
                      : 'layers'
  return '<span class="symbol ' + k + '">' + ico(k, 21) + '</span>'
}
function mainAction(x) {
  if (x.archived) return btn('detail', '查看', attrs(x), 'quiet')
  if (x.section === 'cards' && x.quick) {
    const q = x.quick
    if (q.action === 'clip')
      return launchButton(x.id + '|' + q.id, canDraft(q.host) ? '准备 Codex 草稿' : '准备任务')
    return control(
      'visit',
      x.id + '|' + q.id,
      ico('link', 15) + '打开网页',
      'fast',
      '打开网页 · ' + x.name,
    )
  }
  if (x.section === 'flows') return btn('chooseFlow', x.paused ? '已暂停' : '查看流程', x.id, 'fast')
  if (x.section === 'plans' && x.source !== 'manual') return btn('inspect', '查看运行', x.id, 'quiet')
  return btn(
    'detail',
    x.section === 'found' ? '查看' : x.blocked ? '已停用' : x.issues ? '修复' : '详情',
    attrs(x),
    'quiet',
  )
}
const host = (x) => x.quick?.host || x.host || x.hosts?.[0] || ''
function tile(x) {
  const options = x.hosts?.length > 1
  const sub = x.section === 'found' ? x.host + ' · 未添加' : host(x)
  return (
    '<article class="tile">' +
    control(
      'detail',
      attrs(x),
      badge(x) +
        '<span><b>' +
        esc(x.name) +
        '</b><small>' +
        esc(x.summary || '打开查看工具说明') +
        '</small></span>',
      'tileMain',
    ) +
    '<div class="foot">' +
    (options
      ? control('detail', attrs(x), esc(sub) + ' <span>⌄</span>', 'chooser', '切换工具 · ' + x.name)
      : '<small>' + esc(sub) + '</small>') +
    mainAction(x) +
    '</div></article>'
  )
}
const tiles = (arr) => '<div class="tiles">' + arr.map(tile).join('') + '</div>'
function fileButtons(x) {
  return (
    '<div class="attachments">' +
    x.files
      .map((f, i) => {
        const bad = !['文件存在', '网址 · 未联网核验'].includes(x.status[i])
        const web = x.status[i] === '网址 · 未联网核验'
        return control(
          bad ? 'fixFile' : 'file',
          x.id + '|' + i,
          ico(bad ? 'warn' : web ? 'link' : /\.(png|jpe?g|webp)$/i.test(f) ? 'image' : 'file', 16) +
            '<span>' +
            esc(f) +
            '</span>' +
            (bad ? ' · 重新定位' : ''),
          'attachment' + (bad ? ' broken' : ''),
          (bad ? '重新定位 ' : '打开 ') + f,
        )
      })
      .join('') +
    '</div>'
  )
}
function work(x) {
  return (
    '<article class="work"><div class="workTitle">' +
    control('detail', attrs(x), esc(x.name), 'workName') +
    (workMode === 'reviews' && flows().some((f) => f.id === x.flow)
      ? btn('chooseFlow', flows().find((f) => f.id === x.flow)?.name || '工作流', x.flow, 'quiet')
      : '') +
    (x.done && workMode !== 'files' ? tag('已完成', 'good') : '') +
    '<time>' +
    esc(short(x.time)) +
    '</time>' +
    control('editRow', attrs(x), ico('edit', 16), 'mini', '编辑 ' + x.name) +
    '</div>' +
    (workMode === 'files' && page === 'files' ? '' : p(x.summary)) +
    (workMode === 'reviews' || page === 'flows'
      ? lesson(x) + launchButton('task|' + x.id, '带着经验继续')
      : (x.keep || x.improve) && workMode !== 'files'
        ? details('查看复盘', lesson(x))
        : '') +
    fileButtons(x) +
    '</article>'
  )
}
function searchRow(x) {
  if (x.versions)
    return (
      '<div class="hit">' +
      control(
        'versions',
        x.id,
        badge(x) +
          '<span><b>' +
          esc(x.name) +
          '</b><small>' +
          esc(x.host + ' · ' + x.summary) +
          '</small></span>',
        'hitName',
      ) +
      btn('versions', x.versions.length + ' 个版本', x.id, 'quiet') +
      '</div>'
    )
  const label = { found: '本机发现', cards: '工具', tasks: '工作记录', plans: '自动化', flows: '工作流' }[
    x.section
  ]
  const info = [
    x.archived ? '归档' : label,
    x.section === 'plans' ? providers[x.source] : host(x),
    x.section === 'plans' && x.source !== 'manual' && x.state,
    x.section === 'plans' && (x.error ? '查询失败' : x.last && runLabel(x.last)),
    x.summary && scheduleText(x.summary),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    '<div class="hit">' +
    control(
      x.section === 'flows' && !x.archived ? 'chooseFlow' : 'detail',
      x.section === 'flows' && !x.archived ? x.id : attrs(x),
      badge(x) + '<span><b>' + esc(x.name) + '</b><small>' + esc(info) + '</small></span>',
      'hitName',
    ) +
    (x.section === 'tasks' && !x.archived && x.files.length ? fileButtons(x) : mainAction(x)) +
    '</div>'
  )
}

const apps = { codex: 'Codex', workbuddy: 'WorkBuddy', dsh: 'DeepSeek Harness' }
const appMark = (host) => '<span class="mark ' + host + '">' + ico(host, 19) + '</span>'
let historyData,
  loadedAt = 0,
  selectedId = '',
  workspaceFiles = []
const findSession = (id) => historyData.items.find((x) => x.id === id)
const connected = (k) => historyData.connected.includes(k)
const canDraft = (host) => historyData.desktop && /^(codex|localdesk|任意对话工具)$/i.test(host)
const launchButton = (id, label = '准备 Codex 草稿') =>
  control('compose', id, esc(label) + ico('link', 14), 'fast')
function sourcesPanel() {
  const { available, desktop, resume } = historyData
  return (
    p('默认只索引本机标题、项目位置和关联文件。点击「读取上次答复」才会读取这次 Codex 对话的结尾。') +
    Object.entries(apps)
      .map(
        ([k, name]) =>
          '<div class="sourceLine">' +
          appMark(k) +
          '<div><b>' +
          name +
          '</b>' +
          p(
            !available.includes(k)
              ? '未找到本机索引'
              : k === 'dsh'
                ? resume.includes(k)
                  ? '按唯一标题在桌面应用中找回对话'
                  : '查找主对话，使用交接单继续'
                : k === 'workbuddy'
                  ? resume.includes(k)
                    ? '搜索文件，按会话链接打开原对话'
                    : '查找会话和文件'
                  : desktop
                    ? '搜索并回到原对话'
                    : '可以搜索，未找到桌面打开方式',
          ) +
          '</div>' +
          (connected(k)
            ? btn('disconnect', '断开', k)
            : available.includes(k)
              ? btn(
                  'connectHistory',
                  '连接',
                  k,
                  available.length >= 2 && !historyData.connected.length && page === 'home'
                    ? ''
                    : 'primary',
                )
              : '') +
          '</div>',
      )
      .join('')
  )
}

function onboarding() {
  const found = historyData.available
  if (!found.length)
    return (
      '<section class="firstUse">' +
      '<div class="firstGlyph">' +
      ico('file', 30) +
      '</div><h2>从手边的文件开始</h2>' +
      p('保存文件位置，下次搜名字就能找回。也可以带上材料，交给你常用的工具。') +
      actions(
        control('pickStart', '', ico('plus', 17) + '选择文件', 'primary'),
        btn('new', '写一条记录', 'tasks'),
      ) +
      '<small>拖入 TXT 或 Markdown 可直接准备交接单</small></section>'
    )
  return (
    '<div class="onboarding"><h2>上次的工作，接着做</h2>' +
    sourcesPanel() +
    (found.includes('codex') && found.includes('workbuddy')
      ? actions(btn('connectHistory', '连接 Codex 和 WorkBuddy', 'both', 'primary'))
      : '') +
    '</div>'
  )
}
const validFile = (f) => f.status === '文件存在'
const refId = (f) => f.id + '|' + f.key
function workFiles() {
  const seen = new Set(),
    out = []
  for (const x of historyData.items)
    for (const f of x.files) {
      const key = f.path.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ ...f, id: x.id })
    }
  return out
}
function fileRow(f) {
  const x = findSession(f.id),
    ok = validFile(f)
  const icon = appMark('file')
  return (
    '<div class="hit document">' +
    control(
      ok ? 'artifact' : 'showSession',
      ok ? refId(f) : x.id,
      icon +
        '<span><b>' +
        esc(f.name) +
        '</b><small>' +
        esc((ok ? '' : '路径已失效 · ') + x.name + ' · ' + f.path.split(/[\\/]/).slice(-3, -1).join('/')) +
        '</small></span>',
      'hitName',
      f.path,
    ) +
    (ok ? launchButton(refId(f), '交接') : '') +
    control('showSession', x.id, ico('more', 16), 'mini', '查看来源对话') +
    '</div>'
  )
}
function documents(rows) {
  if (workMode === 'reviews')
    return (
      head('项目复盘', btn('review', '写复盘', '', 'primary')) +
      (reviews().length
        ? reviews().map(work).join('')
        : empty(
            '给下一次留下经验',
            '记下做得好的地方、遇到的问题和下次的做法。关联工作流后可以随整套流程带走。',
            '',
          ))
    )
  const records = rows.filter((x) => !x.archived && x.files.length)
  const live = workspaceFiles.filter(validFile),
    lost = workspaceFiles.filter((f) => !validFile(f))
  const opts = [
    ['', '文件'],
    ['records', '我的记录'],
  ]
  const issues = records.filter(issue)
  if (lost.length || issues.length) opts.push(['missing', '失效路径'])
  if (rows.some((x) => x.archived)) opts.push(['archive', '归档'])
  if (!opts.some(([k]) => k === filter)) filter = ''
  const bar =
    opts.length > 2
      ? '<div class="manageFilters">' +
        opts
          .slice(2)
          .map(([k, n]) =>
            btn(
              'filter',
              filter === k ? '返回' + (workMode === 'records' ? '记录' : '文件') : n,
              filter === k ? (workMode === 'records' ? 'records' : '') : k,
              'quiet',
            ),
          )
          .join('') +
        '</div>'
      : ''
  if (filter === 'records' || filter === 'archive') return bar + timeline(rows)
  if (filter === 'missing') return bar + issues.map(work).join('') + list(lost.map(fileRow))
  if (!records.length && !live.length)
    return (
      bar +
      empty(
        '找回做过的文件',
        '可以从成果目录中选取文件，或连接 WorkBuddy 查找对话关联的材料。',
        actions(btn('results', '从目录选择', '', 'primary'), btn('sources', '对话来源')),
      )
    )
  return (
    bar +
    (records.length ? head('已保存') + records.map(work).join('') : '') +
    (live.length ? head('对话关联的文件') + p('') + list(live.map(fileRow)) : '')
  )
}
function attached(x) {
  const ok = x.files.filter(validFile),
    lost = x.files.length - ok.length
  return (
    (ok.length
      ? h('关联文件 · ' + ok.length) +
        ok
          .map(
            (f) =>
              '<div class="attached">' +
              control(
                'artifact',
                x.id + '|' + f.key,
                ico('file', 16) + '<span>' + esc(f.name) + '</span>',
                'quiet',
                f.path,
              ) +
              control('compose', x.id + '|' + f.key, ico('link', 16), 'mini', '交接 ' + f.name) +
              control(
                'unlink',
                x.id + '|' + f.key,
                '×',
                'mini',
                f.manual ? '解除文件关联' : '隐藏关联，不删除原件',
              ) +
              '</div>',
          )
          .join('')
      : '') +
    (lost
      ? details(
          '已失效 · ' + lost,
          x.files
            .filter((f) => !validFile(f))
            .map((f) => p(f.path) + btn('unlink', '移除关联', x.id + '|' + f.key, 'quiet'))
            .join(''),
        )
      : '')
  )
}
function checkpoint(x) {
  return (
    '<div class="checkpoint">' +
    (x.next ? h('下一步') + p(x.next) : '') +
    (x.note ? h('进度') + p(x.note) : '') +
    (x.decision ? h('已决定') + p(x.decision) : '') +
    actions(
      control(
        'progress',
        x.id,
        ico('pen', 15) + (x.note || x.next || x.decision ? '编辑进度' : '记下进度'),
        'quiet',
      ),
      control('attach', x.id, ico('plus', 15) + '关联文件', 'quiet'),
      btn('reviewSession', '项目复盘', x.id, 'quiet'),
    ) +
    (x.hidden ? btn('unhide', '恢复隐藏的 ' + x.hidden + ' 个文件', x.id, 'quiet') : '') +
    '</div>'
  )
}
const canResume = (x) => (x.host === 'codex' ? historyData.desktop : historyData.resume.includes(x.host))
function inspector(x) {
  const resume = canResume(x)
  const related = x.folder
    ? historyData.items.filter((y) => y.id !== x.id && y.folder === x.folder).slice(0, 5)
    : []
  return (
    '<div class="inspector"><div class="sourceName">' +
    appMark(x.host) +
    apps[x.host] +
    '</div><h2>' +
    esc(x.name) +
    '</h2>' +
    p(stamp(x.time)) +
    actions(
      resume ? control('resume', x.id, '回到原对话' + ico('link', 15), 'primary') : '',
      btn('compose', '交给其他工具', x.id, resume ? '' : 'primary'),
    ) +
    (x.host === 'codex'
      ? control('readAnswer', x.id, ico('book', 16) + '读取上次答复', 'quiet answer')
      : '') +
    checkpoint(x) +
    (!resume || x.host !== 'codex'
      ? p(!resume ? '在 ' + apps[x.host] + ' 内搜索标题可找回对话。' : '') +
        btn('copyTitle', '复制标题', x.id, 'quiet')
      : '') +
    (x.folder
      ? h('工作目录') +
        control(
          'folder',
          x.id,
          ico('tasks', 16) + '<span>' + esc(x.project || x.folder) + '</span>',
          'dir',
          '打开 ' + x.folder,
        )
      : '') +
    attached(x) +
    (related.length
      ? h('同一目录的对话') +
        related
          .map((y) =>
            control(
              'showSession',
              y.id,
              ico(y.host, 16) + '<span>' + esc(y.name) + '</span>' + ico('more', 13),
              'related',
            ),
          )
          .join('')
      : '') +
    '</div>'
  )
}
function sessionRow(x, search = false) {
  const n = x.files.filter(validFile).length
  return (
    '<div class="hit session ' +
    (!search && x.id === selectedId ? 'chosen' : '') +
    '">' +
    control(
      search ? 'showSession' : 'pick',
      x.id,
      appMark(x.host) +
        '<span><b>' +
        esc(x.name) +
        '</b><small>' +
        esc(
          [
            apps[x.host],
            x.project && !/^(?:automation-)?\d{4}-\d\d-\d\d-/.test(x.project) ? x.project : '',
            n ? n + ' 个文件' : '',
          ]
            .filter(Boolean)
            .join('  ·  '),
        ) +
        '</small></span>',
      'hitName',
    ) +
    '<time>' +
    esc(short(x.time)) +
    '</time>' +
    (canResume(x)
      ? control('resume', x.id, ico('link', 16), 'mini', '回到原对话 · ' + x.name)
      : control('showSession', x.id, ico('more', 16), 'mini', '查看对话 · ' + x.name)) +
    '</div>'
  )
}
function home(rows) {
  const items = historyData.items,
    records = rows.filter((x) => x.section === 'tasks' && !x.archived)
  const needs = rows.find((x) => x.section === 'plans' && !x.archived && issue(x))
  const alert = needs ? alertLine(needs) : ''
  if (!items.length)
    return (
      alert +
      (!historyData.connected.length
        ? records.length && !historyData.available.length
          ? ''
          : onboarding()
        : empty('未读到可显示的对话', '可在原应用为对话命名，或检查来源。', btn('sources', '查看来源'))) +
      (records.length ? head('最近保存') + records.slice(0, 4).map(work).join('') : '')
    )
  const opts = [['', '全部'], ...historyData.connected.map((k) => [k, apps[k]]), ['attached', '有文件']]
  const shown = items.filter((x) =>
    filter === 'attached' ? x.files.some(validFile) : !filter || x.host === filter,
  )
  if (!shown.length) return alert + tabs(opts) + empty('这里还没有对话', '换个来源看看。')
  const selected = shown.find((x) => x.id === selectedId) || shown[0]
  selectedId = selected.id
  let last = ''
  return (
    alert +
    '<div class="split"><div class="stream">' +
    tabs(opts) +
    shown
      .map((x) => {
        const d = new Date(x.time),
          day = d.toDateString(),
          start = new Date()
        start.setHours(0, 0, 0, 0)
        const delta = (start - d) / 86400000
        const cap = day === last ? '' : h(delta <= 0 ? '今天' : delta <= 1 ? '昨天' : dateText(d))
        last = day
        return cap + sessionRow(x)
      })
      .join('') +
    '</div><div class="side">' +
    inspector(selected) +
    '</div></div>'
  )
}

function alertLine(x) {
  const plan = x.section === 'plans'
  const reason =
    x.error || (plan ? runLabel(x.last) : x.section === 'tasks' ? '找不到关联文件' : '工具位置有变化')
  const what = plan
    ? (x.last && !x.error ? short(x.last.created_at) + ' · ' : '') + providers[x.source] + ' · ' + x.state
    : ''
  return control(
    plan ? 'inspect' : 'detail',
    plan ? x.id : attrs(x),
    ico('warn', 20) +
      '<span><b>' +
      esc(x.name) +
      ' · ' +
      esc(reason) +
      '</b><small>' +
      esc(what) +
      '</small></span><em>' +
      (plan ? '查看记录' : '检查') +
      '</em>' +
      ico('more', 15),
    'alert',
  )
}

function tabs(opts) {
  return (
    '<div class="tabs">' +
    opts.map(([k, n]) => btn('filter', n, k, k === filter ? 'selected' : '')).join('') +
    '</div>'
  )
}
const flows = () => catalog.filter((x) => x.section === 'flows' && !x.archived)
const reviews = () => catalog.filter((x) => x.section === 'tasks' && !x.archived && (x.keep || x.improve))
const lesson = (x) =>
  !x.keep && !x.improve
    ? ''
    : '<div class="lesson">' +
      (x.keep ? '<div>' + h('值得保留') + p(x.keep) + '</div>' : '') +
      (x.improve ? '<div>' + h('下次改进') + p(x.improve) + '</div>' : '') +
      '</div>'
let flowId = ''
function flowPage() {
  const rows = flows().sort((a, b) => Number(a.paused) - Number(b.paused))
  const archived = catalog.filter((x) => x.section === 'flows' && x.archived)
  const archive = fold('已归档', archived)
  if (!rows.length)
    return empty('把常做的事串成一套流程', '写下步骤和需要的材料，下次可以整套开始。', '') + archive
  const x = rows.find((v) => v.id === flowId) || rows[0]
  flowId = x.id
  const past = reviews().filter((t) => t.flow === x.id && t.done)
  const names = new Map(catalog.filter((c) => c.section === 'cards').map((c) => [c.id, c.name]))
  return (
    '<div class="flowPage"><div class="flowRail">' +
    rows
      .map((v, i) =>
        control(
          'chooseFlow',
          v.id,
          ico('flows', 18) +
            '<span>' +
            esc(v.name) +
            '</span><small>' +
            (v.paused ? '暂停' : v.count + ' 步') +
            '</small>',
          v.id === x.id ? 'selected' : '',
        ),
      )
      .join('') +
    archive +
    '</div><div class="route">' +
    '<div class="routeTitle"><h2>' +
    esc(x.name) +
    '</h2>' +
    btn('detail', '管理', attrs(x), 'quiet') +
    '</div>' +
    p(x.summary) +
    (x.steps.length > 3
      ? '<div class="flowJump">' +
        x.steps.map((s, i) => btn('jump', s.name, i, 'quiet')).join(ico('more', 13)) +
        '</div>'
      : '') +
    (x.paused
      ? tag('暂不可用')
      : !x.count
        ? p('添加步骤后即可开始。')
        : '<div class="flowStart"><label>本次目标<input id="goal" placeholder="' +
          esc(x.steps[0].input || '选填，说明这次要完成什么') +
          '"></label>' +
          check('writeReview', '完成后请本机助手保存项目复盘', true) +
          (past.length ? check('reuse', '带上最近的复盘经验（最多两条）', true) : '') +
          actions(
            historyData.desktop
              ? control('runFlow', x.id, ico('link', 16) + '在 Codex 开始', 'primary')
              : '',
            btn('compose', '预览与交接', 'flow|' + x.id, historyData.desktop ? '' : 'primary'),
            btn('review', '项目复盘', x.id, 'quiet'),
          ) +
          (historyData.desktop ? '<small>打开整套流程草稿，可能替换未发送的内容。</small>' : '') +
          '</div>') +
    '<ol class="routeSteps">' +
    x.steps
      .map(
        (step, i) =>
          '<li><span class="stop">' +
          (i + 1) +
          '</span><div><b>' +
          esc(step.name) +
          '</b>' +
          p(step.purpose) +
          (step.output ? '<div class="deliver">' + ico('file', 14) + esc(step.output) + '</div>' : '') +
          (step.input || step.uses.length || step.implementation
            ? details(
                '材料与工具',
                p(step.input) +
                  p(step.implementation) +
                  p(step.uses.map((k) => names.get(k) || k).join(' · ')),
              )
            : '') +
          '</div></li>',
      )
      .join('') +
    '</ol>' +
    (past.length ? head('过往复盘') + past.map(work).join('') : '') +
    '</div></div>'
  )
}
function toolsPage(rows) {
  const cards = rows.filter((x) => x.section === 'cards' && !x.archived),
    found = rows.filter((x) => x.section === 'found'),
    archived = rows.filter((x) => x.archived)
  const opts = [
    ['', '已添加'],
    ['found', '本机发现'],
  ]
  if (cards.some(issue)) opts.push(['issue', '需修复'])
  if (archived.length) opts.push(['archive', '归档'])
  if (!opts.some(([k]) => k === filter)) filter = ''
  const bar = tabs(opts)
  if (filter === 'archive') return bar + list(archived.map(searchRow))
  if (filter === 'issue') return bar + list(cards.filter(issue).map(searchRow))
  if (filter === 'found')
    return (
      bar +
      (found.length
        ? p('来自已选目录。选择工具可查看说明和添加入口。') + list(found.map(searchRow))
        : empty('没有新工具', '选择要读取的应用或目录。', btn('suggest', '查找本机工具')))
    )
  return (
    bar +
    (cards.length
      ? tiles(cards)
      : empty(
          '这里还没有工具',
          '从已有应用中选择，或保存自己的常用指令。',
          found.length
            ? btn('toFound', '查看发现的工具', '', 'primary')
            : btn('suggest', '查找本机工具', '', 'primary'),
        ))
  )
}
function timeline(rows) {
  const active = rows.filter((x) => (filter === 'archive' ? x.archived : !x.archived))
  let prev = ''
  return active.length
    ? '<div class="timeline">' +
        active
          .map((x) => {
            const day = dateText(x.time),
              title = day === prev ? '' : h(day)
            prev = day
            return title + (x.archived ? searchRow(x) : work(x))
          })
          .join('') +
        '</div>'
    : empty(
        filter ? '这里暂时没有记录' : '保存一份工作成果',
        filter ? '' : '从文件开始，或记下做过的事和用过的指令。',
        filter ? '' : btn('results', '选择最近文件'),
      )
}
function resumePlan(x, state) {
  return !x.archived && ['已暂停', '已停用', '因不活跃停用'].includes(state)
    ? btn('enablePlan', '恢复计划', x.id, 'fast')
    : ''
}
function monitor(rows) {
  plans = rows.filter((x) => x.source !== 'manual' && !x.archived)
  const manual = rows.filter((x) => x.source === 'manual' && !x.archived)
  const archived = rows.filter((x) => x.archived)
  const opts = [
    ['', '可查询 · ' + plans.length],
    ['manual', '仅备忘 · ' + manual.length],
  ]
  if (archived.length) opts.push(['archive', '归档'])
  if (filter === 'archive' && !archived.length) filter = ''
  const bar = tabs(opts)
  if (filter === 'archive') return bar + list(archived.map(searchRow))
  if (filter === 'manual')
    return bar + p('这里仅保存计划说明，不能核对运行状态。') + list(manual.map(searchRow))
  if (!plans.length)
    return (
      bar +
      empty(
        '还没有接入计划',
        '选择已有计划后，可查看上次运行结果和异常。接入不会更改计划。',
        btn('schedules', '选择本机计划', '', 'primary'),
      )
    )
  const planRow = (x) => {
    const last = x.last,
      problem = issue(x),
      running =
        last &&
        !x.error &&
        ['queued', 'in_progress', 'pending', 'waiting'].includes(last.status || last.conclusion)
    const result = x.error ? '查询失败' : last ? runLabel(last) : x.checked ? '暂无记录' : '待查询'
    const hint =
      x.error ||
      (x.output && '关联 · ' + lastName(x.output)) ||
      (x.next ? '下次 ' + short(x.next) : scheduleText(x.schedule || ''))
    return (
      '<article class="plan ' +
      (problem ? 'problem' : running ? 'running' : '') +
      '">' +
      control(
        'detail',
        attrs(x),
        '<span class="identity"><b>' +
          esc(x.name) +
          '</b><small>' +
          esc(providers[x.source] + ' · ' + x.state + (x.ack ? ' · 已查看' : '')) +
          '</small></span><span class="result">' +
          tag(result, problem ? 'warn' : running ? 'live' : last?.conclusion === 'success' ? 'good' : '') +
          '<small>' +
          esc(last && !x.error ? short(last.created_at) : '') +
          '</small></span><span class="timing">' +
          esc(hint) +
          '<small>' +
          esc(x.checked ? '上次核对 ' + short(x.checked) : '') +
          '</small></span>' +
          ico('more', 16),
        'planInfo',
      ) +
      resumePlan(x, x.state) +
      control('sync', x.id, ico('refresh', 16), 'mini', '查询 ' + x.name) +
      '</article>'
    )
  }
  const bad = plans.filter(issue),
    others = plans
      .filter((x) => !issue(x))
      .sort((a, b) => Number(b.last?.status === 'in_progress') - Number(a.last?.status === 'in_progress'))
  return (
    bar +
    (bad.length ? head('需要留意') + bad.map(planRow).join('') : '') +
    (others.length
      ? head('运行概览') +
        '<div class="planHead"><span>计划与开关</span><span>最近一次运行</span><span>计划说明与查询时间</span></div>' +
        others.map(planRow).join('')
      : '')
  )
}
function settings(data) {
  managerText =
    '请读取本机管理说明「' +
    data.manager +
    '」，使用 --data 指定工作区「' +
    data.directory +
    '」。先核对工作区，只在 LocalDesk 内完成以下任务：'
  return (
    '<div class="preferences"><div>' +
    head('当前工作区') +
    panel(
      '<b>LocalDesk ' +
        esc(identity.version) +
        ' · ' +
        esc(identity.label) +
        '</b>' +
        p(data.directory) +
        p(location.origin + ' · 实例 ' + identity.instance.slice(0, 8) + ' · 构建 ' + identity.build),
    ) +
    head('对话来源') +
    sourcesPanel() +
    details(
      '对话索引与排除目录',
      p('排除目录下的对话和关联文件。单独保存的记录仍会保留。') +
        historyData.excluded.map((x) => p(x) + btn('allowFolder', '移出排除列表', x)).join('') +
        actions(btn('hideFolder', '排除目录'), btn('purge', '重建索引')),
    ) +
    head('已连接的目录', btn('new', '添加目录', 'roots')) +
    p('只读取授权范围内的工具说明或文件名。选择目录可以改位置或取消授权。') +
    (data.roots.length
      ? list(
          data.roots.map((r) =>
            line(
              'detail',
              'roots|' + r.id,
              r.name,
              r.path,
              tag({ skills: '工具', plugins: '插件', files: '位置', results: '成果' }[r.kind]),
            ),
          ),
        )
      : p('还未授权目录')) +
    '</div><div>' +
    head('本机数据') +
    panel(
      '<b>备份与恢复</b>' +
        p('保存记录和文件位置，不包含原文件。') +
        actions(btn('backup', '立即备份'), btn('copies', '恢复备份')) +
        details('数据位置', p(data.directory)),
    ) +
    head('更多选项') +
    panel(
      details(
        '让本机助手管理工作台',
        p('指令包含本机路径。只交给你信任的助手。') +
          (historyData.desktop ? launchButton('manager') : '') +
          btn('manager', '复制管理指令'),
      ) +
        details(
          '自动化数据来源',
          p(
            data.github
              ? '已找到 GitHub 命令行工具，查询时检查访问权限。'
              : '未找到 gh，无法查询 GitHub。',
          ) + p('Windows 与 WorkBuddy 在你选择或查询时读取。恢复计划前会核对开关并请求确认。'),
        ) +
        details(
          '最近修改',
          data.changes.map((c) => p(short(c.time) + ' · ' + c.action + ' · ' + c.target)).join(''),
        ),
    ) +
    '</div></div>'
  )
}
function toolbar() {
  const add = (what, name) => control('new', what, ico('plus', 16) + name, 'primary')
  return {
    home: '',
    flows: add('flows', '新建工作流'),
    files: btn('results', '从目录添加') + add('tasks', '写记录'),
    cards: btn('suggest', '查找本机工具') + add('cards', '添加工具'),

    plans:
      btn('schedules', '接入本机计划') +
      btn('new', '添加计划', 'plans') +
      (plans.length && !filter ? control('batch', '', ico('refresh', 16) + '查询全部', 'primary') : ''),
    settings: '',
  }[page]
}

let catalogStamp,
  catalog = [],
  identity,
  workMode = 'home',
  moreResults = false
function ranked(matches) {
  const renderItem = (m) => {
    if (m.kind === 'session') {
      const x = findSession(m.id)
      return x ? sessionRow(x, true) : ''
    }
    if (m.kind === 'file') {
      const f = workspaceFiles.find((f) => f.id === m.id && f.key === m.key)
      return f ? fileRow(f) : ''
    }
    const x = catalog.find((x) => x.id === m.id && x.section === m.kind)
    return x ? searchRow(x) : ''
  }
  const hits = matches
    .slice(0, moreResults ? matches.length : 32)
    .map(renderItem)
    .join('')
  return hits
    ? '<div class="results">' +
        hits +
        '</div>' +
        (matches.length > 32 && !moreResults
          ? btn('moreHits', '显示其余 ' + (matches.length - 32) + ' 项')
          : '')
    : empty(
        '没有匹配的工作',
        '试试文件名或两个关键词。',
        actions(btn('sources', '选择来源'), btn('suggest', '查找工具')),
      )
}
const workNav = () =>
  '<div class="modes">' +
  [
    ['home', '最近对话'],
    ['files', '文件'],
    ['records', '记录'],
    ['reviews', '经验'],
  ]
    .map(([k, n]) => btn('mode', n, k, workMode === k ? 'on' : ''))
    .join('') +
  '</div>'
function renderHeader(q, rows) {
  const count = rows.filter((x) => x.section === 'plans' && !x.archived && issue(x)).length
  const main = page === 'files' ? 'home' : page
  $('nav').innerHTML = Object.entries({ home: '工作', flows: '工作流', cards: '工具', plans: '自动化' })
    .map(([k, v]) =>
      control(
        'nav',
        k,
        ico(k, 17) +
          '<span>' +
          v +
          '</span>' +
          (k === 'plans' && count ? '<strong>' + count + '</strong>' : ''),
        k === main && !q ? 'active' : '',
        v,
      ),
    )
    .join('')
  $('#util').innerHTML = control(
    'nav',
    'settings',
    ico('settings', 17) + '<span>' + esc(identity.version) + ' · ' + esc(identity.label) + '</span>',
    'mini',
    '设置与当前工作区',
  )
  $('#origins').innerHTML = control(
    'sources',
    '',
    ico('layers', 17) + '<span>来源</span>',
    'mini',
    '管理对话来源',
  )
  $('#reload').innerHTML = ico('refresh', 17)
  const fresh =
    !q &&
    page === 'home' &&
    !historyData.connected.length &&
    !rows.some((x) => x.section === 'tasks' && !x.archived)
  $('#start').innerHTML =
    (!fresh || historyData.available.length) && (page === 'home' || page === 'files' || q)
      ? control('pickStart', '', ico('file', 16) + '从文件开始', 'primary')
      : ''
  document.body.dataset.page = q ? 'search' : main
  $('h1').textContent = q ? '搜索结果' : main === 'home' ? '工作' : navNames[page]
  $('#commands').innerHTML = q
    ? '<small>↑ ↓ 选择　↵ 打开　Shift ↵ 交接对话　Esc 返回</small>'
    : fresh
      ? ''
      : main === 'home'
        ? workNav() +
          '<div class="minor">' +
          btn('new', '写记录', 'tasks', 'quiet') +
          btn('results', '从目录添加', '', 'quiet') +
          '</div>'
        : toolbar()
}
async function render(force = false) {
  const ticket = ++seq,
    q = val('search'),
    el = $('#content')
  highlight = -1
  el.setAttribute('aria-busy', 'true')
  el.inert = true
  try {
    if (!identity?.label) {
      const r = await fetch('/health')
      const x = await r.json()
      identity = x
      const info = await api('settings')
      identity = { ...x, label: info.directory.split(/[\\/]/).pop(), ...info }
      document.title = 'LocalDesk ' + x.version + ' · ' + identity.label
    }
    if (!q || !historyData || force) {
      const data = await api('library', { force })
      if (ticket !== seq) return
      historyData = data.history
      catalog = data.items
      catalogStamp = data.stamp
      workspaceFiles = workFiles()
      loadedAt = Date.now()
      if (!dialog.open) base = data.base
      $('#warnings').textContent = [
        ...(page === 'settings' || page === 'cards' ? data.issues : []),
        ...historyData.issues,
      ].join(' · ')
    }
    let html
    if (q) {
      const res = await api('find', { q })
      if (ticket !== seq) return
      if (res.stamp !== catalogStamp || res.base !== base) {
        if (dialog.open) return notice('记录已变化，关闭后请刷新。')
        historyData = null
        return render()
      }
      html = ranked(res.matches)
    } else if (page === 'settings') {
      const state = await api('settings')
      if (ticket !== seq) return
      html = settings(state)
    } else if (page === 'home') html = home(catalog)
    else if (page === 'files') html = documents(catalog.filter((x) => x.section === 'tasks'))
    else if (page === 'flows') html = flowPage()
    else if (page === 'cards')
      html = toolsPage(catalog.filter((x) => ['cards', 'found'].includes(x.section)))
    else html = monitor(catalog.filter((x) => x.section === 'plans'))
    if (ticket !== seq) return
    renderHeader(q, catalog)
    el.innerHTML = html
    if (q && el.querySelector('.hit')) {
      highlight = 0
      el.querySelector('.hit').classList.add('focus')
    }
    el.dataset.query = q
  } catch (e) {
    if (ticket === seq)
      el.innerHTML = panel(p(e.message) + actions(btn('reload', '重试'), btn('copies', '从备份恢复')))
  } finally {
    if (ticket === seq) {
      el.inert = false
      el.removeAttribute('aria-busy')
    }
  }
}

function usable(e) {
  return !e.blocked && ['手工指令', '网址 · 未联网核验', '文件可读'].includes(e.availability)
}
function cardDialog(x, id) {
  const ok = x.archived ? [] : x.entries.filter(usable)
  const selected =
    ok.find((e) => e.id === id) ||
    ok.find((e) => e.id === x.preferred) ||
    ok.find((e) => e.prompt && !e.url) ||
    ok[0]
  const canOpen = (e) =>
    e.url ||
    (e.availability === '文件可读' && /\.(txt|md|pdf|docx|xlsx|pptx|jpg|jpeg|png|webp|csv)$/i.test(e.path))
  const metadata =
    p(x.aliases.join(' · ')) +
    p(x.requires.length ? '依赖 ' + x.requires.map(cardName).join('、') : '') +
    p(x.related.length ? '相关工具 ' + x.related.map(cardName).join('、') : '') +
    p(x.links.length ? '被引用于 ' + x.links.join('、') : '')
  const manage = x.entries
    .map(
      (e) =>
        '<div class="config"><div><b>' +
        esc(e.host) +
        '</b>' +
        p(e.blocked ? '已停用' : e.availability) +
        p(e.url || e.path || e.legacyPath) +
        (e.legacy
          ? details('原登记信息', p(e.legacy.status + ' · ' + e.legacy.checkedOn) + p(e.legacy.ref))
          : '') +
        '</div>' +
        btn('entry', '修改', e.id) +
        '</div>',
    )
    .join('')
  let body = p(x.summary)
  if (selected) {
    const e = selected
    body +=
      (ok.length > 1
        ? '<div class="switch">' +
          ok.map((j) => btn('switchHost', j.host, j.id, e.id === j.id ? 'selected' : '')).join('') +
          '</div>'
        : tag(e.host)) +
      (e.prompt ? '<blockquote>' + esc(e.prompt) + '</blockquote>' : '') +
      actions(
        e.prompt ? launchButton(x.id + '|' + e.id, canDraft(e.host) ? '准备 Codex 草稿' : '准备任务') : '',
        e.prompt ? btn('copy', '复制指令', e.id) : '',
        btn('entry', '修改指令', e.id),
        canOpen(e) ? btn('open', e.url ? '打开网页' : '打开说明', e.id) : '',
        btn('record', '记录工作', e.id),
      )
  } else
    body += p(
      x.archived
        ? '已归档。恢复后可继续使用。'
        : x.entries.length
          ? '没有可用入口。可以检查文件位置和启用状态。'
          : '添加一个网址或常用指令即可开始。',
    )
  const controls =
    h('入口管理') +
    manage +
    actions(btn('entry', '添加入口'), btn('archive', x.archived ? '恢复' : '归档')) +
    metadata +
    p('文件可读不代表原工具已启用或执行成功。')
  body +=
    actions(
      btn('favorite', x.favorite ? '取消收藏' : '收藏到首页', '', 'quiet'),
      btn('edit', '编辑名称与别名', '', 'quiet'),
    ) +
    (ok.length && !x.entries.some((e) => !e.blocked && !usable(e) && e.availability !== '原系统专用')
      ? details('管理入口与关联', controls)
      : controls)
  show(x.name, body)
}
async function quick(a, id) {
  const [key, index] = id.split('|')
  if (['file', 'externalTask', 'visit'].includes(a)) {
    const r = await api('open', {
      section: a === 'visit' ? 'cards' : 'tasks',
      view: a === 'file',
      id: key,
      index,
      entry: index,
      base,
    })
    if ('text' in r) return textView(r, 'task|' + key + '|' + index, 'externalTask', id)
    return notice(r.message)
  }
  if (a === 'fixFile') {
    choices = await api('choices')
    const r = await api('detail', { id: key, section: 'tasks' })
    if (r.base !== base) throw Error('记录有变化，请刷新')
    current = r.item
    return click('replace', index)
  }
  if (a === 'clip') {
    const r = await api('detail', { section: 'cards', id: key })
    if (base !== r.base) throw Error('工具已变更，请刷新后再复制')
    const e = r.item.entries.find((e) => e.id === index)
    if (r.item.archived || !e || !usable(e) || !e.prompt) throw Error('入口已变化，请先检查工具设置')
    await copyEntry(key, e)
  }
}
async function copyEntry(key, e) {
  await navigator.clipboard.writeText(e.prompt)
  try {
    const r = await api('copied', { id: key, entry: e.id, base })
    base = r.base
    if (dialog.open) current.preferred = e.id
    await render()
  } catch {
    return notice('已复制，最近使用记录未更新。')
  }
  notice('已复制。请在 ' + (e.host === 'LocalDesk' ? '可信的本机助手' : e.host) + ' 中粘贴使用。')
}

const cardOptions = () => [['', '无'], ...choices.cards.map((c) => [c.id, c.name])]
const cardName = (id) => choices.cards.find((x) => x.id === id)?.name || id
const check = (id, label, on) =>
  '<label><input type="checkbox" id="' + id + '" ' + (on ? 'checked' : '') + '> ' + esc(label) + '</label>'
function form(type, x = {}) {
  section = type
  current = x
  let body = input('name', '名称', x.name)
  if (type === 'cards') {
    body +=
      input('summary', '用途', x.summary, true) +
      input('aliases', '别名，用逗号分隔', (x.aliases || []).join('，')) +
      check('favorite', '收藏到首页', x.favorite)
    if (!x.id)
      body +=
        input('host', '在哪个工具用（可选）') +
        input('prompt', '常用指令（可选）', '', true) +
        input('url', '工具网址（可选）')
    body +=
      '<details><summary>必需依赖</summary>' +
      choices.cards
        .filter((c) => c.id !== x.id)
        .map((c) => check('dep-' + c.id, c.name, x.requires?.includes(c.id)))
        .join('') +
      '</details>'
  }
  if (type === 'roots')
    body =
      input('name', '显示名称', x.name) +
      select(
        'kind',
        '目录用途',
        [
          ['skills', '工具说明'],
          ['plugins', '插件 · 清单目录'],
          ['files', '文件 · 仅绑定位置'],
          ['results', '成果 · 查看本层文档和图片'],
        ],
        x.kind,
      ) +
      input('path', '本地目录完整路径', x.path) +
      actions(btn('browse', '选择本机目录')) +
      p('成果目录只读取本层文件名和修改时间。修改目录会改变入口位置。')
  if (type === 'tasks') {
    const chosen = x.entries || []
    body +=
      input('files', '文件完整路径或网址，每行一个', (x.files || []).join('\n'), true) +
      actions(btn('chooseFile', '从最近文件选择')) +
      '<div id="filelist"></div>' +
      input('note', '备注', x.note, true) +
      check('done', '标为已完成', x.done) +
      '<details id="reviewFields"' +
      (x.keep || x.improve || x.review ? ' open' : '') +
      '><summary>项目复盘</summary>' +
      select(
        'reviewFlow',
        '关联工作流',
        [
          ['', '独立项目'],
          ...catalog
            .filter((f) => f.section === 'flows' && (!f.archived || x.flow === f.id))
            .map((f) => [f.id, f.name]),
        ],
        x.flow,
      ) +
      input('keep', '值得保留的做法', x.keep, true) +
      input('improve', '遇到的问题与下次改进', x.improve, true) +
      p('标为完成后，下次启动同一工作流可带上这两项。') +
      '</details>' +
      details(
        '关联工具与使用的指令',
        select('card', '工具', cardOptions(), x.card) +
          input('prompt', '使用的指令', x.prompt, true) +
          details(
            '使用的应用（可多选）',
            choices.cards
              .flatMap((c) =>
                c.entries.map((e) => check('use-' + e.id, c.name + ' / ' + e.host, chosen.includes(e.id))),
              )
              .join(''),
          ),
      )
  }
  if (type === 'flows')
    body +=
      input('summary', '用途', x.summary, true) +
      p('每行一步。可在步骤后加 | 和工具名称，多个工具用逗号分开。') +
      input(
        'steps',
        '步骤',
        (x.steps || [])
          .map((s) => s.name + (s.uses.length ? ' | ' + s.uses.map(cardName).join('，') : ''))
          .join('\n'),
        true,
      ) +
      (x.steps || [])
        .map((step, i) =>
          details(
            '步骤说明 · ' + step.name,
            input('purpose' + i, '用途', step.purpose) +
              input('input' + i, '材料', step.input) +
              input('output' + i, '产出', step.output) +
              input('implementation' + i, '操作说明', step.implementation, true),
          ),
        )
        .join('')
  if (type === 'plans')
    body +=
      select(
        'source',
        '来源',
        [
          ['manual', '手工记录'],
          ['github', 'GitHub Actions'],
          ['windows', 'Windows 任务计划程序'],
          ['workbuddy', 'WorkBuddy 本机记录'],
        ],
        x.source,
      ) +
      input('target', 'Windows 完整任务路径或 WorkBuddy 任务 ID', x.target) +
      input('url', '原平台地址，GitHub 请填写工作流页面', x.url) +
      input('schedule', '计划说明', x.schedule) +
      input('note', '备注', x.note, true) +
      select('card', '关联工具', cardOptions(), x.card)
  show(
    x.review ? '项目复盘' : (x.id ? '修改' : '添加') + names[type],
    body +
      actions(
        btn('save', '保存', '', 'primary'),
        type === 'roots' && x.id ? btn('detach', '取消目录授权') : '',
      ),
  )
  if (type === 'plans') {
    const update = () => {
      const local = ['windows', 'workbuddy'].includes(val('source'))
      $('#target').parentElement.hidden = !local
      $('#url').parentElement.hidden = local
    }
    $('#source').onchange = update
    update()
  }
}
function payload() {
  const b = { name: val('name'), id: current.id }
  if (section === 'roots') return { ...b, kind: val('kind'), path: val('path') }
  if (section === 'cards')
    return {
      ...b,
      ...(!current.id ? { host: val('host'), prompt: val('prompt'), url: val('url') } : {}),
      summary: val('summary'),
      favorite: $('#favorite').checked,
      aliases: val('aliases'),
      requires: choices.cards
        .filter((c) => document.getElementById('dep-' + c.id)?.checked)
        .map((c) => c.id),
    }
  if (section === 'tasks')
    return {
      ...b,
      card: val('card'),
      prompt: val('prompt'),
      note: val('note'),
      files: val('files').split('\n'),
      flow: val('reviewFlow'),
      keep: val('keep'),
      improve: val('improve'),
      done: $('#done').checked,
      entries: choices.cards.flatMap((c) =>
        c.entries.filter((e) => document.getElementById('use-' + e.id).checked).map((e) => e.id),
      ),
    }
  if (section === 'plans')
    return {
      ...b,
      card: val('card'),
      source: val('source'),
      target: val('target'),
      url: val('url'),
      schedule: val('schedule'),
      note: val('note'),
    }
  return {
    ...b,
    summary: val('summary'),
    steps: val('steps')
      .split('\n')
      .filter(Boolean)
      .map((line, pos) => {
        const [name, refs = '', ...extra] = line.split('|')
        if (extra.length) throw Error('同一步骤只能使用一个 | 分隔符')
        const uses = refs
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((name) => {
            const matches = choices.cards.filter((c) => c.name === name || c.id === name)
            if (matches.length !== 1) throw Error('请核对工具名称 ' + name)
            return matches[0].id
          })
        const rows = current.steps || []
        let index = rows.findIndex((s) => s.name === name.trim())
        if (
          index < 0 &&
          rows[pos] &&
          rows.length === val('steps').split('\n').filter(Boolean).length &&
          !val('steps')
            .split('\n')
            .some((s) => s.split('|')[0].trim() === rows[pos].name)
        )
          index = pos
        const step = { name, uses }
        if (index >= 0)
          for (const key of ['purpose', 'input', 'output', 'implementation']) step[key] = val(key + index)
        return step
      }),
  }
}
async function detail(type, key) {
  const r = await api('detail', { section: type, id: key })
  section = type
  current = r.item
  base = r.base
  const x = current
  if (type === 'roots') return form(type, x)
  let body = p(x.summary)
  if (type === 'found') {
    const proposal =
      x.kind === 'skill' && /^[a-z0-9_.-]+$/i.test(x.name)
        ? '请使用 ' + x.name + ' 帮我完成以下任务：'
        : ''
    body +=
      tag(x.host) +
      input('prompt', '任务说明', proposal, true) +
      actions(
        launchButton('found', '准备任务'),
        btn('plainCopy', '复制指令'),
        btn('register', '添加到工具'),
      ) +
      details(
        '保存到已有工具',
        select('card', '选择工具', [['', '创建新工具'], ...cardOptions().slice(1)]),
      ) +
      details('发现位置', p(x.path) + p('仅发现文件，尚未确认启用状态。'))
    return show(x.name, body)
  }
  const editing = actions(btn('edit', '编辑'), btn('archive', x.archived ? '恢复归档' : '归档'))
  if (type === 'cards') return cardDialog(x)
  if (type === 'tasks') {
    body +=
      (!x.archived ? actions(launchButton('task|' + x.id, '继续处理')) : '') +
      tag(x.done ? '手工标记完成' : '手工记录') +
      p(stamp(x.updated)) +
      (x.card ? actions(btn('linked', cardName(x.card), x.card)) : '') +
      p(
        choices.cards
          .flatMap((c) =>
            c.entries.filter((e) => x.entries.includes(e.id)).map((e) => c.name + ' / ' + e.host),
          )
          .join('、'),
      ) +
      p(x.note) +
      lesson(x) +
      p(x.prompt) +
      (x.prompt ? actions(btn('copy', '重用指令', '', 'primary')) : '') +
      h('成果') +
      (x.files.length
        ? x.files
            .map((file, i) =>
              panel(
                tag(x.status[i]) +
                  p(file) +
                  (['文件存在', '网址 · 未联网核验'].includes(x.status[i])
                    ? btn('open', '打开', i)
                    : btn('replace', '重新绑定', i)),
              ),
            )
            .join('')
        : p('尚未关联文件或网页')) +
      '<details><summary>任务历史</summary>' +
      p('创建于 ' + stamp(x.created)) +
      (x.history || [])
        .slice()
        .reverse()
        .map((e) =>
          p(
            stamp(e.time) +
              ' · 更新' +
              e.fields.join('、') +
              (e.previous?.length ? '，原位置 ' + e.previous.join('、') : ''),
          ),
        )
        .join('') +
      '</details>'
  }
  if (type === 'flows') {
    body +=
      (!x.archived ? actions(btn('chooseFlow', '查看整套流程', x.id, 'primary')) : '') +
      x.steps
        .map(
          (s, i) =>
            h(i + 1 + ' · ' + s.name) +
            p(s.purpose) +
            p(s.output) +
            actions(...s.uses.map((k) => (x.paused ? tag(cardName(k)) : btn('linked', cardName(k), k)))),
        )
        .join('')
  }
  if (type === 'plans') {
    const o = x.observation,
      latest = o.recent ? o.runs[0] : null
    const manual = x.source === 'manual'
    const receipt =
      latest && x.source === 'workbuddy' && connected('workbuddy')
        ? (await api('planResult', { id: key, base, runKey: x.runKey })).receipt
        : null
    const title = o.error
      ? '本次查询失败'
      : manual
        ? '仅备忘，未接入监控'
        : latest
          ? runLabel(latest)
          : o.checked
            ? '没有运行记录'
            : '尚未查询'
    const action = {
      windows: '在 Windows 任务计划程序中查看历史和返回码。',
      workbuddy: '在 WorkBuddy 的「自动化」中打开该任务，查看执行记录。',
      github: '点击运行编号，查看 GitHub 上的完整日志。',
    }[x.source]
    const reason =
      latest?.event === 'interrupted'
        ? '本次执行中断，记录没有说明具体原因。'
        : latest?.event === 'automation-recovery-failed'
          ? 'WorkBuddy 未能恢复任务。'
          : ''
    body +=
      tag(providers[x.source]) +
      (!manual ? ' ' + tag(o.state) : '') +
      '<div class="runSummary ' +
      (issue({ last: latest, error: o.error }) ? 'problem' : '') +
      '"><strong>' +
      esc(title) +
      '</strong>' +
      p(o.error || reason || (!manual && latest ? stamp(latest.created_at) : '')) +
      (receipt
        ? p(
            (receipt.state === 'delivered' ? 'WorkBuddy 标记为已交付' : 'WorkBuddy 标记为部分交付') +
              '，实际业务结果待核实。',
          ) + (findSession(receipt.id) ? btn('showSession', '查看相关工作', receipt.id) : '')
        : '') +
      p(!manual ? action : '编辑来源即可关联已有计划。') +
      '</div>' +
      p(o.error ? '尝试时间 ' + stamp(x.attempt) : '') +
      p(o.checked ? '上次核对 ' + stamp(o.checked) + (o.error ? ' · 当时' + o.previous : '') : '') +
      p(o.next && !o.error ? '预计下次运行 ' + stamp(o.next) : '') +
      actions(
        resumePlan(x, o.state) +
          (x.source === 'github' && x.runKey && !x.archived
            ? btn('artifacts', '读取 GitHub 成果', '', 'primary')
            : ''),
        !manual && !x.archived
          ? btn('refresh', '查询最新状态', '', x.source === 'github' ? '' : 'primary')
          : '',
        x.url ? btn('open', '打开原平台') : '',
      ) +
      '<div id="outputs"></div>' +
      (x.runKey
        ? actions(
            issue({ last: latest })
              ? btn(x.ack ? 'undoAck' : 'ack', x.ack ? '恢复提醒' : '本次已看过')
              : '',
            x.output
              ? btn(
                  'openOutput',
                  x.outputStatus === '文件存在' ? '打开 ' + lastName(x.output) : '文件失效',
                ) + btn('unlinkOutput', '解除关联')
              : '',
            btn('linkOutput', x.output ? '更换文件' : '关联本次成果'),
          )
        : '') +
      (o.runs.length
        ? h(o.error ? '上次保留的记录' : '运行记录') +
          p('显示原应用的结论，未核验业务成果。') +
          o.runs
            .map(
              (r, i) =>
                (i === o.recent ? h('更早留存的记录') : '') +
                '<div class="runRow">' +
                tag(
                  runLabel(r),
                  o.error ? '' : r.conclusion === 'success' ? 'good' : issue({ last: r }) ? 'warn' : '',
                ) +
                '<time>' +
                esc(stamp(r.created_at)) +
                '</time>' +
                esc(
                  {
                    interrupted: '中断',
                    schedule: '定时',
                    push: '代码推送',
                    pull_request: '合并请求',
                    'automation-recovery-failed': '任务恢复失败',
                  }[r.event] || r.event,
                ) +
                (r.html_url
                  ? '<a target="_blank" rel="noreferrer" href="' +
                    esc(r.html_url) +
                    '">运行 #' +
                    esc(r.id) +
                    '</a>'
                  : '') +
                '</div>',
            )
            .join('')
        : '') +
      p(scheduleText(x.schedule)) +
      p(x.note) +
      p(x.card ? cardName(x.card) : '') +
      details(
        '来源与原登记',
        p(x.url || x.target) + p(x.legacyState ? x.host + ' · ' + x.legacyState + ' · ' + x.observed : ''),
      )
  }
  show(x.name, body + editing)
}
async function save(op, data, follow) {
  const r = await api(op, { ...data, base })
  dialog.close()
  await render()
  if (follow) {
    choices = await api('choices')
    await detail(follow, follow === section && current.id ? current.id : r.id)
  }
  notice(
    r.changed === false
      ? '内容未变化，未重复写入'
      : op === 'refresh'
        ? '查询已结束，请查看来源状态'
        : '已保存',
  )
}

let startFile = '',
  recentAnswer = null,
  dropped = null
const lastName = (s) => s.split(/[\\/]/).pop()
const destinationKey = () => 'destination:' + identity.instance
const destinationOptions = () => [
  ...(historyData.desktop ? [['codex', 'Codex · 打开草稿']] : []),
  ['workbuddy', 'WorkBuddy · 交接单'],
  ['dsh', 'DeepSeek Harness · 交接单'],
  ['other', '其他应用 · 交接单'],
]
async function compose(id, answer = null) {
  const [key, index, taskFile] = id.split('|'),
    x = findSession(key)
  let title = '',
    folder = '',
    goal = '',
    files = [],
    origin = '',
    context = [],
    entry = ''
  if (x) {
    title = x.name
    folder = x.folder
    origin = apps[x.host] + ' · ' + stamp(x.time)
    files = x.files.filter(validFile)
    if (index && !files.some((f) => f.key === index)) throw Error('关联已变化，请刷新。')
    if (answer) {
      const snippet = answer.body.slice(0, 850)
      context.push(
        '上次答复 · ' +
          stamp(answer.time) +
          '\n' +
          snippet +
          (snippet.length < answer.body.length ? '…（节选）' : ''),
      )
      files = [...answer.files, ...files.filter((f) => !answer.files.some((a) => a.key === f.key))]
    }
    if (x.note) context.push('进度：' + x.note)
    if (x.decision) context.push('已决定：' + x.decision)
    goal = x.next || ''
  } else if (key === 'flow') {
    goal = await flowBody(index)
  } else if (key === 'task') {
    const r = await api('detail', { id: index, section: 'tasks' })
    if (r.base !== base) throw Error('记录已变化，请刷新。')
    title = r.item.name
    origin = 'LocalDesk · ' + stamp(r.item.updated)
    if (r.item.keep) context.push('值得保留：' + r.item.keep)
    if (r.item.improve) context.push('下次改进：' + r.item.improve)
    if (r.item.note) context.push('备注：' + r.item.note.slice(0, 950))
    goal = r.item.prompt || ''
    files = r.item.files.flatMap((path, i) =>
      r.item.status[i] === '文件存在' ? [{ path, key: String(i) }] : [],
    )
  } else if (key === 'found') {
    goal = val('prompt')
    if (section === 'found' && current?.host && current?.kind) {
      entry = current.host.replace(/ 插件$/, '')
      origin = current.name
    }
  } else if (key === 'manager') goal = managerText
  else if (key === 'drop') {
    title = dropped.name
    context.push('拖入文本' + (dropped.cut ? '（仅节选）' : '') + '\n' + dropped.text)
    origin = '本机文件'
  } else if (key === 'local') {
    files = [{ path: startFile, key: 'local' }]
    title = lastName(startFile)
    origin = '本机文件'
  } else if (key) {
    const r = await api('detail', { id: key, section: 'cards' })
    const e = r.item.entries.find((e) => e.id === index)
    if (base !== r.base || r.item.archived || !e || !usable(e) || !e.prompt) throw Error('工具入口已变化')
    goal = e.prompt
    entry = e.host
    origin = r.item.name
  }

  let target = destinationOptions().some(([k]) => k === localStorage.getItem(destinationKey()))
    ? localStorage.getItem(destinationKey())
    : destinationOptions()[0][0]
  if (entry) {
    const matched = Object.keys(apps).find((k) => apps[k].toLowerCase() === entry.toLowerCase())
    if (canDraft(entry)) target = 'codex'
    else if (matched && destinationOptions().some(([k]) => k === matched)) target = matched
  }
  const chosen = taskFile ?? (x && index ? index : files.length === 1 ? files[0].key : '')
  const opts = files.length
    ? select(
        'material',
        '材料',
        [['', '不带文件'], ...files.map((f) => [f.key, lastName(f.path) + ' · ' + f.path])],
        chosen,
      )
    : ''
  const suggest = key === 'local' || key === 'drop' || x || key === 'task'
  show(
    key === 'flow' ? '整套工作流' : '继续工作',
    (title ? '<b>' + esc(title) + '</b>' + p(origin) : '') +
      (key === 'local' ? actions(btn('rememberFile', '保存到我的文件', '', 'quiet')) : '') +
      select('targetApp', '交给', destinationOptions(), target) +
      opts +
      (suggest ? '<div id="recommend"></div>' : '') +
      input('draftText', key === 'flow' ? '任务与步骤' : '下一步', goal, true) +
      (folder
        ? check('useFolder', '使用原工作目录 · ' + folder, x?.host === 'codex' && target === 'codex')
        : '') +
      (context.length ? input('handoffContext', '工作进展', context.join('\n'), true) : '') +
      '<details><summary>核对交接内容</summary><pre id="preview"></pre></details><p id="hint"></p><div id="sendBar"></div>',
  )
  const update = () => {
    const file = files.find((f) => $('#material') && f.key === val('material'))
    const dest = val('targetApp'),
      native = dest === 'codex'
    if ($('#useFolder')) $('#useFolder').parentElement.hidden = !native
    const prompt = [
      val('draftText'),
      title ? '相关工作：' + title : '',
      $('#handoffContext') ? val('handoffContext') : '',
      file ? '本机文件：' + file.path : '',
      origin ? '来源：' + origin : '',
    ]
      .filter(Boolean)
      .join('\n\n')
    $('#preview').textContent = prompt
    $('#preview').dataset.folder = native && $('#useFolder')?.checked ? folder : ''
    $('#preview').dataset.file = file?.path || ''
    const lengthy = encodeURIComponent(prompt).length > 7300
    $('#hint').textContent = lengthy
      ? '文字过长，请缩短或保存交接单。'
      : native
        ? '仅预填，不发送。可能替换 Codex 尚未发送的草稿。'
        : '保存到本机工作区，内容以预览为准。请自行交给目标应用。'
    $('#sendBar').innerHTML = actions(
      native && !lengthy ? btn('sendDraft', '打开 Codex 草稿', '', 'primary') : '',
      btn('download', '保存交接单', '', native && !lengthy ? '' : 'primary'),
      btn('copyDraft', '复制'),
    )
  }
  const recommend = () => {
    if (!$('#recommend')) return
    const f = files.find((f) => $('#material') && f.key === val('material'))
    if (!f && key !== 'drop') {
      $('#recommend').innerHTML = ''
      return
    }
    const ext = (f?.path || title).split('.').pop().toLowerCase()
    const pattern = {
      docx: /word|docx|文档/i,
      md: /markdown|润色|写作/i,
      txt: /文本|润色|写作/i,
      pptx: /ppt|幻灯|演示/i,
      xlsx: /表格|excel/i,
      csv: /数据|表格/i,
      pdf: /pdf/i,
    }[ext]
    const cards = pattern
      ? catalog.filter((c) => c.section === 'cards' && c.quick?.action === 'clip' && pattern.test(c.name))
      : []
    $('#recommend').innerHTML = actions(
      ...cards.slice(0, 3).map((c) => btn('usePrompt', c.name, c.id + '|' + c.quick.id, 'quiet')),
      btn('taskIdea', '提取要点', '', 'quiet'),
    )
  }
  for (const field of document.querySelectorAll('#detail textarea,#detail select,#detail input'))
    field.addEventListener(field.tagName === 'SELECT' ? 'change' : 'input', update)
  $('#material')?.addEventListener('change', recommend)
  recommend()
  update()
  if (key === 'flow') $('#draftText').rows = 12
  $('#draftText').focus()
}

function textView(r, context, action, id) {
  return show(
    r.name,
    p(r.path) +
      actions(launchButton(context, '继续处理'), btn(action, '用默认应用打开', id)) +
      (r.text ? '<pre class="reading">' + esc(r.text) + '</pre>' : p('没有可预览的 UTF-8 文本。')) +
      (r.truncated ? p('仅显示开头部分。') : ''),
  )
}
async function handleWork(a, id) {
  if (a === 'compose') return compose(id)
  if (a === 'sources') return show('对话来源', sourcesPanel())
  if (a === 'connectHistory' || a === 'disconnect') {
    await api('history', { base, host: id, value: a === 'connectHistory' })
    selectedId = ''
    loadedAt = 0
    filter = ''
    dialog.close()
    await render(true)
    return notice(
      a === 'disconnect'
        ? '已断开。原应用中的内容保持不变。'
        : '已连接 ' + (id === 'both' ? 'Codex 和 WorkBuddy' : apps[id]),
    )
  }
  if (a === 'copyTitle') {
    await navigator.clipboard.writeText(findSession(id).name)
    return notice('已复制对话标题')
  }
  if (a === 'pick' && !matchMedia('(max-width:900px)').matches) {
    selectedId = id
    document.querySelector('.chosen')?.classList.remove('chosen')
    Array.from(document.querySelectorAll('[data-a=pick]'))
      .find((b) => b.dataset.id === id)
      .parentElement.classList.add('chosen')
    $('.side').innerHTML = inspector(findSession(id))
    $('.side').scrollTop = 0
    return
  }
  if (a === 'pick' || a === 'showSession') return show('工作详情', inspector(findSession(id)))
  if (a === 'copyDraft' || a === 'sendDraft') {
    const prompt = $('#preview').textContent,
      folder = $('#preview').dataset.folder
    if (!val('draftText')) throw Error('请先写下要处理的事')
    if (a === 'copyDraft') {
      await navigator.clipboard.writeText(prompt)
      return notice('已复制草稿文字')
    }
    const r = await api('draft', { prompt, folder, file: $('#preview').dataset.file, base })
    localStorage.setItem(destinationKey(), 'codex')
    dialog.close()
    return notice(r.message)
  }
  const [item, key] = id.split('|')
  if (a === 'artifact') {
    const file = findSession(item)?.files.find((f) => f.key === key)
    if (file && /\.(txt|md)$/i.test(file.name)) {
      const r = await api('readText', { id: item, key, base })
      return textView(r, id, 'externalFile', id)
    }
  }
  let r = await api(a === 'externalFile' ? 'artifact' : a, { id: item, key, base })
  if (r.confirmStart) {
    if (!confirm('WorkBuddy 有已到时间的自动化，打开应用可能补跑并对外发送。确认仍要打开吗？')) return
    r = await api('resume', { id: item, base, allowStart: true })
  }
  notice(r.message)
}

async function flowBody(id) {
  const r = await api('playbook', {
    id,
    base,
    goal: $('#goal') ? val('goal') : '',
    reuse: $('#reuse')?.checked ?? true,
    review: $('#writeReview')?.checked ?? false,
  })
  return r.body
}
async function click(a, id) {
  if (a === 'jump')
    return document.querySelectorAll('.routeSteps li')[Number(id)].scrollIntoView({ block: 'center' })
  if (a === 'chooseFlow') {
    if (id === flowId && page === 'flows' && !val('search') && !dialog.open) return
    dialog.close()
    flowId = id
    if (page === 'flows' && !val('search')) {
      $('#content').innerHTML = flowPage()
      window.scrollTo(0, 0)
      $('.flowRail .selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      return
    }
    return click('nav', 'flows')
  }
  if (a === 'runFlow') {
    const prompt = await flowBody(id)
    if (encodeURIComponent(prompt).length > 7300) return compose('flow|' + id)
    const r = await api('draft', { base, prompt })
    return notice(r.message)
  }
  if (a === 'review') {
    choices = await api('choices')
    return form('tasks', {
      review: true,
      done: true,
      flow: id,
      name: ($('#goal') && val('goal')) || flows().find((x) => x.id === id)?.name || '',
    })
  }
  if (a === 'reviewSession') {
    const x = findSession(id)
    choices = await api('choices')
    return form('tasks', {
      review: true,
      done: true,
      name: x.name,
      note: [x.note, x.decision].filter(Boolean).join('\n'),
      files: x.files
        .filter(validFile)
        .slice(0, 5)
        .map((f) => f.path),
    })
  }
  if (a === 'versions') {
    const x = catalog.find((x) => x.id === id && x.section === 'found')
    return show(
      x.name,
      p('选择要查看的版本。缓存中可能包含未启用的版本。') +
        list(x.versions.map((v) => line('detail', 'found|' + v.id, v.version, v.path))),
    )
  }
  if (a === 'readAnswer') {
    const answer = await api('answer', { base, id })
    recentAnswer = { id, ...answer }
    return show(
      '上次完成的答复',
      p(findSession(id).name + ' · ' + stamp(answer.time)) +
        actions(
          btn('answerDraft', '带上答复继续', id, 'primary'),
          historyData.desktop ? btn('resume', '回到原对话', id, 'quiet') : '',
        ) +
        answer.files
          .map((f, i) =>
            actions(ico('file', 16), esc(f.name), btn('answerFile', '关联到这项工作', i, 'quiet')),
          )
          .join('') +
        '<pre class="reading">' +
        esc(answer.body) +
        '</pre>' +
        p(answer.truncated ? '仅显示开头 5000 字' : ''),
    )
  }
  if (a === 'answerFile') {
    const { id: key, files } = recentAnswer
    selectedId = key
    await save('context', { id: key, add: files[id].path })
    if (findSession(key)) show('工作详情', inspector(findSession(key)))
    return
  }
  if (a === 'answerDraft' && recentAnswer?.id === id) return compose(id, recentAnswer)
  if (a === 'mode') {
    workMode = id
    page = id === 'home' ? 'home' : 'files'
    return click('filter', ['records', 'reviews'].includes(id) ? id : '')
  }
  if (a === 'moreHits') {
    moreResults = true
    return render()
  }
  if (a === 'rememberFile') {
    const r = await api('task', { name: lastName(startFile), files: [startFile], base })
    dialog.addEventListener(
      'close',
      () => {
        if (!dialog.open) render()
      },
      { once: true },
    )
    base = r.base
    notice(r.changed === false ? '已保存过这份文件。' : '已保存。可按文件名搜索，也可在「文件」中打开。')
    return
  }
  if (a === 'pickStart') {
    notice('请在系统窗口选择文件')
    const path = (await api('pickFile')).path
    notice('')
    if (path) {
      startFile = path
      return compose('local')
    }
    return
  }
  if (a === 'usePrompt' || a === 'taskIdea') {
    if (a === 'usePrompt') {
      const [key, i] = id.split('|')
      const r = await api('detail', { section: 'cards', id: key })
      const e = r.item.entries.find((x) => x.id === i)
      if (!e || !usable(e) || !e.prompt || r.item.archived || base !== r.base)
        throw Error('请刷新后重新选择')
      const target = Object.keys(apps).find((k) => e.host.toLowerCase().includes(k) || apps[k] === e.host)
      if (target && destinationOptions().some(([k]) => k === target)) $('#targetApp').value = target
      $('#draftText').value = e.prompt + '\n' + val('draftText')
    } else
      $('#draftText').value = '请只读查看所选材料，提取要点和未决问题，并注明出处。' + val('draftText')
    $('#draftText').dispatchEvent(new Event('input'))
    if (key === 'flow') $('#draftText').rows = 12
    $('#draftText').focus()
    return
  }
  if (a === 'download') {
    if (!val('draftText')) throw Error('请写下下一步')
    const target = val('targetApp')
    const r = await api('handoff', { base, target, body: $('#preview').textContent })
    localStorage.setItem(destinationKey(), target)
    return show(
      '交接单已保存',
      p('在目标应用中附上这个文件，核对后再发送。') +
        input('savedPath', '本机位置', r.path) +
        actions(btn('folderSaved', '打开文件夹', '', 'primary'), btn('copyPath', '复制路径')),
    )
  }
  if (a === 'copyPath') {
    await navigator.clipboard.writeText(val('savedPath'))
    return notice('已复制路径')
  }
  if (a === 'folderSaved') {
    const r = await api('handoffFolder', { base })
    return notice(r.message)
  }
  if (a === 'artifacts') {
    const target = $('#outputs')
    target.textContent = '正在核对运行和成果包…'
    try {
      const r = await api('artifacts', { base, id: current.id, runKey: current.runKey })
      target.innerHTML =
        (r.items.length
          ? h('本次运行的成果') +
            r.items
              .map((x) =>
                x.expired
                  ? p(x.name + ' · 已过期')
                  : '<a rel="noopener noreferrer" target="_blank" href="' +
                    esc(x.url) +
                    '">' +
                    esc(x.name) +
                    ' ↗</a>',
              )
              .join(' ')
          : p('GitHub 未返回本次运行的成果。')) +
        p(r.issue) +
        r.previews
          .map(
            (x) =>
              '<details open><summary>' +
              esc(x.name) +
              ' · 已核对摘要</summary><pre class="reading">' +
              esc(x.text) +
              '</pre></details>',
          )
          .join('')
      target.scrollIntoView({ block: 'start' })
    } catch (e) {
      target.textContent = e.message
    }
    return
  }
  if (a === 'progress') {
    const x = findSession(id)
    return show(
      '保存进度',
      p(x.name) +
        input('progress', '做到哪一步', x.note, true) +
        input('decision', '已做决定', x.decision) +
        input('nextTask', '下次继续', x.next) +
        actions(btn('updateContext', '保存', id, 'primary')),
    )
  }
  if (['updateContext', 'unlink', 'attach', 'unhide'].includes(a)) {
    const [item, key] = id.split('|')
    const data = { id: item }
    if (a === 'attach') {
      data.add = (await api('pickFile')).path
      if (!data.add) return
    }
    if (a === 'unlink') data.remove = key
    if (a === 'unhide') data.reset = true
    if (a === 'updateContext')
      Object.assign(data, { note: val('progress'), decision: val('decision'), next: val('nextTask') })
    selectedId = item
    const modal = dialog.open
    await save('context', data)
    if (modal && findSession(item)) return show('工作详情', inspector(findSession(item)))
    return
  }
  if (a === 'hideFolder' || a === 'allowFolder') {
    const path = id || (await api('browse')).path
    if (path) return save('exclude', { path, remove: a === 'allowFolder' })
    return
  }
  if (a === 'purge') {
    await api('purge')
    historyData = null
    workspaceFiles = []
    catalog = []
    $('#detail').replaceChildren()
    dialog.close()
    await render(true)
    return notice('已清除缓存并按当前授权重新读取。')
  }
  if (['ack', 'undoAck', 'linkOutput', 'unlinkOutput', 'openOutput'].includes(a)) {
    const data = { id: current.id, runKey: current.runKey }
    if (a === 'openOutput') return notice((await api('openOutput', { ...data, base })).message)
    if (a === 'linkOutput') {
      data.path = (await api('pickFile')).path
      if (!data.path) return
    }
    return save(
      a === 'ack' || a === 'undoAck' ? 'ack' : 'output',
      { ...data, undo: a === 'undoAck', remove: a === 'unlinkOutput' },
      'plans',
    )
  }

  if (
    [
      'resume',
      'folder',
      'artifact',
      'externalFile',
      'compose',
      'pick',
      'showSession',
      'sources',
      'connectHistory',
      'disconnect',
      'copyTitle',
      'sendDraft',
      'copyDraft',
    ].includes(a)
  )
    return handleWork(a, id)
  if (['clip', 'file', 'externalTask', 'visit', 'fixFile'].includes(a)) return quick(a, id)
  if (a === 'switchHost') return cardDialog(current, id)

  if (a === 'toFound') {
    page = 'cards'
    filter = 'found'
    return render()
  }

  if (a === 'editRow') {
    choices = await api('choices')
    const [type, key] = id.split('|')
    const r = await api('detail', { section: type, id: key })
    base = r.base
    return form(type, r.item)
  }
  if (a === 'inspect') {
    choices = await api('choices')
    return detail('plans', id)
  }
  if (a === 'enablePlan') {
    notice('正在核对原计划，请留意系统确认窗口。')
    const r = await api('enablePlan', { base, id })
    if (r.cancelled) return notice('已取消，计划未改变。')
    dialog.close()
    await render(true)
    return notice('原平台已确认启用。')
  }
  if (a === 'sync') {
    notice('正在核对运行状态…')
    const r = await api('refresh', { id, base })
    base = r.base
    await render()
    return notice(r.observation.error || '已更新运行状态')
  }

  if (a === 'close') return dialog.close()
  if (a === 'reload') {
    loadedAt = 0
    await render(true)
    if (!$('#content .panel [data-a=reload]')) return notice('已刷新本机索引。')
    return
  }
  if (a === 'nav' || a === 'filter') {
    if (a === 'nav') {
      page = id
      workMode = 'home'
    }
    if (page === 'files' && a === 'filter' && ['', 'records'].includes(id)) workMode = id || 'files'
    clearTimeout(timer)
    timer = null
    $('#status').textContent = ''
    filter = a === 'filter' ? id : ''
    $('#search').value = ''
    window.scrollTo(0, 0)
    return render()
  }
  if (a === 'manager') {
    await navigator.clipboard.writeText(managerText)
    return notice('已复制管理指令，请在本机助手中补充任务。')
  }
  if (a === 'batch') {
    const online = plans.filter((x) => x.source === 'github').length
    if (online && !confirm('将联网读取 ' + online + ' 个 GitHub 工作流，其余来源只在本机查询。继续？'))
      return
    let failed = 0
    const batch = [...plans]
    for (const [i, x] of batch.entries()) {
      notice('正在查询 ' + (i + 1) + ' / ' + batch.length + ' · ' + x.name)
      const r = await api('refresh', { id: x.id, base })
      base = r.base
      if (r.observation.error) failed++
    }
    await render()
    return notice('已检查 ' + batch.length + ' 条计划，' + failed + ' 条未能核验。')
  }

  if (a === 'sample') {
    section = ''
    choices = await api('choices')
    return show(
      '整理会议纪要',
      p('在末尾附上会议记录，再选择要交给的应用。') +
        input('prompt', '指令', template, true) +
        actions(
          launchButton('found', '准备任务'),
          btn('plainCopy', '复制指令'),
          btn('keep', '保存到我的工具'),
        ),
    )
  }
  if (a === 'plainCopy') {
    if (!val('prompt')) throw Error('请先填写指令')
    await navigator.clipboard.writeText(val('prompt'))
    return notice('已复制，请在原工具使用。')
  }
  if (a === 'keep')
    return save(
      'card',
      {
        name: '整理会议纪要',
        summary: '提取决定、待办和未决问题',
        favorite: true,
        host: '任意对话工具',
        prompt: val('prompt'),
      },
      'cards',
    )
  if (a === 'browse') {
    notice('请在系统窗口选择目录')
    const r = await api('browse')
    if (r.path) {
      $('#path').value = r.path
      if (!val('name')) $('#name').value = r.path.split('\\').pop()
    }
    return notice('')
  }
  if (a === 'results') {
    choices = await api('choices')
    if (!choices.roots.some((x) => x.kind === 'results'))
      return form('roots', { kind: 'results', name: '工作成果' })
    const r = await api('results')
    recentFiles = r.items
    return show(
      '最近文件',
      p('仅查看授权目录第一层最近修改的 50 份文档或图片。选择后再保存到任务。') +
        p(r.issues.join(' · ')) +
        (r.items.length
          ? list(
              r.items.map((x, i) =>
                line('fromFile', i, x.name, x.root + ' · ' + stamp(x.time), tag('记录')),
              ),
            )
          : p('还没有找到支持的文件。')) +
        actions(btn('moreResults', '添加成果目录')),
    )
  }
  if (a === 'moreResults') return form('roots', { kind: 'results' })
  if (a === 'fromFile') {
    const f = recentFiles[id]
    return form('tasks', { name: f.name.replace(/\.[^.]+$/, ''), files: [f.path] })
  }
  if (a === 'chooseFile') {
    const r = await api('results')
    recentFiles = r.items
    $('#filelist').innerHTML =
      p(r.issues.join(' · ')) +
      (r.items.length
        ? list(r.items.map((x, i) => line('addFile', i, x.name, x.root + ' · ' + stamp(x.time))))
        : p('没有可选文件。可在设置中添加成果目录，或直接填写路径。'))
    return
  }
  if (a === 'addFile') {
    const lines = val('files').split('\n')
    if (id !== '' && current.replaceIndex != null) {
      lines[current.replaceIndex] = recentFiles[id].path
      delete current.replaceIndex
    } else lines.push(recentFiles[id].path)
    $('#files').value = [...new Set(lines.filter(Boolean))].join('\n')
    $('#filelist').innerHTML = ''
    return
  }
  if (a === 'replace') {
    form('tasks', { ...current, replaceIndex: Number(id) })
    $('#files').focus()
    return click('chooseFile')
  }
  if (a === 'schedules') {
    choices = await api('choices')
    return show(
      '接入本机计划',
      p('点击后仅读取所选工具的任务名称和标识。保存后可按需查询，不调整计划或启动任务。') +
        actions(btn('discover', 'Windows 根目录', 'windows'), btn('discover', 'WorkBuddy', 'workbuddy')),
    )
  }
  if (a === 'discover') {
    notice('正在读取任务列表…')
    const r = await api('schedules', { source: id })
    choices.plans = r.items.map((x) => ({ ...x, source: id }))
    return show(
      '选择 ' + providers[id] + ' 计划',
      p('选择一项创建只读关联。已有手工记录可在原记录中编辑来源。') +
        (r.items.length
          ? list(r.items.map((x, i) => line('selectPlan', i, x.name, x.target)))
          : p('未找到可读取的计划。')),
    )
  }
  if (a === 'selectPlan') return form('plans', choices.plans[id])
  if (a === 'suggest') {
    const r = await api('suggest')
    choices.suggestions = r.items
    return show(
      '查找本机工具',
      p('选择允许读取的目录。只读取技能说明和插件清单，不安装或运行任何内容。') +
        (r.items.length
          ? r.items.map((x, i) => panel(check('root' + i, x.name, false) + p(x.path))).join('')
          : p('没有新的常用目录。你可以手动选择目录，或先试用一条指令。')) +
        actions(
          r.items.length
            ? btn('connect', '读取所选目录', '', 'primary')
            : btn('sample', '试用会议纪要', '', 'primary'),
          btn('new', '其他目录', 'roots'),
        ),
    )
  }
  if (a === 'connect') {
    const items = choices.suggestions.filter((x, i) => $('#root' + i).checked)
    if (!items.length) throw Error('请先选择目录')
    const r = await api('connect', { base, items })
    dialog.close()
    page = 'cards'
    filter = 'found'
    $('#search').value = ''
    return render()
  }
  if (a === 'copies') {
    const r = await api('backups')
    base = r.base
    return show(
      '恢复备份',
      p('按时间选择。恢复前会保留当前数据，损坏的原件另存。') +
        (r.copies.length
          ? list(r.copies.map((c) => line('restore', c.hash, stamp(c.time), c.hash)))
          : p('尚无备份。')),
    )
  }
  if (a === 'restore') {
    if (confirm('恢复选中的工作区版本？现有文件会保留副本。')) return save('restore', { key: id })
    return
  }
  if (a === 'backup') {
    const r = await api('backup')
    return notice('已校验备份 ' + r.key.slice(0, 12))
  }
  if (['new', 'detail', 'alias'].includes(a)) choices = await api('choices')
  if (a === 'detail') return detail(...id.split('|'))
  if (a === 'linked') return detail('cards', id)
  if (a === 'new') return form(id)
  if (a === 'alias' && !choices.cards.length) throw Error('请先添加一项工具')
  if (a === 'alias')
    return show(
      '为已有工具添加别名',
      select('card', '选择工具', cardOptions().slice(1)) +
        input('alias', '别名', val('search')) +
        actions(btn('saveAlias', '保存')),
    )
  if (a === 'saveAlias') {
    if (!val('card')) throw Error('请先登记一项工具')
    const r = await api('detail', { section: 'cards', id: val('card') })
    return save('card', { id: r.item.id, aliases: [...r.item.aliases, val('alias')] })
  }
  if (a === 'edit') return form(section, current)
  if (a === 'entry') {
    const e = current.entries.find((j) => j.id === id) || {}
    return show(
      '使用入口',
      input('host', '软件名称', e.host) +
        input('prompt', '常用指令', e.prompt, true) +
        input('url', '网页地址（可选）', e.url) +
        select(
          'root',
          '文件目录',
          [['', '不关联文件'], ...choices.roots.map((r) => [r.id, r.name])],
          e.root,
        ) +
        input('path', '相对文件路径', e.path) +
        p('网页或文件选其一。保存仅更新登记，不改变软件配置。') +
        actions(btn('saveEntry', '保存入口', id, 'primary')),
    )
  }
  if (a === 'saveEntry')
    return save(
      'entry',
      {
        id,
        card: current.id,
        host: val('host'),
        prompt: val('prompt'),
        url: val('url'),
        root: val('root'),
        path: val('path'),
      },
      'cards',
    )
  if (a === 'detach') {
    if (confirm('停止读取此目录？保留原文件，关联入口将需要重新绑定。'))
      return save('detach', { id: current.id })
    return
  }
  if (a === 'save') {
    const b = payload()
    if (current.review && !b.keep && !b.improve) throw Error('请写下一条值得保留或需要改进的做法。')
    if (section === 'roots' && !current.id) {
      if (b.kind === 'skills' || b.kind === 'plugins') {
        page = 'cards'
        filter = 'found'
        $('#search').value = ''
      }
      await save('root', b)
      if (b.kind === 'results') return click('results')
      return
    }
    if (!current.id) {
      filter = ''
      $('#search').value = ''
      if (section === 'tasks') {
        page = 'files'
        workMode = b.keep || b.improve ? 'reviews' : 'records'
        filter = workMode
      }
      if (section === 'plans' && b.source === 'manual') filter = 'manual'
      if (section === 'flows') page = 'flows'
    }
    return save(ops[section], b, section === 'roots' ? '' : section)
  }
  if (a === 'favorite') return save('card', { id: current.id, favorite: !current.favorite }, 'cards')
  if (a === 'archive') {
    if (confirm(current.archived ? '恢复此登记？' : '归档会保留原文件和历史，不会关闭原平台计划。继续？'))
      return save('archive', { section, id: current.id, value: !current.archived })
    return
  }
  if (a === 'register') {
    filter = ''
    return save(
      'register',
      { found: current.id, sha: current.sha, card: val('card'), prompt: val('prompt') },
      'cards',
    )
  }
  if (a === 'refresh') {
    notice('正在只读查询…')
    return save('refresh', { id: current.id }, 'plans')
  }
  if (a === 'copy') {
    if (!id) {
      await navigator.clipboard.writeText(current.prompt)
      return notice('已复制指令')
    }
    return quick('clip', current.id + '|' + id)
  }
  if (a === 'record') {
    const e = current.entries.find((j) => j.id === id)
    return form('tasks', { name: current.name, card: current.id, entries: [id], prompt: e.prompt })
  }
  if (a === 'open') {
    if (section === 'tasks') return quick('file', current.id + '|' + id)
    const r = await api('open', { section, id: current.id, entry: id, index: id, base })
    return notice(r.message)
  }
}
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('button[data-a]')
  if (!el || busy) return
  if (el.closest('#content') && (timer || $('#content').getAttribute('aria-busy') === 'true')) return
  busy = true
  el.disabled = true
  try {
    await click(el.dataset.a, el.dataset.id)
  } catch (e) {
    notice(e.message)
  } finally {
    busy = false
    el.disabled = false
  }
})
$('#search').addEventListener('input', () => {
  moreResults = false
  window.scrollTo(0, 0)
  clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    render()
  }, 20)
})

$('#glass').innerHTML = ico('search', 22)
document.addEventListener('keydown', async (e) => {
  if (dialog.open || e.isComposing || busy) return
  const search = $('#search')
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !$('#tools').hidden) {
    e.preventDefault()
    search.focus()
    search.select()
    return
  }
  if (e.key === 'Escape' && search.value) {
    e.preventDefault()
    clearTimeout(timer)
    timer = null
    search.value = ''
    render()
    return
  }
  if (e.key === '/' && e.target !== search) {
    e.preventDefault()
    search.focus()
    return
  }
  if (
    e.target !== search &&
    e.key.length === 1 &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.altKey &&
    e.target === document.body
  ) {
    search.focus()
    return
  }
  if (e.target !== search) return
  if (!search.value && page !== 'home') return
  if (!search.value && e.key === 'Enter' && highlight < 0) return
  if (timer || $('#content').getAttribute('aria-busy') === 'true') {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const query = search.value
    clearTimeout(timer)
    timer = null
    await render()
    if (search.value !== query || dialog.open || busy || document.activeElement !== search) return
  }
  const hits = [...document.querySelectorAll('#content .hit')].filter((x) => x.offsetWidth)
  if (!hits.length) return
  if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault()
    highlight =
      highlight < 0
        ? e.key === 'ArrowDown'
          ? 0
          : hits.length - 1
        : (highlight + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length
    hits.forEach((x, i) => x.classList.toggle('focus', i === highlight))
    hits[highlight].scrollIntoView({ block: 'nearest' })
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const hit = hits[Math.max(0, highlight)]
    if (e.shiftKey && hit.classList.contains('session'))
      return click('compose', hit.querySelector('.hitName').dataset.id).catch((x) => notice(x.message))
    const primary =
      hit.querySelector('[data-a=resume],[data-a=compose]:not(.document *),.attachments [data-a=file]') ||
      hit.querySelector('.hitName')
    primary.click()
  }
})
render().then(() => {
  if (
    document.activeElement === document.body &&
    matchMedia('(pointer:fine)').matches &&
    !$('#tools').hidden
  )
    $('#search').focus({ preventScroll: true })
})

window.addEventListener('focus', () => {
  if (!dialog.open && !busy && page !== 'flows' && Date.now() - loadedAt > 45000) render(true)
})

dialog.addEventListener('close', () => {
  if (!dialog.open) {
    recentAnswer = null
    dropped = null
    $('#detail').replaceChildren()
  }
})
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('Files')) {
    e.preventDefault()
    if (!dialog.open) document.body.classList.add('drag')
  }
})
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('drag')
})
window.addEventListener('drop', async (e) => {
  if (!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  document.body.classList.remove('drag')
  if (busy || dialog.open || !historyData) return notice('请先完成当前操作。')
  const [f] = e.dataTransfer.files
  if (e.dataTransfer.files.length !== 1 || !/\.(txt|md)$/i.test(f?.name))
    return notice('请拖入一个 TXT 或 Markdown 文件。其他格式请点「从文件开始」。')
  try {
    const raw = await f.slice(0, 8192).arrayBuffer()
    const content = new TextDecoder('utf-8', { fatal: true }).decode(raw, { stream: f.size > 8192 })
    if (!content.trim()) throw Error()
    dropped = { name: f.name, text: content.slice(0, 1500), cut: f.size > 8192 || content.length > 1500 }
    await compose('drop')
  } catch {
    notice('无法读取文本，请确认文件使用 UTF-8。')
  }
})
