# RPC-only Bridge Implementation Plan

> 用于本次 RPC-only Bridge 重构的实施记录。当前分支已完成主要代码收敛，以下验收项仍以本次全量验证和独立复审结果为准。

## Goal

将 T3-Codian 收敛为只连接本机或显式远程 T3 Code 的 RPC Bridge，移除 CLI 聊天降级和重复会话模型。

## Architecture

`T3BackendManager` 只持有 `RpcBackend`。本机鉴权仍可通过 `t3 auth session issue/revoke` 完成，远程连接通过一次性配对码兑换内存 Bearer 会话。T3 Code 服务、Agent 登录和 Server 生命周期均由 T3 Code 管理。

## Constraints

- 不启动、安装、更新或管理 T3 Server。
- RPC 是唯一聊天与会话通信通道。
- CLI 只能用于本机服务发现、RPC 会话签发、吊销和诊断。
- 不把 token、配对码或笔记正文写入插件持久化配置。
- 保留插件内写回前的显式审批和版本检查。T3 的工具权限由服务端执行。
- 功能开发不在 `main` 分支进行。

## Acceptance criteria

- `BackendMode` 只有 `rpc`，`ConnectionPhase` 不再包含 `fallback-cli`。
- T3BackendManager 在 RPC 连接失败时保持 `disconnected`，不会创建或调用 `CliBackend`。
- 设置界面不再提供 CLI-only、CLI fallback 或 CLI fallback model preset。
- RPC 发送、审批、停止、模型切换、历史分页和配对测试全部通过。
- 旧的 CLI 聊天测试和生产引用被删除或改为鉴权辅助测试。
- README、PRD、ARCHITECTURE、ADR、STATUS 对 Bridge 定位和鉴权边界一致。
- 重连耗尽后只保留待核对的发送记录。再次发送前须恢复 RPC、核对服务与项目身份并查询原消息，保留原始标题、命令和消息 ID。
- 裸码和配对链接各只建立一次连接。本机、远程均须完成 RPC 初始化才显示成功，跨服务不恢复旧线程。
- 本机只按 Vault 目录匹配。远程只允许显式选择配对服务返回的有效项目，未选中时不发送，不向远端提供本机 cwd。
- 类型检查、常规与 Obsidian lint、单元与集成测试、覆盖率、构建、密钥扫描、生产依赖审计和差异空白检查全部通过。

## Implementation order

1. 在 `src/settings.ts`、`src/main.ts` 和 `src/settings-tab.ts` 删除后端偏好及多余切换逻辑，用设置测试覆盖旧数据归一化。
2. 在 `src/t3/backend.ts`、`backend-manager.ts`、`store.ts` 和 `rpc-backend.ts` 收敛能力、连接与发送生命周期。删除 `cli-backend.ts`、旧 `connection.ts`、`session.ts`，保留 `cli.ts` 的鉴权启动保护。
3. 在 `src/ui/ObsidianT3CodeView.ts` 和 `sidebar-model.ts` 移除 CLI 聊天分支。迁移仍适用的测试，保留 RPC 模拟服务和鉴权覆盖。
4. 对审查中发现的断线、配对和目标项目问题，先在 `tests/{store,backend-manager,rpc-backend,sidebar-view,settings-tab}.test.ts` 复现，再依次修复 Store 原子清理、Manager 幂等检查、RPC 项目选择与视图状态。测试覆盖切换服务、重试和新草稿保护。
5. 同步双语 README、PRD、ARCHITECTURE、ADR 和 CHANGELOG，使用 `tests/onboarding-surface.test.ts` 比对真实设置项，更新 STATUS 的实际结果。
6. 运行全量验证，独立复审并复验发现的问题。仅在审查和验证通过后提交特性分支、推送并发起 PR，由维护者合并。
