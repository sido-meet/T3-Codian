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
- **复制或插入回复。** 以 Markdown 复制整条回复，或通过 `editor.replaceRange` 插入到当前光标处（Ctrl/Cmd+Z 可撤销）；插入前会先中性化不安全的 Markdown 构造（Vault 嵌入、图片、原始 HTML、不安全链接、非被动代码围栏、Obsidian 注释、Templater 标签、Dataview 行内代码、危险数学命令、行首 `---` 行与未闭合围栏），并在发生中性化时给出含处数的提示。
- **历史回复选择器。** 搜索当前项目的历史助手回复，并将中性化后的 Markdown 插入当前笔记，不会新建会话或发送消息。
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
- **T3 Code（Orchestration Protocol v2）**：在本机运行，或使用显式 HTTPS 远程服务并通过一次性配对码授权（例如在主机上执行 `t3 pair --tailscale` 走 Tailscale Serve）。从 [t3.codes/download](https://t3.codes/download) 下载桌面端（macOS / Windows / Linux），或用包管理器安装（`brew install --cask t3-code`；`winget install T3Tools.T3Code`；`scoop install extras/t3code`（先执行 `scoop bucket add extras`）；[T3 Code Releases](https://github.com/pingdotgg/t3code/releases) 的 `.deb`；`yay -S t3code-bin`；Nix），也可安装 `t3` CLI（macOS / Linux 执行 `curl -fsSL https://t3.codes/install.sh | sh`，Windows PowerShell 执行 `irm https://t3.codes/install.ps1 | iex`，或用 `npx t3@latest` 免安装试用（需要 Node.js））；更多渠道与细节见[上游安装文档](https://github.com/pingdotgg/t3code/blob/main/docs/user/install.md)。桌面端内置 `t3`（**Settings → About → t3 command**）。v0.1.17 稳定版与 v0.1.18 nightly 的源码均声明协议 2。插件只是客户端，不会启动或内置 T3 Server。T3-Codian 不会安装、内置或更新 T3 Code、AI Agent 或 Node.js；上述命令需由你自行执行。
- **已在 T3 Code 中登录一个 Agent**，例如 Codex、Claude Agent 或 Antigravity —— 可在 T3 Code 的 **Settings → Providers**（或 Welcome 页）登录，或在终端执行 `claude auth login`（Claude Code）或 `codex login`（Codex CLI）。
- 从源码构建需要 **Node.js 22**；`npx t3@latest` 同样需要 Node.js。

### 开始之前：T3 Code 自检

T3-Codian 是 T3 Code 的客户端。默认本机模式下，安装插件前请确认以下各项。如果连接远程 T3 Code 服务，只需在主机上准备好 T3 Code 与已登录的 Agent —— 跳过本机自检，改看下方「远程 T3 Code（实验性）」。

- [ ] **T3 Code 已安装并正在运行。** 启动桌面端，或在终端运行 `t3`（启动服务并打开 Web 应用）或 `t3 serve`（启动服务但不打开浏览器）。
- [ ] **`t3` 命令可用**（本机模式）。Windows 上插件会查找 `%USERPROFILE%\.t3\bin\t3.cmd`。T3 Code 桌面端内置 `t3`，首次启动时在 **Settings → About → t3 command** 中完成设置，可在此将其加入 `PATH`。
- [ ] **服务端已声明 Orchestration Protocol v2。** 运行 `t3 --version`（若找不到命令，请先处理上一项），再执行下方 PowerShell 自检脚本检查运行中的服务（macOS / Linux 说明见脚本之后）：`orchestrationProtocolVersion` 必须为 `2`。v0.1.17 稳定版与 v0.1.18 nightly 的源码均声明协议 2；若版本较旧，CLI / 后台服务请运行 `t3 update`，桌面端请从 [t3.codes/download](https://t3.codes/download) 安装新版。
- [ ] **已登录至少一个 Agent。** 在 T3 Code 的 **Settings → Providers**（或 Welcome 页）登录，或在终端执行 `claude auth login`（Claude Code）或 `codex login`（Codex CLI）。
- [ ] **已在 T3 Code 中登记项目**：当前知识库，或独立的代码目录（例如执行 `t3 project add <path>` 或在 T3 Code 界面中添加）；若项目与 Vault 重叠，请保持高风险开关关闭，让会话维持「需要审批（approval-required）」。

在 Windows PowerShell 中检查运行中的服务：

```powershell
try {
  $t3Home = if ($env:T3CODE_HOME) { $env:T3CODE_HOME } else { Join-Path $env:USERPROFILE '.t3' }
  $runtimePath = @((Join-Path $t3Home 'userdata\server-runtime.json'), (Join-Path $t3Home 'userdata\dev\server-runtime.json')) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if (-not $runtimePath) { throw "server-runtime.json not found under $t3Home\userdata (start T3 Code first)" }
  $runtime = Get-Content -LiteralPath $runtimePath -Raw | ConvertFrom-Json
  Invoke-RestMethod "$($runtime.origin.TrimEnd('/'))/.well-known/t3/environment" -TimeoutSec 5 |
    Select-Object serverVersion, orchestrationProtocolVersion
} catch {
  Write-Host "T3 Code self-check failed: $($_.Exception.Message)"
}
```

输出中 `orchestrationProtocolVersion` 必须为 `2`；例如 `serverVersion 0.1.18-nightly.20261219.6491` 与 `orchestrationProtocolVersion 2`。若片段打印 `T3 Code self-check failed: ...`，请先启动 T3 Code 再重新运行。macOS / Linux 可从 `~/.t3/userdata/server-runtime.json`（或 `$T3CODE_HOME/userdata/server-runtime.json`）读取 `origin`，再请求 `<origin>/.well-known/t3/environment`；部分开发环境使用 `userdata/dev/server-runtime.json`。`t3 status --json` 只显示 `service`、`connect`、`lan` 字段，且不测试连接（`service.installed = false` 不代表服务未运行）。`t3 update` 只更新 CLI 与已安装的后台服务；桌面端请通过其自带更新流程或安装新版本来更新。

## 安装

T3-Codian 已列入 Obsidian 社区目录（插件 ID **`t-three-codian`**）。可在 **设置 → 第三方插件 → 浏览** 中安装，或使用下方其他方式。

### 方式 A —— 社区插件（推荐）

1. 打开 **设置 → 第三方插件**，点击 **浏览**。
2. 搜索 **T3-Codian**，选择 **安装**，然后 **启用**。

目录页：[community.obsidian.md/plugins/t-three-codian](https://community.obsidian.md/plugins/t-three-codian)。目录条目当前注明该插件尚未经过 Obsidian 官方人工审核。

### 方式 B —— BRAT

1. 安装并启用 **BRAT** 社区插件。
2. 命令面板执行 **BRAT: Add a beta plugin for testing**。
3. 输入 `sido-meet/T3-Codian` 并确认。
4. 在 **设置 → 第三方插件** 中启用 **T3-Codian**。

BRAT 会从最新 GitHub Release 拉取 `main.js`、`manifest.json`、`styles.css`。

### 方式 C —— 手动安装

1. 从 [最新 Release](https://github.com/sido-meet/T3-Codian/releases) 下载 `main.js`、`manifest.json`、`styles.css`。
2. 创建目录 `<你的知识库>/.obsidian/plugins/t-three-codian/`。
3. 将三个文件复制进去。
4. 重启 Obsidian，在 **设置 → 第三方插件** 中启用 **T3-Codian**。

> 建议先在专用的测试库验证，并在替换文件前备份 `.obsidian`。

### 方式 D —— 从源码构建

```bash
git clone https://github.com/sido-meet/T3-Codian.git
cd T3-Codian
npm ci
npm run build
```

将生成的 `main.js` 连同 `manifest.json`、`styles.css` 复制到 `.obsidian/plugins/t-three-codian/`。

Windows 用户可使用 [scripts/deploy-obsidian.ps1](scripts/deploy-obsidian.ps1)（支持 `-DryRun`、备份既有插件文件并做 SHA-256 校验）与 [scripts/rollback-obsidian.ps1](scripts/rollback-obsidian.ps1) 回滚。脚本没有默认 Vault：必须显式传入 `-VaultPath`，除非你确实要更新真实 Vault，否则请指向测试库。两个脚本兼容 Windows PowerShell 5.1 与 PowerShell 7（`pwsh`）；在 Windows PowerShell 5.1 中请把 `pwsh` 换成 `powershell`。在仓库根目录执行：

```powershell
pwsh -NoProfile -File scripts/deploy-obsidian.ps1 -VaultPath 'C:\path\to\test-vault' -DryRun
pwsh -NoProfile -File scripts/deploy-obsidian.ps1 -VaultPath 'C:\path\to\test-vault'
pwsh -NoProfile -File scripts/rollback-obsidian.ps1 -VaultPath 'C:\path\to\test-vault' -Latest
```

如果旧版本地安装仍在 `.obsidian/plugins/t3-codian`（旧插件 ID），脚本会拒绝部署，需显式加 `-MigrateLegacy`：先将旧目录备份到 Vault 之外，再把其中的 `data.json` 复制到新目录并移除旧目录。

## 快速开始

1. **启动 T3 Code**：在同一台电脑上打开桌面端，或运行 `t3` / `t3 serve`，并至少登录一个 Agent（如果尚未准备好 T3 Code，请先完成上方的自检）。如果使用远程服务，T3 Code 与 Agent 运行在主机上 —— 见下方「远程 T3 Code（实验性）」。
2. **登记项目。** 在 T3 Code 中把知识库目录（或独立的代码目录）登记为项目（例如执行 `t3 project add <path>` 或在 T3 Code 界面中添加；远程模式下在主机上执行）。若目录与 Vault 重叠，请保持高风险开关关闭，让插件锁定为 **需要审批（approval-required）**。
3. **安装插件**（任选上面的安装方式）。
4. **打开侧栏**：点击左侧 Ribbon 消息图标，或执行命令「打开聊天面板」。
5. **开始提问。** 使用底部按钮附带当前笔记或选区，输入 `@` 挂载其他笔记，回车发送。
6. **审批、复制或插入。** 工具调用在侧栏内联显示；完成的回复可复制为 Markdown，或插入到当前光标处。

### 安装后自检清单

- [ ] 侧栏没有错误或 CLI 降级横幅。若已降级到 CLI，请先完成上方的 T3 Code 自检，然后点击横幅中的 **重试**。
- [ ] **Agent** 与 **Model** 选择器列出你已登录的 Agent 及其模型。在选择真实条目之前，选择器可能显示插件默认值（`codex` / `gpt-6-astra`）；如果这些条目缺失，请改选可用的 Agent / 模型。
- [ ] 你的知识库（或独立的代码目录）已在 T3 Code 中登记并被插件匹配；若发送时提示未匹配到已注册项目，请相应设置 **T3 项目目录** / **T3 项目 ID**。
- [ ] 在测试库中附带一篇笔记发送一条短消息，并确认任何笔记编辑都以可审批的 `t3c-edit` Diff 到达。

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
- 上下文窗口用量与账号额度指示器只展示服务端真实提供的数据。点击上下文窗口仪表打开的用量弹层还会在数据可用时显示由插件根据 Provider 回报的 token 数（`cachedInputTokens` / `inputTokens`；缓存输入 token 已包含在输入 token 内）计算的提示缓存命中率、主 Agent 的本轮累计（`本轮累计`）与会话累计（`会话累计`，按已完成轮次汇总；缺失状态按完成处理，仅一轮且最新轮状态为完成或缺省且数值相同时隐藏该行）；本轮累计与会话累计仅统计主 Agent（不含子 Agent 用量），仪表与 `已用` 数值描述当前上下文窗口快照而非上述累计，当前轮状态为 `partial` 或无法识别时在有可显示数值的情况下于 `本轮累计` 行标注（`本轮累计（部分上报）：` / `本轮累计（未知状态）：`）且不显示内联命中率，`unavailable` 时显示 `本轮累计：未上报`，未回报的数值会省略。
- 权限 Chip 打开当前生效的运行权限说明；RPC 模式下新会话默认 `approval-required`（除非你预选其他模式），CLI 降级继承 T3 Code 项目的默认权限。
- 绑定项目与 Vault 重叠时（仅 Vault 根目录本身被接受为重叠项目），非审批模式会被阻止，除非在插件设置中开启高风险开关 **允许在知识库目录使用非「需要审批」权限（高风险）**。只在 T3 Code 中调整项目本身不会绕过该保护；Vault 的子目录或父目录会被拒绝，请绑定 Vault 根目录或 Vault 之外的独立目录。

### 流式、审批与回复

- RPC 模式下逐字流式渲染，行尾显示流式光标。
- **停止运行** 可中断当前运行。
- 审批请求以内联卡片展示，可直接批准或拒绝，无需切回 T3 Code。
- 连续的助手段落合并为一条回复，复制 / 插入操作只出现在末段。
- 工具调用与思考过程是可展开的 Pill，包含命令、文本或输出摘要。
- **插入到光标处** 会先中性化不安全的 Markdown 构造，再将处理后的 Markdown 通过编辑器 API 写入：Vault 嵌入（`![[...]]`）、图片（内联、引用式、远程或本地）、原始 HTML、协议不是 `http:`/`https:`/`mailto:` 的链接与引用定义、非被动代码围栏（改写为 `text`）、Obsidian `%%` 注释、Templater `<% ... %>` 标签、Dataview 行内 `$=`/`=` 代码、危险数学命令与行首 `---` 行会被中性化或转义，插入内容末尾未闭合的围栏会自动补上闭合围栏。代码块内的代码内容保持原样；位于列表、引用、任务或缩进代码块中的活跃构造（嵌入、图片、不安全链接、活跃标签）同样会被中性化；普通 Markdown（标题、列表、强调、引用、表格、Callout、高亮、普通链接、被动代码围栏、行内代码、数学公式与脚注）与普通 `[[wikilink]]` 保持不变。支持 Ctrl/Cmd+Z 撤销；成功提示会在发生中性化时报告处数；超过 40,000 字符的内容不会被插入，提示会建议复制后分段插入。

### 历史与草稿

- 命令面板「搜索并插入历史回复到当前笔记」：搜索当前项目的助手回复、预览安全渲染后的 Markdown，并将中性化后的 Markdown 插入到当前光标处；采用与整条回复插入相同的中性化处理，超过 40,000 字符的回复不会被插入。
- 未发送草稿与 `@` 引用按会话暂存；输入区上方提示来源会话、字数与引用数，并支持一键「返回」。
- 重载 Obsidian 后恢复标签、活动标签、草稿与笔记引用，且不会自动发送。
- 若恢复的会话已不存在，草稿会保留并提示；发送时创建新会话。

## 配置

打开 **设置 → 第三方插件 → T3-Codian**。修改后请点击 **保存设置** 生效。当配置错误可以通过插件设置修复时（例如缺少 T3 项目 ID、项目目录、CLI 路径、服务地址或配对），侧栏横幅会在有重试可用时于 **重试** 旁提供 **打开设置**；瞬态连接错误只保留 **重试**，仅 CLI 模式的重叠 Vault 横幅则显示 **打开设置** 而不显示无效的重试。保存已改动的后端设置后会自动重新连接。

| 设置项 | 说明 |
| --- | --- |
| **后端连接模式** | 默认 **RPC 优先 + CLI 降级**；也可切换为 **仅使用 CLI**。 |
| **T3 服务地址（可选）** | 留空时从 `<T3CODE_HOME>/userdata/server-runtime.json`（或 `userdata/dev/server-runtime.json`；`T3CODE_HOME` 默认为 `~/.t3`）自动发现。自定义地址可以是本机回环（`127.0.0.1`、`localhost`、`[::1]`）或显式 `https://` 远程服务（如 Tailscale Serve 地址）；明文 `http://` 仅限回环。远程服务需要下方配对并填写 **T3 项目 ID**。 |
| **T3 CLI 路径** | Windows 默认 `%USERPROFILE%\.t3\bin\t3.cmd`；其他平台依次查找 `~/.local/bin/t3`、`/usr/local/bin/t3`、`/opt/homebrew/bin/t3`，然后查找 `PATH`。 |
| **T3 项目目录** | 留空使用 Vault 根目录；填写绝对路径可绑定 Vault 外的独立项目。远程模式下该目录仍仅用于本地上下文与编辑审阅。 |
| **T3 项目 ID** | 本机 RPC 模式可留空（按目录精确匹配已登记项目的根目录）；**远程服务与 CLI 模式（含 CLI 降级）必须填写**。若目录嵌套在某个已登记项目之下，本机 RPC 也可显式填写以绑定该项目；CLI 模式下显式填写还可避免解析到上层项目。 |
| **允许在知识库目录使用非「需要审批」权限（高风险）** | 默认关闭。当 T3 项目与当前知识库重叠时，仅允许「需要审批」；开启后可选择自动接受编辑 / 自动 / 完全访问（包括新会话预选），Agent 可能未经逐项确认直接修改笔记。建议仅为独立代码目录或你信任的仓库开启。 |
| **默认 Provider 实例 ID** | 新会话使用的 Provider 实例，例如 `codex`。 |
| **默认模型** | 新会话使用的模型，例如 `gpt-6-astra`。 |
| **CLI 降级模型预设** | 仅 CLI 降级模式使用，每行一组：`provider \| model \| option=value`（例如 `codex \| gpt-6-astra \| reasoningEffort=high`）。 |
| **手动一次性配对码（仅内存有效）** | 支持 12 位一次性配对码、`t3 pair` 配对 URL（`https://…/pair#token=…`）或 `t3code://pair?pairingUrl=…` 链接。粘贴远程配对 URL 时插件会保存 HTTPS 服务地址并切换到 RPC 模式；凭据仅存内存。仅使用 CLI 模式下普通配对码会被拒绝（远程配对 URL 除外）。 |

### 远程 T3 Code（实验性）

默认连接本机 T3 Code；也可以通过 HTTPS 连接显式指定的远程 T3 Code 服务（例如在主机执行 `t3 pair --tailscale --scope orchestration:read --scope orchestration:operate` 得到配对 URL）：

1. 把主机与当前电脑放入同一 tailnet（或双向共享主机），确保主机的 MagicDNS 名称可解析且可达；`t3 pair --tailscale` 会通过 Tailscale Serve HTTPS 在独立端口发布运行中的服务。
2. 先至少打开一次 T3-Codian 侧栏（点击左侧 Ribbon 消息图标或执行命令「打开聊天面板」）；在设置中配对需要聊天面板已打开。将配对 URL 粘贴到 **手动一次性配对码**（或先保存 `https://` 服务地址再粘贴 12 位配对码）并点击 **配对连接**。插件会校验 `/.well-known/t3/environment`（协议 v2），用配对码兑换仅内存保存、仅授予 `orchestration:read` 与 `orchestration:operate` 权限的 Bearer 令牌，并建立 `wss://` RPC 连接。
3. 远程服务仅使用 RPC：不会调用本机 `t3` CLI 签发会话或降级，且必须填写 **T3 项目 ID**；远程明文 `http://` 地址会被拒绝。
4. 跨机边界：Agent 的终端与文件工具只能看到**主机**文件系统；本地 Vault 仅通过你发送的 Context Pack 文本共享，`t3c-edit` 提案仍需在本地 Diff 审批后才写入。重启 Obsidian 后需重新配对；主机可用 `t3 auth session list` / `t3 auth session revoke` 查看与撤销会话。

## 隐私与安全

- **需要账号。** 完整功能需要 T3 Code（本机或远程）与已登录的 AI Agent Provider 账号（如 OpenAI/Codex 或 Anthropic/Claude）。T3-Codian 自身没有账号系统；Agent Provider 可能按其条款另行收费。本插件免费且以 MIT 开源。
- **安全报告。** 请按 [SECURITY.md](SECURITY.md) 私下报告漏洞，不要公开发 Issue。
- **默认只读，Agent 写入必须获批。** 笔记通过 Obsidian API 与 Vault 文件列表读取；插件不会自行改写笔记：Agent 写入只会通过你在 Diff 审阅中批准的 `t3c-edit` 提案执行（见上文「结构化原生编辑」）。你也可以主动通过编辑器 API 插入回复或历史回复；写入前会先中性化不安全的 Markdown 构造，这类写入可用 Ctrl/Cmd+Z 撤销。
- **仅显式发送。** 请求只包含你的消息与主动附带的笔记/选区（上限 8,000 字符），发往已配置的 T3 Code 服务（默认本机，或你显式配对的远程服务），再由其转发给你配置的 Provider。
- **凭据不落盘，插件数据只存本地元数据。** 本机 CLI 签发的会话票据短期有效；远程配对令牌是按服务端有效期（通常约 30 天）仅存内存的 Bearer 令牌，插件重载即丢弃。配对码不会写入 `data.json`、Vault 或日志。插件 `data.json` 保存设置、按 Vault 路径与项目 ID/路径索引的会话快照（标签、会话 ID、草稿、笔记路径、锚定引用、上下文模式、关系深度、附带当前笔记开关、知识会话绑定、模型选择及是否显式选择、额外选项）、知识会话元数据（绑定、笔记/项目路径、任务标题、状态、已批准产出路径与类型、最近访问时间）以及最近 100 条编辑审计记录（路径、时间、提案 ID、类型、结果、可撤销标记）；不保存笔记正文。
- **知识库重叠保护（高风险解锁默认关闭）。** 当绑定项目为 Vault 根目录时，非审批运行模式的发送会被阻止，`approval-required` 会话仍可发送；RPC 模式下新会话默认锁定为 `approval-required`，而 CLI 降级模式在重叠 Vault 上会阻止新会话（CLI 会话跟随 T3 Code 项目默认权限，插件无法将其设为需要审批）。只有在插件设置中显式开启高风险开关后，才可选择自动接受编辑 / 自动 / 完全访问。除非你信任该项目直接修改笔记，否则请保持关闭。
- **渲染净化。** 助手 Markdown 会预净化并做 DOM 加固，阻止可执行代码块与不安全嵌入；超长回复降级为纯文本。回复与历史回复插入笔记前也会先中性化：不安全的构造会被改写或转义，不会按原样写入，超过 40,000 字符的内容不会被插入。
- **网络访问。** 默认情况下，插件只连接本机回环地址（`127.0.0.1`、`localhost` 或 `[::1]`）。如果你显式配置 `https://` 远程 T3 Code 服务（或粘贴远程配对 URL），插件只通过 HTTPS/WSS 连接该 origin；远程明文 `http://` 会被拒绝。它通过 HTTP（`/.well-known/t3/environment`、`/api/auth/session`、`/oauth/token`、`/api/auth/websocket-ticket/rpc`（失败时回退 `/api/auth/websocket-ticket`）、`/api/orchestration/shell` 与 `/api/orchestration/threads/.../bounded`）访问已配置的 T3 Code 服务，通过 WebSocket（本机 `/ws`，远程 `wss://…/ws`）接收流式输出，并且仅在本机模式下于服务不可用时降级调用本机 `t3` CLI。你的消息与附带内容发送给已配置的 T3 Code 服务，再由其转发给你在 T3 Code 中配置的 AI Provider（Codex、Claude Agent、Antigravity 或其他 ACP Agent）。插件不会连接其他服务器；界面中的「在 T3 Code 中调整权限」链接仅在你点击时于浏览器打开 `https://app.t3.codes`。
- **知识库以外的文件。** 本机模式下，为发现并驱动本机 T3 Code 运行时，插件会读取 `<T3CODE_HOME>/userdata/server-runtime.json`（或 `userdata/dev/server-runtime.json`）以及 T3 CLI 启动器（设置中的路径；Windows 上为 `%USERPROFILE%\.t3\bin\t3.cmd` 或 `t3.exe` 以及 T3 桌面端内置的 `resources\t3.exe`；其他平台依次查找 `~/.local/bin/t3`、`/usr/local/bin/t3`、`/opt/homebrew/bin/t3` 与 `PATH` 中的 `t3`）。插件以 `shell: false` 启动 T3 CLI（`t3 auth session issue` / `revoke` 及 CLI 降级模式下的会话命令），在 Windows 上还可能调用 `taskkill.exe` 终止超时或已取消的 CLI 进程；远程模式下不会读取本机运行时文件或启动本机 T3 CLI。插件同时会解析当前知识库与所配置 T3 项目目录的真实路径以检测目录重叠。当你打开 Skills 面板或确认安装内置的知识工作 Skills 时，插件会检查并（在确认后）写入 `<workspace>/.agents/skills/<skill-id>/SKILL.md`，以便 T3 Code 将其作为 Agent Skills 加载；若绑定的本地工作区位于 Vault 之外，这些文件也会在 Vault 之外读写。除上述路径外，插件不会读写知识库以外的其他文件。
- **无遥测。** 插件不含分析、崩溃上报、广告或自动更新机制，也没有除已配置的 T3 Code 连接（本机回环，或你显式配对的 HTTPS 远程源）之外的网络请求。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/architecture-dark.svg">
  <img src="docs/images/architecture-light.svg" alt="架构示意：Obsidian 笔记上下文经 T3-Codian 桥接到本机 T3 Code 与 Agent，回复流回侧栏或编辑器" width="100%">
</picture>

> 示意图，非产品截图。实现细节见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 常见问题

| 现象 | 排查与解决 |
| --- | --- |
| **未发现服务 / 自动进入 CLI 降级** | 确认 T3 Code 已安装并正在运行（打开桌面端，或运行 `t3` / `t3 serve`），再执行上方自检。若服务监听自定义端口，请填写 **T3 服务地址**（例如 `http://127.0.0.1:<port>`）并点击 **保存设置**，保存已改动的后端设置后会自动重新连接；若横幅仍在，再点击横幅中的 **重试**。 |
| **「本地 T3 Code 服务不支持 Orchestrator 协议 v2。」** | T3 Code 服务版本过旧。请运行 `t3 update` 升级 CLI（仅更新 CLI 与已安装的后台服务），或从 [t3.codes/download](https://t3.codes/download) 安装更新的桌面端 —— v0.1.17 稳定版与 v0.1.18 nightly 的源码均声明协议 2 —— 然后重新执行上方自检。远程服务的提示以「远程 T3 Code 服务不支持 Orchestrator 协议 v2。」开头，升级操作在主机上执行。 |
| **没有可用的 Agent 或模型** | T3 Code 尚未登录 Agent。插件可能显示「尚未发现可用 Provider；请先在 T3 Code 中完成配置并连接。」或「当前模型 … 未在目录中找到」。请在 T3 Code 的 **Settings → Providers**（或 Welcome 页）登录，或在终端执行 `claude auth login`（Claude Code）或 `codex login`（Codex CLI），然后重新打开聊天面板或重载 Obsidian。请改选可用的 Agent 与模型，或修改 **默认 Provider 实例 ID** / **默认模型** 后点击 **保存设置**。 |
| **找不到 `t3` 命令 / CLI 降级失败** | 插件会启动设置中 **T3 CLI 路径** 指向的命令（Windows 默认 `%USERPROFILE%\.t3\bin\t3.cmd`；macOS / Linux 默认使用 `PATH` 中的 `t3`）。在 RPC 模式下，若设置值就是 `t3`，macOS / Linux 会依次额外查找 `~/.local/bin/t3`、`/usr/local/bin/t3`、`/opt/homebrew/bin/t3`，再查 `PATH`。找不到 CLI 时会出现提示「无法运行 T3 CLI，请检查插件设置中的 CLI 路径。」。T3 Code 桌面端内置 `t3`：打开 **Settings → About → t3 command** 并点击 **Add to PATH**，然后重开 Obsidian。如需自行安装 CLI，Windows PowerShell 执行 `irm https://t3.codes/install.ps1 \| iex`，macOS / Linux 执行 `curl -fsSL https://t3.codes/install.sh \| sh`；也可以直接把 **T3 CLI 路径** 指向可执行文件。 |
| **仅 CLI 模式下配对码无法切换 RPC** | CLI-only 不会启用 WebSocket RPC。先切换为 **RPC 优先 + CLI 降级** 并保存，再配对。 |
| **发送按钮禁用并要求审批** | 绑定的项目与 Vault 重叠。RPC 模式下，可在权限弹层把当前会话切回 `approval-required`（需要审批）或新建会话。CLI 降级模式下，请恢复 RPC 或使用已处于 `approval-required` 的会话；重叠 Vault 上不允许新建 CLI 会话。也可以将 **T3 项目目录** 与 T3 Code 项目都指向 Vault 外的目录，或在接受风险的前提下显式开启插件高风险开关。 |
| **项目未登记** | 发送时提示「未匹配到已注册的 T3 项目…」或「请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。」。请在主机上的 T3 Code 中登记该目录（执行 `t3 project add <path>` 或在 T3 Code 界面中添加），然后让 **T3 项目目录** / **T3 项目 ID** 与该已登记项目匹配。远程服务与 CLI 模式（含 CLI 降级）必须填写项目 ID。 |
| **目录解析到了其他项目** | 插件提示「当前目录解析到了其他项目…」。请让 **T3 项目目录** 与 **T3 项目 ID** 指向同一个已登记项目。 |

## 开发

```bash
npm ci
npm run typecheck
npm run lint
npm run lint:obsidian
npm run test:coverage
npm run build
```

构建会生成 `main.js` 并执行 `scripts/verify-bundle.mjs`（包体上限、Obsidian external、版本一致性校验）。测试使用 Vitest 并启用覆盖率阈值。

项目文档：[PRD](docs/PRD.md) · [架构](docs/ARCHITECTURE.md) · [状态](docs/STATUS.md) · [测试](docs/TESTING.md) · [工作流](docs/WORKFLOW.md)。

## 路线图

- 插件界面与设置项的英文 i18n。
- 基于真实知识库工作流的布局与无障碍优化。

## 贡献

欢迎 Issue 与聚焦的 Pull Request。提交 PR 前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。每个 PR 必须附上真实的 typecheck、lint、lint:obsidian、test:coverage 与 build 输出，参见 PR 模板。安全漏洞请按 [SECURITY.md](SECURITY.md) 私下报告，不要公开发 Issue。

## 许可证

[MIT](LICENSE) © 2026 T3-Codian Team。T3-Codian 是独立项目，与 T3 Tools, Inc.（T3 Code）或 Obsidian 无关联，也未获其认可。
