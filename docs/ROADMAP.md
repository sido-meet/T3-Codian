# T3-Codian 开发与维护路线图

## 基线

`0.4.2` 已于 2026-12-30 发布。它完成了第一轮上下文注入评测，关闭 100 个独立跟踪的可复现产品契约或用户入口问题，并验证了隔离 Obsidian、DeepSeek Context Pack harness、CI 和 Release 资产的一致性。

本路线图把下一阶段分成三个方向。优先级由数据正确性、写入安全、可诊断性和维护成本决定。新需求只有在不破坏核心原则的情况下进入排期。

## 方向零：T3 原生线程管理与单 Vault 交互

目标是优先吸收 T3 Code 的线程对象管理能力，修正之前过度参考其他产品而忽略 T3 Code 原生右键菜单的问题。T3-Codian 固定绑定当前 Obsidian Vault，因此保留线程管理语义，收缩项目管理语义。

### 设计判断

- 会话行是可管理对象，右键打开线程生命周期动作。
- Pin、Snooze、Settle、Mark unread 适合当前插件的第一阶段。Rename、Copy 和 Tags 等组织增强能力在包体预算允许后加入。
- Move to project、Change project folder、New worktree、Hand off、Pop out into window 属于 T3 Code 控制平面能力，不进入插件核心路径。
- Archive 和 Delete 需要恢复入口、确认机制和兼容性测试后再开放。
- 线程动作必须等待 RPC 投影确认，不能只修改本地列表状态。

### 近期交付

- P0 线程右键菜单。
- P0 置顶、稍后处理、结算和标记未读。
- P1 手动重命名、复制会话 ID 或稳定链接、标签组织入口，复用已核对的协议命令并先解决包体预算。
- P1 归档恢复、删除确认、标题重新生成和撤销提示。
- P2 单 Vault 线程组、排序、PR 关联和跨端入口评估。

### 验收指标

| 指标 | 目标 |
| --- | --- |
| 历史弹层和宽屏列表右键行为一致率 | 100% |
| P0 线程动作经 RPC 服务端确认的比例 | 100% |
| 当前线程运行时其他线程仍可管理的比例 | 100% |
| 项目切换类入口出现在插件核心菜单的数量 | 0 |
| P0 动作失败后错误状态和恢复动作可见率 | 100% |
| 隔离 Vault 菜单真机回归通过率 | 100% |

详细实施计划见 [T3 原生线程管理交互实施计划](superpowers/plans/2026-12-30-t3-native-thread-management-ux.md)，架构取舍见 [ADR-0013](adr/0013-t3-native-thread-management.md)。

## 方向一：上下文正确性与可观测性

目标是让每次发送都能解释、复现和回放。

### 近期交付

- 建立 Context Contract Matrix，覆盖线程创建、每轮 dispatch、快照恢复、清空、移除、Related 变化和重试。
- 在 Context Pack、dispatch、RPC reconnect 和 edit proposal 中统一使用可记录的 revision 或 generation。
- 为 Context Inspector 增加来源 provenance、构建序号、失效原因和最终 wire 摘要。
- 增加长上下文、多轮、正文变化和多 provider 的 DeepSeek 对照样本。
- 记录 provider thread、context transfer 和 usage status，避免跨线程或跨尝试归因。

### 验收指标

| 指标 | 目标 |
| --- | --- |
| Inspector 与 wire 来源集合一致率 | 100% |
| 失效 Context Pack 被 dispatch 的次数 | 0 |
| 显式来源静默消失 | 0 |
| 评测场景具备期望回复、来源数和清理断言的比例 | 100% |
| 5,000 笔记 @ 搜索 p95 | 小于 200 ms |

## 方向二：Obsidian 原生知识工作流

目标是让 T3-Codian 更像 Obsidian 的知识操作层，同时保持用户对来源和写入的控制。

### 近期交付

- 改进当前笔记、标题祖先链、section/block、别名、标签、Properties、链接和反链的统一来源模型。
- 为 project-resume、literature-review 和 knowledge-audit 等知识 Skill 提供可查看的输入、输出和引用来源。
- 完成编辑提案在 Properties、章节、块和创建关联笔记场景下的统一 Diff、审批、审计和回滚。
- 补齐插入、复制和历史回复出口的 Markdown 安全策略，并在真实隔离 Obsidian 渲染器中验证。
- 通过轻量引导解释 `path-only`、Related 正文和显式附件的区别，减少用户对“为什么模型看到了这段内容”的疑问。

### 验收指标

| 指标 | 目标 |
| --- | --- |
| 写入操作经过显式 Diff 审批 | 100% |
| Vault 外路径进入 Context Pack 或写入目标 | 0 |
| 并发修改导致的错误写回 | 0 |
| 取消关闭标签后草稿和引用保留率 | 100% |
| 关系来源可追溯到路径和关系类型的比例 | 100% |

## 方向三：可维护性与发布安全

目标是降低单体视图、协议变化和发布流程对项目的长期风险。

### 2026-12-30 分层实施后的现状

当前 `main.js` 为 294,890 B，距离 294,912 B 硬门禁还有 22 B。`ObsidianT3CodeView.ts` 仍是主要产物来源，纯状态和 RPC 边界已经抽出，但组合根仍负责 DOM、Obsidian 事件、订阅生命周期和渲染。

