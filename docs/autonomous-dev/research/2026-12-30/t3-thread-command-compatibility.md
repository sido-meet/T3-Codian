# T3 Code 原生线程动作协议核对

## 核对日期

2026-12-30

## 核对对象

本机已安装的 T3 Code Nightly runtime。版本与连接诊断以当前运行时自报信息为准，安装路径不写入项目文档。

## 证据

解包本机 T3 Code `app.asar` 后，在桌面端 Orchestration v2 command schema 中找到以下客户端命令和字段。

| 交互 | command | 必要字段 | T3-Codian 状态 |
| --- | --- | --- | --- |
| 置顶 | `thread.pin` | `commandId`, `threadId`, 可选 `orderKey` | P0 已接入 |
| 取消置顶 | `thread.unpin` | `commandId`, `threadId` | P0 已接入 |
| 稍后处理 | `thread.snooze` | `commandId`, `threadId`, `snoozedUntil` | P0 已接入 |
| 取消稍后处理 | `thread.unsnooze` | `commandId`, `threadId`, `reason: "user"` | P0 已接入 |
| 结算 | `thread.settle` | `commandId`, `threadId`, 可选 `expectedLatestRunId` | P0 已接入 |
| 取消结算 | `thread.unsettle` | `commandId`, `threadId`, `reason: "user"` | P0 已接入 |
| 标记未读 | `thread.mark-unread` | `commandId`, `threadId` | P0 已接入 |
| 重命名 | `thread.metadata.update` | `commandId`, `threadId`, 可选 `title` | 协议层已接入，UI 延后 |
| 标签 | `thread.tag.set` | `commandId`, `threadId`, `tag`, `tagged` | 协议层已接入，UI 延后 |

桌面端 schema 同时声明了 `thread.archive`、`thread.unarchive`、`thread.delete` 和 `regenerateTitle`。这些能力仍留在后续阶段，因为插件需要先提供可见恢复入口、危险操作确认和完整协议兼容回归。

## 交互边界判断

- 当前 Obsidian Vault 是 T3-Codian 唯一项目上下文，菜单不提供项目切换。
- 工作树、跨项目移动、Hand off 和 Pop out 属于桌面端控制平面，不进入插件核心菜单。
- 历史弹层和宽屏会话列表的右键入口复用同一个菜单模型和动作执行路径。
- 列表动作先通过 RPC 写入服务端，再刷新线程投影。客户端不先伪造 pin、snooze、settle 或 title 状态。
- 线程操作复用现有 transport、project identity 和 displayed-thread freshness guard。

## 测试证据

- `tests/thread-menu-model.test.ts` 覆盖四项生命周期文案、旧快照缺失字段和产品边界。
- `tests/rpc-backend.test.ts` 覆盖生命周期 command payload、标题清理、标签校验、snooze 时间校验和已有 freshness guard。
- `tests/sidebar-view.test.ts` 覆盖历史与宽屏列表右键菜单、发送中仍可打开菜单和 pin 动作经 backend manager 派发。
