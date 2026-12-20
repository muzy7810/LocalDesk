# LocalDesk

**让 AI 写完第一稿，再请另一个助手检查。下次做同样的事，点一下工作流，换份材料就能继续。**

[下载 Windows x64 版](https://github.com/muzy7810/LocalDesk/releases/latest/download/LocalDesk-Windows-x64.zip) · [English](README.md) · [反馈问题](https://github.com/muzy7810/LocalDesk/issues)

![从已有工作流开始，核对原文，查看修订稿](docs/demo.gif)

录屏使用公开模拟材料，展示工作流入口和真实任务中已保存的结果。两条反馈分别标为 A、B，初稿把它们当成了两个人。复核发现原文没说明字母代表谁，修订稿保留了两条反馈，把人数改成未知。

## 本机数据自动接入

1.0.1 起，启动时优先关联 `LOCALDESK_DATA` 指定的工作区，否则依次查找用户目录里的 Documents/LocalDesk-Private/personal 和 .localdesk。已有工作区沿用原连接与排除设置。无旧库时自动识别 Codex、WorkBuddy、DeepSeek Harness 支持的会话索引和标准技能、插件目录。标题、摘要可能含私人内容，只在本机展示，刷新页面可重新读取。不会复制整段对话、自动外发或重启旧计划。设置环境变量 `LOCALDESK_NO_IMPORT=1` 并重新启动服务可关闭自动接入。

## 第一次使用

1. 下载 **LocalDesk-Windows-x64.zip**，完整解压，双击 **LocalDesk.cmd**。浏览器会打开本机工作台，使用期间请保留命令窗口。
2. 点「试试反馈周报示例」，不用登录就能看到 4 条反馈来自 3 名用户的例子。这是本地固定演示，不调用模型。
3. 写下目标，按需粘贴材料或添加 UTF-8 的 TXT、Markdown、CSV 文件。文本最多 18,000 字符，文件最多 72,000 字节。
4. 点「下一步」或按 Ctrl+Enter。检查助手和发送内容，确认后才会调用。默认由一个助手起草，需要复核时展开「调整助手与复核」。
5. 看完意见，点「按意见修订」，确认后单独生成一版。可返回上一版，两个版本分别保存。修改后的版本不会自动标成复核通过。

[首页](docs/home.png) · [复核意见](docs/review.png) · [修订稿](docs/revision.png)

## 下次直接运行

在已完成的文字项目里展开「保存为工作流」，命名并把目标改为可重复使用的要求。保存前删掉目标里的个人信息。下次从首页或「工作流」点名称或「运行」，填入本次材料，核对后整套执行。

保存的内容包括通用目标、起草和复核分工、是否终审。上次材料、成品、项目专属经验不会自动带入。已采纳的全局经验仍会生效，可以在「更多 → 长期经验」撤回。

当前支持写作、复核、可选终审，修订需单独确认。旧工作台只读，可把旧流程的整套说明带入新项目。不会代为执行旧计划、任意脚本或 n8n 工作流。

## 助手设置

真实任务至少需要一个可用助手，会消耗对应账号的额度。建议先配置 Codex。

- **Codex**　安装 [Codex CLI](https://github.com/openai/codex)，确保终端能找到 Windows 版 codex.exe，运行 `codex login`，再用 `codex login status` 检查。重启工作台。单助手也能开新会话复核。
- **DeepSeek Harness**　实验支持已安装在本机默认目录、后台组件兼容的版本。沿用已有登录。前台模式会占用桌面，仅适用于未选择原件保护的公开材料。
- **WorkBuddy**　实验支持。需要 Node.js 与兼容的腾讯 CLI。实测版本为 `@tencent-ai/codebuddy-code@2.191.3`，程序在 `%LOCALAPPDATA%\LocalDesk\tencent-cli\node_modules` 查找此包。已安装 npm 且同意对应软件条款时，可在 PowerShell 运行下方命令，再到「更多 → 助手设置」打开腾讯授权窗口。桌面登录与命令行登录相互独立。

```powershell
npm.cmd install --prefix "$env:LOCALAPPDATA\LocalDesk\tencent-cli" @tencent-ai/codebuddy-code@2.191.3
```

三助手模式使用 Codex 和 DeepSeek 分别起草、复核，再交给 WorkBuddy 终审。第三方组件可能随版本改变，检测到安装不代表登录有效。复核或终审遇到登录失效时，恢复授权后从原项目继续。连接中断且无法确定执行结果时，先核对回执再重试。

## 数据和边界

- 本机数据默认保存在 `%USERPROFILE%\Documents\LocalDesk-Private\projects-v1`，包含明文项目、成果、经验与运行回执。可在启动前把 `LOCALDESK_HOME` 设为专用本机目录。请使用可信的个人电脑。不要分享工作台启动网址、运行文件或私人目录。
- 本机界面通过 127.0.0.1 访问。模型服务可能在云端。所选助手会收到目标、处理后的材料、适用经验和勾选的上轮成果。复核还会收到初稿，终审及修订还会收到相关意见。助手可能加载本机指令并按各自规则保留记录。DeepSeek 和 WorkBuddy 仅允许确认可公开的内容。
- 「添加文件」在执行期间独占打开原件，先关闭正在占用该文件的程序。其他应用也会暂时无法读取。粘贴和拖放不锁定原件。双括号包裹的内容、部分常见号码和邮箱会被遮盖，发送前请自行核对。
- 内置反馈样表会在本机检查统计数字和逐字引用。普通文本及自行导入的 CSV 由助手判断，复核意见可能有误。
- 退出前请等待任务完成，或点停止并核对状态。在命令窗口按 Ctrl+C 可关闭服务。升级时解压到新文件夹，旧版数据不会自动迁移。

源码启动、构建和测试见 [开发说明](README.md#develop-on-windows)。反馈问题请使用模拟数据，注明 Windows 版本、助手、软件版本和复现步骤，避免上传私人文件、账号、会话编号和日志。

LocalDesk 自有代码以 [MIT](LICENSE) 发布。Windows 包在 runtime 目录保留 Python 和 pywin32 许可文件，未捆绑第三方助手。
