"""Read current scheduler state. A scheduler event is not a business receipt."""

import os, subprocess, shutil, json, tomllib, time, re, sqlite3
from datetime import datetime
from pathlib import Path
from inventory import database, HOSTS, identifier, read_json
from storage import need, APP
import folders


def stamp(ts):
    if not ts:
        return ""
    if isinstance(ts, str):
        return (
            datetime.fromisoformat(ts.replace("Z", "+00:00"))
            .astimezone()
            .isoformat(timespec="seconds")
        )
    if ts < 86400000:
        return ""
    return datetime.fromtimestamp(ts / 1000).astimezone().isoformat(timespec="seconds")


def cadence(raw):
    s = raw or ""
    if "FREQ=" not in s:
        return s
    m = re.search("BYHOUR=(\\d+);BYMINUTE=(\\d+)", s)
    t = re.search("T(\\d\\d)(\\d\\d)\\d\\d", s)
    times = m or t
    if "FREQ=DAILY" in s:
        freq = "每天"
    elif "BYDAY=MO,TU,WE,TH,FR" in s:
        freq = "工作日"
    else:
        return s
    return freq + (" %02d:%02d" % tuple(map(int, times.groups())) if times else "")


def plan(source, key, name, status, schedule="", **extra):
    return dict(
        id=identifier(source + str(key)),
        source=source,
        key=key,
        name=name,
        status=status,
        schedule=cadence(schedule),
        **extra
    )


def event(source, name, when, state, body="", **kw):
    return dict(
        source=source,
        name=name,
        time=stamp(when),
        state=state,
        body=str(body or "")[:10000],
        **kw
    )


def buddy():
    p = HOSTS["WorkBuddy"] / "workbuddy.db"
    if not p.exists():
        return None
    with database(p) as db:
        db.row_factory = sqlite3.Row
        running = {
            x[0]
            for x in db.execute(
                "select automation_id from automation_runtime_state where running=1"
            )
        }
        plans = [
            plan(
                "WorkBuddy",
                r["id"],
                r["name"],
                r["status"],
                r["rrule"],
                description=r["prompt"],
                last=stamp(r["last_run_at"]),
                next=stamp(r["next_run_at"]) if r["status"] == "ACTIVE" else "",
                control=True,
                running=r["id"] in running,
            )
            for r in db.execute("select * from automations where deleted_at is null")
        ]
        records = []
        for r in db.execute(
            "select * from automation_runs order by created_at desc limit 500"
        ):
            a = next((v for v in plans if v["key"] == r["automation_id"]), None)
            runs = json.loads(r["runs_json"] or "[]")
            body = "\n".join(str(x.get("output") or x.get("error") or "") for x in runs)
            state = {1: "done", 0: "error"}.get(r["result_success"], "unknown")
            if not body:
                body = r["failure_code"] or r["reason_code"] or r["status"]
            records.append(
                event(
                    "WorkBuddy",
                    a["name"] if a else r["thread_title"],
                    r["updated_at"],
                    state,
                    body,
                    plan=a["id"] if a else "",
                    session=r["thread_id"],
                )
            )
        return plans, records


def codex():
    home = HOSTS["Codex"]
    plans = {}
    records = []
    for p in (home / "automations").glob("*/automation.toml"):
        a = tomllib.loads(p.read_text("utf-8-sig"))
        k = a.get("id", p.parent.name)
        plans[k] = plan(
            "Codex",
            k,
            a["name"],
            a["status"],
            a.get("rrule"),
            description=a.get("prompt", ""),
        )
    for name in ["codex.db", "codex-dev.db"]:
        path = home / "sqlite" / name
        if not path.is_file():
            continue
        with database(path) as db:
            db.row_factory = sqlite3.Row
            for a in db.execute("select * from automations"):
                plans[a["id"]] = plan(
                    "Codex",
                    a["id"],
                    a["name"],
                    a["status"],
                    a["rrule"],
                    last=stamp(a["last_run_at"]),
                    description=a["prompt"],
                )
            for row in db.execute(
                "select * from automation_runs order by created_at desc limit 500"
            ):
                x = dict(row)
                a = plans.get(x["automation_id"])
                records.append(
                    event(
                        "Codex",
                        a["name"] if a else x.get("thread_title"),
                        x["updated_at"],
                        {"COMPLETED": "done", "FAILED": "error"}.get(
                            x["status"], "unknown"
                        ),
                        x.get("inbox_summary") or x["status"],
                        plan=a["id"] if a else "",
                    )
                )
        if plans or records:
            break
    return (list(plans.values()), records) if home.is_dir() else None


