# UX-007 Context Pack 超限清理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让 Context Pack 超出预算时提供可发现、可访问且只移除超限引用的一键恢复动作。

**Architecture:** 继续由 `ObsidianT3CodeView` 管理本地 Context Pack 投影。新增动作复用现有 `removeContextItem` 语义，逐项移除 `omitted` 条目，因此不会改变 RPC payload、预算计算或不可读条目的安全阻断。Composer 警告按钮补充无障碍名称和可执行提示，详细清理动作保留在上下文检查器内。

**Tech Stack:** TypeScript、Obsidian DOM API、Vitest、agent-browser、isolated Obsidian test-vault。

**Spec:** `docs/ux-audit/2026-12-27-experience-roadmap.md` 的 UX-007 复现记录。

## Global Constraints

- T3-Codian 保持 RPC-only Bridge，不启动、安装或管理独立 T3 Server。
- 不读写用户真实 Vault，实机验证只使用隔离 `test-vault`。
- Bug 修复必须先有失败回归测试，再实现修复。
- 完成阶段必须更新 `docs/STATUS.md`，并在提交或 PR 前完成独立代码审查。
- 不改变 Context Pack 的预算值、发送阻断规则或 RPC 协议。

## Review Focus

- 只有 `omitted` 条目被一键清理，已包含、已截断和不可读条目必须保留原有处理路径。
- 多个不同类型的超限条目清理后，草稿和其他 Context Pack 状态不能被清空。
- 警告按钮必须有稳定的 `aria-label` 和 tooltip，且点击仍打开上下文管理弹层。
- 无超限条目时不得渲染一键清理动作。
- 清理动作重复点击不能抛错或重复破坏状态。

### Task 1: 记录实机问题与失败测试

**Files:**
- Modify: `docs/ux-audit/2026-12-27-experience-roadmap.md`
- Modify: `docs/STATUS.md`
- Modify: `tests/sidebar-view.test.ts`

- [x] 写入 UX-007 的复现证据、验收标准和当前分支状态。
- [x] 新增回归测试，构造包含 `omitted` 与 `included` 条目的 Context Pack，断言“移除超限引用”按钮出现，点击后只移除超限条目并保留已包含条目。
- [x] 新增回归测试，断言 `t3c-context-alert` 在超限状态下带有可读 `aria-label` 和 tooltip。
- [x] 运行定向测试并确认在生产实现尚未修改时因缺少按钮和属性而失败。

### Task 2: 实现最小清理动作

**Files:**
- Modify: `src/ui/ObsidianT3CodeView.ts`
- Modify: `styles.css`（仅在现有上下文警告样式不足以呈现按钮时修改）

- [x] 新增 `removeOmittedContextItems()`，复用 `removeContextItem` 处理每个 `omitted` 条目，保持现有知识绑定、选区和显式附件语义。
- [x] 在 Context Pack 超限警告中渲染 `移除超限引用` 按钮，并设置稳定的 `aria-label`。
- [x] 为 Composer 上下文警告按钮设置与当前状态匹配的 `aria-label`、`title` 和 `aria-haspopup`，继续点击打开上下文管理弹层。
- [x] 保持不可读和已截断提示原样，不把它们误归类为可一键移除的超限条目。

### Task 3: 完整验证与独立复审

**Files:**
- Modify: `docs/STATUS.md`
- Modify: `docs/ux-audit/2026-12-27-experience-roadmap.md`

- [x] 运行 `npm test tests/sidebar-view.test.ts`、`npm run typecheck`、`npm run lint`、`npm run build`。
- [x] 运行完整 `npm test`、`npm run test:coverage`、`npm run lint:obsidian`、`npm run scan:secrets`、`npm audit --omit=dev --audit-level=high` 和 `git diff --check`。
- [x] 用 agent-browser 连接隔离 Obsidian 1.16.2 和 `test-vault`，复现超限状态，确认警告可读、清理按钮可发现、清理后发送阻断解除或只剩不可读阻断。
- [x] 完成独立只读代码审查，修复 blocker、major 和有效 minor finding。
- [x] 更新状态文档，记录真实门禁、实机证据和复审结论。
