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
  plans = [],
  page = "home",
  selected = "",
  q = "",
  tab = "",
  historyTool = "",
  from = "",
  to = "",
  busy = false,
  notice;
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
const same = (x, y) => x && y && lower(x) === lower(y);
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
  if (busy) return say(T("正在处理，请稍候", "Please wait…"));
  busy = true;
  try {
    await fn();
  } catch (e) {
    let msg =
      (!(e instanceof TypeError) &&
        !(e instanceof ReferenceError) &&
        !/Traceback|Error:|undefined|WinError|Errno/.test(e.message) &&
        e.message) ||
      T(
        "未完成，请刷新后重试或检查文件位置",
        "Refresh and check the file location.",
      );
    if (modal.open) $("#error").textContent = msg;
    else say(msg);
  } finally {
    busy = false;
  }
}

let skills = [],
  results = [],
  source = "",
  host = "",
  scope = "",
  target = "",
  loading = false;
const pages = () => ({
  home: T("首页", "Home"),
  work: T("我的工作", "My work"),
  skills: "Skills",
  results: T("成果", "Results"),
  settings: T("设置", "Settings"),
});
const icon = {
  home: "tools",
  work: "flows",
  skills: "app",
  results: "page",
  settings: "settings",
};
const lower = (v) =>
  String(v ?? "")
    .toLowerCase()
    .trim();
const short = (s, n = 65) =>
  String(s || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, n);
