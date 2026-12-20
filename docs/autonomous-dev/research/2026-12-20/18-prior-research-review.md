# 18 — 已有调研、ADR 与计划复盘（第 1 轮，2026-12-20）

> 范围：`docs/research/*`、`docs/adr/0001-0009`、`README.md`、`docs/superpowers/{plans,specs}/*`、`docs/releases/*`、`skills/*/SKILL.md`、`.research_repos/{claudian,t3-obsidian,t3code}`。基线 `origin/main` @ `510c56c`（`0.3.2`）。
> 证据等级：**V** = 本轮亲自核验（命令/仓库文件读取）；**S** = 源码确认（file:line）；**D** = 文档描述；**T** = 推断。未运行测试/构建，未读写真实 Vault。

## 1. 资料清单与结论时效

### 1.1 竞品与上游调研（`docs/research/`，均 2026-11-18，D）
- `architecture-comparison.md`：推荐方案 D（原生 UI + T3 V2 协议桥接），不做 WebView、不在插件内重写 Agent 运行时、笔记写入需 Diff 拦截。**仍有效**的核心约束；**已过时**：WS 端点写为 `/api/orchestration/v2` 与 `POST /api/orchestration/dispatch`（实际为 `/ws?orchestrationProtocol=2` 与 `orchestration.dispatchCommand`，S：`src/t3/rpc-backend.ts:252-254,982-988`）；称“完全不需要子进程”，实际用一次性 `t3` CLI 子进程做 session issue/revoke 与 CLI 降级（V：`src/t3/auth.ts:73`、`src/t3/cli.ts:31`）；“兼顾移动端”与 `isDesktopOnly: true`（V：`manifest.json:9`）矛盾。
- `claudian.md`（基线 `1358534`，2026-11-17，D）：进程内 `child_process` 拉起 `codex app-server`/`agy acp`，MIT；可借鉴 Obsidian Mock、Inline Diff、Skills 发现。进程宿主路线已被 ADR-0002/0003 否决；Mock 思路已落地（`tests/__mocks__/obsidian.ts` 存在，V）；基线已近一个月，时效性下降。
- `t3-obsidian.md`（基线 `78ff6a2`，2026-11-18，D）：纯客户端、DPoP + `@noble/hashes`、WS RPC、Note Streaming、Side Chat、Simulation Labs、MIT。纯客户端取向被采纳；DPoP/`@noble/hashes` **未采用**（V：`package.json` 无此依赖，认证改用 `t3 auth session issue` + `/api/auth/websocket-ticket/rpc`，S：`src/t3/rpc-backend.ts:236-238`）；Note Streaming、Side Chat、Simulation Labs 仍是未采纳的设计线索。
- `t3code.md`（基线 `70e4319d`，2026-11-17，D）：Effect-TS 单体仓、Orchestrator V2、Worktree/Checkpoint、影子 CODEX_HOME、MCP/elicitation、replay testkit、MIT；私有包 + `effect` 重依赖不可直接打包（仍有效，ADR-0003 §2）；端点描述与实现不符（同上）；本地 `t3` 已为 `0.1.18-nightly.20261219.6491`（D：`CLAUDE.md:67`），镜像明显陈旧。
- `.research_repos/`（V，git log）：`claudian` `1358534`（2026-11-17）、`t3-obsidian` `78ff6a2`（2026-11-18）、`t3code` `70e4319d`（2026-11-17）。仅可作历史参考，不能当作当前上游事实。

