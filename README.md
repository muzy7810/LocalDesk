# LocalDesk

**Turn a rough draft into a reviewed document. Run the same workflow next week with fresh material.**

[Download for Windows x64](https://github.com/muzy7810/LocalDesk/releases/latest/download/LocalDesk-Windows-x64.zip) · [中文说明](README.zh-CN.md) · [Report a problem](https://github.com/muzy7810/LocalDesk/issues)

LocalDesk is a Windows workspace for people who write reports, product updates and summaries with AI. Start with one assistant. When a second opinion would help, let another session review the first draft, then revise it without losing the original.

The **interface and default writing prompts are in Simplified Chinese**. Try the built-in example without signing in. Real runs require a supported assistant and may use your account quota.

![A saved feedback workflow, review notes and the revised report](docs/demo.gif)

*This recording opens saved results from a real run on synthetic feedback. Two entries were labeled A and B. The draft counted two people. The reviewers questioned that assumption, and the revision kept the entry count while marking the number of people as unknown.*

## Local discovery

Starting in 1.0.1, launch automatically indexes your own LocalDesk workspace, or supported assistant session titles, skill and plugin metadata if no workspace exists. Metadata can contain sensitive text. It stays local unless you explicitly include and send it. Set `LOCALDESK_NO_IMPORT=1` before launching to disable discovery. Restart the service after changing settings. No previous schedules are activated.

## Try it in under a minute

1. Extract the [release ZIP](https://github.com/muzy7810/LocalDesk/releases/latest) into its own folder. Use **LocalDesk-Windows-x64.zip**, which includes the runtime.
2. Double-click **LocalDesk.cmd**. Leave the console open while working. LocalDesk opens a loopback page in your default browser.
3. Click **试试反馈周报示例** for an offline walkthrough with fixed results. In this example four comments come from three distinct user IDs.
4. For a real task, write a goal and add optional text. **下一步** shows what will go to each assistant. **确认并开始** starts the run.

[Home screen](docs/home.png) · [Review example](docs/review.png) · [Revised document](docs/revision.png)

## Save the work you repeat

On a completed text project choose **保存为工作流**, give it a short name and edit the reusable goal. Remove any case-specific details in the goal. Open **工作流 → 运行** or click its name on the home page next time. Add fresh input and confirm the outgoing content. The saved workflow retains the goal and assigned assistants. Old sources, drafts and project-only notes stay behind. Accepted global preferences still apply.

A workflow runs a writing sequence, with optional review and final review. Revision is a separate, explicit call. The workflow runner does not execute arbitrary scripts, scheduled jobs or n8n graphs. Legacy LocalDesk workflow instructions can be copied into a new project for editing.

## Connect an assistant

| Assistant | Requirements and scope |
| --- | --- |
| [Codex](https://github.com/openai/codex) | Recommended. Make the Windows CLI executable available on PATH and run `codex login`. Check with `codex login status`. One assistant can write and review in separate sessions. |
| DeepSeek Harness | Optional, experimental. Uses an existing Windows installation under LocalAppData and its compatible headless component. Only for public material. Desktop mode is explicitly selected, uses the foreground and cannot protect originals. |
| WorkBuddy | Optional, experimental. Requires Node.js and a compatible Tencent CodeBuddy CLI. See [setup details](README.zh-CN.md#助手设置). Sign-in is separate from the desktop app. Only for public material. |

LocalDesk ships no assistant binaries or credentials. Availability of optional adapters depends on the installed vendor versions. An installation check cannot prove that a session will succeed. If authorization expires during review, restore it and resume the missing step from the project.

## Privacy and limits

- LocalDesk stores projects, delivery files, preferences and execution receipts as local, unencrypted files under `%USERPROFILE%\Documents\LocalDesk-Private\projects-v1`. You can set `LOCALDESK_HOME` to a dedicated local folder **before** launch. Use a trusted single-user machine. The older workspace is separate.
- The app serves on 127.0.0.1. Do not share the launch URL, session files or data directory. Completion can involve remote services. Selected assistants receive the goal, processed input, applicable preferences and any included previous answer. Review also gets the draft. Final review and revision can include review notes. Providers may apply their own settings and retention policies.
- Add UTF-8 TXT, Markdown or CSV files up to 72,000 bytes and 18,000 characters. File selection takes an exclusive Windows lock during execution. Close other programs using that file first. Pasting and dragging do not lock originals. Masking covers some common patterns and text in double brackets. Check each preview manually.
- The built-in sample analysis checks counts and exact quotes locally. For general writing, model opinions can be wrong. Check important claims yourself. An interrupted connection may leave remote execution uncertain. There is no automatic resend.
- For support, include the version, Windows version, assistant type and steps using invented content. Never post tokens, session IDs, private documents or raw logs.

## Develop on Windows

Run from the repository root in a Python 3.12+ virtual environment on Windows x64.

```powershell
python -m pip install -r requirements.txt
python -B preview.py
python -B -m unittest discover -s tests
python build.py
```

The build downloads checksum-pinned [Python for Windows](https://www.python.org/downloads/windows/) and [pywin32](https://pypi.org/project/pywin32/312/) archives and writes `build/LocalDesk-Windows-x64.zip`. Build from a clean checkout. Tests use isolated fixtures. Real assistant verification is separate and may consume quota.

[MIT](LICENSE) covers the LocalDesk source. The Windows archive includes the Python and pywin32 license texts under `runtime/`. Third-party assistants remain subject to their respective terms.
