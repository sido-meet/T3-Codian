# 26 — 迭代 6 README / README.zh-CN 上手声明审计

- 日期：2026-12-20 · 审计者：`r6-readme-claims-auditor`（只读） · 分支：`feat/autonomous-dev`
- 范围：为 Round 6（BL-002 / BL-003 / BL-005）核对两版 README 的上手、安装、配置、排障、隐私与贡献声明；未改 README/源码/测试，未触碰真实 Vault。
- 基线：`README.md` 与 `README.zh-CN.md` 均为 **238 行**（`wc -l`），`##`/`###` 标题与表格行完全对称；下文行号对英中相同。证据标签：`[亲自验证]` / `[源码确认]` / `[文档描述]` / `[推测]`。
- 来源：上游安装/登录渠道取自计划 `docs/superpowers/plans/2026-12-20-r6-onboarding-deploy-guard.md:22-28`（2026-12-20 经 `gh api` 读取上游文档；`https://t3.codes/download`、`https://github.com/pingdotgg/t3code/blob/main/docs/user/install.md`，`[文档描述]`）；本报告 2026-12-20 复核 `t3 --version`、`t3 status --json`、`server-runtime.json`、`/.well-known/t3/environment`、`gh api` community-plugins 与漏洞报告设置（`[亲自验证]`）。

## 1. 已验证为真（保留，Wave B 不要误改）

| 现有声明 | 证据 | 标签 |
| --- | --- | --- |
| 尚未上架 Community Plugins（L71、L106） | 2026-12-20 `gh api repos/obsidianmd/obsidian-releases/contents/community-plugins.json` 无 `t-three-codian`；research 20 §2 | `[亲自验证]` |
| 命令 `打开聊天面板`（L113）、`搜索会话历史`（L127）、`搜索并插入历史回复到当前笔记`（L154）、Ribbon 图标 | `src/main.ts:163-184`（L166/L171/L176） | `[源码确认]` |
| “plugin UI is currently in Chinese”（L161）与 `保存设置` 按钮（L161） | `src/settings-tab.ts:24-136`、`src/main.ts:163-184`、`src/ui/sidebar-model.ts:393-460` 全中文硬编码；`settings-tab.ts:63` | `[源码确认]` |
| RPC 优先 + CLI 降级；远程仅 HTTPS + 配对 + 仅 RPC；本机回环白名单 | `src/t3/backend-manager.ts:192-251`、`src/t3/remote.ts:20-39`、`src/t3/auth.ts:199-201`、`src/settings-tab.ts:65-68` | `[源码确认]` |
| 配对支持 12 位码 / `https://…/pair#token=…` / `t3code://pair?pairingUrl=…`；仅内存；远程约 30 天 | `src/t3/remote.ts:92-137`、`src/t3/auth.ts:255-305`、research 22 §3-§4（实测 12 位码、`expires_in=2591999`） | `[源码确认]` / `[亲自验证]` |
| 远程示例 `t3 pair --tailscale --scope …`、`t3 auth session list/revoke`（L178-183） | research 22 §3；`src/t3/auth.ts:213-215,329-331` | `[亲自验证]` / `[源码确认]` |
| 协议 v2 硬门槛（本地/远程）；v0.1.17 稳定版与 v0.1.18 nightly 契约=2 | `src/t3/discovery.ts:286-296`；计划 L28；本机 `0.1.18-nightly.20261219.6491` 环境端点返回 2 | `[源码确认]` / `[亲自验证]` |
| 配对 URL 保存 HTTPS origin 并切 RPC；CLI-only 拒普通码、允许远程 URL | `src/main.ts:208-227`、`src/settings-tab.ts:105-116`、`src/ui/ObsidianT3CodeView.ts:527-562` | `[源码确认]` |
| Node.js 22 仅源码构建（L67） | `.github/workflows/ci.yml:33` 与 `release.yml:20` 均为 `node-version: 22`；`package.json` 无 `engines` 字段 | `[源码确认]` |
| 重叠 Vault 非审批阻止、CLI 重叠新会话阻止（L170、L190、L210） | `src/t3/backend-manager.ts:342-358`、`src/ui/sidebar-model.ts:429-435`、`src/ui/ObsidianT3CodeView.ts:4613-4627` | `[源码确认]` |

## 2. 发现与修改建议（按优先级）