### 1.2 ADR（`docs/adr/`）
- `0001-init-project-and-engineering-governance.md`（2026-11-18）：15 条铁律、特性分支、四件套文档、Vault 隔离。**仍有效**。
- `0001-integration-architecture.md`（2026-11-18）：方案 D。**部分过时**：`<200KB` 预算、默认 `127.0.0.1:3425`、“严禁 CLI 子进程”、“不管理 Skills/MCP”已被 ADR-0002/0003/0007/0008/0009 部分推翻；原生 DOM、无 WebView、不重造 Agent 核心仍有效。
- `0002-t3-cli-backend.md`（2026-11-24）：CLI-only 基线；已被 ADR-0003 的 RPC-first 取代，仅作 `CliBackend` 降级路径说明，**仍有效但非主线**。
- `0003-rpc-first-cli-fallback.md`（2026-11-28）：混合后端、能力表、幂等、Vault 门卫、Ack 流控、上下文用量优先级、“不支持清单”§7。**主架构仍有效**；状态行中的 `150,112` 字节 / `204,800` 门禁 / `markdown-it` 136 KB / 分支名均过时（V：当前 `main.js` 273,020 B，门禁 294,912 B）。
- `0004-context-pack-and-trust-boundary.md`（2026-12-18）：统一 Context Pack、8,000 code point 预算、不可信信封、勿用 embedding/整图。**已落地且仍为约束**（V：`src/context/context-pack.ts:1`；`CONTEXT_BUDGET_CHARS = 8000`）。
- `0005-native-edit-protocol.md`（2026-12-18）：`t3c-edit` 五类操作、revision 校验、`processFrontMatter`、审计边界。**已落地且仍有效**（V：`src/editing/{proposals,apply}.ts` 存在）。
- `0006-native-tool-bridge-blocker.md`（2026-12-18）：#60 因上游无 per-thread 外部工具注册 API 而阻塞；不伪造工具卡片、不改 provider 全局配置、不 fork。**仍有效**；核验依据停留在 T3 `0.1.17-nightly.20261217.6347` 与旧镜像，需按 `0.1.18` 复查。
- `0007-bundle-budget-256kib.md`（2026-12-18）：**已被 ADR-0009 取代**，但自身状态与 `docs/adr/README.md` 索引仍标 `Accepted`，未标 `Superseded`。
- `0008-knowledge-skills-installation.md`（2026-12-18）：三份 `SKILL.md` 源文件 + 用户确认安装 + 不做市场。**已落地且仍有效**（V：`skills/{knowledge-audit,literature-review,project-resume}/SKILL.md`、`src/skills/install.ts`、`src/skills/skill-content.generated.ts`；构建含 `sync-skills.mjs`）。
- `0009-bundle-budget-288kib.md`（2026-12-20）：256→288 KiB 硬门禁。**当前有效**（V：`scripts/bundlePolicy.mjs:5`）；文中“约 272 KB”，实测 `main.js` 273,020 B，余量约 21,892 B。

### 1.3 计划、规格、发布报告、Skills
- `plans/mvp-v0.1.md`、`2026-11-18-issue-1-plugin-scaffold.md`（2026-11-18）：MVP/脚手架历史计划；`@noble/hashes`、200KB 门禁、`3425` 默认端口、`turn/interrupt` 等均已过时，**应归档**。
- `plans/2026-11-26-{cli-sidebar,mvp-execution}.md`、`2026-11-27-native-sidebar.md`：CLI-only 阶段；主线已被 RPC 取代，**归档**。
- `plans/2026-11-28-rpc-first-cli-fallback-plan.md`：头部仍写“审阅阶段，尚未修改 src/tests”，实际 M0–M8 已合并（V：提交历史）；内容作为 M1–M6 验收清单仍可追溯，**标记为已完成**。
- `plans/2026-12-17-{ui-interaction-ux,ui-audit-issues}.md`：对应 #28–#43 已合并进 0.2.1/0.2.2 链路；前者写 `204,800` 门禁与 157,422 B，**数字过时**。
- `specs/2026-11-26-native-sidebar-design.md`：产品/交互原则仍可参考；V2 对齐节仍写 CLI-only 状态与 `—` 用量，**已过时**。
- `releases/2026-11-28-m7-m8-acceptance-report.md`：历史验收快照；插件 ID `t3-codian`、150,112 B 已过时（现 `t-three-codian`、273,020 B），安全边界与测试层级定义仍有参考价值。
- `releases/2026-12-19-v0.3.0-release-report.md`：0.3.0 历史快照；产物值、256 KiB 门禁、测试数已过时；行尾陷阱（工作区 CRLF vs 仓库 LF）与发布流程仍有效；文中“PR #65 必须先合并”已完成（V：`5d028d7`）。
- `skills/*/SKILL.md`（V）：三份均声明“本构建不暴露 `search_notes`/`get_backlinks` 等原生工具、只使用 Context Pack、写文件必须发 `t3c-edit`”，与 ADR-0005/0006/0008 一致，**仍有效**。

## 2. 与当前代码/ADR 的矛盾与未兑现承诺

