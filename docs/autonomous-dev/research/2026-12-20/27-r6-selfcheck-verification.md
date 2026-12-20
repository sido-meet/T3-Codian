# R6 自检命令实测验证（README Windows PowerShell / macOS-Linux）

- 日期：2026-12-20（实测与访问日期）；角色：`r6-selfcheck-verifier`（只读验证，仅写本报告）
- 源码基线：`b171910`（`feat/autonomous-dev`）；对应计划：`docs/superpowers/plans/2026-12-20-r6-onboarding-deploy-guard.md`（BL-003 / BL-005）
- 结论：计划中的 PowerShell 最小片段在 Windows PowerShell 5.1.26100.10248 与 PowerShell 7.6.11 实测通过、输出一致；但 `capabilities.PSObject.Properties.Count` 在两版 PowerShell 都**不可用**（返回 101 个 `1`），须改为 `@(...).Count`；缺失/损坏/过期 runtime 时最小片段会级联报错，建议 README 用带 `try/catch` 的守卫版。POSIX 一行版在 Git Bash 实测通过；macOS BSD 工具未实机验证（`[推测]`）。

## 1. 环境与来源

- 平台：Windows 11 Pro for Workstations；`powershell.exe` 5.1.26100.10248；`pwsh` 7.6.11；Node `v22.23.1`；Git Bash（GNU grep/sed、curl）。`[亲自验证]`
- 本机 T3 CLI：`t3 v0.1.18-nightly.20261219.6491`；运行时文件 `C:\Users\<user>\.t3\userdata\server-runtime.json`（347 B，单行压缩 JSON，10 键：`version, pid, host, port, origin, startedAt, serverVersion, managedPolicy, connectTunnel, ownerId`）。`[亲自验证]`
- 本机服务：`origin=http://127.0.0.1:3773`、`pid=29340`（存活）、`serverVersion=0.1.18-nightly.20261219.6491`、`startedAt=2026-12-20T03:31:22.165Z`。`[亲自验证]`
- 脱敏：`connectTunnel.hostname`、`ownerId`、`environmentId`、`label`、用户名路径均已脱敏；README/issue **不得**整文件粘贴 `server-runtime.json`。`[亲自验证]`

## 2. T3 CLI 只读命令实测（仅 `--version` / `status` / `--help`）

| 命令 | 实际结果（摘要） | 证据 |
| --- | --- | --- |
| `& "$env:USERPROFILE\.t3\bin\t3.cmd" --version`（PS 5.1、pwsh 7） | `t3 v0.1.18-nightly.20261219.6491` | `[亲自验证]` |
| `t3 --version`（cmd、PS 5.1、pwsh 7） | 同上；本机 PowerShell/cmd PATH 含 `%USERPROFILE%\.t3\bin`，**Git Bash `which t3` 找不到**（需 `t3.cmd` 或绝对路径） | `[亲自验证]` |
| `t3 status --json`（PS 5.1 可 `ConvertFrom-Json`） | `service: {supported:true, installed:false, installedVersion:null, otherBaseDir:null}`；`connect: {enabled:true, revoked:false}`；`lan: {enabled:false, inheritedDefault:false, hostOverride:null}`；**不含 origin/port** | `[亲自验证]` |
| `t3 status` | `Service not installed` / `T3 Connect on · your T3 account` / `Local network off` | `[亲自验证]` |
| `t3 update --help` | 下载新版并切换（含后台服务）；flags：`--channel stable\|nightly\|preview`、`--yes/-y`、`--allow-downgrade`、`--base-dir`、`--github-token` | `[亲自验证]` 帮助输出；行为未运行 `[文档描述]` |
| `t3 auth --help` | “Manage the local auth control plane for headless deployments”（`pairing` / `session` / `connect-device`）；**不是** Agent 提供商登录 | `[亲自验证]` 帮助输出 |
| `t3 service --help` | 子命令 `install` / `restart` / `uninstall` / `status` / `protect` | `[亲自验证]` 帮助输出 |
| `t3 doctor --help` | “Inspect this T3 Code data directory and repair it. Pauses and restarts the background service as needed.”；flags `--base-dir`、`--fix`、`--dry-run`；README **不要**把它当作无副作用的常规自检 | `[亲自验证]` 帮助输出 |