### P0-1 — L102 Option C 部署段（EN/ZH 同步重写）`[源码确认]` + 计划 L9
- 现状问题：只写 `-DryRun` supported，未说明 `-VaultPath` 将变为**必填**；未给 `-DryRun` 先行示例；未警告测试库 vs 真实 Vault；回滚脚本参数未提；"backs up `data.json`" 不准确——脚本实际备份目标插件目录全部既有文件并生成 manifest、前后 SHA-256 校验、保留 `data.json` 不动（`scripts/deploy-obsidian.ps1:60-66,95-126,161-180`）；当前两脚本仍硬编码维护者 Vault 路径（`deploy-obsidian.ps1:3`、`rollback-obsidian.ps1:3`），Wave B `r6-impl-scripts` 将移除默认并拒绝空 `-VaultPath`（计划 L9）。
- 必须包含：`-VaultPath <path-to-vault>` 必填；先跑 `-DryRun`（零写入并打印目标插件目录）；除非确需更新真实 Vault，否则使用专用测试库；回滚同样需 `-VaultPath`。建议示例：
  ```powershell
  .\scripts\deploy-obsidian.ps1 -VaultPath "<path-to-test-vault>" -DryRun
  .\scripts\deploy-obsidian.ps1 -VaultPath "<path-to-test-vault>"
  .\scripts\rollback-obsidian.ps1 -VaultPath "<path-to-test-vault>" -Latest -DryRun
  ```
- 保留 `-MigrateLegacy` 机制说明（旧 ID `t3-codian` → 新 ID 迁移）；真实部署例只在用户明确要更新真实 Vault 时给出。不要在 README 出现任何个人绝对路径。

### P0-2 — L207（EN/ZH）`3425` 示例错误 + “No service found” 行重写 `[亲自验证]` / `[源码确认]`
- 3425 不是 T3：dev 机实测 `/ .well-known/t3/environment` 返回 404/非 T3（research 15:18）；本机真实端口应从 `server-runtime.json` 的 `origin` 字段或 T3 Code 应用读取（计划 L30；`src/t3/discovery.ts:234-262`）。把 `http://127.0.0.1:3425` 改为 `http://127.0.0.1:<port>`；不要写死任何具体端口（含 3773）。设置页占位符只是示例（`src/settings-tab.ts:36-37`）。
- 实际链路：读不到运行文件 → `未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。`，pid 失效 → `本机 T3 Code 服务进程未运行（server-runtime.json 已过期）。`（`discovery.ts:244,253`）；随后尝试 CLI 降级，仍失败 → 错误横幅显示 `${rpcReason} CLI 降级同样不可用：${cliReason}`（`backend-manager.ts:244-249`）；降级成功 → 警告横幅 `CLI 降级模式：<原因>` + `重试` 按钮（`sidebar-model.ts:453-458`、`ObsidianT3CodeView.ts:775-776`）。
- 行文建议：确认 T3 Code 已安装并启动（见 Before you start）；`t3 status --json` 查看 `service`（`supported/installed/installedVersion/otherBaseDir`）、`connect`（`enabled/revoked`）、`lan`（`enabled/inheritedDefault/hostOverride`）`[亲自验证]`；非默认端口则填 **T3 服务地址** 回环 URL，保存后点 `重试`；若仍降级再查 `t3` CLI（见新行 N2）。注意：本机实测桌面托管服务运行时 `service.installed` 仍为 `false`，不能用它判断“服务没有运行”`[亲自验证]`。

