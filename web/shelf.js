"use strict";
const $ = (s) => document.querySelector(s),
  main = $("main"),
  modal = $("dialog");
const key = new URLSearchParams(location.hash.slice(1)).get("access");
if (key) {
  sessionStorage.desk = key;
  history.replaceState(null, "", "/");
}
let cn = navigator.language.toLowerCase().startsWith("zh"),
  lib,
  local = {},
  machine = {},
  cloud = {},
  db = {},
  tools = [],
  flows = [],
  logs = [],
  plans = [],
  page = "tools",
  selected = "",
  q = "",
  tab = "",
  historyTool = "",
  from = "",
  to = "",
  busy = false,
  notice,
  edit,
  dragging;
const T = (zh, en) => (cn ? zh : en);
const E = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const B = (a, label, k = "", cls = "") =>
  '<button type="button" data-a="' +
  a +
  '" data-k="' +
  E(k) +
  '" class="' +
  cls +
  '">' +
  E(label) +
  "</button>";
const P = (a, label, k) => B(a, label, k, "primary");
const H = (t) => "<h3>" + E(t) + "</h3>";
const empty = (t) => '<p class="empty">' + E(t) + "</p>";
const field = (label, name, value = "", area = false) =>
  "<label>" +
  E(label) +
  (area
    ? '<textarea rows="5" name="' + name + '">' + E(value) + "</textarea>"
    : '<input name="' + name + '" value="' + E(value) + '">') +
  "</label>";
const pick = (name, list, val) =>
  '<select aria-label="' +
  name +
  '" name="' +
  name +
  '">' +
  list
    .map(
      ([k, v]) =>
        '<option value="' +
        E(k) +
        '" ' +
        (val === k ? "selected" : "") +
        ">" +
        E(v) +
        "</option>",
    )
    .join("") +
  "</select>";
const I = (k) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
  ({
    tools: "M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z",
    flows: "M3 3h7v7H3zM14 14h7v7h-7zM6 10v7h8M10 6h7v4",
    discover: "M12 3a9 9 0 1 0 .01 0M16 8l-2 6-6 2 2-6z",
    history: "M4 10a8 8 0 1 1 1 7M4 4v6h6M12 7v6l3 2",
    settings: "M5 4v16M19 4v16M12 4v16M3 8h4M10 16h4M17 10h4",
    web: "M12 3a9 9 0 1 0 .01 0M3 12h18M12 3c-5 5-5 13 0 18 5-5 5-13 0-18",
    folder: "M3 6h7l2 2h9v12H3zM4 4h6",
    page: "M3 4h18v16H3zM3 9h18M6 6.5h1m2 0h1",
    app: "M5 4h14v16H5zM8 8h8m-8 4h8m-8 4h5",
    search: "M10 3a7 7 0 1 0 .01 0M15 15l6 6",
  }[k] || "M5 4h14v16H5zM8 8h8m-8 4h8m-8 4h5") +
  '"/></svg>';
const badge = (x) =>
  '<i class="tile c' +
  ([...x.name].reduce((a, b) => a + b.charCodeAt(0), 0) % 5) +
  '">' +
  I(x.mode || "flows") +
  "</i>";
const same = (x, y) => x && y && x.toLowerCase() === y.toLowerCase();
const tool = (k) => tools.find((x) => x.key === k),
  star = (k) => lib.stars.includes(k),
  hidden = (k) => lib.hidden.includes(k);
const date = (s) => s?.slice(0, 16).replace("T", " ") || "";
const join = (a) => a.filter(Boolean).join(" · ");
const line = (name, desc = "", action = "") =>
  '<div class="line"><div><b>' +
  E(name) +
  "</b><small>" +
  E(desc) +
  "</small></div>" +
  action +
  "</div>";
const matches = (...a) =>
  a.join(" ").toLowerCase().includes(q.toLowerCase().trim());
