# 15 运行环境真实产品验证能力评估（2026-12-20）

- 角色：runtime-verification 研究员；范围：只读检查本机环境与仓库历史，不启动/连接真实 Vault，不改源码，不执行远程/付费请求。
- 约束：真实 Vault `E:\Documents\Obsidian-Vault` 本轮**未读写、未连接**；当前真实 Obsidian 正在运行（窗口标题含 Obsidian-Vault），禁止对其附加自动化。

## 1. 能力盘点表

| # | 能力 | 结论 | 证据 | 标记 |
| --- | --- | --- | --- | --- |
| 1 | Obsidian 安装 | 可用，`1.15.1` | `D:\Windows\Apps\Communication\Obsidian\Obsidian.exe` 238,317,328 B，VersionInfo FileVersion `1.15.1`；`resources\app.asar` 可用 | [亲自验证] |
| 2 | 真实 Obsidian 运行态 | 正在运行，**不得触碰** | `Get-Process Obsidian` 主进程 PID 12468；命令行无 `--remote-debugging-port`，`--user-data-dir` 指向 `%APPDATA%\obsidian`；9239 无监听 | [亲自验证] |
| 3 | 隔离测试 Vault 模板 | 仓库无模板 | `test-vault/` 在 `.gitignore:19` 被忽略且当前不存在；`ux-evidence/` 目录存在但 0 个文件；`.autonomous-dev/` 存在（仅 `perf/`，且**未被 gitignore**，见风险） | [亲自验证] |
| 4 | 历史隔离实测方法 | 已文档化，可直接复用 | `docs/STATUS.md:186,258-269,422-437`、`docs/releases/2026-11-28-m7-m8-acceptance-report.md:29`：隔离 Obsidian 1.15.1（独立 `--user-data-dir` + `--remote-debugging-port=9239`）+ 临时 test-vault + 本机 T3 Server + agent-browser CDP；清理后 `t3 auth session list --json` 核验残留会话 0 条 | [文档描述] |
| 5 | agent-browser CLI | 可用，`0.45.0` | `agent-browser --version` 输出 `agent-browser 0.45.0`；`connect <port|url>` 支持 CDP；`skills list` 含 `electron`/`core`/`dogfood`；`~/.claude/skills/agent-browser/SKILL.md` 指向 `skills get core/electron` | [亲自验证] |
| 6 | 驱动 Electron/Obsidian | 理论可行，未实测 | `agent-browser skills get electron` 给出 `--remote-debugging-port` 启动 + `agent-browser connect <port>` + `snapshot -i`、`tab` 流程；Obsidian 为 Electron 应支持，但本轮无法在不影响真实实例前提下启动验证 | [文档描述] + [推测] |
| 7 | `claude -p` 非交互 | CLI 参数可用，调用未验证 | `claude --version`=`2.1.353`；`--help` 含 `-p/--print`、`--output-format`、`--max-budget-usd`、`--permission-mode`、`--allowedTools`；`claude auth status` loggedIn oauth_token；settings 中 `ANTHROPIC_BASE_URL`/`ANTHROPIC_AUTH_TOKEN` 已在 env 配置（未输出值）；因走自定义网关成本不确定，**本轮未实发请求** | [亲自验证]（参数/配置）/[推测]（实际行为） |
| 8 | 本地 T3 Server | 运行中，协议 v2 | 探测回环端口：`127.0.0.1:3773` `GET /.well-known/t3/environment` HTTP 200，`serverVersion=0.1.18-nightly.20261219.6491`，`orchestrationProtocolVersion=2`，platform windows/x64，owner `T3 Code (Nightly)`；`%USERPROFILE%\.t3\userdata\server-runtime.json` 存在；`src/t3/discovery.ts:238-243` 优先读该文件 | [亲自验证] + [源码确认] |
| 9 | 3425 端口陷阱 | 非 T3 | `127.0.0.1:3425` 该路径 HTTP 404（非 T3 代理），不可作为验证目标；`docs/ARCHITECTURE.md:61` 的默认 3425 在本机会误连 | [亲自验证] |
| 10 | Windows 计划任务 | 工具可用，未安装任务 | `schtasks.exe` 路径 `C:\WINDOWS\system32\schtasks.exe`；`schtasks /query /tn "T3-Codian-AutonomousDev"` 返回“系统找不到指定的文件”=查询正常且任务未安装 | [亲自验证] |
| 11 | 部署脚本 | 可部署到隔离 Vault，但默认值是真实 Vault | `scripts/deploy-obsidian.ps1:3` `$VaultPath` 默认 `E:\Documents\Obsidian-Vault`；要求目标存在 `.obsidian` 目录、校验 `main.js/manifest.json/styles.css` 与 `manifest.id=t-three-codian`、失败自动回滚 | [源码确认] |
| 12 | 当前构建产物 | 存在（0.3.2） | `main.js` 273,020 B、`styles.css` 54,199 B、`manifest.json` 346 B（version `0.3.2`）；门禁上限 294,912 B（`scripts/bundlePolicy.mjs`） | [亲自验证] |

