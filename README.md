# LocalDesk 2 Beta

Run repeatable workflows with AI assistants already on your Windows PC. Pause a task, change the next instruction, or hand a step to another assistant without rebuilding the conversation.

[Download Windows x64 Beta](https://github.com/muzy7810/LocalDesk/releases/download/v2.0.0-beta.1/LocalDesk-Windows-x64.zip) · [中文使用说明](README.zh-CN.md) · [Pre-release](https://github.com/muzy7810/LocalDesk/releases/tag/v2.0.0-beta.1) · [Stable 1.0.1](https://github.com/muzy7810/LocalDesk/releases/tag/v1.0.1)

![LocalDesk dashboard with running, blocked and completed tasks](docs/home.png)

## Start in a minute

Extract the entire ZIP and double-click **LocalDesk.cmd**. Leave its window open while tasks run. The browser UI is in Simplified Chinese. Use one signed-in assistant to start.

1. Describe a task and click **开始** or press Ctrl + Enter.
2. Review the output in **任务**. **定位文件** selects the exported Markdown file in Explorer.
3. Choose **存为工作流** to reuse a task. Click a workflow name to edit it and **启动** to run it.

Try a weekly report. Set the first step to total each column of a CSV and the second to summarize changes without guessing. Connect a dedicated folder once. Each new run snapshots up to 20 top-level UTF-8 TXT, MD or CSV files totaling at most 75 KB. No originals are modified.

## What runs

- Steps use the default assistant unless specified. A handoff carries the goal, inputs, completed steps, decisions, next actions and user corrections. Each successful workflow can update its own short, editable memory.
- Pause interrupts the active step. Resume retries that step with its original inputs, including after a restart. Remote requests may still incur charges. You can also append instructions to a completed task.
- This beta handles text workflows and opt-in Codex web research. It does not operate desktop interfaces, run arbitrary scripts, publish content or execute imported schedules. Older workflows requiring such actions may need edits.
- Assistant integrations use native clients. [Codex CLI](https://github.com/openai/codex) requires a discoverable Windows executable and `codex login`. The Codex web option requires search access. [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) requires a compatible desktop installation at its default path. WorkBuddy uses Node.js and a separate Tencent CLI login. See [setup](README.zh-CN.md) for the tested package and install command. Both third-party integrations are experimental.

## Data and consent

The browser connects to loopback. The default local store is `~/Documents/LocalDesk-Private/console-v2`. This folder contains plaintext inputs, answers, workflow memory and local access information. Keep it private. Back up the folder with the server stopped. Archiving preserves the task.

Startup reads available local indexes and imports old workflow definitions without modifying the originals. Set `LOCALDESK_NO_IMPORT=1` before launch to disable discovery. Existing imports remain. Local records can include assistant titles and skill descriptions. Selecting a session can retrieve a recent Codex answer, a WorkBuddy assistant message, or a DeepSeek turn summary, up to 5,000 characters.

Models may run in the cloud. Running a workflow shares its instructions, context, memory and previous outputs with the selected providers. Optional approval for a dedicated folder includes **future files** under the same arrangement. Editing and saving the workflow resets that approval. Only use content you can share. Masking is partial. Use web search only for public information. Windows access controls restrict assistant access to the console store. They do not isolate the entire PC or override provider logging policies.

## Development

Use Windows x64, Python 3.12+ and pywin32. The portable build verifies hashes for the embedded Python and pywin32 downloads.

```powershell
python -m pip install -r requirements.txt
python -B -m unittest discover -s tests
python -B preview.py
python build.py
```

[MIT](LICENSE) covers LocalDesk. Portable distributions include Python and pywin32 licenses under runtime. Assistant services have their own terms.