function say(s) {
  clearTimeout(notice);
  $("#toast").hidden = false;
  $("#toast").textContent = s;
  notice = setTimeout(() => ($("#toast").hidden = true), 3900);
}
function show(title, content, submit = "") {
  modal.innerHTML =
    '<form><div class="bar"><h2>' +
    E(title) +
    "</h2>" +
    B("close", "×") +
    "</div>" +
    content +
    (submit
      ? '<footer><button class="primary">' + E(submit) + "</button></footer>"
      : "") +
    '<p id="error"></p></form>';
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
async function api(op, args = {}) {
  const r = await fetch("/api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Preview": sessionStorage.desk,
      "X-Desk": "local",
    },
    body: JSON.stringify({ op, ...args }),
  });
  const d = await r.json();
  if (!r.ok)
    throw Error(
      cn
        ? d.error || "请重新打开应用"
        : "Unable to complete this action. Check the location, permissions or connection.",
    );
  return d;
}
async function act(fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (e) {
    let msg = e.message || T("操作失败", "Action failed");
    if (modal.open) $("#error").textContent = msg;
    else say(msg);
  } finally {
    busy = false;
  }
}
function derive() {
  cn = lib.prefs.lang
    ? lib.prefs.lang === "zh"
    : navigator.language.toLowerCase().startsWith("zh");
  plans = [...(machine.plans || []), ...(cloud.plans || [])];
  const groups = machine.groups || [];
  tools = lib.items.map((x) => ({
    ...x,
    g: groups.find((g) => g.id === x.bridge),
  }));
  for (const g of groups)
    if (!tools.some((x) => x.g === g))
      tools.push({
        name: g.name,
        key: "g:" + g.id,
        g,
        purpose: g.summary,
        category: g.section,
      });
  for (const x of tools) {
    x.related = plans.filter(
      (p) =>
        x.schedules?.includes(p.name) ||
        x.g?.plans.some((v) =>
          [p.name, p.key, p.path?.split("/").pop()].includes(v),
        ),
    );
    x.files = x.g?.files || [];
    x.members = tools.filter((y) => lib.merged[y.key] === x.key);
  }
  const imported = groups
    .filter((g) => g.steps?.length)
    .map((g) => ({
      name: g.name,
      purpose: g.summary,
      id: "group-" + g.id,
      steps: g.steps.map((title, i) => ({
        title,
        tool: tools.find((x) => x.g === g)?.key,
        agent: "",
        prompt: g.choices?.[i]?.hint || "",
        file: "",
      })),
    }));
  for (const f of [...(db.flows || []), ...(db.legacy || [])])
    imported.push({
      id: "old-" + f.id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 90),
      name: f.name,
      purpose: f.goal,
      steps: f.steps.map((s, i) => ({
        title: s.text.slice(0, 55),
        prompt: s.text,
        agent: s.agent || "",
      })),
    });
  flows = Object.values({
    ...Object.fromEntries(imported.map((f) => [f.id, f])),
    ...lib.workflows,
  });
  const all = [
    ...(db.tasks || [])
      .filter((t) => !t.archived)
      .map((t) => ({
        ...t,
        group: t.native?.group,
        time: t.updated,
        local: true,
      })),
    ...(machine.events || []),
    ...(cloud.events || []),
  ].sort((a, b) => String(b.time).localeCompare(String(a.time)));
  const batches = new Map();
  for (const e of all) {
    let x =
      tools.find((x) => e.group && x.g?.id === e.group) ||
      tools.find(
        (x) =>
          e.plan &&
          x.schedules?.includes(plans.find((p) => p.id === e.plan)?.name),
      ) ||
      tools.find((x) => x.related.some((p) => p.id === e.plan));
    if (!x && !e.local && !e.plan) continue;
    if (!x && e.local && !e.flow && !e.file && !e.index) continue;

    const day = e.time?.slice(0, 10) || "",
      id = x?.key || e.flow || e.plan || e.name;
    const k = JSON.stringify([id, day, e.run || e.batch || ""]);
    if (!batches.has(k))
      batches.set(k, {
        id,
        name: x?.name || e.name.slice(0, 48),
        time: e.time,
        day,
        rows: [],
      });
    const b = batches.get(k);
    if (!b.rows.some((r) => r.name === e.name && r.time === e.time))
      b.rows.push(e);
  }
  logs = [...batches.values()];
}
function organize() {
  const roots = {
    projects: lib.candidates.slice(0, 60).map((c) => [c.ref, c.path]),
    known: lib.items.map((x) => [x.id, x.name]),
    skills: (local.skills || [])
      .filter((s) => ["个人", "项目"].includes(s.kind))
      .map((s) => s.name),
    plans: plans.map((p) => p.name),
  };
  return (
    T(
      "请帮我整理用 AI 做过的工具和工作流，直接登记到 LocalDesk。",
      "Organize my reusable AI-built tools and workflows in LocalDesk.",
    ) +
    "\n" +
    T(
      "优先用 localdesk-register，按以下格式写入本机私有文件。只读调查助手项目索引、常用工作区、技能说明、已有计划与下面的候选位置。核查实际用途、入口与输出，区分工具、工作流和技能。跳过一次性文件和重复副本。不要运行项目、改计划或上传资料。",
      "Use localdesk-register if available. Inspect your project indexes, workspaces, skill guides, schedules and the hints below read-only. Verify actual purpose, launch file and results. Separate tools, workflows and skills. Skip temporary files and duplicates. Never run projects, change schedules or publish data.",
    ) +
    "\n" +
    JSON.stringify(roots) +
    "\n" +
    T(
      "请直接写入 UTF-8 JSON，保留已有条目和稳定 id，更新同一条。",
      "Write UTF-8 JSON directly here. Preserve existing entries, reuse IDs and update in place.",
    ) +
    "\n" +
    lib.inbox +
    "\\library.json\n" +
    '{"tools":[{"id":"stable-slug","name":"…","purpose":"…","root":"absolute local folder","entry":"index.html","output":"reports","skills":[],"schedules":[],"handoff":"…"}],"workflows":[{"id":"stable-flow","name":"…","purpose":"…","steps":[{"title":"…","tool":"stable-slug","agent":"…","prompt":"…","file":"…"}]}]}\n' +
    T(
      "优先将项目编号 project-… 原样用作 root，其他目录须核对绝对路径。确认入口存在，未生成成果时不要填 output。只登记可验证的步骤。入口为相对文件名或 HTTPS 地址，文件与输出目录为相对路径。技能和计划用原名，未知字段省略，不含命令、密钥和私人内容。",
      "Prefer the exact project-… reference as root. For other projects verify the absolute folder. Verify the entry, omit output unless the directory exists. Use only verified tools and steps in their real order. Entry is a relative file or HTTPS URL. Output and step files are relative. Match exact skill and schedule names. Omit unknown fields, commands, secrets and private content.",
    )
  );
}
function titles() {
  return {
    tools: T("我的工具", "My tools"),
    flows: T("工作流", "Workflows"),
    discover: T("发现项目", "Discover"),
    history: T("历史成果", "History"),
    settings: T("设置", "Settings"),
  };
}
function render() {
  derive();
  document.documentElement.lang = cn ? "zh-CN" : "en";
  const nav = (k) =>
    '<button data-a="go" data-k="' +
    k +
    '" class="' +
    (k === page ? "active" : "") +
    '">' +
    I(k) +
    titles()[k] +
    "</button>";
  $("nav").innerHTML = ["tools", "flows", "discover", "history"]
    .map(nav)
    .join("");
  $("#foot").innerHTML =
    nav("settings") + "<small>LocalDesk　3.0 Beta 2</small>";
  $("header").innerHTML =
    "<h1>" +
    titles()[page] +
    "</h1><div>" +
    B("refresh", T("刷新", "Refresh")) +
    (page === "tools"
      ? P("add", T("＋ 添加工具", "+ Add tool"))
      : page === "flows"
        ? P("editFlow", T("＋ 新建工作流", "+ New workflow"))
        : page === "discover"
          ? P("organize", T("让 AI 帮我整理", "Organize with AI"))
          : "") +
    "</div>";
  if (page === "settings") {
    main.innerHTML = settings();
    return;
  }
  const welcome = page === "tools" && !lib.prefs.welcome && !tools.length;
  if (welcome) {
    main.innerHTML = welcomeView();
    return;
  }
  main.innerHTML =
    '<div class="search">' +
    I("search") +
    '<input id="search" type="search" placeholder="' +
    T("搜索名称、用途或内容", "Search by name, purpose or content") +
    '" value="' +
    E(q) +
    '"><kbd>Ctrl K</kbd></div><div id="view"></div>';
  draw();
}
function draw() {
  const v = $("#view");
  if (!v) return;
  if (page === "history") {
    v.innerHTML = historyView();
    return;
  }
  if (page === "discover") {
    v.innerHTML = discover();
    return;
  }
  let rows = (
    page === "tools" ? tools.filter((x) => !tool(lib.merged[x.key])) : flows
  ).filter(
    (x) =>
      !hidden(x.key || x.id) &&
      matches(
        x.name,
        x.purpose,
        x.category,
        x.skills,
        x.creator,
        x.g?.skills,
        x.steps?.map((s) => s.title),
        x.members?.map((y) => y.name),
      ),
  );
  const cats =
    page === "tools"
      ? [...new Set(rows.map((x) => x.category).filter(Boolean))]
      : [];
  let filters = "";
  if (page === "tools") {
    filters =
      '<div class="tabs">' +
      [
        ["", T("全部", "All")],
        ["*", T("收藏", "Favorites")],
        ["~", T("最近使用", "Recent")],
        ...cats.map((c) => [c, c]),
      ]
        .map(([k, v]) => B("tab", v, k, k === tab ? "active" : ""))
        .join("") +
      "</div>";
    rows = rows
      .filter(
        (x) =>
          !tab ||
          (tab === "*"
            ? star(x.key)
            : tab === "~"
              ? lib.recent[x.key]
              : x.category === tab),
      )
      .sort((a, b) =>
        tab === "~"
          ? String(lib.recent[b.key]).localeCompare(lib.recent[a.key])
          : Number(star(b.key)) - Number(star(a.key)),
      );
  }
  const active = rows.find((x) => (x.key || x.id) === selected) || rows[0];
  selected = active?.key || active?.id || "";
  v.innerHTML =
    filters +
    (lib.invalid.length || lib.issues.length
      ? empty(
          T("部分登记无法读取，请检查", "Check registration files") +
            " · " +
            [
              ...lib.invalid,
              ...lib.issues.map((t) => (cn ? t : t.split(" ")[0])),
            ]
              .map((t) => t)
              .join(", "),
        )
      : "") +
    (!active
      ? empty(
          q || tab
            ? T("没有匹配项", "No matches")
            : page === "flows"
              ? T(
                  "新建一个可重复使用的流程，或请助手整理已有步骤。",
                  "Create a workflow or ask your agent to register one.",
                )
              : "",
        ) +
        B("go", T("发现项目", "Discover projects"), "discover") +
        B("organize", T("让 AI 帮我整理", "Organize with AI"))
      : '<div class="split"><section>' +
        rows
          .map((x) => {
            let k = x.key || x.id;
            return (
              '<div class="row ' +
              (selected === k ? "selected" : "") +
              '"><button class="body" data-a="select" data-k="' +
              E(k) +
              '">' +
              badge(x) +
              "<span><b>" +
              E(x.name) +
              (star(k) ? " ★" : "") +
              "</b><small>" +
              E(x.purpose || x.root || "") +
              "</small></span></button>" +
              (x.key
                ? use(x)
                : B("select", x.steps.length + T(" 步", " steps"), k)) +
              "</div>"
            );
          })
          .join("") +
        '</section><section id="panel">' +
        (active.key ? details(active) : workflow(active)) +
        "</section></div>");
}
function use(x) {
  const a = x.g?.actions.find((a) => !a.warning);
  if (a) return B("native", a.label, a.id, "outline");
  if (x.g?.choices?.length)
    return B("choice", T("准备提示词", "Get prompt"), x.key, "outline");
  if (!x.root) return B("select", T("详情", "Details"), x.key);
  return B(
    x.problem ? "repair" : "launch",
    x.problem
      ? T("检查入口", "Check")
      : x.mode === "app"
        ? T("启动", "Run")
        : T("打开", "Open"),
    x.key,
    "outline",
  );
}
function details(x) {
  const g = x.g,
    rows = logs.filter((b) => b.id === x.key);
  return (
    '<div class="bar">' +
    badge(x) +
    "<div>" +
    B(
      "star",
      star(x.key) ? T("★ 已收藏", "★ Saved") : T("☆ 收藏", "☆ Save"),
      x.key,
    ) +
    B("menu", "•••", x.key) +
    "</div></div><h2>" +
    E(x.name) +
    "</h2><p>" +
    E(x.purpose) +
    '</p><div class="buttons">' +
    use(x) +
    B("prompt", T("继续维护", "Continue work"), x.key) +
    (x.root && x.mode !== "folder"
      ? B("project", T("项目目录", "Folder"), x.key)
      : "") +
    "</div>" +
    (x.problem
      ? empty(
          cn
            ? x.problem
            : "Check the launch file, folder or required runtime. " +
                x.requires.join(", "),
        )
      : "") +
    x.members.map((y) => line(y.name, y.purpose, use(y))).join("") +
    (g?.actions.length > 1
      ? "<details><summary>" +
        T("其他操作", "More actions") +
        "</summary>" +
        g.actions
          .filter((a) => a.warning || a !== g.actions.find((b) => !b.warning))
          .map((a) => B("native", a.label, a.id))
          .join("") +
        "</details>"
      : "") +
    (x.output || x.files.length
      ? H(T("成果与文件", "Outputs")) +
        x.files
          .slice(0, 4)
          .map((f) => B("asset", f.name, f.id, "file"))
          .join("") +
        (x.files.length > 4
          ? B("files", T("全部文件", "All files"), x.key)
          : "") +
        (x.latest || []).map((f) => B("result", f, f, "file")).join("") +
        (x.outputIssue
          ? empty(T("找不到成果目录", "Output folder not found"))
          : x.output
            ? B("output", T("打开成果目录", "Open output folder"), x.key)
            : "")
      : "") +
    (x.related.length
      ? H(T("自动运行", "Automation")) + x.related.map(planLine).join("")
      : "") +
    (rows.length
      ? H(T("历史成果", "History")) +
        rows.slice(0, 3).map(batchButton).join("") +
        B("history", T("查看全部 →", "View all →"), x.key)
      : "") +
    (g?.steps.length
      ? B("workflow", T("查看工作流 →", "See workflow →"), "group-" + g.id)
      : "") +
    "<details><summary>" +
    T("项目资料", "Project details") +
    "</summary><p>" +
    E(
      [
        x.root,
        x.entry,
        x.creator,
        x.handoff,
        ...(x.skills || []),
        ...(g?.skills || []),
      ]
        .filter(Boolean)
        .join("\n"),
    ) +
    "</p></details>"
  );
}
function planLine(p) {
  return line(
    p.name,
    join([
      p.source,
      p.status === "ACTIVE"
        ? T("已启用", "Enabled")
        : p.status === "PAUSED"
          ? T("已暂停", "Paused")
          : p.status,
      p.next ? T("下次 ", "Next ") + date(p.next) : "",
      p.last ? T("上次 ", "Last ") + date(p.last) : "",
    ]),
  );
}
function workflow(f) {
  return (
    '<div class="bar">' +
    B("editFlow", T("编辑步骤", "Edit steps"), f.id) +
    B("hide", T("隐藏", "Hide"), f.id) +
    "</div><h2>" +
    E(f.name) +
    "</h2><p>" +
    E(f.purpose) +
    "</p>" +
    f.steps
      .map((s, i) => {
        const x = tool(s.tool) || tool("tool:" + s.tool?.toLowerCase());
        return (
          '<div class="step"><em>' +
          (i + 1) +
          "</em><div><b>" +
          E(s.title) +
          "</b><small>" +
          E(join([x?.name, s.agent])) +
          "</small>" +
          (s.prompt
            ? "<p>" +
              E(s.prompt) +
              "</p>" +
              B("stepPrompt", T("查看并复制", "Edit & copy"), i)
            : "") +
          (x ? B("see", T("查看工具", "View tool"), x.key) : "") +
          (x && s.file ? B("stepFile", s.file, i) : "") +
          (s.tool && !x
            ? empty(
                T(
                  "未找到关联工具，请编辑步骤",
                  "Linked tool missing. Edit this step.",
                ),
              )
            : "") +
          "</div></div>"
        );
      })
      .join("")
  );
}
function batchButton(b) {
  return B(
    "batch",
    join([
      b.day,
      b.name === b.rows[0].name ? "" : b.rows[0].name.slice(0, 48),
      b.rows.length > 1 ? b.rows.length + T(" 项", " items") : "",
    ]),
    logs.indexOf(b),
    "file",
  );
}
function historyView() {
  const rows = logs.filter(
    (b) =>
      (!historyTool || historyTool === b.id) &&
      (!from || from <= b.day) &&
      (!to || b.day <= to) &&
      matches(b.name, ...b.rows.map((r) => r.name + " " + (r.body || ""))),
  );
  return (
    '<div class="filters">' +
    pick(
      "tool",
      [
        ["", T("全部工具", "All tools")],
        ...new Map(logs.map((x) => [x.id, x.name])),
      ],
      historyTool,
    ) +
    '<input aria-label="From" name="from" type="date" value="' +
    E(from) +
    '"> – <input aria-label="To" name="to" type="date" value="' +
    E(to) +
    '">' +
    B("reset", T("重置", "Reset")) +
    "</div>" +
    (rows
      .map((b) =>
        line(
          b.name,
          join([
            b.day,
            b.name === b.rows[0].name ? "" : b.rows[0].name.slice(0, 48),
            b.rows.length > 1 ? b.rows.length + T(" 项", " items") : "",
          ]),
          B("batch", T("查看", "View"), logs.indexOf(b), "outline"),
        ),
      )
      .join("") || empty(T("没有匹配的成果", "No matching results")))
  );
}
function discover() {
  const candidates = lib.candidates
    .map((c, i) =>
      matches(c.title, c.path)
        ? line(c.title, c.path, B("pin", T("加入", "Add"), i, "outline"))
        : "",
    )
    .join("");
  const skills = (local.skills || []).filter((s) =>
    matches(s.name, s.description),
  );
  return (
    H(T("项目线索", "Project candidates")) +
    B("folder", T("选择项目文件夹", "Choose project folder")) +
    (candidates ||
      empty(T("暂时没有未登记项目", "No additional projects found"))) +
    "<details " +
    (q ? "open" : "") +
    "><summary>" +
    T("技能", "Skills") +
    " · " +
    skills.length +
    "</summary>" +
    skills
      .map((s) =>
        line(
          s.name,
          [...new Set(s.copies.map((c) => c.host))].join(", "),
          B("skill", T("查看", "View"), s.copies[0].id),
        ),
      )
      .join("") +
    "</details><details><summary>" +
    T("原有计划", "Existing schedules") +
    "</summary>" +
    plans
      .filter((p) => matches(p.name, p.source))
      .map(planLine)
      .join("") +
    "</details>"
  );
}
function settings() {
  return (
    H(T("语言", "Language")) +
    pick(
      "language",
      [
        ["zh", "简体中文"],
        ["en", "English"],
      ],
      cn ? "zh" : "en",
    ) +
    H(T("助手与登记技能", "Assistants & registration skill")) +
    Object.entries(lib.hosts)
      .map(([k, installed]) =>
        line(
          k,
          local.engines[k]
            ? T("检测到命令行组件", "CLI detected")
            : T("未检测到兼容命令行", "Compatible CLI not detected"),
          installed
            ? T("已安装技能", "Skill installed")
            : B("install", T("安装登记技能", "Install skill"), k, "outline"),
        ),
      )
      .join("") +
    H(T("整理记录", "Organization")) +
    B("organize", T("复制整理指令", "Organize with AI")) +
    (lib.undoBatch ? B("undo", T("撤销最近一次登记", "Undo last batch")) : "") +
    [...tools, ...flows]
      .filter((x) => hidden(x.key || x.id) || lib.merged[x.key])
      .map((x) =>
        line(
          x.name,
          lib.merged[x.key] ? T("已合并", "Merged") : T("已隐藏", "Hidden"),
          B(
            lib.merged[x.key] ? "unmerge" : "hide",
            T("恢复", "Restore"),
            x.key || x.id,
          ),
        ),
      )
      .join("") +
    H(T("来源 · 仅读取原计划", "Sources · read-only schedules")) +
    [...(machine.sources || []), ...(cloud.sources || [])]
      .map((s) =>
        line(
          s.name,
          cn
            ? s.status
            : s.status
                .replace("未接入", "Not connected")
                .replace("读取失败", "Read failed")
                .replace("部分不可读", "Partial data")
                .replace("个工作流", "workflows")
                .replace("个计划", "schedules")
                .replace("条记录", "records"),
        ),
      )
      .join("")
  );
}

function welcomeView() {
  return (
    "<article><h2>" +
    T("找回你用 AI 创造的工具。", "Rediscover what you built with AI.") +
    "</h2><p>" +
    T(
      "把整理指令发给常用助手，登记的工具和工作流会自动出现在这里。",
      "Send the instructions to your assistant. Registered tools and workflows appear here automatically.",
    ) +
    "</p>" +
    P("copyOrg", T("复制整理指令", "Copy instructions")) +
    B("later", T("稍后再说", "Later")) +
    "</article>" +
    H(T("在这台电脑上", "On this computer")) +
    line(
      T("发现项目", "Discover"),
      cn
        ? lib.candidates.length +
            " 个候选项目 · " +
            (local.skills?.length || 0) +
            " 项技能"
        : lib.candidates.length +
            (lib.candidates.length === 1 ? " candidate · " : " candidates · ") +
            (local.skills?.length || 0) +
            (local.skills?.length === 1 ? " skill" : " skills"),
      B("go", T("查看", "Browse"), "discover", "outline"),
    ) +
    B("folder", T("选择文件夹", "Choose folder"))
  );
}
