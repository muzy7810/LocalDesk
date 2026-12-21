---
name: localdesk-register
description: Organize existing AI tools in LocalDesk, register a newly built reusable app or workflow, or update its entry after maintenance. 整理已有项目、登记工具和工作流、改完后更新 LocalDesk。Skip temporary tasks.
---

Use this skill when asked to organize a workspace or after creating or updating a durable, reusable product for a LocalDesk user. Preserve any user limits. Do not register temporary files, downloads, individual outputs, experiments or dependencies.

1. Work within authorized local workspaces. Read project indexes, launch documentation and implementation, relevant skill guides and schedules. Identify actual user-facing tools, distinguish reusable steps from separate products, and check where results go. Never run business scripts, change schedules, publish, install dependencies or send files to another service as part of registration.
2. Use the private destination in the user's LocalDesk instruction. The Windows default is ~/Documents/LocalDesk-Private/desk-32/inbox/library.json. Only write there if LocalDesk's inbox exists. Read the current registration first. Merge by stable id and verified canonical location. Preserve unrelated records. Reuse an existing tool id for a workflow step. Write a single UTF-8 JSON object, preferably by atomic replace.
3. Use short descriptions in the user's language. Never include secrets, client data, command lines or chat contents. Use an exact project reference supplied by LocalDesk for root, or the actual absolute project directory. Check that entry and output exist relative to it. An HTTPS URL without credentials, query or fragment is also supported. Do not invent output folders, authorship, required assistants or automation. Optional fields can be omitted.
4. Workflow steps are ordered instructions. Use title for the action, tool for the tool id, agent only if known, prompt for reusable editable text and file for a project-relative document. Do not infer dependency from proximity. Do not execute steps.

Example structure only, never register this example.

```json
{"tools":[{"id":"notes-3187a","root":"C:/Example/Notes","name":"Notes","purpose":"Review weekly notes","entry":"index.html","skills":[],"schedules":[],"handoff":"Check headings in index.html."}],"workflows":[{"id":"weekly-3187a","name":"Weekly review","steps":[{"title":"Review notes","tool":"notes-3187a","file":"guide.md"}]}]}
```

Use letters, digits, underscores and hyphens for ids. Avoid duplicate registrations. Preserve existing portable localdesk.tool.json files in project roots. Update an existing portable record there only when authorized, keeping its id and relative paths and excluding private information. For a project-only sandbox, report the missing write access and offer a portable record for a known folder. Verify saved JSON and file paths. Report only confirmed updates, skipped items and specific blockers.
