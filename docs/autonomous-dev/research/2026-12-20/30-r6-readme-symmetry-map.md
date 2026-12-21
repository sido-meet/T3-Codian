# 30 — Round 6 README 对称性地图与文案草案（README.md / README.zh-CN.md）

- 日期：2026-12-20 · 角色：`r6-readme-symmetry-map`（只读；仅写本报告，未改其他文件，未 commit/push，未触碰真实 Vault）
- 基线：`feat/autonomous-dev` @ `b171910`；两 README 工作区干净、各 238 逻辑行（LF、UTF-8、末尾换行）[亲自验证：`git status`、`wc -l`、`file`、Python 读取]
- 依据：`docs/superpowers/plans/2026-12-20-r6-onboarding-deploy-guard.md:20-38,46-47,60`（下称 plan）；兄弟报告 `docs/autonomous-dev/research/2026-12-20/23-r6-t3-onboarding-facts.md`、`24-r6-deploy-guard-audit.md`、`26-r6-readme-claims-audit.md`、`27-r6-selfcheck-verification.md`（均 2026-12-20）
- 标签：`[亲自验证]` 本机读取/命令 · `[源码确认]` 仓库/上游源码 · `[文档描述]` 上游官方文档（经 plan 转引） · `[推测]` 推断

## 1. 基线结构对称性与改后行号

标题 24 个（h1×1、h2×13、h3×10），中英逐一对齐；表格 2 块；相对链接行号一致。「改后」列为 §3 草案逐字采用时的预测行号 [推测，行数模拟]。

| # | 级别 | EN 基线 | EN 改后 | EN 标题 | ZH 基线 | ZH 改后 | ZH 标题 |
| ---: | --- | ---: | ---: | --- | ---: | ---: | --- |
| 1 | h1 | 5 | 5 | T3-Codian | 5 | 5 | T3-Codian |
| 2 | h2 | 29 | 29 | Why T3-Codian | 29 | 29 | 为什么选择 T3-Codian |
| 3 | h2 | 38 | 38 | Features | 38 | 38 | 功能特性 |
| 4 | h2 | 62 | 62 | Requirements | 62 | 62 | 系统要求 |
| — | h3 | — | 69 | Before you start: T3 Code self-check（新增） | — | 69 | 开始之前：T3 Code 自检（新增） |
| 5 | h2 | 69 | 90 | Installation | 69 | 90 | 安装 |
| 6 | h3 | 73 | 94 | Option A — BRAT (recommended) | 73 | 94 | 方式 A —— BRAT（推荐） |
| 7 | h3 | 82 | 103 | Option B — Manual install | 82 | 103 | 方式 B —— 手动安装 |
| 8 | h3 | 91 | 112 | Option C — From source | 91 | 112 | 方式 C —— 从源码构建 |
| 9 | h3 | 104 | 133 | Community Plugins | 104 | 133 | 社区插件市场 |
| 10 | h2 | 108 | 137 | Quick start | 108 | 137 | 快速开始 |
| 11 | h2 | 117 | 146 | Usage | 117 | 146 | 使用 |
| 12 | h3 | 119 | 148 | Layout and sessions | 119 | 148 | 布局与会话 |
| 13 | h3 | 129 | 158 | Context from your notes | 129 | 158 | 笔记上下文 |
| 14 | h3 | 136 | 165 | Agents, models, and permissions | 136 | 165 | Agent、模型与权限 |
| 15 | h3 | 143 | 172 | Streaming, approvals, and replies | 143 | 172 | 流式、审批与回复 |
| 16 | h3 | 152 | 181 | History and drafts | 152 | 181 | 历史与草稿 |
| 17 | h2 | 159 | 188 | Configuration | 159 | 188 | 配置 |
| 18 | h3 | 176 | 205 | Remote T3 Code (experimental) | 176 | 205 | 远程 T3 Code（实验性） |
| 19 | h2 | 185 | 214 | Privacy & security | 185 | 214 | 隐私与安全 |
| 20 | h2 | 203 | 232 | Troubleshooting | 203 | 232 | 常见问题 |
| 21 | h2 | 213 | 244 | Development | 213 | 244 | 开发 |
| 22 | h2 | 227 | 258 | Roadmap | 227 | 258 | 路线图 |
| 23 | h2 | 232 | 263 | Contributing | 232 | 263 | 贡献 |
| 24 | h2 | 236 | 267 | License | 236 | 267 | 许可证 |

