# 2026-12-17 UI 审计 Issue 修复实施计划（#34–#43）

> 分支：`fix/ui-audit-issues`（基于 `feat/ui-interaction-ux`）。范围：按优先级闭环 GitHub Issue #34–#43，逐项补齐单测并在隔离 Obsidian 1.15.1 + agent-browser 中实机验收。

## 优先级与实施顺序

### P1（连接/列表正确性）
1. **#34 RPC 重连增量 shell 快照覆盖**：`RpcBackend` 对 `resumeFrom`/`afterSequence` 恢复快照按 id 合并项目与线程；解析项目失败时回退完整快照；项目解析完成前不向 store 写入空线程数组。
2. **#35 会话列表不随 store 刷新**：`handleStoreUpdate` 在可见时调用 `renderSessionLists()`，历史弹层与宽栏列表实时更新。

### P2（核心交互/无障碍）
3. **#36 更早已结算会话分页**：`parseShellSnapshot` 解析 `olderSettled`；`RpcBackend.loadOlderThreads` 调用 `orchestration.getOlderSettledThreads` 并按游标合并；store 暴露 `olderSettled` 计数；侧栏「时间」分组追加「加载更早会话（还有 N 条）」与加载/失败重试状态。
4. **#37 窄栏模型/思考度弹层**：窄栏改为单列/两段式布局（筛选框占满行、模型全名、思考度横向分段）；模型行补 `is-selected`/`aria-pressed`；当前模型不在目录时显示提示。
5. **#38 权限按钮可访问名称与默认权限**：权限 Chip 始终带 `aria-label`/`title`；新会话权限弹层明确「项目默认权限由 T3 Code 控制（当前连接未提供默认值）」，不冒充已生效项。
6. **#39 Ctrl/Cmd+K 冲突**：移除 document 级 `Mod+K` 抢占，注册 Obsidian 命令 `search-sessions`（默认 `Alt+K`），命令回调按布局打开历史弹层或宽栏搜索框；更新 README。

### P3（交互体验增强）
7. **#40 内联 @ 提及弹层**：替换 `FuzzySuggestModal` 为输入框锚定 `t3c-mention-popover`，支持 `@query` 实时过滤、↑↓/Enter/Tab/Esc、去重与隐藏当前笔记、选中后移除 `@query` 并生成可删除 chip、焦点回归输入框。
8. **#41 回合级操作与可折叠过程项**：`Message` 携带 `runId`；连续助手段落合并为一条回复，仅末段提供整条复制/插入；`parseTurnItem` 提取 `body`（reasoning 文本 / 命令输出 / 工具输出）；turn pill 升级为 `button` + `aria-expanded` 可展开详情。
9. **#42 标签可识别与可关闭**：非活动标签显示会话图标 + 标题摘要（`aria-label="切换到：<标题>"`），每个标签提供关闭 ×，标签栏溢出可滚动。
10. **#43 输入提示与草稿暂存摘要**：placeholder 随布局切换（宽/单栏含 `Enter 发送 · Shift+Enter 换行 · @ 引用笔记`，窄栏短版）；草稿提示显示来源会话标题（新会话显示「新会话」）与草稿字数/引用数；历史回复选择器占位文本缩短、完整说明保留在 `aria-label`。

## 验证门禁

- `npm run typecheck`
- `npm run lint`（`--max-warnings=0`）
- `npm run test:coverage`
- `npm run build` + `verify-bundle.mjs`
- 隔离 Obsidian 1.15.1（独立 `--user-data-dir` + `--remote-debugging-port`）+ 临时 test-vault + agent-browser CDP 实机验收（240/300/640px 布局、重连、older settled、@ 提及、折叠工具详情、标签、权限、命令快捷键、输入提示）。
- 独立只读 Code Review 并闭环发现；更新 `docs/STATUS.md`。
