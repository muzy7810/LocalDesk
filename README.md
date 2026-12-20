# LocalDesk 2 · Beta 2

A local-first Windows console for your existing AI workflows. See what needs a reply, run a saved workflow, inspect results and continue unfinished work in another assistant. The interface is in Simplified Chinese.

[Download for Windows x64](https://github.com/muzy7810/LocalDesk/releases/download/v2.0.0-beta.2/LocalDesk-Windows-x64.exe) · [Portable ZIP and checksums](https://github.com/muzy7810/LocalDesk/releases/tag/v2.0.0-beta.2) · [中文说明](README.zh-CN.md) · [Stable release](https://github.com/muzy7810/LocalDesk/releases/tag/v1.0.1)

![Today view with a running plan and meeting notes awaiting input](docs/home.png)

The screenshot shows workflows created and run in a test profile. No sample jobs or personal profiles ship with the app.

## Start

1. Double-click the EXE. It installs under your local application data folder and opens an Edge app window or your browser. This beta is unsigned. Alternatively, extract the ZIP and run LocalDesk.cmd. Python is included.
2. Open 技能库 to see skills and 定时计划 to review schedules. 连接与设置 shows which sources are unavailable. Discovery alone never starts a workflow.
3. Choose 新任务 or use a skill. Save repeatable work as a workflow. Each step can use a different assistant. Resume reruns the unfinished step with earlier results. See 执行记录 for output and receipts.

## Connections

- Read installed SKILL.md definitions, plugin caches and recent project folders. Add other directories as needed. Matching names keep their source copies. Using a skill sends its instructions to a text assistant. Tools and scripts are separate dependencies.
- Inspect compatible Codex, DeepSeek Harness and WorkBuddy schedules. Codex and Harness schedules are read-only. WorkBuddy switching is experimental and requires a compatible signed-in desktop window.
- Control matching Windows scheduled tasks and GitHub Actions in place. GitHub uses your signed-in gh CLI for known workflow repositories or up to 15 owned repositories and 30 recent runs per repository. Manual requests need a compatible trigger and permissions. Starting a native plan can have external effects. A scheduler exit code alone cannot confirm a business outcome.
- Custom business scripts and ledgers require a private adapter. The app does not execute arbitrary discovered scripts.
- Text workflows need a signed-in compatible assistant. Use [Codex CLI](https://github.com/openai/codex) on Windows, or see the [connection guide](README.zh-CN.md) for experimental DeepSeek Harness and Tencent CLI support.

## Data and development

The UI connects to loopback. LocalDesk stores inputs, results, workflow notes and handoffs in plain text under Documents/LocalDesk-Private/desk-beta. Beta 1 projects and results are copied on first use. Discovery reads local indexes and can query GitHub. Set LOCALDESK_NO_IMPORT=1 before starting to disable discovery. Task inputs, skill instructions and prior results can be sent to each selected provider and incur costs. A folder grant can include future TXT, MD and CSV files. Keep secrets out of inputs. The app is not a system sandbox.

For source builds use Windows x64, Python 3.12+, pywin32, Pillow and the .NET Framework C# compiler. Run `python -m unittest discover -s tests` and `python build.py`. The builder verifies pinned runtime downloads. [MIT](LICENSE) covers LocalDesk. Runtime licenses ship inside the package.
