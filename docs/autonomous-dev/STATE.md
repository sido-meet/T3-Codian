# STATE — 当前研发状态

> 新会话从这里恢复，不要依赖旧对话。最后更新：2026-12-20（第 1 天，迭代 6 完成）

## 概览

- 计划：100 天自主研发（2026-12-20 → 2027-03-29），当前 **第 1 / 100 天**
- 阶段：**迭代 6 完成**；下一轮 = 迭代 7（用户 2026-12-20 指示：用 `minimax-m3.1-flash` 做实机验证、搭建评测、验证 KV cache 与工具调用）
- 分支：`feat/autonomous-dev`（从 `origin/main` @ `510c56c` 切出）
- 产品方向（2026-12-20 用户确认）：**方向 A —— 尽可能使用 T3 Code 作为 Agent 后端，不自研直连 Agent 后端；插件专注 T3 Code 到 Obsidian 的适配层**（详见 `docs/adr/0010`、`DECISIONS.md` D-006）
- **上架状态（2026-12-20 实测）**：官方 `obsidianmd/obsidian-releases` 的 `community-plugins.json:82483-82489` 已含 `t-three-codian`（镜像提交 `6262d93b10`，2026-12-20T04:21:38Z）；目录页 <https://community.obsidian.md/plugins/t-three-codian> 返回 200（0.3.2、MIT、Desktop only、Obsidian 1.7.2+、Health Excellent / Review Satisfactory）；条目注明 “has not been manually reviewed by Obsidian staff”。README 已修正为已列入目录（安装：Settings → Community plugins → Browse）。**应用内 Browse 安装未在隔离 Obsidian 实测（验证缺口）**；合并 PR #82 前目录页仍渲染 `main` 的旧 README（含“尚未上架”）。
- 提交（已推送至 **PR #82** <https://github.com/sido-meet/T3-Codian/pull/82>，`feat/autonomous-dev` → `main`，用户 2026-12-20 授权；未合并）：
  - `73a7dfc` `fix(context): report unreadable sources as unavailable`（迭代 1）
  - `76d9c67` `chore(autonomous-dev): bootstrap 100-day autonomous development system`（迭代 1）
  - `3c8d93a` `fix(vault): honor the high-risk toggle when the project path is empty`（迭代 2）
  - `0cb3f17` `docs(readme): correct vault guard, edit, and privacy claims`（迭代 2，BL-001）
  - `4d73a2c` `fix(vault): fail closed for new CLI-fallback threads on overlapping vaults`（迭代 3，BL-049）
  - `06d017b` `feat(remote): add experimental remote T3 Code pairing and RPC connection`（迭代 5，BL-052 phase 1）
  - `9b85c9e` `fix(scripts): require explicit vault path and refresh onboarding docs`（迭代 6，BL-002 + BL-003 + BL-005）
  - 其余文档/记录提交：`b5df62f`、`9e4a979`、`ca20fc3`、`01c8e80`、`15498fb`、`b171910`；迭代 6 记录提交见 `git log -1`
- 远程/PR：PR #82 在 `b171910` 时 CI 双平台通过；迭代 6 新提交（`9b85c9e` + 记录提交）会再次触发 CI，下一轮开头核查。

## Checkpoint（均已验证）

### 迭代 1（已完成）
- [x] 环境与仓库审计；从 `origin/main` 切出 `feat/autonomous-dev` 并取消 upstream 跟踪
- [x] 建立 `CLAUDE.md`、3 个 Skills、4 个 Subagent 定义、Hooks、`docs/autonomous-dev/` 持久化记忆、调度器脚本（计划任务**未注册、未启用**）
- [x] 20 个具名子 Agent 调研波次 → 20 份报告（`research/2026-12-20/01–20`）；R1-02 Context Pack `unavailable` 修复 + 独立审查/QA 复核

