let setup, pickedKey, library, selected;
function noteCard(p) {
  return `<section><div class="line"><a href="#${p.id}"><strong>${esc(p.flowName || p.goal.slice(0, 65))}</strong></a><span class="pill">${labels[p.state]}</span></div><small>${p.updated.slice(0, 16).replace("T", " ")}　${esc(p.feedback ? "修订稿" : p.primary || "新项目")}　${esc((p.source || "").slice(0, 26))}</small></section>`;
}
function noteForm(p, home = false, flow = null) {
  const title = home
    ? ""
    : `<h1>${flow ? esc(flow.name) : p ? "继续项目" : "新建项目"}</h1>`;
  return (
    title +
    `<section class="composer">
    ${flow ? '<span class="tag">' + chain(flow) + '</span><p class="hint">换上本次材料。上次的材料和成果不会带入。</p>' : ""}
    <textarea id="target" aria-label="工作目标" maxlength="1600" rows="2" placeholder="例如，把本周用户反馈整理成一页周报…">${esc(flow?.goal || "")}</textarea>
    ${p ? '<label><input type="checkbox" id="prev" checked> 带上上轮成果</label><label><input type="checkbox" id="keep"> 沿用原材料（' + p.source.length + " 字）</label>" : ""}
    <div id="material">
      <div id="materialText" ${flow || selected ? "" : "hidden"}>
        <textarea id="sourceText" aria-label="本次材料" rows="4" placeholder="粘贴材料，或拖放 UTF-8 文本。用 [[双括号]] 标记需要隐藏的段落。" maxlength="18000"></textarea>
        <small id="pickStatus">粘贴和拖放不会保护原件。自动遮盖部分号码和邮箱，发送前请复查。</small>
      </div>

    </div>
    <div class="line"><div class="tools" id="addTools">${button("pickOriginal", "＋ 添加文件")}${button("paste", "粘贴材料")}</div>
    <div class="cta">${button("draft", flow ? "查看并运行 →" : "下一步　→", true)}</div></div>
  </section>`
  );
}
function chain(f) {
  return [
    f.primary + " 起草",
    f.reviewer && f.reviewer + " 复核",
    f.third && "WorkBuddy 终审",
  ]
    .filter(Boolean)
    .map(esc)
    .join("　→　");
}
function flowsPage() {
  const saved = Object.entries(data.flows || {})
    .map(
      ([key, f]) =>
        `<section><div class="line"><strong>${esc(f.name)}</strong><a class="btn primary" href="#run/${key}">运行 →</a></div><span class="muted">${chain(f)}</span>
     <details><summary>查看目标与管理</summary><pre>${esc(f.goal)}</pre>${button("removeFlow-" + key, "删除工作流")}</details></section>`,
    )
    .join("");
  return (
    '<h1>工作流</h1><p class="muted">把做过的项目存成工作流，换一份材料就能再用。</p>' +
    saved +
    localCards(localRows("flows")) +
    '<h2 class="stack">内置工作流</h2><section><div class="line"><strong>用户反馈分析</strong><a class="btn" href="#sample">使用样表 →</a></div>Codex 分析　→　本机核对引用与统计　→　独立会话复核</section>' +
    (Object.values(data.projects).some((p) => p.state === "ready")
      ? "<h2>待复核</h2>" +
        cards(Object.values(data.projects).filter((p) => p.state === "ready"))
      : "")
  );
}
function connections() {
  return (
    "<h1>助手设置</h1><p>只需一个助手即可开始。登录在对应应用内完成。</p>" +
    ["Codex", "DeepSeek", "WorkBuddy"]
      .map(
        (n) =>
          `<section><div class="line"><b>${n}</b><small>${setup.engines[n] || "未检测到后台组件"}</small></div>${n === "Codex" ? '安装 <a href="https://github.com/openai/codex" target="_blank" rel="noreferrer">Codex CLI ↗</a>，确保能在终端运行 codex.exe，再执行 codex login。' : n === "DeepSeek" ? "使用本机 DeepSeek Harness 的登录。后台组件需兼容，桌面模式会占用鼠标和键盘。" : "需要另外安装兼容的 CodeBuddy CLI 与 Node.js，详见 README。" + (setup.engines.WorkBuddy ? button("loginWorkBuddy", "打开腾讯登录") : "")}</section>`,
      )
      .join("") +
    button("detect", "重新检测")
  );
}
function engineOptions(p, current) {
  const keys = Object.keys(setup.engines).filter(
    (x) => !p.protected || x !== "DeepSeek桌面",
  );
  if (current && !keys.includes(current)) keys.unshift(current);
  return keys
    .map(
      (x) =>
        `<option value="${esc(x)}" ${current === x ? "selected" : ""}>${esc(x)} · ${setup.engines[x] || "未检测到"}</option>`,
    )
    .join("");
}
function sendPanel(p, resume = false) {
  const ready = Object.keys(setup.engines).filter((x) => x !== "DeepSeek桌面");
  const preferred = ready.includes(data.lastPrimary)
    ? data.lastPrimary
    : ready[0];
  const first = p.primary || preferred || "";
  const final = resume && p.third && p.review;
  const check = final ? "WorkBuddy" : p.reviewer || (resume ? preferred : "");
  if (!ready.length && !setup.engines["DeepSeek桌面"])
    return '<section>暂未检测到助手。草稿已保留。<p><a href="#connect">接入第一个助手 →</a>　<a href="#demo">先试离线示例</a></p></section>';
  return `<section><h2>${resume ? "继续复核" : "确认发送范围"}</h2>
    <div id="summary"></div>
    <details ${resume && !final ? "open" : ""}><summary>调整助手与复核</summary>
    ${resume ? "" : '<label>起草　<select id="primary">' + (!first ? '<option value="">请选择</option>' : "") + engineOptions(p, first) + "</select></label>"}
    <label>${final ? "终审" : "复核"}　<select id="reviewer" ${final ? "disabled" : ""}>${resume ? "" : '<option value="">暂不复核</option>'}${engineOptions(p, check)}</select></label>
    ${resume ? "" : '<label><input type="checkbox" id="third" ' + (p.third ? "checked" : "") + "> 再由 WorkBuddy 终审（需 Codex 和 DeepSeek）</label>"}
    <a href="#connect">助手设置 →</a></details>
    <small>确认后会发送给所列助手，可能消耗账号额度。Codex 还可能加载本机全局指令。</small>
    <label id="publicConfirm" hidden><input type="checkbox" id="public"> 确认上述内容可公开，允许交给所选助手</label>
    <div class="line"><span id="cost" class="hint"></span>${button(resume ? "resumeCheck" : "start", resume ? "确认复核" : p.feedback ? "确认修订" : "确认并开始", true)}</div></section>`;
}
function bindNoteForm() {
  if ($("#reviewer")) {
    const p = data.projects[route()[0]];
    const update = () => {
      const primary = $("#primary")?.value,
        reviewer = $("#reviewer").value;
      const third =
        $("#third")?.checked ||
        (!$("#primary") && p.third && !p.review && reviewer === p.reviewer);
      const final = !$("#primary") && p.review && p.third;
      const tasks = [
        primary && primary + (p.feedback ? " 修订" : " 起草"),
        reviewer &&
          reviewer +
            (final
              ? " 终审"
              : reviewer === (primary || p.primary)
                ? " 新会话复核"
                : " 复核"),
        third && "WorkBuddy 终审",
      ].filter(Boolean);
      const external =
        third || [primary, reviewer].some((x) => x && x !== "Codex");
      $("#publicConfirm").hidden = !external;
      $("#public").checked = false;
      const missing =
        [primary, reviewer, third && "WorkBuddy"].some(
          (x) => x && !setup.engines[x],
        ) ||
        ($("#primary") && !primary);
      const desktop = [primary, reviewer].includes("DeepSeek桌面");
      $("#summary").innerHTML =
        "<strong>" +
        tasks.map(esc).join("　→　") +
        '</strong><p class="muted">每位助手接收上方目标和所列内容。' +
        (reviewer ? "复核还会收到初稿。" : "") +
        (third || final ? "终审还会收到复核意见。" : "") +
        (desktop ? "桌面模式会占用电脑。" : "") +
        ([primary, reviewer].includes("Codex") &&
        setup.engines.Codex === "请检查登录"
          ? "请先运行 codex login。"
          : "") +
        "</p>" +
        (missing
          ? '<p class="warn">有助手不可用，请调整选择或检查安装。</p>'
          : "");
      $("#cost").textContent = tasks.length + " 次调用";
      $("#summary").closest("section").querySelector(".primary").disabled =
        !!missing;
    };
    if (
      $("#third") &&
      !$("#third").checked &&
      !["Codex", "DeepSeek", "WorkBuddy"].every((n) => setup.engines[n])
    )
      $("#third").closest("label").hidden = true;
    if ($("#third"))
      $("#third").onchange = () => {
        if ($("#third").checked) {
          if (!["Codex", "DeepSeek"].includes($("#primary").value))
            $("#primary").value = "Codex";
          $("#reviewer").value =
            $("#primary").value === "Codex" ? "DeepSeek" : "Codex";
          if (!$("#reviewer").value) $("#third").checked = false;
        }
        update();
      };
    for (const el of [$("#primary"), $("#reviewer")])
      if (el)
        el.onchange = () => {
          if ($("#third")) $("#third").checked = false;
          update();
        };
    update();
  }
  if (!$("#target")) return;
  pickedKey = null;
  if (selected && route()[0] === "draft" && !route()[1]) {
    $("#materialText").hidden = false;
    $("#sourceText").value = selected;
    $("#target").value = "根据所附说明继续完成：" + selected.split("\n")[0];
    selected = null;
  }
  if ($("#keep"))
    $("#keep").onchange = (e) =>
      ($("#addTools").hidden = $("#material").hidden = e.target.checked);
  const read = async (f) => {
    if (!f) return;
    try {
      if (!/\.(md|csv|txt)$/i.test(f.name) || f.size > 72000)
        throw Error("请选择小于 72 KB 的文本文件");
      const s = new TextDecoder("utf-8", { fatal: true }).decode(
        await f.arrayBuffer(),
      );
      if (s.length > 18000 || s.includes("\0"))
        throw Error("请提供不超过 18000 字的纯文本");
      $("#materialText").hidden = false;
      pickedKey = null;
      $("#pickStatus").textContent = "普通导入，未保护原件";
      $("#sourceText").value = s;
      $("#error").textContent = "";
    } catch (e) {
      fail(e);
    }
  };

  $(".composer").ondragover = (e) => e.preventDefault();
  $(".composer").ondrop = (e) => {
    e.preventDefault();
    read(e.dataTransfer.files[0]);
  };
}
function notePage(p) {
  const live = p.state === "running",
    plan = p.state === "plan";
  const resume =
    !live &&
    p.answer &&
    (!p.review || (p.third && !p.finalReview)) &&
    ["blocked", "cancelled", "delivered", "unknown"].includes(p.state);
  const fields = (label, text) =>
    text ? `<h3>${label}</h3><pre>${esc(text)}</pre>` : "";
  const materials =
    fields("本轮材料", p.source) +
    fields("上轮成果", p.previous) +
    fields("修订依据", p.feedback?.join("\n")) +
    fields("已采纳的经验", p.methods);
  const canRevise = p.review && ["done", "disputed"].includes(p.state);
  const output = p.answer
    ? `<section><h2>${p.feedback ? "修订稿" + (!p.review ? " · 未再次复核" : "") : "本轮成果"}</h2><pre class="result">${esc(p.answer)}</pre>
    ${p.review ? '<div class="notice"><b>' + esc(p.reviewer) + " 复核 · " + (p.review.pass ? "通过" : "有异议") + "</b><p>" + esc(p.review.note) + "</p></div>" : ""}
    ${p.finalReview ? '<div class="notice"><b>WorkBuddy 终审 · ' + (p.finalReview.pass ? "通过" : "有异议") + "</b><p>" + esc(p.finalReview.note) + "</p></div>" : ""}
    <div class="line"><div class="tools">${button("saveText", p.feedback ? "保存修订稿" : p.review && !p.review.pass ? "保存原稿" : "保存成果")}<a href="#draft/${p.id}">继续写 →</a></div>
    ${canRevise ? button("revise", "按意见修订 →", p.state === "disputed") : ""}</div><small id="saved" role="status"></small></section>`
    : "";
  const active = p.runs.at(-1);
  const steps = p.runs
    .map(
      (r) =>
        `<details><summary>${esc(r.engine || "Codex")} · ${r.step === "final" ? "终审" : r.step === "check" ? "复核" : p.feedback ? "修订" : "起草"} · ${esc(r.status || "等待回执")}</summary><code>${esc(r.thread || "")} / ${esc(r.turn || "")}</code><p>${esc(r.tokens ?? "未知")} tokens · ${esc(r.seconds ?? "未知")} 秒</p></details>`,
    )
    .join("");
  return `<div class="line"><a href="#projects">← 项目</a><span class="pill">${labels[p.state]}</span></div>
    <h1>${esc(p.flowName || p.goal.slice(0, 60))}</h1>${p.flowName || p.goal.length > 60 ? fields("完整目标", p.goal) : ""}${p.parent ? '<a href="#' + p.parent + '">查看上一版 →</a>' : ""}
    ${!plan && !live && !p.answer ? button("retryDraft", "检查并重新开始") : ""}
    ${p.message ? '<p class="warn">' + esc(p.message) + "</p>" : ""}
    ${live ? '<section class="line"><b>' + esc(active?.engine || p.primary) + " · " + ({ check: "正在复核", final: "正在终审" }[active?.step] || (p.feedback ? "正在修订" : "正在起草")) + "…</b>" + button("cancel", "停止执行") + "</section>" : ""}
    ${output}
    ${plan ? "<section>" + (materials || "仅发送目标，未附加材料。") + (p.protected ? "<p>执行时原件将被独占锁定，其他程序也无法读取。请先关闭该文件。</p>" : "") + "</section>" + sendPanel(p) : ""}
    ${resume ? "<details " + (p.state === "blocked" ? "open" : "") + "><summary>复核此稿 · 查看发送内容</summary><pre>" + esc(p.input) + "</pre>" + sendPanel(p, true) + "</details>" : ""}
    ${p.answer && !live ? `<details><summary>保存为工作流</summary><section>只保存目标和助手分工。请删除目标中的私人信息。<label>名称<input id="flowName" value="${esc(p.goal.slice(0, 24))}" maxlength="60"></label><label>通用目标<textarea id="flowGoal" maxlength="1600">${esc(p.goal)}</textarea></label><p>${chain(p)}</p>${button("saveFlow", "保存工作流", true)}</section></details>` : ""}
    ${!plan && !live ? "<details><summary>本轮材料与调用记录</summary>" + materials + steps + "</details>" : ""}`;
}
function demo(step) {
  const intro =
    '<div class="line"><a href="#">← 返回首页</a><span class="pill">离线示例 · 不调用助手</span></div><h1>用户反馈周报</h1>';
  const pages = [
    "<p>把反馈整理成一段周报，写明人数和最该先修的问题。</p>" +
      table(data.tables.A) +
      '<p>模拟 Codex 起草，DeepSeek 复核。示例使用预设结果。</p><a href="#demo/1" class="btn primary">查看复核结果 →</a>',
    '<p>本周有 <mark>4 名用户</mark> 反馈了导出闪退、搜索慢和字号过小的问题。</p><div class="notice"><b>复核发现人数有误</b><br>前两条都来自 u1。按编号去重后，4 条反馈来自 3 人。</div><a class="btn primary" href="#demo/2">按意见修订 →</a>',
    '<p>本周收到 3 名用户的 4 条反馈。一位用户两次反映导出闪退，建议优先排查。另两位分别提到搜索耗时十秒和字号太小。</p><details><summary>对比初稿</summary>本周有 4 名用户反馈了导出闪退、搜索慢和字号过小的问题。</details><div class="line"><a href="#demo">重新体验</a><a href="#" class="btn primary">开始自己的项目 →</a></div>',
  ];
  return intro + "<section>" + (pages[Number(step)] || pages[0]) + "</section>";
}
function suggestion(p) {
  if (!p?.candidate || p.decision || p.state === "running") return "";
  return `<section><h2>本次提炼的经验 · 等你决定</h2><pre>${esc(p.candidate)}</pre><div class="line">${button("accept-project", "本项目长期采纳")}${button("accept-all", "所有项目采纳")}${button("accept-reject", "不采纳")}</div></section>`;
}
function memoryPanel(p) {
  const list = (data.memory || []).filter(
    (m) => !p || m.scope === "all" || m.scope === (p.family || p.id),
  );
  return (
    suggestion(p) +
    `<section><h2>${p ? "项目长期经验" : "已采纳的方法"}</h2><small>只影响 LocalDesk 之后发起的对话与交接。撤回不会更改历史交付。</small>
 ${list.map((m) => `<article><span>${m.scope === "all" ? "所有项目" : esc(data.projects[m.scope]?.goal.slice(0, 35) || "本项目")}</span><pre>${esc(m.text)}</pre>${button("forget-" + m.id, "撤回")}</article>`).join("") || "<p>暂无已采纳的方法</p>"}
 <textarea id="memo" rows="2" maxlength="600" placeholder="写下希望以后遵循的方法，不要包含隐私或密钥"></textarea>
 <div class="line"><select id="range" aria-label="经验范围">${p ? '<option value="' + p.id + '">本项目后续对话</option>' : ""}<option value="all">所有项目</option></select>${button("remember", "长期采纳")}</div></section>`
  );
}
function exchangePanel(p) {
  if (p.kind === "text" || !p.report) return "";
  return `<section><h2>交给其他助手复核</h2><p>DeepSeek Harness / WorkBuddy · 桌面手动交接。先核对内容，复制到新会话。不会自动发送。</p>
 ${button("handoff", "查看交接内容")}<div id="packet"></div>
 ${(p.external || []).map((r) => `<article>手动导入 · ${r.passed ? "通过" : "有异议"} · ${esc(r.ref)}<pre>${esc(r.note)}</pre></article>`).join("")}</section>`;
}
const localLabels = {
  flows: "工作流",
  tasks: "工作记录",
  sessions: "本机会话",
  cards: "工具",
  plans: "自动化",
  skills: "技能与插件",
};
function localRows(group, limit = Infinity, q = "") {
  return (library?.items || [])
    .map((x, i) => ({ ...x, i }))
    .filter(
      (x) =>
        (!group || x.group === group) &&
        (!q || (x.name + " " + x.summary).toLowerCase().includes(q)),
    )
    .slice(0, limit);
}
function localCards(rows) {
  return rows
    .map(
      (x) =>
        `<section><div class="line"><strong>${esc(x.name)}</strong>${x.paused ? "已暂停" : x.group === "plans" ? "" : button("select-" + x.i, x.steps ? "按步骤新建" : "带入新项目")}</div><small>${esc(x.summary)}</small>${x.steps ? "<details><summary>查看 " + x.steps.length + " 个步骤</summary>" + x.steps.map((s, i) => "<article>" + (i + 1) + " · " + esc(s.name) + " " + esc(s.purpose) + (x.paused ? "" : button("select-" + x.i + "-" + i, "选用此步")) + "</article>").join("") + "</details>" : ""}</section>`,
    )
    .join("");
}
function localHome() {
  if (!library) return "";
  const links = Object.entries(localLabels)
    .map(([k, name]) => {
      const count = localRows(k).length;
      return count
        ? '<a class="btn" href="#' + k + '">' + name + " · " + count + "</a>"
        : "";
    })
    .join("");
  return (
    (links
      ? '<div class="stack"><h2>本机资料</h2><div class="tools">' +
        links +
        "</div></div>"
      : "") +
    (library.issues.length
      ? "<small>" + esc(library.issues.join(" · ")) + "</small>"
      : "") +
    '<div class="tools stack">' +
    localRows("flows")
      .filter((x) => !x.paused)
      .map((x) => button("select-" + x.i, "▷ " + esc(x.name)))
      .join(" ") +
    "</div>"
  );
}
function catalogPage(key) {
  return (
    "<h1>" +
    localLabels[key] +
    "</h1><p>本机只读索引 · 带入的是简介或步骤，不含完整会话。发送前请检查。</p>" +
    localCards(localRows(key))
  );
}
async function noteAction(action, p, b) {
  const ref = p ? { id: p.id, rev: p.rev } : {};
  if (action === "detect") {
    setup = await api("engines");
    await load();
    return true;
  }
  if (action === "paste") {
    $("#materialText").hidden = false;
    $("#sourceText").focus();
    return true;
  }
  if (action === "retryDraft") {
    location.hash = (await api("retryDraft", ref)).id;
    return true;
  }
  if (action === "revise") {
    location.hash = (await api("revise", ref)).id;
    return true;
  }
  if (action === "saveFlow") {
    await api("saveFlow", {
      ...ref,
      name: $("#flowName").value,
      goal: $("#flowGoal").value,
    });
    location.hash = "flow";
    return true;
  }
  if (action.startsWith("removeFlow-")) {
    if (confirm("删除这个工作流？已完成的项目会保留。")) {
      await api("removeFlow", { key: action.slice(11) });
      await load();
    }
    return true;
  }
  if (action.startsWith("accept-")) {
    await api("decide", { ...ref, choice: action.slice(7) });
    await load();
    return true;
  }
  if (action === "loginWorkBuddy") {
    await api(action);
    b.textContent = "已请求启动，请在腾讯窗口完成登录";
    return true;
  }
  if (action === "pickOriginal") {
    const v = await api(action);
    if (v.key && $("#sourceText")) {
      $("#materialText").hidden = false;
      pickedKey = v.key;
      $("#sourceText").value = v.text;
      $("#pickStatus").textContent = "已选择受保护原件，内容已脱敏";
    }
    return true;
  }
  if (action === "draft") {
    const v = await api("draft", {
      goal: $("#target").value,
      pick: $("#keep")?.checked ? null : pickedKey,
      flow: route()[0] === "run" ? route()[1] : "",
      source: $("#sourceText").value,
      parent: route()[0] === "draft" ? route()[1] : "",
      keep: $("#keep")?.checked,
      previous: $("#prev")?.checked,
    });
    location.hash = v.id;
  } else if (action === "remember") {
    await api("remember", {
      scope: $("#range").value,
      text: $("#memo").value,
      origin: p?.id,
    });
    await load();
  } else if (action.startsWith("forget-")) {
    await api("forget", { key: action.slice(7) });
    await load();
  } else if (action.startsWith("select-")) {
    const [, i, j] = action.split("-"),
      v = library.items[i];
    if (v.paused) return true;
    selected = [
      v.name,
      v.summary,
      ...(j !== undefined ? [v.steps[j]] : v.steps || []).map((x) =>
        [x.name, x.purpose, x.input, x.output].filter(Boolean).join(" · "),
      ),
    ].join("\n");
    location.hash = "draft";
  } else if (action === "saveText") {
    $("#saved").textContent = "已保存到 " + (await api(action, ref)).path;
  } else if (action === "handoff") {
    const result = await api(action, ref);
    $("#packet").innerHTML =
      `<textarea rows="8" id="outgoing" readonly>${esc(result.text)}</textarea>${button("copy", "复制交接内容")}<textarea rows="3" id="incoming" placeholder="粘贴对方返回的 JSON，系统核对交接编号"></textarea>${button("importReview", "保存复核意见")}`;
  } else if (action === "copy") {
    await navigator.clipboard.writeText($("#outgoing").value);
    b.textContent = "已复制";
  } else if (action === "importReview") {
    await api(action, { ...ref, value: $("#incoming").value });
    await load();
  } else return false;
  return true;
}