1. **`docs/ARCHITECTURE.md` 与现状严重脱节**（D，2026-11-18）：描述 `src/connection/`、`src/session/`、`src/security/`、`DPoPTokenBroker(@noble/hashes)`、`SessionController` 等不存在模块；仍写 `<200KB`、端口 `3425`；实际源码为 `src/t3/*`、`src/context/*`、`src/editing/*`、`src/skills/*`、`src/ui/*`（V：`find src`），门禁 288 KiB。
2. **`docs/PRD.md` 停留在 MVP 草案**（D，`状态: 评审中`）：P1“Diff Modal（CodeMirror 6）/ Note Streaming”未按该形态交付（实际为 `t3c-edit` + `EditReviewModal`）；体积 500KB 与 288 KiB 门禁口径不同；2 秒首字目标与历史实测 15.5/19.8 秒（D：`docs/STATUS.md:17`）未兑现且此后无新测量；决策 4“插件内部不自理 Skills”与 ADR-0008 冲突。
3. **`docs/TESTING.md` 过时**（D）：列出的 `ContextBuilder.test.ts`、`StreamDecoder.test.ts`、`ConnectionFSM.test.ts`、`ws` 依赖均不存在；实际 35 个测试文件、mock server 基于 `node:http`（V：`tests/` 列表、`tests/mock-server-e2e.test.ts`）；覆盖率要求写 >90%，GOAL 基线为 ≥86% Stmts / ≥80% Branch。
4. **`docs/WORKFLOW.md` 门禁缺项**（D）：阶段 5 仅列 `lint/typecheck/test/build`，缺 AGENTS/CLAUDE 要求的 `lint:obsidian`、`test:coverage` 与 `verify-bundle` 说明。
5. **ADR-0001 子进程/Skills 承诺与实现不符**（D vs S）：文档称“严禁启动 CLI 守护子进程”“不管理 Skills/MCP”，代码实际 `spawn` `t3` 做认证与 CLI 降级并可 `taskkill`（S：`src/t3/auth.ts:73,95`、`src/t3/cli.ts:31,40`），并安装 `SKILL.md`；应补记“一次性受控子进程 ≠ 常驻守护进程”并引用 ADR-0003/0008。
6. **ADR-0007 未标记 Superseded**（D）：正文与 `docs/adr/README.md:18` 仍是 `Accepted`，与 ADR-0009 并存易误读。
7. **ADR-0003 状态行数字过期**（D）：150,112 B / 204,800 / 分支名，与 `scripts/bundlePolicy.mjs:5`、273,020 B 不符；计划文件顶部“未修改代码”同样过期。
8. **`docs/STATUS.md` 产物记录矛盾**（D）：line 409 记 0.3.0 `styles.css` 为 `48,396` B，而发布报告 line 19/23 明确该值是 Windows CRLF 工作区哈希，CI 上传值为 `46,736` B；0.3.2 仅有“准备”记录，未记录 Release 已完成（与 `CLAUDE.md:69`“最新 release 0.3.2”口径需核实）。
9. **调研端点/认证模型过期**（见 1.1）：三份调研的 `/api/orchestration/v2`、`/api/orchestration/dispatch`、DPoP 链路与当前实现不符。
10. **README 基本一致**（V）：安装/配置/隐私声明与源码相符；状态“尚未上架、BRAT/手动安装”与 L-004 一致；“Roadmap: English UI”仍未兑现（设置页与部分 UI 为中文）。

## 3. 已被证明不可行 / 阻塞 / 不要重做

- **#60 Obsidian 原生工具桥**（ADR-0006）：无 per-thread 工具注册 API；勿伪造工具卡片、勿改 provider 全局配置、勿 fork T3、勿用 shell 扫盘假装工具。仅可按 `0.1.18` 复查，不重做既有核验。
- **CLI-only 能力缺口**（ADR-0003 §7.5、ADR-0002）：CLI 降级不提供流式、模型目录、`contextUsage`、`usageLimits`、Stop、会话内切模型/权限、内联审批；不要在 CLI 路径上重造。
- **打包 `@t3tools/*` / `effect`**（ADR-0003 §2）：私有包 + 重型运行时不可行；不新增运行时依赖，不重新引入 `markdown-it`/`highlight.js`。门禁 288 KiB 余量仅约 21.9 KB（V）。
- **已被否定的方案**：WebView/Iframe、插件内 Agent 守护进程、移动端（`isDesktopOnly: true`）、本地 LLM/MCP 市场/语音/Worktree 可视化（PRD 非目标）、动态 chunk 拆包、静默上调预算（ADR-0007 备选）。
- **协议已确认不存在的能力**：`orchestration.getSnapshot`、`projects.deleteEntry`、通用 `feedback`（仅支持且 decline 时）；`usageLimits` 可能 `unsupported`/`null`——勿重复探测或假设存在。
- **流程禁区**：不擅自 push/合并 PR（#67 等用户）/打 tag/提交社区目录；不读写真实 Vault；不重复做已合并阶段的调研/实现；不基于本地旧哈希分支开展工作。

