# UX-008 Approval Card Safety Implementation Plan

> **Goal**：让审批卡片在窄栏和键盘场景下清楚表达风险，并提供安全、可重复验证的默认确认路径。

## 约束

- 保持 RPC-only Bridge，不启动、安装或管理独立 T3 Server。
- 实机验证只使用隔离 Obsidian `test-vault`，不读写真实 Vault。
- 先写失败测试，再实现最小修改。
- 不改变 T3 Orchestration Protocol v2、审批决策值或后端权限策略。
- 完成后更新 `docs/STATUS.md`，提交和 PR 前完成独立只读复审。

## 验收标准

1. 风险值显示为中文分级，并给出与 `read`、`execute`、`network`、`write` 对应的短说明。
2. 卡片有稳定的可读名称、风险描述关联和键盘焦点入口。
3. 卡片焦点上的 Enter 触发 `accept`，Escape 触发 `decline`。拒绝原因输入框中的 Enter 不触发审批。
4. `允许一次` 仍是安全默认操作，按钮提供快捷键提示。审批响应进行中，按钮和反馈输入框保持禁用，重复点击或重复按键只发一个 RPC 请求。
5. 现有审批、断线、过期请求和反馈失败测试继续通过。

## 实施步骤

### Task 1 — 红测和问题记录

- 修改 `tests/sidebar-view.test.ts`，验证风险中文分级、风险说明、`aria-label`、`tabindex`、快捷键提示和 Enter/Escape 行为。
- 验证拒绝原因输入框中的 Enter 不会触发审批。
- 运行定向测试，确认生产代码未修改前失败。

### Task 2 — 最小 UI 修复

- 在 `src/ui/ObsidianT3CodeView.ts` 增加风险标签和说明映射。
- 为审批卡片和三个动作按钮补充无障碍属性和键盘处理，复用现有 `respond` 幂等锁。
- 在 `styles.css` 仅补充风险说明、焦点环和快捷键提示样式。

### Task 3 — 验证与复审

- 运行定向测试、完整 `npm test`、覆盖率、typecheck、严格 lint、`lint:obsidian`、build、bundle 校验、secret scan、依赖审计和 `git diff --check`。
- 用隔离 Obsidian 实机确认风险文案、焦点环、Enter/Escape 和重复操作反馈。
- 完成独立只读复审，修复 blocker、major 和有效 minor finding。
- 更新 `docs/STATUS.md`，提交并推送特性分支，创建 PR。合并仍由用户执行。
