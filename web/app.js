function navigate(p, k = "") {
  page = p;
  selected = k;
  source = host = "";
  q = tab = historyTool = from = to = "";
  modal.close();
  render();
  window.scrollTo(0, 0);
}
async function copy(s) {
  try {
    await navigator.clipboard.writeText(s);
    say(T("已复制", "Copied"));
  } catch {
    show(T("选中并复制", "Select and copy"), field("", "text", s, true));
    $("textarea").select();
  }
}
async function update(op, args) {
  lib = await api(op, args);
  if (!lib.prefs) lib = await api("catalog");
  modal.close();
  render();
}
async function refresh() {
  if (loading) return;
  loading = true;
  try {
    const a = await Promise.all([
      api("refresh"),
      api("inventory"),
      api("list"),
    ]);
    [local, machine, db] = a;
    lib = await api("catalog");
    if (!modal.open) render();
    api("prepare").catch(()=>say(T("无法更新本机整理说明，请检查用户目录写入权限","Cannot update the brief. Check home folder permissions.")));
    api("inventory", { network: true })
      .then((v) => {
        cloud = v;
        if (!modal.open && !busy && !$("input:focus")) render();
      })
      .catch(() => say(T("远程记录不可用", "Remote history unavailable")));
  } finally {
    loading = false;
  }
}

async function recent(id) {
  await api("shelf-pref", { field: "recent", id });
  lib = await api("catalog");
  if (page === "home" && !modal.open) render();
}
function report(value) {
  const lines = String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const inline = (s) =>
    E(s)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
  const cells = (s) =>
    s
      .trim()
      .replace(/^\||\|$/g, "")
      .split(/(?<!\\)\|/)
      .map((v) => v.trim().replace(/\\\|/g, "|"));
  let html = '<div class="report">';
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim();
    if (!s) continue;
    if (s.startsWith("```")) {
      let block = [];
      while (++i < lines.length && !lines[i].trim().startsWith("```"))
        block.push(lines[i]);
      html += "<pre>" + E(block.join("\n")) + "</pre>";
      continue;
    }
    if (s.includes("|") && lines[i + 1]?.includes("|")) {
      const columns = cells(s),
        rule = cells(lines[i + 1]);
      if (
        columns.length > 1 &&
        columns.length === rule.length &&
        rule.every((c) => /^:?-{3,}:?$/.test(c))
      ) {
        i++;
        const row = (data, tag) =>
          "<tr>" +
          columns
            .map(
              (_, j) =>
                "<" +
                tag +
                (rule[j].endsWith(":") ? ' class="num"' : "") +
                ">" +
                inline(data[j] ?? "") +
                "</" +
                tag +
                ">",
            )
            .join("") +
          "</tr>";
        html +=
          '<div class="gridTable"><table><thead>' +
          row(columns, "th") +
          "</thead><tbody>";
        while (
          lines[i + 1]?.includes("|") &&
          cells(lines[i + 1]).length === columns.length
        )
          html += row(cells(lines[++i]), "td");
        html += "</tbody></table></div>";
        continue;
      }
    }
    const h = s.match(/^#{1,6}\s+(.+)/),
      item = s.match(/^([-*+]|\d+[.)])\s+(.+)/);
    html += h
      ? "<h3>" + inline(h[1]) + "</h3>"
      : item
        ? '<div class="point"><span>' +
          (/^\d/.test(item[1]) ? item[1] : "•") +
          "</span><div>" +
          inline(item[2]) +
          "</div></div>"
        : "<p>" + inline(s) + "</p>";
  }
  return html + "</div>";
}

