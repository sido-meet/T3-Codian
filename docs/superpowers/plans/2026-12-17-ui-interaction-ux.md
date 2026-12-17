# 侧栏交互体验优化实施计划（UX Interaction Polish）

> 日期：2026-12-17 · 分支：`feat/ui-interaction-ux` · 基线：`main` `72f9b3a`
> 目标：借鉴前沿 AI 对话产品（Claude / ChatGPT / Linear / Raycast 命令面板）的交互逻辑与原生 Obsidian 前端设计，补齐当前侧栏交互缺口并提升可发现性、可恢复性与键盘可达性。

## 1. 范围与验收标准

### A. 无障碍与状态反馈（Open Issues #30 / #29）

| 编号 | 行为 | 验收标准 |
| --- | --- | --- |
| A1 (#30) | 底部「当前笔记引用」按钮暴露切换状态 | 按钮具备明确的操作名称（`aria-label` 含「附带当前笔记」与文件名）、`aria-pressed` 随 `includeNote` 实时同步；键盘可聚焦并切换。 |
| A2 (#28) | 打开历史会话不静默丢失草稿 | 弹出历史与宽栏列表切换会话时，当前草稿与 `@` 附件按会话暂存；切回原会话自动恢复；输入区上方展示「已暂存草稿 · 返回」提示条，允许一键回到原会话并恢复草稿；`keepDraft` 克隆流程保持原有携带行为。 |
| A3 (#29) | 离线/重连/读取中「当前标签新建会话」可感知 | 离线、连接中、正在读取会话或发送中，新建会话按钮（窄栏操作栏与宽栏「新会话」）禁用并通过 `title` / `aria-label` 说明原因；在线时行为不变。 |

### B. 会话与草稿持久化（Open Issue #31）

| 编号 | 行为 | 验收标准 |
| --- | --- | --- |
| B1 | 重载 Obsidian 后恢复标签、活动标签与未发送草稿 | 仅持久化白名单字段（`threadId`、草稿文本、笔记路径引用、模型选择、标签序号）；不保存笔记正文、配对码或凭据。 |
| B2 | 按 Vault 与 T3 项目隔离 | 快照按 `vaultPath + 项目标识` 分键存储于插件 `data.json` 的 `sessionSnapshots` 字段；切换项目后恢复对应项目快照或空白标签；设置保存不会覆盖快照。 |
| B3 | 降级状态可理解 | 恢复的会话在服务端已不存在时，保留草稿、清除失效 `threadId`，展示「上次恢复的会话已不存在，已保留草稿；发送消息将创建新会话。」提示，不自动发送。 |
| B4 | 草稿变更防抖保存 | 草稿输入 350ms 防抖保存；标签切换/关闭/发送/视图关闭立即刷新保存。 |

### C. 编辑器命令：搜索、预览并插入历史回复（Open Issue #32）

| 编号 | 行为 | 验收标准 |
| --- | --- | --- |
| C1 | 命令面板入口 | 新增 `insert-history-reply` 命令「搜索并插入 T3-Codian 历史回复到当前笔记」；自动打开侧栏并弹出命令面板式回复选择器。 |
| C2 | 选择、过滤与预览 | 汇总当前项目非归档会话的助手回复（优先缓存，缺失时按需读取，限制读取上限）；支持关键词过滤（正文、会话标题）、↑/↓ 键导航、安全 Markdown 预览（复用 `renderSafeMarkdown`）。 |
| C3 | 安全插入 | 确认后仅在目标笔记与打开时捕获的笔记一致时写入 `editor.replaceRange` 至光标处，纳入 Obsidian 撤销栈；取消或目标笔记变化时笔记内容保持不变。不创建会话、不发送消息。 |

### D. 前沿交互细节（Frontier UX Polish）

| 编号 | 行为 | 验收标准 |
| --- | --- | --- |
| D1 | 空态快捷提示（Starter Prompts） | 新会话空态展示 3–4 个结合当前上下文的提示芯片，点击填入输入框并聚焦，不自动发送。 |
| D2 | 输入框自动增高与键盘提示 | 输入时按内容自动增高（44–180px 上限后内部滚动）；`title` 提示 Enter 发送 / Shift+Enter 换行 / `@` 引用笔记；聚焦侧栏内时 `Ctrl/Cmd+K` 打开会话历史搜索。 |
| D3 | 消息操作与流式状态 | 助手消息操作按钮在悬停或键盘聚焦时显现（无悬停设备常显）；流式输出时行尾显示闪烁光标；插入成功给出 Notice（含 Ctrl+Z 提示）。 |
| D4 | 会话列表信息层次 | 会话行改为两行结构：标题 + 状态指示点 + `Agent · 模型 · 相对时间` 元信息；新增纯函数 `formatRelativeTime`。 |

## 2. 文件变更清单

- 新增：`src/ui/session-snapshot.ts`（快照清洗/序列化/项目键纯函数）及测试 `tests/session-snapshot.test.ts`
- 新增：`src/ui/history-replies.ts`（历史回复汇总/过滤/摘要纯函数）及测试 `tests/history-replies.test.ts`
- 修改：`src/ui/sidebar-model.ts`（`formatRelativeTime`、`STARTER_PROMPTS` 选择）、`src/ui/ObsidianT3CodeView.ts`、`styles.css`
- 修改：`src/main.ts`（快照存取、`insert-history-reply` 命令）、`tests/smoke.test.ts`、`tests/sidebar-view.test.ts`
- 文档：`docs/STATUS.md`、`README.md`（命令与交互说明）

## 3. 实施顺序（TDD）

1. 纯逻辑模块测试先行：`session-snapshot`、`history-replies`、`formatRelativeTime` / starter prompts。
2. #30 无障碍状态 → #29 禁用原因 → #28 草稿暂存与提示条。
3. #31 插件快照存取与视图恢复/降级/防抖保存。
4. #32 命令注册、回复收集与侧栏命令面板（搜索/预览/插入）。
5. D1–D4 交互细节与样式。
6. 全量门禁：`typecheck`、`lint`、`test:coverage`、`build`；独立 Code Review；更新 `docs/STATUS.md`。

## 4. 风险与约束

- `main.js` 体积上限 `204,800` 字节（当前约 `157,422`），不引入第三方依赖。
- 不修改用户真实 Vault；测试仅使用临时目录与合成数据。
- 不自动发送、不保存凭据或笔记正文。
- 恢复流程必须与现有 `isStaleTab` / `backendRevision` / `selectionRevision` 竞态守卫兼容。
