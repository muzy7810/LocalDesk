"use strict";
let shelf = {
    items: [],
    issues: [],
    candidates: [],
    hidden: [],
    stars: [],
    labels: {},
    recent: {},
    hosts: {},
  },
  shelfSearch = "",
  shelfFilter = "",
  selected = "",
  draftToken = "",
  pendingProject = "";
const onShelf = () =>
  ["library", "starred", "recent", "discover"].includes(route);
const libraryItem = (k) => libraryRows().find((x) => x.key === k);
const star = (k) => shelf.stars.includes(k);
function drawNav() {
  const nav = (k) =>
    `<button data-go="${k}" class="${(route === "detail" ? "tasks" : route) === k ? "on" : ""}">${icon(k)}${pages[k]}</button>`;
  $("nav").innerHTML =
    ["library", "starred", "recent", "discover"].map(nav).join("") +
    '<div class="divider"></div>' +
    ["home", "tasks"].map(nav).join("") +
    `<details ${["flows", "plans", "skills"].includes(route) ? "open" : ""}><summary>更多资源</summary>${["flows", "skills", "plans"].map(nav).join("")}</details>`;
  $("nav").insertAdjacentHTML(
    "beforeend",
    '<div class="mobile-settings">' + nav("agents") + "</div>",
  );
  $("#foot").innerHTML = nav("agents") + "<small>LocalDesk　3.0 Beta 1</small>";
  $("#crumb").textContent = pages[route] || "任务详情";
  $("#refresh").textContent = scanning ? "更新中…" : "刷新";
  $("#refresh").disabled = scanning;
  const add = $("header .primary");
  add.textContent = onShelf() ? "＋ 添加工具" : "＋ 新任务";
  add.dataset.action = onShelf() ? "lib-add" : "quick";
}
function libraryRows() {
  const list = shelf.items.map((x) => ({ ...x, g: byGroup(x.bridge) }));
  for (const g of machine.groups)
    if (!list.some((x) => x.bridge === g.id))
      list.push({
        key: "g:" + g.id,
        name: g.name,
        purpose: g.summary,
        category: g.section,
        g,
      });
  for (const f of db.flows)
    list.push({
      key: "f:" + f.id,
      name: f.name,
      purpose: f.goal === f.name ? f.steps[0]?.text : f.goal,
      category: "工作流",
      f,
    });
  for (const x of list) {
    x.category = shelf.labels[x.key] || x.category || x.g?.section || "其他";
    x.bound = plans().filter(
      (p) => (x.g && related(x.g, p)) || x.schedules?.includes(p.name),
    );
    x.runs = allEvents().filter(
      (e) =>
        (x.g && e.group === x.g.id) ||
        (x.f && x.f.id === e.flow) ||
        x.bound.some((p) => p.id === e.plan),
    );
    x.time = [shelf.recent[x.key], x.runs[0]?.time]
      .filter(Boolean)
      .sort()
      .pop();
  }
  return list;
}
function visibleRows() {
  let list = libraryRows().filter((x) => !shelf.hidden.includes(x.key));
  if (route === "starred") list = list.filter((x) => star(x.key));
  if (route === "recent")
    list = list
      .filter((x) => x.time)
      .sort((x, y) => y.time.localeCompare(x.time));
  else
    list.sort(
      (x, y) =>
        Number(star(y.key)) - Number(star(x.key)) ||
        Number(!x.root) - Number(!y.root),
    );
  return list.filter(
    (x) =>
      (!shelfFilter || x.category === shelfFilter) &&
      [
        x.name,
        x.purpose,
        x.creator,
        x.category,
        ...(x.skills || []),
        ...(x.g?.skills || []),
      ]
        .join(" ")
        .toLowerCase()
        .includes(shelfSearch.trim().toLowerCase()),
  );
}
function shelfView() {
  if (route === "discover") return discovery();
  const cats = [
    ...new Set(
      libraryRows()
        .filter((x) => !shelf.hidden.includes(x.key))
        .map((x) => x.category),
    ),
  ].sort((a, b) => Number(a === "其他") - Number(b === "其他"));
  return `<div class="shelf"><section><div class="lookup"><svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" fill="none" stroke-width="2"><circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/></svg><input id="findTool" autocomplete="off" aria-label="搜索工具" placeholder="搜索工具、用途或技能" value="${esc(shelfSearch)}"><kbd>Ctrl K</kbd></div>
 ${route === "library" && cats.length > 1 ? `<div class="cats">${["", ...cats].map((c) => btn(c || "全部", "lib-category", c, c === shelfFilter ? "active" : "")).join("")}</div>` : ""}
 <div id="listing">${listing()}</div>${shelf.issues.map((t) => `<p class="notice">${esc(t)}</p>`).join("")}</section>
 <section id="inspector">${inspector()}</section></div>`;
}
function drawList() {
  $("#listing").innerHTML = listing();
  $("#inspector").innerHTML = inspector();
}
function glyph(x) {
  const paths = [
    "M5 4h14v16H5z M8 8h8m-8 4h8m-8 4h5",
    "M3 8h18v12H3z M8 8V5h8v3M3 12l9 2 9-2 M12 12v4",
    "M4 4h16v12H9l-5 4z M8 9h8m-8 3h5",
    "M5 19l4-1L20 7l-3-3L6 15z M14 7l3 3 M12 20h8",
    "M4 4h7q1 0 1 2 0-2 2-2h6v15h-6l-2 1-2-1H4z M12 6v14",
    "M3 4h18v16H3zM3 9h18M6 6.5h1m2 0h1",
    "M12 3a9 9 0 1 0 .01 0M3 12h18M12 3c-5 5-5 13 0 18 5-5 5-13 0-18",
  ];
  const n =
    x.symbol ??
    (x.mode === "web"
      ? 6
      : x.f
        ? 2
        : [...x.name].reduce((i, c) => i + c.charCodeAt(0), 0) % 6);
  return `<span class="tile tint${n}"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[n]}"/></svg></span>`;
}
function primaryUse(x, style = "soft") {
  const running = x.runs.find((e) => e.local && live(e));
  if (running) return btn("查看进度", "detail", running.id, style);
  if (x.g) {
    const op = x.g.actions[0];
    if (op && !op.warning) return btn(op.label, "lib-native", x.key, style);
    if (x.g.choices?.length)
      return btn(x.g.choices[0].title, "choice", x.g.id, style);
  }
  if (x.f)
    return btn(
      x.f.paused ? "启用" : "运行",
      x.f.paused ? "toggle" : "start",
      x.f.id,
      style,
    );
  if (x.problem)
    return x.problem.startsWith("需要")
      ? btn("检查依赖", "lib-deps", x.key, style)
      : btn("重新关联", "lib-folder", x.key, style);
  return btn(
    { web: "打开网站", page: "打开", app: "启动", folder: "打开项目" }[
      x.mode
    ] || "查看",
    "lib-open",
    x.key,
    style,
  );
}
function listing() {
  const rows = visibleRows();
  if (!rows.some((x) => x.key === selected)) selected = rows[0]?.key || "";
  if (!rows.length) {
    if (shelfSearch || shelfFilter)
      return empty("没找到匹配的工具。" + btn("清除筛选", "lib-clear"));
    if (!ready) return empty("正在查找本机工具…");
    if (route === "starred") return empty("点工具名称旁的星标，把它留在这里。");
    if (route === "recent") return empty("使用过的工具会按时间出现在这里。");
    return `<div class="welcome">${icon("library")}<h1>找回你做过的工具</h1><p>把旧项目放到这里，下次直接打开、找成果或交给 AI 修改。</p>${primary("选择项目文件夹", "lib-folder", "")} ${btn("查看发现的项目", "lib-discover", "", "soft")}</div>`;
  }
  return rows
    .map((x) => {
      const plan = x.bound.find(
        (p) => p.status === "ACTIVE" && p.source !== "GitHub",
      );
      const status = x.problem
        ? "需检查"
        : x.runs[0]?.state === "error"
          ? "上次异常"
          : x.g?.status || plan?.schedule || "";
      return `<div class="toolrow ${x.key === selected ? "chosen" : ""}"><button type="button" class="toolname" data-action="lib-select" data-id="${esc(x.key)}">${glyph(x)}<span class="tooltext"><b>${esc(x.name)} ${star(x.key) ? "<em>★</em>" : ""}</b><small>${esc(x.purpose)}</small></span></button>
 ${status ? `<span class="mini ${x.problem || status === "上次异常" ? "warn" : ""}">${esc(status)}</span>` : ""}${primaryUse(x)}</div>`;
    })
    .join("");
}
function inspector() {
  const x = libraryItem(selected);
  if (!x)
    return !ready || shelfSearch || shelfFilter || route !== "library"
      ? ""
      : `<h2>让助手登记工具</h2><p>安装登记技能后，可以直接对助手说「把这个项目加入 LocalDesk」。</p>${installs()}`;
  const g = x.g;
  const info = x.root
    ? '<div class="facts">' +
      [
        ["所在项目", x.root],
        ["创建助手", x.creator],
        ["需要", x.requires?.join("、")],
        ["维护线索", x.handoff],
      ]
        .filter((a) => a[1])
        .map(([a, b]) => `<small>${a}</small><p>${esc(b)}</p>`)
        .join("") +
      "</div>"
    : "";
  const statuses =
    (x.schedules?.some((n) => !x.bound.some((p) => p.name === n))
      ? btn(scanning ? "正在查询原计划…" : "原计划未读到，检查连接", "issues")
      : "") +
    x.bound
      .map(
        (p) =>
          `<button class="autom" data-action="plan" data-id="${esc(p.id)}"><b>${esc(p.name)} ↗</b><small>${esc(p.source)} · ${p.status === "ACTIVE" ? "已启用" : p.status === "PAUSED" ? "已暂停" : esc(p.status)}${p.next ? " · 下次 " + esc(timeOf(p.next)) : ""}</small></button>`,
      )
      .join("");
  const fx = g?.files || [];
  const skills = [...new Set([...(g?.skills || []), ...(x.skills || [])])]
    .map((n) => (skill(n) ? btn(n, "skill", skill(n).id, "tag") : esc(n)))
    .join(" ");
  return `<div class="sidehead">${glyph(x)}<div>${btn(star(x.key) ? "★ 已收藏" : "☆ 收藏", "lib-star", x.key)}${btn("•••", "lib-menu", x.key)}</div></div>
 <h1>${esc(x.name)}</h1><p>${esc(x.purpose)}</p>${x.problem ? `<p class="notice">${esc(x.problem)}</p>` : ""}
 <div class="stack">${primaryUse(x, "primary")}${x.f ? btn("编辑", "edit", x.f.id, "soft") : canEdit(x) || Object.values(local.engines).some((v) => v !== "请检查登录") ? btn(canEdit(x) ? "交给 AI 修改" : "请 AI 出方案", "lib-maintain", x.key, "soft") : btn("连接助手", "issues", "", "soft")}${g ? btn("全部操作", "inspect", g.id) : ""}</div>
 ${x.output || fx.length ? `<h3>成果与文件</h3>${fx.slice(0, 4).map(fileBtn).join("")}${fx.length > 4 ? btn("查看全部 " + fx.length + " 份", "inspect", g.id) : ""}${x.outputIssue ? empty(esc(x.outputIssue)) : x.output ? x.latest.map((f, i) => btn("定位　" + f, "lib-result", String(i), "filename")).join("") + btn("打开成果目录 ↗", "lib-output", x.key) : ""}` : ""}
 ${statuses ? "<h3>自动运行</h3>" + statuses : ""}
 ${x.runs.length ? "<h3>最近记录</h3>" + x.runs.slice(0, 3).map(eventRow).join("") : x.time ? "<p>上次打开　" + esc(timeOf(x.time)) + "</p>" : ""}
 <div class="stack">${x.root && x.mode !== "missing" && x.mode !== "folder" ? btn("项目文件夹 ↗", "lib-project", x.key) : ""}${x.root && x.mode !== "missing" && local.engines.Codex === "已登录" ? btn("用 Codex 接手", "lib-codex", x.key) : ""}</div>
 ${skills || info ? `<details><summary>项目与维护</summary>${info}${skills}</details>` : ""}`;
}
function installs() {
  return Object.entries(shelf.hosts)
    .map(
      ([k, ok]) =>
        `<div class="install">${esc(k)}${ok ? "<small>已安装</small>" : btn("安装登记技能", "lib-install", k, "soft")}</div>`,
    )
    .join("");
}
function discovery() {
  const hidden = libraryRows().filter((x) => shelf.hidden.includes(x.key));
  return (
    heading("发现项目", btn("选择项目文件夹", "lib-folder", "", "soft")) +
    `<div class="split"><section><h3>近期项目 · 尚未加入</h3>
 ${shelf.candidates.map((c, i) => `<div class="line"><div class="info"><strong>${esc(c.title)}</strong><small>${esc(c.path)}</small></div>${btn("加入", "lib-pin", String(i), "soft")}</div>`).join("") || empty("暂无待整理的项目")}
 ${hidden.length ? "<h3>已隐藏</h3>" + hidden.map((x) => btn("恢复 " + x.name, "lib-hide", x.key, "soft")).join("") : ""}</section><section class="rail"><h2>让助手整理旧项目</h2><p>安装后，在项目中说「把值得复用的工具加入 LocalDesk」。助手可以更新已有登记。</p>${installs()}</section></div>`
  );
}
function pin(path, current = null) {
  pendingProject = path;
  show(
    `<form id="lib-pin">${heading("加入工具库", close)}<p>${esc(path)}</p>${local.engines.Codex === "已登录" && shelf.candidates.some((c) => c.path === path && c.readme) ? btn("让 Codex 整理", "lib-analyze", "", "soft") + "<small>发送 README 前 8 KB 和可启动文件名</small>" : ""}<label>名称<input name="title" required maxlength="90" value="${esc(path.split(/[\\/]/).pop())}"></label><label>用途<input name="purpose" placeholder="选填"></label><label>启动文件或网址<input name="entry" placeholder="留空打开项目，例如 index.html"></label><footer><button class="primary">加入</button></footer></form>`,
  );
  if (current) {
    const form = $("#lib-pin");
    form.dataset.edit = current.key;
    form.elements.title.value = current.name;
    form.elements.purpose.value = current.purpose;
    form.elements.entry.value = current.entry;
    $("h1", form).textContent = "更新工具";
    $("button.primary", form).textContent = "保存";
  }
}
function canEdit(x) {
  return (
    x.mode === "page" &&
    !x.problem &&
    x.editable &&
    local.engines.Codex === "已登录"
  );
}
function maintain(x) {
  const html = canEdit(x);
  const brief = [
    x.name,
    x.purpose,
    x.root && "项目位置 " + x.root,
    x.entry && "入口 " + x.entry,
    x.handoff,
    x.g?.steps?.join("、"),
    "仅依据以上线索给出修改建议，不声称已改文件。",
  ]
    .filter(Boolean)
    .join("\n");
  if (!html)
    return compose(
      null,
      { title: "请助手给出修改方案", hint: "希望改进什么？" },
      brief,
    );
  show(
    `<form id="lib-draft">${heading("修改 " + x.name, close)}<p>将把启动页源代码和维护线索交给 Codex。适合无敏感内容的独立小网页。</p><textarea name="goal" aria-label="修改要求" required maxlength="1500" placeholder="想怎么改？"></textarea><footer><button class="primary">生成修改预览</button></footer></form>`,
  );
}
async function shelfSubmit(form) {
  const v = Object.fromEntries(new FormData(form));
  if (form.id === "lib-codex") {
    await api("shelf-codex", {
      id: selected,
      goal: v.goal,
      root: libraryItem(selected).root,
    });
    modal.close();
    say("已请求打开 Codex，请在新窗口核对接手情况");
    return;
  }
  if (form.id === "lib-pin") {
    shelf = await api("shelf-pin", {
      path: pendingProject,
      edit: form.dataset.edit,
      name: v.title,
      ...v,
    });
    await go("library");
    selected = shelf.items.find((x) => x.root === pendingProject)?.key || "";
    drawList();
    return;
  }
  if (form.id === "lib-draft") {
    const target = selected;
    $("button.primary", form).textContent = "正在生成…";
    let res;
    try {
      res = await api("shelf-draft", { id: target, goal: v.goal });
    } finally {
      $("button.primary", form).textContent = "生成修改预览";
    }
    if (!modal.open) return;
    draftToken = res.token;
    show(
      heading("检查修改", close) +
        `<p>${esc(res.summary)}</p><iframe title="新版预览" sandbox></iframe><details><summary>查看源码</summary><pre class="body">${esc(res.html)}</pre></details><footer>${primary("备份并替换原页", "lib-apply", target)}</footer>`,
    );
    $("iframe", modal).srcdoc =
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">" +
      res.html;
  }
}
async function shelfAction(a, k, b) {
  const x = libraryItem(k);
  const pref = async (field, value) => {
    shelf = await api("shelf-pref", { field, id: k, value });
  };
  switch (a) {
    case "category":
      shelfFilter = k;
      selected = "";
      return render();
    case "select":
      selected = k;
      drawList();
      if (innerWidth < 1020) $("#inspector").scrollIntoView();
      return;
    case "star":
      await pref("stars");
      return render();
    case "clear":
      return go(route);
    case "hide":
      await pref("hidden");
      modal.close();
      return render();
    case "discover":
      return go("discover");
    case "edit":
      modal.close();
      return pin(x.root, x);
    case "menu":
      return show(
        heading(x.name, close) +
          `<div class="stack">${(x.source === "本机" && x.key.startsWith("tool:local-") ? btn("编辑工具", "lib-edit", k, "soft") : "") + btn("更改分类", "lib-label", k, "soft")}${btn("从工具库隐藏", "lib-hide", k, "soft")}${x.undo ? btn("恢复修改前的网页", "lib-restore", k, "soft") : ""}</div><p>隐藏后可以从「发现项目」恢复。</p>`,
      );
    case "label": {
      const value = prompt("分类名称", x.category);
      if (value !== null) {
        await pref("labels", value);
        modal.close();
        shelfFilter = "";
        await render();
      }
      return;
    }
    case "restore":
      if (confirm("用上一次的备份替换当前页面？")) {
        shelf = await api("shelf-restore", { id: k });
        modal.close();
        await render();
        say("已恢复旧版");
      }
      return;
    case "analyze": {
      const path = pendingProject;
      b.textContent = "正在读项目…";
      try {
        const r = await api("shelf-analyze", { path });
        if (modal.open && pendingProject === path) {
          for (const [field, v] of Object.entries({
            title: r.name,
            purpose: r.purpose,
            entry: r.entry,
          }))
            $("input[name=" + field + "]", modal).value = v;
        }
      } finally {
        b.textContent = "让 Codex 整理";
      }
      return;
    }
    case "codex":
      return show(
        `<form id="lib-codex">${heading("用 Codex 接手", close)}<p>确认这是你信任的项目。将打开 Codex 命令行，在这个目录中继续工作。</p><p class="body">${esc(x.root)}</p><textarea required name="goal" maxlength="1400" placeholder="想让 Codex 做什么？" aria-label="开发要求"></textarea><footer>${btn("仅讨论方案", "lib-plan", k)}<button class="primary">打开项目并交接</button></footer></form>`,
      );
    case "plan":
      return compose(
        null,
        { title: "讨论修改方案" },
        [x.name, x.purpose, x.handoff].filter(Boolean).join("\n"),
      );
    case "maintain":
      return maintain(x);
    case "apply":
      await api("shelf-apply", { id: k, token: draftToken });
      shelf = await api("shelf");
      modal.close();
      say("已保存，旧版已备份");
      return render();
    case "pin":
      return pin(shelf.candidates[Number(k)].path);
    case "add":
      return show(
        heading("添加工具", close) +
          `<div class="stack">${primary("选择项目文件夹", "lib-folder", "")}${btn("从已有项目选择", "lib-discover", "", "soft")}${btn("新建工作流", "new", "", "soft")}</div><h3>让助手在项目里登记</h3>${installs()}`,
      );
    case "install":
      shelf = await api("shelf-install", { id: k });
      modal.close();
      say("登记技能已安装，请在助手的新对话中使用");
      return render();
    case "deps":
      return show(
        heading("缺少运行环境", close) +
          "<p>" +
          esc(x.problem) +
          "。安装后重新打开 LocalDesk。</p>" +
          btn("打开项目文件夹", "lib-project", x.key),
      );
    case "folder": {
      const path = (await api("folder")).path;
      if (!path) return;
      shelf = await api("shelf-folder", { id: path });
      const target =
        shelf.items.find((t) => t.root === path) ||
        shelf.items.find((t) => t.root.startsWith(path + "\\"));
      if (
        target?.key === k &&
        target.source === "本机" &&
        k.startsWith("tool:local-")
      )
        return pin(path, target);
      if (!target)
        return pin(
          path,
          x?.key.startsWith("tool:local-") && x.source === "本机" ? x : null,
        );
      await go("library");
      selected = target.key;
      return drawList();
    }
    case "native":
      return action("native", x.g.actions[0].id, b);
    case "open":
    case "output":
    case "result":
    case "project": {
      const target = a === "result" ? libraryItem(selected) : x;
      const args = {
        id: target.key,
        part: a === "open" ? "entry" : a === "project" ? "project" : "output",
        file: a === "result" ? target.latest[Number(k)] : "",
      };
      const r = await api("shelf-open", args);
      if (r.approval) {
        if (!confirm("允许在本机运行这个程序？请确认你信任来源。\n" + r.path))
          return;
        await api("shelf-open", { ...args, approval: r.approval });
      }
      shelf.recent[target.key] =
        new Date().toLocaleDateString("sv-SE") +
        "T" +
        new Date().toTimeString().slice(0, 8);
      say(a === "open" ? "已请求打开 " + target.name : "已交给资源管理器");
      return drawList();
    }
  }
}
document.addEventListener("keydown", (e) => {
  if (!onShelf() || modal.open || !$("#findTool")) return;
  if (e.ctrlKey && e.key.toLowerCase() === "k") {
    e.preventDefault();
    $("#findTool").select();
  }
  if (e.target.id === "findTool" && e.key === "Enter" && selected) {
    e.preventDefault();
    $("#listing .chosen>button:last-child")?.click();
  }
});
