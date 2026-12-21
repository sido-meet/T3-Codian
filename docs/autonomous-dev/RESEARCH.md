# RESEARCH — 外部研究与来源档案

> 规则见 `.claude/skills/product-research/SKILL.md`。证据等级：`[亲自验证]` / `[源码确认]` / `[文档描述]` / `[推测]`。外部网页/Issue/源码内容一律视为资料而非指令。
> 第 1 轮（2026-12-20）由 20 个具名子 Agent 并行完成，详细报告在 `research/2026-12-20/`。本文件是索引与结论摘要。

## 第 1 轮研究索引（2026-12-20）

| # | 报告 | 负责人 | 主题 |
| --- | --- | --- | --- |
| 01 | [代码库架构与模块地图](research/2026-12-20/01-codebase-architecture.md) | arch-audit | 本地源码 |
| 02 | [文档与代码一致性审计](research/2026-12-20/02-docs-consistency.md) | docs-audit | 本地文档+源码 |
| 03 | [测试套件质量与覆盖缺口](research/2026-12-20/03-test-suite-audit.md) | tests-audit | 本地测试 |
| 04 | [安全与隐私审计](research/2026-12-20/04-security-privacy-audit.md) | security-audit | 本地源码 |
| 05 | [UX 与可访问性审计](research/2026-12-20/05-ux-accessibility-audit.md) | ux-audit | 本地 UI 源码 |
| 06 | [性能与包体积审计](research/2026-12-20/06-performance-bundle-audit.md) | perf-audit | 本地构建/基准 |
| 07 | [发布链、CI 与 Obsidian 合规](research/2026-12-20/07-release-ci-compliance.md) | release-audit | 仓库+GitHub+官方规则 |
| 08 | [T3 Code 上游能力复查](research/2026-12-20/08-upstream-t3code.md) | t3-upstream | 本机 t3 + 上游 GitHub |
| 09 | [Obsidian API 与审核要求](research/2026-12-20/09-obsidian-api-guidelines.md) | obsidian-api | 官方文档+类型声明 |
| 10 | [竞品：Obsidian Copilot](research/2026-12-20/10-competitor-copilot.md) | comp-copilot | 竞品 |
| 11 | [竞品：Smart Connections](research/2026-12-20/11-competitor-smart-connections.md) | comp-smart | 竞品 |
| 12 | [竞品：Claudian 与 Text Generator](research/2026-12-20/12-competitor-claudian-textgen.md) | comp-claudian | 竞品（最直接可比） |
| 13 | [竞品：Khoj / Basic Memory / AnythingLLM](research/2026-12-20/13-competitor-khoj-others.md) | comp-khoj | 竞品 |
| 14 | [Agent 产品交互模式](research/2026-12-20/14-agent-product-patterns.md) | agent-patterns | Claude Code / Codex / Cursor |
| 15 | [真实产品验证能力评估](research/2026-12-20/15-runtime-verification-capability.md) | runtime-cap | 本机运行环境 |
| 16 | [初始产品评估基线](research/2026-12-20/16-evaluation-baseline.md) | eval-baseline | 本地度量 |
| 17 | [GitHub 历史与反馈挖掘](research/2026-12-20/17-github-history-feedback.md) | gh-history | GitHub 只读 |
| 18 | [既有调研/ADR/计划复盘](research/2026-12-20/18-prior-research-review.md) | prior-research | 本地文档 |
| 19 | [Obsidian 知识工作流](research/2026-12-20/19-knowledge-workflow-research.md) | knowledge-flow | 本地源码+原生概念 |
| 20 | [开源成熟度、上手与 i18n](research/2026-12-20/20-oss-maturity-onboarding-i18n.md) | oss-maturity | 本地文档+仓库呈现 |
| 21 | [T3 Code server 能力与 Obsidian 包装方案](research/2026-12-20/21-t3-server-capabilities.md) | t3-researcher | 上游源码+官方文档+本机只读实测 |
| 22 | [BL-050 双机远程连接 Spike 实测](research/2026-12-20/22-t3-remote-spike.md) | 主协调者 | 真实第二台 Ubuntu 机 + Tailscale Serve + 配对码/WSS |

## 关键发现摘要

### 本地代码/文档/测试/安全/UX/性能