def harness():
    p = HOSTS["DeepSeek"] / "storages/schedule.json"
    if not p.is_file():
        return None
    plans = []
    records = []
    for k, a in read_json(p)["tables"]["tasks"].items():
        x = a["record"]
        b = plan(
            "DeepSeek",
            k,
            x["title"],
            a["status"].upper(),
            x.get("rrule"),
            description=x.get("prompt", ""),
        )
        plans.append(b)
        for r in a.get("deliveryHistory", {}).get("records", []):
            records.append(
                event(
                    "DeepSeek",
                    x["title"],
                    r.get("createdAt") or r.get("deliveredAt"),
                    "unknown",
                    r.get("status", "有投递记录"),
                    plan=b["id"],
                )
            )
    return plans, records


WIN = r"""
$s=New-Object -ComObject Schedule.Service
$s.Connect()
function Read-Tasks($folder){
 foreach ($t in $folder.GetTasks(0)){
  $d=$t.Definition
  $a=$d.Actions.Item(1)
  if (!$a.Path -or ($a.Path -notmatch '(?i)(pythonw?|powershell|pwsh|codex|dsh|workbuddy|node|cmd|wscript|cscript|bash)(\.exe)?$' -and $t.Name -notmatch '(?i)((^|[-_ ])agent([-_ ]|$)|skill|codex|deepseek|工作流|日报|助手|自动化)')){continue}
  $tr=$d.Triggers
  $repeat=''
  if($tr.Count){$repeat=$tr.Item(1).Repetition.Interval}
  $sha=[Security.Cryptography.SHA256]::Create()
  @{key=$t.Path;name=$t.Name;enabled=[bool]$t.Enabled;running=($t.State -eq 4);program=[IO.Path]::GetFileName($a.Path);repeat=$repeat;
  hash=[BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($t.Xml)));
  last=if($t.LastRunTime.Year -gt 2000){([datetimeoffset]$t.LastRunTime).ToString('o')};
  next=if($t.NextRunTime.Year -gt 2000){([datetimeoffset]$t.NextRunTime).ToString('o')};code=$t.LastTaskResult}
 }
 foreach($child in $folder.GetFolders(0)){if($child.Name -ne 'Microsoft'){Read-Tasks $child}}
}
ConvertTo-Json -Compress -InputObject @(Read-Tasks ($s.GetFolder('\')))
"""


def windows():
    plans = []
    events = []
    for a in folders.powershell(WIN, timeout=18):
        repeat = re.sub(r"^PT(\d+)M$", r"每 \1 分钟", a.get("repeat") or "按原计划")
        row = plan(
            "Windows",
            a["key"],
            a["name"],
            "ACTIVE" if a["enabled"] else "PAUSED",
            repeat,
            control=True,
            last=stamp(a["last"]),
            next=stamp(a["next"]),
            description=a["program"] + " · " + a["key"],
            running=a["running"],
            hash=a["hash"],
        )
        plans.append(row)
        if a["last"]:
            events.append(
                event(
                    "Windows",
                    a["name"],
                    a["last"],
                    (
                        "running"
                        if a["running"]
                        else "done" if a["code"] == 0 else "error"
                    ),
                    "计划进程返回码 " + str(a["code"]),
                    plan=row["id"],
                )
            )
    return plans, events


