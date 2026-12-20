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
let route = "home",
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
const groups = {
  sessions: "对话",
  tasks: "旧任务",
  plans: "计划",
  skills: "技能",
  cards: "卡片",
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
function match(t, k) {
  if (k === "archive") return !!t.archived;
  if (t.archived) return false;
  return (
    !k ||
    (k === "live"
      ? live(t)
      : k === "attention"
        ? ["error", "waiting"].includes(t.state)
        : k === "today"
          ? t.state === "done" && t.updated.slice(0, 10) === today()
          : t.state === k)
  );
}
const count = (k) => db.tasks.filter((t) => match(t, k)).length;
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
function flowList(limit) {
  const rows = [...db.flows]
    .sort((a, b) => a.paused - b.paused)
    .slice(0, limit);
  return (
    rows
      .map((f) => {
        let t = db.tasks.find((t) => t.flow === f.id && live(t));
        return `<div class="row"><button class="info" title="编辑工作流" data-action="edit" data-id="${f.id}"><strong>${esc(f.name)}</strong><small>${f.paused ? "已停用" : f.steps.length + " 步 · " + esc([...new Set(f.steps.map((s) => s.agent || db.default || "待连接"))].join("、"))}${f.folder ? " · 自动读取文件夹" : ""}</small></button>${t ? btn("查看进度", "detail", t.id, "soft") : f.paused ? btn("启用", "toggle", f.id, "soft") : btn("▶　启动", "start", f.id, "soft")}</div>`;
      })
      .join("") ||
    `<div class="empty">把常做的事保存下来，下次一键启动。<p>${primary("新建工作流", "new")}</p></div>`
  );
}
function taskList(k, limit) {
  const items = db.tasks.filter((t) => match(t, k));
  if (limit) items.sort((a, b) => priority(a) - priority(b));
  return (
    items
      .slice(0, limit)
      .map(
        (t) =>
          `<div class="row"><button class="info" data-action="detail" data-id="${t.id}"><strong>${esc(t.name)}</strong><small>${esc(t.agent)} · ${t.state === "done" ? (t.updated.slice(0, 10) === today() ? t.updated.slice(11, 16) : t.updated.slice(5, 10)) : "第 " + (t.index + 1) + "/" + t.total + " 步 · " + esc(t.message || t.step)}</small></button><button class="status ${t.state}" data-id="${t.id}" data-action="detail">${names[t.state]}</button>${limit ? "" : t.state === "running" ? btn("暂停", "pause", t.id) : !t.archived && t.state === "paused" ? btn("继续", "resume", t.id, "soft") : ""}</div>`,
      )
      .join("") ||
    empty(k ? "这里暂时没有任务" : "开始任务后，可以在这里查看进度和结果。")
  );
}
function priority(t) {
  return match(t, "attention") ? 0 : live(t) ? 1 : 2;
}
const filters = {
  "": "全部",
  live: "运行中",
  attention: "待处理",
  today: "今日完成",
  paused: "已暂停",
  done: "已完成",
  archive: "已归档",
};
function dashboard() {
  return `<section class="metrics">${["live", "attention", "today"].map((k) => `<button data-action="filter" data-id="${k}"><i class="${k}"></i>${filters[k]}<b>${count(k)}</b></button>`).join("")}</section>
 <div class="columns"><section><div class="head"><h2>工作流</h2>${db.flows.length ? btn("＋ 新建", "new") : ""}</div><div class="panel">${flowList(5)}</div>${db.flows.length > 5 ? '<button data-go="flows">全部工作流 →</button>' : ""}</section>
 <section><div class="head"><h2>最近任务</h2><button data-go="tasks">全部 →</button></div><div class="panel">${taskList("", 5)}</div></section></div>`;
}
function taskPage() {
  return (
    heading("任务") +
    `<div class="tabs">${Object.entries(filters)
      .map(([k, v]) =>
        btn(v + " " + count(k), "filter", k, k === filter ? "on" : ""),
      )
      .join("")}</div><div class="panel">${taskList(filter)}</div>`
  );
}
function localList() {
  const items = local.items.filter(
    (x) =>
      (!group || x.group === group) &&
      (x.name + " " + x.summary).toLowerCase().includes(query.toLowerCase()),
  );
  return (
    items
      .map(
        (x) =>
          `<div class="row"><button class="info" data-action="record" data-id="${local.items.indexOf(x)}"><strong>${esc(x.name)}</strong><small>${groups[x.group]} · ${esc(x.summary)}</small></button></div>`,
      )
      .join("") || empty(query ? "没有找到匹配记录" : "没有可读取的本机记录")
  );
}
function localPage() {
  return (
    heading("本机记录", btn("重新读取", "refresh", "", "soft")) +
    `<input type="search" id="search" placeholder="搜索对话、任务和技能" aria-label="搜索记录" value="${esc(query)}"><div class="tabs">${Object.entries(
      { "": "全部", ...groups },
    )
      .map(([k, v]) =>
        btn(
          v + " " + local.items.filter((x) => !k || x.group === k).length,
          "group",
          k,
          k === group ? "on" : "",
        ),
      )
      .join(
        "",
      )}</div>${local.issues.length ? `<details><summary>部分记录未能读取</summary><p>${esc(local.issues.join(" · "))}</p></details>` : ""}<div id="records" class="panel">${localList()}</div>`
  );
}
function agentPage() {
  const guide = {
    Codex: "安装 Codex CLI，完成登录",
    DeepSeek: "安装并登录 DeepSeek Harness 桌面版",
    WorkBuddy: "安装 WorkBuddy 后台组件",
  };
  return (
    heading("助手", btn("重新检测", "refresh", "", "soft")) +
    `<div class="panel">${engines.map((a) => `<div class="row"><div class="info"><strong>${a}</strong><small>${esc(local.engines[a] || guide[a])}</small></div>${a === "WorkBuddy" && a in local.engines ? btn("登录", "login") : ""}${db.default === a ? "<span class='status done'>默认助手</span>" : a in local.engines ? btn("设为默认", "default", a, "soft") : ""}</div>`).join("")}</div><p>任务使用对应平台的账号与额度。选择「Codex 联网」可检索公开资料。</p><details><summary>如何连接</summary><p>先在对应平台完成登录，再点「重新检测」。</p><a href="https://github.com/muzy7810/LocalDesk/blob/v2.0.0-beta.1/README.zh-CN.md" target="_blank" rel="noreferrer">查看安装方式 ↗</a></details>`
  );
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
  return `<article>${btn("← 返回", "back")}${heading(t.name, t.state === "running" ? btn("暂停", "pause", t.id, "soft") : "")}
 <p><span class="status ${t.state}">${names[t.state]}</span>　${esc(t.agent)} · ${i}/${t.steps.length} 步完成</p>
 ${t.message ? `<p class="notice">${esc(t.message)}</p>` : ""}
 ${current ? `<section class="panel pad"><b>第 ${i + 1} 步</b>${running ? `<p class="body">${esc(current.text)}</p>` : `<textarea id="edit" rows="2" aria-label="当前步骤" maxlength="4000">${esc(current.text)}</textarea>`}</section>` : ""}
 ${done ? `<section class="panel pad"><div class="head"><h2>结果</h2>${t.file ? btn("定位文件", "open", t.id, "soft") : ""}</div><div class="body result">${format(t.done.at(-1).result)}</div></section>` : ""}
 ${!running && !t.archived ? `<form id="continue" class="compose"><textarea id="note" aria-label="补充要求" rows="2" maxlength="4000" placeholder="${done ? "接下来还要做什么？" : "补充要求（可选）"}" ${done ? "required" : ""}></textarea><div class="head"><select title="更换本步助手" aria-label="执行助手" id="nextAgent"><option value="">${done ? "沿用 " + esc(t.agent) : "沿用原安排"}</option>${options("", false)}</select><button class="primary">${t.state === "error" ? "重试" : "继续"}</button></div></form>` : ""}
 ${!t.flow ? btn("存为工作流", "convert", t.id) : ""} ${!running ? btn(t.archived ? "恢复任务" : "归档任务", "archive", t.id) : ""}
 <h2>执行记录</h2>${t.steps.map((s, n) => `<details><summary>${n < i ? "✓" : n + 1 + "."}　${esc(s.agent)} · ${esc(s.text.slice(0, 55))}</summary><div class="body">${esc([s.text, t.done[n]?.result, t.done[n]?.decision, t.done[n]?.next].filter(Boolean).join("\n\n"))}</div></details>`).join("")}
 ${t.notes.length || t.memory || Object.keys(t.input).length || t.goal !== t.name ? `<details><summary>任务背景</summary><div class="body">${esc([t.goal, ...t.notes, t.memory, ...Object.entries(t.input).flat()].filter(Boolean).join("\n\n"))}</div></details>` : ""}</article>`;
}
let currentTask,
  quick = "",
  editing = null,
  quickAgent = "";
function header() {
  document
    .querySelectorAll("nav button")
    .forEach((b) =>
      b.classList.toggle(
        "on",
        b.dataset.go === (route === "detail" ? "tasks" : route),
      ),
    );
  $("#agents").textContent = ready ? db.default || "连接助手" : "检测助手…";
  $("#agents").classList.toggle("on", route === "agents");
}
async function render() {
  header();
  if (route === "detail") {
    currentTask = await api("detail", { id });
    main.innerHTML = detail(currentTask);
    return;
  }
  if (route === "home") {
    main.innerHTML =
      heading("今天想完成什么？") +
      `<form id="quick" class="compose"><textarea id="goal" maxlength="4000" rows="2" required placeholder="例如，把下周的新品发布拆成每天的待办清单" aria-label="任务要求">${esc(quick)}</textarea><div class="head">${ready && db.default ? `<select id="quickAgent" aria-label="本次助手">${options(quickAgent || db.default, false)}</select>` : "<small></small>"}<button class="primary" ${!ready ? "disabled" : ""}>${db.default ? "开始　↑" : "连接助手"}</button></div></form><div id="dashboard">${dashboard()}</div>`;
    if (ready && !db.default) $("#goal").required = false;
    return;
  }
  main.innerHTML =
    route === "flows"
      ? heading("工作流", primary("＋ 新建工作流", "new")) +
        `<section class="panel">${flowList()}</section>`
      : route === "tasks"
        ? taskPage()
        : route === "agents"
          ? agentPage()
          : localPage();
}
async function go(page, k = "") {
  if (page === "detail" && route !== "detail") back = route;
  route = page;
  id = k;
  if (page !== "tasks" && page !== "detail") filter = "";
  await render();
  window.scrollTo(0, 0);
}
async function sync() {
  db = await api("list");
  db.tasks.sort((a, b) => b.updated.localeCompare(a.updated));
}
async function refresh() {
  local = await api("refresh");
  ready = true;
  await sync();
  await render();
}
function show(html) {
  modal.innerHTML = `<div class="inner">${html}<p class="alert" role="alert"></p></div>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
const close = btn("取消", "close");
function step(s = { text: "", agent: "" }) {
  return `<div class="step"><textarea rows="2" aria-label="步骤要求" placeholder="这一步做什么？" maxlength="4000" required>${esc(s.text)}</textarea><div class="head"><select aria-label="这一步的助手">${options(s.agent)}</select><span>${btn("上移", "up")}${btn("下移", "down")}${btn("删除", "drop")}</span></div></div>`;
}
function editor(f = {}, existing = false) {
  editing = existing ? f : null;
  show(`<form id="editor">${heading(existing ? "编辑工作流" : "新建工作流", existing ? btn(f.paused ? "启用" : "停用", "toggle", f.id) : "")}
 <label>名称<input id="name" required maxlength="80" value="${esc(f.name)}" placeholder="例如，每周进度汇总"></label>
 <div id="steps">${(f.steps || [{}]).map((s) => step({ text: s.text || "", agent: s.agent || "" })).join("")}</div>
 ${btn("＋ 添加步骤", "add")}<details ${f.folder ? "open" : ""}><summary>自动读取文件夹${f.folder ? " · 已设置" : ""}</summary><div class="head"><input id="folder" aria-label="工作文件夹" placeholder="选择专用文件夹" value="${esc(f.folder)}">${btn("选择", "folder")}${btn("清除", "clear")}</div><small>每次启动读取此目录中的 TXT、MD、CSV，最多 20 份，共 75 KB。</small></details>
 <details><summary>目标和经验</summary><label>整体目标<textarea maxlength="4000" id="purpose" placeholder="默认使用工作流名称">${esc(f.goal === f.name ? "" : f.goal)}</textarea></label><label>下次沿用的做法<textarea id="memory" rows="4" maxlength="600" placeholder="完成任务后由助手更新，可在这里修改或清空">${esc(f.memory)}</textarea></label></details>
 <footer>${existing ? btn("移除", "remove", f.id, "danger") : ""}${close}<button class="primary">保存</button></footer></form>`);
}
async function launch(op, args) {
  const v = await api(op, args);
  if (v.proof) {
    pending = { op, args: { ...args, proof: v.proof } };
    const scope = v.scope,
      agents = [...new Set(scope.助手)].join("、");
    show(
      heading("发给 " + agents + "？") +
        `<p>${scope.助手.includes("Codex 联网") ? "会在网上搜索公开信息。" : ""}${v.external ? "仅发送可交给这些平台的内容。" : "将使用以下内容。"}</p><div class="body preview">${v.folder ? esc(v.folder) + "\n\n" : ""}${esc(
          Object.entries(scope)
            .filter(([k, x]) => k !== "助手" && x && Object.keys(x).length)
            .map(
              ([k, x]) =>
                k +
                "\n" +
                (typeof x === "string"
                  ? x
                  : Array.isArray(x)
                    ? x
                        .map((s) =>
                          typeof s === "string"
                            ? s
                            : Object.values(s).join("\n"),
                        )
                        .join("\n")
                    : Object.entries(x).flat().join("\n")),
            )
            .join("\n\n"),
        )}</div>${v.remember ? `<label><input type="checkbox" id="remember"> ${v.folder ? "以后允许这些助手自动读取并处理此目录的新文件" : "相同安排下自动发送，含更新后的经验"}</label>` : ""}<footer>${close}${primary("发送并开始", "confirm")}</footer>`,
    );
    return;
  }
  modal.close();
  if (route === "home" && !args.flow) {
    quick = "";
    quickAgent = "";
  }
  await sync();
  await go("detail", v.id);
}
async function start(args) {
  if (
    !args.agent &&
    !db.default &&
    !flow(args.flow)?.steps.every((s) => s.agent)
  ) {
    modal.close();
    return go("agents");
  }
  await launch("start", { ...args, request: crypto.randomUUID() });
}
async function action(a, k, b) {
  switch (a) {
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
      b.textContent = "检测中…";
      try {
        await refresh();
        say("已更新");
      } finally {
        b.textContent = "重新检测";
      }
      break;
    case "record": {
      const item = local.items[k];
      const v = await api("local", { group: item.group, id: item.id });
      context = item.name + "\n" + v.text;
      show(
        `<form id="record">${heading(item.name)}<div class="preview body">${esc(v.text || "仅有标题")}</div><textarea id="intent" required maxlength="4000" placeholder="想用这条记录做什么？" aria-label="接续要求"></textarea><footer>${close}<button class="primary">继续</button></footer></form>`,
      );
      break;
    }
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
        filter = "";
        await sync();
        await go(page);
      } else await action(a, k, b);
    });
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "quickAgent") quickAgent = e.target.value;
  if (e.target.id === "goal") quick = e.target.value;
  if (e.target.id === "search") {
    query = e.target.value;
    $("#records").innerHTML = localList();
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
    switch (e.target.id) {
      case "quick":
        return start({
          goal: $("#goal").value,
          agent: $("#quickAgent")?.value,
        });
      case "record":
        return start({ goal: $("#intent").value, context });
      case "editor": {
        const steps = Array.from(document.querySelectorAll(".step"), (el) => ({
          text: $("textarea", el).value,
          agent: $("select", el).value,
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
            (currentTask.state === "done" ? currentTask.agent : ""),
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
      say("连接已恢复");
    }
    fresh.tasks.sort((a, b) => b.updated.localeCompare(a.updated));
    db = fresh;
    if (before === JSON.stringify(db)) return;
    header();
    if (route === "detail" && task(id)?.rev !== currentTask.rev) await render();
    else if (route === "home") $("#dashboard").innerHTML = dashboard();
    else if (["tasks", "flows"].includes(route)) await render();
  } catch (e) {
    if (!offline)
      main.insertAdjacentHTML(
        "beforebegin",
        `<p id="offline" class="wrap notice">${esc(e.message)}</p>`,
      );
    offline = true;
  } finally {
    polling = false;
  }
}
act(async () => {
  try {
    await sync();
    await render();
    await refresh();
  } catch (e) {
    main.innerHTML = empty(esc(e.message));
    throw e;
  }
});
setInterval(tick, 1800);
