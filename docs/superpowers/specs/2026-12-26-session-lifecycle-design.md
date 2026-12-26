# 连接与会话生命周期设计

**日期**：2026-12-26  
**关联 Issue**：[ #112 ](https://github.com/sido-meet/T3-Codian/issues/112)  
**状态**：Proposed

## 意图

统一连接、会话和单次运行的生命周期规则，优先消除异步操作完成顺序不确定时的状态覆盖问题。改造服务于 Obsidian 侧栏中的连接重试、会话切换、流式运行、停止和不确定发送恢复。

当前 `T3BackendManager`、`RpcBackend`、`T3Store` 和 `ObsidianT3CodeView` 各自维护一部分状态。现有实现已经有局部的 `connectEpoch`、订阅 generation 和 tab revision 保护，但这些保护没有统一的业务模型，管理器级别的并发连接也缺少单一的过期判定。

## 目标

- 建立纯函数、可单元测试的生命周期状态模型
- 为连接尝试、会话选择和运行请求提供稳定的 generation/request ID
- 让过期的异步完成结果不能覆盖当前连接或当前会话
- 保留当前 RPC 优先、CLI 降级、只读 Vault 和显式写入边界
- 先以最小接入方式保护 `T3BackendManager`，为后续控制器拆分提供基础

## 非目标

- 不新增或修改 T3 Code 远程协议
- 不在插件内启动 T3 服务
- 不改变现有侧栏视觉布局
- 不在本阶段重写 `ObsidianT3CodeView`
- 不改变本地 Vault 的读写权限边界

## 候选方案

### 方案 A：纯函数状态模型并渐进接入

新增小型生命周期模块，使用事件和不可变状态描述连接尝试、会话选择和运行请求。先将连接 generation 与请求 token 接入现有管理器和 store，再逐步迁移 UI。改动面小，能够保留已验证的 RPC/CLI 行为。

### 方案 B：一次性重写独立 SessionController

让新的控制器统一管理连接、会话、审批、草稿和上下文，侧栏只订阅控制器。长期边界清晰，但会同时重写多个已稳定模块，回归风险最高。

### 方案 C：只在现有方法中添加局部标志

继续在管理器和视图中增加布尔值、revision 和取消标记。交付较快，但规则继续分散，无法形成后续拆分的稳定契约。

本阶段采用方案 A。它提供可验证的核心契约，同时避免一次性重写侧栏。

## 生命周期模型

### 连接操作

每次 `connect()`、`pairWithCode()` 或 `dispose()` 都推进一个 manager generation。`retryRpc()` 通过 `connect()`，因此不额外推进 generation。RPC 内部自动重连继续使用 `RpcBackend` 自己的 transport epoch，不改变 manager generation。异步步骤完成后只有仍属于当前 generation 的操作可以写入 `activeBackend`、`T3Store` 或回退状态。旧 generation 的公开调用以 `LifecycleSupersededError` 拒绝，内部清理不得调用共享 backend 的断开方法来影响较新的 generation。

### 会话选择

每个线程订阅继续使用现有 thread subscription generation。第一阶段的 `SessionRequestToken` 只用于 pending dispatch，由线程 ID、连接 generation 和 request ID 组成。线程流详情、重同步和 tab 切换继续由现有 subscription generation 与 tab revision 保护，后续阶段再统一它们的契约。

### 运行请求

运行请求拥有稳定的 `commandId` 和 `messageId`。第一阶段把 `commandId` 作为 request ID，并把 `messageId` 纳入 token 以区分复用同一 command ID 的新逻辑请求。`messageId` 继续作为服务端幂等键，未确认重试必须保留原值。请求状态限定为 `idle`、`sending`、`uncertain`、`committed`、`cancelled` 或 `failed`。允许的转移为 `idle → sending`，`sending → committed | uncertain | cancelled | failed`，`uncertain → sending | committed | cancelled | failed`。终态事件幂等，其他 token 的事件保持当前状态不变。`committed`、`cancelled` 和 `failed` 仍然不在 store 中长期保留，和现有 pending dispatch 清理语义一致。

## 错误边界

本阶段不重写所有错误文案。生命周期模块为连接错误保留来源和是否可重试的信息，现有 UI 继续使用已存在的中文提示。后续可以基于同一契约把认证、协议、网络和项目目录错误映射为恢复动作。

## 验收标准

- 并发连接中，较早连接的成功、失败或 CLI 回退结果不能覆盖较新的连接
- 过期运行请求完成时，不会清除或修改当前 request 的 pending 状态
- 运行请求的取消、未确认和重复完成结果都有确定的状态转移
- 关键生命周期转移由纯函数单元测试覆盖
- 管理器回归测试覆盖快速重连、连接替代和过期完成结果
- 现有 `npm test`、类型检查、lint 和生产构建保持通过

## 后续拆分

第一阶段完成纯函数模型和管理器并发保护。第二阶段再将错误分类、审批恢复和草稿/上下文切换迁移到独立控制器。