## 2. 推荐验证 playbook（隔离 + 清理）

> 前置：`npm run build` 通过；**所有命令显式传入隔离路径**，绝不省略 `-VaultPath`；端口使用 9239（避开真实进程与 Chrome 的 9222）。

```powershell
# 0) 运行环境门禁（仓库根，PowerShell 7）
npm run typecheck; npm run lint; npm run lint:obsidian; npm run test:coverage; npm run build

# 1) 发现当前真实 T3 端口（只读，不硬编码 3425）
$t3env = Invoke-RestMethod 'http://127.0.0.1:3773/.well-known/t3/environment' -TimeoutSec 3
$t3env.orchestrationProtocolVersion   # 预期 2

# 2) 创建隔离临时 Vault（放在仓库 .autonomous-dev/ 或系统 TEMP，不复制任何个人笔记）
$Root   = 'E:\Projects\T3-Codian\.autonomous-dev\verify\2026-12-20'
$Vault  = Join-Path $Root 'test-vault'
$Prof   = Join-Path $Root 'obsidian-profile'
New-Item -ItemType Directory -Force -Path "$Vault\.obsidian\plugins\t-three-codian", "$Vault\Notes", $Prof | Out-Null
[IO.File]::WriteAllText("$Vault\Welcome.md", "# Welcome`n`nIsolated fixture for T3-Codian verification.`n", [Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText("$Vault\Notes\Second Note.md", "# Second Note`n`nSelection fixture: alpha beta gamma.`n", [Text.UTF8Encoding]::new($false))
# 可选：写入 Vault 最小配置 Enable plugins（core-plugins 默认即可，插件用 manifest 启用）

# 3) 部署插件到隔离 Vault（必须显式 -VaultPath；可先 -DryRun）
./scripts/deploy-obsidian.ps1 -VaultPath $Vault -DryRun
./scripts/deploy-obsidian.ps1 -VaultPath $Vault
# 若脚本提示缺少 .obsidian：先建目录再跑；部署后确认 $Vault\.obsidian\plugins\t-three-codian\{main.js,manifest.json,styles.css}

# 4) 注册临时 Vault 到隔离 Obsidian profile（关键：独立 user-data-dir，不碰 %APPDATA%\obsidian）
#    将下列 JSON 写入 $Prof\obsidian.json（vault id 可用任意 16 位 hex）
$id = '0123456789abcdef'
"{`"vaults`":{`"$id`":{`"path`":`"$($Vault -replace '\\','\\')`",`"ts`":$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()),`"open`":true}}}" |
  Set-Content -LiteralPath (Join-Path $Prof 'obsidian.json') -Encoding UTF8

# 5) 启动隔离 Obsidian（独立 profile + CDP 9239；不要用默认 profile）
$Obs = 'D:\Windows\Apps\Communication\Obsidian\Obsidian.exe'
$p = Start-Process $Obs -ArgumentList "--user-data-dir=`"$Prof`"", '--remote-debugging-port=9239' -PassThru
# 等 9239 监听后连接（只连 9239，绝不连 9222）；清理时按 --user-data-dir=$Prof 匹配 PID 停止
agent-browser connect 9239
agent-browser tab            # 确认目标是隔离 Vault 窗口，而非真实 Vault
agent-browser snapshot -i    # 找 T3-Codian ribbon / command palette: "T3-Codian: Open sidebar"

# 6) 功能验证（以快照 ref 操作；截图存 $Root\evidence）
agent-browser snapshot -i
agent-browser screenshot (Join-Path $Root 'evidence\initial.png')
# 打开侧栏 → 断言连接状态 connected-rpc / T3 0.1.18；@ 提及、流式/中断、权限、编辑审批按本轮改动追加断言

# 7) 清理（顺序执行；真实 Obsidian 也在运行，禁止 Stop-Process -Name Obsidian）
# 仅停止命令行含 $Prof 的隔离进程：Get-CimInstance Win32_Process -Filter "Name='Obsidian.exe'" | ? CommandLine -like "*$Prof*" | % { Stop-Process -Id $_.ProcessId -Force }
& '%USERPROFILE%\.t3\bin\t3.cmd' auth session list --json   # 核验残留 t3-codian 会话为 0 条
agent-browser close --all
Remove-Item -Recurse -Force $Root
```

- 说明：主进程 PID 可先记下，但渲染/GPU/utility 子进程也需按命令行匹配 `$Prof` 一并停止；若停止后主进程仍在，再 `Stop-Process -Id $p.Id`。[推测]（Electron 子进程继承 `--user-data-dir`）
- 若需免手动 `obsidian.json`：也可在隔离 profile 首次启动后用 UI 打开 `$Vault`，但会引入手动步骤，不推荐自动化路径。
- **退出条件**：验证报告写明“已实测/未实测”，未实测原因记为验证缺口；脚本产出的证据留在 `$Root\evidence` 并在清理前摘录到 journal。

