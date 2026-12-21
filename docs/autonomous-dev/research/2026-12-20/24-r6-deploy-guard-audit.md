# 24 — Round 6 部署/回滚脚本安全护栏审计（BL-002）

- 日期：2026-12-20；范围：`scripts/deploy-obsidian.ps1`、`scripts/rollback-obsidian.ps1` 与全仓库引用（`git grep -n -E "deploy-obsidian|rollback-obsidian"`，忽略 `main.js`）。基线 `feat/autonomous-dev` @ `b171910`。
- 方法：只读源码审阅 + 本机 PowerShell 5.1.26100.10248 / 7.6.11 在 `os.tmpdir()` 临时 Vault 动态探测（`powershell.exe` 与 `pwsh` 子进程）。未读写真实 Vault、未改任何脚本/源码/配置；临时目录已清理（探测命令在 Git Bash 误建的 0 字节 `nul` 已删除）。

## 一、现状与风险（证据）

### 1. 默认目标与所有 `$VaultPath` 读取路径
- 两脚本默认值硬编码真实 Vault：`scripts/deploy-obsidian.ps1:3`、`scripts/rollback-obsidian.ps1:3`（`[string]$VaultPath = 'E:\Documents\Obsidian-Vault'`）`[源码确认]`。该字符串出现在公开仓库；其他出现位置均属自主运行守卫或历史记录（§三）。
- deploy 依赖点：`:13-14`（`Join-Path $VaultPath '.obsidian\plugins\...'` 生成目标/旧目录）、`:16-20`（存在性与 `.obsidian` 校验）、`:35`（读 `data.json`）、`:118`（写 `backup-manifest.json` 的 `vaultPath`）、`:172`/`:178`（legacy 备份/删除；`:172` 用 `-Path` 通配，路径含 `[`/`]` 为既有边缘风险，非本轮范围）`[源码确认]`。
- rollback 依赖点：`:12`（`Join-Path`）、`:14-19`（Vault 校验）；`:21` `if (-not $BackupDir)` 只判空、不判空白 `[源码确认]`。
- 空/空白行为（`[亲自验证]`，临时目录）：
  - `-VaultPath ''`：两脚本均在 `Join-Path` 抛通用错误 `Cannot bind argument to parameter 'Path' because it is an empty string.`（5.1/7.6 排版不同），非显式守卫消息。显式 `-VaultPath $null` 绑定为 `''`，同样报错。
  - `-VaultPath '   '`：`Join-Path '   ' '.obsidian\plugins\t-three-codian'` 两版本均得 `\.obsidian\plugins\t-three-codian`（当前驱动器根相对）。`Test-Path -LiteralPath '   '` 在 5.1 为 `True`（当前目录）、7.6 为 `False`；实际 deploy 在 pwsh 7 于 `:17` 报 `Vault directory does not exist`，PS 5.1 走到 `:20` 报 `does not look like an Obsidian Vault`。必须由守卫在首个 `Join-Path` 前拦截。
  - rollback `-BackupDir '   '` 绕过 `:21`，报 `Backup manifest missing:    \backup-manifest.json`（双版本，`[亲自验证]`；可选一并改 `IsNullOrWhiteSpace`）。