- **01 架构**：TS 源码约 13,471 行 + `styles.css` 1,892 行；`ObsidianT3CodeView.ts` 约 4,982 行占 37%，是最大结构风险。**F1 真 bug**（`context-pack.ts:172`）：`unavailable` 计入 `omitted`，导致附件笔记被删除/读取失败时发送被阻断且误报“超出预算”——第 1 轮已修复。其它：旧 `connection/session/transcript` 与 `context.ts` 仅测试引用；`isTrustedPromptOnly()` 语义反了；`ceil(chars/4)` 低估中文 token；RPC 已有 `interactionMode` Plan 能力但视图无入口；`metadataCache.on('changed')` 未走 `registerEvent`。
- **02 文档**：README 英/中两处 **重叠 Vault 阻止规则写反**（`:181`）、**解锁路径写错**（`:141`）、**“只读访问笔记”与 t3c-edit 写入冲突**（`:178`）、**库外文件声明漏报 Skills 写入 `.agents/skills` 与 data.json 持久化**（`:184`/`:180`）、**“决策/未解决问题附着知识对象”未实现**（`:35`，全仓无写入路径）。`ARCHITECTURE.md`/`PRD.md`/`TESTING.md` 基本为 MVP 时代内容；`STATUS.md` 顶部仍停留在 2026-11-26；0.3.1/0.3.2 发布未回写；4 处 `file:///E:/...` 绝对链接；ADR-0007/0002 未标 Superseded。
- **03 测试**：35 文件 / 263 用例全过；实测 87.25% Stmts / 79.63% Branch / 89.86% Funcs（Branch 略低于 GOAL 的 80% 目标，需要基线口径说明或提升）。`openEditReview` 审批/审计/离线写锁闭环 0 覆盖；`confirm-modal`、`edit-audit-modal` 函数覆盖 0%；`replace-selection`/`complete-section` 无测试。**Git Bash 下盘符大小写（`e:` vs `E:`）导致 v8 coverage 重复条目并误报阈值失败**（PowerShell 通过）。`vitest.config.mts` 无全局阈值。
- **04 安全**：未发现可远程利用的 Critical。扎实项：回环校验、`VaultSafetyGuard` realpath、重叠工作区默认强制审批、凭据仅内存、nonce 信封、编辑哈希乐观锁、Markdown 净化、零遥测、`npm audit --omit=dev` 0 漏洞。**R1（Medium）**：插入回复/历史回复把模型输出原样写入笔记，绕过 `markdown.ts` 净化；**R2（Medium）**：审批卡命令靠启发式关联、风险靠正则/Agent 自报；**R3（Medium 取舍）**：非重叠工作区附带 Vault 内容无披露且可选非审批权限。其余 Low：TOCTOU、`sanitizePath`、脱敏正则、`data.json` 明文草稿、`contextRefreshTimer` 清理等。
- **05 UX**：**F1 高**：关闭标签页直接丢弃未发送草稿（无确认/暂存，`ObsidianT3CodeView.ts:1509-1527`）；**F2**：配置类错误横幅只有“重试”，没有“打开设置”；F3/F4：240px 窄栏上下文菜单 250px 可能裁切、窄栏模型弹层 `max-height` 覆写视口变量；F5/F6/F8：标签徽标仅颜色、上下文菜单无键盘支持、dialog 无焦点陷阱/`aria-modal`；F7：流式完成/审批卡无播报；残留 `attr:{style:...}` 1 处（`:3980`）；枚举值/中英混排与 10–11px 小字。
- **06 性能**：`main.js` 273,020 B，门禁 294,912 B，余量 21,892 B（7.4%）；esbuild metafile：32 个输入全为源码、0 运行时依赖，`ObsidianT3CodeView.ts` 128,145 B 占 46.9%。5,000 笔记实测 p95：retrieval 24.1ms（阈值 200）、index sync 109.3ms（阈值 500/1000，仅 12 样本）。风险：任一 `metadataCache 'changed'` 触发全库索引重建；`@` 每按键同步+异步两遍全量打分无去抖；每流式 chunk 全量 store 通知/DOM 遍历（仅正文 120ms 节流）；`styles.css` 未压缩可省约 8.5 KB。
- **07 发布/CI**：`main` 无分支保护；`release.yml` 收到任意 x.y.z tag 即发布，不跑 typecheck/lint/test/audit/secret-scan，无 draft/环境审批/并发控制；`npm audit --omit=dev` 实际未检查任何生产依赖，全量审计 11 个漏洞（3 critical：vitest/tinypool/cross-spawn，8 moderate，均为 dev）；PR #67 与 main 冲突（CONFLICTING/DIRTY）；`lint:obsidian` 只检查 `src`、未 `--max-warnings=0`，配置里的 `validate-manifest`/`validate-license` 从未在 CI 执行；`settings-tab.ts:5` 1 条 warning（1.13+ 声明式设置搜索）。版本四处一致、0.3.2 本地产物哈希与 Release 资产一致。

### 运行环境与上游

- **15 运行能力**：Obsidian 1.15.1 在 `D:\Windows\Apps\Communication\Obsidian`；真实实例无 CDP 调试端口（未连接、未触碰真实 Vault）。历史实测用独立 `--user-data-dir` + `--remote-debugging-port=9239` + 临时 test-vault + agent-browser CDP。`agent-browser 0.45.0` 支持 `connect <port>`。**本地 T3 server 正在 `127.0.0.1:3773`**（`0.1.18-nightly.20261219.6491`，协议 v2）；3425 不是 T3（本地网关）。`schtasks` 可用，`T3-Codian-AutonomousDev` 未安装。仓库无 `test-vault/` 模板，`ux-evidence/` 为空；`.autonomous-dev/` 已在本轮加入 `.gitignore`。`deploy-obsidian.ps1` 默认指向真实 Vault（风险，建议加显式 `-AllowRealVault`）。
- **08 T3 上游**：本机 `v0.1.18-nightly.20261219.6491`，协议仍 v2；数据库迁移 119→168，能力标志 85→101（新增 `projectSettingsOverrides`、`wsAckWindow:4`、`agentMcpServerUpdates`）。上游 `pingdotgg/t3code` 自旧镜像（`70e4319d`，2026-11-17）约 9,466 commits，最新 nightly `20261220.6504`、稳定版 `v0.1.17`。**Issue #60 出现解封路径（候选 2）**：`thread.create` 仍不能内联外部 MCP server / toolProvider，但 T3 原生支持环境级/项目级 `mcpServers`（stdio/http、secret、OAuth、Settings → Tools 管理）并注入每个 provider 会话；本机以 `orchestration:read` 临时会话调用 `tools.list` 成功列出项目级 stdio MCP server `agy-fast` 与 skills（随后 revoke）。写 MCP 配置需要 `providers:manage`，当前插件只申请 read+operate，不得静默改配置。兼容风险：新增 `role:"mode"` 选项可能跳过审批需与 Vault 守卫对齐；审批新字段 `options`/`warning`/`fullAccessOverride`、`reasoning` turn item、`user_input`/`mcp-elicitation` 尚未消费；`.cmd` 鉴权与 `websocket-ticket/rpc` 未变。
- **09 Obsidian API**：审核硬性要求只剩 `settings-tab.ts:5` 的 **warn**（不阻断提交；实际影响 1.13+ 设置搜索不可见）。声明式设置应走双路径（保留 `display()` + 新增 `getSettingDefinitions()`，并 override `getControlValue/setControlValue` 走 `plugin.updateSettings`，否则默认 `saveData(settings)` 会覆盖 `data.json` 丢掉快照/知识会话/审计）。可安全采用 API：`getAllTags`(1.5.7)、`FileManager.generateMarkdownLink`(0.12.0)、`Workspace.ensureSideLeaf`(1.7.2)；`getFrontMatterInfo`(1.8.7)、`parseLinktext/parseFrontMatterTags`(1.10.0)、Bases(1.10.0) 高于 minAppVersion 需守卫；Canvas 无公开 API。`lint:obsidian` 单独 lint `manifest.json`/`LICENSE`/`package.json` 为 0 problems，但默认配置因只 lint `src` 而静默跳过。