## 3. 验证缺口（本轮无法确认）

1. **隔离 Obsidian 启动与 CDP 连接未实测**：真实 Obsidian 正在运行；未验证独立 `--user-data-dir` 实例能否与真实实例并存、`obsidian.json` 注册格式在 1.15.1 是否有效、插件自动加载是否需在 Vault 中启用。[推测]
2. **`claude -p` 实际调用未验证**：仅确认 CLI 参数与登录态；settings 有自定义 `ANTHROPIC_BASE_URL`/token，费用与行为未知，留给用户授权后用最小预算验证。[亲自验证]参数
3. **T3 对话链路实测未做**：3773 只做了只读握手；未创建线程/会话（避免副作用与凭据残留）。[亲自验证]握手
4. **真实 Vault 与生产流程**：按边界完全不验证；`scripts/deploy-obsidian.ps1` 对真实 Vault 的 `-DryRun` 行为本轮未执行。
5. **`ux-evidence/` 基线**：空目录，无历史截图模板/命名约定可继承。

## 4. 风险与限制

- **误连真实 Obsidian**：当前真实实例无 CDP；若后续被人以 `--remote-debugging-port` 启动，agent-browser 可能连错窗口。规则：只用 9239 + snapshot 前确认 profile/Vault 名称；禁止 `Stop-Process -Name Obsidian`。
- **scripts/deploy-obsidian.ps1 默认目标是真实 Vault**：任何调用必须显式 `-VaultPath`；建议 BACKLOG 加安全护栏（默认改为必填或拒绝真实 Vault 路径除非显式确认）。
- **3425 非 T3**：固定端口探测会误判；必须用 `server-runtime.json` 或 3773 实际探测，禁止在验证中调用非 T3 端口 API。
- **`.autonomous-dev/` 未被 gitignore**：`git check-ignore` 无命中且 `git status` 显示 `?? .autonomous-dev/`；临时 Vault/证据放此处需清理或补 ignore，防止误入库（不修改本轮，交由实现任务）。
- **临时实例写 T3 数据**：可能创建 provider 线程与会话；清理时必须核验 `t3 auth session list --json` 无残留并删除测试线程。
- **真实 Obsidian 正在使用**：隔离实例窗口抢占焦点/单实例锁可能失败；失败时记录缺口，不强行杀进程。
- **敏感信息**：不输出 `server-runtime.json`/settings 中的 token；报告不写真实 Vault 路径内容。

## 5. 建议 BACKLOG 任务（评分 1–5；Priority = 用户价值×影响范围×证据可信度×定位契合度 / (开发成本+维护成本+风险)）

| 任务 | 用户价值 | 影响范围 | 证据可信度 | 定位契合度 | 开发成本 | 维护成本 | 风险 | Priority | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| V1 隔离 Vault + 插件部署 + 清理脚本（`scripts/verify/isolated-vault.ps1`，含 fixture 与 PID 精确清理） | 4 | 4 | 4 | 5 | 2 | 1 | 2 | 48.0 | 把 playbook 固化为可重复命令，降低每轮实测成本 |
| V2 `deploy-obsidian.ps1` 安全护栏（拒绝默认真实 Vault / 要求 `-AllowRealVault`） | 4 | 5 | 5 | 5 | 1 | 1 | 1 | 100.0 | 直接消除误写真实 Vault 风险；低风险快速改动 |
| V3 `.autonomous-dev/` 与 `ux-evidence/` 纳入 `.gitignore` | 3 | 4 | 5 | 5 | 1 | 1 | 1 | 75.0 | 防止临时 Vault/证据误提交 |
| V4 Obsidian 隔离实测 smoke 流程文档 + 证据模板（`docs/TESTING.md` 增补） | 3 | 3 | 4 | 4 | 1 | 1 | 1 | 36.0 | 统一验证记录格式与缺口标注 |
| V5 自动化 CDP smoke 脚本（启动隔离实例→connect 9239→断言侧栏连接→清理） | 4 | 4 | 3 | 4 | 4 | 2 | 3 | 21.3 | 需先解决真实实例并存与 profile 注册 |
| V6 `claude -p` 最小预算调用验证（待用户授权，`--max-budget-usd 0.01`） | 3 | 4 | 3 | 4 | 1 | 1 | 2 | 36.0 | 验证调度器关键依赖，需授权外部调用 |
| V7 T3 3773 只读探测 helper（`scripts/verify/probe-t3.ps1`，输出协议/版本不泄露凭据） | 3 | 3 | 5 | 4 | 1 | 1 | 1 | 45.0 | 避免再误用 3425 |

> 优先级严格排序建议：V2 (100) → V3 (75) → V1 (48) → V7 (45) → V4/V6 (36) → V5 (21.3)。V6 进入“待用户授权”清单。
