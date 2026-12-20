const $ = (s) => document.querySelector(s);
const esc = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const labels = {
  delivered: "已交付",
  plan: "等你确认",
  running: "执行中",
  ready: "已交付 · 可复核",
  done: "复核通过",
  disputed: "复核有异议",
  cancelled: "已取消",
  blocked: "后台未登录",
  unknown: "需要核对",
  invalid: "验收失败",
};
if (location.hash.startsWith("#access=")) {
  sessionStorage.setItem("access", location.hash.slice(8));
  history.replaceState(null, "", "/");
}
let token = sessionStorage.getItem("access"),
  data,
  timer;
async function api(op, body = {}) {
  const r = await fetch("/api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Desk": "local",
      "X-Preview": token,
    },
    body: JSON.stringify({ op, ...body }),
  });
  const v = await r.json();
  if (!r.ok) throw Error(v.error || "连接已变化，请刷新页面");
  return v;
}
const button = (id, text, primary = false) =>
  `<button data-action="${id}" class="${primary ? "primary" : ""}">${text}</button>`;
function table(rows) {
  return (
    "<table><tr><th>行号</th><th>用户编号</th><th>反馈原文</th></tr>" +
    rows
      .map(
        ([id, user, text]) =>
          `<tr id="row${id}"><td>${id}</td><td>${user || "缺失"}</td><td>${esc(text)}</td></tr>`,
      )
      .join("") +
    "</table>"
  );
}
function form(parent) {
  return `<section><label for="goal">本次目标 · 用户反馈分析</label><input id="goal" maxlength="160" value="${esc(parent?.goal || "从反馈中找出三个改进点，每条附原文和具体建议")}">
 <div class="line"><select id="sample" aria-label="反馈表">${Object.keys(
   data.tables,
 )
   .map(
     (k) =>
       `<option ${parent && k === { A: "B", B: "C", C: "A" }[parent.table] ? "selected" : ""} value="${k}">样表 ${k} · ${{ A: "桌面体验", B: "移动体验", C: "编号缺失" }[k]}</option>`,
   )
   .join("")}</select>${button("plan", "生成方案", true)}</div>
 <details><summary>查看本次原表</summary><div id="source"></div></details>
 <small>生成方案不消耗额度。请勿填写私人信息。</small></section>`;
}
function method() {
  return `<section><h2>反馈统计方法</h2>${data.method}。<p><small>同一人可能反馈多次。只影响以后新建的反馈分析方案。</small></p>
 <div class="line">${data.rule === "adopt" ? "已长期采纳 " + button("ask", "撤回采纳") : data.rule === "reject" ? "已拒绝，不自动套用 " + button("ask", "重新考虑") : button("adopt", "长期采纳") + button("reject", "不采用")}</div></section>`;
}
function cards(ps) {
  return (
    ps
      .map((p) =>
        p.kind === "text"
          ? noteCard(p)
          : `<section><div class="line"><a href="#${p.id}"><strong>${{ A: "桌面体验", B: "移动体验", C: "编号缺失" }[p.table]} · ${esc(p.goal)}</strong></a><span class="pill">${labels[p.state]}</span></div><small>样表 ${p.table} · ${p.report ? p.report.rows + " 条反馈 · " : ""}${p.updated.slice(0, 16).replace("T", " ")} · ${p.report ? "查看报告" : p.state === "plan" ? "核对范围并启动" : "查看进度"}</small></section>`,
      )
      .join("") || "<span>暂无项目</span>"
  );
}
function report(p) {
  const d = p.report;
  return `<section><div class="line"><b>反馈分析报告</b>${button("download", "保存报告")}</div><small role="status"></small><p>${d.rows} 条反馈 ${"people" in d ? " · " + (d.people === null ? "人数未知（编号缺失）" : d.people + " 人") : ""}　<span>本机已核对统计和引用</span></p>
 ${d.fixes.map(([id, q, a]) => `<article><strong>${esc(a)}</strong><br><a href="#${p.id}/${id}">${id}　「${esc(q)}」 ↗</a></article>`).join("")}</section>
 ${p.review ? `<section><h2>独立会话复核 · ${p.review.pass ? "通过" : "请核对"}</h2>${esc(p.review.note)}</section>` : ""}
 <div class="line">${p.state === "ready" ? "<span>新会话接收目标、统计口径、原表、报告和本轮经验</span>" + button("review", "仅执行复核 · 1 次调用", true) : ""}<a href="#next/${p.id}">沿用目标，换一张表 →</a></div>${method()}`;
}
function project(p) {
  const rule = p.rule ? data.method : "仅统计条数";
  return `<a href="#projects">← 全部项目</a><h1>${esc(p.goal)}</h1>
 <div class="line"><span>样表 ${p.table} · 版本 ${p.version}</span><span class="pill">${labels[p.state]}</span></div>
 ${p.parent ? `<p><a href="#${p.parent}">来源项目</a> · 仅沿用目标，原表和旧报告不随任务发送</p>` : ""}
 ${p.message ? `<p class="warn">${esc(p.message)}</p>` : ""}
 ${
   p.state === "plan"
     ? `<section><h2>确认执行方案</h2>① Codex 读取目标、统计口径和下方原表，给出三条建议。<br>② 本机核对统计和逐字引用。可再由 Codex 在新会话读取同一材料及报告，独立复核。
 ${p.methods ? "<pre>" + esc(p.methods) + "</pre>" : ""}<label><input type="checkbox" id="rule" ${p.rule ? "checked" : ""}> ${data.method}</label><small>${p.rule ? "已沿用长期方法，取消勾选仅影响本次" : "默认只统计条数，勾选仅本次有效"}</small>
 <p class="line"><select id="scope" aria-label="执行范围"><option value="all">整套流程 · 2 次调用</option><option value="analysis">只做分析 · 1 次调用</option></select>${button("start", "确认并执行", true)}</p><small>使用已登录的 Codex 额度，实际费用未知。</small></section>`
     : `<p><small>${rule}</small></p>`
 }
 ${p.state === "running" ? `<section class="line">${p.report ? "正在独立复核" : "正在分析反馈"}… ${button("cancel", "停止执行")}</section>` : ""}
 ${p.report ? report(p) : ""}
 <section><h2>原表 · ${p.table}</h2>${table(p.rows)}</section>
 ${p.runs.length ? `<details><summary>查看执行回执 · ${p.runs.length} 步</summary>${p.runs.map((r) => `<article>${r.step === "review" ? "复核" : "分析"} · ${esc(r.model || "等待回执")} · ${r.seconds ?? "—"} 秒 · ${r.tokens ?? "未知"} tokens<br><code>会话 ${esc(r.thread || "—")}<br>轮次 ${esc(r.turn || "—")}</code></article>`).join("")}</details>` : ""}`;
}
const route = () => location.hash.slice(1).split("/");
function render() {
  const [key, row] = route(),
    ps = Object.values(data.projects).sort((a, b) =>
      b.updated.localeCompare(a.updated),
    );
  const q = $("#search").value.trim().toLowerCase();

  document
    .querySelectorAll("nav a")
    .forEach((a) =>
      a.classList.toggle(
        "active",
        a.hash.slice(1) === (data.projects[key] ? "projects" : key),
      ),
    );
  $("#classic").hidden = !setup.classic && !library?.items.length;
  let html;
  if (q)
    html =
      "<h1>搜索结果</h1>" +
      cards(
        ps.filter((p) =>
          JSON.stringify([
            p.goal,
            p.source,
            p.answer,
            p.rows,
            p.report,
            p.review,
          ])
            .toLowerCase()
            .includes(q),
        ),
      ) +
      (data.method.includes(q) ? method() : "") +
      localCards(localRows(null, 60, q));
  else if (Object.hasOwn(data.projects, key)) {
    const current = data.projects[key];
    html =
      (current.kind === "text" ? notePage(current) : project(current)) +
      (current.state === "plan" || current.state === "running"
        ? ""
        : "<details><summary>长期经验" +
          (current.candidate && !current.decision ? " · 1 条新建议" : "") +
          "</summary>" +
          memoryPanel(current) +
          "</details>") +
      exchangePanel(current);
  } else if (key === "memory")
    html = "<h1>长期经验</h1>" + memoryPanel(null) + method();
  else if (Object.hasOwn(localLabels, key)) html = catalogPage(key);
  else if (key === "connect") html = connections();
  else if (key === "run") html = noteForm(null, false, data.flows?.[row]);
  else if (key === "demo") html = demo(row);
  else if (key === "draft") html = noteForm(data.projects[row]);
  else if (key === "sample") html = "<h1>反馈分析</h1>" + form();
  else if (key === "projects" || key === "history")
    html =
      '<div class="line"><h1>全部项目</h1><a href="#" class="btn">＋ 新建项目</a></div><div class="stack">' +
      (ps.length ? cards(ps) : "") +
      "</div>" +
      localHome() +
      localCards(localRows("tasks")) +
      localCards(localRows("sessions", 6));
  else if (key === "flow") html = flowsPage();
  else if (key === "next")
    html = "<h1>沿用目标，选择新材料</h1>" + form(data.projects[row]);
  else {
    const recent = ps.slice(0, 4);
    html =
      '<div class="hero"><h1>今天想完成什么？</h1><p>写下目标，让 AI 起草、复核，帮你改好每一版。</p></div>' +
      noteForm(null, true) +
      '<div class="center"><a href="#demo">试试反馈周报示例 →</a>　<span class="hint">无需登录</span></div>' +
      (Object.keys(data.flows || {}).length
        ? '<div class="line"><h2>我的工作流</h2><a href="#flow">查看全部 →</a></div><div class="tools">' +
          Object.entries(data.flows)
            .slice(0, 3)
            .map(
              ([id, f]) =>
                '<a class="btn" href="#run/' +
                id +
                '">▷　' +
                esc(f.name) +
                "</a>",
            )
            .join("") +
          "</div>"
        : "") +
      localHome() +
      (ps.length
        ? '<div class="stack"><div class="line"><h2>继续项目</h2><a href="#projects">全部项目 →</a></div>' +
          cards(recent) +
          "</div>"
        : "") +
      (localRows("sessions", 1).length
        ? '<div class="stack"><div class="line"><h2>最近会话</h2><a href="#sessions">查看全部 →</a></div>' +
          localCards(localRows("sessions", 3)) +
          "</div>"
        : "");
  }
  $("#view").innerHTML = html;
  bindNoteForm();
  if (composing && $("#target")) {
    $("#target").value = composing.target;
    $("#sourceText").value = composing.source;
    $("#materialText").hidden = !composing.visible;
    $("#pickStatus").textContent = composing.status;
    pickedKey = composing.pick;
    composing = null;
  }
  if ($("#sample")) {
    const show = () =>
      ($("#source").innerHTML = table(data.tables[$("#sample").value]));
    $("#sample").onchange = show;
    show();
  }
  if (row && data.projects[key]) {
    const tr = document.getElementById("row" + row);
    tr?.classList.add("focus");
    tr?.scrollIntoView({ block: "center" });
  }
}
function fail(e) {
  $("#error").textContent = e.message;
}
async function load() {
  clearTimeout(timer);
  try {
    if (!token) throw Error("请双击「LocalDesk.cmd」打开已授权的本机窗口。");
    if (!setup) setup = await api("engines");
    data = await api("list");
    if (!library) {
      try {
        library = await api("catalog");
      } catch (e) {
        library = { items: [], issues: ["本机资料未能载入：" + e.message] };
      }
    }
    render();
    if (data.projects[route()[0]]?.state === "running" && !$("#search").value)
      timer = setTimeout(load, 1200);
  } catch (e) {
    fail(e);
  }
}
onhashchange = () => {
  composing = null;
  $("#more").open = false;
  $("#search").value = "";
  $("#error").textContent = "";
  window.scrollTo(0, 0);
  load();
};
let composing;
$("#search").oninput = () => {
  if ($("#target"))
    composing = {
      target: $("#target").value,
      source: $("#sourceText").value,
      visible: !$("#materialText").hidden,
      status: $("#pickStatus").textContent,
      pick: pickedKey,
    };

  if (!$("#search").value) load();
  else if (data) render();
};
onkeydown = (e) => {
  if (e.ctrlKey && e.key === "Enter" && $("#target")) {
    e.preventDefault();
    document.querySelector('[data-action="draft"]').click();
  }
  if (e.ctrlKey && e.key === "k") {
    e.preventDefault();
    $("#search").focus();
  }
};
document.onclick = async (e) => {
  if (!e.target.closest("#more")) $("#more").open = false;
  const link = e.target.closest("a");
  if (link && link.hash === location.hash && $("#search").value) {
    $("#search").value = "";
    return load();
  }
  const b = e.target.closest("button");
  if (!b || !b.dataset.action) return;
  const action = b.dataset.action,
    [id, parent] = route(),
    p = data.projects[id];
  b.disabled = true;
  $("#error").textContent = "";
  try {
    if (await noteAction(action, p, b)) return;
    if (action === "plan") {
      const v = await api("plan", {
        goal: $("#goal").value,
        table: $("#sample").value,
        parent: id === "next" ? parent : "",
      });
      location.hash = v.id;
    } else if (action === "download") {
      const result = await api("export", { id, rev: p.rev });
      b.closest(".line").nextElementSibling.textContent =
        "已保存到 " + result.path;
    } else {
      if (["adopt", "reject", "ask"].includes(action))
        await api("rule", { value: action });
      else
        await api(action, {
          id,
          rev: p.rev,
          scope: $("#scope")?.value || "analysis",
          primary: $("#primary")?.value,
          third: $("#third")?.checked,
          reviewer: $("#reviewer")?.value,
          public: $("#public")?.checked,
          memoryRev: data.memoryRev || 0,
          rule: $("#rule")?.checked,
        });
      await load();
    }
  } catch (e) {
    fail(e);
  } finally {
    b.disabled = false;
  }
};
load();
