# T3-Codian 架构说明

> **状态**：Accepted
> **更新日期**：2026-12-30
> **适用范围**：RPC-only Bridge 重构后的实现

## 1. 定位

T3-Codian 是 T3 Code 的 Obsidian Bridge。它把 Obsidian 的笔记上下文、草稿、渲染和显式编辑动作连接到一个已经运行的 T3 Code Server。

插件不启动、安装、更新或管理 T3 Server，不复制 T3 数据库，不实现 Agent Runtime，也不维护第二套聊天协议。T3 Code 负责 Agent、Provider 鉴权、工具执行、审批、线程和运行状态。插件负责 Obsidian 原生交互、安全边界和本地投影。

## 2. 运行边界

```text
Obsidian
  ├─ ObsidianT3CodeView       侧栏交互、上下文、草稿、渲染、显式插入
  ├─ T3BackendManager         RPC 生命周期、身份校验、幂等写入、重试
  ├─ T3Store                  providers、threads、详情、连接和待确认写入投影
  └─ RpcBackend               HTTP 发现/鉴权 + WebSocket Effect-RPC v2
          │
          │ HTTP + WebSocket RPC
          ▼
已经运行的 T3 Code Server
  ├─ Agent Provider 与模型
  ├─ threads、runs、turn items
  ├─ 工具调用与审批
  └─ 服务端项目与权限
```

`src/t3/cli.ts` 和 `src/t3/auth.ts` 中的 CLI 代码只服务于本机发现和短期鉴权命令。CLI 不创建聊天线程、不派发消息、不轮询回复，也不作为 RPC 失败后的替代后端。

## 3. 分层设计

### 3.1 Obsidian 适配层

- `src/main.ts` 管理插件生命周期、设置保存、视图注册和后端重载。
- `src/settings.ts` 只保存连接地址、CLI 辅助路径、默认模型和本地模型预设等客户端配置。
- `src/settings-tab.ts` 提供连接说明、服务地址、CLI 辅助路径和一次性配对入口。配对输入在提交后立即清空，访问令牌只保存在内存。
- `src/ui/ObsidianT3CodeView.ts` 是组合根，管理 Obsidian DOM、事件、渲染、订阅释放和用户可见反馈。标签与草稿状态由 `src/ui/session-state.ts` 管理，来源和 Context Pack freshness 由 `src/ui/context-controller.ts` 管理，线程菜单和命令确认由 `src/ui/thread-actions.ts` 管理。
- `src/ui/sidebar-model.ts` 把状态投影为横幅、模型目录、用量和权限提示。连接失败只显示断开或重试语义。

### 3.2 状态与生命周期层

`T3Store` 是唯一的客户端投影存储。它保存连接阶段和能力集合、Provider 与模型目录、当前项目的线程列表、活跃线程详情、历史分页游标、删除 tombstone，以及待确认的 RPC 写入记录。

`T3BackendManager` 是唯一的后端协调器。它负责：

1. 为每次连接建立 lifecycle generation，并拒绝过期结果。
2. 只创建和管理一个 `RpcBackend` 实例。
3. 在服务身份、environment、project 或 transport epoch 发生变化时阻止旧回调写入 Store。
4. 在发送前记录幂等写入，在不确定结果时保留 pending record。
5. 只通过同一 RPC identity 查询和重放不确定写入。连接断开时不会改走 CLI。
6. 在显式断开或插件卸载时清空 live projection 并释放 RPC、定时器和鉴权会话。

### 3.3 RPC 传输层

`RpcBackend` 目前保留兼容 facade。连接、订阅归约和线程领域命令分别由 `src/t3/rpc-transport.ts`、`src/t3/rpc-subscriptions.ts` 和 `src/t3/rpc-thread-service.ts` 负责。新增调用优先进入对应模块，迁移期间由 facade 保持现有调用契约。

`RpcTransport` 通过以下步骤建立连接：

1. 读取本机 `server-runtime.json`，或使用设置中的显式 origin。
2. 请求 `/.well-known/t3/environment`，验证 Orchestration Protocol v2 和 environment identity。
3. 本机需要鉴权时，通过 `t3 auth session issue` 获取短期 session。远程连接使用一次性配对码兑换内存 Bearer token。
4. 调用 `/api/auth/websocket-ticket/rpc`，服务端不支持时回退到兼容端点 `/api/auth/websocket-ticket`。
5. 建立 `/ws` WebSocket，并通过 Effect-RPC v2 的 request、chunk、ack、interrupt、ping 和 pong 帧通信。
6. 建立连接后由 `RpcSubscriptions` 订阅 shell、provider、thread 和 server config 流，按 sequence 归约快照与增量事件，并负责断开清理和 HTTP resync。

