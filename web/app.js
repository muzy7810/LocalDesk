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
async function transfer(direct) {
  const goal = $("dialog textarea").value.trim(),
    x = tool(target);
  const note = await api("prepare", { id: target, folder: scope });
  const text = [
    T("请读取本机整理说明", "Please read the local brief") +
      "「" +
      note.path +
      "」",
    x
      ? T("请修改", "Update") + "「" + x.name + "」"
      : scope
        ? T("请只整理指定文件夹。", "Organize only the selected folder.")
        : T(
            "请整理我的 AI 工作、项目和技能。",
            "Organize my AI work, projects and skills.",
          ),
    goal,
    T(
      "核实后更新 LocalDesk，保留原有内容。",
      "Verify and update LocalDesk while preserving existing records.",
    ),
  ].join("\n");
  if (direct) {
    await api("shelf-codex", { id: x.key, root: x.root, goal: text });
    modal.close();
    say(T("请在 Codex 中继续", "Continue in Codex"));
  } else {
    modal.close();
    await copy(text);
  }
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
      target = k;
      scope = "";
      show(
        x
          ? T("让 AI 修改 · ", "Edit with AI · ") + x.name
          : T("让 AI 整理", "Organize with AI"),
        (x
          ? ""
          : '<div class="buttons">' +
            B("scope", T("整台电脑", "This computer"), "", "active") +
            B("scope", T("指定文件夹", "Choose folder"), "folder") +
            '</div><small id="scope"></small>') +
          '<textarea rows="4" maxlength="900" placeholder="' +
          (x
            ? T("希望怎样改？", "What would you like to change?")
            : T(
                "有特别想整理的内容吗？（可选）",
                "Any specific requests? (optional)",
              )) +
          '"></textarea><small>' +
          T(
            "复制后发给能读写本机文件的助手。",
            "Send to an assistant with local file access.",
          ) +
          "</small><footer>" +
          (x?.root && !x.candidate && local.engines?.Codex === "已登录"
            ? B("direct", T("在 Codex 中打开", "Open in Codex"))
            : "") +
          P("transfer", T("复制指令", "Copy instructions")) +
          "</footer>",
      );
      $("dialog textarea").focus();
      return;
    case "scope": {
      const v = k ? (await api("folder")).path : "";
      if (k && !v) return;
      scope = v;
      $("#scope").textContent = v;
      document
        .querySelectorAll("[data-a=scope]")
        .forEach((b) => b.classList.toggle("active", b.dataset.k === k));
      return;
    }
    case "transfer":
    case "direct":
      return transfer(a === "direct");
    case "folder": {
      const id = (await api("folder")).path;
      if (!id) return;
      await update("shelf-folder", { id });
      return navigate("work", tools.find((t) => same(t.root, id))?.key);
    }
    case "skillCopy":
      await copy(
        T("请使用技能 ", "Please use the skill ") +
          s.raw +
          T(
            " 帮我完成以下任务。如果当前助手没有加载该技能，请先阅读 ",
            " for my request. If unavailable, first read ",
          ) +
          (
            s.copies.find((c) => !c.disabled && host === c.agent) ||
            s.copies.find((c) => !c.disabled && !c.cached) ||
            s.copies[0]
          ).path +
          T(
            "。请根据我的需求开始，缺少必要信息时先问我。",
            " and ask me for missing inputs.",
          ),
      );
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
            ? "<pre>" + E(r.text) + "</pre>"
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
        empty(cn ? x.problem : "Check the entry location and dependencies.") +
          P("ai", T("让 AI 修改", "Ask AI to edit"), k),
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
        "<p>" +
          E(
            t.done.map((d) => d.result).join("\n") ||
              t.message ||
              T("尚无结果", "No result yet"),
          ) +
          "</p>" +
          (t.file ? B("locate", T("定位文件", "Show file"), k) : ""),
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
