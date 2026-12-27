# ADR-0012: T3-Codian Bridge 定位与 RPC-only 架构

- 状态：Accepted
- 日期：2026-12-27
- 决策者：项目维护者

## 背景

T3-Codian 的目标是把已经运行的 T3 Code 连接到 Obsidian。历史实现同时维护 `RpcBackend` 和 `CliBackend`，并在 RPC 失败时把聊天切换到 CLI。两套会话模型导致连接状态、权限语义、重试语义、测试和设置界面重复。CLI 聊天也无法提供 RPC 的流式回复、审批、停止、模型切换和上下文使用量能力。

此前已验证官方 T3 Server 可以独立启动，但在插件内引入独立 Server 会增加进程生命周期、数据目录、端口冲突、分发和已有服务共存问题。这些能力不符合 T3-Codian 作为轻量 Obsidian Bridge 的定位。

## 决策

1. T3-Codian 定位为 **T3 Code 的 Obsidian Bridge**。
2. RPC 是唯一的聊天、会话、审批、模型和状态通信通道。
3. T3 Code 是唯一 Agent 后端。T3-Codian 不启动、安装、更新或管理 T3 Server，也不实现 Agent Runtime。
4. `t3` CLI 仅保留本机服务发现、短期 RPC 会话签发与吊销、诊断辅助。CLI 不再执行聊天、线程轮询或回复读取。
5. 删除 `CliBackend` 聊天适配、CLI-only 设置、RPC 失败自动降级和 `fallback-cli` 连接阶段。
6. 本机连接默认从 T3 runtime 文件发现服务，并通过 `t3 auth session issue` 获取内存中的短期会话。远程连接只作为显式高级能力，通过一次性配对码建立 RPC 会话。
7. 远程配对凭据继续只保存在内存中。插件重载后重新配对是有意的安全边界。
8. 不在本次重构中实现 DPoP、系统钥匙串持久化、独立 Server、远程代理或自研 Token 刷新协议。
9. 只申请 `orchestration:read` 与 `orchestration:operate` 两个 RPC scope。

## 影响

### 正面影响

- 只有一套会话模型和重试语义。
- 权限、审批、流式响应和停止操作始终与 T3 Code RPC 保持一致。
- RPC 不可用时显示连接错误，不伪装成另一种聊天后端。
- 设置项、测试、文档和代码路径显著减少。

### 代价

- T3 Code 服务不可用时不能继续聊天。
- 没有可用 CLI 的本机环境无法自动签发短期会话，需要显式配对。
- 远程模式在插件重载后需要再次配对。

## 推论

- `BackendMode` 只保留 `rpc`。
- `ConnectionPhase` 删除 `fallback-cli`。
- `BackendCapabilities` 只描述 RPC 能力。
- `Settings` 删除 `backendPreference`，保留 `cliPath` 作为本机鉴权和发现辅助。
- `modelPresets` 仅作为连接前的本地模型选择种子，不代表第二套后端。
- `src/t3/cli.ts` 只保留 CLI 启动与鉴权相关公共类型，删除聊天协议实现。
- `src/t3/connection.ts`、`src/t3/session.ts` 没有生产引用，已从生产树和旧测试中移除。
- 生产消息生命周期统一由 `RpcBackend`、`T3BackendManager` 和 `T3Store` 管理。