- **表格块** [亲自验证]：Configuration L163–174 = 表头 + 分隔 + **10 数据行**（EN/ZH 相同）；Troubleshooting L205–211 = 表头 + 分隔 + **5 数据行**（EN/ZH 相同）；无其他表格。改后：Configuration L192–203（10 行）；Troubleshooting L234–242（表头 + 分隔 + **7 数据行**）。
- **相对链接与目标（EN/ZH 行号相同）** [亲自验证]：图片 L3 `docs/images/logo.svg`；L23 `docs/images/hero-dark.svg`；L24 `docs/images/hero-light.svg`；L56 `docs/images/sidebar-illustration-dark.svg`；L57 `docs/images/sidebar-illustration-light.svg`；L197 `docs/images/architecture-dark.svg`；L198 `docs/images/architecture-light.svg`。链接 L12 `LICENSE`；L102 `scripts/deploy-obsidian.ps1`、`scripts/rollback-obsidian.ps1`；L201 `docs/ARCHITECTURE.md`；L225 `docs/PRD.md`、`docs/ARCHITECTURE.md`、`docs/STATUS.md`、`docs/TESTING.md`、`docs/WORKFLOW.md`；L234 `CONTRIBUTING.md`；L238 `LICENSE`；跨语言 EN L18 `README.zh-CN.md` / ZH L18 `README.md`。其余链接（L9、L11–L15、L84）为绝对 https URL。
- **锚点与可达性** [亲自验证]：EN L16 `#requirements`、L18 `#quick-start` `#installation` `#usage` `#configuration` `#privacy--security` `#troubleshooting`；ZH L16 `#系统要求`、L18 `#快速开始` `#安装` `#使用` `#配置` `#隐私与安全` `#常见问题` —— 均只对应现有 `##` 标题，正文无 TOC；本轮不改名/不增删任何 `##`，新增为 `###`，**顶部导航无需改动**。目标仅 `SECURITY.md` 在基线缺失 → §3(f) 依赖 `r6-impl-contributing-security` 同批新增。新 `###` 的 GitHub slug 未实测（EN 预期 `before-you-start-t3-code-self-check`、ZH 预期 `开始之前t3-code-自检`）[推测]，故草案不新增指向该小节的页内锚点。

## 2. 精确插入点（基线行号；改后行号见 §1）

| 项 | 基线行 | 前 | 后 | 动作与改后位置 |
| --- | --- | --- | --- | --- |
| (a) 自检小节 | 在 L68 空行后插入（L67 之后、L69 之前） | L62 `## Requirements`，末条 L67 | L69 `## Installation` | 插入 20 行内容 + 1 空行 = 21 行；改后 L69–89（标题 L69，末段 L88，空行 L89），`## Installation` → L90 |
| (b) Requirements 条目 | 替换 L65、L66（L64、L67 不动） | L64 Obsidian 条目 | L68 空行 | 仍是 4 条，每条单行；改后行号不变 |
| (c) Quick start 步骤 1 | 替换 L110 | L108 `## Quick start`、L109 空 | L111 步骤 2 | 1 行换 1 行；改后 L139 |
| (d) Option C 脚本段 | 替换 L102（整段） | L100 复制句、L101 空 | L103 空、L104 `### Community Plugins` | 1 行 → 9 行（段落 + 空 + ```` ```powershell ```` 3 条命令 + 围栏 + 空 + 说明段）；改后 L123–131 |
| (e) 排障表 | 替换 L207、L208；在 L208 后插 2 行 | L205 表头、L206 分隔 | 原 L209 配对码行（后移 L240） | 改后 L234–242：L236 无服务、L237 协议、L238 无 Agent/模型（新）、L239 缺 `t3`（新）、L240 配对码、L241 发送禁用、L242 目录解析；`3425` 仅在两文件 L207 [亲自验证：`grep -n 3425 README*.md`] |
| (f) Contributing | 替换 L234 | L232 `## Contributing`、L233 空 | L235 空、L236 `## License` | 1 行换 1 行；改后 L265 |

