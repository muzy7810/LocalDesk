# LocalDesk

**You built it with AI. Find it, run it, pick it up again.**

A local-first Windows library for the little tools you build with AI. Search by purpose, launch the tool, find its latest outputs and hand the project back to an assistant. No hosted backend or always-on model. The UI is in Simplified Chinese.

[Download Windows x64](https://github.com/muzy7810/LocalDesk/releases/download/v3.0.0-beta.1/LocalDesk-Windows-x64.exe) · [Portable ZIP & checksums](https://github.com/muzy7810/LocalDesk/releases/tag/v3.0.0-beta.1) · [中文说明](README.zh-CN.md) · [Previous beta](https://github.com/muzy7810/LocalDesk/releases/tag/v2.0.0-beta.2)

![LocalDesk with a text counter, an outline extractor and a speaking timer](docs/home.png)

These are working tools in a test workspace. No personal tools, accounts or ledgers ship in the package.

## Get started

1. Double-click the unsigned EXE. It extracts per user and opens an Edge app window or the default browser. Alternatively extract the entire ZIP and run LocalDesk.cmd.
2. Check 发现项目 for older projects or choose 添加工具 to connect a project folder. Use Ctrl K to search and Enter to open. No assistant is needed for browsing or launching.
3. Install the [registration skill](skills/localdesk-register/SKILL.md) from 添加工具. Ask your agent to register the tool and update the same record after future edits. Invocation depends on the agent. There is no global post-task hook.

## A portable record

An agent writes `localdesk.tool.json` at the project root. Keep the ID stable. Only id, name and purpose are required.

```json
{
  "id": "reading-list-57b8fdab",
  "name": "Reading list",
  "purpose": "Group this week's articles by topic.",
  "entry": "index.html",
  "output": "reports",
  "handoff": "Check for duplicate links with sample.txt."
}
```

Refresh checks known project folders and recent assistant workspaces. Link a folder if it is outside that scope. LocalDesk supports HTTPS links, HTML, standalone EXEs and argument-free Python tools with an installed interpreter. Opening an app is a launch request. Registration never schedules or runs a command. Only use projects you trust.

With Codex installed, send a README excerpt for organization, preview an edit to a small standalone HTML file, or open an interactive coding session in the project. Backups keep one previous page. External assistants may charge for usage. The original schedule and text-workflow features are under 更多资源. Custom private business integrations are separate.

## Local data and development

Loopback UI. Records and backups are plain text in Documents/LocalDesk-Private/desk-3 under your profile. First launch copies previous beta projects and results. Discovery reads local indexes and may query GitHub with the signed-in gh CLI. Set LOCALDESK_NO_IMPORT=1 before launch to skip default discovery. Review the [data boundaries and upgrade guide](README.zh-CN.md) before using private projects.

For Windows x64 builds use Python 3.12+, pywin32, Pillow and the .NET Framework C# compiler. Run `python -m unittest discover -s tests` and `python build.py`. The builder checks pinned runtime downloads. [MIT](LICENSE) for LocalDesk. Python and pywin32 licenses are in the packaged runtime.
