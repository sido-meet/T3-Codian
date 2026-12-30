# 架构决策记录 (Architecture Decision Records, ADR)

本项目使用 ADR 记录重大架构与技术选型决策。每一个重要技术拐点或架构变迁均应在此留下可追溯的历史。

---

## 决策记录索引

| 编号 | 标题 | 状态 | 决策日期 |
| :---: | :--- | :---: | :---: |
| [0001-A](0001-init-project-and-engineering-governance.md) | 工程初始化与严谨治理规范建立 | **Accepted** | 2026-11-18 |
| [0001-B](0001-integration-architecture.md) | T3-Codian 核心集成架构选型（轻量原生客户端与 V2 协议） | **Accepted** | 2026-11-18 |
| [0002](0002-t3-cli-backend.md) | 通过 T3 CLI 接入桌面侧栏（基础降级基线） | **Superseded** | 2026-11-24 |
| [0003](0003-rpc-first-cli-fallback.md) | RPC First + CLI Fallback 混合后端与统一状态层设计 | **Superseded** | 2026-11-28 |
| [0004](0004-context-pack-and-trust-boundary.md) | Context Pack、统一预算与不可信 Vault 数据边界 | **Accepted** | 2026-12-18 |
| [0005](0005-native-edit-protocol.md) | Obsidian 原生编辑提案、Diff 审批与撤销边界 | **Accepted** | 2026-12-18 |
| [0006](0006-native-tool-bridge-blocker.md) | Obsidian 原生工具桥的可行性结论（阻塞） | **Blocked** | 2026-12-18 |
| [0007](0007-bundle-budget-256kib.md) | 生产包体积门禁从 200 KiB 调整为 256 KiB | **Accepted** | 2026-12-18 |
| [0008](0008-knowledge-skills-installation.md) | Obsidian 知识工作 Skills 的打包与安装边界 | **Accepted** | 2026-12-18 |
| [0009](0009-bundle-budget-288kib.md) | 生产包体积门禁从 256 KiB 调整为 288 KiB | **Accepted** | 2026-12-20 |
| [0010](0010-t3-code-backend-adaptation-direction.md) | 坚持 T3 Code 作为 Agent 后端，插件专注 Obsidian 适配层与远程/后台服务接入方向 | **Superseded by 0012** | 2026-12-20 |
| [0011](0011-session-lifecycle-state-machine.md) | 渐进式连接与会话生命周期状态模型 | **Accepted** | 2026-12-26 |
| [0012](0012-t3-codian-rpc-only-bridge.md) | T3-Codian Bridge 定位与 RPC-only 架构 | **Accepted** | 2026-12-27 |
| [0013](0013-t3-native-thread-management.md) | 吸收 T3 Code 原生线程管理并保持单 Vault 交互边界 | **Accepted** | 2026-12-30 |
| [0014](0014-session-and-rpc-boundaries.md) | 会话状态与 RPC 生命周期的职责边界 | **Accepted** | 2026-12-30 |

---

## ADR 编写规范

每个 ADR 文件应采用统一模板：
- **状态 (Status)**: Proposed / Accepted / Deprecated / Superseded
- **背景与上下文 (Context)**: 遇到了什么问题或需求？
- **决策内容 (Decision)**: 我们选择了什么方案？为什么？
- **后果与影响 (Consequences)**: 带来哪些收益与妥协？