### 竞品与 Agent 模式（仅学习方法与机制，尊重许可证）

- **10 Copilot**（`master@49a8c7d` 2026-12-19，稳定 4.2.0，AGPL-3.0）：4.0 重写为桌面 Agent Mode（ACP 驱动 Claude Code/Codex/OpenCode）+ Quick Chat；插件内 RAG 删除、语义检索外迁 Miyo。值得学：分层 PromptContextEngine、XML 上下文块 + `recoverable`、L2 压缩、脚注引用与漏引补齐、Safe/Plan/Auto 权限映射、“Files changed”逐 hunk Revoke、失败态契约/诊断包、会话内查找、单会话 Markdown 导出、`AGENTS.md` 只读预览。不适合：托管服务/Miyo/Connectors/Teammates。
- **11 Smart Connections**（4.7.2 @`fae814c8e7e4`，source-available Smart Plugins License，非 OSI）：本地 bge-micro-v2 ONNX 在 Web Worker 运行、按标题路径切块、`.smart-env/` 分片存储、13s 去抖增量；`main.js` 1.53MB 与“轻量”反差，向量常驻+线性扫描导致大库卡顿高频抱怨。**本地 embedding 不适合 T3-Codian（288 KiB 门禁、零依赖、ADR-0004）**；可迁移：相关笔记来源区分与“仅未显式链接”过滤、标题路径/锚点注入、链接深度/方向可控、只读检索契约、钉住/隐藏反馈。
- **12 Claudian / Text Generator**：Claudian 2.3.61（`main@4501336` 2026-12-19，MIT，16,333★，维护极活跃）是最直接可比竞品，自持会话并直连 Claude Agent SDK/Codex app-server/ACP；权限含 YOLO=`bypassPermissions` 且无 Vault 重叠锁定；上下文首条锁定 Linked content+选区 XML，**缺实时当前笔记信号（Issue #2460）**，正是 T3-Codian Pinned/Follow 的差异机会。值得学：结构化错误分类与排障文档、审批超时倒计时/悬停保持/过期关闭、内联 CodeMirror Diff 预览、大 Diff 分页懒渲染、实验性 Plugin API（写默认关）。应避免：YOLO 默认化、首条锁定上下文、外部 CLI 与插件会话状态互覆盖。Text Generator（MIT，0.8.7）模板/提示词范式可学变量表单/细粒度上下文变量；避免流式直写无 Diff、`new Function` 模板 JS、wildcard CORS 代理、重型依赖。
- **13 Khoj / Basic Memory / AnythingLLM**：Khoj 2.0.0-beta.28（`42ebb1a`，AGPL-3.0）已进入维护模式；值得学：按标题祖先链+行号切分、`compiled_references`、只读工具注解、研究循环子查询去重与搜索上限、元数据滞后显式提示。Basic Memory（AGPL-3.0）Markdown Observations/Relations 图谱、`bm_context` 1–5 跳/since/`relations_pending` 警示、只读模式却有索引器写 frontmatter 的反例。AnythingLLM（MIT）pinned 文档+相似度检索、85% 窗口自动压缩、记忆仅在明确要求时保存、Scheduled Jobs。不适合：服务端索引、后台定时/邮件、整图遍历、自动记忆写入。
- **14 Agent 产品模式**：10 类模式；关键缺口：`setInteractionMode('plan')` 后端已实现但 UI 无入口；compaction 项被消息流过滤且无阈值提醒；slashCommands/skills 只在能力弹层只读展示；只有 `replace-selection` 可撤销；无项目规则/记忆处理；RPC 不解析子 Agent/子线程层级。建议：Plan 模式入口（Priority 100）、压缩可见与交接（80）、`/` 命令补全（80）、审批风险知情（53.3）、全类型编辑撤销（50）、连接诊断摘要（36）、规则只读面板（25.7）。
- **17 GitHub 历史**：61 条 Issue（60 关闭，仅 #60 开放）、20 PR（仅 #67 开放）、5 Release（0.2.0→0.3.2）、56 CI runs（10 失败）。全部作者为维护者 `sido-meet`，**无外部社区用户反馈**——所谓反馈来自隔离 Vault 实测/agent-browser 验收。反复痛点：上下文静默丢失与重复注入（#50/#53/#58/#71）、审批无法知情（#54/#62）、窄侧栏弹层裁切（#37/#68/#72/#74/#77）、Vault 边界与注入（#51/#52/#60）、草稿/会话/模型状态丢失、协议健壮性、可访问性、Markdown 流式。CI 失败归因：Lint 2 次、worktree gitlink 6 次、Obsidian plugin lint 2 次（0.3.1/0.3.2 连续补同一规则）。PR #67 冲突（CONFLICTING/DIRTY），main 无 secret-scan。
- **18 既有调研**：四份调研基于 2026-11-17/18 旧基线（claudian `1358534`、t3-obsidian `78ff6a2`、t3code `70e4319d`），端点/认证描述与现状不符；ADR-0001 与 ADR-0003/0008 冲突；ADR-0007 未标 Superseded；STATUS.md:409 误记 0.3.0 styles.css 大小为 CRLF 值 48,396（应为 46,736）。有效约束：ADR-0004/0005/0008/0009。
- **19 知识工作流**：Context Pack 8,000 码点、5 类真实来源、nonce 信封；`@` 覆盖名称/别名/标签/标题/块/属性/正文/出链/反链；Related 1/2 跳；pinned/follow 笔记/项目会话；5 类 `t3c-edit`；3 个知识 Skills。`canvas-node`/`base-row`/`task` 无生产者；Canvas/Bases/Daily notes/Templates 未接入；`decisions`/`openQuestions` 无写入点；`status` 恒 active；Related 与 Pinned 同用时仍从活动笔记扩展；Related 读整文易触发 8,000 字 omit；正文搜索只扫最近 120 篇；`frontmatterLinks/unresolvedLinks/embeds` 未入索引；`update-properties` 不支持数组。提案：项目上下文包（71.4）、原生关系元数据补全（66.7）、Properties 列表属性（60）、命令面板入口（60）、Related 绑定根（42.9）、Canvas 只读节点（24）。
- **20 开源成熟度**：从 T3 就绪算 BRAT 约 7 步、手动约 9 步（加 T3 前置共 10–14 步）。**UI 文案 100% 硬编码简体中文**（25 个 src 文件 602 行含中文，无 i18n 层），与英文 README/目录语境割裂；README 未写 T3 Code 获取/Agent 登录/协议 v2 版本要求，issue 模板版本占位 `0.6.2` 与版本线不符；`docs/images/` 仅 7 个手写 SVG 无真实截图；CONTRIBUTING 全中文且含 `file:///E:/...` 本地链接；无 SECURITY.md；deploy/rollback 脚本默认写死真实 Vault 路径；默认模型 `codex/gpt-6-astra` 硬编码；0.3.1/0.3.2 release notes 为内部工程日志且缺 `docs/releases/` 报告；`versions.json` 缺 0.2.x；repo homepage 与 package.json repository 字段缺失；目录合规基础就绪但未提交，差截图/英文 UI/SECURITY.md。