## 3. 运行时文件与环境端点实测

- 安全字段选择（PS 5.1）：`$r = Get-Content -LiteralPath (Join-Path $env:USERPROFILE '.t3\userdata\server-runtime.json') -Raw | ConvertFrom-Json; [pscustomobject]@{ origin = $r.origin; serverVersion = $r.serverVersion; startedAt = $r.startedAt }` → `origin : http://127.0.0.1:3773`、`serverVersion : 0.1.18-nightly.20261219.6491`、`startedAt : 2026-12-20T03:31:22.165Z`。`[亲自验证]`
- `curl -sS -D - -o <tmp> "http://127.0.0.1:3773/.well-known/t3/environment"` → `HTTP/1.1 200 OK`、`content-type: application/json`、`content-length: 2916`、`access-control-allow-origin: *`；无需认证。`[亲自验证]`
- 端点 JSON（脱敏）：`serverVersion=0.1.18-nightly.20261219.6491`、`orchestrationProtocolVersion=2`、`capabilities` 101 个键、`databaseMigration=168`、`alwaysOn=true`、`platform={os:windows, arch:x64}`。`[亲自验证]`
- 插件同源发现：`src/t3/discovery.ts:198-216`（`T3CODE_HOME` 仅接受绝对路径 → `.cmd` 启动器内 `T3CODE_HOME` → `~/.t3`）；`:237-245` 读 `userdata/server-runtime.json`，其次 `userdata/dev/server-runtime.json`；`:252-261` 校验 pid 存活 + 回环 origin；`:267-272` GET `/.well-known/t3/environment`（`credentials: omit`、`redirect: error`，本机超时 2500 ms）；`:287-299` 要求 `orchestrationProtocolVersion === 2`、`environmentId`/`serverVersion` 非空，且 runtime 与端点 `serverVersion` 一致。`[源码确认]`
- 测试覆盖：`tests/discovery.test.ts:167-228`（坏 JSON、过期 PID、协议 v1、版本不一致等）。`[源码确认]`；本机 `t3.cmd:5` 设 `T3CODE_HOME=C:\Users\<user>\.t3`。`[亲自验证]`

## 4. PowerShell 自检片段实测（PS 5.1 与 pwsh 7.6）

计划中的最小片段（两版输出相同，退出码 0）：`[亲自验证]`
```powershell
$t3Home = if ($env:T3CODE_HOME) { $env:T3CODE_HOME } else { Join-Path $env:USERPROFILE '.t3' }
$runtime = Get-Content (Join-Path $t3Home 'userdata\server-runtime.json') -Raw | ConvertFrom-Json
Invoke-RestMethod "$($runtime.origin)/.well-known/t3/environment" |
  Select-Object serverVersion, orchestrationProtocolVersion
```
```text
serverVersion                orchestrationProtocolVersion
-------------                ----------------------------
0.1.18-nightly.20261219.6491                            2
```

### PS 5.1 兼容性要点（含与 pwsh 7.6 的差异）

