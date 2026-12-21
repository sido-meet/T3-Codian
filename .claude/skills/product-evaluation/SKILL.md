---
name: product-evaluation
description: Product quality evaluation workflow for T3-Codian. Use when establishing or updating the product baseline in docs/autonomous-dev/EVALUATION.md, measuring metrics (test pass rate, coverage, bundle size, search latency, operation counts, session recovery, workflow success), or comparing before/after a change.
---

# 产品评估工作流（product-evaluation）

## 原则

- 只用**真实可复现**的数据；不编造测试数据，不修改评估标准掩盖退步。
- 暂时无法量化的维度用固定评估标准和真实案例描述，并标注证据等级（亲自验证 / 源码确认 / 文档描述 / 推测）。
- 每次评估记录日期、分支、commit、运行命令与原始输出摘要，便于复现。

## 评估维度（固定）

| 维度 | 量化指标 / 判定标准 |
| --- | --- |
| 核心工作流完成效率 | 完成典型任务（带上下文提问、引用选区、采纳到笔记、恢复会话）所需操作次数/步骤 |
| Obsidian 原生融合程度 | 使用原生 API 的范围（MetadataCache、Vault、Workspace、Editor、Modal、setCssProps、MarkdownRenderer）与原生交互习惯 |
| T3 Code 集成完整度 | RPC/CLI 能力覆盖：线程、模型、权限、停止、审批、断线恢复；未知能力是否诚实标注 |
| 上下文质量 | Context Pack 预算、截断/来源审计、注入防护、关系检索相关性（样本案例） |
| 知识关联能力 | backlinks、links、tags、aliases、properties、headings、block refs、局部图谱的可用性 |
| 交互体验 | 键盘可达性、ARIA、窄/宽侧栏、主题适配、错误提示可操作性、弹层视口适配 |
| 稳定性 | 测试通过率、已知回归数量、断线/重连、会话恢复成功率 |
| 性能 | `@` 搜索/关系扩展 p95 延迟（5,000 笔记基准）、包体积与门禁余量、首字时延（如可测） |
| 隐私与安全 | 路径越界/符号链接、Markdown 净化、审批知情、凭据处理、无遥测/外部传输 |
| 可维护性 | 模块行数、类型检查、lint、测试数、文档与代码一致性 |
| 安装和上手成本 | 安装步骤数、首次配置步骤、社区插件目录合规、README/中文文档清晰度 |

## 必测基线命令

```bash
npm run typecheck
npm run lint
npm run lint:obsidian
npm run test:coverage
npm run build
node scripts/verify-bundle.mjs
```

记录：测试文件数/用例数、覆盖率（Stmts/Branch/Funcs/Lines）、`main.js` 字节数与门禁上限、`lint:obsidian` errors/warnings。
性能基准测试（如 `npm test -- tests/retrieval.test.ts tests/obsidian-index.test.ts`）单独列出耗时与 p95 断言。

## 输出格式（写入 `docs/autonomous-dev/EVALUATION.md`）

1. 更新“基线快照”表（日期 / 分支 / commit / 指标值 / 证据）。
2. 对比“上次基线 → 本次”，用箭头说明改善或退步；退步必须说明原因与处置。
3. 列出未能验证的维度与验证缺口（例如无法自动化控制的 Obsidian 桌面交互）。
4. 对每个候选任务给出“修改前 vs 修改后”的可比指标（如果任务有可量化效果）。

## 隔离要求

- 桌面/UI 验证使用隔离测试 Vault（临时目录或 `test-vault`），绝不使用真实私人 Vault。
- 测试 Vault 路径、截图、日志放在 `.autonomous-dev/` 等被 gitignore 的位置，不把个人数据提交入库。
