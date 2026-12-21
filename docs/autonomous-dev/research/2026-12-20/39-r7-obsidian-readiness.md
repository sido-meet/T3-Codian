# 39 — 隔离 Obsidian 桌面实机验证就绪度评估（r7-obsidian-readiness）

- 角色：`r7-obsidian-readiness`（只读评估；仅写本报告）。日期：2026-12-20；分支 `feat/autonomous-dev` @ `48e6126`。
- 边界：未启动/停止任何进程，未触碰真实 Vault 与真实 Obsidian，未向 T3 发写请求，未输出凭据或个人路径；只读检查本机环境与 Obsidian 1.15.1 安装包。
- 依据：`docs/autonomous-dev/research/2026-12-20/15-runtime-verification-capability.md`、`docs/STATUS.md:186,258-269,422-437`、`docs/autonomous-dev/STATE.md:70-71,98`；本机只读命令（2026-12-20）；Electron 文档/源码（GitHub，访问 2026-12-20）；`D:\Windows\Apps\Communication\Obsidian\resources\{app,obsidian}.asar` 只读静态检查。

## 1. 就绪结论

**可行（READY-WITH-SPIKE-CAVEAT）**：隔离 Obsidian 1.15.1 + agent-browser CDP 9239 + 临时 Vault + 本机 T3（`http://127.0.0.1:3773`，协议 v2）的前置条件当前全部满足，无硬阻塞。唯一必须现场确认的是隔离实例能否与正在运行的真实实例并存（架构证据充分，但本轮按约束未实际启动）。首次实跑按 spike 处理，失败则记录缺口，不强杀进程。

## 2. 只读检查结果（2026-12-20）

| 检查项 | 结果 | 证据 | 等级 |
| --- | --- | --- | --- |
| 真实 Obsidian | 运行中，4 进程：主 pid 12468（无参数）+ gpu/network/renderer `--user-data-dir=%APPDATA%\obsidian`；无 `--remote-debugging-port`；profile `lockfile` mtime ≈5.1 h 前 | `Get-CimInstance Win32_Process` | [亲自验证] |
| 调试端口 | 9239 无监听；9333 无监听（`%APPDATA%\obsidian\DevToolsActivePort` 陈旧，mtime ≈20.2 天，内容含 9333）；9222 被 `chrome.exe --no-startup-window` 占用（非 Obsidian） | `Get-NetTCPConnection`、`DevToolsActivePort`、进程查询 | [亲自验证] |
| Obsidian.exe | 存在，238,317,328 B，FileVersion `1.15.1`；resources 下 `app.asar` 73,446 B、`obsidian.asar` 24,715,194 B | `Get-Item`/`Get-ChildItem` | [亲自验证] |
| 真实 profile/CLI | `%APPDATA%\obsidian\obsidian.json` 顶层键 `vaults, cli`；2 个 Vault（1 个 `open=true`），条目键 `path, ts(Int64), open(Boolean)`；`cli=true`；管道 `\\.\pipe\obsidian-cli-<当前用户名>` 存在；`obsidian` CLI（`Obsidian.com`）在 PATH | 只读解析（未输出路径/用户名） | [亲自验证] |
| agent-browser | 在 PATH（npm 全局），`0.45.0`；支持 `connect <port\|url>`、`--session <name>`、`close [--all]` | `Get-Command`、`agent-browser --version/--help/close --help` | [亲自验证] |
| 测试 Vault/临时目录 | 仓库无 `test-vault/`；`.gitignore:19` 忽略 `test-vault/`，`.gitignore:73` 忽略 `/.autonomous-dev/`（目录存在）；`ux-evidence/` 存在、0 文件、未被忽略；`scripts/verify/` 不存在 | `git check-ignore -v`、`ls` | [亲自验证] |
| 本地构建 | `main.js` 282,801 B、`styles.css` 54,298 B、`manifest.json` 346 B（`0.3.2`，`minAppVersion 1.7.2`） | `ls -la`、`manifest.json:1-10` | [亲自验证] |
| 部署脚本 | `-VaultPath` 必填守卫 `scripts/deploy-obsidian.ps1:36,44`；新鲜安装输出 `Backup: none (fresh install)`（`:200`）；支持 `-BackupRoot` 把备份留在临时目录 | 读脚本 | [源码确认] |
| 本机 T3 Server | runtime 文件 origin=`http://127.0.0.1:3773`；`GET /.well-known/t3/environment` HTTP 200：`serverVersion=0.1.18-nightly.20261219.6491`、`orchestrationProtocolVersion=2`、`databaseMigration=168`、platform windows/x64、`wsAckWindow=4`，含 `threadStop/threadForceStop/sideChats/mcpApprovalCodes` 等能力 | `server-runtime.json`（只取 origin）+ `Invoke-RestMethod`；未输出凭据 | [亲自验证] |
| 稳定版 T3 | `%USERPROFILE%\.t3\bin` 仅 `t3.cmd`；`.t3\runtime` 仅 `desktop-update-restart` → 本机没有稳定 `v0.1.17` 服务端 | 目录列表（只读） | [亲自验证] |
| 磁盘/TEMP | C: 可用 54.8 GB（TEMP 在 C:）；E: 可用 284.9 GB；TEMP 存在 | `Get-PSDrive`、`Test-Path` | [亲自验证] |
| 目录注册表/发行资产 | `community-plugins.json` 共 11,899 条，含 `t-three-codian`（repo `sido-meet/T3-Codian`，描述注明未人工审核）；release `0.3.2` 资产 main.js 273,020 / manifest 346 / styles 54,199 B；main.js 下载 HEAD→200；GitHub API 200 | `releases.obsidian.md/proxy` 取 registry、`gh release view`、`curl`（访问 2026-12-20） | [亲自验证] |
| 网络时延 | 直连 `raw.githubusercontent.com` registry 20 s 仅 36,544 B（客户端超时，极慢）；`releases.obsidian.md/proxy?url=...` 2.3 s 取到 3,750,325 B | `curl -m 20 -w`（2026-12-20） | [亲自验证] |
| minimax 模型 | 本轮未用认证接口复核模型目录/ready 状态；沿用 `STATE.md:57-60` 记录的 `minimax-cn/MiniMax-M3.1-Flash` 与 CLI 帮助核实 | `STATE.md:57-60` | [文档描述] |