### P1-3 — L62-67 Requirements 补全 + 在 L67 后插入自检小节 `[源码确认]` / `[文档描述]`
- L65：保留 `Orchestration Protocol v2` 名称，但写清：本地 T3 Code 暴露 v2 时走 RPC；本地服务或协议不可用时自动降级到 `t3` CLI（`backend-manager.ts:213-225`）；远程 HTTPS 服务为 RPC-only，必须配对且同样要求 v2（`auth.ts:199-201`、`discovery.ts:293-295`）。本插件不自启/不内置 T3 Server。
- L66：给出 Agent 登录方式：`claude auth login`（Claude Code）、`codex login`（Codex CLI），或 T3 Code **Settings → Providers**（或 Welcome 页）启用登录（计划 L26，`[文档描述]`）。
- L67：保留 Node.js 22；可补充“CI 与 release 构建使用 Node.js 22”（无 `engines` 强制，勿写成强制校验）。
- 插入位置：紧接 Requirements 之后、`## Installation`（L69）之前；标题：EN `### Before you start: T3 Code self-check`，ZH `### 开始之前：T3 Code 自检`（L67 之后）。
- 小节内容（英中同构）：(a) 安装渠道：桌面端 `https://t3.codes/download`（Windows/macOS/Linux）；macOS `brew install --cask t3-code`；Windows `winget install T3Tools.T3Code`，或 `scoop bucket add extras` 后 `scoop install extras/t3code`；Debian/Ubuntu 用 Releases `.deb`，Arch `yay -S t3code-bin`，Nix `nix profile add github:NixOS/nixpkgs/nixos-unstable#t3code`；CLI：macOS/Linux `curl -fsSL https://t3.codes/install.sh | sh`，Windows PowerShell `irm https://t3.codes/install.ps1 | iex`，免安装尝试 `npx t3@latest`；完整说明链接上游 `docs/user/install.md`（计划 L22-27，`[文档描述]`）。(b) 启动：桌面应用或 `t3`（启动服务并打开 Web 应用）、`t3 serve`（不打开浏览器）、`t3 up`/`t3 service install`（远程/后台服务，计划 L24）。(c) 登录 Agent：见上。(d) `t3` 命令：桌面端内置并在首次启动设置；**Settings → About → t3 command** 可 Add to PATH；插件侧可设 **T3 CLI 路径**（Windows 默认 `%USERPROFILE%\.t3\bin\t3.cmd`，`settings.ts:21`）；检查 `t3 --version`。(e) 协议/服务自检：`t3 status --json`；PowerShell 片段（计划 L32-37 已实测）：读取 `<T3CODE_HOME>\userdata\server-runtime.json`（`T3CODE_HOME` 默认 `~/.t3` / `%USERPROFILE%\.t3`，绝对路径环境变量优先；回退 `userdata/dev/server-runtime.json`，`discovery.ts:198-245`），`Invoke-RestMethod "$($runtime.origin)/.well-known/t3/environment" | Select-Object serverVersion, orchestrationProtocolVersion`，预期 `orchestrationProtocolVersion` 为 `2`；已核实的版本线为 `0.1.17`（稳定）与 `0.1.18-nightly`（计划 L28）。

### P1-4 — L108-115 Quick start 步骤 1-2 + 在 L115 后插入安装后自检清单 `[源码确认]`
- L110 步骤 1、L111 步骤 2 应链接到上面的自检小节，并点明前提：T3 Code 已运行、至少一个 Agent 已登录、Vault（或独立目录）已在 T3 Code 登记为项目。高风险开关保持关闭（重叠时锁定 `approval-required`）。
- 实际情况（文档须如实描述，不要暗示插件会先校验这些前提）：
  - 无 T3 Code/无 CLI：RPC 失败后进入降级尝试；全失败时错误横幅 + `重试`；CLI 启动器找不到 → `无法运行 T3 CLI，请检查插件设置中的 CLI 路径。`（`cli.ts:65`）；CLI 非零退出 → `T3 CLI 请求失败。请确认 T3 Code 正在运行、项目已注册，再在 T3 Code 中核对任务状态。`（`cli.ts:70`）。
  - 没有登记项目：RPC 仍可连接并显示就绪/空会话列表；发送时才报 `未匹配到已注册的 T3 项目，请在设置中填写项目 ID 或先在 T3 Code 中添加该项目目录。`（`rpc-backend.ts:1024-1028`）；CLI 模式/降级下空或非法项目 ID 会令 `check()` 失败并显示 `请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。`（`ObsidianT3CodeView.ts:2940-2947,2964-2970`）。
  - 没有已登录 Agent/模型：设置默认 `provider=codex`、`model=gpt-6-astra`（`settings.ts:29-30`），新标签初始选择即这两项；实时目录为空时 `getModelGroups()` 回退到配置默认值（`ObsidianT3CodeView.ts:379-384`），不会先阻止发送（新线程直接带 `tab.selection`，`:4198-4203`）。用量弹层提示 `尚未发现可用 Provider；请先在 T3 Code 中完成配置并连接。`（`:2656`）；模型选择器在默认模型缺失时显示 `当前模型 … 未在目录中找到，请重新选择。` 与推荐模型按钮（`:2453-2464`）；Provider 能力弹层提示 `当前 provider 能力未知：T3 server 未暴露或尚未连接。`（`:1747`）。
