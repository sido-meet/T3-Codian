# T3-Codian 开发与维护路线图

## 基线

`0.4.2` 已于 2026-12-30 发布。它完成了第一轮上下文注入评测，关闭 100 个独立跟踪的可复现产品契约或用户入口问题，并验证了隔离 Obsidian、DeepSeek Context Pack harness、CI 和 Release 资产的一致性。

本路线图把下一阶段分成三个方向。优先级由数据正确性、写入安全、可诊断性和维护成本决定。新需求只有在不破坏核心原则的情况下进入排期。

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

### 近期交付

- 以 context、retrieval、editing、sessions、transport、view model 和 rendering 为边界拆分 `ObsidianT3CodeView` 的职责。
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

1. Context Contract Matrix 与 dispatch freshness tracing。
2. 插入光标位于 frontmatter 或未闭合代码围栏时的上下文守卫。
3. `t3c-edit` 结构化提案与复制出口的统一 Markdown 安全策略。
4. bundle 软阈值和 release workflow 门禁。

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
