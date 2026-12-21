# 迭代 6 实施计划 — 上手与贡献表面修复 + 部署脚本安全护栏（BL-002 / BL-003 / BL-005）

- 日期：2026-12-20（第 1 天，迭代 6）
- 范围：仅脚本、文档、GitHub 模板、测试与 CHANGELOG；**不改 `src/**`，不改 `main.js`**（包体余量 12,111 B 保持不变）。
- 选择理由：BL-002（33.33）、BL-003（30.00）、BL-005（25.33）是当前最高优先级且互相强相关的「首次使用 / 外部贡献」批次；不改运行时逻辑，风险低、可验证。BL-004（25.33，需改 `src/ui`）与 BL-051（10.80）留待下一轮。

## 验收标准

1. `scripts/deploy-obsidian.ps1` 与 `scripts/rollback-obsidian.ps1` 不再有任何默认 Vault 路径（不出现 `E:\Documents\Obsidian-Vault`）；缺少 `-VaultPath`（空/空白）时以明确错误消息失败（提示 `-VaultPath <path-to-vault>`，并提醒除非确需更新真实 Vault 否则使用测试库）；`-DryRun` 仍零写入并在输出中提示将写入目标 Vault 的插件目录；保留既有备份/SHA-256/迁移/回滚行为；兼容 Windows PowerShell 5.1 与 PowerShell 7。
2. `README.md` 与 `README.zh-CN.md` 同步补全：T3 Code 获取/安装渠道（桌面端与 CLI）、Agent 登录方式（`claude auth login` / `codex login` / T3 Code Settings → Providers）、Orchestration Protocol v2 要求与自检命令、安装后自检清单、常见问题补全（无服务、协议过旧、无可用 Agent、缺少 `t3` 命令；`3425` 端口示例改为 `<port>` 形式）；安装方式 C 的部署脚本文案改为必须显式 `-VaultPath` 并给出示例；贡献段链接 `SECURITY.md`。英中结构（标题顺序、表格行数）保持一致。
3. `.github/ISSUE_TEMPLATE/bug_report.yml`：版本占位符改为真实版本线（Obsidian `1.15.1`、T3 Code `0.1.18-nightly.20261219.6491`、插件 `0.3.2`），并提示 `t3 --version`；`.github/ISSUE_TEMPLATE/feature_request.yml`：`prd-reference` 改为可选（`required: false`）；模板文案英文化（与英文 CONTRIBUTING/PR 模板一致）。
4. `.github/PULL_REQUEST_TEMPLATE.md`：英语；验证证据包含全部 5 条命令（`typecheck`、`lint`、`lint:obsidian`、`test:coverage`、`build`）。
5. `CONTRIBUTING.md`：英文重写；无 `file:///` 本地绝对链接；与 CI 口径一致（5 条命令）；保留分支命名、Conventional Commits、TDD、发布流程（仅维护者）、PR 流程；链接 `AGENTS.md`、`SECURITY.md`、`docs/adr/README.md` 均为仓库相对链接。
6. 新增 `SECURITY.md`：支持的版本、私密报告方式（当前仓库未启用 GitHub 私密漏洞报告，必须如实表述：联系维护者 GitHub `@sido-meet`，不要公开贴利用细节/真实笔记/令牌/配对码）、范围内外（T3 Code 自身漏洞归上游 `pingdotgg/t3code`）、报告应包含内容、善意研究说明；不编造邮箱、SLA 或已启用的功能。
7. `docs/TESTING.md:11` 与 `docs/WORKFLOW.md:92` 的 `file:///E:/...` 链接改为仓库相对链接；历史归档文档（`docs/research/**`、`docs/superpowers/plans/**`）不在本轮范围。
8. `CHANGELOG.md` `[Unreleased]` 增加相应条目（部署脚本护栏、上手文档、贡献表面）。不虚构版本号/发布状态。
9. 新增测试（Vitest，位于 `tests/`）：脚本静态护栏 + 在 `pwsh` 可用时的隔离动态测试（无 `-VaultPath` 失败、`-DryRun` 零写入、隔离目录真实部署并清理）；文档/模板静态契约测试（占位符、必填项、链接、关键命令与 URL、英中关键行）。不得破坏任何既有测试或覆盖率阈值。
10. 门禁（PowerShell 实跑）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage 全过且覆盖率不低于 87.39% Stmts / 80.50% Branch / 90.07% Funcs / 87.39% Lines；build 通过且 `main.js` 仍为 282,801 B。