`RpcThreadService` 负责线程查询、分页、创建、消息派发、停止、模型/运行模式变更、审批响应和不确定写入核对。RPC 写入包括 `thread.create`、`message.dispatch`、`thread.stop`、`orchestration.forceStopThread`、显式声明时的 `run.interrupt`、模型/权限/交互模式变更、`runtime-request.respond` 和线程标签。停止命令按服务端能力选择，`threadStop` 使用 `thread.stop`，`threadForceStop` 使用独立的 `orchestration.forceStopThread`，没有明确停止能力时拒绝写入。每个写入使用稳定的 `commandId` 与 `messageId`，避免断线重试产生重复消息。线程写入在派发前同时校验当前项目、线程 shell/detail 投影、同步状态以及 transport epoch/attempt。忙碌跟进在本地捕获 `expectedRunId`，默认自动策略可以由服务端能力选择插话或排队，显式模式只发送一个明确的 `dispatchMode`。

### 3.4 协议归约层

- `src/t3/protocol-v2.ts` 解析 provider、model、usage、thread、run、turn item、runtime request 和 snapshot 事件。
- 完整快照按项目和线程身份替换或合并，增量事件使用全局 sequence 和 tombstone 保持单调性。
- `provider-turn.updated` 缺少 token usage 时保留已有实时用量，避免后继事件清空前置数据。
- `snapshot-required` 会触发 HTTP bounded 读取或受保护的重新同步。
- `src/t3/transcript.ts` 作为消息类型和归约辅助模块，生产会话由 `RpcBackend` 与 `T3Store` 管理。

## 4. 连接状态

```text
idle ── connect ──> connecting ── success ──> connected-rpc
  ▲                    │                           │
  │                    │ failure                   │ transport loss
  │                    ▼                           ▼
  └──── retry ─── disconnected <──────────── reconnecting
```

- `connected-rpc` 表示 RPC transport、服务身份和初始 providers/threads 投影均已确认。
- `reconnecting` 只用于同一 RPC backend 的自动重连窗口。
- `disconnected` 表示当前没有可用 RPC。live providers、threads 和详情被清理，草稿与待确认写入保留。
- 重试必须重新确认 origin、environment、project 和 transport generation。旧连接完成结果不能恢复到新连接。

## 5. 鉴权与凭据

- 配对码只用于服务端 token exchange，输入框提交后立即清空。
- Bearer token、WebSocket ticket、session id 和配对 URL 不写入 `data.json`、Vault 或日志。
- 本机 session 由 `t3 auth session issue/revoke` 辅助签发和撤销。插件卸载、显式断开和服务身份变更都会清理本地持有的 session。
- 远程 token 只存在内存。插件重载后需要重新配对，插件不会实现自研 token refresh、DPoP 或系统钥匙串持久化。
- 所有错误和诊断文本经过 `redactSensitiveText` 处理。

## 6. 安全边界

- 默认只连接本机回环地址。非回环 origin 必须使用 HTTPS，WebSocket 必须使用 WSS。
- 远程连接完成配对后，插件展示服务返回的项目列表，用户必须显式选择项目。远程 workspace root 只用于展示和项目身份，不参与本机 Vault 重叠判断或本地 Skills 路径计算。
- 运行模式、审批和 Provider 权限由 T3 Code RPC 决定。插件不再维护 Vault overlap 或高风险解锁设置。
- Agent 编辑通过 `t3c-edit` 提案、Diff 预览、版本校验和用户批准后写入。插件没有后台静默写入路径。
- Context Pack 只包含用户主动发送的笔记内容、选区和引用，且受统一字符预算约束。

## 7. 故障与恢复

| 场景 | 客户端行为 |
| --- | --- |
| T3 Code 未运行 | 状态为 `disconnected`，清除 live projection，保留草稿，显示重试 |
| 协议版本不匹配 | 拒绝连接并显示升级提示，不发送消息 |
| WebSocket 断开 | 在同一 RPC identity 内自动重连并按 sequence 追平 |
| 发送结果不确定 | 保留 pending record，恢复同一 identity 后先核对再决定是否重放 |
| 服务 identity 变化 | 拒绝旧线程和旧写入，要求重新连接或重新配对 |
| 插件卸载 | 取消订阅、断开 WebSocket、撤销本机短期 session、释放所有资源 |

## 8. 设计取舍

RPC-only 方案减少了两套会话状态、两种权限语义、两套重试机制和一组无法等价实现的 CLI 能力。代价是 T3 Code Server 必须由用户预先运行，服务不可用时插件只能显示断开和重试。这个代价符合 T3-Codian 作为 Bridge 的定位，也避免在 Obsidian 内复制 T3 Code 的进程和 Agent 生命周期。

## 9. 相关决策

- [ADR-0012 RPC-only Bridge](adr/0012-t3-codian-rpc-only-bridge.md)
- [ADR-0010 T3 Code 后端方向](adr/0010-t3-code-backend-adaptation-direction.md)
- [ADR-0011 会话生命周期状态模型](adr/0011-session-lifecycle-state-machine.md)
- [ADR-0014 会话状态与 RPC 生命周期的职责边界](adr/0014-session-and-rpc-boundaries.md)
