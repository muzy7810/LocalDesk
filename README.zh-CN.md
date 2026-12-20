# LocalDesk 3 · 我的 AI 工具库

上个月让 AI 做的工具，今天还能找到、打开、接着改。LocalDesk 把启动入口、最近成果和维护线索放在同一处。适用于 Windows x64，界面为简体中文。

[下载 Windows 应用](https://github.com/muzy7810/LocalDesk/releases/download/v3.0.0-beta.1/LocalDesk-Windows-x64.exe) · [便携包和校验值](https://github.com/muzy7810/LocalDesk/releases/tag/v3.0.0-beta.1) · [English](README.md)

![工具库中选中文字计数器，右侧可打开页面、定位结果或继续修改](docs/home.png)

截图中的三个小工具是在独立测试目录中创建和使用的。安装后只显示本机已登记的工具与可识别的工作流。

## 第一次打开

1. 双击 EXE，应用会解压到当前用户的 LocalAppData 目录，在 Edge 独立窗口或默认浏览器中打开。无需安装 Python。Beta 尚未签名，Windows 可能提示风险。也可以完整解压 ZIP 后双击 LocalDesk.cmd，使用期间保留命令窗口。
2. 查看「我的工具」和「发现项目」。有 README 的旧项目可交给已登录的 Codex 整理，先查看生成的用途和入口，再点「加入」。也可以选择项目文件夹。没有助手时仍可管理工具、开启本地网页或查看文件。
3. 按 Ctrl K 搜索，回车打开。点工具名称可定位最近文件、查看计划和项目位置。点星标收藏，在「•••」中分类或隐藏。隐藏可以从「发现项目」恢复。
4. 在「添加工具」中给常用助手安装[登记技能](skills/localdesk-register/SKILL.md)。在新对话中告诉它「把这个工具加入 LocalDesk，以后改完同步更新」。助手需能在项目目录中写文件。安装技能不会启用定时器或后台钩子，平台未主动选用技能时请点名调用 localdesk-register。

## 登记一次，跟着项目走

助手将用途、相对入口、成果目录、创建者和维护线索写进项目根目录的 `localdesk.tool.json`。只有 id、name 和 purpose 必填。项目内不要写入隐私、密钥或绝对路径。更新时保留原 id。

```json
{
  "id": "reading-list-57b8fdab",
  "name": "阅读清单",
  "purpose": "按主题整理本周阅读材料。",
  "entry": "index.html",
  "output": "reports",
  "handoff": "用 sample.txt 检查重复链接。"
}
```

- 点击「刷新」重新检查近期助手项目、常见项目目录和已关联位置。发现范围有限，未出现时选择项目文件夹或其上一级目录。只有项目线索的目录留在「发现项目」。已登记项目移动后可以重新关联。同编号的并存副本会提示冲突。
- 支持 HTTPS、独立 HTML、无参数 EXE 与 Python 文件，以及打开项目目录。启动 Python 工具需要本机另有 Python 及其依赖。首次运行程序或入口文件改变时核对路径。登记文件不能提供任意命令。只打开你信任的内容，项目依赖和网页脚本仍可能有外部行为。
- 小于 32,000 字节的独立 UTF-8 HTML 可交给 Codex 修改。预览不运行脚本，确认后替换，保留上一次备份，可从「•••」恢复。实际交互请打开新版验证。多文件项目可在原目录启动 Codex 命令行，带上维护线索和你的要求。可能需要确认项目信任或登录。打开命令行并不代表改动已完成。
- 「请 AI 出方案」只处理文本。工作流、技能和定时计划保留在「更多资源」。Codex 与 DeepSeek 原计划只读。Windows 和 GitHub 部分原计划可启停或触发，WorkBuddy 开关依赖兼容的已登录客户端。启动原计划可能产生外部操作。调度返回码不代表业务成功。私有脚本台账需要另行适配。

## 隐私与升级

- 本机服务只监听 127.0.0.1。索引、任务、输入、结果和备份以明文存放在用户目录 Documents/LocalDesk-Private/desk-3。保留原来的项目文件和数据目录。升级前请结束正在运行的任务，首次启动从 Beta 2 或 Beta 1 复制项目和成果。旧版和新版之后各自保存，避免同时触发同一原计划。[回到 2.0 Beta 2](https://github.com/muzy7810/LocalDesk/releases/tag/v2.0.0-beta.2)。
- 发现时会读取本机助手索引、技能与计划，并通过已登录的 gh 查询已登记仓库或最多 15 个自有仓库。LOCALDESK_NO_IMPORT=1 可关闭默认发现，已关联的工具保留。
- 无需常驻模型。使用 AI 时可能产生费用。整理旧项目会向 Codex 发送 README 前 8 KB 和可启动文件名。网页修改发送入口源码和维护线索。项目接手会打开有本地项目访问能力的 Codex。文本任务将输入、技能及已有成果交给所选助手。避免发送敏感内容。
- [Codex CLI](https://github.com/openai/codex) 需可用的 codex.exe 和已登录账号。DeepSeek Harness 适配默认安装的兼容桌面版本。WorkBuddy 文本任务使用独立的腾讯命令行组件，详见[旧版接入说明](https://github.com/muzy7810/LocalDesk/blob/v2.0.0-beta.2/README.zh-CN.md#接入助手)。安装登记技能只复制技能文件，是否加载取决于各平台。

[MIT 许可](LICENSE)适用于源码，随附运行时的许可在 runtime 目录。