## 已核实事实（供文档引用；证据等级见报告）

- 上游 `pingdotgg/t3code`（MIT）README 与 `docs/user/install.md`（2026-12-20 经 `gh api` 读取，`[文档描述]`）：
  - 桌面端：<https://t3.codes/download>（macOS / Windows / Linux）；包管理器：macOS `brew install --cask t3-code`；Windows `winget install T3Tools.T3Code` 或 `scoop install extras/t3code`（先 `scoop bucket add extras`）；Debian/Ubuntu 用 Releases 的 `.deb`；Arch `yay -S t3code-bin`；Nix `nix profile add github:NixOS/nixpkgs/nixos-unstable#t3code`。
  - 命令行：macOS/Linux `curl -fsSL https://t3.codes/install.sh | sh`；Windows PowerShell `irm https://t3.codes/install.ps1 | iex`；免安装尝试 `npx t3@latest`。运行 `t3` 启动服务并打开 Web 应用；`t3 serve` 不打开浏览器；`t3 up` 配置远程访问/后台服务；`t3 service install` 后台服务；`t3 update` 更新；`t3 uninstall` 卸载。
  - 桌面端内置 `t3` 并在首次启动时设置（**Settings → About → t3 command**，可 Add to PATH）。
  - Agent 登录示例：Claude Code `claude auth login`；Codex CLI `codex login`；也可用 T3 Code **Settings → Providers**（或 Welcome 页）启用并登录。
  - 上游安装文档：<https://github.com/pingdotgg/t3code/blob/main/docs/user/install.md>。
- 协议 v2：上游标签 `v0.1.17`（最新稳定版，2026-12-19）与 `v0.1.18-nightly.20261220.6504`（最新 nightly）的 `packages/contracts/src/environment.ts` 均声明 `ORCHESTRATION_PROTOCOL_VERSION = 2`（`[源码确认]`，2026-12-20 `gh api`）。本机 0.1.18-nightly.20261219.6491 运行时 `/.well-known/t3/environment` 返回 `orchestrationProtocolVersion: 2`（`[亲自验证]`）。`docs/STATUS.md` 记录曾实测 0.1.13-nightly、0.1.17-nightly.20261217.6347、0.1.18-nightly.20261219.6491。
- 本机 `t3 status --json`（0.1.18-nightly，`[亲自验证]`）返回 `service`（`supported/installed/installedVersion/otherBaseDir`）、`connect`（`enabled/revoked`）、`lan`（`enabled/inheritedDefault/hostOverride`）。
- 运行时文件：插件读取 `<T3CODE_HOME>/userdata/server-runtime.json`，其次 `<T3CODE_HOME>/userdata/dev/server-runtime.json`；`T3CODE_HOME` 默认 `~/.t3`（Windows `%USERPROFILE%\.t3`），环境变量 `T3CODE_HOME`（绝对路径）优先（`src/t3/discovery.ts:198-245`，`[源码确认]`）。
- 自检命令（PowerShell，已验证 `[亲自验证]`）：
  ```powershell
  $t3Home = if ($env:T3CODE_HOME) { $env:T3CODE_HOME } else { Join-Path $env:USERPROFILE '.t3' }
  $runtime = Get-Content (Join-Path $t3Home 'userdata\server-runtime.json') -Raw | ConvertFrom-Json
  Invoke-RestMethod "$($runtime.origin)/.well-known/t3/environment" |
    Select-Object serverVersion, orchestrationProtocolVersion
  ```