### 迭代 2（已完成）
- [x] **BL-001 README/zh-CN 真相修正**（`0cb3f17`）：重叠 Vault 阻止规则、解锁路径（仅 Vault 根重叠 + 高风险插件开关）、Agent 写入 vs 用户主动插入、`data.json` 持久化字段、Skills 面板 lstat 检查与写入披露、移除 `decisions/openQuestions` 宣称、RPC/CLI 默认权限差异、FAQ 步骤与术语；英中各 8 处一致
- [x] **高风险开关空路径修复**（`3c8d93a`）：`threadBlocksSending` 空 `projectPath` 分支遵守 `allowVaultNonApproval`；新增回归测试（先红后绿）
- [x] **T3 Code server 能力复核**（`research/2026-12-20/21-t3-server-capabilities.md`）→ `docs/adr/0010`（Accepted）、`DECISIONS.md` D-006、BACKLOG BL-050～BL-054

### 迭代 3（已完成）
- [x] **BL-049 修复**（`4d73a2c`）：CLI 降级 + 重叠 Vault + 非高风险时新会话 fail-closed（视图禁用发送 + 横幅/按钮 title/权限 Chip「受限」/弹层/工作区标签；`T3BackendManager.executeSend` 抛出 `VaultSecurityError` 第二道防线）；已有 `approval-required` CLI 线程仍可发送；高风险开关可解锁；`resolveStatusBanner` 支持 `blocksVaultMessage` 并在 `fallback-cli` 保留重试

### 迭代 4（已完成）
- [x] **BL-050 双机远程连接 spike**（`research/2026-12-20/22-t3-remote-spike.md`）：经 SSH 反向隧道 + 正确 SNI/Host 验证 descriptor → `/oauth/token` → `/api/auth/session` → `websocket-ticket/rpc` → `wss /ws` 101；发现两台机器分属不同 tailnet，真实 tailnet 直连需用户调整共享；清理完成（Serve 映射/会话/临时文件）

### 迭代 5（已完成）
- [x] **BL-052 phase 1 远程连接 MVP**（`06d017b`）：`src/t3/remote.ts`（origin 校验、配对输入解析、远程错误分类）；discovery/auth/backend-manager/rpc-backend/main/settings-tab/view 远程分支（禁本机 CLI/降级、显式 projectId、禁发本机 cwd、远程 workspaceRoot 隔离、内存会话跨瞬时断线保留）；README/zh 远程（实验性）章节与隐私披露；CHANGELOG `[Unreleased]`
- [x] 独立复核：QA pass-with-gaps、Reviewer approve-with-fixes（F1–F8 全部修复）→ 复审 approve；门禁 37 文件 / 316 用例，87.39 / 80.50 / 90.07 / 87.39，`main.js` 282,801 B