- 相对路径与尾斜杠必须保留（`[亲自验证]` 5.1/7.6）：`Set-Location <temp>` 后 `-VaultPath 'vault'` 与 `'vault\'` 的 `-DryRun` 均成功，输出 `Target plugin dir: vault\.obsidian\plugins\t-three-codian`；绝对路径尾 `\` 正常（无双斜杠）。manifest 记录原始传入值（`:118`）。

### 2. PowerShell 5.1 / 7 兼容性与方案比较（均 `[亲自验证]`，5.1.26100.10248 / 7.6.11）
- `[IO.Path]::GetFullPath` **不适合**解析 `-VaultPath`：相对路径按 `[Environment]::CurrentDirectory` 解析，而 `Set-Location` 不更新它——`Set-Location <temp>\vault` 后 `GetFullPath('vault')` 两版本都返回进程起始目录 `e:\Projects\T3-Codian\vault`，但现有 `Test-Path -LiteralPath 'vault'` 按 PowerShell 当前位置解析。改用 `GetFullPath` 会静默改变相对路径语义，还可能把继承的小写盘符 `e:` 写入输出/manifest；报错与非法字符容忍度也分叉（`'C:\tmp\a<b'`：5.1 抛 `Illegal characters in path.`，7.6 返回路径）。若需解析展示，用 `$PSCmdlet.GetUnresolvedProviderPathFromPSPath($VaultPath)`（两版本均按 PowerShell 当前位置解析且支持不存在叶路径；`[CmdletBinding()]` 已在两脚本 `:1`）。`[string]::IsNullOrWhiteSpace`、`[IO.Path]::IsPathRooted` 两版本一致。
- `[IO.DriveInfo]` 不应用于守卫：`::new('C:\tmp\v')` 可返回 `C:\`，但相对/空白路径抛异常且 5.1/7.6 文案不同；守卫无需访问驱动器元数据（对未就绪/可移动/网络盘还有阻塞风险，`[推测]`）。
- `[Parameter(Mandatory=$true)]` 不满足验收 1：缺失只报通用 `Cannot process command because of one or more missing mandatory parameters: VaultPath.`（无提示/测试库提醒）；`-VaultPath ''` 报绑定错误；`-VaultPath '   '` 直接通过绑定并继续执行（实测 `mand bound value=[   ]`）。应采用 `[string]$VaultPath = ''` + 显式 `IsNullOrWhiteSpace` 守卫，使缺失/空/`$null`/空白统一报错。
- 注释帮助：头注释块（`.SYNOPSIS/.DESCRIPTION/.PARAMETER/.EXAMPLE/.NOTES`）位于 `[CmdletBinding()]` 之前时，`Get-Help <script> -Full` 与 `<script> -?` 在 5.1/7.6 均正确解析（LF 与 CRLF 临时副本均验证）。两脚本当前无 BOM 且纯 ASCII（`od`：首字节 `5b 43 6d 64`）；文案保持 ASCII 以免 5.1 按 ANSI 解码无 BOM UTF-8。`.gitattributes:4-5` 要求 `*.ps1` 工作树 CRLF（`git ls-files --eol`：index LF / worktree CRLF）`[源码确认]`。

### 3. 必须保留的既有行为（临时 Vault 双版本实测，`[亲自验证]`）
- `-DryRun`：部署/回滚均零写入（哈希前后一致、临时 `BackupRoot` 不创建）；deploy 输出 `DRY RUN (zero writes performed)`、目标目录、计划备份、data.json 键、legacy 状态、产物字节/SHA-256（`deploy:76-89`）。注意 deploy `-DryRun` 在 legacy 拒绝（`:91-93`）之前 `exit 0`，即使存在 legacy 目录且未传 `-MigrateLegacy` 也只显示 `Migrate legacy : False`（现有行为）。
- 已有插件目录（含 `main.js/manifest.json/styles.css/data.json`）真实部署：备份 4 文件到 `<BackupRoot>\t-three-codian-<时间戳>\` + `backup-manifest.json`（5 文件），逐文件 SHA-256（`deploy:95-126`）；目标 `data.json` 不变；三产物哈希等于仓库文件（`:135-138`）；`targetVersion` 取自 `manifest.json`（0.3.2）。
- 新装（无插件目录）与空插件目录：不创建备份目录/manifest，输出 `none (fresh install)`，写入 3 文件（`deploy:97-126`）。
- legacy：不带 `-MigrateLegacy` 的真实部署在写入前拒绝（`:91-93`，新目录与 BackupRoot 均未创建）；带 `-MigrateLegacy` 备份旧目录到 `<BackupRoot>\t3-codian-legacy-*`、复制 `data.json` 到新目录并删除旧目录（`:169-180`）。
- 回滚：`-Latest` 按目录名倒序选含 `backup-manifest.json` 的最新备份（`rollback:28-36`），预检全部条目 SHA-256 与叶子名（`:51-63`），恢复后二次校验（`:77-85`）；无选择器与备份根缺失均明确报错（`:21-27`）；`-DryRun` 零写入（`:65-73`）。单文件备份（仅 `data.json`）在两版本下 `files` 均序列化为 JSON 数组（运行时 `System.Object[]`），`-Latest` 恢复 1 文件成功——无单元素数组退化；`ConvertTo-Json -AsArray` 在 5.1 不存在，勿用。
- 两脚本 `-BackupRoot` 默认取 `$env:LOCALAPPDATA\T3-Codian\backups`（`deploy:4`、`rollback:5`）；动态测试必须显式覆盖为临时目录。

## 二、建议方案（不实施，供 Wave B）

### 1. 显式 `-VaultPath` 守卫（推荐） vs `-AllowRealVault`
- **推荐：强制显式 `-VaultPath`，不引入 `-AllowRealVault`。** `-AllowRealVault` 若要有意义，必须保留默认真实路径或内置黑名单/环境变量来源，前者违反验收 1 且重新公开个人路径，后者无法可靠识别“真实 Vault”；用户显式键入 `-VaultPath` 本身即确认动作。两脚本参数行改为 `[string]$VaultPath = '',`（删除真实路径），在 `$ErrorActionPreference = 'Stop'` 之后、任何 `Join-Path` 之前加入（两脚本可共用同一消息）：
```powershell
if ([string]::IsNullOrWhiteSpace($VaultPath)) {
  throw "Missing required -VaultPath. Pass -VaultPath <path-to-vault> explicitly; use a throwaway test vault unless you really intend to update your real Obsidian vault (target plugin folder: <vault>\.obsidian\plugins\t-three-codian)."
}
```
- 不使用 `GetFullPath`；不 trim 非空路径（保持现有语义）。DryRun 的 `Target vault` 用原始传入值即可（解析非必需）。

### 2. `-DryRun` 输出（保留既有行，新增提示）
```text
[deploy-obsidian] DRY RUN (zero writes performed)
  WARNING: A real run writes into the plugin folder shown below. Unless this is a throwaway test vault, it modifies your real Obsidian vault; keep -DryRun or point -VaultPath at a test vault.
  Target vault     : <VaultPath>
  ...既有字段保持不变...