const label = (s) =>
  short(String(s || "").split(/\n| · |。|#[0-9]+|\d{4}-\d\d-\d\d/)[0], 38);
const sources = () => ({
  personal: T("自己创建", "Created"),
  installed: T("已安装", "Installed"),
  project: T("项目技能", "Project"),
  unknown: T("本地技能", "Local"),
  builtin: T("内置", "Built-in"),
  cache: T("插件缓存", "Plugin cache"),
});
function say(s, key = "") {
  clearTimeout(notice);
  const t = $("#toast");
  t.hidden = false;
  t.innerHTML = E(s) + (key ? B("hide", T("撤销", "Undo"), key) : "");
  notice = setTimeout(() => (t.hidden = true), key ? 6500 : 2600);
}
const skill = (k) => skills.find((x) => x.key === k);
const workFor = (k) =>
  tool(k) ||
  tool(lib.aliases[k]) ||
  tool("tool:" + lower(k)) ||
  tool(lib.aliases["tool:" + lower(k)]);
function derive() {
  cn = lib.prefs.lang
    ? lib.prefs.lang === "zh"
    : /^zh/i.test(navigator.language);
  plans = [...(machine.plans || []), ...(cloud.plans || [])];
  skills = (local.skills || [])
    .map((s) => {
      const key = "skill:" + s.id,
        l = lib.links[key] || {};
      const copies = s.copies
        .filter(
          (c, i, a) =>
            a.findIndex((v) => v.host === c.host && v.path === c.path) === i,
        )
        .map((c) => ({
          ...c,
          agent: c.host.split(" · ")[0],
        }));
      const src = (c) =>
        c.kind === "内置"
          ? "builtin"
          : c.cached
            ? "cache"
            : c.origin || c.kind === "插件"
              ? "installed"
              : c.kind === "项目"
                ? "project"
                : "unknown";
      const type = ["personal", "installed"].includes(l.source)
        ? l.source
        : ["installed", "project", "unknown", "cache", "builtin"].find((t) =>
            copies.some((c) => src(c) === t),
          );
      const desc = l.purpose || s.description;
      return {
        ...s,
        key,
        copies,
        type,
        evidence: l.evidence,
        raw: s.name,
        name: l.name || s.title || s.name,
        purpose: desc,
        agents: [...new Set(copies.map((c) => c.agent))],
        mode: "app",
      };
    })
    .sort(
      (a, b) =>
        Number(star(b.key)) - Number(star(a.key)) ||
        Object.keys(sources()).indexOf(a.type) -
          Object.keys(sources()).indexOf(b.type),
    );
  const groups = machine.groups || [];
  tools = lib.items.map((x) => ({
    ...x,
    g: groups.find((g) => g.id === x.bridge),
  }));
  for (const g of groups)
    if (!tools.some((x) => x.g === g))
      tools.push({ key: "g:" + g.id, name: g.name, purpose: g.summary, g });
  for (const c of lib.candidates)
    if (!tools.some((t) => lower(t.root) === lower(c.path)))
      tools.push({
        key: c.ref,
        name: c.title,
        root: c.path,
        candidate: true,
        mode: "folder",
        purpose: T("本地项目", "Local project"),
      });
  for (const x of tools) {
    x.steps = [];
    x.extras = [];
    x.related = plans.filter(
      (p) =>
        x.schedules?.includes(p.name) ||
        x.g?.plans?.some((v) =>
          [p.name, p.key, p.path?.split("/").pop()].includes(v),
        ),
    );
    x.files = x.g?.files || [];
    if (x.g?.steps?.length) {
      const key = "group-" + x.g.id;
      x.steps = x.g.steps.map((t, i) => ({
        title: label(t),
        prompt: x.g.choices?.[i]?.hint,
        choice: x.g.choices?.[i],
      }));
      x.stepKey = key;
    }
  }
  const legacy = [...(db.flows || []), ...(db.legacy || [])].map((f) => ({
    id: "old-" + f.id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 90),
    name: f.name,
    purpose: f.goal,
    steps: f.steps.map((s) => ({
      title: label(s.text),
      prompt: s.text,
      agent: s.agent,
    })),
  }));
  const sequences = Object.values({
    ...Object.fromEntries(legacy.map((f) => [f.id, f])),
    ...lib.workflows,
  });
  const seen = new Map();
  for (const f of sequences) {
    const key = f.id,
      l = lib.links[key] || {},
      steps = f.steps.map((s) => ({
        ...s,
        title: label(s.title) || T("使用指令", "Instructions"),
      }));
    const refs = [
      ...new Set(steps.map((s) => workFor(s.tool)).filter(Boolean)),
    ];
    const sig = JSON.stringify([
      lower(f.name),
      steps.map((s) => [
        lower(s.title),
        lower(s.tool),
        lower(s.prompt),
        s.file,
        s.agent,
      ]),
    ]);
    let owner =
      workFor(l.work || f.work) ||
      tool(lib.merged[key]) ||
      seen.get(sig) ||
      tools.find((t) => t.stepKey === key);
    if (
      !owner &&
      refs.length === 1 &&
      steps.every((s) => workFor(s.tool) === refs[0])
    )
      owner = refs[0];
    if (!owner) {
      owner = {
        key,
        name: f.name,
        purpose: f.purpose,
        steps: [],
        related: [],
        files: [],
        extras: [],
        mode: "flows",
      };
      tools.push(owner);
    }
    if (!seen.has(sig)) {
      if (owner.stepKey === key || !owner.steps.length) {
        owner.steps = steps;
        owner.stepKey = key;
      } else owner.extras.push({ key, name: f.name, steps });
      seen.set(sig, owner);
    }
  }
  for (const x of tools) {
    const l = lib.links[x.key] || {};
    x.name = lib.edits?.[x.key]?.name || l.name || x.name;
    x.purpose = lib.edits?.[x.key]?.purpose || l.purpose || x.purpose;
    const names = [
      ...(x.skills || []),
      ...(l.skills || "").split(","),
      ...(x.g?.choices || []).map((c) => c.skill),
    ]
      .map(lower)
      .filter(Boolean);
    x.linked = skills.filter((s) => names.includes(lower(s.raw)));
    x.members = tools.filter(
      (y) =>
        lib.merged[y.key] === x.key ||
        (y.candidate && lib.links[y.key]?.work === x.key),
    );
  }
  results = [];
  const paths = new Set();
  for (const x of tools) {
    for (const f of [
      ...x.files,
      ...(x.latest || []).map((file) => ({
        file,
        name: file,
        path: x.root + "\\" + x.output + "\\" + file,
      })),
    ]) {
      const path = lower(f.path).replaceAll("/", "\\");
      if (
        !path ||
        paths.has(path) ||
        !/\.(docx|xlsx|pptx|pdf|md|html|txt|csv|png|jpg|jpeg|webp|mp4|mp3|wav)$/.test(
          path,
        ) ||
        /(^|\\)(~|\.|_tmp)|\b(debug|temp|log|trace)\b|\.tmp\./i.test(path)
      )
        continue;
      paths.add(path);
      results.push({
        work: x,
        id: f.id || x.key,
        file: f.file || "",
        name: f.name,
        path: f.path,
        time: f.time || lib.times?.[path] || "",
      });
    }
  }
  const batches = new Map();
  for (const t of db.tasks || []) {
    if (t.archived || t.state !== "done") continue;
    const x =
      tools.find((x) => x.g && x.g.id === t.native?.group) ||
      tool("old-" + t.flow);
    if (!x) continue;
    const k = x.key + t.updated.slice(0, 10) + t.name;
    if (!batches.has(k))
      batches.set(k, { work: x, name: t.name, time: t.updated, records: [] });
    const b = batches.get(k);
    b.records.push(t);
    if (t.updated > b.time) b.time = t.updated;
  }
  results.push(...batches.values());
  results.sort((a, b) => b.time.localeCompare(a.time));
}
function visible(x) {
  return (
    x &&
    !hidden(x.key) &&
    !lib.merged[x.key] &&
    !(x.candidate && tool(lib.links[x.key]?.work))
  );
}
function brief(x) {
  return short(x.purpose || "", 90);
}
function prompt(x, s) {
  const t = workFor(s?.tool) || x;
  return [
    T("请帮我完成", "Help me with") +
      "「" +
      x.name +
      "」" +
      (s ? " · " + s.title : ""),
    s?.choice?.skill ? T("使用技能 ", "Use skill ") + s.choice.skill : "",
    s?.prompt?.startsWith(s.title + "\n")
      ? s.prompt.slice(s.title.length + 1)
      : s?.prompt || (!s || s.title !== x.purpose ? x.purpose : ""),
    t.root ? T("项目位置 ", "Project ") + t.root : "",
    s?.file ? T("相关文件 ", "Reference ") + s.file : "",
    t.handoff,
    t.linked?.length
      ? T("相关技能 ", "Skills ") + t.linked.map((a) => a.raw).join(", ")
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
function primary(x) {
  if (x.raw && x.copies.every((c) => c.disabled))
    return B("reveal", T("定位", "Show"), x.copies[0].id);
  if (x.raw) return B("skillCopy", T("复制", "Copy"), x.key, "outline");
  const op = x.g?.actions?.[0];
  if (op) return B("native", op.label, op.id, "outline");
  if (x.problem)
    return B("repair", T("修复入口", "Fix link"), x.key, "outline");
  if (x.g?.choices?.length)
    return B("copyWork", T("复制指令", "Copy"), x.key, "outline");
  if (x.mode && x.mode !== "flows")
    return B(
      "launch",
      x.mode === "folder"
        ? T("打开目录", "Folder")
        : x.mode === "app"
          ? T("运行", "Run")
          : T("打开", "Open"),
      x.key,
      "outline",
    );
  return B("copyWork", T("复制指令", "Copy"), x.key, "outline");
}
function row(x, mini = false) {
  const desc = x.raw
    ? join([x.name !== x.raw && x.raw, ...x.agents, sources()[x.type]])
    : brief(x);
  return (
    '<div class="row ' +
    (selected === x.key ? "current" : "") +
    '"><button class="select" data-a="select" data-k="' +
    E(x.key) +
    '">' +
    badge(x) +
    "<span><b>" +
    E(x.name) +
    (star(x.key) ? " <em>★</em>" : "") +
    "</b><small>" +
    E(desc) +
    "</small>" +
    (x.raw && !mini ? "<small>" + E(brief(x)) + "</small>" : "") +
    "</span></button>" +
    (hidden(x.key) ? B("hide", T("恢复", "Restore"), x.key) : primary(x)) +
    "</div>"
  );
}
const section = (title, body) => (body ? H(title) + body : "");
function resultRow(f) {
  return (
    '<button class="result" data-a="preview" data-k="' +
    results.indexOf(f) +
    '">' +
    I("page") +
    "<span>" +
    E(f.name) +
    "</span><small>" +
    E(join([f.work.name, f.time.slice(0, 10)])) +
    "</small></button>"
  );
}
function home() {
  if (q) {
    const a = [...tools, ...skills]
      .filter(
        (x) =>
          visible(x) &&
          (!["builtin", "cache"].includes(x.type) || star(x.key)) &&
          test(x),
      )
      .slice(0, 30);
    return (
      a.map((x) => row(x, true)).join("") +
        results
          .filter((f) => visible(f.work) && matchResult(f))
          .slice(0, 12)
          .map(resultRow)
          .join("") || empty(T("没有匹配内容", "No matches"))
    );
  }
  const list = [...tools, ...skills].filter(visible);
  const recent = list
    .filter((x) => lib.recent[x.key])
    .sort((a, b) => lib.recent[b.key].localeCompare(lib.recent[a.key]))
    .slice(0, 4);
  const picks = list.filter((x) => star(x.key) && !recent.includes(x));
  const starters = list
    .filter(
      (x) => !recent.includes(x) && !["cache", "builtin"].includes(x.type),
    )
    .slice(0, 6);
  if (!recent.length && !picks.length && !starters.length)
    return (
      "<article>" +
      I("flows") +
      "<h2>" +
      T("找回你用 AI 做过的工作", "Rediscover your AI work") +
      "</h2><p>" +
      T(
        "让常用助手帮你找回项目和技能，或从一个文件夹开始。",
        "Ask your assistant to find projects and skills, or start with a folder.",
      ) +
      "</p>" +
      P("ai", T("让 AI 整理", "Organize with AI")) +
      " " +
      B("folder", T("打开项目文件夹", "Choose project folder")) +
      "</article>"
    );
  return (
    section(T("最近使用", "Recent"), recent.map((x) => row(x, true)).join("")) +
    section(
      picks.length ? T("收藏", "Favorites") : T("快速访问", "Quick access"),
      (picks.length ? picks : starters).map((x) => row(x, true)).join(""),
    ) +
    section(
      T("最近成果", "Latest results"),
      results
        .filter((f) => visible(f.work) && f.time && !f.records)
        .slice(0, 5)
        .map(resultRow)
        .join(""),
    )
  );
}

function stepsView(x, steps, key) {
  if (hidden(key)) return "";
  return steps
    .map((s, i) => {
      const ref = workFor(s.tool),
        k = JSON.stringify([x.key, key, i]);
      const text =
        s.prompt && s.prompt !== s.title && !s.prompt.startsWith(s.title + "\n")
          ? short(s.prompt, 105)
          : "";
      return (
        '<div class="step"><i>' +
        (i + 1) +
        "</i><div><b>" +
        E(s.title) +
        "</b><small>" +
        E(join([ref && ref !== x && ref.name, s.agent, s.choice?.skill])) +
        "</small>" +
        (text ? "<p>" + E(text) + "</p>" : "") +
        '<div class="buttons">' +
        B("copyStep", T("复制", "Copy"), k, "outline") +
        (s.file && ref?.root ? B("file", T("打开文件", "Open file"), k) : "") +
        (ref && ref !== x ? primary(ref) : "") +
        "</div></div></div>"
      );
    })
    .join("");
}
function panel(x) {
  const bar =
    '<div class="bar">' +
    badge(x) +
    "<div>" +
    B(
      "star",
      star(x.key) ? T("★ 已收藏", "★ Saved") : T("☆ 收藏", "☆ Save"),
      x.key,
    ) +
    B("hide", hidden(x.key) ? T("恢复", "Restore") : T("隐藏", "Hide"), x.key) +
    "</div></div><h2>" +
    E(x.name) +
    "</h2>";
  if (x.raw)
    return (
      bar +
      (x.raw !== x.name ? "<code>" + E(x.raw) + "</code>" : "") +
      "<p>" +
      E(x.purpose) +
      "</p>" +
      primary(x) +
      H(T("来源和位置", "Source and locations")) +
      E(join([sources()[x.type], x.evidence])) +
      x.copies
        .map((c, i) =>
          line(
            join([
              c.agent,
              c.disabled ? T("已停用", "Disabled") : "",
              new Set(x.copies.map((y) => y.hash)).size > 1
                ? T("版本 ", "Version ") + c.hash.slice(0, 7)
                : "",
            ]),
            join([c.origin || c.provider, c.path]),
            B("reveal", T("定位", "Show"), c.id),
          ),
        )
        .join("") +
      section(
        T("相关工作", "Related work"),
        tools
          .filter((t) => visible(t) && t.linked.includes(x))
          .map((t) => B("select", t.name, t.key))
          .join(""),
      )
    );
  const more = x.g?.actions?.slice(1) || [];
  const items = results.filter((f) => f.work === x && !f.records);
  const history = results.filter((f) => f.work === x && f.records);
  return (
    bar +
    (x.purpose ? "<p>" + E(x.purpose) + "</p>" : "") +
    '<div class="buttons">' +
    primary(x) +
    B("ai", T("让 AI 修改", "Ask AI to edit"), x.key) +
    (x.root &&
    (x.mode !== "folder" || x.g?.actions?.length || x.g?.choices?.length)
      ? B("project", T("项目目录", "Folder"), x.key)
      : "") +
    "</div>" +
    (more.length
      ? "<details><summary>" +
        T("其他操作", "More actions") +
        "</summary>" +
        more.map((a) => B("native", a.label, a.id)).join("") +
        "</details>"
      : "") +
    section(T("工作步骤", "Steps"), stepsView(x, x.steps, x.stepKey)) +
    x.extras
      .map((f) =>
        hidden(f.key)
          ? ""
          : "<details><summary>" +
            T("关联流程 · ", "Related steps · ") +
            E(f.name) +
            "</summary>" +
            stepsView(x, f.steps, f.key) +
            "</details>",
      )
      .join("") +
    section(
      "Skills",
      x.linked
        .filter(visible)
        .map((s) =>
          line(s.name, s.raw, B("skillCopy", T("复制", "Copy"), s.key)),
        )
        .join(""),
    ) +
    section(
      T("最近成果", "Recent results"),
      items.slice(0, 3).map(resultRow).join("") +
        (items.length > 3
          ? B("all", T("全部成果 →", "See all →"), x.key)
          : "") +
        (x.output && !x.outputIssue
          ? B("output", T("打开成果目录", "Output folder"), x.key)
          : ""),
    ) +
    section(
      T("运行记录", "Run history"),
      history.slice(0, 3).map(resultRow).join("") +
        (history.length > 3
          ? B("history", T("全部记录 →", "All runs →"), x.key)
          : ""),
    ) +
    section(
      T("关联文件", "Related files"),
      x.files
        .filter((f) => !items.some((r) => r.id === f.id))
        .map((f) => B("asset", f.name, f.id))
        .join(""),
    ) +
    section(T("自动化", "Schedules"), x.related.map(planLine).join("")) +
    section(
      T("关联项目", "Linked projects"),
      x.members.map((m) => line(m.name, m.purpose, primary(m))).join(""),
    )
  );
}
const test = (x) =>
  matches(
    x.name,
    x.raw,
    x.purpose,
    x.category,
    x.agents,
    x.linked?.map((s) => s.name),
    x.steps?.map((s) => s.title),
  );
const matchResult = (f) =>
  (!historyTool || historyTool === f.work.key) &&
  (!from || from <= f.time.slice(0, 10)) &&
  (!to || f.time.slice(0, 10) <= to) &&
  matches(f.name, f.work.name, f.path?.split("\\").pop());
function historyView() {
  const runs = tab === "records";
  return (
    '<div class="filters">' +
    B("records", T("文件", "Files"), "", runs ? "" : "active") +
    B(
      "records",
      T("运行记录", "Run history"),
      "records",
      runs ? "active" : "",
    ) +
    "</div>" +
    '<div class="filters">' +
    pick(
      "tool",
      [
        ["", T("全部工作", "All work")],
        ...new Map(results.map((f) => [f.work.key, f.work.name])),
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
    (results
      .filter((f) => matchResult(f) && !!f.records === runs)
      .map(resultRow)
      .join("") || empty(T("没有匹配的成果", "No matching results")))
  );
}
function settings() {
  return (
    H(T("界面语言", "Language")) +
    pick(
      "language",
      [
        ["zh", "简体中文"],
        ["en", "English"],
      ],
      cn ? "zh" : "en",
    ) +
    H(T("助手与登记技能", "Assistants and registration")) +
    Object.entries(lib.hosts)
      .map(([k, v]) =>
        line(
          k,
          local.engines?.[k]
            ? T("检测到助手组件", "Component detected")
            : T("已找到配置目录", "Profile found"),
          v
            ? T("已安装登记技能", "Skill installed")
            : B("install", T("安装登记技能", "Install skill"), k, "outline"),
        ),
      )
      .join("") +
    section(
      T("整理记录", "Organization"),
      (lib.undoBatch ? B("undo", T("撤销上次整理", "Undo last update")) : "") +
        lib.invalid
          .map((f) =>
            line(
              f,
              T(
                "登记不完整，请让助手检查",
                "Incomplete registration. Ask your assistant to check it.",
              ),
            ),
          )
          .join(""),
    ) +
    section(
      T("读取问题", "Reading issues"),
      [...lib.issues, ...(machine.issues || []), ...(local.issues || [])]
        .map((i) => line(i))
        .join(""),
    )
  );
}
function draw() {
  const out = $("#view");
  if (page === "home") {
    out.innerHTML = home();
    const blank = !!out.querySelector("article");
    $("header [data-a=ai]").hidden = blank;
    $(".search").hidden = blank;
    return;
  }
  if (page === "results") {
    out.innerHTML = historyView();
    return;
  }
  if (page === "settings") {
    out.innerHTML = settings();
    return;
  }
  const sk = page === "skills";
  const all = sk ? skills : tools;
  const filters =
    '<div class="filters">' +
    [
      ["", T("全部", "All")],
      ["stars", T("收藏", "Favorites")],
      ["hidden", T("已隐藏", "Hidden")],
    ]
      .map(([k, v]) => B("tab", v, k, tab === k ? "active" : ""))
      .join("") +
    (sk
      ? pick(
          "source",
          [
            ["", T("我的技能", "My skills")],
            ...Object.entries(sources()),
            ["any", T("所有来源", "All sources")],
          ],
          source,
        ) +
        pick(
          "host",
          [
            ["", T("所有助手", "All assistants")],
            ...[...new Set(skills.flatMap((s) => s.agents))].map((a) => [a, a]),
          ],
          host,
        )
      : "") +
    "</div>";
  const list = all.filter(
    (x) =>
      (tab === "hidden" ? hidden(x.key) : visible(x)) &&
      (tab !== "stars" || star(x.key)) &&
      (!sk ||
        ((!source
          ? tab || star(x.key) || !["builtin", "cache"].includes(x.type)
          : source === "any" || source === x.type) &&
          (!host || x.agents.includes(host)))) &&
      test(x),
  );
  const x = list.find((x) => x.key === selected) || list[0];
  selected = x?.key || "";
  const extra =
    !sk && tab === "hidden"
      ? tools
          .flatMap((t) => [
            ...(t.stepKey && t.stepKey !== t.key
              ? [{ key: t.stepKey, name: t.name }]
              : []),
            ...t.extras,
          ])
          .filter((f) => hidden(f.key))
          .map((f) =>
            line(
              f.name,
              T("工作步骤", "Steps"),
              B("hide", T("恢复", "Restore"), f.key),
            ),
          )
          .join("") +
        tools
          .filter((t) => lib.merged[t.key])
          .map((t) =>
            line(
              t.name,
              T("已合并", "Merged"),
              B("unmerge", T("恢复", "Restore"), t.key),
            ),
          )
          .join("")
      : "";
  const body = list.map((v) => row(v)).join("") + extra;
  out.innerHTML =
    filters +
    (body
      ? '<div class="split"><div>' +
        body +
        "</div>" +
        (x ? '<section id="panel">' + panel(x) + "</section>" : "") +
        "</div>"
      : empty(
          tab === "hidden"
            ? T("没有已隐藏的内容", "Nothing hidden")
            : T("没有匹配内容", "No matches"),
        ));
}
function render() {
  derive();
  document.documentElement.lang = cn ? "zh-CN" : "en";
  const nav = (k) =>
    '<button data-a="go" data-k="' +
    k +
    '" class="' +
    (page === k ? "active" : "") +
    '">' +
    I(icon[k]) +
    pages()[k] +
    "</button>";
  $("nav").innerHTML = ["home", "work", "skills", "results"].map(nav).join("");
  $("#foot").innerHTML = nav("settings") + "<small>LocalDesk　3 Beta 3</small>";
  $("header").innerHTML =
    "<h1>" +
    pages()[page] +
    "</h1><div>" +
    (page === "work" ? B("folder", T("选择文件夹", "Choose folder")) : "") +
    B("refresh", T("刷新", "Refresh")) +
    (["home", "work", "skills"].includes(page)
      ? P("ai", T("让 AI 整理", "Organize with AI"))
      : "") +
    "</div>";
  main.innerHTML =
    (page === "settings"
      ? ""
      : '<label class="search">' +
        I("search") +
        '<input type="search" id="search" placeholder="' +
        (page === "home"
          ? T("搜索工作、Skills 和成果", "Search work, skills and results")
          : T("搜索名称或用途", "Search by name or purpose")) +
        '" value="' +
        E(q) +
        '"><kbd>Ctrl K</kbd></label>') + '<div id="view"></div>';
  draw();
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