## 3. 隔离 profile 与 Browse/Install 机制（源码/文档）

- **单实例锁按 userData 划分**：Obsidian 调用 `app.requestSingleInstanceLock()`（`obsidian.asar`→`main.js`）。Electron 文档：锁“scoped to `app.getPath('userData')`”（Windows 另加同可执行名）；多实例并存需在请求锁前换 userData。Electron 源码 `App::RequestSingleInstanceLock` 取 `chrome::DIR_USER_DATA` 构造 `ProcessSingleton(program_name, user_dir, …)`。Obsidian 启动器以 `app.getPath('userData')` 为 `dataPath`（`obsidian.json`、日志、`id`、更新 asar、`plugin-scripts`、`snapshots` 全在 profile 内）→ `--user-data-dir=<temp>` 应得到独立锁与独立配置。来源：<https://github.com/electron/electron/blob/main/docs/api/app.md>、<https://github.com/electron/electron/blob/main/shell/browser/api/electron_api_app.cc>（访问 2026-12-20）[文档描述/源码确认]；本轮未启动验证 [推测]。
- **CLI 管道陷阱**：Windows 下 Obsidian CLI 管道固定为 `\\.\pipe\obsidian-cli-<username>`（非 profile 级），`listen` 冲突只记 `CLI server error`。真实 profile `cli=true` 且该管道存在（真实实例持有）→ 隔离实例无法占用，任何 `obsidian` CLI 调用都可能连到真实实例。**禁止用 Obsidian CLI 驱动隔离实例；只用 CDP 9239。** [源码确认]+[亲自验证]
- **信任/受限模式门**：新 profile 无 localStorage 键 `enable-plugin-<appId>`；若 Vault 已有插件 manifest，`Plugins.initialize()` 先禁用 CSS 并弹信任对话框后返回（不加载社区插件）；在设置中开启社区插件才写入该标记；启用列表是 Vault `.obsidian/community-plugins.json`（JSON 数组）。中文标签（`obsidian.asar`→`i18n/zh.txt` 约 376-409 行）：允许社区插件 / 退出受限模式 / 信任仓库作者并启用插件 / 在安全模式中打开该仓库 / 开启受限模式 / 社区插件市场 / 浏览 / 搜索社区插件…。新 profile 的 Obsidian 界面取 `app.getLocale()`（本机 `en-US`，除非设置切换；包内含 `zh.txt`）；**插件自身 UI/命令为中文**（`src/main.ts:163-181`：`打开聊天面板`、`搜索并插入历史回复到当前笔记`、`搜索会话历史`、`查看知识编辑审计记录`；ribbon `T3-Codian`）→ 选择器以 ARIA/结构为主，文本匹配兼容中英文。[源码确认]+[亲自验证（系统语言）]
- **应用内 Browse→Install 路径**：注册表请求 `https://raw.githubusercontent.com/obsidianmd/obsidian-releases/HEAD/community-plugins.json`；非 404 失败时回退 `https://releases.obsidian.md/proxy?url=<原URL>`；`installPlugin()` 下载 GitHub Release 资产 `https://github.com/<repo>/releases/download/<version>/{manifest.json,main.js,styles.css}` 到 `.obsidian/plugins/<id>`（已有 `data.json` 先备份 `.bak`），再加载/启用 [源码确认]。
- **版本差异**：应用内安装得到已发布 `0.3.2`（main.js 273,020 B）；本地分支构建 282,801 B（含未发布提交）。验证当前分支功能用部署脚本装本地构建；验证“目录可安装”用空白 Vault 走 Browse [亲自验证/源码确认]。
- **网络提醒**：本机直连 raw 极慢；代理回退只在请求报错（非 404）时触发，超时阈值未知 → Browse 首次加载可能需数十秒；等待预算 60–90 s 并保留 console/network 证据 [源码确认+推测]。