function inventoryHint(){
  return T("请从当前用户主目录的 .localdesk 文件夹读取 LOCALDESK.md。","Read LOCALDESK.md in the .localdesk folder of the current user's home directory.")
}
let organizeText = "";
async function organize() {
  await api("prepare");
  organizeText =
    T(
      "请整理我在这台电脑上使用和创建的 AI 技能、工作流、自动化任务及项目，并更新到 LocalDesk。\n\n查找我实际使用的助手和工作区，优先保留我创建、主动安装或用过的内容，跳过内置能力、临时文件和重复副本。\n\n用简单的话说明每项工作能做什么、怎么用，关联技能、项目、入口和成果。同一件事放在一起，保留我的收藏、隐藏状态和个人设置。\n\n请在相关助手支持的用户级长期指令文件（如 AGENTS.md）中补充一条维护约定，今后创建、修改或删除这些内容时同步更新 LocalDesk。已有约定就沿用，不重复添加，不覆盖无关指令。\n\n直接完成并核对结果，不运行工作流，不改项目文件或定时计划。\n\n",
      "Organize my AI skills, workflows, automations and projects in LocalDesk.\n\nCheck my assistants and workspaces. Prioritize what I created, installed or used. Skip built-ins, temporary files and duplicates.\n\nDescribe each activity in plain language and link its skills, projects, entry points and results. Group related items and preserve favorites, hidden items and preferences.\n\nAdd a single maintenance rule to supported user-level assistant instructions such as AGENTS.md to keep LocalDesk current when these assets are created, changed or removed. Preserve other instructions and reuse existing rules.\n\nUpdate and verify the library without running workflows or changing projects or schedules.\n\n",
    ) + inventoryHint();
  show(
    T("让 AI 整理", "Organize with AI"),
    '<div class="brief">' +
      E(organizeText) +
      "</div><footer>" +
      P("copyOrg", T("复制指令", "Copy instructions")) +
      "</footer>",
  );
}
async function action(a, k) {
  const x = tool(k),
    s = skill(k);
  switch (a) {
    case "go":
      return navigate(k);
    case "close":
      return modal.close();
    case "refresh":
      await refresh();
      return say(T("已刷新", "Refreshed"));
    case "tab":
      tab = k;
      source = host = "";
      selected = "";
      draw();
      return;
    case "select": {
      const p = s ? "skills" : "work";
      modal.close();
      if (x && hidden(k)) {
        navigate(p);
        tab = "hidden";
        selected = k;
        draw();
        return;
      }
      if (page !== p) {
        navigate(p, k);
        if (s) {
          source = "any";
          selected = k;
          draw();
        }
      } else {
        selected = k;
        draw();
      }
      if (innerWidth <= 850) $("#panel")?.scrollIntoView();
      else if ($("#panel")?.getBoundingClientRect().top > innerHeight - 160)
        $("#panel").scrollIntoView();
      return;
    }
    case "star":
    case "hide": {
      const hide = a === "hide",
        undo = hide && !hidden(k);
      if (hide) $("#toast").hidden = true;
      await update("shelf-pref", { field: hide ? "hidden" : "stars", id: k });
      return say(
        hide
          ? undo
            ? T("已隐藏", "Hidden")
            : T("已恢复", "Restored")
          : star(k)
            ? T("已收藏", "Saved")
            : T("已取消收藏", "Removed from favorites"),
        undo ? k : "",
      );
    }
    case "undo":
      await update("collection-undo");
      return say(T("已撤销", "Undone"));
    case "unmerge":
      return update("collection-merge", { id: k, target: "" });
    case "install":
      await update("shelf-install", { id: k });
      return say(T("请在新对话中使用", "Use in a new conversation"));
    case "ai":
      return organize();
    case "copyOrg":
      modal.close();
      return copy(organizeText);
    case "skillCopy":
      await copy(T("请使用技能 ", "Please use the skill ") + s.raw +
        (host ? " ("+host+")" : "") +
        T(" 帮我完成任务。若没有加载该技能，请按名称在当前用户的技能目录或 LocalDesk 索引中查找。缺少必要信息时先问我。"," for my task. If unavailable, look it up by name in the current user's skills or LocalDesk inventory. Ask for any missing inputs.")+" "+inventoryHint());
      return recent(k);
    case "reveal":
      await api("skill", { id: k, reveal: true });
      return say(T("已定位技能文件", "Skill file selected"));
    case "copyWork":
      await copy([prompt(x), ...x.steps.map((v) => prompt(x, v))].join("\n\n"));
      return recent(k);
    case "copyStep":
    case "file": {
      const [owner, key, i] = JSON.parse(k),
        w = tool(owner);
      const step = (w.stepKey === key ? w : w.extras.find((f) => f.key === key))
        .steps[i];
      if (a === "file") {
        await api("collection-file", {
          id: workFor(step.tool).key,
          file: step.file,
        });
        say(T("已请求打开", "Open requested"));
      } else await copy(prompt(w, step));
      return recent(owner);
    }
    case "history":
      navigate("results");
      historyTool = k;
      tab = "records";
      return draw();
    case "all":
      navigate("results");
      historyTool = k;
      tab = results.some((f) => f.work.key === k && !f.records)
        ? ""
        : "records";
      return draw();
    case "records":
      tab = k;
      return draw();
    case "reset":
      return navigate("results");
    case "preview": {
      const f = results[+k];
      if (f.records?.length === 1) return action("receipt", f.records[0].id);
      if (f.records)
        return show(
          f.name,
          f.records
            .map((t) =>
              line(
                date(t.updated),
                t.name,
                B("receipt", T("查看", "View"), t.id),
              ),
            )
            .join("") + B("select", f.work.name, f.work.key),
        );
      const r = await api("artifact", { id: f.id, file: f.file });
      return show(
        f.name,
        "<small>" +
          E(r.path) +
          "</small>" +
          (r.text
            ? report(r.text)
            : "<p>" +
              E(r.name) +
              " · " +
              Math.ceil(r.size / 1024) +
              " KB</p>") +
          "<footer>" +
          B("select", f.work.name, f.work.key) +
          B("findFile", T("定位", "Locate"), k) +
          (r.open ? P("openFile", T("打开", "Open"), k) : "") +
          "</footer>",
      );
    }
    case "openFile":
    case "findFile": {
      const f = results[+k];
      await api("artifact", {
        id: f.id,
        file: f.file,
        action: a === "findFile" ? "locate" : "open",
      });
      modal.close();
      say(T("已请求打开", "Open requested"));
      return recent(f.work.key);
    }
    case "asset":
      await api("asset", { id: k });
      return say(T("已请求打开", "Open requested"));
    case "repair":
      return show(
        x.name,
        empty(cn ? x.problem : "Check the entry location and dependencies."),
      );
    case "project":
    case "output":
    case "launch": {
      if (x.candidate) {
        await api("candidate", { id: k });
        say(T("已请求打开", "Open requested"));
        return recent(k);
      }
      const args = { id: k, part: a === "launch" ? "entry" : a };
      const r = await api("shelf-open", args);
      if (r.approval) {
        if (
          !confirm(
            T("信任并运行这个程序？", "Trust and run this program?") +
              "\n" +
              r.path,
          )
        )
          return;
        await api("shelf-open", { ...args, approval: r.approval });
      }
      say(T("已请求打开", "Open requested"));
      return recent(k);
    }

    case "receipt": {
      const t = await api("detail", { id: k });
      return show(
        t.name,
        report(
          t.done
            .map((d) => d.result)
            .filter(Boolean)
            .join("\n\n") ||
            t.message ||
            T("尚无结果", "No result yet"),
        ) + (t.file ? B("locate", T("定位文件", "Show file"), k) : ""),
      );
    }
    case "locate":
      return api("open", { id: k });
    case "native": {
      const op = machine.groups
        .flatMap((g) => g.actions)
        .find((v) => v.id === k);
      if (op.warning && !confirm(op.warning)) return;
      const r = await api("native", {
        id: k,
        request: crypto.randomUUID(),
        confirmed: true,
      });
      say(
        T(
          "已启动，完成后可在运行记录查看",
          "Started. Check Run history after completion.",
        ),
      );
      const owner = tools.find((x) => x.g?.actions?.includes(op));
      if (owner) await recent(owner.key);
      for (let i = 0; i < 15; i++) {
        await new Promise((done) => setTimeout(done, 700));
        const t = await api("detail", { id: r.id });
        if (!["running", "pausing"].includes(t.state)) {
          db = await api("list");
          machine = await api("inventory");
          render();
          return action("receipt", r.id);
        }
      }
      return;
    }
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]");
  if (b) act(() => action(b.dataset.a, b.dataset.k));
});
document.addEventListener("submit", (e) => e.preventDefault());
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    q = e.target.value;
    draw();
  }
});
document.addEventListener("change", (e) => {
  const { name, value } = e.target;
  if (!name || modal.open) return;
  if (name === "language")
    return act(() => update("collection-pref", { id: "lang", value }));
  if (name === "source") source = value;
  if (name === "host") host = value;
  if (name === "tool") historyTool = value;
  if (name === "from") from = value;
  if (name === "to") to = value;
  draw();
});
document.addEventListener("keydown", (e) => {
  if (modal.open) return;
  if (e.ctrlKey && lower(e.key) === "k") {
    e.preventDefault();
    if (!$("#search")) navigate("home");
    if ($(".search").hidden) {
      $("header [data-a=ai]").hidden = false;
      $(".search").hidden = false;
    }
    $("#search").select();
  }
  if (e.target.id === "search" && e.key === "Enter")
    $("#view .select,#view .result")?.click();
});

async function start() {
  main.innerHTML = empty(T("正在读取本机工作…", "Loading local work…"));
  await refresh();
}
act(start);
setInterval(async () => {
  if (!lib || busy || modal.open || document.hidden || $("input:focus")) return;
  try {
    const fresh = await api("catalog"),
      tasks = await api("list");
    if (
      !busy &&
      !$("input:focus") &&
      !modal.open &&
      (JSON.stringify(fresh) !== JSON.stringify(lib) ||
        JSON.stringify(tasks) !== JSON.stringify(db))
    ) {
      lib = fresh;
      db = tasks;
      render();
    }
  } catch {
    say(T("请从桌面重新打开", "Reopen LocalDesk from the desktop"));
  }
}, 4000);
