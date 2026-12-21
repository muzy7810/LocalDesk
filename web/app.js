let draft = [],
  target,
  flowId,
  path,
  loading = false;
const byId = (k) => flows.find((f) => f.id === k);
function navigate(p, k = "") {
  page = p;
  selected = k;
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
function promptBox(s, x) {
  target = x;
  show(
    T("编辑提示词", "Edit prompt"),
    field(T("交给常用助手", "Send to your assistant"), "text", s, true) +
      "<footer>" +
      (x?.root && local.engines?.Codex
        ? B("codex", T("用 Codex 打开", "Open in Codex"))
        : "") +
      P("copy", T("复制提示词", "Copy prompt")) +
      "</footer>",
  );
}
function editSteps() {
  $("#steps").innerHTML = draft
    .map(
      (s, i) =>
        '<fieldset><div class="bar"><b>' +
        T("步骤 ", "Step ") +
        (i + 1) +
        "</b><div>" +
        (i ? B("up", "↑", i) : "") +
        (i < draft.length - 1 ? B("down", "↓", i) : "") +
        (draft.length > 1 ? B("remove", "×", i) : "") +
        "</div></div>" +
        field(T("要做什么", "Action"), "title", s.title) +
        pick(
          "tool",
          [
            ["", T("关联工具（可选）", "Link a tool (optional)")],
            ...tools.map((x) => [x.key, x.name]),
          ],
          tool(s.tool) ? s.tool : "tool:" + s.tool,
        ) +
        field(T("助手", "Assistant"), "agent", s.agent) +
        field(T("提示词", "Prompt"), "prompt", s.prompt, true) +
        field(T("项目内文件", "File relative to project"), "file", s.file) +
        "</fieldset>",
    )
    .join("");
}
function collect() {
  draft = [...document.querySelectorAll("fieldset")].map((el) =>
    Object.fromEntries(
      [...el.querySelectorAll("[name]")].map((e) => [e.name, e.value]),
    ),
  );
}
function pin(p) {
  path = p;
  show(
    T("加入工具库", "Add tool"),
    "<p>" +
      E(p) +
      "</p>" +
      field(T("名称", "Name"), "name", p.split(/[\\/]/).pop()) +
      field(T("用途", "Purpose"), "purpose") +
      field(
        T(
          "启动文件或 HTTPS 网址，留空打开目录",
          "Entry file or HTTPS URL. Leave blank for folder.",
        ),
        "entry",
      ),
    T("加入", "Add"),
  );
  $("form").id = "pin";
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
async function action(a, k) {
  const x = tool(k),
    s = tool(selected),
    n = Number(k);
  switch (a) {
    case "go":
      return navigate(k);
    case "close":
      modal.close();
      return;
    case "refresh":
      await refresh();
      return say(T("已刷新本机资料", "Local data refreshed"));
    case "later":
      return update("collection-pref", { id: "welcome", value: true });
    case "tab":
      tab = k;
      selected = "";
      return draw();
    case "select":
      selected = k;
      draw();
      if (innerWidth < 960) $("#panel").scrollIntoView();
      return;
    case "see":
      return navigate("tools", k);
    case "workflow":
      return navigate("flows", k);
    case "star":
    case "hide":
      return update("shelf-pref", {
        field: a === "star" ? "stars" : "hidden",
        id: k,
      });
    case "undo":
      return update("collection-undo");
    case "unmerge":
      return update("collection-merge", { id: k, target: "" });
    case "install":
      await update("shelf-install", { id: k });
      return say(T("请在助手的新对话中使用", "Use in a new assistant chat"));
    case "add":
      show(
        T("添加工具", "Add tool"),
        P("organize", T("让 AI 帮我整理", "Organize with AI")) +
          B("go", T("发现项目", "Discover"), "discover") +
          B("folder", T("选择文件夹", "Choose folder")),
      );
      return;
    case "organize":
      show(
        T("让 AI 帮我整理", "Organize with AI"),
        "<p>" +
          T(
            "把指令发送给常用助手。包含本机项目位置，登记结果会自动出现。",
            "Send this to your assistant. It includes local project paths. Registered tools will appear automatically.",
          ) +
          "</p>" +
          field("", "text", organize(), true) +
          P("copyOrg", T("复制整理指令", "Copy instructions")),
      );
      return;
    case "copyOrg":
      await copy($("dialog[open] textarea")?.value || organize());
      return;
    case "folder": {
      const p = (await api("folder")).path;
      if (!p) return;
      lib = await api("shelf-folder", { id: p });
      lib = await api("catalog");
      const found = lib.items.find(
        (x) => same(x.root, p) || x.root.startsWith(p + "\\"),
      );
      if (found) return navigate("tools", found.key);
      return pin(p);
    }
    case "pin":
      return pin(lib.candidates[n].path);
    case "menu":
      target = x;
      show(
        T("整理工具", "Organize tool"),
        field(T("名称", "Name"), "name", x.name) +
          field(T("用途", "Purpose"), "purpose", x.purpose) +
          field(T("分类", "Category"), "category", x.category) +
          B("hide", T("隐藏", "Hide"), k) +
          pick("merge", [
            ["", T("合并到…", "Group under…")],
            ...tools
              .filter((t) => t !== x && !hidden(t.key) && !lib.merged[t.key])
              .map((t) => [t.key, t.name]),
          ]),
        T("保存", "Save"),
      );
      $("form").id = "edit";
      return;
    case "choice":
      if (x.g?.choices?.length)
        return promptBox(
          [
            x.g.choices[0].title,
            x.g.choices[0].skill,
            x.g.choices[0].hint,
          ].join("\n"),
          x,
        );
      break;
    case "prompt":
      return promptBox(
        [
          T("请接着改进", "Continue working on") + " " + x.name,
          x.purpose,
          x.root,
          x.entry,
          x.handoff,
          x.g?.steps.join("\n"),
          T("我想改的是：", "Requested change: "),
        ]
          .filter(Boolean)
          .join("\n"),
        x,
      );
    case "copy":
      return copy($("dialog textarea").value);
    case "codex":
      await api("shelf-codex", {
        id: target.key,
        root: target.root,
        goal: $("dialog textarea").value,
      });
      modal.close();
      return say(T("请在 Codex 中继续", "Continue in Codex"));
    case "skill":
      return promptBox((await api("skill", { id: k })).text);
    case "editFlow": {
      const f = byId(k) || {};
      flowId = k || crypto.randomUUID();
      draft = structuredClone(f.steps || [{}]);
      show(
        T("编辑工作流", "Edit workflow"),
        field(T("名称", "Name"), "name", f.name) +
          field(T("用途", "Purpose"), "purpose", f.purpose) +
          '<div id="steps"></div>' +
          B("plus", T("＋ 添加步骤", "+ Add step")),
        T("保存", "Save"),
      );
      $("form").id = "flow";
      return editSteps();
    }
    case "plus":
    case "up":
    case "down":
    case "remove":
      collect();
      if (a === "plus") draft.push({});
      else {
        const item = draft.splice(n, 1)[0];
        if (a !== "remove") draft.splice(n + (a === "up" ? -1 : 1), 0, item);
      }
      return editSteps();
    case "stepFile":
    case "stepPrompt": {
      const st = byId(selected).steps[n],
        t = tool(st.tool) || tool("tool:" + st.tool.toLowerCase());
      if (a === "stepFile")
        return api("collection-file", { id: t.key, file: st.file });
      return promptBox(st.prompt, t);
    }
    case "files":
      return show(
        x.name,
        x.files.map((f) => B("asset", f.name, f.id, "file")).join(""),
      );
    case "asset":
      return api("asset", { id: k });
    case "history":
      navigate("history");
      historyTool = k;
      return draw();
    case "reset":
      return navigate("history");
    case "batch": {
      let b = logs[n];
      return show(
        b.name,
        b.rows
          .map(
            (e) =>
              line(
                e.name,
                date(e.time),
                e.local
                  ? B("receipt", T("结果", "Result"), e.id)
                  : e.file
                    ? B("asset", T("打开", "Open"), e.id)
                    : "",
              ) + (e.body ? "<p>" + E(e.body) + "</p>" : ""),
          )
          .join(""),
      );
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
        T("已启动，结果将保存在历史中", "Started. Results appear in History."),
      );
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
    case "repair":
      return show(
        x.name,
        empty(
          cn
            ? x.problem
            : "Verify the runtime and file location, then select the project again.",
        ) + B("folder", T("重新关联", "Locate project")),
      );
    case "result":
    case "launch":
    case "project":
    case "output": {
      const args = {
        id: a === "result" ? selected : k,
        part: a === "launch" ? "entry" : a === "result" ? "output" : a,
        file: a === "result" ? k : "",
      };
      const r = await api("shelf-open", args);
      if (r.approval) {
        if (!confirm(T("确认信任并运行？", "Trust and run?") + "\n" + r.path))
          return;
        await api("shelf-open", { ...args, approval: r.approval });
      }
      return say(T("已请求打开", "Open requested"));
    }
  }
}
document.addEventListener("click", (e) => {
  let b = e.target.closest("[data-a]");
  if (b) act(() => action(b.dataset.a, b.dataset.k));
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    q = e.target.value;
    draw();
  }
});
document.addEventListener("change", (e) => {
  const { name, value } = e.target;
  if (modal.open) return;
  if (name === "language")
    return act(() => update("collection-pref", { id: "lang", value }));
  if (name === "tool") historyTool = value;
  if (name === "from") from = value;
  if (name === "to") to = value;
  draw();
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  act(async () => {
    if (!v.name?.trim()) throw Error(T("请填写名称", "Enter a name"));
    if (e.target.id === "flow") {
      collect();
      if (draft.some((s) => !s.title.trim()))
        throw Error(T("请填写步骤", "Enter each action"));
      selected = flowId;
      return update("collection-flow", {
        flow: { ...v, id: flowId, steps: draft },
      });
    }
    if (e.target.id === "edit") {
      if (v.merge)
        await api("collection-merge", { id: target.key, target: v.merge });
      return update("collection-edit", { id: target.key, ...v });
    }
    if (e.target.id === "pin") {
      await api("shelf-pin", { path, ...v });
      lib = await api("catalog");
      navigate("tools", lib.items.find((x) => x.root === path)?.key);
    }
  });
});
document.addEventListener("keydown", (e) => {
  if (modal.open || !$("#search")) return;
  if (e.ctrlKey && e.key.toLowerCase() === "k") {
    e.preventDefault();
    $("#search").select();
  }
  if (e.target.id === "search" && e.key === "Enter")
    $(".selected button:last-child")?.click();
});
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  if (modal.open) return;
  const name = e.dataTransfer.files[0]?.name;
  const found = lib.candidates.filter((c) => c.title === name);
  if (found.length === 1) pin(found[0].path);
  else act(() => action("folder"));
});
async function start() {
  lib = await api("catalog");
  render();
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
