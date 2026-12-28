# ADR-0006: Obsidian 原生工具桥的可行性结论（阻塞）

## 状态
**Accepted — blocked by upstream capability**

## 日期
2026-12-18

## 背景

Issue #60 需要让 T3 Agent 调用 Obsidian 结构化工具，而不是通过 PowerShell 扫盘。理想工具包括：

- `search_notes`
- `get_note_metadata`
- `get_section`
- `get_block`
- `get_backlinks`
- `get_graph_neighbors`
- `query_properties`
- `get_workspace_context`

关键问题不是能否在插件里实现这些只读函数，而是 **T3 Code 是否允许 Obsidian 插件为某个 thread 注册并提供工具**。

## 核验记录

### 运行环境

- T3 Code：`0.1.17-nightly.20261217.6347`
- 本地发现服务：`http://127.0.0.1:3773`
- 本地源码镜像：`70e4319da82f75240cba6b47956e77b5bde611ee`（2026-11-17）

源码镜像比运行版旧，因此结论以“未见受支持 API”为准，而不是断言上游永远不会支持。

### 核验结果

1. `t3 mcp --help` 只暴露 `url`，返回的是 T3 自己的远端 MCP endpoint，不是插件工具提供者注册接口。
2. `thread.create` 契约没有 `mcpServers`、`toolProvider` 或等价的插件工具回调字段。
3. T3 的 MCP session 由服务端 registry 签发，endpoint 与 token scope 绑定 T3 thread/provider session。
4. provider 原生 MCP 配置路径存在，但属于全局/项目/provider 配置，不是 Obsidian 插件可安全管理的 per-thread 注册面。
5. 本地 MCP over ACP bridge 只负责 T3 自身的 MCP 会话，不暴露“第三方插件在 Obsidian 内注册工具”的 API。
6. `t3 mcp url` 的 relay URL 不能反向充当插件工具注册端点。

### 2026-12-23 运行版复核（#60）

本机 `t3 --version` 为 `0.1.18-nightly.20261223.6656`。上面的第 2 项对应旧版镜像。
在本机安装包 `resources/server.asar` 的 `thread.create` 契约中已看到可选的
`toolOverrides`。其 `mcpServers` 和 `skills` 是名称到布尔值的映射，服务清单
的 `definedBy` 取值为 `settings` 或 `project`。可按会话开关已有服务，
该字段没有传递插件端点、生命周期或回调的入口。`t3 mcp --help` 仍只列出
`url`，`t3 thread start --help` 未列出插件服务注册参数。

本次只核对安装包契约与 CLI。没有更改项目或全局 MCP 配置。按 #60 的阻塞条件，
继续暂停原型和 MiniMax-M4、5,000 篇笔记基准验收。最小上游改动建议为增加会话级
注册和撤销命令，绑定 threadId、服务名称和经用户批准的 endpoint，在线程结束时
撤销，并通过现有审批和调用事件回传工具名、来源与结果摘要。该提议尚未实现。

## 决策

- **不在本轮伪造 Obsidian Native Tools。**
- 不创建“工具卡片”假装 Agent 已经调用 `get_backlinks`。
- 不静默修改 provider 全局配置，也不 fork T3。
- Capabilities 面板明确显示 Tools/MCP 为“服务端未暴露”。
- #60 保持阻塞，等待上游提供受支持的外部工具提供者/每 thread MCP 配置能力。

## 上游可接受的最小协议缺口

如果 T3 增加以下任一能力，可重新评估：

- `thread.create` 接收 `mcpServers[]` 或 `toolProviders[]`；
- 提供 per-thread 外部 MCP server 注册/撤销 API；
- 提供插件侧 tool provider 回调与审批/结果事件转发；
- 允许 provider session 接收经过用户确认的本地 MCP endpoint。

## 若未来解封的实现原则

1. 默认只读，所有路径必须经过 `VaultSafetyGuard`。
2. 工具结果带 path、anchor、读取时间和截断状态。
3. 工具层与 shell 层访问范围必须明确区分，不能把工具桥当成 shell 沙箱。
4. 写入工具不进入此桥，统一由 ADR-0005 的 Diff 审批处理。
5. 5,000 笔记基准：`search_notes` p95 < 300ms，`get_backlinks` p95 < 100ms。

## 后果

当前产品能力边界是：

- 已具备：可审计上下文、关系检索、本地/关联会话、Diff 编辑、Knowledge Skills。
- 未具备：Agent 主动调用 Obsidian 原生只读工具。
- 因此不能宣称“完全 Obsidian 原生 Agent”；只能宣称“具备 Obsidian 原生上下文与编辑审批的 Agent 工作区”。

## 相关 Issue

#57、#59、#60