- 插入位置：Quick start 列表之后、`## Usage`（L117）之前；标题：EN `### First-run checklist`，ZH `### 安装后自检清单`（L115 之后）。清单建议 4 项：① 无错误/降级横幅（RPC 已连接）；② Agent · Model 选择器出现已登录的 Agent 与可选模型（不是仅有默认 `codex`/`gpt-6-astra`）；③ T3 Code 中已登记项目（发送测试消息不报“未匹配到已注册的 T3 项目”）；④ 冒烟发送一条短消息并在隔离测试库验证写入审批。

### P1-5 — L203-211 排障表：更新 2 行 + 精确引用 + 新增 4 行（EN/ZH 表格行数保持一致）`[源码确认]`
- L208 协议行：实际 UI 文案为 `本地 T3 Code 服务不支持 Orchestrator 协议 v2。`（远程为 `远程 T3 Code 服务不支持 Orchestrator 协议 v2。`，注意源码拼写是 Orchestrator；`discovery.ts:293-295`），不是英文 `"Orchestration protocol v2 is not supported"`。RPC-first 且 CLI 可用时它以 `CLI 降级模式：…` 警告横幅出现，否则为错误横幅。处理：升级 T3 Code（CLI 安装可 `t3 update`，`[文档描述]`；桌面端用原安装渠道更新），重启后用 `t3 --version` 与自检命令确认 `orchestrationProtocolVersion: 2`；不要承诺未验证的最低 semver（已知 `0.1.17` 稳定版 / `0.1.18-nightly` 为 2）。
- L211 项目解析行：实际文案为 `当前目录解析到了其他项目。请核对已登记的项目根目录和项目 ID。`（`cli-backend.ts:145`、`ObsidianT3CodeView.ts:2946`）；英中均改为中文原文 + 英文释义，不要把英文翻译当字面 UI 文本。
- L207 按 P0-2 重写；L209 与代码一致（`settings-tab.ts:113-115`、`backend-manager.ts:261-263`），可补中文原文；L210 与守卫/横幅一致（`backend-manager.ts:342-358`、`sidebar-model.ts:429-435`），保留。
- 新增行建议（写在 L211 之后；表格 2 列，英中同步）：
  1. **N1 无可用 Agent/模型**：现象 `当前模型 … 未在目录中找到` / 用量弹层 `尚未发现可用 Provider；请先在 T3 Code 中完成配置并连接。`；处理：在 T3 Code **Settings → Providers** 登录（或 `claude auth login` / `codex login`），在模型选择器点刷新（若显示）或选推荐模型，或在插件设置修改 **默认 Provider 实例 ID** / **默认模型** 并保存（`settings-tab.ts:54-58`）；CLI 后端使用设置的 provider/model 合成目录（`cli-backend.ts:72-121`），填错会导致 `t3 thread start` 失败。
  2. **N2 `t3` command not found / CLI 降级失败**：现象 `无法运行 T3 CLI，请检查插件设置中的 CLI 路径。` / `T3 CLI 请求失败。请确认 T3 Code 正在运行、项目已注册…`（`cli.ts:65,70,74`）；处理：检查 `t3 --version`；桌面端在 **Settings → About → t3 command** 选择 Add to PATH（计划 L25，`[文档描述]`），或在插件设置填写 **T3 CLI 路径**（Windows 默认 `%USERPROFILE%\.t3\bin\t3.cmd`）；搜索顺序见 `discovery.ts:62-107`；必要时用官方 CLI 安装脚本重装。
  3. **N3 项目未登记**：现象发送时报 `未匹配到已注册的 T3 项目…`（`rpc-backend.ts:1026-1028`）或 `请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。`（`ObsidianT3CodeView.ts:2942,2965`）；处理：在 T3 Code 添加该目录为项目，并让 **T3 项目目录** / **T3 项目 ID** 与已登记项目一致（远程或 CLI 模式必须填项目 ID）。
  4. **N4 Settings 配对前侧栏未打开（可选）**：现象 `请先在右侧栏打开 T3-Codian 面板后再执行配对连接。`（`main.ts:199-205`）；处理：先从 Ribbon/命令打开一次侧栏，再点 `配对连接`（`settings-tab.ts:97-136`）。更佳是在 Remote（L178-183）步骤 2 加一句提示；本行与正文二选一即可。