- 仓库 `sido-meet/T3-Codian` 的 GitHub 私密漏洞报告当前 **未启用**（`gh api repos/sido-meet/T3-Codian/private-vulnerability-reporting` → `{"enabled":false}`，`[亲自验证]`）。
- 验证基线（迭代 5）：37 文件 / 316 用例；87.39% Stmts / 80.50% Branch / 90.07% Funcs / 87.39% Lines；`main.js` 282,801 B（门禁 294,912 B）。

## 文件所有权（实现阶段同一时刻每文件仅一个 Agent）

| 文件 | 所有者（Wave B） | 说明 |
| --- | --- | --- |
| `scripts/deploy-obsidian.ps1`、`scripts/rollback-obsidian.ps1` | `r6-impl-scripts` | 去除默认 Vault、显式 `-VaultPath` 守卫、注释帮助、DryRun 警告 |
| `README.md` | `r6-impl-readme-en` | Requirements / 自检 / Installation C / Quick start / Troubleshooting / Contributing |
| `README.zh-CN.md` | `r6-impl-readme-zh` | 与英文同步的 6 处 |
| `CONTRIBUTING.md`、`SECURITY.md`、`docs/TESTING.md`、`docs/WORKFLOW.md` | `r6-impl-contributing-security` | 英文 CONTRIBUTING、新增 SECURITY、2 处相对链接 |
| `.github/ISSUE_TEMPLATE/bug_report.yml`、`feature_request.yml`、`.github/PULL_REQUEST_TEMPLATE.md` | `r6-impl-templates` | 英文、占位符、可选 PRD、5 条门禁 |
| `tests/deploy-script.test.ts` | `r6-impl-tests` | 静态契约 + `pwsh` 可用时动态隔离验证 |
| `tests/onboarding-surface.test.ts` | `r6-impl-tests` | 文档/模板/链接/占位符契约 |
| `CHANGELOG.md` | `r6-impl-changelog` | `[Unreleased]` 条目 |

## 约束

- 不修改 `src/**`、`main.js`、`styles.css`、`manifest.json`、`package.json`、`scripts/autonomous-dev/**`、`.claude/**`。
- 不读写真实 Vault `E:\Documents\Obsidian-Vault`；动态脚本测试只用系统临时目录（`os.tmpdir()`）并清理。
- 文档不得虚构版本、渠道、邮箱、SLA 或已启用功能；所有命令、URL、版本均以本计划「已核实事实」为准。
- 不出现个人绝对路径（除 `scripts/autonomous-dev/policy.mjs` 既有守卫字符串外，本轮不改它）。
- 英中 README 结构对称：`##` 标题数量与顺序对应，表格行数一致；相对链接可达。
- 提交前在 PowerShell 下跑全部门禁（Git Bash 的盘符大小写会导致 coverage 重复条目，见 L-011）。

---

## Wave A 结论与范围增补（2026-12-20，主协调者整合；所有 Wave B 实现必须遵守）

### A1. 重大新事实：插件已列入 Obsidian 官方社区目录（覆盖原“尚未上架”）

