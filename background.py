from pathlib import Path
import os, subprocess, json, shutil, time
from storage import need
import guard


class LoginRequired(ValueError):
    pass


def available():
    found = {}
    from codex_run import executable

    exe = executable()
    if exe:
        try:
            login = subprocess.run(
                [exe, "login", "status"],
                capture_output=True,
                timeout=5,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            found["Codex"] = "已登录" if login.returncode == 0 else "请检查登录"
        except (OSError, subprocess.TimeoutExpired):
            found["Codex"] = "登录待确认"
    app = Path(os.environ["LOCALAPPDATA"]) / "Programs/DeepSeek Harness"
    if (app / "DeepSeek Harness.exe").is_file():
        if (app / "resources/app.asar").is_file():
            found["DeepSeek"] = "已安装 · 登录待确认"

    try:
        command("WorkBuddy")
        found["WorkBuddy"] = "组件已安装 · 登录待确认"
    except ValueError:
        pass
    return found


def command(engine):
    app = Path(os.environ["LOCALAPPDATA"]) / "Programs/DeepSeek Harness"
    env = {
        k: os.environ[k]
        for k in (
            "SystemRoot",
            "COMSPEC",
            "USERPROFILE",
            "APPDATA",
            "LOCALAPPDATA",
            "TMP",
            "TEMP",
            "WINDIR",
            "SYSTEMDRIVE",
            "PATHEXT",
        )
        if k in os.environ
    }
    env["PATH"] = env["SystemRoot"] + "\\System32"
    if engine == "DeepSeek":
        env["ELECTRON_RUN_AS_NODE"] = "1"
        args = [
            app / "DeepSeek Harness.exe",
            "--expose-internals",
            app
            / "resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js",
            "headless",
            "--patch",
            Path(__file__).with_name("text-only.yml").resolve(),
            "--permission-mode",
            "read-only",
            "--approval-policy",
            "never",
            "--json",
            "-",
        ]
    else:
        need(engine == "WorkBuddy", "未知助手")
        package = (
            Path(env["LOCALAPPDATA"])
            / "LocalDesk/tencent-cli/node_modules/@tencent-ai/codebuddy-code"
        )
        cli = package / "bin/codebuddy"
        need(
            cli.is_file() and (package / "dist/codebuddy-lite-wb.mjs").is_file(),
            "未找到腾讯 WorkBuddy 后台组件",
        )
        runtimes = list(
            (Path.home() / ".workbuddy/binaries/node/versions").glob("*/node.exe")
        )
        node = str(runtimes[0]) if len(runtimes) == 1 else shutil.which("node.exe")
        need(node, "需要本机 Node.js")
        env["CODEBUDDY_SKIP_GIT_BASH_CHECK"] = "1"
        # Use the profile selected by Tencent's interactive CLI.
        profile = str(Path.home() / ".codebuddy")
        env.update(
            CODEBUDDY_FORCE_LITE_WB_BUNDLE="1",
            WORKBUDDY_CONFIG_DIR=profile,
            CODEBUDDY_CONFIG_DIR=profile,
            CODEBUDDY_DISABLE_AUTO_MEMORY="1",
            CODEBUDDY_CODE_DISABLE_AUTO_MEMORY="1",
            CODEBUDDY_DISABLE_PARENT_MEMORY="1",
            CODEBUDDY_MEMORY_ENABLED="0",
        )
        args = [
            node,
            cli,
            "--print",
            "--output-format",
            "json",
            "--tools",
            "",
            "--strict-mcp-config",
            "--setting-sources",
            "",
            "--no-session-persistence",
            "--max-turns",
            "1",
            "--system-prompt",
            "Use only supplied text. No tools.",
        ]
    return args, env


def run(engine, path, prompt, receipt, stop):
    args, env = command(engine)
    if engine == "DeepSeek":
        patch = path / "session-local.json"
        patch.write_text(
            json.dumps(
                [
                    {
                        "id": "session-persistence-jsonl",
                        "config": {"root": str(path / "sessions")},
                    }
                ]
            ),
            encoding="utf8",
        )
        args[args.index("--permission-mode") : args.index("--permission-mode")] = [
            "--patch",
            patch,
        ]
    start = time.monotonic()
    with subprocess.Popen(
        guard.command(args),
        cwd=path,
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        creationflags=subprocess.CREATE_NO_WINDOW,
    ) as child:
        try:
            first = prompt.encode()
            while True:
                try:
                    out, err = child.communicate(first, timeout=0.5)
                    break
                except subprocess.TimeoutExpired:
                    first = None
                    if stop.is_set():
                        child.kill()
                        return None
                    if time.monotonic() - start > 150:
                        child.kill()
                        raise ValueError(engine + " 已断开，远端结果未知，请勿重复发送")
        finally:
            if child.poll() is None:
                child.kill()
    message = (err + (out if child.returncode else b"")).lower()
    if any(
        k in message
        for k in (
            b"authentication required",
            b"account_sign_in_required",
            b"missing_credential",
            b"please use /login",
        )
    ):
        raise LoginRequired(
            engine + " 后台未登录，未取得模型答复。未切换桌面或其他助手。"
        )
    need(child.returncode == 0 and out.strip(), engine + " 后台未交付，未自动重试")
    final = json.loads(out.splitlines()[-1] if engine == "DeepSeek" else out)
    if engine == "WorkBuddy" and isinstance(final, list):
        need(
            final and isinstance(final[-1], dict) and final[-1].get("type") == "result",
            "WorkBuddy 未返回终态回执",
        )
        final = final[-1]
    usage = {}
    if engine == "DeepSeek":
        events = [json.loads(line) for line in out.splitlines() if line.strip()]
        usage["tokens"] = (
            sum(
                event.get("usage", {}).get("totalTokens", 0)
                for event in events
                if event.get("phase") == "step_end"
            )
            or None
        )
        need(
            final.get("type") == "final"
            and final.get("reason", {}).get("kind") == "completed",
            "DeepSeek 未完成",
        )
    answer = (
        final.get("result")
        or final.get("answer")
        or final.get("text")
        or final.get("message")
    )
    session = final.get("sessionId") or final.get("session_id")
    need(
        isinstance(answer, str) and session and not final.get("is_error"),
        "缺少可核对的会话回执",
    )
    receipt(
        dict(
            thread=session,
            model=final.get("model"),
            **usage,
            seconds=round(time.monotonic() - start, 2),
            status="completed",
        )
    )
    return answer


def login():
    # Only called by an explicit user click. Authentication stays inside the vendor CLI.
    args, env = command("WorkBuddy")
    root = Path(os.environ["LOCALAPPDATA"]) / "LocalDesk"
    env.pop("CODEBUDDY_FORCE_LITE_WB_BUNDLE")
    location = root / "WorkBuddyLogin"
    location.mkdir(exist_ok=True, parents=True)
    subprocess.Popen(
        args[:2], env=env, cwd=location, creationflags=subprocess.CREATE_NEW_CONSOLE
    )