## 4. 建议 playbook（下一轮执行；本轮未执行）

门禁（若测本地构建）：`npm run typecheck; npm run lint; npm run lint:obsidian; npm run test:coverage; npm run build`。

```powershell
# 0) 预检（只读）：9239 空闲；记录真实 Obsidian PID；$Root 不存在
Get-NetTCPConnection -LocalPort 9239 -ErrorAction SilentlyContinue
$realPids = @(Get-CimInstance Win32_Process -Filter "Name='Obsidian.exe'" | Select-Object -ExpandProperty ProcessId)

# 1) 夹具（路径显式；不要省略 -VaultPath）
$Root = 'E:\Projects\T3-Codian\.autonomous-dev\verify\r7-obsidian'
$Vault = "$Root\test-vault"; $Prof = "$Root\obsidian-profile"; $Ev = "$Root\evidence"
New-Item -ItemType Directory -Force -Path "$Vault\.obsidian\plugins", "$Vault\Notes", $Prof, $Ev | Out-Null
[IO.File]::WriteAllText("$Vault\Welcome.md", "# Welcome`n`nIsolated fixture for T3-Codian verification.`n", [Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText("$Vault\Notes\Second Note.md", "# Second Note`n`nSelection fixture: alpha beta gamma.`n", [Text.UTF8Encoding]::new($false))
$id = '0123456789abcdef'   # 结构同真实 profile：16 位 hex 键 + path/ts/open；cli=false 保持关闭
$reg = @{ vaults = @{ $id = @{ path = $Vault; ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); open = $true } }; cli = $false } | ConvertTo-Json -Depth 4
[IO.File]::WriteAllText((Join-Path $Prof 'obsidian.json'), $reg, [Text.UTF8Encoding]::new($false))

# 2) 二选一：A 本地构建 / B 应用内 Browse
# A: 预置启用列表 + 部署（先 -DryRun；备份根放临时目录）
[IO.File]::WriteAllText("$Vault\.obsidian\community-plugins.json", '["t-three-codian"]', [Text.UTF8Encoding]::new($false))
pwsh -NoProfile -File .\scripts\deploy-obsidian.ps1 -VaultPath $Vault -BackupRoot "$Root\backups" -DryRun
pwsh -NoProfile -File .\scripts\deploy-obsidian.ps1 -VaultPath $Vault -BackupRoot "$Root\backups"
# B: 保持 $Vault\.obsidian\plugins 为空、不预置 community-plugins.json

