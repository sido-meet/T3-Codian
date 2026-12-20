<div align="center">

<img src="docs/images/logo.svg" width="72" height="72" alt="T3-Codian 图标">

# T3-Codian

**把本地编程 Agent 放进 Obsidian 侧栏。**

在 Obsidian 桌面端原生右侧栏中连接本机 [T3 Code](https://github.com/pingdotgg/t3code)：流式接收回复、注入笔记上下文、内联审批工具调用，并把结果安全地写回笔记。

[![最新版本](https://img.shields.io/github/v/release/sido-meet/T3-Codian?style=flat-square&label=release&color=7C3AED)](https://github.com/sido-meet/T3-Codian/releases)
[![License](https://img.shields.io/github/license/sido-meet/T3-Codian?style=flat-square&color=7C3AED)](LICENSE)
[![Stars](https://img.shields.io/github/stars/sido-meet/T3-Codian?style=flat-square&color=7C3AED)](https://github.com/sido-meet/T3-Codian/stargazers)
[![CI](https://github.com/sido-meet/T3-Codian/actions/workflows/ci.yml/badge.svg)](https://github.com/sido-meet/T3-Codian/actions/workflows/ci.yml)
[![Obsidian 1.7.2+](https://img.shields.io/badge/Obsidian-1.7.2%2B-7C3AED?style=flat-square&logo=obsidian&logoColor=white)](https://obsidian.md)
[![仅桌面端](https://img.shields.io/badge/platform-desktop%20only-475569?style=flat-square)](#系统要求)

[快速开始](#快速开始) · [安装](#安装) · [使用](#使用) · [配置](#配置) · [隐私与安全](#隐私与安全) · [常见问题](#常见问题) · [English](README.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.svg">
  <img src="docs/images/hero-light.svg" alt="T3-Codian：笔记上下文经侧栏桥接到本机 T3 Code 及其 Agent" width="100%">
</picture>

> 示意图，非产品截图。

## 为什么选择 T3-Codian

- **用你自己的 Agent 和订阅。** 插件不转售 Token，也不经过云端代理；它只驱动你电脑上已经登录的 T3 Code 与 Agent —— Codex、Claude Agent、Antigravity，或 T3 Code 支持的任何 ACP Agent。
- **笔记是上下文，不是复制粘贴。** 一键附带当前笔记或选区；输入 `@` 可按名称、别名、标签、标题、块、属性、正文、出链与反链挂载笔记。发送前的 Context Inspector 会列出实际会发送的内容。
- **在写作的地方完成审批。** 工具调用和运行权限变更以卡片形式出现在侧栏，审批模型与 T3 Code 一致。
- **不会在后台改写笔记。** Agent 编辑提案使用 `t3c-edit` 协议，必须经过 Diff 预览、逐项批准、版本校验与审计记录；Properties 通过 Obsidian 的 `processFrontMatter` 写入。
- **以知识对象为中心的会话。** 会话可以固定到某篇笔记或项目，也可以跟随当前工作区；已批准的编辑产出会记录到已关联的笔记/项目会话（保存在插件数据中），而不是漂浮的聊天列表。
- **为长对话设计。** 多标签会话、历史搜索、更早会话分页、按会话暂存草稿、重载恢复。

## 功能特性

- **RPC 优先的流式连接。** 优先通过 WebSocket RPC 直连本机 T3 Code Server；服务或协议不可用时自动降级到 `t3` CLI。
- **Agent / 模型 / 思考度选择。** 每个会话可独立切换 Agent、模型与思考度，并显示上下文窗口用量与账号额度。
- **Context Pack 与 Inspector。** 附带当前笔记、选区、标题或块；输入 `@` 可按别名/标签/标题/正文/反链搜索。所有来源共享一个 Unicode 感知的 8,000 字符预算，区分 `已包含 / 已截断 / 已排除 / 无法读取`，支持逐项移除、清空，并在超预算或所选来源无法读取时阻止发送。
- **关系感知检索。** Related 模式默认沿链接、反链、块/标题引用、共享标签和项目属性扩展 1 跳；切到 2 跳前会先显示预计新增条目与 token 成本。
- **笔记/项目绑定会话。** Pinned 会话固定在一篇笔记；Follow 会话随当前笔记移动，并同步移动短 T3 标签，避免残留旧关联。
- **结构化原生编辑。** 审阅并批准选区改写、章节插入、创建笔记（可选从已有笔记追加 wikilink）与 Properties 更新；保留 CRLF/LF/CR 与 heading/block anchor，版本变化或越界路径会中止写入。
- **知识工作 Skills。** `literature-review`、`project-resume`、`knowledge-audit` 经确认后安装为 T3 `SKILL.md`。
- **内联审批与中途停止。** 在侧栏批准或拒绝命令，随时停止运行；工具调用与思考过程折叠为可展开条目。
- **复制或插入回复。** 以 Markdown 复制整条回复，或通过 `editor.replaceRange` 插入到当前光标处（Ctrl/Cmd+Z 可撤销）。
- **历史回复选择器。** 搜索当前项目的历史助手回复并插入当前笔记，不会新建会话或发送消息。
- **会话历史搜索。** 从命令面板搜索会话历史（如需快捷键，可在 **设置 → 热键** 中自行绑定）；更早的已结算会话按需加载。
- **草稿保护。** 切换会话时，未发送草稿与 `@` 附件按会话暂存，可一键返回继续编辑。
- **重载恢复。** 按「Vault + T3 项目」恢复标签、活动标签、草稿与 `@` 笔记路径；不保存笔记正文、配对码或任何凭据。
- **知识库安全边界。** 重叠目录默认强制「需要审批」（CLI 降级会阻止重叠目录的新会话）；另有独立的高风险开关可解锁其他运行模式，并在界面内提示直接修改笔记的风险。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sidebar-illustration-dark.svg">
  <img src="docs/images/sidebar-illustration-light.svg" alt="侧栏布局示意：会话列表、流式回复、工具调用、内联审批卡片与附带笔记的输入框" width="100%">
</picture>

> 布局示意，非产品截图。

## 系统要求

- **Obsidian 1.7.2 或更高版本**，且仅支持桌面端（Windows / macOS / Linux），不支持移动端。
- **本机运行 T3 Code**，并支持 Orchestration Protocol v2。插件只是客户端，不会启动或内置 T3 Server。
- **已在 T3 Code 中登录一个 Agent**，例如 Codex、Claude Agent 或 Antigravity。
- 仅从源码构建时需要 **Node.js 22**。

## 安装

T3-Codian **尚未上架** Obsidian 社区插件市场。当前请通过 BRAT 或手动安装，两者拉取的是同一份 GitHub Release 产物。

### 方式 A —— BRAT（推荐）

1. 安装并启用 **BRAT** 社区插件。
2. 命令面板执行 **BRAT: Add a beta plugin for testing**。
3. 输入 `sido-meet/T3-Codian` 并确认。
4. 在 **设置 → 第三方插件** 中启用 **T3-Codian**。

BRAT 会从最新 GitHub Release 拉取 `main.js`、`manifest.json`、`styles.css`。

### 方式 B —— 手动安装

1. 从 [最新 Release](https://github.com/sido-meet/T3-Codian/releases) 下载 `main.js`、`manifest.json`、`styles.css`。
2. 创建目录 `<你的知识库>/.obsidian/plugins/t-three-codian/`。
3. 将三个文件复制进去。
4. 重启 Obsidian，在 **设置 → 第三方插件** 中启用 **T3-Codian**。

> 建议先在专用的测试库验证，并在替换文件前备份 `.obsidian`。

### 方式 C —— 从源码构建

```bash
git clone https://github.com/sido-meet/T3-Codian.git
cd T3-Codian
npm ci
npm run build
```

将生成的 `main.js` 连同 `manifest.json`、`styles.css` 复制到 `.obsidian/plugins/t-three-codian/`。

Windows 用户可使用 [scripts/deploy-obsidian.ps1](scripts/deploy-obsidian.ps1)（支持 `-DryRun`、自动备份 `data.json`、SHA-256 校验）与 [scripts/rollback-obsidian.ps1](scripts/rollback-obsidian.ps1) 回滚。如果旧版本地安装仍在 `.obsidian/plugins/t3-codian`（旧插件 ID），脚本会拒绝部署，需显式加 `-MigrateLegacy`：先将旧目录备份到 Vault 之外，再把其中的 `data.json` 复制到新目录并移除旧目录。

### 社区插件市场

尚未上架。插件 ID 为 **`t-three-codian`**，上架后插件名为 **T3-Codian**；在此之前请先使用 BRAT 或手动安装。

## 快速开始

1. **启动 T3 Code**，并至少登录一个 Agent。
2. **登记项目。** 在 T3 Code 中把知识库目录（或独立的代码目录）登记为项目。若目录与 Vault 重叠，请保持高风险开关关闭，让插件锁定为 **需要审批（approval-required）**。
3. **安装插件**（任选上面的安装方式）。
4. **打开侧栏**：点击左侧 Ribbon 消息图标，或执行命令「打开聊天面板」。
5. **开始提问。** 使用底部按钮附带当前笔记或选区，输入 `@` 挂载其他笔记，回车发送。
6. **审批、复制或插入。** 工具调用在侧栏内联显示；完成的回复可复制为 Markdown，或插入到当前光标处。

## 使用

### 布局与会话

侧栏是响应式布局：宽度 `>= 600px` 时在聊天区旁显示持久化会话列表，窄栏自动折叠为单列。

- 顶部可新开独立标签、在当前标签新建会话，并弹出历史会话列表。
- 非活动标签显示标题缩写（悬停可看全名），并可直接关闭。
- 会话按「时间 / Inbox」分组，支持关键词过滤。
- 服务端还有更早的已结算会话时，显示「加载更早会话（还有 N 条）」。
- 在命令面板执行「搜索会话历史」；插件不预设默认快捷键，如需快捷键可在 **设置 → 热键** 中自行绑定。

### 笔记上下文

- 底部按钮控制 **附带当前笔记**：存在选区时发送选区，否则发送笔记正文（上限 8,000 字符）。
- 输入 `@` 打开内联笔记选择器：继续输入过滤，`↑/↓` 选择，`Enter`/`Tab` 挂载，`Esc` 关闭。
- 已挂载的笔记显示为可删除的引用标签，当前笔记排在最前并带有标注。
- 若当前笔记存在选区、但又显式 `@` 挂载同一笔记，插件会保留完整笔记正文作为补充上下文。

### Agent、模型与权限

- 工具栏依次提供 **Agent · 模型 · 思考度** 选择器；窄栏会自动改为紧凑的两段式布局。
- 上下文窗口用量与账号额度指示器只展示服务端真实提供的数据。
- 权限 Chip 打开当前生效的运行权限说明；RPC 模式下新会话默认 `approval-required`（除非你预选其他模式），CLI 降级继承 T3 Code 项目的默认权限。
- 绑定项目与 Vault 重叠时（仅 Vault 根目录本身被接受为重叠项目），非审批模式会被阻止，除非在插件设置中开启高风险开关 **允许在知识库目录使用非「需要审批」权限（高风险）**。只在 T3 Code 中调整项目本身不会绕过该保护；Vault 的子目录或父目录会被拒绝，请绑定 Vault 根目录或 Vault 之外的独立目录。

### 流式、审批与回复

- RPC 模式下逐字流式渲染，行尾显示流式光标。
- **停止运行** 可中断当前运行。
- 审批请求以内联卡片展示，可直接批准或拒绝，无需切回 T3 Code。
- 连续的助手段落合并为一条回复，复制 / 插入操作只出现在末段。
- 工具调用与思考过程是可展开的 Pill，包含命令、文本或输出摘要。
- **插入到光标处** 通过编辑器 API 写入，支持撤销，并给出成功提示。

### 历史与草稿

- 命令面板「搜索并插入历史回复到当前笔记」：搜索当前项目的助手回复、预览安全渲染后的 Markdown，并插入到捕获的光标位置。
- 未发送草稿与 `@` 引用按会话暂存；输入区上方提示来源会话、字数与引用数，并支持一键「返回」。
- 重载 Obsidian 后恢复标签、活动标签、草稿与笔记引用，且不会自动发送。
- 若恢复的会话已不存在，草稿会保留并提示；发送时创建新会话。

## 配置

打开 **设置 → 第三方插件 → T3-Codian**。修改后请点击 **保存设置** 生效。

| 设置项 | 说明 |
| --- | --- |
| **后端连接模式** | 默认 **RPC 优先 + CLI 降级**；也可切换为 **仅使用 CLI**。 |
| **T3 服务地址（可选）** | 留空时从 `<T3CODE_HOME>/userdata/server-runtime.json` 自动发现。自定义地址仅允许本机回环（`127.0.0.1`、`localhost`、`[::1]`）。 |
| **T3 CLI 路径** | Windows 默认 `%USERPROFILE%\.t3\bin\t3.cmd`；其他平台使用 `PATH` 中的 `t3`。 |
| **T3 项目目录** | 留空使用 Vault 根目录；填写绝对路径可绑定 Vault 外的独立项目。 |
| **T3 项目 ID** | RPC 模式下可留空（按目录解析）；CLI 模式建议填写，避免匹配到上层项目。 |
| **允许在知识库目录使用非「需要审批」权限（高风险）** | 默认关闭。当 T3 项目与当前知识库重叠时，仅允许「需要审批」；开启后可选择自动接受编辑 / 自动 / 完全访问（包括新会话预选），Agent 可能未经逐项确认直接修改笔记。建议仅为独立代码目录或你信任的仓库开启。 |
| **默认 Provider 实例 ID** | 新会话使用的 Provider 实例，例如 `codex`。 |
| **默认模型** | 新会话使用的模型，例如 `gpt-6-astra`。 |
| **CLI 降级模型预设** | 仅 CLI 降级模式使用，每行一组：`provider \| model \| option=value`（例如 `codex \| gpt-6-astra \| reasoningEffort=high`）。 |
| **手动一次性配对码（仅内存有效）** | 无法通过 CLI 自动签发短期会话时，用一次性配对码兑换内存凭据；不会写入 `data.json` 或 Vault。仅在 RPC 优先模式下可用。 |

## 隐私与安全

- **默认只读，Agent 写入必须获批。** 笔记通过 Obsidian API 与 Vault 文件列表读取；插件不会自行改写笔记：Agent 写入只会通过你在 Diff 审阅中批准的 `t3c-edit` 提案执行（见上文「结构化原生编辑」）。你也可以主动通过编辑器 API 插入回复或历史回复，这类写入可用 Ctrl/Cmd+Z 撤销。
- **仅显式发送。** 请求只包含你的消息与主动附带的笔记/选区（上限 8,000 字符），发往本机 T3 Code，再由其转发给你配置的 Provider。
- **凭据不落盘，插件数据只存本地元数据。** 会话票据短期有效且仅存内存；配对码不会写入 `data.json`、Vault 或日志。插件 `data.json` 保存设置、按 Vault 路径与项目 ID/路径索引的会话快照（标签、会话 ID、草稿、笔记路径、锚定引用、上下文模式、关系深度、附带当前笔记开关、知识会话绑定、模型选择及是否显式选择、额外选项）、知识会话元数据（绑定、笔记/项目路径、任务标题、状态、已批准产出路径与类型、最近访问时间）以及最近 100 条编辑审计记录（路径、时间、提案 ID、类型、结果、可撤销标记）；不保存笔记正文。
- **知识库重叠保护（高风险解锁默认关闭）。** 当绑定项目为 Vault 根目录时，非审批运行模式的发送会被阻止，`approval-required` 会话仍可发送；RPC 模式下新会话默认锁定为 `approval-required`，而 CLI 降级模式在重叠 Vault 上会阻止新会话（CLI 会话跟随 T3 Code 项目默认权限，插件无法将其设为需要审批）。只有在插件设置中显式开启高风险开关后，才可选择自动接受编辑 / 自动 / 完全访问。除非你信任该项目直接修改笔记，否则请保持关闭。
- **渲染净化。** 助手 Markdown 会预净化并做 DOM 加固，阻止可执行代码块与不安全嵌入；超长回复降级为纯文本。
- **网络访问。** 插件只连接本机回环地址（`127.0.0.1`、`localhost` 或 `[::1]`），自定义服务地址也受此限制。它通过 HTTP（`/.well-known/t3/environment`、`/api/auth/session`、`/oauth/token`、`/api/auth/websocket-ticket/rpc`（失败时回退 `/api/auth/websocket-ticket`）、`/api/orchestration/shell` 与 `/api/orchestration/threads/.../bounded`）访问本机 T3 Code 服务，通过 WebSocket（`/ws`）接收流式输出，并在服务不可用时降级调用本机 `t3` CLI。你的消息与附带内容发送给本机 T3 Code，再由其转发给你在 T3 Code 中配置的 AI Provider（Codex、Claude Agent、Antigravity 或其他 ACP Agent）。插件不会连接其他服务器；界面中的「在 T3 Code 中调整权限」链接仅在你点击时于浏览器打开 `https://app.t3.codes`。
- **知识库以外的文件。** 为发现并驱动本机 T3 Code 运行时，插件会读取 `<T3CODE_HOME>/userdata/server-runtime.json`（或 `userdata/dev/server-runtime.json`）以及 T3 CLI 启动器（设置中的路径；Windows 上为 `%USERPROFILE%\.t3\bin\t3.cmd` 或 `t3.exe` 以及 T3 桌面端内置的 `resources\t3.exe`；其他平台依次查找 `~/.local/bin/t3`、`/usr/local/bin/t3`、`/opt/homebrew/bin/t3` 与 `PATH` 中的 `t3`）。插件以 `shell: false` 启动 T3 CLI（`t3 auth session issue` / `revoke` 及 CLI 降级模式下的会话命令），在 Windows 上还可能调用 `taskkill.exe` 终止超时或已取消的 CLI 进程；同时会解析当前知识库与所配置 T3 项目目录的真实路径以检测目录重叠。当你打开 Skills 面板或确认安装内置的知识工作 Skills 时，插件会检查并（在确认后）写入 `<workspace>/.agents/skills/<skill-id>/SKILL.md`；若绑定的 T3 工作区位于 Vault 之外，这些文件也会在 Vault 之外读写。除此之外不会访问知识库以外的文件。
- **无遥测。** 插件不含分析、崩溃上报、广告或自动更新机制，也没有除本机 T3 Code 连接之外的网络请求。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/architecture-dark.svg">
  <img src="docs/images/architecture-light.svg" alt="架构示意：Obsidian 笔记上下文经 T3-Codian 桥接到本机 T3 Code 与 Agent，回复流回侧栏或编辑器" width="100%">
</picture>

> 示意图，非产品截图。实现细节见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 常见问题

| 现象 | 排查与解决 |
| --- | --- |
| **未发现服务 / 自动进入 CLI 降级** | 确认 T3 Code 已启动；若监听自定义端口，填写 **T3 服务地址**（如 `http://127.0.0.1:3425`）并保存，然后点击横幅「重试」。 |
| **提示不支持 Orchestration Protocol v2** | 本地 T3 Code 版本过旧，请升级到报告 `orchestrationProtocolVersion === 2` 的版本。 |
| **仅 CLI 模式下配对码无法切换 RPC** | CLI-only 不会启用 WebSocket RPC。先切换为 **RPC 优先 + CLI 降级** 并保存，再配对。 |
| **发送按钮禁用并要求审批** | 绑定的项目与 Vault 重叠。RPC 模式下，可在权限弹层把当前会话切回 `approval-required`（需要审批）或新建会话。CLI 降级模式下，请恢复 RPC 或使用已处于 `approval-required` 的会话；重叠 Vault 上不允许新建 CLI 会话。也可以将 **T3 项目目录** 与 T3 Code 项目都指向 Vault 外的目录，或在接受风险的前提下显式开启插件高风险开关。 |
| **提示目录解析到了其他项目** | 检查 **T3 项目目录** 与 **T3 项目 ID** 是否指向同一个已登记项目。 |

## 开发

```bash
npm ci
npm run typecheck
npm run lint
npm run test:coverage
npm run build
```

构建会生成 `main.js` 并执行 `scripts/verify-bundle.mjs`（包体上限、Obsidian external、版本一致性校验）。测试使用 Vitest 并启用覆盖率阈值。

项目文档：[PRD](docs/PRD.md) · [架构](docs/ARCHITECTURE.md) · [状态](docs/STATUS.md) · [测试](docs/TESTING.md) · [工作流](docs/WORKFLOW.md)。

## 路线图

- 插件界面与设置项的英文 i18n。
- 基于真实知识库工作流的布局与无障碍优化。

## 贡献

欢迎 Issue 与聚焦的 Pull Request。提交 PR 前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。每个 PR 必须附上真实的 typecheck、lint、测试与构建输出，参见 PR 模板。

## 许可证

[MIT](LICENSE) © 2026 T3-Codian Team
