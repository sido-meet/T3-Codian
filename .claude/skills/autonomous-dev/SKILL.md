---
name: autonomous-dev
description: Run one full iteration of the T3-Codian 100-day autonomous development loop (observe, research, diagnose, prioritize, design, implement, verify, review, reflect, next). Use when starting or resuming an autonomous development round, when /loop fires, or when the scheduler starts a non-interactive round.
---

# 自主研发主循环（autonomous-dev）

每轮严格按下面的顺序执行，结束时必须留下可恢复状态。

## 0. 恢复上下文（先读后做）

按顺序阅读：

1. `docs/autonomous-dev/GOAL.md`
2. `docs/autonomous-dev/STATE.md`（从“下一步操作”的 checkpoint 继续）
3. `docs/autonomous-dev/BACKLOG.md`
4. `docs/autonomous-dev/LESSONS.md`
5. 最近一篇 `docs/autonomous-dev/journal/YYYY-MM-DD.md`
6. 本轮涉及模块的源码与测试

同时执行 `git status --short --branch` 确认当前分支不是 `main`，且未提交改动明确归属。若不在从 `origin/main` 切出的特性分支上，先创建（`git fetch origin`，`git switch -c feat/<slug> origin/main`）。

## 1. OBSERVE + RESEARCH

- 已有 `BACKLOG.md` 中未完成的最高优先级任务可直接认领；否则执行一轮观察（代码/测试/文档/用户反馈/上游变化/竞品），必要时调用 `product-research` 技能。
- 新发现先记到 `BACKLOG.md`，带证据（`file:line`、URL、版本、复现命令）与置信度。
- 每轮默认组织最多 20 个具名子 Agent 并行（见 `CLAUDE.md` 团队约定）；审计类子 Agent 只写自己的报告文件，不改源码。

## 2. DIAGNOSE + PRIORITIZE

- 用公式打分：`用户价值 × 影响范围 × 证据可信度 × 定位契合度 / (开发成本 + 维护成本 + 风险)`。
- 严重安全/数据丢失/关键回归优先。
- 本轮只选一个完整、可验证、成本可控的任务；把选型理由写入日志。
- 若最优先任务被阻塞或需要用户授权，记入 `STATE.md` 的“待用户授权/待确认”，选择下一个可执行任务。

## 3. DESIGN

- 阅读相关代码与现有测试，确认没有重复能力。
- 比较至少两种合理方案（简单修复可简化为一段权衡说明）。
- 写明验收标准（可测试）、兼容性与回滚方案、是否新增依赖（默认不新增）。
- 复杂改动先写计划（`docs/superpowers/plans/YYYY-MM-DD-<slug>.md`）或在本轮日志中列出文件级步骤。

## 4. IMPLEMENT

- TDD：Bug 先写失败测试复现；新逻辑先写测试再实现（先确认红，再变绿）。
- 最小、完整、可验证的改动；保持模块边界；不改无关文件。
- 文件所有权隔离：并行子 Agent 不得编辑同一文件；主 Agent 负责整合与冲突检查。
- 用户可感知的行为变化同步更新 README/README.zh-CN/CHANGELOG（未发布内容放 `[Unreleased]` 或对应说明，不伪造版本号/发布状态）。
- 不在源码、日志、commit message 中写入任何密钥或个人路径。

## 5. VERIFY（真实运行，不靠推测）

在仓库根目录实跑并记录输出摘要：

```bash
npm run typecheck
npm run lint
npm run lint:obsidian
npm run test:coverage
npm run build
node scripts/verify-bundle.mjs
```

- 记录：测试文件数/用例数、覆盖率数值、`main.js` 字节数与门禁余量、`lint:obsidian` 结果。
- 涉及 UI/桌面交互时，使用隔离测试 Vault 与 `agent-browser`（或可用桌面自动化）实测；**做不到就如实记录验证缺口**，不得声称已完成桌面验证。
- 涉及网络/安全路径时补充负面用例（断线、超时、越界路径、恶意 Markdown、撤销等）。

## 6. REVIEW（独立审查）

- 启动未参与实现的 `reviewer` 子 Agent 审查 diff（原始问题是否解决、更简方案、技术债、回归、安全、假设、测试覆盖、Obsidian 规范、产品定位）。
- 启动 `qa` 子 Agent 复跑门禁并检查关键失败路径。
- 审查意见：能当场修复的小问题直接修复并重跑门禁；大问题缩小方案或回滚，不为完成任务硬保留代码。把结论写进日志。

## 7. REFLECT + NEXT

回答 8 个问题并写入 `docs/autonomous-dev/journal/YYYY-MM-DD.md`：

1. 本轮发现了什么问题？
2. 为什么值得解决？
3. 从外部项目学到了什么？
4. 实际采取了什么方案？
5. 有哪些可验证的改善？
6. 哪些假设被证伪？
7. 是否产生新问题？
8. 下一轮最值得做什么？

## 8. 保存状态与本地提交

- 更新 `docs/autonomous-dev/STATE.md`（阶段、迭代编号、下一步、阻塞、待授权）。
- 更新 `BACKLOG.md`（完成/新增/重新评分）、`RESEARCH.md`、`EVALUATION.md`、`DECISIONS.md`、`LESSONS.md`（有内容才改，不灌水）。
- 需要时按铁律 15 追加 `docs/STATUS.md`。
- 本地 commit（Conventional Commits），确认 `git status` 干净；**不要 push、不要合并、不要打 tag、不要启用调度任务**。
- 若本轮是第 7 天倍数，生成周报 `docs/autonomous-dev/weekly/YYYY-Www.md`；第 100 天生成最终总结 `docs/autonomous-dev/FINAL.md`。