# 3) 启动隔离实例（独立 profile + CDP 9239；不碰真实实例）
$Obs = 'D:\Windows\Apps\Communication\Obsidian\Obsidian.exe'
$p = Start-Process -FilePath $Obs -ArgumentList "--user-data-dir=`"$Prof`"", '--remote-debugging-port=9239' -PassThru
# 轮询 http://127.0.0.1:9239/json/list（≤45s）；核对监听 PID/进程树命令行含 $Prof，且真实 PID 未变

# 4) 连接与操作（独立会话；先确认目标是临时 Vault 窗口）
agent-browser --session r7obs connect 9239
agent-browser --session r7obs tab        # title/URL 必须是临时 Vault，而非真实 Vault
agent-browser --session r7obs snapshot -i
# A 首次启动：点“信任仓库作者并启用插件”（英：Trust author and enable plugins）；断言 ribbon T3-Codian 与命令“T3-Codian: 打开聊天面板”
# B：Ctrl+, → 社区插件 → “允许社区插件/退出受限模式”（英：Turn on community plugins）→ “浏览/Browse” → 搜 T3-Codian → Install/Enable
#    预期条目 0.3.2、描述含未人工审核说明；完成后核对 $Vault\.obsidian\plugins\t-three-codian\{main.js,manifest.json,styles.css} 与 community-plugins.json
# 其余断言/截图按目标项（BL-015 smoke / BL-035 素材 / BL-055 远程仅在用户放开 tailnet 后）

# 5) 严格清理：先关本会话，再只停命令行含 $Prof 或 $p.Id 进程树的 Obsidian.exe
agent-browser --session r7obs close      # 不用 close --all（会关其它 Agent 的会话）
Get-CimInstance Win32_Process -Filter "Name='Obsidian.exe'" | Where-Object { $_.CommandLine -like "*$Prof*" -or $_.ProcessId -eq $p.Id } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
& "$env:USERPROFILE\.t3\bin\t3.cmd" auth session list --json   # 若曾连 T3：核对 t3-codian 残留会话 0 条（来自报告 15，本轮未跑）
Remove-Item -Recurse -Force $Root
# 复核：9239 无监听；真实 Obsidian PID 与 $realPids 一致；git status 无未忽略临时文件
```

- 说明：`agent-browser --session` 用法以 `agent-browser --help` 为准（本轮确认存在 `--session` 与按会话 `close`，未实跑）；`t3 auth session list --json` 来自报告 15、本轮未执行。

## 5. 风险与验证缺口

- **并存未实测（首要风险）**：首次运行是 spike；若隔离实例未拿到独立锁或未起 9239，记录失败现象与缺口，不停止真实实例。
- **真实实例干扰**：禁止 `Stop-Process -Name Obsidian`；禁止连接 9222（Chrome 占用）/9333/陈旧 `DevToolsActivePort`；`agent-browser close` 限本会话；隔离窗口会短暂抢占前台焦点。
- **Obsidian CLI 绝不使用**：每用户固定管道已被真实实例占用且 `cli=true`（本机实测管道存在）。
- **自动更新**：隔离 profile 初始加载内置 `obsidian.asar`（1.15.1），小时级更新检查可能向隔离 profile 下载新 asar；清理整个 profile 即可，不影响真实 profile [源码确认]。
- **Browse 慢网**：若一直 loading，记录为环境/验证缺口，不当“目录安装失败”的产品结论；版本 0.3.2 ≠ 分支构建。
- **T3 副作用与成本**：RPC 会产生 `t3-codian` 会话/线程，需清理核对；minimax 请求走用户 provider，可能计费。
- **证据目录**：`ux-evidence/` 未被 gitignore；临时文件仅放 `.autonomous-dev/verify/` 并清理。
- **验证缺口**：① 隔离/真实实例并存与 CDP 9239 附加（本轮未启动；历史仅 `STATUS.md:186,258,437` 文档记录）；② 信任对话框/Browse/Install 的点击路径与选择器未实跑；③ 慢网下 Browse 超时/回退的真实表现未测；④ 本机 minimax 模型目录/ready 未复核；⑤ 稳定版 `v0.1.17` 服务端本机不存在 → BL-056 需另备稳定版 T3；⑥ BL-055 真实 tailnet 仍待用户调整。