1. **属性计数陷阱（两版都有）**：`$info.capabilities.PSObject.Properties.Count` 在 PS 5.1 **与** pwsh 7.6 都返回每个属性各自的 `.Count`（101 个 `1`），不是 101；须用 `@($info.capabilities.PSObject.Properties).Count`（两版均为 101）或 `(... | Measure-Object).Count`。`[亲自验证]`
2. **错误不自动中止**：缺文件/坏 JSON/连接失败在两版都是非终止错误，后续语句继续。最小片段会级联：缺文件 → `Get-Content` 报错 + `Invoke-RestMethod : Invalid URI: The hostname could not be parsed.`；坏 JSON → `ConvertFrom-Json` 报错 + 同上。即使加了 `-ErrorAction Stop`，在 `try/catch` 之外两版也都会继续执行后续语句（实测仍打印 `AFTER-CONVERT` / `AFTER-IRM`）。`[亲自验证]`
3. **报错文本差异（供 FAQ）**：连接失败时 PS 5.1 为 `Invoke-RestMethod : Unable to connect to the remote server`，pwsh 7.6 为 `No connection could be made because the target machine actively refused it.`；坏 JSON 文本亦不同（5.1：`Invalid object passed in, ':' or '}' expected...`；7.6：`Conversion from JSON failed...`）。`[亲自验证]`
4. **正常路径**：`Get-Content -Raw`、`ConvertFrom-Json`、`Invoke-RestMethod`（http 回环）、`Select-Object a, b`、`[pscustomobject]@{}`、`@(...).Count`、`@{n='capabilities';e={@($_.capabilities.PSObject.Properties).Count}}` 在两版均正常。`[亲自验证]`
5. 片段使用 `$env:USERPROFILE`，仅适用于 Windows（Windows PowerShell 5.1 / PowerShell 7）；macOS/Linux 的 pwsh 7 没有 `$env:USERPROFILE`，须用 `$HOME` 或 POSIX 片段。`[推测]`

### 隔离临时目录故障场景（`T3CODE_HOME` 指向 `os.tmpdir` 下临时目录并已清理；未触碰真实 T3 状态）

| 场景 | 最小片段实际表现 | 守卫片段（推荐，见 §6）实际表现 | 证据 |
| --- | --- | --- | --- |
| 缺 `server-runtime.json` | `Get-Content : Cannot find path '<temp>\userdata\server-runtime.json' because it does not exist.` + 级联 `Invalid URI...` | PS 5.1/7.6 均为一行 `T3 Code self-check failed: runtime file not found: <temp>\userdata\server-runtime.json (start T3 Code first)` | `[亲自验证]` |
| JSON 损坏（`{not json`） | `ConvertFrom-Json` 报错 + 级联 `Invalid URI...`；若写 `[pscustomobject]` 还会输出 `capabilities=1` 的误导行 | 一行 `T3 Code self-check failed: Invalid object passed in...`（5.1）/ `Conversion from JSON failed...`（7.6） | `[亲自验证]` |
| 过期 runtime（pid=999999、`origin=http://127.0.0.1:1`） | `Invoke-RestMethod : Unable to connect to the remote server`（5.1）/ `No connection could be made...`（7.6） | 一行 `T3 Code self-check failed: ...` 连通性错误 | `[亲自验证]` |
| 仅有 `userdata/dev/server-runtime.json` | 失败（只读主路径）；插件会回退读 dev 路径（`discovery.ts:238-241`） | 同左（仍只查主路径） | `[亲自验证]`（片段）/`[源码确认]`（插件） |
| runtime 版本与端点不一致 | 片段仍打印端点值（`0.1.18...`/`2`）；插件会以“版本与运行时文件不匹配”拒绝（`discovery.ts:297-299`） | 同左 | `[亲自验证]` |

## 5. macOS / Linux 等价片段（POSIX；Git Bash 实测）

