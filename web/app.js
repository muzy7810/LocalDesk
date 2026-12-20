"use strict";
const $ = (s, r = document) => r.querySelector(s);
const main = $("main"),
  modal = $("dialog");
const key = new URLSearchParams(location.hash.slice(1)).get("access");
if (key) {
  sessionStorage.setItem("desk", key);
  history.replaceState(null, "", "/");
}
let db = { flows: [], tasks: [] },
  local = { items: [], issues: [], engines: {} },
  ready = false;
let route = "library",
  id = "",
  filter = "",
  back = "home",
  pending = null,
  context = "",
  busy = false,
  timer,
  group = "",
  query = "";
const names = {
  running: "运行中",
  pausing: "正在暂停",
  paused: "已暂停",
  waiting: "等你补充",
  error: "需处理",
  done: "已完成",
};
const engines = ["Codex", "DeepSeek", "WorkBuddy"];
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const flow = (k) => db.flows.find((x) => x.id === k);
const task = (k) => db.tasks.find((x) => x.id === k);
const ref = (x) => ({ id: x.id, rev: x.rev });
const live = (t) => ["running", "pausing"].includes(t.state);
const today = () => new Date().toLocaleDateString("sv-SE");
function say(s) {
  clearTimeout(timer);
  const box = $("#toast");
  box.textContent = s;
  box.hidden = false;
  timer = setTimeout(() => (box.hidden = true), 5000);
}
async function api(op, args = {}) {
  let r;
  try {
    r = await fetch("/api", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Desk": "local",
        "X-Preview": sessionStorage.getItem("desk") || "",
      },
      body: JSON.stringify({ op, ...args }),
    });
  } catch {
    throw Error("连接中断，请从桌面重新打开工作台");
  }
  const v = await r.json();
  if (!r.ok) throw Error(v.error || "连接已失效，请从桌面重新打开工作台");
  return v;
}
async function act(fn) {
  if (busy) return;
  busy = true;
  document.body.setAttribute("aria-busy", "true");
  try {
    await fn();
  } catch (e) {
    if (modal.open && $(".alert", modal))
      $(".alert", modal).textContent = e.message;
    else say(e.message);
  } finally {
    busy = false;
    document.body.removeAttribute("aria-busy");
  }
}
function btn(label, action, k = "", style = "") {
  return `<button type="button" data-action="${action}" data-id="${esc(k)}" class="${style}">${esc(label)}</button>`;
}
const primary = (label, a, k) => btn(label, a, k, "primary");
const empty = (s) => `<p class="empty">${s}</p>`;
function options(selected = "", auto = true) {
  let list = Object.keys(local.engines);
  if (list.includes("Codex")) list.push("Codex 联网");
  if (selected && !list.includes(selected)) list.push(selected);
  return (
    (auto
      ? `<option value="">默认助手${db.default ? " · " + db.default : ""}</option>`
      : "") +
    list
      .map(
        (a) =>
          `<option ${a === selected ? "selected" : ""} value="${esc(a)}">${esc(a)}${a in local.engines || (a === "Codex 联网" && "Codex" in local.engines) ? "" : "（未连接）"}</option>`,
      )
      .join("")
  );
}
function heading(title, action = "") {
  return `<div class="head"><h1>${esc(title)}</h1>${action}</div>`;
}
function format(text) {
  const lines = text.split("\n"),
    out = [];
  const cell = (line) =>
    line
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((x) => x.trim());
  function inline(s) {
    return esc(s)
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s()]+)\)/g,
        '<a href="$2" target="_blank" rel="noreferrer">$1 ↗</a>',
      );
  }
  for (let i = 0; i < lines.length; i++) {
    const row = lines[i];
    if (
      row.includes("|") &&
      lines[i + 1]?.includes("|") &&
      cell(lines[i + 1]).every((x) => /^:?-{2,}:?$/.test(x))
    ) {
      let table =
        "<tr>" +
        cell(row)
          .map((v) => "<th>" + inline(v) + "</th>")
          .join("") +
        "</tr>";
      i++;
      while (lines[i + 1]?.includes("|"))
        table +=
          "<tr>" +
          cell(lines[++i])
            .map((v) => "<td>" + inline(v) + "</td>")
            .join("") +
          "</tr>";
      out.push("<div class='table'><table>" + table + "</table></div>");
    } else
      out.push(
        /^#{1,6} /.test(row)
          ? "<b>" + inline(row.replace(/^#+ /, "")) + "</b>"
          : inline(row),
      );
  }
  return out.join("\n");
}
function detail(t) {
  const i = t.done.length,
    done = t.state === "done",
    current = t.steps[i],
    running = live(t);
  return `<article>${btn("← 返回", "back")}${heading(t.name, t.state === "running" && (!t.native || t.native.interruptible) ? btn("暂停", "pause", t.id, "soft") : "")}
 <p><span class="status ${t.state}">${names[t.state]}</span>　${esc(t.agent)} · ${i}/${t.steps.length} 步完成</p>
 ${t.message ? `<p class="notice">${esc(t.message)}</p>` : ""}
 ${current ? `<section class="panel pad"><b>第 ${i + 1} 步</b>${running || t.native ? `<p class="body">${esc(current.text)}</p>` : `<textarea id="edit" rows="2" aria-label="当前步骤" maxlength="4000">${esc(current.text)}</textarea>`}</section>` : ""}
 ${done ? `<section class="panel pad"><div class="head"><h2>结果</h2>${t.file ? btn("定位文件", "open", t.id, "soft") : ""}</div><div class="body result">${format(t.done.at(-1).result)}</div></section>` : ""}
 ${!running && !t.archived && (!t.native || t.done.length) ? `<form id="continue" class="compose"><textarea id="note" aria-label="补充要求" rows="2" maxlength="4000" placeholder="${done ? "接下来还要做什么？" : "补充要求（可选）"}" ${done ? "required" : ""}></textarea><div class="head"><select title="更换本步助手" aria-label="执行助手" id="nextAgent"><option value="">${done ? "沿用 " + esc(t.native && t.done.length === 1 ? db.default : t.agent) : "沿用原安排"}</option>${options("", false)}</select><button class="primary">${t.state === "error" ? "重试" : "继续"}</button></div></form>` : ""}
 ${!t.flow && !t.native && !t.skill ? btn("存为工作流", "convert", t.id) : ""} ${t.native ? btn("所属工作流", "inspect", t.native.group) : ""} ${!running ? btn(t.archived ? "恢复任务" : "归档任务", "archive", t.id) : ""}
 <h2>执行记录</h2>${t.steps.map((s, n) => `<details><summary>${n < i ? "✓" : n + 1 + "."}　${esc(s.agent)} · ${esc(s.text.slice(0, 55))}</summary><div class="body">${esc([s.text, t.done[n]?.result, t.done[n]?.decision, t.done[n]?.next].filter(Boolean).join("\n\n"))}</div></details>`).join("")}
 ${t.notes.length || t.memory || Object.keys(t.input).length || t.goal !== t.name ? `<details><summary>任务背景</summary><div class="body">${esc([t.goal, ...t.notes, t.memory, ...Object.entries(t.input).flat()].filter(Boolean).join("\n\n"))}</div></details>` : ""}</article>`;
}
let currentTask,
  quick = "",
  editing = null,
  quickAgent = "";
function show(html) {
  modal.innerHTML = `<div class="inner">${html}<p class="alert" role="alert"></p></div>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
const close = btn("取消", "close");
function step(s = { text: "", agent: "" }) {
  const copies = (local.skills || []).flatMap((x) =>
    x.copies
      .filter(
        (c) =>
          !c.disabled &&
          (["个人", "项目"].includes(c.kind) ||
            c.id === s.skill ||
            local.favorites.includes(x.id)),
      )
      .map((c) => [x, c]),
  );
  const opts = copies
    .map(
      ([x, c]) =>
        `<option value="${c.id}" ${s.skill === c.id ? "selected" : ""}>${esc(x.name)} · ${esc(c.host)}</option>`,
    )
    .join("");
  const missing = s.skill && !copies.some(([, c]) => c.id === s.skill);
  return `<div class="step"><select class="method" aria-label="引用技能原文"><option value="">不引用技能</option>${missing ? `<option selected value="${esc(s.skill)}">原技能不可用，请重新选择</option>` : ""}${opts}</select><textarea rows="2" aria-label="步骤要求" placeholder="这一步做什么？" maxlength="4000" required>${esc(s.text)}</textarea><div class="head"><select aria-label="这一步的助手">${options(s.agent)}</select><span>${btn("上移", "up")}${btn("下移", "down")}${btn("删除", "drop")}</span></div></div>`;
}
function editor(f = {}, existing = false) {
  editing = existing ? f : null;
  show(`<form id="editor">${heading(existing ? "编辑工作流" : "新建工作流", existing ? btn(f.paused ? "启用" : "停用", "toggle", f.id) : "")}
 <label>名称<input id="name" required maxlength="80" value="${esc(f.name)}" placeholder="例如，每周进度汇总"></label>
 <div id="steps">${(f.steps || [{}]).map((s) => step({ text: s.text || "", agent: s.agent || "", skill: s.skill })).join("")}</div>
 ${btn("＋ 添加步骤", "add")}<details ${f.folder ? "open" : ""}><summary>自动读取文件夹${f.folder ? " · 已设置" : ""}</summary><div class="head"><input id="folder" aria-label="工作文件夹" placeholder="选择专用文件夹" value="${esc(f.folder)}">${btn("选择", "folder")}${btn("清除", "clear")}</div><small>每次启动读取此目录中的 TXT、MD、CSV，最多 20 份，共 75 KB。</small></details>
 <details><summary>目标和经验</summary><label>整体目标<textarea maxlength="4000" id="purpose" placeholder="默认使用工作流名称">${esc(f.goal === f.name ? "" : f.goal)}</textarea></label><label>下次沿用的做法<textarea id="memory" rows="4" maxlength="600" placeholder="完成任务后由助手更新，可在这里修改或清空">${esc(f.memory)}</textarea></label></details>
 <footer>${existing ? btn("移除", "remove", f.id, "danger") : ""}${close}<button class="primary">保存</button></footer></form>`);
}
let machine = { plans: [], events: [], groups: [], issues: [], sources: [] },
  cloud = { ...machine },
  scanning = true;
let focusKey = "",
  scope = "",
  skillFilter = "",
  historyFilter = "",
  chosen = null,
  designated = null,
  inspected = null,
  linked = null,
  stamp = 0;
const icons = {
  library: "M3 6h7l2 2h9v12H3z M5 3h6l2 2h6",
  starred: "M12 3l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
  discover: "M12 3a9 9 0 1 0 .01 0M16 8l-2 6-6 2 2-6z",
  recent: "M4 11a8 8 0 1 1 1 6M4 5v6h6M12 7v6l3 2",
  home: "M3 4h18v16H3z M3 10h18M10 10v10",
  tasks: "M9 5h12M9 12h12M9 19h12M3 5l1 1 2-3M3 12l1 1 2-3M3 19l1 1 2-3",
  flows: "M3 3h7v7H3zM14 14h7v7h-7zM6 10v7h8M10 6h7v4",
  skills: "M12 3l10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5",
  plans: "M12 3a9 9 0 1 0 .01 0M12 7v6l4 2",
  agents: "M5 4v16M19 4v16M12 4v16M3 8h4M10 16h4M17 10h4",
};
function icon(k) {
  return `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k]}" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
}
const pages = {
  library: "我的工具",
  starred: "收藏",
  recent: "最近使用",
  discover: "发现项目",
  home: "运行动态",
  flows: "工作流",
  tasks: "执行记录",
  skills: "技能库",
  plans: "定时计划",
  agents: "连接与设置",
};
const plans = () => [...machine.plans, ...cloud.plans];
const sched = (k) => plans().find((x) => x.id === k);
const related = (g, p) =>
  g.plans.some((k) => [p.key, p.name, p.path?.split("/").pop()].includes(k));