- 证据（`[亲自验证]`，主协调者复核）：`obsidianmd/obsidian-releases` 的 `community-plugins.json` 第 82483–82489 行含 `"id": "t-three-codian", "name": "T3-Codian", "author": "sido", "repo": "sido-meet/T3-Codian"`，由镜像提交 `6262d93b10`（2026-12-20T04:21:38Z）加入；`https://community.obsidian.md/plugins/t-three-codian` 返回 HTTP 200，显示版本 0.3.2、MIT、Desktop only、Obsidian 1.7.2+、Health Excellent / Review Satisfactory；条目 description 追加 “ - This plugin has not been manually reviewed by Obsidian staff.”。
- **README 中英必须**：
  1. 删除全部 “not listed yet / 尚未上架 / 未上架” 表述；改为：已列入 Obsidian 社区插件目录（ID `t-three-codian`），可直接从目录安装，也可用 BRAT / 手动 / 源码安装。保留诚实说明：目录条目当前注明该插件尚未经过 Obsidian 官方人工审核（`has not been manually reviewed by Obsidian staff`）；不得声称“已通过人工审核”或“官方认可”。
  2. Installation 重新组织为 4 个 `###`（数量不变，顶部导航无需改）：
     - `### Option A — Community plugins (recommended)` / `### 方式 A —— 社区插件（推荐）`：Settings → Community plugins → Browse → 搜索 T3-Codian → Install → Enable；目录页链接 `https://community.obsidian.md/plugins/t-three-codian`；人工审核说明。
     - `### Option B — BRAT` / `### 方式 B —— BRAT`（去掉 recommended；步骤不变）。
     - `### Option C — Manual install` / `### 方式 C —— 手动安装`（步骤不变）。
     - `### Option D — From source` / `### 方式 D —— 从源码构建`（原 Option C 内容 + 新的部署脚本段）。
     - 删除原 `### Community Plugins` 小节（其内容并入 Option A）；删除原 Installation 第二行 “not listed yet” 介绍句。
  3. Requirements 中补一句：`T3-Codian does not install, bundle, or update T3 Code, AI agents, or Node.js; run these commands yourself.` / 中文等价（插件不安装、不更新 T3 Code / Agent / Node.js）。
  4. Privacy & security 顶部新增账号与费用披露（中英等价）：“**Account required.** Full functionality requires T3 Code and a signed-in AI agent provider account (for example OpenAI/Codex or Anthropic/Claude). T3-Codian itself has no account system; agent providers may charge for usage under their own terms. T3-Codian is free and open source (MIT).”
  5. Privacy 的 Skills 句补原因并去绝对化：写入 `<workspace>/.agents/skills/<skill-id>/SKILL.md` “so T3 Code can load them as agent skills”；结尾改为 “Beyond the paths listed above, the plugin reads or writes no other files outside the vault.”
  6. License 段补一句独立项目声明：`T3-Codian is an independent project and is not affiliated with or endorsed by T3 Tools, Inc. (T3 Code) or Obsidian.` / 中文等价。

### A2. README 其余增补（在报告 30 草案基础上）

- 自检小节：`### Before you start: T3 Code self-check` / `### 开始之前：T3 Code 自检`，放在 Requirements 之后、Installation 之前；内容按报告 30 草案 (a)，但 PowerShell 片段改用以下**已验证的带错误提示版本**（主协调者在 pwsh 7.6.11 与 Windows PowerShell 5.1 均实测输出 `serverVersion 0.1.18-nightly.20261219.6491 / orchestrationProtocolVersion 2`；缺文件时打印一行 `T3 Code self-check failed: …`；处理 `T3CODE_HOME` 与 `userdata/dev/server-runtime.json` 回退）：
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
  - 中英使用同一代码块；正文说明：输出须显示 `orchestrationProtocolVersion` 为 `2`；`t3 --version`；`t3 status --json` 只显示 `service`/`connect`/`lan` 且不测试连接；`t3 update` 只更新 CLI/后台服务（桌面应用用其自带更新）；macOS/Linux 读取 `~/.t3/userdata/server-runtime.json`（或 `$T3CODE_HOME/...`）的 `origin` 后请求 `<origin>/.well-known/t3/environment`；不要写最低 T3 版本号，不写“已实测稳定版 v0.1.17”。
