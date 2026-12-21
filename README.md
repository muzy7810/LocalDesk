# LocalDesk

**Pick up where you left off with AI on Windows.** Find a project, the skills you used, the files you made, and the next instruction to give your assistant.

[Download for Windows x64 (EXE)](https://github.com/muzy7810/LocalDesk/releases/download/v3.0.0-beta.6/LocalDesk-Windows-x64.exe) · [Portable ZIP and release notes](https://github.com/muzy7810/LocalDesk/releases/tag/v3.0.0-beta.6) · [简体中文](README.zh-CN.md)

**3.0 Beta 6** · English / 简体中文 · No API key required

## Set up with an AI assistant

Copy this request to an assistant that can download files, run apps, and read and write local files.

```text
Download the latest compatible Windows x64 build from
https://github.com/muzy7810/LocalDesk/releases
Set it up, create a desktop shortcut, and launch LocalDesk.
Follow “Organize with AI” to register my skills, projects, workflows, and results.
Preserve existing data, skip business tasks, and leave the workspace open.
```

![LocalDesk walkthrough using sample data](docs/demo.gif)

## Quick start

1. Run the unsigned EXE, or extract the portable ZIP and open `LocalDesk.cmd`. LocalDesk opens in your browser on this computer.
2. Press **Ctrl + K** and search for a project or skill. You can browse locally detected items without an assistant.
3. To connect projects with reusable steps, select **Organize with AI**. Copy the request into an assistant that can read your projects and write to your private LocalDesk inbox. The open workspace updates when the assistant saves its changes.

For example, open your weekly report in **My work** and copy this week's step into your assistant. To check last week's numbers, search **Results** for the previous report.

## Find your way around

| Goal | Where to go |
| --- | --- |
| Resume a project | **Home** searches work, skills, and results together. |
| Find the next step | **My work** groups project links, steps, skills, and schedules. Copy individual instructions at your own pace. Steps do not run automatically in sequence. |
| Find a skill you created or installed | **Skills** filters by source or assistant. Compare locations and differences across installations with the same name. Built-ins and plugin caches are available on demand. Availability in a specific chat depends on the assistant. |
| Recover a deliverable | **Results** previews text, Markdown, CSV, and text from standard Word documents. Open other formats directly. Run history appears separately. |

## What changes when you organize?

LocalDesk prepares a local brief. Your chosen assistant checks the projects and writes the entries. The [registration skill](skills/localdesk-register/SKILL.md) is optional. Registration runs no projects and leaves schedules unchanged.

- **Preview only.** Tell your assistant, “Report what you find without writing any files.” No entries will appear in the workspace.
- **One-time update.** The copied request includes an ongoing maintenance rule that can change supported user-level assistant instructions. For a single pass, add “Update LocalDesk this time only. Leave long-term instructions unchanged.”
- **Nothing appeared?** Check that the assistant had write access and saved the changes. It can create `library.json` on first use. If it cannot locate the workspace or inbox directory, open LocalDesk, refresh, and copy the request again.

## Privacy and recovery

LocalDesk runs a local server. Private data is stored in plain text under `~/Documents/LocalDesk-Private/workspace` by default. Check your cloud sync settings. The locator at `~/.localdesk/LOCALDESK.md` points to the active brief even when you set `LOCALDESK_HOME`. Keep this locator specific to each computer.

The brief includes local paths, skill locations, and workflow details. Your assistant provider may process content the assistant reads. Linked services and tools you open may use the network. Review executables before launching them. Python tools need their own runtime.

Undo the latest registration in **Settings** or restore hidden items on their respective pages. Beta 6 imports supported earlier data once and keeps older versions separate. Back up your private folder before switching computers.

## Development

On Windows with Python 3.12, run these commands from the repository root.

```powershell
pip install -r requirements.txt
python preview.py
```

Run the tests with `python -m unittest discover -s tests`. Build with `python build.py` (requires Pillow, the .NET Framework compiler, and network access).

[Report an issue](https://github.com/muzy7810/LocalDesk/issues) with redacted examples only. [MIT license](LICENSE). Bundled Python and pywin32 licenses are in `runtime`.