const byGroup = (k) => machine.groups.find((g) => g.id === k);
const opById = (k) =>
  machine.groups.flatMap((g) => g.actions).find((a) => a.id === k);
const skill = (k) => local.skills?.find((x) => x.id === k || x.name === k);
const sid = (k) =>
  local.skills.flatMap((x) => x.copies).find((c) => c.id === k);
const eventById = (k) =>
  [...machine.events, ...cloud.events].find((x) => x.id === k);
const labels = { ...names, unknown: "有记录", paused: "已暂停" };
const timeOf = (t) =>
  t
    ? (String(t).slice(0, 10) === today() ? "今天" : t.slice(0, 10)) +
      " " +
      t.slice(11, 16)
    : "时间未知";
const state = (v, s) =>
  `<span class="status ${v}">${esc(s || labels[v] || v)}</span>`;
const ext = (url, txt) =>
  /^https:\/\/github\.com\//.test(url || "")
    ? `<a href="${esc(url)}" target="_blank" rel="noreferrer">${txt} ↗</a>`
    : "";
function header() {
  drawNav();
  return;
}
function allEvents() {
  return [
    ...db.tasks.map((t) => ({
      ...t,
      time: t.updated,
      source: t.agent,
      local: true,
      group: t.native?.group,
    })),
    ...machine.events,
    ...cloud.events,
  ].sort((a, b) => String(b.time).localeCompare(String(a.time)));
}
function eventRow(e) {
  return `<button class="line event" data-action="${e.local ? "detail" : "event"}" data-id="${e.id}">${state(e.state)}<span class="truncate">${esc(e.name)}${e.local && live(e) ? " · " + (e.index + 1) + "/" + e.total : ""}</span><small>${esc(e.source)}</small><time>${esc(timeOf(e.time))}</time></button>`;
}
function historyList() {
  const rows = allEvents().filter(
    (e) =>
      !!e.archived === (filter === "archive") &&
      (!scope || e.source === scope) &&
      (!historyFilter ||
        e.group === historyFilter ||
        e.plan === historyFilter ||
        (e.plan &&
          sched(e.plan) &&
          byGroup(historyFilter) &&
          related(byGroup(historyFilter), sched(e.plan)))) &&
      (!filter ||
        filter === "archive" ||
        (filter === "today"
          ? e.time.slice(0, 10) === today()
          : filter === "attention"
            ? ["waiting", "error"].includes(e.state)
            : filter === e.state)) &&
      (!query ||
        [e.name, e.source, e.body]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase())),
  );
  return (
    rows.map(eventRow).join("") ||
    empty(
      scanning
        ? "正在读取…"
        : rows.length === 0 && allEvents().length
          ? "没有匹配的记录"
          : problem()
            ? "部分来源不可用，请查看连接状态"
            : "已接入的来源暂无运行记录",
    )
  );
}
function findBox(placeholder) {
  return `<input type="search" id="search" aria-label="${placeholder}" value="${esc(query)}" placeholder="${placeholder}">`;
}
function tabs(choices, a, current) {
  return `<div class="tabs">${Object.entries(choices)
    .map(([k, n]) => btn(n, a, k, current === k ? "on" : ""))
    .join("")}</div>`;
}
function taskPage() {
  const sources = [...new Set(allEvents().map((e) => e.source))];
  return (
    heading("执行记录", findBox("搜索任务、岗位或结果")) +
    `<div class="toolbar">${tabs({ "": "全部", today: "今天", running: "运行中", attention: "待处理与失败", done: "已完成", paused: "已暂停", archive: "已归档" }, "filter", filter)}<select id="source" aria-label="来源"><option value="">全部来源</option>${sources.map((s) => `<option ${s === scope ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>${historyFilter ? btn("取消流程筛选 ×", "allHistory", "", "soft") : ""}<div id="records">${historyList()}</div>`
  );
}
function planLine(p) {
  const last = allEvents().find((e) => e.plan === p.id);
  return `<button class="line plan" data-action="plan" data-id="${p.id}"><span class="truncate">${esc(p.name)}<small>${esc(p.source)}　${esc(p.schedule)}</small></span>${last ? state(last.state, last.state === "done" ? "最近完成" : null) : "<small>暂无回执</small>"}${state(p.status === "ACTIVE" ? "done" : "paused", p.status === "ACTIVE" ? "启用中" : p.status === "PAUSED" ? "已暂停" : p.status)}<span>›</span></button>`;
}
function planDetail(p) {
  const active = p.status === "ACTIVE";
  const group = machine.groups.find((g) => related(g, p));
  const events = allEvents().filter((e) => e.plan === p.id);
  show(
    heading(p.name, close) +
      `<p>${esc(p.source)} · ${esc(p.schedule)} · ${active ? "已启用" : p.status === "PAUSED" ? "已暂停" : esc(p.status)}</p>
 ${p.next ? "<p>下次 " + esc(timeOf(p.next)) + "</p>" : ""}
 <div class="bar">${p.control ? btn(active ? "暂停计划" : "启用计划", "switch", p.id, "soft") : "<small>本机仅能读取，开关由原应用管理</small>"}${active && p.control && ((p.source === "Windows" && !group) || p.manual) ? btn("运行一次", "dispatch", p.id, "soft") : ""}${ext(p.url, "查看原计划")}${group ? btn("查看工作流", "inspect", group.id) : ""}</div>
 ${p.description ? `<details><summary>原计划内容</summary><div class="body">${esc(p.description)}</div></details>` : ""}
 <h3>最近记录</h3>${events.slice(0, 6).map(eventRow).join("") || empty("来源没有返回执行记录")}${events.length > 6 ? btn("全部记录", "history", p.id) : ""}`,
  );
}
function eventDetail(e) {
  show(
    heading(e.name, close) +
      `<p>${esc(e.source)} · ${esc(timeOf(e.time))}　${state(e.state)}</p><div class="body preview">${esc(e.body)}</div><footer>${ext(e.url, "查看运行")}${e.file ? btn("打开文件", "asset", e.id) : ""}${e.plan && sched(e.plan) ? btn("原计划", "plan", e.plan) : ""}${e.group ? btn("所属工作流", "inspect", e.group) : ""}${e.body ? primary("用助手接着做", "extend", e.id) : ""}</footer>`,
  );
}
function problem() {
  return [
    ...new Set([...local.issues, ...machine.issues, ...cloud.issues]),
  ].join(" · ");
}
function groupRow(g) {
  const active = db.tasks.find((t) => t.native?.group === g.id && live(t));
  const linkedPlans = plans().filter(
    (p) => related(g, p) && p.status === "ACTIVE",
  );
  const label = active
    ? "运行中"
    : g.status || linkedPlans[0]?.schedule || "手动";
  const cmd = g.actions[0];
  return `<div class="line work ${focusKey === g.id ? "picked" : ""}"><button class="info" data-action="inspect" data-id="${g.id}"><strong>${esc(g.name)}</strong><small>${esc(g.summary)}</small></button>
 ${state(active ? "running" : g.status === "待选岗位" ? "waiting" : linkedPlans.length ? "done" : "quiet", label)}
 ${active ? btn("查看进度", "detail", active.id, "soft") : cmd ? btn(cmd.label, "native", cmd.id, "run") : btn(g.choices?.[0]?.title || "查看", "choice", g.id, "run")}</div>`;
}
function groupDetail(g) {
  const connected = plans().filter((p) => related(g, p));
  const associated = allEvents().filter(
    (e) => e.group === g.id || connected.some((p) => p.id === e.plan),
  );
  return `<div class="sidehead"><h2>${esc(g.name)}</h2>${btn("×", "dismiss", "", "x")}</div><small>${esc(g.summary)}</small>
 <div class="stack">${g.actions
   .filter((a) => !a.warning || a.interruptible)
   .map((a, i) => btn(a.label, "native", a.id, i ? "soft" : "primary"))
   .join(
     "",
   )}${(g.choices || []).map((c, i) => btn(c.title, "choice", g.id + "|" + i, i ? "soft" : "primary")).join("")}</div>
 ${
   g.actions.some((a) => a.warning && !a.interruptible)
     ? `<details><summary>管理与提交</summary><div class="stack">${g.actions
         .filter((a) => a.warning && !a.interruptible)
         .map((a) => btn(a.label, "native", a.id, "soft"))
         .join("")}</div></details>`
     : ""
 }<ol>${g.steps.map((x) => "<li>" + esc(x) + "</li>").join("")}</ol>
 ${g.files.length ? `<h3>成果与文件 · ${g.files.length}</h3>${g.files.slice(0, 3).map(fileBtn).join("")}${g.files.length > 3 ? "<details><summary>其余 " + (g.files.length - 3) + " 份</summary>" + g.files.slice(3).map(fileBtn).join("") + "</details>" : ""}` : ""}
 ${connected.length ? "<h3>相关计划</h3>" + connected.map(planLine).join("") : ""}
 <h3>关联技能</h3><div class="stack">${g.skills.map((n) => (skill(n) ? btn(n, "skill", skill(n).id, "tag") : "")).join("")}</div>
 ${associated.length ? "<h3>最近执行</h3>" + associated.slice(0, 3).map(eventRow).join("") + btn("查看记录 →", "history", g.id) : ""}`;
}
const fileBtn = (f) =>
  `<div class="docrow">${btn("↗  " + f.name, "asset", f.id, "filename")}${f.follow ? btn(f.follow.name, "follow", f.id, "tag") : ""}</div>`;
function custom(f) {
  const running = db.tasks.find((t) => live(t) && t.flow === f.id);
  return `<div class="line work"><button class="info" data-action="edit" data-id="${f.id}"><strong>${esc(f.name)}</strong><small>${f.steps.length} 步 · ${esc(f.steps.map((s) => s.agent || db.default || "默认助手").join(" → "))}</small></button>
 ${btn("编辑", "edit", f.id)}${running ? btn("进度", "detail", running.id, "run") : f.paused ? btn("启用", "toggle", f.id) : btn("运行", "start", f.id, "run")}</div>`;
}
function workList() {
  const g = machine.groups;
  const sections = [...new Set(g.map((x) => x.section))];
  const unlinked = plans().filter((p) => !g.some((x) => related(x, p)));
  return (
    sections
      .map(
        (k) =>
          `<h3>${esc(k)}</h3>${g
            .filter((x) => x.section === k)
            .map(groupRow)
            .join("")}`,
      )
      .join("") +
    (db.flows.length
      ? "<h3>我的工作流</h3>" + db.flows.map(custom).join("")
      : "") +
    (unlinked.length
      ? "<h3>其他自动化</h3>" + unlinked.map(planLine).join("")
      : "") +
    (!g.length && !db.flows.length && !unlinked.length
      ? empty(
          scanning
            ? "正在查找已有工作流…"
            : "还没有工作流。" + btn("新建工作流", "new", "", "soft"),
        )
      : "")
  );
}
function compact(rows) {
  const seen = new Set();
  return rows.filter((e) => {
    if (
      e.group &&
      !e.local &&
      rows.some(
        (x) =>
          x.native?.group === e.group &&
          x.state === "done" &&
          x.time.slice(0, 16) === e.time.slice(0, 16),
      )
    )
      return false;
    if (
      e.source === "Windows" &&
      machine.groups.some(
        (g) =>
          plans().some((p) => p.id === e.plan && related(g, p)) &&
          rows.some((x) => x.group === g.id),
      )
    )
      return false;
    const key =
      e.local && !e.native
        ? e.id
        : e.plan || e.source + "|" + (e.native?.id || e.run || e.group || e.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function signals() {
  const rows = allEvents().filter((e) => !e.archived),
    current = rows.filter((x) => x.time.slice(0, 10) === today());
  const pending = rows.filter(
    (x) => x.local && ["waiting", "error"].includes(x.state),
  );
  const running = rows.filter((x) => ["running", "pausing"].includes(x.state));
  const issues = plans()
    .filter((p) => p.status === "ACTIVE")
    .map((p) => rows.find((e) => e.plan === p.id))
    .filter((e) => e?.state === "error");
  const attention = machine.groups.filter((g) => g.attention);
  return {
    rows,
    current: compact(current),
    pending: [...pending, ...issues],
    running,
    attention,
  };
}
function home() {
  const { rows, current, pending, running, attention } = signals(),
    g = byGroup(focusKey);
  const todayDone = current.filter((x) => x.state === "done");
  const headingText =
    route === "home"
      ? new Date().toLocaleDateString("zh-CN", {
          month: "long",
          day: "numeric",
          weekday: "long",
        })
      : "工作流";
  const top = heading(headingText, btn("＋ 新建工作流", "new", "", "soft"));
  const stats =
    route === "home"
      ? `<div class="stats">${[
          ["running", "运行中", running],
          ["attention", "待处理", [...pending, ...attention]],
          ["today", "今日完成", todayDone],
        ]
          .map(
            ([k, n, a]) =>
              `<button data-action="signal" data-id="${k}"><i class="${k}"></i>${n} <b>${!ready && !a.length ? "…" : problem() && !a.length ? "—" : a.length}</b></button>`,
          )
          .join("")}</div>`
      : "";
  const latest = current.length ? current : compact(rows);
  const side = g
    ? groupDetail(g)
    : `<div class="sidehead"><h2>${current.length ? "今日动态" : "最近动态"}</h2><button data-go="tasks">全部 →</button></div>
 ${latest.slice(0, 6).map(eventRow).join("") || empty(scanning ? "读取中…" : "已接入来源暂无记录")}
 <h3>我的技能</h3>${
   filteredSkills(true)
     .slice(0, 4)
     .map((s) => btn(s.title, "skill", s.id, "filename"))
     .join("") || '<button data-go="skills">查看技能库 →</button>'
 }`;
  const inbox =
    route === "home" && attention.length + pending.length + running.length
      ? `<div id="attention"><h3>需要关注</h3>${attention.map((g) => `<button class="line inbox" data-action="inspect" data-id="${g.id}"><i class="attention"></i><strong>${esc(g.name)}</strong><span>${esc(g.attention)}</span><b>›</b></button>`).join("")}${[...pending, ...running].slice(0, 4).map(eventRow).join("")}</div>`
      : "";
  const personal = db.flows.length ? db.flows.map(custom).join("") : "";
  const body =
    route === "flows"
      ? workList()
      : machine.groups.length
        ? `<h3>常用工作流</h3>${machine.groups.slice(0, 6).map(groupRow).join("")}${personal}<button data-go="flows">全部工作流 →</button>`
        : workList();
  return `<div class="split"><section>${top}${stats}${problem() ? btn("部分来源不可用 · 查看", "issues", "", "warn") : ""}${inbox}${body}</section><section class="rail">${side}</section></div>`;
}
function filteredSkills(fav = false) {
  return [...(local.skills || [])]
    .filter((s) =>
      fav
        ? local.favorites.includes(s.id) || s.kind === "个人"
        : (!skillFilter ||
            (skillFilter === "收藏"
              ? local.favorites.includes(s.id)
              : s.kind === skillFilter)) &&
          [s.name, s.title, s.description, ...s.copies.map((c) => c.host)]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(local.favorites.includes(b.id)) -
        Number(local.favorites.includes(a.id)),
    );
}
function skillList() {
  return (
    filteredSkills()
      .map(
        (
          s,
        ) => `<div class="line skill">${btn(local.favorites.includes(s.id) ? "★" : "☆", "favorite", s.id, "star")}<button data-action="skill" data-id="${s.id}" class="info"><strong>${esc(s.title)}</strong><small>${esc(s.description || s.name)}</small></button>
 <small>${esc([...new Set(s.copies.map((c) => c.host))].join(" / "))}</small>${btn("使用", "use", s.id, "run")}</div>`,
      )
      .join("") || empty(ready ? "没有找到匹配的技能" : "正在查找技能…")
  );
}
function skillsPage() {
  const cats = {
    "": "全部",
    个人: "个人",
    项目: "项目",
    收藏: "收藏",
    内置: "内置",
    插件: "插件",
  };
  for (const k of Object.keys(cats))
    cats[k] +=
      " " +
      (local.skills || []).filter(
        (s) =>
          !k || (k === "收藏" ? local.favorites.includes(s.id) : s.kind === k),
      ).length;
  return (
    heading("技能库", findBox("搜索技能或平台")) +
    `<div class="toolbar">${tabs(cats, "category", skillFilter)}${btn("＋ 关联目录", "addRoot", "", "soft")}</div><div id="records">${skillList()}</div>`
  );
}
async function skillPage(s, copy) {
  inspected = s;
  const c = copy || s.copies.find((c) => !c.disabled) || s.copies[0];
  const v = await api("skill", { id: c.id });
  const diff = new Set(s.copies.map((x) => x.hash)).size > 1;
  show(
    heading(s.title, close) +
      `<div class="tabs">${s.copies.map((x) => btn(x.host, "version", x.id, x.id === c.id ? "on" : "")).join("")}</div>
 ${diff ? "<p>不同平台的版本有差异，当前显示 " + esc(c.host) + " 原文。</p>" : ""}
 <p class="body">${esc(c.path)}</p><div class="body preview">${esc(v.text)}</div><footer>${btn("定位源文件", "reveal", c.id)}${c.disabled ? "原平台已停用" : primary("按原文提问", "useCopy", c.id)}</footer>`,
  );
}
function compose(c = null, choice = null, ctx = "") {
  chosen = c;
  designated = choice;
  context = ctx;
  const title =
    choice?.title ||
    (c ? "使用 " + c.host + " 技能" : ctx ? "接着做" : "新任务");
  const agent = c && c.host in local.engines ? c.host : db.default;
  show(
    `<form id="quick">${heading(title, close)}${c ? `<p>${esc(skillByCopy(c)?.name)} · 技能原文将交给所选助手</p>` : ""}${ctx ? `<details><summary>带上已有结果</summary><div class="body preview">${esc(ctx)}</div></details>` : ""}<textarea id="goal" rows="5" maxlength="4000" aria-label="任务要求" required placeholder="${esc(choice?.hint || "要完成什么？")}"></textarea><footer>${!c && !ctx ? btn("接续对话", "sessions") : ""}${agent ? `<select id="quickAgent" aria-label="本次助手">${options(agent, false)}</select><button class="primary">开始</button>` : btn("连接助手", "issues", "", "primary")}</footer></form>`,
  );
  $("#goal").focus();
}
const skillByCopy = (c) => local.skills.find((s) => s.copies.includes(c));
function sessions() {
  const items = local.items || [];
  show(
    heading("接续对话或旧任务", close) +
      findBox("搜索本机对话") +
      '<div id="sessionList"></div>',
  );
  function update() {
    const q = $("#search", modal).value.toLowerCase();
    $("#sessionList").innerHTML =
      items
        .map((x, i) => [x, i])
        .filter(([x]) =>
          [x.name, x.summary].join(" ").toLowerCase().includes(q),
        )
        .map(([x, i]) =>
          btn(x.name + " · " + x.summary, "record", i, "filename"),
        )
        .join("") || empty("没有可用的本机记录");
  }
  $("#search", modal).oninput = update;
  update();
}
function agentPage() {
  return (
    heading("连接与设置", btn("重新检测", "refresh", "", "soft")) +
    `<h3>执行助手</h3>${engines.map((a) => `<div class="line agent"><strong>${a}</strong><small>${esc(local.engines[a] || "未检测到兼容组件")}</small>${a === "WorkBuddy" && a in local.engines ? btn("登录", "login") : ""}${a === db.default ? state("done", "默认助手") : a in local.engines ? btn("设为默认", "default", a, "soft") : ""}</div>`).join("")}<p>使用助手会将任务内容发送至对应平台。${ext("https://github.com/muzy7810/LocalDesk/blob/v3.0.0-beta.1/README.zh-CN.md", "连接说明")}</p>
 <h3>执行记录来源</h3>${[...machine.sources, ...cloud.sources].map((x) => `<div class="line agent">${esc(x.name)}<small>${esc(x.status)}</small></div>`).join("")}${scanning ? "<p>读取中…</p>" : ""}${problem() ? `<p class="notice">${esc(problem())}</p>` : ""}
 ${db.legacy?.length ? `<details><summary>旧工作流定义 · ${db.legacy.length}</summary>${db.legacy.map((f) => `<details><summary>${esc(f.name)}</summary><ol>${f.steps.map((step) => `<li class="body">${esc(step.text)}</li>`).join("")}</ol></details>`).join("")}</details>` : ""}<h3>额外技能目录</h3>${(local.roots || []).map((p) => `<div class="line agent"><small>${esc(p)}</small>${btn("取消关联", "root", p)}</div>`).join("")}${btn("关联目录", "addRoot", "", "soft")}`
  );
}
async function render() {
  header();
  if (onShelf()) {
    main.innerHTML = shelfView();
    return;
  }
  if (route === "detail") {
    currentTask = await api("detail", { id });
    main.innerHTML = detail(currentTask);
    return;
  }
  main.innerHTML =
    route === "tasks"
      ? taskPage()
      : route === "skills"
        ? skillsPage()
        : route === "plans"
          ? heading("定时计划") +
            plans().map(planLine).join("") +
            (plans().length
              ? ""
              : empty(scanning ? "读取中…" : "暂无可读取的计划")) +
            (problem() ? btn("检查连接", "issues") : "")
          : route === "agents"
            ? agentPage()
            : home();
}
async function go(page, k = "") {
  modal.close();
  query = "";
  shelfSearch = "";
  shelfFilter = "";
  selected = "";
  if (page === "detail" && route !== "detail") back = route;
  if (!["detail", "tasks"].includes(page)) {
    filter = "";
    scope = "";
    historyFilter = "";
  }
  if (page !== "home" && page !== "flows") focusKey = "";
  route = page;
  id = k;
  await render();
  window.scrollTo(0, 0);
}
async function sync() {
  db = await api("list");
  db.tasks.sort((a, b) => b.updated.localeCompare(a.updated));
}
async function readLocal() {
  machine = await api("inventory");
}
async function refresh() {
  const n = ++stamp;
  scanning = true;
  header();
  try {
    const [a, m] = await Promise.all([api("refresh"), api("inventory")]);
    local = a;
    machine = m;
    shelf = await api("shelf");
    ready = true;
    await sync();
    await render();
    api("inventory", { network: true })
      .then(async (val) => {
        if (n !== stamp) return;
        cloud = val;
        scanning = false;
        header();
        if (!modal.open && route !== "detail" && !$("input:focus"))
          await render();
      })
      .catch((e) => {
        scanning = false;
        header();
        say(e.message);
      });
  } catch (e) {
    scanning = false;
    throw e;
  }
}
async function launch(op, args) {
  const v = await api(op, args);
  if (v.proof) {
    pending = { op, args: { ...args, proof: v.proof } };
    show(
      heading("允许读取这个目录？", close) +
        `<p class="body">${esc(v.folder)}</p><p>${esc(v.agents.join(" → "))} 将处理以下文件。</p><div class="preview body">${esc(v.files.join("\n"))}</div><label><input type="checkbox" id="remember"> 以后也自动处理此目录的新文件</label><footer>${primary("允许并开始", "confirm")}</footer>`,
    );
    return;
  }
  await sync();
  await go("detail", v.id);
}
async function start(args) {
  await launch("start", { ...args, request: crypto.randomUUID() });
}

async function action(a, k, b) {
  if (a.startsWith("lib-")) return shelfAction(a.slice(4), k, b);
  switch (a) {
    case "signal": {
      const { attention, pending, running, current } = signals();
      const rows =
        k === "running"
          ? running
          : k === "attention"
            ? pending
            : current.filter((e) => e.state === "done");
      const more =
        k === "attention"
          ? attention
              .map((g) =>
                btn(g.name + " · " + g.attention, "inspect", g.id, "filename"),
              )
              .join("")
          : "";
      show(
        heading(
          k === "today" ? "今日完成" : k === "attention" ? "待处理" : "运行中",
          close,
        ) +
          more +
          (rows.map(eventRow).join("") ||
            (!more ? empty(problem() || "暂无匹配的记录") : "")),
      );
      break;
    }
    case "event":
      eventDetail(eventById(k));
      break;
    case "extend": {
      const e = eventById(k);
      compose(null, null, e.name + "\n" + e.body);
      break;
    }
    case "inspect":
      modal.close();
      focusKey = k;
      if (!["home", "flows"].includes(route)) route = "flows";
      await render();
      if (innerWidth < 1050) $(".rail").scrollIntoView();
      else $(".rail").scrollTop = 0;
      break;
    case "dismiss":
      focusKey = "";
      await render();
      break;
    case "choice": {
      let [key, pos] = k.split("|"),
        g = byGroup(key),
        choice = g.choices?.[Number(pos || 0)];
      if (!choice) return action("inspect", key, b);
      let s = skill(choice.skill);
      if (!s) throw Error("缺少对应技能，请检查来源");
      compose(
        s.copies.find((x) => !x.disabled),
        choice,
      );
      break;
    }
    case "follow": {
      const f = machine.groups.flatMap((g) => g.files).find((v) => v.id === k),
        a = f.follow;
      const c = skill(a.skill)?.copies.find((c) => !c.disabled);
      if (!c || !db.default) throw Error("请检查技能和默认助手");
      return start({
        goal: f.name + " · " + a.goal,
        context: a.text,
        reference: a.reference,
        skill: c.id,
        agent: db.default,
      });
    }
    case "native": {
      const spec = opById(k);
      if (spec.warning && !confirm(spec.warning)) return;
      const r = await api("native", {
        id: k,
        request: crypto.randomUUID(),
        confirmed: true,
      });
      await sync();
      await go("detail", r.id);
      break;
    }
    case "asset":
      await api("asset", { id: k });
      say("已交给 Windows 打开");
      break;
    case "plan":
      planDetail(sched(k));
      break;
    case "switch":
    case "dispatch": {
      const p = sched(k),
        run = a === "dispatch",
        enable = p.status !== "ACTIVE";
      const verb = run
        ? "立即运行一次"
        : enable
          ? "恢复原计划"
          : "暂停后续运行";
      if (
        !confirm(
          verb +
            "「" +
            p.name +
            "」？" +
            (run || enable
              ? "将按平台原有权限执行，可能触发对外操作。"
              : "已开始的任务不会取消。"),
        )
      )
        return;
      b.textContent = "核实中…";
      try {
        await api("control", {
          id: k,
          status: p.status,
          action: run ? "run" : enable ? "enable" : "disable",
          confirmed: true,
        });
      } finally {
        b.textContent = run ? "运行一次" : enable ? "启用计划" : "暂停计划";
      }
      modal.close();
      if (p.source === "GitHub")
        cloud = await api("inventory", { network: true });
      else await readLocal();
      await render();
      say(run ? "平台已接收，请在执行记录查看结果" : "已核对原计划的开关");
      break;
    }
    case "history":
    case "allHistory":
      historyFilter = k;
      scope = filter = "";
      await go("tasks");
      break;
    case "quick":
      compose();
      break;
    case "sessions":
      sessions();
      break;
    case "skill":
      await skillPage(skill(k));
      break;
    case "version":
      await skillPage(inspected, sid(k));
      break;
    case "favorite":
      local.favorites = (await api(a, { id: k })).favorites;
      await render();
      break;
    case "reveal":
      await api("skill", { id: k, reveal: true });
      break;
    case "use":
    case "useCopy": {
      if (a === "use") {
        const g = machine.groups.find((g) => g.skills.includes(skill(k)?.name));
        if (g) return action("inspect", g.id, b);
      }
      const c = a === "use" ? skill(k).copies.find((x) => !x.disabled) : sid(k);
      if (!c) throw Error("原平台已停用该技能");
      compose(c);
      break;
    }
    case "addRoot":
    case "root": {
      const p = k || (await api("folder")).path;
      if (!p) return;
      if (!k && local.roots.includes(p)) return say("已关联此目录");
      await api("root", { id: p });
      await refresh();
      break;
    }
    case "category":
      skillFilter = k;
      query = "";
      await render();
      break;
    case "issues":
      await go("agents");
      break;
    case "record": {
      const x = local.items[k];
      const v = await api("local", { group: x.group, id: x.id });
      compose(null, null, x.name + "\n" + v.text);
      break;
    }

    case "new":
      editor();
      break;
    case "convert":
      editor({
        name: currentTask.name,
        goal: currentTask.goal,
        steps: currentTask.steps,
      });
      break;
    case "edit":
      editor(flow(k), true);
      break;
    case "add":
      if (document.querySelectorAll(".step").length >= 12)
        throw Error("最多 12 步");
      $("#steps").insertAdjacentHTML("beforeend", step());
      $(".step:last-child textarea").focus();
      break;
    case "up":
    case "down":
    case "drop": {
      const row = b.closest(".step");
      if (a === "drop") row.remove();
      else if (a === "up") row.previousElementSibling?.before(row);
      else row.nextElementSibling?.after(row);
      break;
    }
    case "folder": {
      const p = await api("folder");
      if (p.path) $("#folder").value = p.path;
      break;
    }
    case "clear":
      $("#folder").value = "";
      break;
    case "remove":
      if (!confirm("移除此工作流和经验？已有任务和结果会保留。")) return;
    case "toggle":
      await api(a, ref(editing && modal.open ? editing : flow(k)));
      modal.close();
      await sync();
      await render();
      break;
    case "close":
      modal.close();
      pending = null;
      break;
    case "detail":
      await go(a, k);
      break;
    case "group":
      group = k;
      await render();
      break;
    case "filter":
      filter = k;
      await go("tasks");
      break;
    case "back":
      await go(back);
      break;
    case "start":
      await start({ flow: k, rev: flow(k).rev });
      break;
    case "resume":
      await launch("continue", {
        ...ref(task(k)),
        request: crypto.randomUUID(),
      });
      break;
    case "confirm":
      await launch(pending.op, {
        ...pending.args,
        remember: !!$("#remember")?.checked,
      });
      break;
    case "archive":
      await api(a, ref(currentTask));
      await sync();
      filter = task(k).archived ? "archive" : "";
      await go("tasks");
      say(task(k).archived ? "已移至「已归档」" : "已恢复任务");
      break;
    case "pause":
      await api(a, ref(route === "detail" ? currentTask : task(k)));
      await sync();
      await render();
      break;
    case "login":
      await api("login");
      say("请在腾讯登录窗口中完成登录");
      break;
    case "default":
      await api(a, { agent: k });
      await sync();
      await render();
      break;
    case "open":
      await api(a, { id: k });
      break;
    case "refresh":
      await refresh();
      say("已读取本机来源");
      break;
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const { go: page, action: a, id: k } = b.dataset;
  if (page || a) {
    e.preventDefault();
    act(async () => {
      if (page) {
        filter = scope = historyFilter = "";
        focusKey = "";
        await sync();
        await go(page);
      } else await action(a, k, b);
    });
  }
});
document.addEventListener("change", (e) => {
  if (["source", "nextAgent"].includes(e.target.id))
    e.target.dispatchEvent(new Event("input", { bubbles: true }));
});
document.addEventListener("input", (e) => {
  if (e.target.id === "findTool") {
    shelfSearch = e.target.value;
    selected = "";
    drawList();
  }
  if (e.target.id === "quickAgent") quickAgent = e.target.value;
  if (e.target.id === "goal") quick = e.target.value;
  if (e.target.id === "source") {
    scope = e.target.value;
    $("#records").innerHTML = historyList();
  }
  if (e.target.id === "search" && !modal.open) {
    query = e.target.value;
    $("#records").innerHTML = route === "tasks" ? historyList() : skillList();
  }
  if (e.target.id === "nextAgent")
    $("#continue .primary").textContent = e.target.value
      ? "交给 " + e.target.value + " 继续"
      : "继续";
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.ctrlKey && e.target.form) {
    e.preventDefault();
    e.target.form.requestSubmit();
  }
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  act(async () => {
    if (e.target.id.startsWith("lib-")) return shelfSubmit(e.target);
    switch (e.target.id) {
      case "quick":
        return start({
          goal: $("#goal").value,
          agent: $("#quickAgent")?.value,
          context,
          skill: chosen?.id,
          reference: designated?.reference,
        });
      case "record":
        return start({ goal: $("#intent").value, context });
      case "editor": {
        const steps = Array.from(document.querySelectorAll(".step"), (el) => ({
          text: $("textarea", el).value,
          agent: $(".head select", el).value,
          skill: $(".method", el).value,
        }));
        await api("save", {
          ...(editing ? ref(editing) : {}),
          steps,
          name: $("#name").value,
          goal: $("#purpose").value,
          folder: $("#folder").value,
          memory: $("#memory").value,
        });
        modal.close();
        await sync();
        if (route === "detail") await go("flows");
        else await render();
        say("工作流已保存");
        break;
      }
      case "continue":
        return launch("continue", {
          ...ref(currentTask),
          agent:
            $("#nextAgent").value ||
            (currentTask.state === "done"
              ? currentTask.native && currentTask.done.length === 1
                ? db.default
                : currentTask.agent
              : ""),
          edit: $("#edit")?.value,
          note: $("#note").value,
          request: crypto.randomUUID(),
        });
    }
  });
});

let polling = false,
  offline = false;
async function tick() {
  if (busy || polling || !ready || modal.open) return;
  polling = true;
  try {
    const before = JSON.stringify(db),
      page = route;
    const fresh = await api("list");
    if (busy || route !== page || modal.open) return;
    if (offline) {
      offline = false;
      $("#offline")?.remove();
    }
    fresh.tasks.sort((a, b) => b.updated.localeCompare(a.updated));
    db = fresh;
    if (before === JSON.stringify(db)) return;
    if (route === "detail" && currentTask?.rev !== task(id)?.rev)
      await render();
    if (db.tasks.some((x) => x.native && !live(x))) await readLocal();
    if (route !== "detail" && !$("input:focus") && !busy && !modal.open)
      await render();
  } catch (e) {
    if (!offline)
      main.insertAdjacentHTML(
        "beforebegin",
        `<p id="offline" class="notice">${esc(e.message)}</p>`,
      );
    offline = true;
  } finally {
    polling = false;
  }
}
act(async () => {
  try {
    shelf = await api("shelf");
    await sync();
    await render();
    await refresh();
  } catch (e) {
    main.innerHTML = empty(esc(e.message));
    throw e;
  }
});
setInterval(tick, 1600);
setInterval(async () => {
  if (
    !busy &&
    !polling &&
    !scanning &&
    !modal.open &&
    route !== "detail" &&
    !document.hidden &&
    !$("input:focus")
  ) {
    try {
      await readLocal();
      if (onShelf()) shelf = await api("shelf");
      if (!busy && !modal.open && route !== "detail" && !$("input:focus"))
        await render();
    } catch (e) {
      say(e.message);
    }
  }
}, 60000);