### 迭代 6（已完成，提交 `9b85c9e`）
- [x] **BL-002 部署/回滚脚本安全护栏**：两脚本删除默认 Vault 路径（`[string]$VaultPath = ''`），`IsNullOrWhiteSpace` 守卫在首个 Vault `Join-Path` 之前；纯 ASCII 注释帮助（`Get-Help` PS 5.1/7 均可用）；`-DryRun` 保留原输出并新增 `WARNING` 与 `Target vault`；rollback `-BackupDir` 空白显式走 `-Latest`/报错路径；既有备份/SHA-256/`data.json`/`-MigrateLegacy`/`-Latest` 行为保留；PS 5.1 与 7.6 各 23/23 隔离临时库校验通过
- [x] **BL-003 上手文档 + 目录上架修正**：README 英中（各 289 行、26 标题（1/13/12）、10 配置行 / 8 排障行、4 个逐字节一致代码块）：T3 Code 安装渠道（桌面端/包管理器/CLI）、Agent 登录、协议 v2 自检（10 行带 try/catch PowerShell 片段，PS 5.1/7 实测；macOS/Linux 说明）、安装后自检清单、远程模式 caveat 与配对需先打开侧栏、`t3 project add <path>`、实际中文报错文案、移除 `3425`、账号/Provider 费用披露、插件不安装/更新 T3 Code/Agent/Node.js、独立项目声明、开发命令补 `lint:obsidian`；社区目录已上架修正（`### Option A — Community plugins (recommended)` + B BRAT / C Manual / D From source，删除旧 `### Community Plugins` 与全部 “not listed / 尚未上架”，注明条目未人工审核）
- [x] **BL-005 贡献表面修复**：英文 `CONTRIBUTING.md`（五门禁表、准确 CI 附加步骤（npm audit / artifact check / gitlink guard）、分支命名五类、Conventional Commits、TDD、发布流程仅维护者、Windows coverage 用 PowerShell 提示、欢迎中文提交）；新增 `SECURITY.md`（如实声明本仓库 GitHub 私密漏洞报告未启用、仅联系 GitHub `@sido-meet`、上游 T3 Code 漏洞归 `pingdotgg/t3code`、无邮箱/SLA/赏金、范围与善意研究）；英文 issue 表单（占位符 `1.15.1` / `0.1.18-nightly.20261219.6491` / `0.3.2`（绑定 manifest.version）、`t3 --version` 提示、`prd-reference` 可选、无 `MVP v0.1`、欢迎中文提交、macOS 快捷键）与英文 PR 模板（五门禁）；修复 4 处 `file:///`（`CONTRIBUTING.md` 随重写、`docs/TESTING.md:11` → `../AGENTS.md`、`docs/WORKFLOW.md:92` → `STATUS.md`）
- [x] `CHANGELOG.md` `[Unreleased]` 同步（目录上架、SECURITY、测试、部署脚本、上手文档、贡献表面）；未改版本号/未声称发布
- [x] 新测试 53 条：`tests/deploy-script.test.ts`（11 静态 + 7 动态；动态仅 `win32 && pwsh`，每用例临时 fixture 仓库（复制脚本 + manifest/styles + 合成 main.js），显式 90s 超时，省略 `-VaultPath` spawn 前先过静态安全前置）；`tests/onboarding-surface.test.ts`（35 条：断链/五门禁/相对链接可达/YAML 结构/占位符/EN-ZH 对称/SECURITY/README 关键内容/CHANGELOG）
- [x] **20 子 Agent 波次**：Wave A 8 审计/研究（报告 23–30）→ Wave B 7 实现/测试 → Wave C 5（独立 Reviewer、QA、事实核查、链接/对称检查、首次使用 UX 审读）。Reviewer 首轮 **request-changes**（3 阻断：动态测试 5s 超时、CI 测试先于构建缺 `main.js`、Linux pwsh 反斜杠路径）→ 全部修复后复审 **approve**；QA 首轮 **FAIL**（同一超时）→ 修复后 **pass-with-gaps**（残余仅 D3 Branch 80.48% 记录、无桌面 UI 验证）；事实核查 P1–P5（项目 ID 本机 RPC 说明、`t3` 查找顺序、`t3 project add`、CONTRIBUTING CI 措辞、`npx`/test-vault/macOS 快捷键）→ 全部修复并复核确认；链接/对称复检 **PASS**
- [x] 最终门禁（PowerShell 7.6.11，2026-12-20）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning（`src/settings-tab.ts:6`）；test:coverage **39 文件 / 369 用例全过**，**87.39% Stmts / 80.48% Branch / 90.07% Funcs / 87.39% Lines**；build + verify-bundle 通过 `main.js` **282,801 B**（未变；门禁 294,912 B，余量 12,111 B / 4.11%）；`src/**` 无改动

## 下一步操作（供下一会话直接执行）

1. `git fetch origin`，确认 PR #82 最新提交 CI（`pull_request_read` include checks）；`node scripts/autonomous-dev/runner.mjs status`；检查 `origin/main` 是否有新提交。
2. **迭代 7（用户 2026-12-20 直接指示，最高优先）**：用 `minimax-m3.1-flash`（本机 T3 Code 的 codex provider 模型 `minimax-cn/MiniMax-M3.1-Flash`）做实机验证 + 搭建评测 + 验证 KV cache 与工具调用：
   - 已核实线索：`src/t3/protocol-v2.ts:345-347` 已解析 `tokenUsage.inputTokens/cachedInputTokens/outputTokens`；上游旧镜像 `usage.ts`/`providerRuntime.ts` 存在 `cachedInputTokens`/`cacheRead`/`cacheWrite`；`t3 thread start --provider codex --model minimax-cn/MiniMax-M3.1-Flash --wait --json` 可用（CLI help 已核实）；本机 T3 server `127.0.0.1:3773`（`0.1.18-nightly.20261219.6491`，协议 2）。
   - 建议先做只读探测：当前 provider 目录里 minimax 模型 slug、`t3 thread`/`show --json` 输出字段（是否含 tokenUsage/cachedInputTokens、tool call 事件）、是否有可用的临时项目（`t3 project add`/`remove` 清理）。
   - 候选交付：可复现的评测脚手架（隔离临时项目目录 + 测试 Vault；经 T3 CLI 或 WebSocket RPC 驱动；测量 TTFT、总时长、token 用量、`cachedInputTokens` 命中率（KV cache）、工具调用—审批往返（`runtime-request` 响应）；清理评测项目/线程/会话并记录残留）；结果写入 `EVALUATION.md` 并新增任务 BL-061。
   - 用户已授权（2026-12-20 明确要求实机验证/评测/工具调用/KV cache）；不得触碰真实 Vault；尽量只读/临时目录，清理副作用，若产生费用如实记录（minimax 走用户自己的 T3 provider）。
