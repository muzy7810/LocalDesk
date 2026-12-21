# LocalDesk

把常用的 AI 技能、项目、工作步骤和成果放在一起。支持 Windows x64，界面可切换简体中文和英文。

[English](README.md) · [历次发布](https://github.com/muzy7810/LocalDesk/releases)

## [下载 Beta 6 · Windows x64](https://github.com/muzy7810/LocalDesk/releases/download/v3.0.0-beta.6/LocalDesk-Windows-x64.exe)

运行 EXE，或解压 ZIP 后双击 LocalDesk.cmd。程序在本机浏览器中打开，不需要密钥。安装包未签名。

- 首页按 Ctrl+K，搜索用过的工作、技能和成果。
- 在「我的工作」点击名称，查看步骤、相关文件和计划。可复制单步指令。工作步骤不会自动串联执行。
- Skills 把同名技能放在一起。按来源或助手筛选，查看安装位置及内容差异。内置技能和插件缓存可按需查看。安装记录不代表当前对话可用。
- 成果默认列出支持的文件，可预览文本、Markdown、CSV 和常规 Word 文档的文字。其他格式可以打开查看。运行记录单独列出。
- 点击「让 AI 整理」，复制请求给有本地文件读写权限的助手。指令会请助手在支持的用户级长期指令中补充维护约定。助手保存后，打开中的工作台会自动更新。无需预装[登记技能](skills/localdesk-register/SKILL.md)。没有助手也能使用本地发现和浏览能力。

## 隐私和回退

本机明文数据在用户文档目录 LocalDesk-Private/workspace，请留意云盘同步。用户主目录中的 .localdesk/LOCALDESK.md 指向当前工作台，不应跨设备同步。整理说明含路径、技能位置和流程资料。助手服务商可能处理读取的内容。外部服务及打开的工具可能联网。登记不会运行项目，已有计划仅读取。运行程序前请核对来源，Python 工具需要自己的环境。

设置可撤销最近一次整理。隐藏的内容可在对应页面恢复。首次升级复制支持的旧数据，旧版本独立保留。换电脑前请备份私人目录。

开发与贡献见英文说明，请使用脱敏示例。项目采用 [MIT 许可](LICENSE)，附带的 Python、pywin32 许可位于 runtime。

![LocalDesk 功能演示，使用独立示例环境截图](docs/demo.gif)
