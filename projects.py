"""Public feedback preview. Only selected sample rows enter a model request."""

import json, secrets, threading
from storage import atomic, encode, need, now, digest
from codex_run import execute
import original
import deepseek_run, background, tempfile
from context_notes import project_op, compose, instructions

TABLES = {
    "A": [
        ["A1", "u1", "导出时闪退"],
        ["A2", "u1", "导出又闪退了"],
        ["A3", "u2", "搜索等了十秒"],
        ["A4", "u3", "字号太小"],
    ],
    "B": [
        ["B1", "v1", "收不到验证码"],
        ["B2", "v2", "验证码一直没来"],
        ["B3", "v2", "提醒关不掉"],
        ["B4", "v3", "希望能离线查看"],
        ["B5", "v4", "离线打不开"],
    ],
    "C": [
        ["C1", "", "支付按钮找不到"],
        ["C2", "w2", "通知太多"],
        ["C3", "w3", "打开很慢"],
    ],
}
RULE = "分列反馈人数和条数，按用户编号去重，缺编号时人数标为未知"


def counts(p):
    rows = p["rows"]
    data = dict(rows=len(rows))
    if p["rule"]:
        users = {r[1] for r in rows}
        data["people"] = None if "" in users else len(users)
    return data


def prompt(p, step):
    common = (
        "目标："
        + p["goal"]
        + "。只返回 JSON，不用代码围栏。统计口径："
        + (RULE if p["rule"] else "仅统计条数")
        + "。原表 [行号,用户编号,反馈]："
        + json.dumps(p["rows"], ensure_ascii=False)
    )
    if step == "review":
        return (
            common
            + '。独立核对统计、引用及建议，返回 {"pass":true或false,"note":"具体中文依据或问题"}。待核报告：'
            + json.dumps(p["report"], ensure_ascii=False)
        )
    return (
        common
        + "。返回以下格式，统计值请自行计算。fixes 恰好三组不同问题，每组只引用一行，中文建议须具体。"
        + json.dumps(
            dict.fromkeys(counts(p), "数字或null")
            | {"fixes": [["行号", "逐字原文", "建议"]]},
            ensure_ascii=False,
        )
    )


def validate(p, step, d):
    need(isinstance(d, dict), "结果格式不完整")
    if step == "review":
        need(
            type(d.get("pass")) is bool
            and isinstance(d.get("note"), str)
            and d["note"].strip(),
            "复核缺少依据",
        )
        return {k: d[k] for k in ("pass", "note")}
    expected = counts(p)
    need(
        all(
            k in d and type(d[k]) == type(v) and d[k] == v for k, v in expected.items()
        ),
        "统计与原表不一致",
    )
    fixes = d.get("fixes")
    need(isinstance(fixes, list) and len(fixes) == 3, "应交付三条建议")
    source = {r[0]: r[2] for r in p["rows"]}
    seen = set()
    for f in fixes:
        need(
            isinstance(f, list)
            and len(f) == 3
            and all(isinstance(x, str) and x.strip() for x in f),
            "建议缺少引用或内容",
        )
        key, quote, _ = f
        need(key not in seen and source.get(key) == quote, "引用重复或与原文不符")
        seen.add(key)
    return dict(expected, fixes=fixes)