3. 每轮流程严格按 `.claude/skills/autonomous-dev/SKILL.md`：20 子 Agent（按任务规模调整波次）+ 独立 Reviewer/QA + 门禁 + 更新 STATE/journal/BACKLOG/EVALUATION + 本地 commit + 推送到 `feat/autonomous-dev`（PR #82）。
4. 迭代 7 之后候选（按 BACKLOG 优先级）：BL-004 配置类错误横幅「打开设置」（25.33）、BL-006 Plan 模式入口（20.00）、BL-012 标题祖先链（19.00）、BL-014 错误分类/诊断（18.00）、BL-007 SEC-1 净化边界（18.00）、BL-008 覆盖率门禁、BL-051 只读服务状态引导、BL-055 远程实机验证（依赖用户调整 tailnet）、BL-036/041 旧文档与细节修正、BL-058/059/060。
5. 第 7 天（2026-12-26）生成周报 `weekly/2026-W52.md` 并重新审视方向；第 100 天（2027-03-29）写 `FINAL.md` 并停止调度。

## 阻塞事项

- Issue #60（原生工具桥）：上游 `thread.create` 仍不能内联外部 MCP / toolProvider；路径 2（项目级 `mcpServers` + `tools.list` 可用，插件随包只读 stdio MCP server，由用户显式登记）见 BL-026，尚未 spike。
- PR #67（secret scanning gate）与 `main` 冲突（CONFLICTING/DIRTY）；`main` 无 secret-scan/分支保护；`release.yml` 发布前不跑门禁（BL-010 待做）。
- 桌面实机验证缺口（隔离 Vault playbook 见 `research/2026-12-20/15-runtime-verification-capability.md`，尚未执行）；仓库无 `test-vault/` 模板；`docs/images/` 无真实截图。
- 应用内 Obsidian **Browse → Install** 从社区目录安装未实测（registry 条目与目录页已验证）。
- 社区目录页当前渲染 `main` 旧 README（仍写“尚未上架”）；合并 PR #82 后需复查页面刷新与 `blob/main/SECURITY.md` 链接。

## 待用户授权 / 待确认（不要自行执行）

