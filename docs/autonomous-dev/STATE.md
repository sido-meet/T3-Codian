# STATE — 当前研发状态

> 新会话从这里恢复，不要依赖旧对话。最后更新：2026-12-20（第 1 天，迭代 1 完成）

## 概览

- 计划：100 天自主研发（2026-12-20 → 2027-03-29），当前 **第 1 / 100 天**
- 阶段：**迭代 1 完成**；下一轮 = 迭代 2（从第 2 天起）
- 分支：`feat/autonomous-dev`（从 `origin/main` @ `510c56c` 切出，无 upstream 跟踪）
- 本地提交（未 push）：
  - `73a7dfc` `fix(context): report unreadable sources as unavailable`（R1-02 产品修复 + 测试 + README/ADR/CHANGELOG 同步）
  - `chore(autonomous-dev): bootstrap 100-day autonomous development system`（本文件所在的系统初始化提交，见 `git log -1`）

## Checkpoint（均已验证）

- [x] 环境与仓库审计（Claude Code 2.1.353、agent-browser 0.45.0、t3 `v0.1.18-nightly.20261219.6491` @ `127.0.0.1:3773`、Obsidian 1.15.1、gh `sido-meet`、Windows Task Scheduler 可用）
- [x] 从 `origin/main` 切出 `feat/autonomous-dev` 并取消 upstream；旧分支与旧 worktree 未动
- [x] 建立 `CLAUDE.md`、3 个 Skills、4 个 Subagent 定义、Hooks（`.claude/settings.json`）
- [x] 调度器脚本 + 31 条策略单测 + `--dry-run` / `pause/resume/stop/unstop` / 守卫 / `claude -p` 试运行；**计划任务未注册、未启用**
- [x] 第 1 轮 20 个具名子 Agent 调研波次 → 20 份报告（`research/2026-12-20/`），汇总 `RESEARCH.md`、`BACKLOG.md`（47 项活跃任务）、`EVALUATION.md` 基线
- [x] R1-02：TDD 先红后绿；独立 Reviewer 首轮 request-changes → 修复后复审 approve-with-fixes（残余项已处理）；QA 首轮 pass-with-gaps → 复核 pass
- [x] 最终门禁（PowerShell，2026-12-20）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning（`settings-tab.ts:5`）；test:coverage **36 文件 / 298 用例全过**，**87.32% Stmts / 79.94% Branch / 89.86% Funcs / 87.32% Lines**；build 通过 `main.js` **274,338 B** < 294,912 B（余量 20,574 B）；version 0.3.2
- [x] 本地 commit（未 push）；工作区干净

## 下一步操作（供下一会话直接执行）

1. `git fetch origin`，查看 `origin/main` 是否有新提交（用户可能合并 PR #67 或发布新版本）；`node scripts/autonomous-dev/runner.mjs status`。
2. **迭代 2 首选：BL-001 README/zh-CN 失实规则与隐私披露修正**（Priority 39.58，证据见 `research/2026-12-20/02-docs-consistency.md` P0 #1–#5）：
   - 修正重叠 Vault 阻止规则（README.md:181 / README.zh-CN.md:181 与 `ObsidianT3CodeView.ts` `threadBlocksSending` 一致：阻止非 `approval-required` 模式）；
   - 修正解锁路径（只有设置 `allowVaultNonApproval` 可解锁）；
   - “只读访问笔记”改为“默认只读；经 Diff 审批的 `t3c-edit` 才写入”；
   - 披露 Skills 写入 `<workspace>/.agents/skills/<id>/SKILL.md` 与 `data.json` 持久化的知识会话/编辑审计/快照；
   - 去掉或实现 `decisions/openQuestions` 附着声明（当前全仓无写入路径）；
   - 验收：README 英中一致、引用的行为均与源码一致、不引入新失实、无源码行为变更、门禁通过、独立 reviewer/qa 复核。
