# Context Injection and Obsidian Evaluation Design

## Intent

建立 T3-Codian 与 Obsidian 之间的上下文注入契约，确认哪些信息只在创建线程时发送，哪些信息在每轮 `message.dispatch` 中发送，哪些信息由 T3 线程历史或 provider session 负责保存。用隔离 `test-vault`、源码证据、自动化回归测试和真实 agent-browser 体验逐轮发现问题，并把已验证问题纳入可追踪 issue ledger。

## Goals

- 让 Context Pack 的来源、状态、预算和恢复行为可复现。
- 保持“当前笔记默认只传路径，选区才传正文”的路径优先策略。
- 让用户手动排除的上下文在会话恢复后继续生效。
- 记录 provider 报告的 `inputTokens`、`cachedInputTokens`、`cacheCreationTokens` 与 TTFT，区分 prompt cache 观测与内部 KV cache 推断。
- 用 DeepSeek 作为可选真实模型评测目标。只有本机 T3 配置实际暴露并通过 preflight 的模型才运行真实调用。
- 以 agent-browser 连接隔离 Obsidian 1.16.2，验证窄栏、恢复、上下文管理和可访问性。

## Non-goals

- 不在本轮重写 T3 Orchestration Protocol v2。
- 不把全篇当前笔记默认注入每轮消息。
- 不把 provider 返回的 `cachedInputTokens` 宣称为内部 KV cache 直接测量。
- 不操作真实 Obsidian Vault，不启动或管理长期后台调度，不 push、合并或发布。

## Approaches

### A. 每轮重新发送完整知识上下文

实现简单，能抵抗 provider session 重建，但会增加提示长度和重复内容。它与当前路径优先设计冲突，排除。

### B. 线程创建时发送一次持久上下文

消息更短，但 provider session 重建、上下文转移或历史裁剪后可能丢失关键笔记范围。当前 T3 bridge 没有独立的持久上下文字段，无法可靠实现，排除。

### C. 混合策略

线程创建只发送线程身份、模型、运行权限和交互模式。每轮发送用户 prompt 与当前 Context Pack。当前笔记无选区只发送路径，显式锚点发送路径和定位，选区与 Related 来源按预算发送正文。用户的上下文选择与排除集合保存在 Obsidian 会话快照，T3 线程历史负责保存已经发送的消息。采用此方案。

## Current injection contract

| 生命周期 | 数据 | 载体 | 证据 |
| --- | --- | --- | --- |
| 线程创建一次 | `projectId`、标题、模型、运行权限、交互模式 | `thread.create` | `src/t3/rpc-backend.ts` |
| 每轮 | 用户 prompt 与 Context Pack envelope | `message.dispatch.text` | `src/ui/ObsidianT3CodeView.ts` |
| 每轮，按选择 | 当前笔记路径、选区、显式引用、Related 正文 | Context Pack items | `src/ui/ObsidianT3CodeView.ts`、`src/context/*` |
| 线程历史 | 已发送的用户消息、助手消息、工具结果和运行状态 | T3 thread snapshot | `src/t3/protocol-v2.ts` |
| Obsidian 本地恢复 | 草稿、标签、上下文模式、显式引用、排除路径 | session snapshot | `src/ui/session-snapshot.ts` |
| UI only | 当前弹层、焦点、忙碌状态、context dirty 状态 | in-memory view state | `src/ui/ObsidianT3CodeView.ts` |

## Acceptance criteria for round 1

1. `excludedContextPaths` 在 session snapshot 中经过严格净化、保存和恢复。
2. Related 模式中手动移除的来源在恢复后不再重新注入，显式重新添加或清空上下文后可以恢复。
3. 新增回归测试先失败后通过，覆盖旧快照缺少该字段的兼容路径。
4. 隔离 Obsidian 实机验证恢复标签和上下文管理入口，记录 DOM 摘要与验证缺口。
5. 评测文档说明 per-thread、per-turn、persisted 和 UI-only 的边界，并记录当前无法从 provider 直接测量内部 KV cache。

## Evaluation metrics

- Context source precision：用户选择的来源中实际进入 `Context Pack` 的比例。
- Exclusion persistence：移除来源后跨标签重载仍保持排除的比例。
- Wire payload size：prompt、envelope metadata 和 source content 的字符数与估算 tokens，分别记录。
- Cache observability：provider 报告的 `cachedInputTokens / inputTokens`，按冷线程、同线程后续轮次和上下文变更分组。
- TTFT、首个内容延迟、总时长、审批等待和工具执行时长。
- Obsidian UX：窄栏布局、键盘可达性、上下文入口发现时间、错误提示可操作性。
