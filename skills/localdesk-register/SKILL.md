---
name: localdesk-register
description: Register or update a reusable app, script or workflow in LocalDesk after building or maintaining it. Use for 将项目加入 LocalDesk、整理旧工具、更新工具入口. Skip one-off deliverables.
---

Inspect the actual project and its usage before writing. Only register a durable, user-facing tool with a verified purpose and a way to use it. Never register an individual output, chat, experiment, temporary folder or dependency. For a collection, examine only the requested workspace and give each independent product its own project folder. Do not run untrusted code, enable schedules, publish or install anything to register a tool.

Write UTF-8 JSON to **localdesk.tool.json in the tool's root folder**. Read the old file first, update it in place, preserve its id and creator. Keep it portable and safe for a public repository. No user paths, keys, client data, arguments, commands or opaque instructions. For a new tool choose a stable unique slug with an 8 character random suffix. Use the user's language.

```json
{
  "id": "reading-list-57b8fdab",
  "name": "阅读清单",
  "purpose": "将文章按主题分组，导出本周要读的清单。",
  "category": "阅读",
  "entry": "index.html",
  "output": "reports",
  "creator": "Codex",
  "handoff": "入口在 index.html，分组逻辑在 list.js。用 sample.txt 核对重复链接和中文标题。"
}
```

Required keys are id, name and purpose. Optional entry is one existing project-relative file (.html, .htm, .exe, .py or .pyw without arguments) or a public https URL without credentials, query or fragment. Omit when uncertain. Optional output is an existing relative directory. Only include creator if known. Optional skills and schedules are arrays of exact installed skill names and original schedule names. Optional requires is a list of known required runtime names such as python, node or git. Put maintenance clues and a checkable test in handoff. Never claim a file or schedule exists without checking. Do not include shell commands. Validate the saved JSON and paths. Do not commit without permission.

LocalDesk reads these records from known projects and folders the user associates. If you cannot verify discovery, report the folder and the action 添加工具 → 选择项目文件夹. Never claim registration was confirmed in the UI without evidence.