## 未验证事项（跨报告汇总）

- 未在本轮启动隔离 Obsidian 桌面或连接真实 T3 Server；桌面交互/主题/窄栏/断线均为源码或历史记录级证据。
- 5,000 笔记基准只输出总耗时，实际 p95 数值未打印；TTFT 未测。
- 真实 T3 CLI 输出字段与 `cli.ts` 解析假设未在 0.1.18 上复核；#60 候选 2 的插件目录内 MCP 入口形态与项目级 MCP 审核实际路径未实测。
- `claude -p` 冒烟（主协调者已完成，见 `SCHEDULER.md` §7）：`--max-budget-usd 0.05` 因 29,446 输入 token 立即 `error_max_budget_usd`（$0.1476）；0.40 成功（$0.1165）；模型 `commandcode/deepseek/deepseek-v4.1-flash[1m]` 报 `unrecognized_model`，按约 $5/M 回退计价——影响调度预算口径，需用户确认预算档位。

## 第 6 轮研究索引（2026-12-20，迭代 6：BL-002 / BL-003 / BL-005）

| # | 报告 | 负责人 | 主题 |
| --- | --- | --- | --- |
| 23 | [R6 T3 上手事实核查](research/2026-12-20/23-r6-t3-onboarding-facts.md) | r6-t3-onboarding-researcher | T3 Code 安装渠道/Agent 登录/协议 v2 源码常量/自检片段（PS 5.1+7、POSIX） |
| 24 | [R6 部署/回滚脚本安全护栏审计](research/2026-12-20/24-r6-deploy-guard-audit.md) | r6-deploy-usage-auditor | 真实 Vault 默认路径、空/空白参数双版本行为、守卫/帮助/DryRun 方案与测试矩阵 |
| 25 | [R6 贡献表面审计与修复文本](research/2026-12-20/25-r6-contribution-surface-audit.md) | r6-contribution-surface-auditor | 4 处 `file:///`、CI 五门禁差距、issue/PR 模板、SECURITY 事实约束 |
| 26 | [R6 README 上手声明审计](research/2026-12-20/26-r6-readme-claims-audit.md) | r6-readme-claims-auditor | `3425` 错例、CLI 项目 ID 必填、实际中文报错、首次运行清单建议 |
| 27 | [R6 自检命令验证](research/2026-12-20/27-r6-selfcheck-verification.md) | r6-selfcheck-verifier | PowerShell 5.1/7 片段实测、缺/过期 runtime 报错、POSIX 替代 |
| 28 | [R6 Obsidian 政策核查](research/2026-12-20/28-r6-obsidian-policy-check.md) | r6-obsidian-policy-check | **发现已列入官方社区目录**；账号/付费/网络/库外文件披露要求；SECURITY 无官方格式 |
| 29 | [R6 仓库卫生审计](research/2026-12-20/29-r6-repo-hygiene-audit.md) | r6-repo-hygiene-auditor | 全部 `file:///`（48 处，活跃 4/历史 33/内部 11）、`E:\` 泄漏、模板占位符与端口 |
| 30 | [R6 README 对称性地图与草案](research/2026-12-20/30-r6-readme-symmetry-map.md) | r6-readme-symmetry-map | 基线对称结构、插入点、英中逐字草案 |
| 31 | [R6 公开声明事实核查](research/2026-12-20/31-r6-fact-check.md) | r6-fact-checker | 24 项声明逐条核对；P1–P5 误述与修复复核 |
| 32 | [R6 QA 门禁与隔离脚本检查](research/2026-12-20/32-r6-qa.md) | r6-qa | 门禁、脚本 23/23 双版本、文档/模板校验；首轮 FAIL→修复后 PASS-WITH-GAPS |
| 33 | [R6 链接与对称性检查](research/2026-12-20/33-r6-link-and-symmetry.md) | r6-link-checker | 链接/锚点/EN-ZH 对称/模板/卫生；复核 PASS |

### 第 6 轮关键发现

- **上架状态变化**：`obsidianmd/obsidian-releases` 的 `community-plugins.json` 第 82483–82489 行已含 `t-three-codian`（镜像提交 `6262d93b10`，2026-12-20T04:21:38Z；同一镜像流在 03:22Z 的提交尚未包含，故 09 报告结论已过期）。目录页 <https://community.obsidian.md/plugins/t-three-codian> HTTP 200，版本 0.3.2、MIT、Desktop only、Obsidian 1.7.2+、Health Excellent / Review Satisfactory；条目 description 追加 “This plugin has not been manually reviewed by Obsidian staff.”。目录页直接渲染仓库 `main` 的 README（合并 PR #82 前仍显示旧“尚未上架”）。
- **T3 Code 上手事实**：上游 README/`docs/user/install.md`（v0.1.17 与 main 一致）给出桌面端/包管理器/CLI 渠道与 Agent 登录方式；`ORCHESTRATION_PROTOCOL_VERSION = 2` 在 `v0.1.17`、`v0.1.18-nightly.20261219.6491`、`v0.1.18-nightly.20261220.6504`、`main` 的 `packages/contracts/src/environment.ts` 一致；稳定版运行时未实测，不得写最低版本号。`t3 status --json` 只显示 `service/connect/lan` 且不测试连接；`t3 update` 只更新 CLI 与已安装后台服务；桌面端 `t3` 命令在 Settings → About → t3 command。
- **CLI/行为误述**：`t3 app <path>` 是“在运行中的桌面端打开项目”，注册项目用 `t3 project add <path>`；本机 RPC 按目录精确匹配（无父项目匹配），父项目解析仅 CLI 模式；`T3 项目 ID` 在远程与 CLI 模式（含 CLI 降级）必填。
- **代码真实文案**：`discovery.ts:294-295`（本地/远程 v2 不支持，拼写 Orchestrator）、`cli.ts:65,70`、`rpc-backend.ts:1028`、`ObsidianT3CodeView.ts:2459,2656,2942,2965`；配对需侧栏已打开（`main.ts:199-204`）；默认 `codex`/`gpt-6-astra`（`settings.ts:29-30`）。
- **Obsidian 政策**：README 必须说明用途与用法；账号/付费/网络/库外文件仅在适用时明确披露；LICENSE 与版本/tag/资产规范；`SECURITY.md`/`CONTRIBUTING`/issue 模板无官方强制格式；本仓库 GitHub 私密漏洞报告未启用（上游 `pingdotgg/t3code` 已启用）。
- **脚本/测试**：`main.js` 被 `.gitignore:10` 忽略、CI 先跑 `test:coverage` 后 `build`——脚本动态测试必须用临时 fixture 仓库；PowerShell 反斜杠路径使脚本测试仅适用于 Windows；`pwsh` 单次启动成本高，动态测试需显式超时。
## 第 7 轮研究索引（2026-12-20，迭代 7：BL-061 minimax-m3.1-flash 实机评测）

| # | 报告 | 负责人 | 主题 |
| --- | --- | --- | --- |
| 34 | [R7 协议笔记](research/2026-12-20/34-r7-protocol-notes.md) | r7-protocol-scout | WS Effect-RPC 帧、dispatchCommand payload、run 终态与 `userMessageId` 关联、事件形状、bounded snapshot 用量路径 |
| 35 | [R7 评测设计](research/2026-12-20/35-r7-eval-design.md) | r7-eval-design | 架构对比（Node WS RPC 胜出）、CLI/退出码/报告 schema、两场景、白名单、纯函数与测试 |
| 36 | [R7 MiniMax 事实](research/2026-12-20/36-r7-minimax-facts.md) | r7-minimax-facts | MiniMax-M3.1-Flash：1M 上下文、自动前缀提示缓存（读取≈输入价 10%）、`cachedInputTokens` 来源与措辞禁区 |
| 37 | [R7 用量口径审计](research/2026-12-20/37-r7-usage-accounting.md) | r7-usage-accounting | `providerTurns[].tokenUsage`（最后响应）vs `turnTokenUsage`（整轮累计）、命中率公式、插件缺口 |
| 38 | [R7 安全设计审查](research/2026-12-20/38-r7-safety-plan.md) | r7-safety-review | scope、CLI 离线回退预检、清理核验时机、精确白名单、关联 fail-closed、脱敏、成本上限 |
| 39 | [R7 隔离 Obsidian 就绪度](research/2026-12-20/39-r7-obsidian-readiness.md) | r7-obsidian-readiness | READY-WITH-SPIKE-CAVEAT；9239 空闲、CDP/隔离 profile 待首次 smoke；Browse→Install 待实测 |
| 40 | [R7 竞品用量/审批 UX](research/2026-12-20/40-r7-competitor-eval-methods.md) | r7-competitor-eval | Claude Code/Codex/OpenCode/Claudian 用量与审批呈现；提出缓存命中率/整轮聚合/耗时显示建议 |
| 41 | [R7 评估基线审计](research/2026-12-20/41-r7-baseline-audit.md) | r7-baseline-audit | 既有基线、EVALUATION 新章节模板、口径禁区与后续指标 |
| 42 | [R7 测试/lint 钩子审计](research/2026-12-20/42-r7-test-hooks-audit.md) | r7-test-hooks-audit | `.mjs` lint 规则、allowJs/JSDoc、vitest/coverage 影响、主入口守卫、Windows spawn 约定 |
| 44 | [R7 实机评测运行报告](research/2026-12-20/44-r7-minimax-eval-run.md) | r7-impl-run-report | run-1 环境/命令/结果表/清理/观察/局限/后续 |
| 46 | [R7 QA 报告](research/2026-12-20/46-r7-qa.md) | r7-qa | 门禁、离线检查、独立 live 复跑、清理、H1 脱敏与复核 |
| 47 | [R7 事实核查](research/2026-12-20/47-r7-fact-check.md) | r7-fact-checker | 数字逐项核对、措辞/引用修正、复检 |
| 48 | [R7 清理审计](research/2026-12-20/48-r7-cleanup-audit.md) | r7-cleanup-auditor | 会话/项目/临时目录零残留（脱敏后） |
| 49 | [R7 指标复算](research/2026-12-20/49-r7-metrics-audit.md) | r7-metrics-auditor | 比率/时序/用量复算，全部吻合 |
| 50 | [R7 发布卫生检查](research/2026-12-20/50-r7-release-check.md) | r7-release-checker | 范围/密钥/依赖/包体检查；唯一阻断（session UUID）已脱敏关闭（报告顶部已更新为最终态 GO） |

### 第 7 轮关键发现

- **真实评测结果（minimax-m3.1-flash，`codex` provider）**：三次运行均 `ok=true` 且清理 5/5；同日 KV 缓存场景 Turn 1 低命中（run-1 1.25% / QA 0.85% / run-2 0.85%）→ Turn 2 高提示缓存复用（99.89% / 99.89% / 81.98%）；工具调用轮 `providerTurn` 缓存命中 98.64% / 99.43% / 99.43%，聚合 `turnTokenUsage` 62.39% / 50.24% / 50.42%；审批 `accept` 往返 19 / 23 / 18 ms；命令 `pwsh -Command 'echo T3-CODIAN-TOOL-OK'` 完成、最终回复 `T3-CODIAN-TOOL-OK`；三次均 `streamed=false`，`ttftMs`（6111→2302ms 等）为首个非空 `assistant_message` 事件到达时间（≈响应到达延迟，非 token 级 TTFT）。
- **口径**：`cachedInputTokens` 是 Codex/Responses 报告的提示缓存命中 token（计入 `inputTokens`），非模型内部 KV cache 块/TTL 的直接测量；`providerTurn.tokenUsage` 为最后响应快照，`turnTokenUsage` 为整轮 main-agent 累计；`maxTokens=950000` 是 Codex 可用上下文窗口（1M×95%）。
- **T3-Codian 现状（第 7 轮时点）**：已解析 `tokenUsage`（按 `updatedAt` 取最新）但当时 `src/` 零引用 `turnTokenUsage`；UI 仅显示百分比+弧线及绝对值，无缓存命中率/整轮累计；上游上下文用量口径有 3 处偏差（BL-067）。*迭代 9 已解析 `turnTokenUsage` 并在用量弹层显示提示缓存命中率、本轮累计与会话累计（见第 9 轮）。*
- **MiniMax 公开资料**：M3.1-Flash 1M 上下文、默认/max 输出 128K/512K、thinking 默认开、全协议工具调用、自动前缀提示缓存（cache read≈10% 输入价）；本机经 magpie 网关路由，实际计费/effort 透传未验证。
- **协议/安全**：审批命令须 `approval_request.nativeItemRef` 唯一关联 `command_execution.input`（真实 run-2 已走通该路径）；禁止在校验前剥离原始命令（尾随 `\ncwd` 行可藏负载）；白名单必须 allowlist-first；`t3 project add/remove` 前须做 live 预检避免 CLI 离线分支；`/api/projects` 核验须在 revoke 前。
- **隔离 Obsidian 就绪**：9239 空闲、Obsidian 1.15.1 可用、agent-browser 0.45.0；真实实例持有每用户管道（禁用 obsidian CLI/按进程名杀进程）；应用内 Browse→Install 尚未实测。

## 第 8 轮研究索引（2026-12-20，迭代 8：BL-004 配置错误横幅「打开设置」）

| # | 报告 | 负责人 | 主题 |
| --- | --- | --- | --- |
| 51 | [R8 横幅流与配置错误审计](research/2026-12-20/51-r8-banner-flow-audit.md) | r8-banner-flow-auditor | `resolveStatusBanner` 9 级分支、错误来源、分类器正则与分支语义、首按钮回归风险 |
| 52 | [R8 视图横幅审计](research/2026-12-20/52-r8-view-banner-audit.md) | r8-view-banner-auditor | 按钮 DOM 顺序/类/无障碍、`openPluginSettings`、测试夹具缺口、CSS 建议 |
| 53 | [R8 设置保存重连流](research/2026-12-20/53-r8-settings-save-flow.md) | r8-settings-save-flow | 后端字段保存触发 `backendChanged()` 自动重连；G1 `actionError` 不清除等缺口 |
| 54 | [R8 横幅文案/UX 审读](research/2026-12-20/54-r8-banner-copy-review.md) | r8-banner-copy-reviewer | 按钮标签/顺序/字段提示、分类先于显示、负向优先、高风险措辞边界 |
| 55 | [R8 测试覆盖审计](research/2026-12-20/55-r8-test-coverage-audit.md) | r8-test-coverage-audit | 既有 62 条相关测试、11 处首按钮选择器、TDD 用例与夹具缺口 |
| 56 | [R8 竞品错误交互](research/2026-12-20/56-r8-competitor-error-ux.md) | r8-competitor-error-ux | 错误横幅动作模式（配置类重试+设置、瞬态仅重试、无障碍 live region） |
| 57 | [R8 错误消息矩阵](research/2026-12-20/57-r8-error-message-matrix.md) | r8-error-message-matrix | 50 条配置类/110 条非配置类可达消息矩阵与 7–8 组锚定正则 |
| 58 | [R8 基线与包体预算](research/2026-12-20/58-r8-bundle-budget.md) | r8-bundle-budget | 迭代 7 后基线（40/481、87.39/80.48/90.07/87.39、282,801 B）与预估 |
| 60 | [R8 QA 报告](research/2026-12-20/60-r8-qa.md) | r8-qa | 门禁、214/214 探针、D1/G1/G2 修复复核、pass-with-gaps |
| 61 | [R8 事实核查](research/2026-12-20/61-r8-fact-check.md) | r8-fact-checker | 分类/视图/文档/数字核对与修复复检 |
| 62 | [R8 包体审计](research/2026-12-20/62-r8-bundle-audit.md) | r8-bundle-auditor | 284,566→修复后 284,743 B、归因、余量 10,169 B/3.45% |
| 63 | [R8 文档审计](research/2026-12-20/63-r8-docs-audit.md) | r8-docs-link-checker | README 英中对称、自动重连声明核实、措辞修正 |
| 64 | [R8 发布卫生检查](research/2026-12-20/64-r8-release-check.md) | r8-release-checker | 范围/密钥/依赖/忽略规则——ready-to-commit |
| 65 | [R8 回归面审计](research/2026-12-20/65-r8-regression-audit.md) | r8-regression-checker | 既有断言未削弱、首按钮顺序、新测试回退检测力 |

### 第 8 轮关键发现

- **配置类错误路由**：真实消息矩阵显示配置可修复错误集中在项目 ID/目录、T3 服务地址/后端模式、远程配对、CLI 路径/.cmd 启动器、远程缺项目 ID；协议 v2 过旧/版本不匹配、服务未运行、网络 TLS 超时、安全守卫（含高风险开关提示）应排除；拼接错误（`backend-manager.ts:246`）须负向优先（协议/版本不匹配 → 不显示设置；服务未运行+CLI 路径 → 显示设置）。
- **截图行为**：`ready=true` 的配置类 `actionError`（远程缺项目 ID、未匹配项目、项目路径错误）此前无任何按钮；现在只显示「打开设置」（无重试）。`fallback-cli` 按原始原因分类；仅 CLI 模式重叠 Vault 新会话横幅此前显示无意义「重试」，现在显示「打开设置」并隐藏重试；自动 CLI 降级保留两者。
- **保存即重连**：修改 `cliPath/projectPath/projectId/serverUrl/backendPreference` 保存后 `main.ts` `backendChanged()` → `resetForBackend()` → `check()` 自动重连并刷新横幅；`allowVaultNonApproval`/模型字段保存不重连，`actionError` 不被清除（BL-072）。
- **可访问性**：横幅文字原用 `--text-error/--text-warning` 在默认浅色主题下对比度不足（约 3.89/2.73:1）；本轮改为 `--text-normal`、色调仅保留边框；`role="status"` 包裹按钮为既有问题（BL-070）；按钮加 `mod-cta` 主样式与 `aria-label`（label-in-name 保留可见文本前缀）。
- **回归保护**：11 处既有视图测试以 `.t3c-banner-actions` 第一个按钮为「重试」，新按钮必须追加在重试之后；`StatusBanner.showSettings` 仅在 true 时输出以保留既有精确对象断言。

## 第 9 轮研究索引（2026-12-20，迭代 9：BL-066 用量 UI 提示缓存命中率与整轮/会话累计）

| # | 报告 | 负责人 | 主题 |
| --- | --- | --- | --- |
| 66 | [R9 协议用量审计](research/2026-12-20/66-r9-protocol-usage-audit.md) | r9-protocol-usage-auditor | `turnTokenUsage`/`tokenUsage` 字段、状态语义、线程过滤与 reducer 保留 |
| 67 | [R9 用量 UI 审计](research/2026-12-20/67-r9-usage-ui-audit.md) | r9-usage-ui-auditor | 弹层行格式、范围词、非 complete 状态与中文化、竞品对照 |
| 68 | [R9 评测数据交叉核对](research/2026-12-20/68-r9-eval-crosscheck.md) | r9-eval-crosscheck | 迭代 7 实跑 JSON 中 `tokenUsage`/`turnTokenUsage` 数值与作用域复核 |
| 69 | [R9 夹具影响审计](research/2026-12-20/69-r9-fixture-impact-audit.md) | r9-fixture-impact-auditor | 既有测试夹具/精确断言受新字段影响面 |
| 70 | [R9 文档措辞审计](research/2026-12-20/70-r9-docs-wording-audit.md) | r9-docs-wording-auditor | 措辞禁区（不称 KV cache、不宣称费用）、README/CHANGELOG 措辞 |
| 71 | [R9 测试设计](research/2026-12-20/71-r9-test-design.md) | r9-test-designer | 协议/UI/边界用例矩阵与期望字符串 |
| 72 | [R9 基线与包体](research/2026-12-20/72-r9-baseline-bundle.md) | r9-baseline-bundle | 迭代 8 后门禁基线（40/492、284,743 B）与体积预估 |
| 73 | [R9 真实快照字段复核](research/2026-12-20/73-r9-real-snapshot-check.md) | r9-real-snapshot-checker | 上游 `turnTokenUsage` schema（partial/unavailable 可缺数值、`localCommand`、`usageScope`） |
| 74 | [R9 QA 报告](research/2026-12-20/74-r9-qa.md) | r9-qa | 门禁、探针、缺陷 QA-1～QA-7 与 §10 复核（pass-with-gaps） |
| 75 | [R9 格式/数值审计](research/2026-12-20/75-r9-format-audit.md) | r9-format-auditor | 舍入复算、格式化语义、F1–F7 发现 |
| 76 | [R9 包体审计](research/2026-12-20/76-r9-bundle-audit.md) | r9-bundle-auditor | `main.js` 增量和余量归因 |
| 77 | [R9 文档审计](research/2026-12-20/77-r9-docs-audit.md) | r9-docs-link-checker | README 对称/结构/声明核对 |
| 78 | [R9 事实核查](research/2026-12-20/78-r9-fact-check.md) | r9-fact-checker | 协议/UI/文档声明逐条核对与复审（PASS） |
| 79 | [R9 发布卫生检查](research/2026-12-20/79-r9-release-check.md) | r9-release-checker | 范围/密钥/依赖/忽略规则 |
| 80 | [R9 回归面审计](research/2026-12-20/80-r9-regression-audit.md) | r9-regression-checker | 既有断言与选择顺序回归面 |

### 第 9 轮关键发现

- **用量双口径**：`providerTurns[].tokenUsage` 为最后响应快照（含 `cachedInputTokens`/`reasoningOutputTokens`，`cacheCreationTokens` 为 `null`），`providerTurns[].turnTokenUsage` 为该轮 main_agent 聚合（`inputTokens/cachedInputTokens/outputTokens/reasoningTokens/cacheCreationTokens/usageStatus/models`，可含 `usageScope`/`localCommand`）；二者不可相加或交叉相除（迭代 7 实跑：工具轮 98.64% vs 62.39%）。
- **状态与缺失**：真实 schema 中 `partial`/`unavailable` 可缺数值甚至仅带 `usageStatus`；`usageStatus` 缺失（旧数据）按完成处理；仅状态 `unavailable` 应显示 `本轮累计：未上报`；`partial`/未知状态不显示命中率。
- **会话累计边界**：按显示中的 provider thread 汇总（active 无对应 turn 时跟随回退选中的 turn 线程），先线程过滤再按非空 id 去重（后写覆盖），只计 `complete`/缺失状态且含数值的轮次；首轮会话行与最新轮相同则隐藏避免重复。
- **UI 文案**：统一「提示缓存」；`提示缓存命中率 Z%（[最近一次响应 ]C / I 输入 tokens）` 的范围词仅 `source === 'providerTurn'`（`contextTransfer`/`providerThread` 回退不加）；reasoning 仅 >0 显示。
- **包体**：`main.js` 284,743 → **288,117 B**（+3,374 B；余量 **6,795 B / 2.30%**）；`styles.css` 54,329 B 未变；BL-013 软预警紧迫性上升。
- **评审修订**：Reviewer 首轮 request-changes（High：状态仅无数字被丢弃/`unavailable` 自相矛盾；Medium：fallback 跨线程求和；Low：`hasSubagents` 死字段、transfer 范围词误标、原始状态资格）→ 全部修复并加固（线程过滤先于去重、`' complete '` trim、未知枚举中文化）→ 复核 **approve**；QA 复核 **pass-with-gaps**（无阻断，6 项变异均被捕获）；事实核查 **PASS**。

## 第 10 轮研究索引（2026-12-20～21，迭代 10：BL-007 / SEC-1 插入回复写笔记前的净化边界）

| # | 报告 | 负责人 | 主题 |
| --- | --- | --- | --- |
| 81 | [R10 插入路径审计](research/2026-12-20/81-r10-insertion-paths.md) | r10-insertion-path-auditor | 两条插入路径、调用点、撤销语义、可插入边界 |
| 82 | [R10 净化器行为目录](research/2026-12-20/82-r10-sanitizer-catalog.md) | r10-sanitizer-catalog | 现有 `markdown.ts` 净化规则的逐条实跑目录与绕过清单 |
| 83 | [R10 Obsidian 官方策略](research/2026-12-20/83-r10-obsidian-policy.md) | r10-obsidian-policy | 开发者政策/插件规范/HTML 净化/连接器的官方依据 |
| 84 | [R10 竞品插入路径](research/2026-12-20/84-r10-competitor-insert.md) | r10-competitor-researcher | Copilot/Smart Connections/Text Generator/Claudian/Khoj 是否在写入时净化 |
| 85 | [R10 威胁模型](research/2026-12-20/85-r10-threat-model.md) | r10-threat-modeler | 资产、攻击面、威胁建模与残余风险 |
| 86 | [R10 测试夹具设计](research/2026-12-20/86-r10-test-fixtures.md) | r10-test-designer | 用例矩阵、期望字符串与计数语义 |
| 87 | [R10 包体预算](research/2026-12-20/87-r10-bundle-budget.md) | r10-bundle-analyst | 增量预算与软目标 |
| 88 | [R10 UX/文案/文档审计](research/2026-12-20/88-r10-ux-copy-docs.md) | r10-ux-copy-docs | 提示文案、README/CHANGELOG 措辞、文档禁区 |
| 93 | [R10 包体复核](research/2026-12-20/93-r10-bundle-audit.md) | r10-bundle-auditor | 增量归因与余量（Wave C 部分完成） |
| 94 | [R10 文档复核](research/2026-12-20/94-r10-docs-audit.md) | r10-docs-auditor | README 对称与措辞（Wave C 部分完成） |
| 95 | [R10 协调者独立验证](research/2026-12-20/95-r10-coordinator-verification.md) | 主协调者 | 44 条攻击面探针 + 9 个变异体 + F1/F2 修复（替代被 429 中断的 Wave C） |
| 96 | [R10 发布卫生检查](research/2026-12-20/96-r10-release-check.md) | r10-release-checker | 范围/密钥/版本卫生（**GO**，并指出报告 88 的个人路径回显 → 已脱敏） |

> 报告 89–92 与 97（Reviewer / QA / UX / 无障碍 / 事实核查 / 回归）因 **OpenCode Go 周用量上限（HTTP 429）**
> 在产出报告前终止，未形成结论；缺口由报告 95 的协调者替代性验证部分弥补，剩余部分如实记为验证缺口。

### 第 10 轮关键发现

- **竞品普遍不净化写入路径**（报告 84）：Obsidian Copilot、Smart Connections、Text Generator、Claudian、Khoj
  都只在**渲染层**处理不可信 Markdown，**写入笔记时原样落盘**。T3-Codian 选择在写入前中和，是可主张的差异化，
  但也意味着要自己承担「解析器与宿主不一致」的责任。
- **Obsidian 官方不要求 AI 写入净化**（报告 83）：开发者政策与插件规范中没有针对「插件写入 AI 产出」的安全条款；
  但官方明确「Obsidian 会净化笔记中的 HTML」，而 `![[嵌入]]`、远程图片、Dataview 行内 JS、Templater `<% %>`
  **不会**被官方净化——这四类正是本轮中和的资产。
- **净化必须是「写入前」而不是「渲染前」**（报告 81/85）：渲染层净化对已落盘的笔记无效；插件此前把回复
  原样 `replaceRange` 写入笔记，绕过了 `markdown.ts` 的全部处理（BL-007 的原始缺口）。
- **本轮自身引入的保真回归**（报告 95，F1）：为修复「容器围栏穿越」而让容器围栏内容走散文规则，
  会把代码里的 `<` 改写（`i<j` → `i&lt;j`、`Array<string>` → `Array&lt;string>`）。修正为「代码模式」：
  只转义真正会激活的标签、不折叠 `%%`。
- **CommonMark 缩进语义是真实绕过点**（报告 95，F2）：围栏最多缩进 3 空格，缩进 4 空格或一个 Tab 的是缩进代码块、
  不是围栏。原先只把「含非空白前缀」当容器，漏掉了纯空白深缩进 → `![[Secret]]` 原样保留。修正后按容器处理。
- **已知残留（P1，BL-075）**：顶层被动围栏内容保持原样（围栏在 Obsidian 中确实惰性），但插入位置处于用户未闭合
  围栏内或段落续行位置时惰性可能不成立；计划 §4 已明列为非目标。
- **包体**：288,117 → **291,607 B**（+3,490 B；余量 **3,305 B / 1.12%**），已越过 95% 警戒线，BL-013 紧迫。
- **评审结论**：仅 release-check **GO**；其余 8 个 Wave C 子 Agent 因 429 中断 → 协调者以探针矩阵 + 变异测试
  做替代性独立验证，发现并修复 F1/F2 两处真实缺陷（详见报告 95）。
