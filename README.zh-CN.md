# LocalDesk 2 · Beta 2

Windows 上的个人 AI 工作台。打开「今天」看正在运行和需要处理的任务，点进工作流看步骤和成果。你可以用现有助手执行新任务，也可以管理原来就在运行的计划。

[下载 Windows x64 应用](https://github.com/muzy7810/LocalDesk/releases/download/v2.0.0-beta.2/LocalDesk-Windows-x64.exe) · [便携包与校验值](https://github.com/muzy7810/LocalDesk/releases/tag/v2.0.0-beta.2) · [稳定版](https://github.com/muzy7810/LocalDesk/releases/tag/v1.0.1) · [English](README.md)

![今天页面，展示待补充的会议记录、正在运行的计划与已完成的工作](docs/home.png)

截图中的工作流是测试时创建并运行的示例。安装包不含任何人的任务或技能。

## 第一次打开

1. 双击下载的 EXE。它会解压到当前用户的应用目录，尝试创建桌面入口，用 Edge 独立窗口或默认浏览器打开。无需安装 Python。Beta 未签名，Windows 可能显示警告。也可以完整解压 ZIP 后双击 LocalDesk.cmd，运行时保留命令窗口。
2. 在「技能库」查看原文和来源，收藏常用技能。可添加其他技能目录。去「定时计划」检查原有计划，在「连接与设置」核对未接入或读取失败的来源。打开应用不会自动启动工作流。
3. 点「新任务」输入目标，或点技能旁的「使用」。需要重复执行时保存为工作流。例如第一步提取会议决定，第二步按负责人列待办。每步可指定不同助手。暂停后继续会重做未完成的步骤，保留先前成果。结果在「执行记录」中查看。

## 哪些可以直接操作

| 来源 | 支持范围 |
| --- | --- |
| 技能 | 读取用户、近期项目、内置和插件目录中的 SKILL.md。同名合并，保留不同来源、版本和原文。缓存中的技能不一定已启用。使用时发送技能说明，依赖的外部脚本和工具不会自动安装或执行。 |
| Windows | 发现部分使用脚本或助手的任务。可对支持的原任务启停或运行一次。返回码只代表调度进程结果。 |
| GitHub Actions | 使用已登录的 gh 读取已登记的仓库，否则检查最多 15 个自有仓库，每个最多读取近期 30 次运行。可启停，有可识别的手动触发且无需必填参数时可请求运行。受仓库权限限制。 |
| WorkBuddy | 读取桌面版计划及历史。实验性开关依赖已登录的客户端、可识别的界面和状态回读。 |
| Codex、DeepSeek Harness | 读取兼容版本的计划与记录，开关仍由原平台管理。 |
| 本地业务 | 独立的私有脚本和台账需要另行适配。公开包不会猜测脚本用途、执行扫描到的代码或附带私人连接。 |

## 执行与隐私

浏览已有记录无需安装全部助手。运行文本任务需至少一个已登录的兼容助手。推荐 [Codex CLI](https://github.com/openai/codex)，在 Windows 上使用 codex.exe 并登录。「Codex 联网」可搜索公开信息。[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 适配默认目录中的兼容桌面版。WorkBuddy 后台文本任务需 Node.js 和腾讯命令行组件，登录独立于桌面应用。可选组件安装命令如下。

```powershell
npm.cmd install --prefix "$env:LOCALAPPDATA\LocalDesk\tencent-cli" @tencent-ai/codebuddy-code@2.191.3
```

- 工作台监听本机 127.0.0.1。任务、输入、交接、经验和结果以明文保存在用户目录 Documents/LocalDesk-Private/desk-beta。归档只隐藏任务。升级时首次复制 Beta 1 的项目和成果，保留原目录。卸载应用文件不会删除这些数据。
- 发现时会查找旧工作区、助手索引和近期项目目录，使用本机 gh 访问 GitHub。设置 LOCALDESK_NO_IMPORT=1 后重新启动可停用发现，已导入内容保留。
- 运行时会将所选技能说明、任务要求、输入、已有成果和经验交给对应平台。跨助手继续时也会传递这些信息。助手可能联网、计费或保留日志。暂停不会撤销已发出的请求。请避免提供密钥或无权外发的材料。
- 可绑定文件夹，读取顶层 UTF-8 的 TXT、MD、CSV，最多 20 个文件、合计 75 KB。授权自动处理后，新加入的文件也可能发送给助手。编辑工作流可调整授权。受限的文本执行环境不提供整机隔离。启动原计划会使用它已有的权限，可能产生外部操作。

[MIT 许可](LICENSE)适用于源码。随附 Python 和 pywin32 的许可在 runtime 目录。