## 6. 对 T3-Codian 的启示

- 隔离 profile + 独立 CDP 端口 + 独立 Vault 架构成立：配置全部落在 profile、单实例锁按 userData 划分、CLI 管道冲突可规避。
- BL-015 脚手架应内建：`--session` 隔离、临时 `-BackupRoot`、按 `--user-data-dir` 精确清理、真实 PID 前后比对、中英文标签双匹配、`-DryRun` 先行、证据目录 ignore 检查。
- 目录安装验证与本地构建验证拆成两条路径，避免把 0.3.2 发行版与分支构建混为一谈。

## 关键结论（Key takeaways）

- 就绪判定 **可行**，无硬阻塞；唯一必须现场确认的是隔离实例与运行中真实实例并存（Electron 锁按 userData 划分，证据充分但本轮未实跑）。
- 真实 Obsidian 正在使用且持有每用户 CLI 管道：不用 `obsidian` CLI、不按进程名杀进程、只用 9239 + 独立 `--session`。
- 应用内 Browse/Install 可达：registry 已含 `t-three-codian`、release 0.3.2 资产 200；但本机 raw.githubusercontent.com 极慢，需预留等待并保留 console 证据。
- 信任对话框/受限模式是 UI 门；插件 UI 为中文、新 profile 的 Obsidian 界面默认英文 → 选择器结构与 ARIA 优先、文本双语匹配。
- BL-015 可先行解阻 BL-035 与 Browse 验证；BL-055 仍卡用户 tailnet；BL-056 缺本地稳定版服务端。

## 候选 BACKLOG 项（U / I / E / F / D / M / R → Priority）

| 项 | U | I | E | F | D | M | R | Priority | 理由 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-015 隔离 Vault 验证脚手架（更新，沿用原分） | 4 | 4 | 0.9 | 5 | 2 | 1 | 2 | 14.40 | 前置条件全部核实；把本报告 playbook（会话隔离、临时备份根、信任门与双语文案、真实 PID 比对）固化为脚本与证据模板 |
| 新候选 BL-063 隔离 profile 应用内 Browse→Install 实测（0.3.2） | 4 | 4 | 0.85 | 4 | 2 | 1 | 2 | 10.88 | 关闭“应用内 Browse 安装未实测”缺口（STATE.md:71/98）；registry 与资产已验证，剩余不确定为慢 raw 网络与信任门 UI |
| BL-035 真实截图/GIF（不改分） | 4 | 5 | 0.8 | 4 | 2 | 2 | 2 | 10.67 | 依赖 BL-015 夹具与稳定截图流程 |
| BL-056 稳定版 v0.1.17 实测（不改分） | 4 | 4 | 0.9 | 5 | 2 | 1 | 2 | 14.40 | 本机无稳定版服务端，需先准备二进制/环境 |
| BL-055 远程实机验证（不改分） | 4 | 3 | 0.9 | 5 | 2 | 1 | 2 | 10.80 | 仍依赖用户调整 tailnet |

## 待验证问题

1. 隔离 `--user-data-dir` 实例在真实实例运行时能否拿到独立锁并监听 9239？（首次实跑第一断言）
2. 预写 `obsidian.json` 的 `path/ts/open` 能否让 1.15.1 直接打开临时 Vault，还是需要 UI 确认/迁移提示？
3. 应用内 Browse 在本机慢 raw 网络下的实际耗时，以及是否/何时回退到代理？
4. 从目录安装 0.3.2 后，隔离环境内 T3 RPC 连接与 `minimax-cn/MiniMax-M3.1-Flash` 是否可用（模型目录/ready 状态）？
5. 清理后是否仍有 `t3-codian` 残留会话/临时线程，部署脚本除 `-BackupRoot` 外是否还有其它落盘位置？