审计结论是保留 RPC-only Bridge、T3Store 和 Context Pack 纯函数边界，已经完成第一阶段控制器抽离和第二阶段 RPC 传输、订阅、线程服务拆分。完整证据、拆分顺序和不建议方向记录在 [代码设计与包体审计](autonomous-dev/research/2026-12-30/design-and-bundle-audit.md) 与 [架构拆分计划](superpowers/plans/2026-12-30-architecture-and-interaction-split.md)。

不提高 288 KiB 硬上限，也不继续扩大私有属性压缩白名单。后续拆分只在能减少职责耦合或提高可验证性时进行，必须用真实入口回归和 metafile 变化证明收益。优先把视图剩余的 Obsidian 事件、渲染和订阅释放按生命周期归拢，再评估是否有安全的产物优化空间。

### 近期交付

- 以 context、retrieval、editing、sessions、transport、view model 和 rendering 为边界拆分 `ObsidianT3CodeView` 的职责。
- 让 `session-state`、`context-controller`、`thread-actions` 成为稳定的纯边界，继续迁移视图调用方，避免重新把业务状态塞回组合根。
- 让 `rpc-transport`、`rpc-subscriptions`、`rpc-thread-service` 逐步成为真实所有者，`RpcBackend` 只保留兼容 facade，新增调用不得绕过边界。
- 建立插话、打断、排队、重试、复制和流式选区的交互状态矩阵，所有状态都要有用户可见的原因与恢复动作。
- 增加协议兼容矩阵，覆盖当前支持的 T3 Code runtime、稳定版和 nightly 的 discovery、thread、message、approval、usage 和 reconnect 行为。
- 把 bundle 软阈值、metafile 体积报告和关键模块预算纳入 CI。
- 为配置类错误、协议错误、权限错误和 transport 错误建立结构化错误类型，统一设置入口和恢复动作。
- 增加英文界面基础和设置搜索声明式 API，消除现有 Obsidian lint warning。
- 让 Release workflow 在构建、测试、secret scan 和版本校验全部通过后再创建 Release。

### 验收指标

| 指标 | 目标 |
| --- | --- |
| `main.js` | 小于 294,912 B，超过 95% 时给出警告 |
| Release 资产与本地构建 SHA-256 一致率 | 100% |
| 生产代码新增依赖 | 0，除非有 ADR 和体积预算 |
| Obsidian lint | 0 errors，0 warnings |
| 版本、manifest、lockfile、versions.json 一致率 | 100% |
| 旧快照回归 | 每个持久化字段至少 1 个旧数据夹具 |

## 下一轮排序

### P0

1. T3 原生线程管理菜单与单 Vault 交互边界的真机回归和错误恢复。
2. Context Contract Matrix 与 dispatch freshness tracing。
3. 插话、排队、打断、停止回执和不确定发送的真实 RPC 兼容矩阵。
4. 插入光标位于 frontmatter 或未闭合代码围栏时的上下文守卫。
5. bundle 软阈值和 release workflow 门禁。

### P1

1. Context Pack 标题祖先链和更明确的行号、块定位。
2. 结构化错误分类、设置字段深链和恢复动作。
3. 稳定版 T3 Code 协议实测与最低兼容版本声明。
4. banner live region、审批耗时和工具执行耗时的可访问性与诊断改进。

### P2

1. i18n 基础和首批设置、横幅、错误、弹窗英文化。
2. metadataCache 增量索引和流式渲染合并。
3. 真实截图、GIF 和隔离 Vault 演示素材。
4. 多 provider 重复样本和长期评测趋势报告。

## 维护节奏

### 每个缺陷

- 先写最小复现和失败测试。
- 写出触发条件、根因、修复和验收标准。
- 检查生产入口、持久化数据、异步边界和隔离 Vault。
- 更新 issue ledger、评测记录和 `docs/STATUS.md`。

### 每个 PR

- 变更必须说明上下文生命周期、用户可见性、失效条件和回滚路径。
- 必须经过独立审查。
- 必须提供实际命令输出，不能只写“已通过”。
- 任何版本字段、协议字段或持久化字段变化都要有兼容性测试。

### 每个版本

- 从最新 `origin/main` 创建分支。
- 运行 typecheck、lint、Obsidian lint、test、coverage、build、bundle、secret scan 和生产依赖审计。
- 在隔离 Vault 重载最新 bundle，并核对版本与 SHA-256。
- 更新 CHANGELOG、release report、STATUS 和版本映射。
- PR CI 全绿后合并，再创建不可变版本 tag。
- 下载 Release 资产，核对文件大小、manifest 版本和 SHA-256。

### 每个季度

- 复核 T3 Code 上游协议与本地兼容矩阵。
- 复核 Obsidian API、社区插件审核要求和安全策略。
- 复盘评测趋势、bundle 预算、缺陷类型和用户反馈。
- 清理已失效的 backlog、过时的文档事实和历史环境假设。

## 维护停止条件

当某项功能无法满足来源可追踪、异步结果可判定、写入可审批、失败可恢复或发布可验证中的任一条件时，先补齐契约和评测，再继续扩大功能范围。
