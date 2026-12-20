# STATE — 当前研发状态

> 新会话从这里恢复，不要依赖旧对话。最后更新：2026-12-20（第 1 天，迭代 3 完成）

## 概览

- 计划：100 天自主研发（2026-12-20 → 2027-03-29），当前 **第 1 / 100 天**
- 阶段：**迭代 3 完成**；下一轮 = 迭代 4（从第 2 天起）
- 分支：`feat/autonomous-dev`（从 `origin/main` @ `510c56c` 切出，无 upstream 跟踪）
- 产品方向（2026-12-20 用户确认）：**方向 A —— 尽可能使用 T3 Code 作为 Agent 后端，不自研直连 Agent 后端；插件专注 T3 Code 到 Obsidian 的适配层**（详见 `docs/adr/0010`、`DECISIONS.md` D-006）
- 提交（已推送至 **PR #82** https://github.com/sido-meet/T3-Codian/pull/82 ，`feat/autonomous-dev` → `main`，用户 2026-12-20 授权；未合并）：
  - `73a7dfc` `fix(context): report unreadable sources as unavailable`（迭代 1）
  - `76d9c67` `chore(autonomous-dev): bootstrap 100-day autonomous development system`（迭代 1）
  - `3c8d93a` `fix(vault): honor the high-risk toggle when the project path is empty`（迭代 2）
  - `0cb3f17` `docs(readme): correct vault guard, edit, and privacy claims`（迭代 2，BL-001）
  - `4d73a2c` `fix(vault): fail closed for new CLI-fallback threads on overlapping vaults`（迭代 3，BL-049）
  - 迭代 2 的文档/ADR/研究记录提交 `b5df62f`；迭代 3 文档/记录提交见 `git log -1`