```bash
t3home="${T3CODE_HOME:-$HOME/.t3}"
origin=$(grep -oE '"origin"[[:space:]]*:[[:space:]]*"[^"]*"' "$t3home/userdata/server-runtime.json" | head -n1 | sed -E 's/.*"([^"]*)"$/\1/')
echo "origin: $origin"
[ -n "$origin" ] && curl -fsS --max-time 3 "$origin/.well-known/t3/environment" | grep -oE '"(serverVersion|orchestrationProtocolVersion)"[[:space:]]*:[[:space:]]*("[^"]*"|[0-9]+)'
```
实际输出（Git Bash，真实文件）`[亲自验证]`：
```text
origin: http://127.0.0.1:3773
"serverVersion":"0.1.18-nightly.20261219.6491"
"orchestrationProtocolVersion":2
```
- 仅用 `grep -oE`、`sed -E`、`curl`、`head`，不依赖 `jq`/`node`。`[亲自验证]`
- 临时目录场景：缺文件 → `grep: <path>: No such file or directory` + `origin: `（随后不执行 curl）；损坏 → `origin: `；过期 → `origin: http://127.0.0.1:1` + `curl: (7) Failed to connect to 127.0.0.1 port 1 after 2052 ms: Could not connect to server`；仅 dev 文件 → 缺文件报错。`[亲自验证]`
- 备用提取：`sed -nE 's/.*"origin"[[:space:]]*:[[:space:]]*"([^"]*)".*/\1/p' "$file" | head -n1` → `http://127.0.0.1:3773`。`[亲自验证]`
- 纯浏览器方式：打开 `http://127.0.0.1:<port>/.well-known/t3/environment`（`<port>` 取自 `server-runtime.json` 的 `origin`；无认证返回 JSON，查 `"orchestrationProtocolVersion": 2` 与 `"serverVersion"`）。200/JSON 已实测；浏览器渲染本身未实测 `[推测]`。
- macOS：`grep -oE`、`sed -E`、`curl --max-time` 为系统自带 BSD 工具所支持，但本机未在 macOS 实机运行 `[推测]`；默认 `~/.t3` 由 `homedir()` 决定 `[源码确认]`（`discovery.ts:215`）。

## 6. 给 README 的最终推荐片段

**Windows PowerShell（5.1 与 7 通用；推荐守卫版，单行失败信息）** `[亲自验证]`：
```powershell
try {
  $t3Home = if ($env:T3CODE_HOME) { $env:T3CODE_HOME } else { Join-Path $env:USERPROFILE '.t3' }
  $runtimePath = Join-Path $t3Home 'userdata\server-runtime.json'
  if (-not (Test-Path -LiteralPath $runtimePath)) { throw "runtime file not found: $runtimePath (start T3 Code first)" }
  $runtime = Get-Content -LiteralPath $runtimePath -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
  $envInfo = Invoke-RestMethod -ErrorAction Stop "$($runtime.origin)/.well-known/t3/environment"
  [pscustomobject]@{
    origin = $runtime.origin
    serverVersion = $envInfo.serverVersion
    orchestrationProtocolVersion = $envInfo.orchestrationProtocolVersion
    capabilities = @($envInfo.capabilities.PSObject.Properties).Count
  }
} catch {
  Write-Host "T3 Code self-check failed: $($_.Exception.Message)"
}
```
预期输出（真实环境，PS 5.1 / pwsh 7.6 一致）`[亲自验证]`：
```text
origin                serverVersion                orchestrationProtocolVersion capabilities
------                -------------                ---------------------------- ------------
http://127.0.0.1:3773 0.1.18-nightly.20261219.6491                            2          101
```
（`orchestrationProtocolVersion` 必须为 `2`；`capabilities` 可选，不要写成 `$envInfo.capabilities.PSObject.Properties.Count`。）

**macOS / Linux（含 Windows Git Bash）** `[亲自验证]`（Git Bash）/`[推测]`（macOS BSD）：与 §5 相同一行版。
**浏览器方式**（无需命令行工具）：先从 `server-runtime.json` 读出 `origin`（`t3 status` 不显示端口/origin），再打开 `<origin>/.well-known/t3/environment`，确认 `"orchestrationProtocolVersion": 2`。

**README 注意**：
- 不要建议整文件打印 `server-runtime.json`（含 `connectTunnel.hostname`、`ownerId`）；只取 `origin` / `serverVersion` / `startedAt`。
- 自检失败含义：`runtime file not found` → 未启动 T3 Code；`Invalid object` / `Conversion from JSON failed` → 文件损坏；`Unable to connect` / `actively refused` → 进程已退出或 runtime 过期（重启 T3 Code 重试）。
- `t3 --version` 在 Windows 的 Git Bash 下不可直接用（用 `t3.cmd --version` 或在 PowerShell 运行）；`t3` 不在 PATH 时用 `& "$env:USERPROFILE\.t3\bin\t3.cmd" --version`。`[亲自验证]`