行数变化：+21（a）+8（d）+2（e）= **269 逻辑行**（EN/ZH 同；25 标题 = h1×1 + h2×13 + h3×11；表格数据行 10 + 7）[推测，行数模拟]。注：兄弟报告 26 建议新行追加到表尾（原 L211 之后）；本图按主题分组插在 L208 后，两者均得 7 数据行，仅行序不同，EN/ZH 必须一致。

## 3. 文案草案（逐字采用即保持对称；事实仅出自 plan L20-39 与 `08-upstream-t3code.md:8-12`）

### (a) 新小节（插入 L68 后；EN/ZH 各 20 行内容 + 末尾 1 空行；`powershell` 代码块须与 plan L33-36 逐字节一致）

EN：
````markdown
### Before you start: T3 Code self-check

T3-Codian is a client for T3 Code. For the default local setup, confirm the following before installing the plugin:

- [ ] **T3 Code is installed and running.** Start the desktop app, or run `t3` (starts the server and opens the web app) or `t3 serve` (starts the server without opening the browser).
- [ ] **Orchestration Protocol v2 is declared.** Run `t3 --version`, then run the PowerShell snippet below: `orchestrationProtocolVersion` must be `2`. The v0.1.17 stable release and v0.1.18 nightly builds declare protocol 2; if yours is older, run `t3 update` (CLI) or install a newer build from [t3.codes/download](https://t3.codes/download).
- [ ] **An agent is signed in.** Sign in through T3 Code **Settings → Providers** (or the Welcome page), or from a terminal with `claude auth login` (Claude Code) or `codex login` (Codex CLI). The agent and its models should appear in the sidebar pickers.
- [ ] **The `t3` command is available** (local mode). On Windows the plugin looks for `%USERPROFILE%\.t3\bin\t3.cmd`. The desktop app includes `t3` and sets it up on first launch under **Settings → About → t3 command**, where you can add it to `PATH`.
- [ ] **A project is registered in T3 Code**: your vault, or a separate code directory. If it overlaps the vault, keep the high-risk toggle off so sessions stay approval-required.

In Windows PowerShell, check the running server:

```powershell
$t3Home = if ($env:T3CODE_HOME) { $env:T3CODE_HOME } else { Join-Path $env:USERPROFILE '.t3' }
$runtime = Get-Content (Join-Path $t3Home 'userdata\server-runtime.json') -Raw | ConvertFrom-Json
Invoke-RestMethod "$($runtime.origin)/.well-known/t3/environment" |
  Select-Object serverVersion, orchestrationProtocolVersion
```

The output must show `orchestrationProtocolVersion` = `2`. On macOS/Linux, read `origin` from `~/.t3/userdata/server-runtime.json` (or `$T3CODE_HOME/userdata/server-runtime.json`) and request `<origin>/.well-known/t3/environment`; `t3 status --json` reports the `service`, `connect`, and `lan` fields but does not test the connection. Some dev setups use `userdata/dev/server-runtime.json`. To update the CLI, run `t3 update`.
````

ZH：
````markdown
### 开始之前：T3 Code 自检

T3-Codian 是 T3 Code 的客户端。默认本机模式下，安装插件前请确认以下各项：

- [ ] **T3 Code 已安装并正在运行。** 启动桌面端，或在终端运行 `t3`（启动服务并打开 Web 应用）或 `t3 serve`（启动服务但不打开浏览器）。
- [ ] **服务端已声明 Orchestration Protocol v2。** 运行 `t3 --version`，再执行下方 PowerShell 自检脚本：`orchestrationProtocolVersion` 必须为 `2`。v0.1.17 稳定版与 v0.1.18 nightly 均声明协议 2；版本较旧时请运行 `t3 update`（更新 CLI），或从 [t3.codes/download](https://t3.codes/download) 安装更新的版本。
- [ ] **已登录至少一个 Agent。** 在 T3 Code 的 **Settings → Providers**（或 Welcome 页）登录，或在终端执行 `claude auth login`（Claude Code）或 `codex login`（Codex CLI）；侧栏的 Agent / 模型选择器应能看到该 Agent 及其模型。
- [ ] **`t3` 命令可用**（本机模式）。Windows 上插件会查找 `%USERPROFILE%\.t3\bin\t3.cmd`。T3 Code 桌面端内置 `t3`，首次启动时在 **Settings → About → t3 command** 中完成设置，可在此将其加入 `PATH`。
- [ ] **已在 T3 Code 中登记项目**：当前知识库，或独立的代码目录；若项目与 Vault 重叠，请保持高风险开关关闭，让会话维持「需要审批（approval-required）」。

在 Windows PowerShell 中检查运行中的服务：

```powershell
$t3Home = if ($env:T3CODE_HOME) { $env:T3CODE_HOME } else { Join-Path $env:USERPROFILE '.t3' }
$runtime = Get-Content (Join-Path $t3Home 'userdata\server-runtime.json') -Raw | ConvertFrom-Json
Invoke-RestMethod "$($runtime.origin)/.well-known/t3/environment" |
  Select-Object serverVersion, orchestrationProtocolVersion
```

输出中 `orchestrationProtocolVersion` 应为 `2`。macOS / Linux 请从 `~/.t3/userdata/server-runtime.json`（或 `$T3CODE_HOME/userdata/server-runtime.json`）读取 `origin`，再请求 `<origin>/.well-known/t3/environment`；`t3 status --json` 可查看 `service`、`connect`、`lan` 字段，但不会测试连接。部分开发环境使用 `userdata/dev/server-runtime.json`。更新 CLI 请运行 `t3 update`。
````

注：「declare protocol 2」仅指上游常量 `ORCHESTRATION_PROTOCOL_VERSION = 2`（源码确认；v0.1.17 未运行实测，本插件仅在 0.1.18-nightly.20261219.6491 实测，见兄弟报告 23），不承诺最低版本；「does not test the connection」来自 27 §2 的 `--help` 实测。27 另推荐带 `try/catch` 的守卫版片段，本稿按协调者要求保留 plan 逐字节最小片段以降低静态契约测试风险；若改用守卫版须 EN/ZH 同步并调整测试断言。

### (b) Requirements 条目（替换 L65–66；L64、L67 原样保留；仍为 4 条）

EN（L65–66）：
- **T3 Code with Orchestration Protocol v2**, running locally, or an explicit HTTPS remote server that you pair with a one-time code (for example `t3 pair --tailscale` over Tailscale Serve). Install the desktop app from [t3.codes/download](https://t3.codes/download) (macOS, Windows, Linux), a package manager (`brew install --cask t3-code`; `winget install T3Tools.T3Code`; `scoop install extras/t3code` after `scoop bucket add extras`; `.deb` from [T3 Code Releases](https://github.com/pingdotgg/t3code/releases); `yay -S t3code-bin`; Nix), or the `t3` CLI (`curl -fsSL https://t3.codes/install.sh | sh` on macOS/Linux; `irm https://t3.codes/install.ps1 | iex` in Windows PowerShell; or `npx t3@latest` without installing). The desktop app includes `t3` (**Settings → About → t3 command**); more channels and details are in the [upstream install docs](https://github.com/pingdotgg/t3code/blob/main/docs/user/install.md). The v0.1.17 stable release and v0.1.18 nightly builds declare protocol 2. This plugin is a client; it does not start or bundle a T3 server.
- **An agent signed in to T3 Code**, such as Codex, Claude Agent, or Antigravity — sign in through T3 Code **Settings → Providers** (or the Welcome page), or from a terminal with `claude auth login` (Claude Code) or `codex login` (Codex CLI).

ZH（L65–66）：
- **T3 Code（Orchestration Protocol v2）**：在本机运行，或使用显式 HTTPS 远程服务并通过一次性配对码授权（例如在主机上执行 `t3 pair --tailscale` 走 Tailscale Serve）。可从 [t3.codes/download](https://t3.codes/download) 下载桌面端（macOS / Windows / Linux），或用包管理器安装（`brew install --cask t3-code`；`winget install T3Tools.T3Code`；`scoop install extras/t3code`（先执行 `scoop bucket add extras`）；[T3 Code Releases](https://github.com/pingdotgg/t3code/releases) 的 `.deb`；`yay -S t3code-bin`；Nix 等，详见[上游安装文档](https://github.com/pingdotgg/t3code/blob/main/docs/user/install.md)）。也可以安装 `t3` CLI：macOS / Linux 执行 `curl -fsSL https://t3.codes/install.sh | sh`，Windows PowerShell 执行 `irm https://t3.codes/install.ps1 | iex`，或用 `npx t3@latest` 免安装试用；桌面端同样内置 `t3`（**Settings → About → t3 command**）。v0.1.17 稳定版与 v0.1.18 nightly 均声明协议 2。插件只是客户端，不会启动或内置 T3 Server。
- **已在 T3 Code 中登录一个 Agent**，例如 Codex、Claude Agent 或 Antigravity —— 可在 T3 Code 的 **Settings → Providers**（或 Welcome 页）登录，或在终端执行 `claude auth login`（Claude Code）或 `codex login`（Codex CLI）。

### (c) Quick start 步骤 1（替换 L110）

- EN：`1. **Start T3 Code** on the same computer and sign in to at least one agent (open the desktop app, or run `t3` / `t3 serve`; if T3 Code is not set up yet, complete the self-check above first).`
- ZH：`1. **启动 T3 Code**：在同一台电脑上打开桌面端，或运行 `t3` / `t3 serve`，并至少登录一个 Agent（如果尚未准备好 T3 Code，请先完成上方的自检）。`

### (d) Option C 部署脚本段（替换 L102；EN/ZH 各 9 行；中间代码块两语言逐字相同）

EN 第一段：
On Windows you can use [scripts/deploy-obsidian.ps1](scripts/deploy-obsidian.ps1) (`-DryRun` supported, backs up existing plugin files and verifies SHA-256) and [scripts/rollback-obsidian.ps1](scripts/rollback-obsidian.ps1) to roll back. The scripts have no default vault: `-VaultPath` is required, so point it at a test vault unless you really intend to update your real vault. From the repository root:

ZH 第一段：
Windows 用户可使用 [scripts/deploy-obsidian.ps1](scripts/deploy-obsidian.ps1)（支持 `-DryRun`、备份既有插件文件并做 SHA-256 校验）与 [scripts/rollback-obsidian.ps1](scripts/rollback-obsidian.ps1) 回滚。脚本没有默认 Vault：必须显式传入 `-VaultPath`，除非你确实要更新真实 Vault，否则请指向测试库。在仓库根目录执行：

两语言共用代码块：
```powershell
pwsh -NoProfile -File scripts/deploy-obsidian.ps1 -VaultPath 'C:\path\to\test-vault' -DryRun
pwsh -NoProfile -File scripts/deploy-obsidian.ps1 -VaultPath 'C:\path\to\test-vault'
pwsh -NoProfile -File scripts/rollback-obsidian.ps1 -VaultPath 'C:\path\to\test-vault' -Latest
```

EN 第二段：Both scripts work in Windows PowerShell 5.1 and PowerShell 7 (`pwsh`); use `powershell` instead of `pwsh` on Windows PowerShell 5.1. If an earlier local install still lives in `.obsidian/plugins/t3-codian` (the former plugin ID), the script refuses to deploy until you pass `-MigrateLegacy`, which backs up the old folder outside the vault, copies its `data.json` into the new folder, and removes the old one.

ZH 第二段：两个脚本兼容 Windows PowerShell 5.1 与 PowerShell 7（`pwsh`）；在 Windows PowerShell 5.1 中请把 `pwsh` 换成 `powershell`。如果旧版本地安装仍在 `.obsidian/plugins/t3-codian`（旧插件 ID），脚本会拒绝部署，需显式加 `-MigrateLegacy`：先将旧目录备份到 Vault 之外，再把其中的 `data.json` 复制到新目录并移除旧目录。

注：示例沿用 24 §二.4 的建议（`pwsh -NoProfile -File`、`-VaultPath 'C:\path\to\test-vault'`、两语言代码块一致），满足 24 T12 的 `test-vault` 契约；「backs up existing plugin files」修正 26 P0-1 指出的「backs up `data.json`」不准确。须与 `r6-impl-scripts` 最终参数复核。

### (e) Troubleshooting 行（更新 L207–208；在 L208 后插两新行；EN/ZH 各 4 行、各含首尾 `|`；第 4 行代码 span 内 `\|` 为 GFM 表格必需的转义）

EN（依次为 L207、L208、新 L209、新 L210）：
```text
| **No service found / automatic CLI fallback** | Confirm T3 Code is installed and running (open the desktop app, or run `t3` / `t3 serve`), then run the self-check above. If the server listens on a custom port, set **T3 服务地址** (for example `http://127.0.0.1:<port>`) and save. Then click **Retry** in the banner. |
| **"Orchestration protocol v2 is not supported"** | The T3 Code server is too old. Upgrade the CLI with `t3 update`, or install a newer desktop app from [t3.codes/download](https://t3.codes/download) — the v0.1.17 stable release and v0.1.18 nightly builds declare protocol 2 (`orchestrationProtocolVersion === 2`) — then re-run the self-check above. |
| **No agents or models available** | T3 Code has no signed-in agent. Sign in through T3 Code **Settings → Providers** (or the Welcome page), or run `claude auth login` (Claude Code) or `codex login` (Codex CLI) in a terminal, then reopen the chat panel or reload Obsidian. If the provider or model saved in the plugin settings does not exist on this server, pick one that does, or update **默认 Provider 实例 ID** / **默认模型** and click **保存设置**. |
| **`t3` command not found** | The plugin looks for `t3` on `PATH` or at the configured **T3 CLI 路径** (Windows defaults to `%USERPROFILE%\.t3\bin\t3.cmd`). The T3 Code desktop app includes `t3`: open **Settings → About → t3 command** and add it to `PATH`. To install the CLI, run `irm https://t3.codes/install.ps1 \| iex` in Windows PowerShell or `curl -fsSL https://t3.codes/install.sh \| sh` on macOS/Linux. |
```

ZH（同上四行）：
```text
| **未发现服务 / 自动进入 CLI 降级** | 确认 T3 Code 已安装并正在运行（打开桌面端，或运行 `t3` / `t3 serve`），再执行上方自检。若监听自定义端口，请填写 **T3 服务地址**（例如 `http://127.0.0.1:<port>`）并保存，然后点击横幅「重试」。 |
| **提示不支持 Orchestration Protocol v2** | T3 Code 服务版本过旧。请运行 `t3 update` 升级 CLI，或从 [t3.codes/download](https://t3.codes/download) 安装更新的桌面端 —— v0.1.17 稳定版与 v0.1.18 nightly 均声明协议 2（`orchestrationProtocolVersion === 2`），然后重新执行上方自检。 |
| **没有可用的 Agent 或模型** | T3 Code 尚未登录 Agent。请在 T3 Code 的 **Settings → Providers**（或 Welcome 页）登录，或在终端执行 `claude auth login`（Claude Code）或 `codex login`（Codex CLI），然后重新打开聊天面板或重载 Obsidian。若插件设置中保存的 Provider 或模型在当前服务上不存在，请改选可用的选项，或修改 **默认 Provider 实例 ID** / **默认模型** 后点击 **保存设置**。 |
| **找不到 `t3` 命令** | 插件会从 `PATH` 或设置中的 **T3 CLI 路径**（Windows 默认 `%USERPROFILE%\.t3\bin\t3.cmd`）查找 `t3`。T3 Code 桌面端内置 `t3`：打开 **Settings → About → t3 command** 将其加入 `PATH`。如需安装 CLI，Windows PowerShell 执行 `irm https://t3.codes/install.ps1 \| iex`，macOS / Linux 执行 `curl -fsSL https://t3.codes/install.sh \| sh`。 |
```

原 L209–211 三行（配对码、发送禁用、目录解析）原样保留并后移为 L240–242。

### (f) Contributing（替换 L234；1 行）

- EN：`Issues and focused pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR. Every PR must include real typecheck, lint, lint:obsidian, test:coverage, and build output — see the pull request template. Please report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in a public issue.`
- ZH：`欢迎 Issue 与聚焦的 Pull Request。提交 PR 前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。每个 PR 必须附上真实的 typecheck、lint、lint:obsidian、test:coverage 与 build 输出，参见 PR 模板。安全漏洞请按 [SECURITY.md](SECURITY.md) 私下报告，不要公开发 Issue。`

注：五门禁口径对齐 25/26 与 plan AC#4/#5；不声称 GitHub 私密漏洞报告已启用（实际 `enabled:false`）；`SECURITY.md` 须同批创建。

## 4. 关键结论（Key takeaways）

- 两 README 基线完全对称（238 行、24 标题、2 表格、相对链接行号一致）；方案不改任何 `##`，仅新增 1 个 `###`，顶部导航/锚点零影响。
- 按草案逐字实施后两文件同为 269 逻辑行、25 标题（h2×13 + h3×11）、排障表 7 数据行；行号映射可直接交 `r6-impl-readme-en` / `r6-impl-readme-zh`。
- 排障第 4 行代码 span 内必须写 `\|` 转义（沿用现有 L173 约定）；Requirements 条目（表格外）保留原始 `|` 命令文本；Option C 两语言代码块逐字相同且含 `test-vault`。
- 唯一新增相对链接 `SECURITY.md` 在基线不存在，须与贡献面改动同批提交；兄弟报告 23/26 指出实际 UI 报错为中文原文（非排障表英文引号文案）；本稿未改写现有症状列标题，是否改写见 §6 第 5 项。
- 未采纳兄弟报告 26 的范围外建议（L115 后加 First-run checklist、L166–169 配置表修正、N3/N4 行、Development 补 `lint:obsidian`）；主循环若采纳须同步调整标题/表格行数。

## 5. 候选任务（7 项评分，1–5）

| 任务 | V | S | E | F | Dev | Maint | Risk | 理由 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| DOC-R6-1 按本图实施 README 英中 6 处同步修改（BL-003/BL-005 子项） | 5 | 4 | 5 | 5 | 1 | 1 | 1 | 证据齐全、纯文档、直接消除首次使用摩擦且不触碰包体。 |
| DOC-R6-2 清理 `docs/ARCHITECTURE.md:61,160`、`docs/PRD.md:60,152` 的 `3425` 过时示例（本轮范围外） | 3 | 2 | 4 | 3 | 1 | 1 | 1 | 与已实测「3425 非 T3」矛盾但属内部文档，低风险可后续处理。 |

## 6. 待验证问题

1. `SECURITY.md` 基线缺失；实施时须确认 `r6-impl-contributing-security` 已创建且链接大小写一致。
2. 新 `###` 的 GitHub 锚点 slug 未实测（离线、未装 `github-slugger`）；草案未引用该锚点。若测试校验 TOC 锚点，应按标题动态计算。
3. 自检片段：plan 最小片段与 27 的守卫版（`try/catch`、单行报错）存在取舍；若测试要求守卫版或 `@(...Properties).Count`，须 EN/ZH 同步替换并更新本图行数。
4. `-VaultPath` / `-Latest` / `-DryRun` 示例须与 `r6-impl-scripts` 最终脚本行为复核；`t3` 桌面 UI 文案（About/Providers/Welcome）与 `t3 update` 行为为 `[文档描述]`，未在 GUI 点击验证。
5. 兄弟报告 23/26 指出排障表症状列引用的英文报错并非插件实际中文 UI 文案（如 `本地 T3 Code 服务不支持 Orchestrator 协议 v2。`），且 26 建议补 N3/N4 行与 First-run checklist；是否扩范围由主循环决定。
6. `docs/ARCHITECTURE.md` 与 `docs/PRD.md` 仍有 4 处 `3425`（本轮范围外）；远程模式用户只需在主机侧满足自检项，草案以「默认本机模式」「（local mode）」限定。