- Requirements 按报告 30 草案 (b) 替换 L65–66，但注意：**不得声称稳定版运行时已实测**；表述为 “v0.1.17 stable release and v0.1.18 nightly builds declare protocol 2（源码常量）”；渠道链接与命令用报告 23 已核实内容，附 Intel Mac/Nix 细节链接上游文档即可，不必全列。
- Quick start 步骤 1 按报告 30 草案 (c)；步骤 2 可补 “” 不需。
- **新增** `### First-run checklist` / `### 安装后自检清单`，放在 Quick start 列表之后、`## Usage` 之前（中英同构，4 项）：
  - [ ] The sidebar shows no error or CLI-fallback banner. If it fell back to CLI, complete the T3 Code self-check above and click **Retry**.
  - [ ] The **Agent** and **Model** pickers list the agent you signed in to and its models. Until real entries are chosen, the selection may show the plugin defaults (`codex` / `gpt-6-astra`); pick an available agent/model if those are missing.
  - [ ] Your vault (or separate code directory) is registered in T3 Code and matched by the plugin; if a send reports no registered project, set **T3 项目目录** / **T3 项目 ID** accordingly.
  - [ ] In a test vault, send a short message with a note attached and confirm that any note edit arrives as an approvable `t3c-edit` diff.
- Configuration 表修正（中英同步）：
  - `T3 服务地址`: 补 “(or `userdata/dev/server-runtime.json`; `T3CODE_HOME` defaults to `~/.t3`)”。
  - `T3 CLI 路径`: 其他平台按 `~/.local/bin/t3`、`/usr/local/bin/t3`、`/opt/homebrew/bin/t3`、`PATH` 查找。
  - `T3 项目 ID`: “Optional for local RPC servers (resolved by directory); **required for remote servers and in CLI mode** (including CLI fallback) and recommended for local RPC to avoid matching a parent project.”
- Troubleshooting（中英同步；5 原行 → 8 数据行）：
  - L207 无服务行：改用报告 30 草案，端口示例 `http://127.0.0.1:<port>`（绝不出现 `3425` 或写死 `3773`）。
  - L208 协议行：症状列引用实际中文报错 `本地 T3 Code 服务不支持 Orchestrator 协议 v2。`（英文加释义）；处理：CLI 安装用 `t3 update`（仅 CLI/后台服务）或安装更新桌面端；v0.1.17 稳定版与 v0.1.18 nightly 声明协议 2（源码常量）；重跑自检。
  - **新增** 无可用 Agent/模型行（报告 30 草案；补充实际中文提示 `尚未发现可用 Provider；请先在 T3 Code 中完成配置并连接。`）。
  - **新增** `t3` 命令未找到行（报告 30 草案）。
  - **新增** 项目未登记行：现象 `未匹配到已注册的 T3 项目…`；在 T3 Code 登记目录（`t3 app <path>` 或 UI），让 **T3 项目目录** / **T3 项目 ID** 匹配；远程与 CLI 模式必须填项目 ID。
  - L211 目录解析行：症状列用实际中文 `当前目录解析到了其他项目…` + 英文释义。
- Development 命令块补 `npm run lint:obsidian`（位于 `lint` 与 `test:coverage` 之间，中英同步）。
- Contributing 段按报告 30 草案 (f)（五门禁 + `CONTRIBUTING.md` + `SECURITY.md`）。
- Option D（原 Option C）部署段按报告 30 草案 (d)（`-VaultPath` 必填、`pwsh -NoProfile -File ... -VaultPath 'C:\path\to\test-vault'` 示例、先 `-DryRun`、测试库警告、保留 `-MigrateLegacy`、两语言代码块逐字一致）。

### A3. 脚本与贡献表面