## 7. 限制与未验证项

- 实机仅在 Windows 11；macOS/Linux 原生环境与 BSD `grep`/`sed` 未运行（POSIX 片段仅在 Git Bash/GNU 工具实测），相关结论标 `[推测]`。
- 未运行 `t3 update`、`t3 auth`、`t3 service install/uninstall`、`t3 pair`、`t3 doctor`（含 `--dry-run`），只读取 `--help` / `--version` / `status`。
- 未覆盖远程模式（设置中显式 `https://` 服务器地址）的自检；片段只覆盖本机默认 `server-runtime.json` 路径。
- 片段不读 `userdata/dev/server-runtime.json`、不校验 pid 存活与 runtime/端点 `serverVersion` 一致性（仅插件做，`discovery.ts:252-261, 297-299`）。
- `$env:T3CODE_HOME` 为相对路径时片段会使用它而插件忽略（`discovery.ts:204` 要求 `isAbsolute`）。
- 未触碰真实 Vault；未读取 `userdata/secrets`、`statev2.sqlite` 等；报告已脱敏 `connectTunnel.hostname`、`ownerId`、`environmentId`、`label`、用户名路径。

## 8. 关键结论（Takeaways）

- 计划中的 PowerShell 最小片段在 PS 5.1 与 pwsh 7.6 均通过（输出 `serverVersion 0.1.18-nightly.20261219.6491`、`orchestrationProtocolVersion 2`）；README 可用最小片段或守卫版获得清晰失败提示。`[亲自验证]`
- `capabilities.PSObject.Properties.Count` 在 PS 5.1 与 pwsh 7.6 都返回 101 个 `1`，必须用 `@(...).Count`（101）；这是本次发现的最重要兼容性陷阱。`[亲自验证]`
- 缺文件/坏 JSON/过期时 PowerShell 错误非终止且级联，`-ErrorAction Stop` 在 `try/catch` 外不会中止后续语句；`try/catch` + `-ErrorAction Stop` 在两版都稳定输出单行错误。`[亲自验证]`
- 端口/origin 只能从 `server-runtime.json` 的 `origin` 得到（`t3 status --json` 不含）；插件读同一文件并额外校验 pid、回环 origin、协议 v2 与版本一致（`src/t3/discovery.ts:198-245, 252-261, 287-299`）。`[亲自验证]`/`[源码确认]`
- POSIX `grep/sed/curl` 一行版在 Git Bash 实测可用且不依赖 jq/node；macOS BSD 兼容性待真机确认。`[亲自验证]`/`[推测]`

## 9. 建议 BACKLOG 项（U/I/E/F/D/M/R，`Priority = U×I×E×F/(D+M+R)`）

- **BL-031（更新证据，T3 只读探测 helper）**：U3 I3 E1.0 F4 D1 M1 R1 → **12.00**；理由：自检命令已在 PS 5.1/7.6 + Git Bash 全部实测，补齐 `capabilities` 计数陷阱与浏览器回退，可直接驱动 README 自检与 FAQ。
- **BL-056（新增，README 自检片段回归守卫）**：U3 I3 E1.0 F4 D1 M1 R1 → **12.00**；理由：在 `tests/onboarding-surface.test.ts` 静态断言 README 含 `orchestrationProtocolVersion`/`@(...Properties).Count` 且不含裸 `.Properties.Count`，并在 `pwsh` 可用时用临时目录夹具复跑本报告 §4 故障场景，成本低、防文档漂移。

## 10. 待验证问题

- macOS 实机（BSD grep/sed、系统 curl）运行 POSIX 片段是否与 Git Bash 输出一致？
- 上游未来版本是否保持 `server-runtime.json` 单行 JSON 与 `origin` 字段格式（当前 `version: 1`）？若改为多行/键名变化，POSIX 正则需要复核。
- `t3 doctor --dry-run` 是否真的零修改（帮助声称“不改变任何内容”）？`t3 update --channel ...` 切换渠道与服务重启的实际行为也未实测；README 若推荐/写升级步骤需另行授权实测。