```
rollback 用 `WARNING: A real run restores backup files into the plugin folder shown below. Unless this is a throwaway test vault, it modifies your real Obsidian vault.`；两脚本文案均含 `test vault` 与 `real Obsidian vault` 以利契约测试；`DRY RUN (zero writes performed)` 原样保留。

### 3. 注释帮助块（置于 `[CmdletBinding()]` 之前，纯 ASCII）
- deploy：`.SYNOPSIS`（部署 T3-Codian 到 Obsidian Vault）；`.DESCRIPTION`（写 `<vault>\.obsidian\plugins\t-three-codian`、备份+SHA-256、`-VaultPath` 必填无默认）；`.PARAMETER`：`VaultPath`（必填，优先测试库）、`BackupRoot`（默认 `%LOCALAPPDATA%\T3-Codian\backups`）、`MigrateLegacy`（备份并删除 `t3-codian` 旧目录、迁移 `data.json`）、`DryRun`（零写入）；`.EXAMPLE` `pwsh -NoProfile -File .\scripts\deploy-obsidian.ps1 -VaultPath 'C:\path\to\test-vault' -DryRun`；`.NOTES`（Windows PowerShell 5.1 / PowerShell 7+；不改目标 `data.json`）。
- rollback：`.SYNOPSIS`（从备份回滚插件）；`.DESCRIPTION`（预检并恢复 manifest 条目、SHA-256 校验）；`.PARAMETER`：`VaultPath`（必填，同上）、`BackupDir`、`BackupRoot`、`Latest`（选最新备份）、`DryRun`；`.EXAMPLE` `pwsh -NoProfile -File .\scripts\rollback-obsidian.ps1 -VaultPath 'C:\path\to\test-vault' -Latest -DryRun`；`.NOTES`（同上兼容性与默认备份根）。

### 4. README 调用方式（EN/ZH 同步）
`README.md:102` 与 `README.zh-CN.md:102`（安装方式 C 段落）改为：兼容 Windows PowerShell 5.1 与 PowerShell 7；**必须显式传 `-VaultPath`（无默认目标）**，除非确需更新真实 Vault，否则请指向临时测试库；给出示例（两语言代码块相同，仅说明文字语言不同），保留现有 `-MigrateLegacy` 说明与标题/表格结构：
```powershell
pwsh -NoProfile -File scripts/deploy-obsidian.ps1 -VaultPath 'C:\path\to\test-vault' -DryRun
pwsh -NoProfile -File scripts/deploy-obsidian.ps1 -VaultPath 'C:\path\to\test-vault'
pwsh -NoProfile -File scripts/rollback-obsidian.ps1 -VaultPath 'C:\path\to\test-vault' -Latest
```
`CHANGELOG.md:5` `[Unreleased]` 追加护栏/帮助/警告条目；不改 `CHANGELOG.md:147`（0.1.0 历史）。

## 三、引用清单：需更新 vs 历史记录
| 位置 | 性质 | 处理 |
| --- | --- | --- |
| `README.md:102`、`README.zh-CN.md:102` | 当前安装文档 | 更新（§二.4）`[源码确认]` |
| `CHANGELOG.md:5` / `:147` | `[Unreleased]` / 0.1.0 历史 | 追加 / 不改 `[源码确认]` |
| `docs/releases/2026-11-28-m7-m8-acceptance-report.md:64,74-78,86,91,95-97`、`docs/releases/2026-12-19-v0.3.0-release-report.md:129` | 历史发布报告（含真实 Vault 命令与默认行为） | 保留不改，不作当前用法引用 `[文档描述]` |
| `docs/STATUS.md:174,179,187,270,327,471` | 历史状态/审计 | 保留不改；新轮次由协调者追加 `[文档描述]` |
| `docs/autonomous-dev/{BACKLOG.md:24,RESEARCH.md:47,STATE.md:59,journal/2026-12-20.md:34}` 与 `research/2026-12-20/{07:46,55-56,15:20,45-46,84,90,102,20:54}` | 研发过程记录 | 历史研究不改；BACKLOG/STATE 由协调者更新 `[文档描述]` |
| `CONTRIBUTING.md:11`、`docs/WORKFLOW.md:81` | 通用 Vault 规则 | 无脚本引用，无需改（`SECURITY.md`/`docs/TESTING.md` 无引用）`[源码确认]` |
| `scripts/autonomous-dev/policy.mjs:435`、`install-scheduled-task.ps1:41`、`prompt.md:15` | 自主运行守卫/提示（本轮禁改） | 保留 `[源码确认]` |

## 四、测试矩阵（Vitest 静态契约 + pwsh 动态）
安全前置：动态测试只建 `mkdtemp(join(os.tmpdir(),'t3-deploy-'))` 临时 Vault，始终传 `-BackupRoot <temp>`；**“省略 `-VaultPath`”用例必须先静态断言脚本无 `Obsidian-Vault` 字面量且含守卫再 spawn，不得对旧脚本执行（旧脚本 `-DryRun` 也会读取真实 Vault `data.json`）**；spawn 设 ≤30s 超时，`finally` 清理；绝不读写真实 Vault。
| # | 场景 / 操作 | 期望 | 版本 |
| --- | --- | --- | --- |
| T1 | 静态：两脚本源码 | 无 `Obsidian-Vault`/`E:\` 字面量；`$VaultPath = ''`；`IsNullOrWhiteSpace` 在首个 `Join-Path` 前；守卫消息含 `-VaultPath <path-to-vault>`、`test vault`；ASCII 无 BOM；帮助关键字齐全且位于 `[CmdletBinding()]` 前；无 `??`/`-AsArray` 等 7 专有用法 | 任意 |
| T2 | 省略 `-VaultPath`（前置静态通过后，含 `-DryRun`） | 退出≠0，消息含 `Missing required -VaultPath`、`-VaultPath <path-to-vault>`、`test vault`；零写入 | pwsh + powershell.exe |
| T3 | `-VaultPath ''`、`'   '`（deploy 与 rollback，`-DryRun`） | 同上守卫消息；不再出现通用 `Join-Path` 错误或 5.1/7 分叉 | pwsh + powershell.exe |
| T4 | 临时 Vault（4 文件 + data.json 哨兵）+ `-DryRun` | 退出 0；输出 `DRY RUN (zero writes performed)`、`WARNING`、`test vault`、`Target vault`、`Target plugin dir`；哈希不变、BackupRoot 未创建 | pwsh + powershell.exe |
| T5 | 同 T4 真实部署 | `DEPLOY SUCCEEDED`；三产物哈希=仓库；`data.json` 不变；备份含 4 文件+manifest（SHA、`vaultPath` 正确） | pwsh + powershell.exe |
| T6 | 新装（无插件目录）与空插件目录 | 退出 0；无备份目录；`none (fresh install)`；写入 3 文件 | pwsh（+5.1 可选） |
| T7 | legacy 目录：不带 / 带 `-MigrateLegacy` 真实部署 | 不带：失败且含 `-MigrateLegacy`、新目录/BackupRoot 不存在；带：成功、旧目录删除、`t3-codian-legacy-*` 备份、新 `data.json` 来自旧目录 | pwsh + powershell.exe |
| T8 | deploy 后 rollback `-Latest`；rollback `-DryRun`；rollback 无选择器 / 无备份根 | `-Latest` 恢复原哈希与 data.json；`-DryRun` 零写入含 WARNING/test vault；无选择器与无备份根明确报错 | pwsh + powershell.exe |
| T9 | 单文件备份（仅 data.json）`-Latest` 回滚 | 成功；manifest `files` 为数组 | pwsh + powershell.exe |
| T10 | 相对路径回归：`Set-Location <temp>` 后 `-VaultPath vault`/`vault\`、绝对尾 `\` | `-DryRun` 成功且解析到同一临时 Vault、零写入（防误用 `GetFullPath`） | pwsh + powershell.exe |
| T11 | `Get-Help` / `-?` | Synopsis 与参数名解析成功，含 `VaultPath` | pwsh + powershell.exe（可用时） |
| T12 | 文档契约：README EN/ZH、CHANGELOG | Option C 含 `-VaultPath` 与 `test-vault` 示例、两语言代码块一致、`[Unreleased]` 有护栏条目、当前 README 无真实 Vault 路径 | 任意 |

## 五、结论
- 关键要点：
  1. 两脚本公开硬编码真实 Vault 默认路径，空/空白 `-VaultPath` 分别落到通用 `Join-Path` 错误与 5.1/7 分叉行为；守卫必须在首个 `Join-Path` 前 `[源码确认][亲自验证]`。
  2. `[Parameter(Mandatory)]` 给不出验收所需消息；采用 `[string]$VaultPath = ''` + `IsNullOrWhiteSpace`，不引入 `-AllowRealVault`。
  3. 不要用 `[IO.Path]::GetFullPath` 解析 `-VaultPath`（`Set-Location` 不更新进程 CWD，会破坏现有相对路径语义）；确需解析用 `$PSCmdlet.GetUnresolvedProviderPathFromPSPath`。
  4. 注释帮助与双版本兼容已实测可行；备份/SHA-256/`data.json` 保护/MigrateLegacy/DryRun 零写入/`-Latest` 回滚均已用临时 Vault 在 5.1 与 7.6 复核，必须保持。
  5. 只需更新 `README.md:102`、`README.zh-CN.md:102` 与 `CHANGELOG.md` `[Unreleased]`；历史报告、STATUS 与研发记录不回写。
- 建议 BACKLOG（7 项评分 U/I/E/F/D/M/R，`Priority = U×I×E×F/(D+M+R)`）：
  - **BL-002**（现有，确认本轮）：U4 I5 E1 F5 D1 M1 R1 = **33.33** — 消除默认真实 Vault 路径与误写风险；范围含守卫、注释帮助、DryRun 警告与双版本测试（证据：本报告 §一、§二）。
  - **新增 BL-052（可选低优先）**：rollback `-BackupDir` 空白守卫（`IsNullOrWhiteSpace`）：U2 I2 E1 F3 D1 M1 R1 = **4.00** — `-BackupDir '   '` 拼出 `\backup-manifest.json` 错误误导；本轮顺手实现或在 T2/T3 增加用例，否则另立小任务。
- 待验证/待决问题：
  1. 是否接受“非空但首尾带空格的路径不 trim”（Windows 会裁剪尾部空格，前导空格路径通常失败）；建议不额外处理。
  2. 是否确认不引入 `-AllowRealVault`（本报告推荐；若用户想要二次确认，须另行定义真实 Vault 识别来源，避免重新硬编码路径）。
  3. DryRun 的 `Target vault` 显示原始传入值还是解析后绝对路径（建议原始值；解析只用 `$PSCmdlet.GetUnresolvedProviderPathFromPSPath`）。
  4. rollback `-BackupDir` 空白是否并入 BL-002 验收（建议并入 1 行守卫，不阻塞主任务）。
  5. deploy `-DryRun` 在存在 legacy 目录且未传 `-MigrateLegacy` 时仍 `exit 0` 是否保留（建议保留现状，变更需单独评审）。