- 远程/PR：已创建 [PR #82](https://github.com/sido-meet/T3-Codian/pull/82)（2026-12-20，用户授权推送与建 PR；未合并）

## Checkpoint（均已验证）

### 迭代 1（已完成）
- [x] 环境与仓库审计；从 `origin/main` 切出 `feat/autonomous-dev` 并取消 upstream
- [x] 建立 `CLAUDE.md`、3 个 Skills、4 个 Subagent 定义、Hooks、`docs/autonomous-dev/` 持久化记忆、调度器脚本（计划任务**未注册、未启用**）
- [x] 20 个具名子 Agent 调研波次 → 20 份报告（`research/2026-12-20/01–20`）；R1-02 Context Pack `unavailable` 修复 + 独立审查/QA 复核

### 迭代 2（已完成）
- [x] **BL-001 README/zh-CN 真相修正**（`0cb3f17`）：重叠 Vault 阻止规则、解锁路径（仅 Vault 根重叠 + 高风险插件开关）、Agent 写入 vs 用户主动插入、`data.json` 持久化字段（含路径键/`selectionExplicit`）、Skills 面板 lstat 检查与写入披露、移除 `decisions/openQuestions` 宣称、RPC/CLI 默认权限差异、FAQ 步骤与术语；英中各 8 处一致
- [x] **高风险开关空路径修复**（`3c8d93a`）：`threadBlocksSending` 空 `projectPath`（默认 Vault 根）分支遵守 `allowVaultNonApproval`；新增 sidebar-view 锁定/解锁回归测试（先红后绿）
- [x] 独立复核：研究员对照源码两轮复核（P0 = 5→0）、Reviewer **approve**、QA **pass**（Medium 关闭）
- [x] 最终门禁（PowerShell，2026-12-20）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **36 文件 / 299 用例全过**，**87.32% Stmts / 79.96% Branch / 89.86% Funcs / 87.32% Lines**；build 通过 `main.js` **274,387 B** < 294,912 B（余量 20,525 B）；version 0.3.2
- [x] **T3 Code server 能力复核**（响应用户方向确认）：`research/2026-12-20/21-t3-server-capabilities.md`（131 行，来源为上游 `main@5a7fa2fb`、官方文档、本机 t3 0.1.18-nightly 只读实测）；写入 `docs/adr/0010-t3-code-backend-adaptation-direction.md`（Accepted）与 `BACKLOG.md` BL-050～BL-054
- [x] 本地 commit（未 push）；工作区干净

### 迭代 3（已完成）
- [x] **BL-049 修复**（`4d73a2c`）：CLI 降级 + 重叠 Vault + 非高风险时，新会话 fail-closed（视图禁用发送 + 准确横幅/按钮 title/权限 Chip「受限」/弹层/工作区标签；`T3BackendManager.executeSend` 抛出 `VaultSecurityError` 第二道防线）；已有 `approval-required` CLI 线程仍可发送；高风险开关可解锁；`resolveStatusBanner` 支持 `blocksVaultMessage` 并在 `fallback-cli` 保留重试
- [x] 独立 Reviewer 首轮 approve-with-fixes（fallback-cli 重试回归、权限 Chip/弹层展示失真、测试缺口、私有主机/IP 脱敏、文档同步）→ 全部修复；QA 复核未在提交前返回（主协调者已独立复跑门禁）
- [x] 最终门禁（PowerShell，2026-12-20）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **36 文件 / 300 用例全过**，**87.40% Stmts / 80.15% Branch / 89.89% Funcs / 87.40% Lines**；build 通过 `main.js` **276,413 B** < 294,912 B（余量 18,499 B）；version 0.3.2
- [x] README/zh、CHANGELOG `[Unreleased]` 同步；`SCHEDULER.md` 增加预算档位表（保守 $1.5/$4、标准 $4/$10、积极 $8/$20）
- [x] 本地 commit（`4d73a2c` + 文档提交）；用户已授权推送与创建 PR

## 下一步操作（供下一会话直接执行）

1. `git fetch origin`，查看 `origin/main` 是否有新提交（可能合并 PR #67 或发布新版本）；`node scripts/autonomous-dev/runner.mjs status`；确认 PR CI 状态（push 后由 Actions 触发，可用 `ci_logs`/`gh pr checks` 查看）。
2. **迭代 4 候选**：
   - **BL-050 双机/Tailscale 隔离 spike**（17.00）：用户已提供一台 Ubuntu 第二机（SSH 可达、Tailscale 在线、未装 t3）；按 `research/2026-12-20/21-t3-server-capabilities.md` §7 R1 执行：本机/远端 `t3 pair --tailscale` 或 `t3 serve --tailscale-serve`，从第二机验证 descriptor、`/oauth/token`（收窄 scope）、wsTicket 与 wss；注意配对 URL/码仅为一次性凭据，不落盘、不进日志/仓库；如需改动本机 Tailscale Serve/防火墙配置，先向用户说明。
   - **BL-051（10.80）**：只读服务状态检测与引导（`t3 status --json`、`server-runtime.json` 的 `serviceManaged`/`connectTunnel`），只给可复制命令、不代管安装/启动。
   - **BL-002（33.33）**：`deploy-obsidian.ps1` 默认拒绝真实 Vault，要求显式 `-AllowRealVault`（或强制 `-VaultPath`）。
   - **BL-003（30.00）**：上手文档补全（T3 Code 获取/Agent 登录/协议 v2 版本要求/自检清单/issue 模板版本 `0.6.2`）。
   - **BL-004/BL-005（各 25.33）**：配置错误横幅“打开设置”；贡献表面修复（英文 CONTRIBUTING、去 `file:///`、SECURITY.md、PR 模板补 `lint:obsidian`）。
   - 之后：BL-052 远程连接 MVP（10.00，须 BL-050 spike 通过后实施）、BL-006 Plan 模式入口、BL-012 标题祖先链等。
3. 每轮流程严格按 `.claude/skills/autonomous-dev/SKILL.md`：20 子 Agent（按任务规模调整波次）+ 独立 Reviewer/QA + 门禁 + 更新 STATE/journal/BACKLOG/EVALUATION + 本地 commit。
4. 第 7 天（2026-12-26）生成周报 `weekly/2026-W52.md` 并重新审视方向；第 100 天（2027-03-29）写 `FINAL.md` 并停止调度。

## 阻塞事项

- Issue #60（原生工具桥）：上游 `thread.create` 仍不能内联外部 MCP / toolProvider；路径 2（项目级 `mcpServers` + `tools.list` 可用，插件随包只读 stdio MCP server，由用户显式登记）见 BL-026，尚未 spike。
- PR #67（secret scanning gate）与 `main` 冲突（CONFLICTING/DIRTY）；`main` 无 secret-scan/分支保护；`release.yml` 发布前不跑门禁（BL-010 待做）。
- 桌面实机验证缺口（隔离 Vault playbook 见 `research/2026-12-20/15-runtime-verification-capability.md`，尚未执行）；仓库无 `test-vault/` 模板；`docs/images/` 无真实截图。
- 社区插件目录：`t-three-codian` 草稿等待审核方重新扫描，提交动作归用户。

## 待用户授权 / 待确认（不要自行执行）

| 事项 | 需要的授权 | 状态 |
| --- | --- | --- |
| 推送 `feat/autonomous-dev` 分支 / 创建 PR | 推送远程与 PR 操作 | **已完成（用户授权后）**：分支已推送，PR [#82](https://github.com/sido-meet/T3-Codian/pull/82) 已创建（未合并） |
| 合并开放 PR #67 | 用户独占的 PR 合并权 | 待用户处理；与 main 有冲突 |
| 启用 Windows 计划任务 `T3-Codian-AutonomousDev` | 安装并启用长期后台调度任务 + 预算档位确认 | 脚本/单测/试运行/风险说明已完成（`SCHEDULER.md` §8 列出三档）；等待用户选择档位并确认启用 |
| 提交 Obsidian 社区插件目录审核 | 用户 Obsidian 账号 + 发布权限 | 待用户处理 |
| 打 tag / 发布新版本 | 用户独占发布权（AGENTS.md §12） | 未计划；当前为 0.3.2 + `[Unreleased]` |
| BL-050 双机/Tailscale 实机 spike | 在主机开启 `t3 pair --tailscale` / Tailscale Serve（改本机网络暴露配置）前确认 | **用户已提供 Ubuntu 第二机**（SSH 可达、Tailscale 在线、未装 t3）；执行前会说明改动并可回滚 |
| 产品方向：T3 Code 依赖 | **已确认方向 A（2026-12-20）**：坚持 T3 Code 后端 + Obsidian 适配层，不自研直连后端 | 已决；记录在 `docs/adr/0010` 与 `DECISIONS.md` D-006 |

## 团队与工具

- 迭代 1：20 个具名子 Agent 调研波次 + 独立 reviewer/qa；迭代 2：3 个具名子 Agent（researcher 事实核查、reviewer、qa）+ 1 个 researcher（T3 server 能力复核），全部经 `SendMessage` 复核 delta。
- 报告归档：`docs/autonomous-dev/research/2026-12-20/`（01–21）。
- 调度器：`scripts/autonomous-dev/`；操作手册与风险说明：`docs/autonomous-dev/SCHEDULER.md`。
- 运行时状态：`.autonomous-dev/`（gitignored）；基线日志已移至 `.autonomous-dev/baseline/`。

## 迭代 3 遗留观察（非阻塞）

- T3 Code 协议 v2 是第三方客户端“事实可用但无官方兼容承诺”（`@t3tools/contracts` private；nightly 会漂移）；远程连接须按 ADR-0010 在 BL-050 spike 后再实施。
- 跨机模式（远程 T3 Code）下 Agent 只能访问主机文件系统，本地 Vault 只能通过 Context Pack 文本与本地 `t3c-edit` 审批交互——必须在远程 MVP 文档/设置中明示。
- Branch 覆盖率 80.15%，首次达到 80% 目标；BL-008（统一覆盖率门禁 + 基准输出 p95）仍待做。
- `main.js` 余量降至 18,499 B（6.3%），后续改动需继续关注包体积门禁。
- 调度预算仍待用户确认（三档见 `SCHEDULER.md` §8；当前模型回退计价约 $5/M token，单次 `claude -p` 首请求约 $0.12–0.15）。
- QA 复核代理在迭代 3 提交前未返回最终报告；若其后续报告新问题，下一轮先处理。
