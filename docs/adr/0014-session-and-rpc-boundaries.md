# ADR 0014 会话状态与 RPC 生命周期的职责边界

## 状态

Accepted，2026-12-30。依据本轮用户指定的两阶段重构。

## 背景

侧栏同时处理标签、来源、会话指令、消息渲染与订阅。异步发送依赖标签对象身份，重复的清理路径容易留下旧线程的状态。RPC 的连接代次、投影序号和写入回执分别回答不同的时序问题。

## 决策

1. `session-state` 维护稳定的标签对象、线程身份、草稿与持久化投影。视图管理 DOM、订阅的释放以及 Obsidian 事件。
2. 每个标签拥有一个 `context-controller`。来源变更使 revision 递增，同一 revision 内按构建次序提交，预览和发送共享同一份 Context Pack。
3. `thread-actions` 以能力和身份约束命令，通过当前服务端投影确认操作结果。菜单只展示可执行的动作。
4. `rpc-transport` 管理 HTTP、票据、WebSocket、连接代次与重连。`rpc-subscriptions` 管理 shell、provider、thread 投影和序号。`rpc-thread-service` 负责查询、分页、命令与结果核对。线程写入统一经过当前项目、投影同步状态和 transport epoch/attempt 校验。停止能力按服务端 capability 选择 `thread.stop` 或 `orchestration.forceStopThread`，未声明的能力不做静默降级。`RpcBackend` 保留现有调用契约。
5. 插话、排队、打断并发送分别使用服务端消息派发语义。独立停止保留输入。复制使用已展示的用户问题和安全渲染的正文。

## 影响与推论

对象身份和序号必须跨模块传递。回归覆盖关闭标签、项目切换、重连、过期投影、消息重试及流式选区。保留快照格式、RPC-only 边界及 288 KiB 预算。