### P1-6 — L166-169 配置表事实修正 `[源码确认]`
- **L169（事实错误）**：`T3 项目 ID` 写成 “recommended in CLI mode”。实际：仅 RPC 本机模式可留空按目录匹配；**CLI 模式（CLI-only 或 CLI 降级）必须填**——`check()` 对 `backendPreference==='cli'` 强制校验（`ObsidianT3CodeView.ts:2964-2966`），且 `activeMode==='cli'` 时 `validateCliProjectBinding()` 对空/非法 ID 或项目不匹配抛错（`:2940-2947,2969-2970`）；`settings-tab.ts:47` 也写“CLI 降级模式需填写项目 ID”。改为：“本机 RPC 可留空（按目录解析）；远程与 CLI 模式必填；本机 RPC 也建议填写以避免匹配到上层项目。”
- **L166**：除 `<T3CODE_HOME>/userdata/server-runtime.json` 外还有第二候选 `<T3CODE_HOME>/userdata/dev/server-runtime.json`；`T3CODE_HOME` 默认 `~/.t3`（Windows `%USERPROFILE%\.t3`），绝对路径环境变量优先，Windows 还会读取 `.cmd` 启动器内的 `T3CODE_HOME`（`discovery.ts:198-245`）。
- **L167**：默认值非 Windows 为 `t3`，但插件按 `~/.local/bin/t3`、`/usr/local/bin/t3`、`/opt/homebrew/bin/t3`、`PATH` 依次发现；Windows 还查 `%LOCALAPPDATA%\Programs\t3-code-desktop\resources\t3.exe`（`discovery.ts:62-107`；与 L193 隐私披露一致）。至少不要暗示“只从 PATH 找”。
- **L173（可选）**：`CLI-only presets` 实际由 CLI 后端在 CLI-only 与 fallback 都使用（`cli-backend.ts:72-121`）；可写 “CLI backend presets”。

### P2-7 — 隐私/安全、贡献与开发段（依赖 Wave B 产出）`[源码确认]` / `[亲自验证]`
- **Development L215-221**：命令块补 `npm run lint:obsidian`（置于 `lint` 与 `test:coverage` 之间），与 CI 五门禁一致（`.github/workflows/ci.yml:39-48`；计划 L12）。
- **Contributing L234**：把 “real typecheck, lint, test, and build output” 改为五门禁输出（typecheck、lint、`lint:obsidian`、`test:coverage`、build），并链接 [SECURITY.md](SECURITY.md)（将在本轮新建）与英文版 [CONTRIBUTING.md](CONTRIBUTING.md)（计划 L13）。措辞必须如实：仓库当前**未启用** GitHub 私密漏洞报告（2026-12-20 `gh api …/private-vulnerability-reporting` 返回 `{"enabled":false}` `[亲自验证]`；计划 L14/L38）——写“通过维护者 GitHub `@sido-meet` 私下联系，勿公开贴利用细节/真实笔记/令牌/配对码；T3 Code 自身漏洞归上游 `pingdotgg/t3code`”；不要写成“使用 GitHub Private vulnerability reporting”。
- **Privacy & security（L185-194 之后，或并入首段）**：加一句指向 `SECURITY.md` 的安全报告入口（英中同步）；如需修改 L192，注意实际链接：`在 T3 Code 中调整权限 ↗` 仅当线程带有 `https://app.t3.codes/threads/...` 链接时显示并打开该链接；静态 `https://app.t3.codes` 链接文案是 `在 T3 Code 中配置 ↗`（均在点击时打开；`ObsidianT3CodeView.ts:1854-1861,2764-2772`）。
- **zh L161 对称性（可选）**：英文 L161 告知界面当前为中文；zh 可补一句等价说明（如“当前界面与设置项为简体中文”），保持结构一致即可，不新增标题。

## 3. Wave B 行锚点清单（EN = ZH；改后行号会偏移，建议从下往上改）

| 当前行 | 操作 |
| --- | --- |
| L62-67 | 改 Requirements 三条；L67 后插入 `### Before you start: T3 Code self-check` / `### 开始之前：T3 Code 自检` |
| L102 | 重写 Option C 部署段（P0-1）；保留 `-MigrateLegacy` |
| L108-115 | 扩写 Quick start 步骤 1-2；L115 后插入 `### First-run checklist` / `### 安装后自检清单` |
| L161 | 可选：zh 补界面中文说明 |
| L166-169 | 修正 T3 服务地址 / T3 CLI 路径 / T3 项目 ID（P1-6） |
| L185-194 | 加 SECURITY.md 指针；可选精确化 L192 |
| L203-211 | 改 L207、L208、L211；表尾加 N1-N3（N4 可选）；EN/ZH 行数与行序一致 |
| L215-221 | 命令块补 `npm run lint:obsidian` |
| L232-234 | 五门禁输出 + SECURITY.md + 英文 CONTRIBUTING |