| 事项 | 需要的授权 | 状态 |
| --- | --- | --- |
| 推送 `feat/autonomous-dev` 分支 / 创建 PR | 推送远程与 PR 操作 | **已完成（用户授权后）**：分支已推送，PR [#82](https://github.com/sido-meet/T3-Codian/pull/82) 已创建（未合并） |
| 合并 PR #82 到 `main` | 用户独占的 PR 合并权 | 等待用户审阅合并；合并后目录页 README 与 `SECURITY.md` 链接才会更新 |
| 合并开放 PR #67 | 用户独占的 PR 合并权 | 待用户处理；与 main 有冲突 |
| 安装/启用 Windows 计划任务 `T3-Codian-AutonomousDev` + 预算档位 | 安装并启用长期后台调度任务 + 预算确认 | **用户 2026-12-20 决定：不启用、不设预算**，继续当前会话 `/loop` 自循环；脚本/试运行/风险说明保留在 `SCHEDULER.md`（将来需要跨会话自动运行时再启用） |
| 社区目录 listing 元数据 / 人工审核状态 | 用户 Obsidian 账号 | 已列入官方目录（2026-12-20）；listing payment type（可能应为 Optional payment）、分类、截图与完整扫描明细归用户账号（BL-032） |
| 启用 GitHub 私密漏洞报告 | 仓库设置（维护者权限） | 当前 `enabled:false`；SECURITY.md 已如实说明仅联系 `@sido-meet`；启用后更新 SECURITY.md |
| 打 tag / 发布新版本 | 用户独占发布权（AGENTS.md §12） | 未计划；当前 0.3.2 + `[Unreleased]`；建议 PR #82 合并后再准备 0.4.0/BL-010/BL-032 |
| 真实同 tailnet 远程连接验证（BL-050/BL-055） | 用户把两台设备加入同一 tailnet/双向共享并启用 MagicDNS | 待用户调整 Tailscale 共享；协议链路已由 SSH 隧道 spike 验证 |
| 产品方向：T3 Code 依赖 | **已确认方向 A（2026-12-20）** | 已决；记录在 `docs/adr/0010` 与 `DECISIONS.md` D-006 |

## 团队与工具

- 迭代 1：20 个具名子 Agent 调研波次 + 独立 reviewer/qa；迭代 2：3 个具名子 Agent + 1 researcher；迭代 3：Reviewer + QA；迭代 4：主协调者 + reviewer/qa；迭代 5：Reviewer + QA；迭代 6：**20 个子 Agent**（Wave A 8 审计/研究、Wave B 7 实现/测试、Wave C 5 独立审查/QA/事实核查/链接/UX）。
- 报告归档：`docs/autonomous-dev/research/2026-12-20/`（01–33）。
- 调度器：`scripts/autonomous-dev/`；操作手册与风险说明：`docs/autonomous-dev/SCHEDULER.md`（未注册、未启用；用户选择不设预算）。
- 运行时状态：`.autonomous-dev/`（gitignored）。

## 迭代 6 遗留观察（非阻塞）

- **覆盖率**：Branch 80.48%（较迭代 5 的 80.50% -0.02pp；`src/**` 无改动，per-file 100% 阈值通过；基线记录以实测 80.48% 为准，BL-008 统一门禁时处理）。
- **应用内 Browse 安装未实测**：registry 条目、目录页 200 已验证；隔离 Obsidian 的 Browse 搜索/安装留待桌面实机验证（BL-015/BL-035/BL-056）。
- **合并后复查**：`bug_report.yml:11` 的 `https://github.com/sido-meet/T3-Codian/blob/main/SECURITY.md` 在 PR #82 合并前 404；社区页 README 仍显示 main 的旧“尚未上架”文本。
- **历史归档与旧文档**：`docs/research/**`、`docs/superpowers/plans/**`（旧）仍有 27 处 `file:///`；README 链接的 `docs/PRD.md`/`ARCHITECTURE.md`/`TESTING.md`/`WORKFLOW.md` 仍有 `3425`/`npm test` 等过时内容（BL-036/BL-041 后续）。
- **测试维护成本**：`tests/onboarding-surface.test.ts` 含精确标题数（26）与版本占位符断言（`1.15.1`、`0.1.18-nightly.20261219.6491`；`plugin-version` 绑定 `manifest.version`），文档/版本例行更新需同步。
- **动态脚本测试平台**：仅 Windows + `pwsh` 运行（Linux 上跳过）；Windows PowerShell 5.1 行为由 QA 手工 23/23 覆盖，未自动化。
- **分支推送后 CI**：迭代 6 文档提交的 CI 结果待下一轮开头核查。

## 迭代 5 遗留观察（非阻塞）

- **远程模式验证缺口**：真实同 tailnet HTTPS/WSS 与 Obsidian Electron CORS/证书/混合内容行为尚未实测（BL-055）。真实 tailnet 直连仍需用户调整 Tailscale 共享/MagicDNS。
- **包体余量**：`main.js` 282,801 B，余量 12,111 B（4.1%）；后续功能需继续控制体积（ADR-0009 门禁 288 KiB）。
- 远端 Bearer 会话约 30 天且仅内存；重载 Obsidian 需重新配对；401/续期失败会要求重新配对（不回落本机 CLI）。
- 复审残余低风险：远端重连耗尽尚未区分 401 提示重新配对；`view.pairWithCode` 远端 success/failure 缺专门测试；首次远端发现失败且 remote 尚未置位时的清理/文案走本地分支；Electron `ERR_CONNECTION_REFUSED` 落兜底分类。
- Issue #60 路径 2（BL-026）与远程实机（BL-055）仍待做；PR #82 合并前建议完整分支审阅。