## 4. 值得继续的线索与空白研究领域

- **上游刷新**：以本机 `t3 0.1.18-nightly.20261219.6491` 与最新 `pingdotgg/t3code` 复核 #60 解封条件、Orchestrator V2 能力/字段漂移、per-thread MCP/Skills 发现；用官方响应夹具做回归（借鉴 replay testkit 思路）。
- **知识工作深化**：ADR-0004 已预留但未接入的 `canvas-node`/`base-row`/`task`；`get_graph_neighbors`/`query_properties` 的只读替代（仍受 #60 约束，可做上下文侧）；local graph、block/heading 精确定位的基准与质量评估。
- **可量化的评估空白**：5,000 笔记 p95（ADR-0006 目标 `search_notes<300ms`、`get_backlinks<100ms`）、上下文质量前后对比、TTFT 重测、长会话/大 Vault 内存与 DOM 性能、包体积剖析。
- **体验与可访问性**：隔离 `test-vault` + Obsidian 1.15.x/agent-browser 的 240/300/480/600px、深浅主题、键盘/读屏、错误恢复/空态、中文 UI 与英文 i18n。
- **安全与合规**：shell 工具绕过 `t3c-edit` 的持续披露与审批边界验证；PR #67 secret scan 合入后的门禁；0.3.2 目录 Scanner 复审结果；`settings-tab` 声明式 API 警告与 `minAppVersion` 取舍；发布产物可复现与 SHA 记录规范。
- **竞品新版本复研**：`claudian`、`t3-obsidian` 2026-11 之后的新交互机制（Note Streaming、Side Chat、Inline Diff、Simulation Labs），只借鉴设计，引用需保留 MIT 归属。

## 5. 建议 BACKLOG 任务（7 项评分：1–5 分）

公式（`CLAUDE.md:31`）：`Priority = 用户价值 × 影响范围 × 证据可信度 × 定位契合度 / (开发成本 + 维护成本 + 风险)`。

| ID | 任务 | 用户价值 | 影响范围 | 证据可信度 | 定位契合度 | 开发成本 | 维护成本 | 风险 | Priority |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| T1 | 文档真相修复与归档：重写/降级 ARCHITECTURE、PRD、TESTING、WORKFLOW；标注 ADR-0001/0007 与旧 plan 状态；修正 STATUS 产物记录 | 3 | 4 | 5 | 5 | 2 | 1 | 1 | **75.0** |
| T2 | 安全与发布可信度：补齐 shell 绕过披露与验证、secret scan、发布产物校验/行尾规范文档化 | 5 | 4 | 4 | 5 | 2 | 1 | 2 | **80.0** |
| T3 | 上游兼容基线刷新：#60 复查、protocol 夹具对照 `t3 0.1.18`、端点/能力清单更新 | 4 | 5 | 4 | 5 | 3 | 2 | 2 | **57.1** |
| T4 | 知识工作基准：5,000 笔记检索 p95、上下文质量基准、2 跳与 block/heading 回归 | 4 | 4 | 4 | 5 | 3 | 2 | 1 | **53.3** |
| T5 | 真实工作流与可访问性评估：隔离 Vault、窄/宽侧栏、主题、键盘与错误恢复回归 | 4 | 4 | 4 | 5 | 2 | 1 | 2 | **64.0** |
| T6 | 包体积与性能治理：余量剖析、启动/长会话性能、避免新增依赖的优化 | 3 | 4 | 5 | 4 | 2 | 1 | 1 | **60.0** |
| T7 | 社区目录上架准备（不含提交）：manifest/versions/CHANGELOG/隐私披露与 Scanner 口径复核 | 4 | 3 | 4 | 5 | 1 | 1 | 2 | **60.0** |
| T8 | UI/文档 i18n 与英文界面（README Roadmap，需先用户/UX 确认范围） | 3 | 3 | 4 | 4 | 4 | 2 | 2 | **18.0** |
| T9 | 竞品与上游新版本复研（claudian/t3-obsidian 2026-11 后变化） | 3 | 3 | 3 | 4 | 2 | 1 | 1 | **27.0** |

建议顺序：T2/T1 → T5/T6/T7 → T3/T4 → T8/T9（受公式与低风险优先；T3 可与 T4 并行，T8 需用户确认范围）。