3. **迭代 3 候选**：BL-002（`deploy-obsidian.ps1` 默认拒绝真实 Vault，要求显式 `-AllowRealVault`，Priority 33.33）；BL-003（上手文档：T3 Code 前置/协议 v2 版本/自检清单/issue 模板版本，30.00）；之后 BL-004/BL-005/BL-006。
4. 每轮流程严格按 `.claude/skills/autonomous-dev/SKILL.md`（20 子 Agent 团队波次 + 独立 Reviewer/QA + 门禁 + 更新 STATE/journal/BACKLOG/EVALUATION + 本地 commit）。
5. 第 7 天（2026-12-26）生成周报 `weekly/2026-W52.md` 并重新审视方向；第 100 天（2027-03-29）写 `FINAL.md` 并停止调度。

## 阻塞事项

- Issue #60（原生工具桥）：上游 `thread.create` 仍不能内联外部 MCP / toolProvider；但出现**路径 2**（T3 原生环境/项目级 `mcpServers` + `tools.list` 可用，插件随包只读 stdio MCP server，由用户在 Settings → Tools 显式登记）——见 `BACKLOG.md` BL-026，需先做技术 spike 与 ADR。
- PR #67（secret scanning gate）与 `main` 冲突（CONFLICTING/DIRTY），`main` 无 secret-scan；`release.yml` 发布前不跑门禁；`main` 无分支保护。
- 桌面实机验证缺口（隔离 Vault + agent-browser playbook 见 `research/2026-12-20/15-runtime-verification-capability.md`，尚未执行）；仓库无 `test-vault/` 模板；`docs/images/` 无真实截图。
- 社区插件目录：`t-three-codian` 草稿等待审核方对新 Release（0.3.2）重新扫描，提交动作归用户。

## 待用户授权 / 待确认（不要自行执行）

| 事项 | 需要的授权 | 状态 |
| --- | --- | --- |
| 推送 `feat/autonomous-dev` 分支 / 创建 PR | 推送远程与 PR 操作 | 待用户确认（本轮已本地提交 2 个 commit） |
| 合并开放 PR #67 | 用户独占的 PR 合并权 | 待用户处理；与 main 有冲突 |
| 启用 Windows 计划任务 `T3-Codian-AutonomousDev` | 安装并启用长期后台调度任务 + 预算档位确认 | 脚本/单测/试运行/风险说明已完成（`SCHEDULER.md`），等待一次性确认 |
| 提交 Obsidian 社区插件目录审核 | 用户 Obsidian 账号 + 发布权限 | 待用户处理 |
| 打 tag / 发布新版本 | 用户独占发布权（AGENTS.md §12） | 未计划；当前为 0.3.2 + [Unreleased] |

## 团队与工具

- 20 个具名子 Agent 调研/审计波次 + 独立 reviewer（含复审）+ 独立 qa（含复核）。本 harness 无 TeamCreate，agent team 以具名子 Agent + `SendMessage`/`ListAgents` 协作；`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` 已开启。
- 报告归档：`docs/autonomous-dev/research/2026-12-20/`（01–20）。
- 调度器：`scripts/autonomous-dev/`；操作手册与风险说明：`docs/autonomous-dev/SCHEDULER.md`。
- 运行时状态：`.autonomous-dev/`（gitignored）；基线日志已移至 `.autonomous-dev/baseline/`。

## 第 1 轮遗留观察（非阻塞）

- 独立复审残项已在同轮处理：读工具绝对路径限制在仓库内；边界路径反斜杠归一化；`pause`/`stop` 在运行持锁时仍可写标记（`resume`/`unstop`/`reset-circuit` 需锁）；Hook 空负载/空 stdin 在自主模式 fail-closed；无法解析成本（含超时/非 0 退出）按有效预算保守记账；`SCHEDULER.md` 测试数与守卫描述已同步。
- Branch 覆盖率 79.94% 仍低于 80% 目标（BL-008）。
- 运行时预算校准：当前模型按约 $5/M token 回退计价，单次 `claude -p` 首请求即约 $0.12–0.15；启用调度前必须由用户确认 `maxBudgetUsdPerRun` / `maxDailyBudgetUsd`（并考虑 20 子 Agent 轮次的真实消耗）。
