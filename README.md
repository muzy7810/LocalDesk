# LocalDesk

A personal Windows workspace for AI skills, reusable work and the files you made. Search once, copy a complete step, open a project or find the last deliverable.

[简体中文](README.zh-CN.md) · [Published builds](https://github.com/muzy7810/LocalDesk/releases)

## [Download Beta 6 for Windows x64](https://github.com/muzy7810/LocalDesk/releases/download/v3.0.0-beta.6/LocalDesk-Windows-x64.exe)

Run the unsigned Windows x64 EXE or extract the portable ZIP and open LocalDesk.cmd. The app opens in your browser on this computer. No API key is needed.

- **Home** searches work, skills and results. Ctrl+K focuses search.
- **My work** groups steps, projects, skills and schedules. Use the action on the row, or open the name for details. Steps are instructions you can copy, not an automatic chain.
- **Skills** groups installations by skill name. Check locations and differences before choosing an assistant. Filter by source to see built-ins and plugin caches. An installation record does not guarantee availability in the current conversation.
- **Results** lists supported files. Text, Markdown, CSV and standard Word documents have text previews. Use Open for other formats. Run history is separate.
- **Organize with AI** prepares a local brief. Copy the request to an assistant that can read your projects and write to your private inbox. The request includes an ongoing maintenance rule for supported user-level instruction files. The library watches for changes while open. Without an assistant you can still browse detected work and skills. The [registration skill](skills/localdesk-register/SKILL.md) is optional.

## Privacy and recovery

Private files live in ~/Documents/LocalDesk-Private/workspace. Check your folder sync settings. The per-user locator ~/.localdesk/LOCALDESK.md points to the active brief even with LOCALDESK_HOME set. Do not sync this locator. The assistant brief contains local paths, skill locations and workflow details. A provider may receive content the assistant reads. LocalDesk uses a local server. Linked services, assistants and opened tools may use the network. Review executable launches. Python tools require their own runtime. Registration itself runs no projects. Schedules are read-only.

Undo a recent registration in Settings or restore hidden items on their own page. Beta 6 imports supported earlier data once. Older versions keep separate data. Keep a copy of the private folder before changing machines.

## Contribute

Windows, Python 3.12, pip install -r requirements.txt. Run python preview.py, test with python -m unittest discover -s tests, build with python build.py (Pillow, .NET Framework compiler and network required). Share redacted examples only. [MIT](LICENSE). Bundled Python and pywin32 licenses are in runtime.
