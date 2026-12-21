# LocalDesk

Find the tools you built with AI, open their results and pick up where you left off.

[Download for Windows x64](https://github.com/muzy7810/LocalDesk/releases/download/v3.0.0-beta.2/LocalDesk-Windows-x64.exe) · [ZIP & checksums](https://github.com/muzy7810/LocalDesk/releases/tag/v3.0.0-beta.2) · [简体中文](README.zh-CN.md)

![Codex builds a meeting action extractor, LocalDesk imports its workflow, then Codex adds a counter](docs/demo.gif)

## Your first minute

1. Run the unsigned EXE. It installs for your user and opens a local window in your browser. Alternatively extract the ZIP and double-click `LocalDesk.cmd`. No API key or Python setup required for the library.
2. Select **Copy instructions** and send them to your usual file-capable assistant. It can use project hints, check the actual tools and save one private registration. Keep LocalDesk open. The tools and workflows appear automatically after the file is saved.
3. Search by purpose with **Ctrl+K**. Open a tool, check its output or select **Continue work**. Edit the request and copy it to your assistant, or open a supported Codex CLI.

[Tool library](docs/home.png) · [Workflow view](docs/workflow.png) · [Registration skill and file format](skills/localdesk-register/SKILL.md)

The demo combines real screens from an isolated project. Codex received the sample source and a designated output file. Discovery depends on workspace access. A chat-only assistant cannot save your library.

## FAQ

**No assistant?** Use Discover or choose a folder. LocalDesk checks supported project locations, skills and schedules. It cannot infer the purpose of every folder. Drop a known folder to match it or use the Windows picker when prompted.

**How do updates work?** Install the optional registration skill in Settings for a supported assistant. Ask it to register durable work and reuse the same ID after edits. Refreshing the same batch replaces it. Undo the latest import in Settings. Workflow steps are editable instructions with links, files and prompts. They do not run as a chain. History groups known results by tool and day, keeping batches separate when IDs exist.

**What runs?** Registration never starts a project. Open trusted pages, HTTPS links or folders directly. Python tools need their own interpreter and dependencies. Review executable launches on first use and after the entry changes. Launch does not guarantee completion. Schedule views are read-only.

**Privacy and rollback.** Data lives in plain files under `~/Documents/LocalDesk-Private/desk-32`. Check folder sync settings. The organizer prompt includes local paths and resource names. Review before sharing with an assistant whose provider may process that data. Connected services, links and launched tools may use the network. Beta 2 copies supported Beta 1 data on first upgrade. [Beta 1](https://github.com/muzy7810/LocalDesk/releases/tag/v3.0.0-beta.1) retains its separate data. Changes do not sync back.

## Contribute

On Windows with Python 3.12, install `requirements.txt`, run `python preview.py`, then `python -m unittest discover -s tests`. Build with `python build.py` (Pillow, .NET Framework compiler and network required). Include a reproducible example and redacted screenshots in issues or pull requests. Keep personal registrations outside Git.

[MIT](LICENSE). Windows builds include Python and pywin32 with their respective licenses in the runtime folder.