def gh(args, timeout=15):
    cli = shutil.which("gh.exe")
    need(cli, "未检测到 GitHub CLI")
    p = subprocess.run(
        [cli, *args],
        env=os.environ | {"GH_PROMPT_DISABLED": "1", "GODEBUG": "http2client=0"},
        capture_output=True,
        timeout=timeout,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    if (
        p.returncode
        and args[0] == "api"
        and "-X" not in args
        and b"timeout" in p.stderr.lower()
    ):
        p = subprocess.run(
            [cli, *args],
            env=os.environ | {"GH_PROMPT_DISABLED": "1", "GODEBUG": "http2client=0"},
            capture_output=True,
            timeout=timeout,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
    need(not p.returncode, "GitHub 请求失败，请检查登录、网络和仓库权限")
    return json.loads(p.stdout) if p.stdout.strip() else {}


def manual_workflow(base, path):
    # Only offer one-click dispatch for a visible trigger without required form fields.
    import base64
    from urllib.parse import quote

    if not path.startswith(".github/workflows/"):
        return False
    try:
        data = gh(["api", base.split("/actions/")[0] + "/contents/" + quote(path)])
        text = base64.b64decode(data["content"]).decode("utf-8-sig")
        return bool(
            re.search(
                r"(?m)^\s*(?:on\s*:\s*\[?[^#\n]*?\bworkflow_dispatch\b|workflow_dispatch\s*:)",
                text,
            )
        ) and not re.search(r"required\s*:\s*true", text, re.I)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        return False


def github(locators, issues):
    if not shutil.which("gh.exe"):
        return None
    repos = {}
    for url in locators:
        m = re.fullmatch(
            r"https://github.com/([\w.-]+/[\w.-]+)/actions/workflows/[\w.-]+", url
        )
        if m:
            repos[m[1]] = True
    if not repos:
        for r in gh(
            [
                "repo",
                "list",
                "--limit",
                "15",
                "--json",
                "nameWithOwner,isArchived,isFork",
            ]
        ):
            if not r["isArchived"] and not r["isFork"]:
                repos[r["nameWithOwner"]] = True
    plans = []
    events = []
    from concurrent.futures import ThreadPoolExecutor

    def read(repo):
        base = "repos/" + repo + "/actions/"
        try:
            rows = gh(["api", base + "workflows?per_page=100"])["workflows"]
            if not rows:
                return
            for r in rows:
                if r["state"] == "deleted":
                    continue
                code = str(r["id"])
                plans.append(
                    plan(
                        "GitHub",
                        base + "workflows/" + code,
                        r["name"],
                        {"active": "ACTIVE", "disabled_manually": "PAUSED"}.get(
                            r["state"], r["state"]
                        ),
                        repo,
                        control=r["state"] in ("active", "disabled_manually"),
                        url=r["html_url"],
                        path=r["path"],
                        manual=r["state"] == "active"
                        and manual_workflow(base, r["path"]),
                    )
                )
            for r in gh(["api", base + "runs?per_page=30"])["workflow_runs"]:
                key = base + "workflows/" + str(r["workflow_id"])
                state = (
                    "running"
                    if r["status"] in ("queued", "in_progress")
                    else {
                        "success": "done",
                        "failure": "error",
                        "cancelled": "paused",
                    }.get(r["conclusion"], "unknown")
                )
                events.append(
                    event(
                        "GitHub",
                        r["name"] or repo,
                        r["run_started_at"] or r["created_at"],
                        state,
                        repo
                        + " · "
                        + r["event"]
                        + " · "
                        + str(r["conclusion"] or r["status"]),
                        url=r["html_url"],
                        run=r["id"],
                        plan=identifier("GitHub" + key),
                    )
                )
        except (OSError, ValueError, KeyError, subprocess.SubprocessError):
            issues.append(repo + " 的 GitHub Actions 读取不完整")

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(read, repos))
    return sorted(plans, key=lambda r: r["key"]), events


def switch(row, action):
    src = row["source"]
    target = row["key"]
    enable = action == "enable"
    need(
        row.get("control") and action in ("enable", "disable", "run"),
        "此计划仅支持查看",
    )
    if src == "Windows":
        script = (
            WIN.split("function Read-Tasks")[0]
            + r"""
$r=$env:LOCALDESK_TASK|ConvertFrom-Json
$t=$s.GetFolder($r.path.Substring(0,$r.path.LastIndexOf('\')+1)).GetTask($r.path.Substring($r.path.LastIndexOf('\')+1))
$sha=[Security.Cryptography.SHA256]::Create()
if([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($t.Xml))) -ne $r.hash){throw 'changed'}
if($r.action -eq 'run'){
 if(!$t.Enabled -or $t.State -eq 4){throw 'busy'}
 $x=$t.Run($null)
 if(!$x.InstanceGuid){throw 'missing'}
}else{$t.Enabled=($r.action -eq 'enable');if($t.Enabled -ne ($r.action -eq 'enable')){throw 'failed'}}
'true'
"""
        )
        folders.powershell(
            script, json.dumps(dict(path=target, hash=row["hash"], action=action))
        )
    elif src == "GitHub":
        old = gh(["api", target])
        need(
            old["state"] == ("disabled_manually" if enable else "active"),
            "计划状态已变化，请刷新",
        )
        if action == "run":
            need(row.get("manual"), "请在 GitHub 上查看运行条件")
            repo = target.split("/actions/")[0]
            branch = gh(["api", repo])["default_branch"]
            gh(["api", target + "/dispatches", "-X", "POST", "-f", "ref=" + branch])
        else:
            gh(["api", target + "/" + action, "-X", "PUT"])
            need(
                gh(["api", target])["state"]
                == ("active" if enable else "disabled_manually"),
                "GitHub 状态尚未更新，请刷新核实",
            )
    elif src == "WorkBuddy":

        def current():
            rows = buddy()[0]
            matches = [r for r in rows if r["name"] == row["name"]]
            need(
                len(matches) == 1
                and matches[0]["key"] == target
                and matches[0]["description"] == row["description"],
                "计划重名或内容已变化，未操作",
            )
            return matches[0]

        need(current()["status"] == row["status"] and action != "run", "请刷新计划状态")
        req = dict(name=row["name"], description=row["description"], enable=enable)
        result = folders.powershell(
            (APP / "buddy.ps1").read_text("utf-8-sig"), json.dumps(req), timeout=20
        )
        need(
            result == "requested",
            "未找到匹配的 WorkBuddy 任务开关。请确认桌面端已打开并登录。",
        )
        for _ in range(15):
            if current()["status"] == ("ACTIVE" if enable else "PAUSED"):
                return
            time.sleep(0.35)
        raise ValueError("无法核实开关变化，请在 WorkBuddy 查看")