## 4. 关键结论（Key takeaways）

- 两版 README 均 238 行且结构对称；“尚未上架”、中文 UI、命令名、RPC/CLI 降级、远程配对、协议 v2 门槛等核心声明已核实为真，不应重写。
- 上手最大缺口是 Requirements 没有 T3 Code 安装/启动、Agent 登录与协议 v2 自检路径；在 L67 后插入 `### Before you start: T3 Code self-check` / `### 开始之前：T3 Code 自检`（并在 L115 后加 `### First-run checklist` / `### 安装后自检清单`）最贴合现有结构。
- 排障表 `3425` 只出现在 L207 且是错误示例；改为 `http://127.0.0.1:<port>` 并从 T3 应用或 `server-runtime.json` 取端口。表内引用的英文错误消息多为翻译而非实际 UI 文案（UI 为中文），应改为源码中文原文 + 释义。
- 额外事实错误：L169 将 CLI 模式的项目 ID 写成“recommended”，实际 CLI 模式/降级强制要求；L102 未说明 `-VaultPath` 必填与测试库警告；Development/Contributing 漏 `lint:obsidian`。
- SECURITY.md 与英文 CONTRIBUTING 落地后，Contributing/Privacy 必须补安全报告入口，且不得声称 GitHub 私密漏洞报告已启用（实际 `enabled:false`）。

## 5. 候选 Backlog（7 项评分；1–5，Priority = V×S×E×F / (D+M+R)）

| ID | 任务 | V | S | E | F | D | M | R | Priority | 理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| R6-FU1 | 文档后续：清理 README 指向的 `docs/ARCHITECTURE.md`/`PRD.md`/`TESTING.md` 中旧 `3425`、旧协议/旧模块描述（research 02 §9-§11,§17） | 3 | 3 | 5 | 4 | 2 | 2 | 1 | 36.0 | R6 修完 README 后这些被链接文档仍是错误来源 |
| R6-FU2 | 设置页配对不再依赖侧栏已打开：`pairWithCode` 无视图时自动打开/在设置页就地完成（`main.ts:199-205`、`settings-tab.ts:97-136`） | 4 | 3 | 5 | 4 | 2 | 1 | 2 | 48.0 | 新用户先到设置配对会直接失败，仅靠文档提示 N4 缓解 |
| R6-FU3 | 默认模型预检：默认 `codex`/`gpt-6-astra` 不在实时目录时首次发送前自动采用推荐模型或明确阻断并给“打开模型选择”入口（`ObsidianT3CodeView.ts:4198-4203`、`settings.ts:29-30`） | 4 | 4 | 4 | 4 | 2 | 2 | 2 | 42.7 | 默认值缺失时当前仍会发送，产生服务端错误；需与 BL-004 去重 |

## 6. 待验证问题

1. `r6-impl-scripts` 落地后的最终参数/报错文案（空 `-VaultPath` 的提示、`-DryRun` 输出是否含目标 Vault 路径、回滚脚本是否同样强制 `-VaultPath`）需在写 README 示例前复核，避免文档与脚本不一致（计划 L9）。
2. `t3 update`、桌面端 **Settings → About → t3 command** 与 **Settings → Providers** 的确切 UI 名称仅来自上游文档 `[文档描述]`（计划 L24-26），未在桌面 UI 实际点验；发布前建议桌面确认或保留宽松措辞。
3. `t3 status --json` 字段在稳定版 `v0.1.17` 是否完全一致（本机仅验证 `0.1.18-nightly.20261219.6491`）；且 `service.installed=false` 不代表桌面托管服务未运行，文档不要据此下结论。
4. 计划新增的 `tests/onboarding-surface.test.ts` 若对标题/表格行数/关键中文文案做静态断言，需与 Wave B 最终采用的标题（`### Before you start: T3 Code self-check`、`### First-run checklist` 及中文对应）和新增行 N1-N3 完全对齐；同时保持 EN/ZH 表格行数一致。
5. 审计时 `SECURITY.md` 尚不存在；若 `r6-impl-contributing-security` 最终未创建或措辞调整，README 链接与范围表述需同步复核。