- 脚本按报告 24 §二：`[string]$VaultPath = ''`；在 `$ErrorActionPreference = 'Stop'` 后、首个 `Join-Path` 前加入 `IsNullOrWhiteSpace` 守卫，错误消息含 `Missing required -VaultPath`、`-VaultPath <path-to-vault>`、`test vault`、`real Obsidian vault`；注释帮助块（纯 ASCII，位于 `[CmdletBinding()]` 前）；`-DryRun` 输出保留原行并新增 `WARNING:`（含 `test vault` 与 `real Obsidian vault`）；**不要** `GetFullPath`、不要 `-AllowRealVault`、不改其他既有行为。rollback 的 `-BackupDir` 顺手加 `IsNullOrWhiteSpace` 守卫（空/空白时报明确错误）。
- `CONTRIBUTING.md`、`SECURITY.md`、`.github/ISSUE_TEMPLATE/{bug_report,feature_request}.yml`、`.github/PULL_REQUEST_TEMPLATE.md`：直接采用报告 25 §2 的全文/大纲（英文；SECURITY 如实写明 GitHub 私密漏洞报告当前未启用、仅联系 `@sido-meet`、无邮箱/SLA/赏金；issue 模板占位符 `1.15.1` / `0.1.18-nightly.20261219.6491` / `0.3.2`，`prd-reference` 可选）。CONTRIBUTING 中 AGENTS.md 链接用 `AGENTS.md`，ADR 链接 `docs/adr/README.md`，发布报告 `docs/releases/` 相对链接；不出现 `file:///`、盘符路径或 `npm test`。
- `docs/TESTING.md:11` → `[AGENTS.md](../AGENTS.md)`；`docs/WORKFLOW.md:92` → `[docs/STATUS.md](STATUS.md)`（仅改链接目标）。
- `CHANGELOG.md` `[Unreleased]` 增补：
  - Added/Changed 条目：Community directory listing now reflected in README（不改版本/不称已发布人工审核）；部署/回滚脚本必须显式 `-VaultPath`（无默认 Vault）、新增帮助与 DryRun 警告；README/zh 上手自检、安装渠道、账号披露、排障表修正（含 `3425` 示例移除、CLI 模式项目 ID 说明）；英文 CONTRIBUTING、SECURITY.md、英文 issue/PR 模板（`lint:obsidian`、`test:coverage`、PRD 可选）、修复 4 处 `file:///` 断链。

### A4. 测试要求

- `tests/deploy-script.test.ts`（参考报告 24 §四 T1–T3、T4、T5、T8，至少）：静态断言（无 `Obsidian-Vault`/`E:\` 字面量、`$VaultPath = ''`、`IsNullOrWhiteSpace` 在首个 `Join-Path` 之前、帮助关键字在 `[CmdletBinding()]` 前、ASCII）；**先通过静态断言后**才允许 spawn 省略 `-VaultPath` 用例（旧脚本会读真实 Vault——安全前置）；仅在 `pwsh` 可用时跑动态用例（`it.skipIf(!hasPwsh)`，spawn 超时 ≤30s，`mkdtemp(join(os.tmpdir(),'t3-deploy-'))`，显式 `-BackupRoot` 临时目录，`finally` 清理）：无/空/空白 `-VaultPath` 失败且消息正确；`-DryRun` 零写入且含 `WARNING`/`test vault`；临时 Vault 真实部署成功、`data.json` 哨兵不变、备份含 manifest；deploy 后 rollback `-Latest` 恢复原内容；相对路径回归（`Set-Location` 临时目录后 `-VaultPath vault` 可用）。
- `tests/onboarding-surface.test.ts`（参考报告 25 §3）：活跃文档无 `file:///`/盘符路径/`~/`；2 处断链已替换；五门禁命令出现在 CONTRIBUTING、PR 模板与 CI；CONTRIBUTING 相对链接可达；issue YAML 结构/必填/占位符（`plugin-version` 占位符 === `manifest.version`，注释说明发版时同步）；feature `prd-reference` 可选；SECURITY 关键断言（`sido-meet`、私密报告未启用、上游 `pingdotgg/t3code`、无邮箱/SLA 承诺）；英文文件无 CJK；README EN/ZH 对称性（`##`/`###` 标题数量、Troubleshooting 数据行数、新关键内容如社区目录/自检/账号披露/`-VaultPath`/无 `3425`）。
