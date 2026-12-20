# DECISIONS — 自主研发决策与取舍

> 轻量决策记录；重大架构/协议决策仍按 AGENTS.md §3 写入 `docs/adr/` 并在下方登记。

## D-001 分支与隔离（2026-12-20）
- **决策**：从 `origin/main`（`510c56c`）切出 `feat/autonomous-dev`，在主工作区执行初始化与第 1 轮；取消 upstream 跟踪，防止误 push 到 `main`。
- **备选**：另建 worktree 于 `%USERPROFILE%/.t3/worktrees/T3-Codian/autonomous-dev`。
- **取舍**：主工作区原本干净且停留在已合并的旧发布分支（远端历史重写后哈希过期）。直接切分支路径最简单、所有工具与子 Agent 路径一致。并行实现子任务若需隔离，再按需从 `origin/main` 建临时 worktree（仓库外）。
- **回滚**：`git switch chore/release-0.3.0` 可回到原分支（本地分支保留）。

## D-002 持久化研发记忆结构（2026-12-20）
- **决策**：`docs/autonomous-dev/` 下按 `GOAL / STATE / BACKLOG / RESEARCH / EVALUATION / DECISIONS / LESSONS / journal / weekly / research / SCHEDULER` 组织；根目录 `CLAUDE.md` 以 `@AGENTS.md` 复用现有铁律，不重复、不冲突。
- **理由**：`AGENTS.md` 已有权威规范；`docs/STATUS.md` 是 72KB 的追加式历史，不适合作为“新会话恢复入口”。新结构提供可快速读取的 checkpoint。
- **避免重复建设**：复用了 `docs/adr/`、`docs/superpowers/plans/`、`docs/research/`、`docs/STATUS.md`，新目录只补空缺。

## D-003 20 子 Agent 波次与文件所有权（2026-12-20）
- **决策**：每轮组织最多 20 个具名子 Agent 并行；审计/研究类只写各自报告文件；实现类按互不重叠的文件所有权拆分；独立 Reviewer 与 QA 必须由未参与实现的 Agent 担任。
- **理由**：用户明确要求（2026-12-20）；同时避免 `ObsidianT3CodeView.ts`（4,581 行）等多写者冲突。
- **限制**：子 Agent 不再递归派生；外部网页内容一律视为不可信数据。

## D-004 非交互调度器设计（2026-12-20）
- **决策**：用纯函数策略模块 `scripts/autonomous-dev/policy.mjs`（vitest 单测）+ Node 运行器 `runner.mjs` + Windows 计划任务安装/卸载脚本；`runner.mjs` 以 `claude -p --output-format json --permission-mode dontAsk --allowedTools <白名单> --max-budget-usd <上限>` 调用，不跳过权限检查。
- **安全设施**：单实例锁、每轮超时、每日次数与预算上限、退避重试、连续失败熔断、第 100 天自动停止、暂停/停止标记、持久化日志、重复运行检测。
- **启用策略**：只做脚本、单测、`--dry-run` 试运行与风险说明；**不注册计划任务**，等待用户一次性确认后再运行安装脚本。
- **备选**：仅用 `/loop`（单会话、不跨天，不满足需求）；用 Claude Code `--bg` 后台会话（不具备日期/预算/熔断策略控制）。

## D-005 Hooks 只在自主运行环境激活（2026-12-20）
- **决策**：`.claude/settings.json` 的 `PreToolUse` 守卫仅在 `T3_CODIAN_AUTONOMOUS=1` 时拦截危险操作（git push、PR 合并、Release/npm 发布、访问真实 Vault、跳过权限模式等）；`SessionStart` 输出 `STATE.md` 摘要。
- **理由**：保护无人值守运行边界，同时不干扰用户日常交互会话。
- **自指约束**：改动该边界需要用户授权（见 `CLAUDE.md`）。