class Projects:
    def __init__(self, root):
        self.root = root
        root.mkdir(parents=True, exist_ok=True)
        self.file = root / "projects.json"
        self.lock = threading.RLock()
        self.active = {}
        self.picks = {}
        from core import Desk
        from context_notes import ReadOnlyWorkspace

        self.classic = Desk(None, store=ReadOnlyWorkspace())
        self.data = (
            json.loads(self.file.read_bytes())
            if self.file.exists()
            else dict(rule="ask", projects={})
        )
        for p in self.data["projects"].values():
            if p["state"] == "running":
                self.change(
                    p, "unknown", "进程中断，执行结果未知。请核对回执，系统不会重发。"
                )

    def save(self):
        atomic(self.file, encode(self.data))

    def change(self, p, state, message=""):
        p.update(state=state, message=message, updated=now(), rev=p["rev"] + 1)
        self.save()

    def request(self, b):
        if b["op"] == "classic":
            request = b["request"]
            need(
                request.get("op")
                in (
                    "library",
                    "find",
                    "settings",
                    "activity",
                    "query",
                    "choices",
                    "detail",
                    "playbook",
                    "answer",
                ),
                "预览版仅支持读取，请在正式版管理原有资料",
            )
            return self.classic.request(request)
        if b["op"] == "pickOriginal":
            import local_sources
            from context_notes import mask

            path = local_sources.powershell(
                local_sources.FILE_PICKER.replace(
                    "*.pdf;*.docx;*.xlsx;*.pptx;*.png;*.jpg;*.jpeg;*.csv;*.webp",
                    "*.csv",
                ),
                timeout=120,
            )
            if not path:
                return {}
            meta, text = original.inspect_file(path)
            key = secrets.token_hex(16)
            with self.lock:
                self.picks[key] = meta
            return dict(key=key, text=mask(text))
        if b["op"] == "loginWorkBuddy":
            background.login()
            return {}
        with self.lock:
            op = b["op"]
            projects = self.data["projects"]
            if op in (
                "draft",
                "revise",
                "saveFlow",
                "removeFlow",
                "retryDraft",
                "remember",
                "forget",
                "catalog",
                "handoff",
                "importReview",
                "saveText",
            ):
                return project_op(self, b)
            if op == "engines":
                from context_notes import ReadOnlyWorkspace

                return dict(
                    engines=background.available(),
                    classic=ReadOnlyWorkspace.path.is_file(),
                )
            if op == "list":
                snapshot = json.loads(
                    encode(dict(self.data, tables=TABLES, method=RULE))
                )
                for record in snapshot["projects"].values():
                    record["methods"] = (
                        instructions(self.data, record)
                        if record["state"] == "plan"
                        else record.get("methods", "")
                    )
                    record["protected"] = bool(record.pop("original", None))
                return snapshot
            if op == "rule":
                need(b["value"] in ("ask", "adopt", "reject"), "无效选择")
                self.data["rule"] = b["value"]
                self.save()
                return {}
            if op == "plan":
                key = b["table"]
                need(key in TABLES, "请选择公开样表")
                parent = projects.get(b.get("parent"))
                if b.get("parent"):
                    need(parent and parent.get("report"), "请选择已交付的项目")
                goal = b["goal"].strip()
                need(0 < len(goal) <= 160, "请填写简短的反馈分析目标")
                uid = secrets.token_hex(8)
                rows = TABLES[key]
                projects[uid] = dict(
                    id=uid,
                    rev=0,
                    state="plan",
                    updated=now(),
                    goal=goal,
                    table=key,
                    rows=rows,
                    version=digest(encode(rows))[:8],
                    rule=self.data["rule"] == "adopt",
                    parent=parent["id"] if parent else "",
                    runs=[],
                )
                self.save()
                return dict(id=uid)
            p = projects[b["id"]]
            need(b["rev"] == p["rev"], "状态已变化，请刷新查看")
            if op == "decide":
                need(p.get("candidate") and not p.get("decision"), "已处理")
                need(b["choice"] in ("all", "project", "reject"), "范围无效")
                if b["choice"] != "reject":
                    project_op(
                        self,
                        dict(
                            op="remember",
                            scope="all" if b["choice"] == "all" else p["id"],
                            text=p["candidate"],
                            origin=p["id"],
                        ),
                    )
                p["decision"] = b["choice"]
                self.change(p, p["state"], p.get("message", ""))
                return {}
            if op == "export":
                need(p.get("report"), "暂无可保存的报告")
                d = p["report"]
                lines = [
                    p["goal"],
                    f"样表 {p['table']} · {p['version']}",
                    f"{d['rows']} 条反馈",
                ]
                if p["rule"]:
                    lines.append(
                        "反馈人数："
                        + str(d["people"] if d["people"] is not None else "未知")
                    )
                lines.extend(
                    f"• {action}（{key}「{quote}」）"
                    for key, quote, action in d["fixes"]
                )
                review = p.get("review")
                lines.append(
                    (
                        ("复核通过：" if review["pass"] else "复核有异议：")
                        + review["note"]
                    )
                    if review
                    else "未复核"
                )
                lines.extend(["原表"] + [" | ".join(r) for r in p["rows"]])
                path = self.root / f"反馈报告-{p['table']}-{p['id']}-v{p['rev']}.txt"
                raw = "\n\n".join(lines).encode("utf-8-sig")
                if path.exists():
                    need(path.read_bytes() == raw, "同名报告已被改动，请先将其另存。")
                else:
                    atomic(path, raw)
                return dict(path=str(path))
            if op == "cancel":
                need(p["id"] in self.active, "执行已结束")
                self.active[p["id"]].set()
                return {}
            if op == "resumeCheck":
                need(p["id"] not in self.active, "上一步还在收尾，请稍后重试")
                need(
                    p["state"] in ("blocked", "delivered", "cancelled", "unknown")
                    and p.get("answer")
                    and p.get("input"),
                    "仅可复核已有成品",
                )
                step = "check"
            elif op == "start":
                need(p["state"] == "plan", "请勿重复执行")
                need(b["scope"] in ("all", "analysis"), "请选择执行范围")
                p.update(rule=bool(b.get("rule")), scope=b["scope"])
                step = "analysis"
            elif op == "review":
                need(p["state"] == "ready", "当前不能复核")
                step = "review"
            else:
                raise ValueError("不支持此操作")
            need(
                b.get("memoryRev", 0) == self.data.get("memoryRev", 0),
                "工作方法发生变化，请刷新后确认",
            )
            if p.get("kind") == "text":
                primary = b.get("primary", "Codex")
                reviewer = b.get("reviewer", "")
                need(
                    primary in ("Codex", "DeepSeek", "WorkBuddy", "DeepSeek桌面")
                    and reviewer
                    in ("", "Codex", "DeepSeek", "WorkBuddy", "DeepSeek桌面"),
                    "助手不可用",
                )
                need(
                    not any(x and x != "Codex" for x in (primary, reviewer))
                    or b.get("public") is True,
                    "外部助手仅限已确认的公开材料",
                )
                need(
                    not p.get("original") or "DeepSeek桌面" not in (primary, reviewer),
                    "保护原件时仅允许后台执行",
                )
                if step == "check" and p.get("review") and p.get("third"):
                    need(reviewer == "WorkBuddy", "请仅恢复 WorkBuddy 终审")
                    step = "final"
                elif step == "check":
                    need(reviewer, "请选择复核助手")
                    if reviewer != p.get("reviewer"):
                        p["third"] = False
                    need(not p.get("third") or b.get("public") is True, "请确认后续终审可接收公开材料")
                    p["reviewer"] = reviewer
                else:
                    third = b.get("third") is True
                    need(
                        not third or {primary, reviewer} == {"Codex", "DeepSeek"},
                        "三平台模式需要 Codex 和 DeepSeek 分别起草和复核",
                    )
                    p.update(primary=primary, reviewer=reviewer, third=third)
                    step = "write"
                p["scope"] = "analysis"
            if step not in ("check", "final", "review"):
                p["methods"] = instructions(self.data, p)
            if step == "write":
                p["input"] = compose(self.data, p)
            stop = threading.Event()
            self.active[p["id"]] = stop
            self.change(p, "running")
            threading.Thread(
                target=self.work, args=(p, step, stop), daemon=True
            ).start()
            return {}

    def work(self, p, step, stop):
        try:
            with original.protect_original(p.get("original")):
                self.run_steps(p, step, stop)
        except Exception as exc:
            with self.lock:
                self.change(
                    p,
                    "unknown",
                    (
                        str(exc)
                        if isinstance(exc, ValueError)
                        else "原件保护或还原失败，请检查文件是否被占用。已停止。"
                    ),
                )
        finally:
            with self.lock:
                if self.active.get(p["id"]) is stop:
                    self.active.pop(p["id"], None)

    def run_steps(self, p, step, stop):
        try:
            while True:
                with self.lock:
                    engine = (
                        "WorkBuddy"
                        if step == "final"
                        else p.get(
                            "reviewer" if step == "check" else "primary", "Codex"
                        )
                    )
                    if stop.is_set():
                        self.change(p, "cancelled", "已停止，已完成的结果仍保留。")
                        return
                    item = dict(step=step, started=now(), engine=engine)
                    p["runs"].append(item)
                    self.save()

                def receipt(info):
                    with self.lock:
                        item.update(info)
                        self.save()

                if step == "write":
                    request = (
                        p["input"]
                        + "\n输出单行 JSON 对象，answer 字段写成品，lesson 字段根据这次工作提炼一条可长期复用的具体方法（不含人名、数据、文件名和本次业务细节，80字内）。"
                    )
                elif step in ("check", "final"):
                    request = (
                        p["input"]
                        + "\n现在只独立核对下方成品是否符合目标与材料，不重新写作。仅返回单行 JSON，pass 为布尔值，note 用中文说明依据或纠错，具体指出问题，引用逐字原文并注明证据不足的判断，lesson 从复核中提炼一条可长期复用的方法，不含私人细节，80字内。成品："
                        + json.dumps(p["answer"], ensure_ascii=False)
                    )
                else:
                    request = p["methods"] + prompt(p, step)
                if step == "final":
                    request += (
                        "\n已有复核意见："
                        + json.dumps(p["review"], ensure_ascii=False)
                        + "。请终审核对原文、初稿与复核意见。"
                    )
                with tempfile.TemporaryDirectory(prefix="LocalDesk-run-") as work:
                    from pathlib import Path

                    path = Path(work)
                    if engine == "DeepSeek桌面":
                        raw = deepseek_run.run(request, receipt, stop)
                    elif engine == "Codex":
                        raw = execute(path, request, receipt, stop)
                    else:
                        raw = background.run(engine, path, request, receipt, stop)
                with self.lock:
                    if raw is None:
                        self.change(p, "cancelled", "已取消，已完成的内容仍保留。")
                        return
                    if step in ("write", "check", "final"):
                        result = json.loads(raw)
                        if step == "write":
                            need(
                                isinstance(result.get("answer"), str)
                                and result["answer"].strip(),
                                "答复为空",
                            )
                            p["answer"] = result["answer"]
                            if engine != "DeepSeek桌面":
                                self.data["lastPrimary"] = engine
                            if (
                                isinstance(result.get("lesson"), str)
                                and 0 < len(result["lesson"]) <= 600
                            ):
                                p["candidate"] = result["lesson"]
                            if p["reviewer"] and not stop.is_set():
                                self.save()
                                step = "check"
                                continue
                        else:
                            p["finalReview" if step == "final" else "review"] = (
                                validate(p, "review", result)
                            )
                            if step == "check" and p.get("third") and not stop.is_set():
                                self.save()
                                step = "final"
                                continue
                        lesson = result.get("lesson")
                        if (
                            not p.get("decision")
                            and isinstance(lesson, str)
                            and 0 < len(lesson.strip()) <= 600
                        ):
                            p["candidate"] = lesson.strip()
                        self.change(
                            p,
                            (
                                "delivered"
                                if step == "write"
                                else (
                                    "done"
                                    if result["pass"] and p["review"]["pass"]
                                    else "disputed"
                                )
                            ),
                        )
                        return
                    try:
                        result = validate(p, step, json.loads(raw))
                    except ValueError as exc:
                        message = (
                            "答复不是有效 JSON"
                            if isinstance(exc, json.JSONDecodeError)
                            else str(exc)
                        )
                        self.change(p, "invalid", message + "，未通过验收。")
                        return
                    if step == "review":
                        p["review"] = result
                        self.change(p, "done" if result["pass"] else "disputed")
                        return
                    p["report"] = result
                    p["candidate"] = (
                        "按用户编号去重，人数与反馈条数分别列出，编号缺失时人数标为未知。逐条核对所引原文。"
                    )
                    if p["scope"] == "analysis" or stop.is_set():
                        self.change(p, "ready")
                        return
                    self.save()
                    step = "review"
        except background.LoginRequired as exc:
            with self.lock:
                item["status"] = "未登录"
                self.change(p, "blocked", str(exc))
        except Exception as exc:
            with self.lock:
                self.change(
                    p,
                    "unknown",
                    (
                        str(exc)
                        if type(exc) == ValueError
                        else "未能确认执行结果，请核对回执。不会自动重发。"
                    ),
                )
