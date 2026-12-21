# LocalDesk

找回用 AI 做过的工具，打开上次的成果，接着改。

[下载 Windows x64 版](https://github.com/muzy7810/LocalDesk/releases/download/v3.0.0-beta.2/LocalDesk-Windows-x64.exe) · [便携包和校验值](https://github.com/muzy7810/LocalDesk/releases/tag/v3.0.0-beta.2) · [English](README.md)

![从会议笔记提取待办，再让 Codex 加上计数](docs/demo.gif)

## 第一次使用

1. 双击 EXE，软件会安装在当前用户目录，在浏览器打开本机界面。安装包尚未签名。也可解压 ZIP 后双击 `LocalDesk.cmd`。工具库无需配置密钥或安装 Python。
2. 点击「复制整理指令」，发给平时能读写文件的 AI 助手。助手按项目线索核对用途和入口，写入私人登记文件。保持 LocalDesk 开启，保存后工具和工作流会自动出现。
3. 按 Ctrl+K 搜索用途。打开工具、查看成果，或通过「继续维护」编辑交接内容，复制给助手。检测到支持的 Codex 命令行时也可直接打开。

[工具库截图](docs/home.png) · [工作流截图](docs/workflow.png) · [登记技能与格式](skills/localdesk-register/SKILL.md)

演示由隔离项目的实操画面剪辑而成。测试时给 Codex 提供了示例源码并指定输出文件。实际发现范围取决于助手权限，纯聊天助手无法写入登记文件。

## 常见问题

**没有助手怎么办？** 在「发现项目」查看支持范围内的项目、技能和计划，也可选择文件夹。拖入时优先匹配已发现的目录，无法确定路径时会打开系统选择器。

**以后如何更新？** 可在设置安装登记技能，交代助手在维护后沿用原编号更新。重复写入同一文件会替换该批登记，可在设置撤销最近一次。工作流按步骤展示工具、提示词和文件，由你逐步使用。历史按工具和日期汇总，有批次编号时分批显示。

**会自动运行吗？** 登记时不会启动业务。可打开可信的本地网页、HTTPS 链接和目录。Python 工具需要自己的运行环境。可执行入口首次运行或文件变化后需要确认。成功启动不代表业务完成。原有计划仅读取。

**隐私与回退。** 数据以明文存放在用户文档目录下的 `LocalDesk-Private/desk-32`，请留意云盘同步。整理指令含本机路径和资源名称，发送前请检查，助手服务商可能处理这些信息。已连接的服务、外部网站和打开的工具可能联网。首次升级复制支持的旧数据，[上一版](https://github.com/muzy7810/LocalDesk/releases/tag/v3.0.0-beta.1) 仍可使用原数据，新修改不会同步回旧版。

## 参与开发

Windows 和 Python 3.12 下安装 `requirements.txt`，运行 `python preview.py`。测试用 `python -m unittest discover -s tests`，构建用 `python build.py`，需要 Pillow、.NET Framework 编译器和网络。提交问题或改动时请附复现步骤及脱敏截图，避免提交私人登记文件。

采用 [MIT 许可证](LICENSE)。Windows 包的 runtime 目录附带 Python 与 pywin32 各自的许可。
