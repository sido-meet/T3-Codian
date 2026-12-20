# 77 — Round 9 文档审计：README EN/ZH 用量声明、CHANGELOG `[Unreleased]` 与 onboarding-surface 测试

- 日期：2026-12-20 ｜ 分支：`feat/autonomous-dev`（HEAD `acff248` + 未提交 Round 9 文档/源码改动）｜ 角色：`r9-docs-checker`（只读产品文件；仅写本报告；未提交/推送）
- 范围：`git diff -- README.md README.zh-CN.md CHANGELOG.md`（`README.md:184`、`README.zh-CN.md:184` 各 1 行替换；`CHANGELOG.md:13` 新增 1 行）；对照 `src/t3/backend.ts`、`src/t3/protocol-v2.ts`、`src/ui/sidebar-model.ts`、`src/ui/ObsidianT3CodeView.ts`、`src/t3/rpc-backend.ts`、测试与 `docs/autonomous-dev/EVALUATION.md`。
- 证据等级：`[亲自验证]` 本轮实跑命令/脚本；`[源码确认]` 直接读源码；`[文档描述]` 既有文档/报告；`[推测]` 未实跑。

## 1. 结论摘要

- README EN/ZH 与 CHANGELOG 本轮新增声明 **与实现一致，无阻断问题**；EN/ZH 对称、结构、相对链接与锚点全部通过；`tests/onboarding-surface.test.ts` **35/35 通过** `[亲自验证]`。
- 唯一建议的措辞修正（低优先、可选）：`CHANGELOG.md:13` “turns … and show their status on the current-turn line” 严格只有最新一轮的状态会显示在 `本轮累计` 行；建议改为 “a non-`complete` current turn shows its status on the `本轮累计` line”。README 无需改动（依据见 §4）。
- 隐私/`data.json` 段未改动（SHA-256 与 HEAD 一致）且仍属实；无 “KV cache” 字样；无 UI 已验证声明；版本号与 `[Unreleased]` 位置未动。

## 2. 对称、结构与链接扫描 `[亲自验证]`

| 检查项 | README.md | README.zh-CN.md | 结果 |
| --- | ---: | ---: | --- |
| 行数（`wc -l`，LF） | 289 | 289 | OK |
| 标题（h1/h2/h3，共 26） | 1/13/12 | 1/13/12 | 序列完全一致 |
| 围栏代码块 | 4 | 4 | 逐字节相同 |
| 表数据行（Configuration·配置 / Troubleshooting·常见问题） | 10 / 8 | 10 / 8 | OK |
| Markdown+HTML 链接 | 40（20 相对文件 + 6 页内锚点 + 14 外部） | 40（同） | 相对文件全部存在；6 个锚点全部解析 |
| 禁用串（`tests/onboarding-surface.test.ts:385-396`：端口号、未上架措辞、`file:///`、真实库路径前缀等） | 0 | 0 | OK |
| `kv` 子串（不区分大小写，含 CHANGELOG） | 0 | 0 | 无 “KV cache” 措辞 |
| 隐私/`data.json` 段 L232–241 与 HEAD 哈希 | 相同 | 相同 | 未改动 |

- 锚点（GitHub slug）：EN `#requirements`、`#quick-start`、`#installation`、`#usage`、`#configuration`、`#privacy--security`、`#troubleshooting` 全部命中；ZH `#系统要求`、`#快速开始`、`#安装`、`#使用`、`#配置`、`#隐私与安全`、`#常见问题` 全部命中。`tests/onboarding-surface.test.ts:81-104` 只校验相对文件存在，不校验 HTML `src/srcset` 与锚点；本脚本补验均 OK。
- `npx vitest run tests/onboarding-surface.test.ts` → **1 file / 35 tests passed (39ms)**。
- diff 范围：`git diff --numstat` = README 1+/1−、ZH 1+/1−、CHANGELOG 1+/0；修改文件仅 3 个文档 + 3 个允许的 `src/` + 2 个测试；无 `manifest.json`/`package.json`/`versions.json` 变更。
- CHANGELOG 历史行 L17–18 出现 `3425`/`file:///` 是在描述「早前已移除」的旧内容，非本轮新增；新 L13 无这些串。
- 隐私段仍属实 `[源码确认]`：`contextUsage` 仅在内存 `ThreadDetail`（`src/t3/backend.ts:218`），未出现在 `src/ui/session-snapshot.ts`/`src/t3/store.ts`；本轮 diff 无新增 fetch/WS/持久化。

## 3. README L184 声明 vs 实现

| 声明（EN / ZH） | 证据 | 结论 |
| --- | --- | --- |
| usage popover opened from the gauge / 点击上下文窗口仪表打开的用量弹层 | `usageChipBtn` 含仪表与百分比、`onclick → togglePopover('usage')`（`ObsidianT3CodeView.ts:831-834`）；打开 `:1641-1647`；弹层 `aria-label`「上下文与账号额度」`:728-729`；`renderUsagePopover` 逐行渲染 `detailLines` `:2618-2622` `[源码确认]` | 准确 |
| when available / 在数据可用时 | 命中率/累计行全部条件追加（`sidebar-model.ts:233-247`）；无数据保持 unknown/undefined 原状 `:212-216`；CLI 模式 `supportsContextUsage=false`，弹层显示「CLI 暂未提供数据」（`backend.ts:29-41`；`ObsidianT3CodeView.ts:2610-2616`）`[源码确认]` | 准确 |
| provider-reported prompt-cache hit percentages / Provider 回报的提示缓存命中率 | 独立行 `提示缓存命中率 X.XX%（… cached / input 输入 tokens）`（`sidebar-model.ts:266-275`）；累计行内联 `命中率 X.XX%`（`:294-299`）；均为 `cached/input*100` 且 `toFixed(2)`；仅有限非负、`input>0`、`cached<=input` 才计算（`:255-264`）`[源码确认]` | 准确；不含 “KV cache” |
| hit percentages are `cachedInputTokens` over `inputTokens` / 命中率为 `cachedInputTokens` / `inputTokens` | `sidebar-model.ts:273,296`；会话行用聚合 Σcached/Σinput（`protocol-v2.ts:391-411`）`[源码确认]` | 准确（比值为比率，显示为百分比） |
| cached input tokens are included within input tokens / 缓存输入 token 已包含在输入 token 内 | 与既有 `输入 X（缓存 Y）` 显示一致（`sidebar-model.ts:225,300`）；`EVALUATION.md:153`「Codex 将其计入 `inputTokens`」；报告 36 `:46-48` 引上游 `CodexTurnTokenUsage.ts` 注释 “Codex counts cache reads and writes inside inputTokens” `[文档描述]` | 准确；仅 Codex/Responses+MiniMax 已证，其他 Provider 未证（开放问题 2） |
| the main agent's current-turn cumulative usage (`本轮累计`) / 主 Agent 的本轮累计 | `latestTurn` 取选中 turn 的 `turnTokenUsage`（`protocol-v2.ts:369-425,455-467`）；UI 行 `本轮累计：输入 …（提示缓存 …，命中率 …%） · 输出 … · 思考 …`（`sidebar-model.ts:237-239,283-312`）；上游 `usageScope:"main_agent"`（`EVALUATION.md:164`）`[文档描述]` | 准确（上游语义）；解析器不校验 `usageScope`（开放问题 4） |
| the session total across completed turns (`会话累计`) / 会话累计（按已完成轮次汇总） | `sumSessionTurnUsage` 过滤活跃 provider thread、跳过 `usageStatus` 已定义且 ≠`complete` 的 turn，`turns` 计数（`protocol-v2.ts:391-411`）；UI `会话累计 N 轮：…`（`sidebar-model.ts:240-247`）`[源码确认]` | 基本准确；缺失/空 `usageStatus` 视为完成并计入（`:381-382,401`；`protocol-v2.test.ts:1120-1133`）→ README 是简化，CHANGELOG 的 “reported status” 表述精确（§4） |

- EN/ZH L184 语义逐项对应：触发方式、可用性、Provider 回报提示缓存命中率、公式、包含关系一致。ZH「主 Agent 的本轮累计与会话累计（按已完成轮次汇总）」的「主 Agent」若读作同时修饰两者也成立（会话累计同样只汇总 `turnTokenUsage`，即 main_agent 口径）；ZH 直接用中文字面标签无需反引号，可接受。
- 未改动相邻句仍属实：`README.md:41`/`README.zh-CN.md:41`（Features 用量句）、`:206`（配置引入段）、`:232,:236,:239,:241`（隐私段）`[亲自验证]`。

## 4. 边界/caveat 与「README 还是 CHANGELOG 覆盖」决策

- **范围词「最近一次响应」仅 `source === 'providerTurn'` 时出现**（`sidebar-model.ts:272`）；`providerThread`/compaction 无范围词或无命中率行。README/CHANGELOG 均未声明该范围词 → 无需改；但 `contextTransfers.sourceTokenUsage` 也标 `providerTurn`（`protocol-v2.ts:473`），其语义待验证（开放问题 1）。
- **非 `complete` 状态标签**：仅追加在 `本轮累计` 行（`sidebar-model.ts:308-310`；`partial→部分上报`、`unavailable→未上报`、其他原样 `:277-281`），且非 `complete` 时不显示内联命中率（`:291,296`）。CHANGELOG 已覆盖；README 不必提。
- **`cached > input` / `input <= 0` / 非法值防御**：命中率省略、原始缓存数照常显示（`sidebar-model.ts:260,268-270,294-299`；测试 `sidebar-model.test.ts:1100-1137`）。README 的包含关系已隐含其非法；无需提；CHANGELOG 可选补一句（§6）。
- **旧的非 `complete` 轮次**：仅最新轮能在 `本轮累计` 显示状态；更早被排除的 turn 不会显示状态。→ CHANGELOG 措辞小修（§6）。
- **会话命中率按字段分别求和**：某 turn 缺 `cachedInputTokens` 时会加 input 但不加 cached（`protocol-v2.ts:402-405`），可能低估 Σcached/Σinput；Provider 通常上报 0。非文档阻断（开放问题 3）。
- **`cacheCreationTokens`/`models`/`hasSubagents`** 已解析/聚合但未展示（`protocol-v2.ts:361-389,402-410`；`sidebar-model.ts:283-312`）；文档未声明它们，OK。
- **`(RPC mode)`**：`supportsContextUsage` 仅 RPC 为 true（`rpc-backend.ts:78-90`），CLI 为 false（`backend.ts:29-41`）；CHANGELOG 限定准确；README 用 “when available” 已足够。

## 5. CHANGELOG `[Unreleased]` `### Added` 核对 `[源码确认]`

| 要素 | 核对结果 |
| --- | --- |
| 位置/版本 | `## [Unreleased]` L5、`### Added` L7；新 bullet 在 L13（Banner bullet L12 之后、空行 L14、`### Changed` L15 之前）；版本头与 manifest/package 未动 `[亲自验证]` |
| `(RPC mode)` | 准确（`rpc-backend.ts:87`；`backend.ts:39` 为 false） |
| `provider-reported prompt-cache hit percentages`、`本轮累计`、`turnTokenUsage`、`会话累计` | 准确（见 §3） |
| `alongside the existing used/input/output figures` | 准确（既有已用/输入/输出行与输出（思考）保留；`sidebar-model.ts:220-232`） |
| `Cached input tokens are included within input tokens` | 准确 `[文档描述]`（`EVALUATION.md:153`） |
| `turns whose reported status is not complete are excluded from the session total` | 准确（`protocol-v2.ts:401`；缺失状态计入，故 “reported status” 限定精确） |
| `and show their status on the current-turn line` | **轻微不精确**：只有最新轮（当前轮）状态显示（`sidebar-model.ts:237-238,308-310`）；更早的非 complete 轮被排除且无状态行 → 建议 §6 修正（可选） |
| `values the server or provider does not report are omitted` | 实质准确（`sidebar-model.ts:288-311`）；`cached>input`/`input<=0` 也会省略命中率（防御逻辑），可选补句 |
| `the gauge percentage is unchanged` | 准确：`pct`/`shortLabel` 未改（`sidebar-model.ts:218-219,248`）；`refreshUsageGauge` 仍用 `info.percent`（`ObsidianT3CodeView.ts:4680-4702`）；测试 `sidebar-model.test.ts:1206+` |
| 无 UI-verified 声明 | `[Unreleased]` 无 “verified/tested/实测” 字样、无新增 `### Verified`；旧必含串仍满足（`onboarding-surface.test.ts:400-416`） |

## 6. 建议措辞修正（均低风险、可选）

1. **`CHANGELOG.md:13`（建议，精确化）**：将
   `turns whose reported status is not \`complete\` are excluded from the session total and show their status on the current-turn line`
   改为
   `turns whose reported status is not \`complete\` are excluded from the session total, and a non-\`complete\` current turn shows its status on the \`本轮累计\` line`
   。理由：仅最新轮有 `本轮累计` 行（`sidebar-model.ts:237-238`）；此改动不影响 `onboarding-surface.test.ts`。
2. **`CHANGELOG.md:13`（可选补全）**：末尾加 `Hit percentages are also omitted when input tokens are zero or cached tokens exceed input tokens.`（对应 `sidebar-model.ts:260,268-270`）；README 无需提。
3. **不改**：ZH「在数据可用时」无语义问题；README “across completed turns” 由 CHANGELOG “reported status” 精确化即可；不引入 “KV cache” 否定句（当前全文 0 次 `kv` 子串）。

## 7. 验证记录与缺口 `[亲自验证]`

- `npx vitest run tests/onboarding-surface.test.ts` → **35 passed**；`git diff --numstat` 见 §2；结构/链接/锚点/禁用串脚本见 §2。
- **验证缺口**：本轮未启动 Obsidian 桌面/隔离测试库做弹层视觉实测，也未做真实多轮模型调用复核 `本轮累计`/`会话累计` 数值；文档 “shows” 声明依据为单测 + 源码（开放问题 5）。

## 关键要点

- README EN/ZH 仅 L184 各 1 行替换、CHANGELOG 仅 L13 加 1 条 bullet；两版 README 保持 289 行、26 标题（1/13/12）、4 字节相同代码块、表 10/8 行，40 个链接/20 个相对文件/6 个页内锚点全部解析，禁用串与 `kv` 子串为 0；`onboarding-surface.test.ts` 35/35 通过。
- L184 对实现的每项声明均成立：触发入口、`when available` 条件、`cachedInputTokens/inputTokens` 公式（`sidebar-model.ts:255-299`）、`本轮累计` 取自 `turnTokenUsage`（`protocol-v2.ts:369-425,455-467`）、`会话累计` 按已完成（或未报状态）轮次汇总（`:391-411`）、缓存计入输入（`EVALUATION.md:153`）；无 “KV cache” 措辞。
- 隐私/`data.json` 段与 HEAD 字节相同且仍属实（`contextUsage` 只在内存 `ThreadDetail`；无新网络/持久化）；CHANGELOG 位置、版本与“无 UI 已验证声明”均满足。
- 唯一可选措辞修正：CHANGELOG L13 状态显示句收窄为“当前轮为非 `complete` 时在 `本轮累计` 行显示状态”；README 无需改动，范围词/守卫/状态标签等 caveat 要么未被文档声明、要么已由 CHANGELOG 覆盖。
- 验证缺口：无隔离 Obsidian 实测与真实模型调用；且 `cachedInputTokens ⊆ inputTokens` 仅对 Codex/Responses+MiniMax 有据，其他 Provider 与 `sourceTokenUsage` 回退语义待验证。

## 建议 Backlog

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| R9-DOCS-FU1 | 按 §6 精确化 `CHANGELOG.md:13`（当前轮状态句 + 可选无效比率省略句） | 2 | 1 | 0.95 | 5 | 1 | 1 | 1 | **3.17** | 源码已确认、仅 1 行措辞，消除对旧轮状态的过度概括。 |
| R9-DOCS-FU2 | 扩展 `tests/onboarding-surface.test.ts` 锁定 Round 9 文档契约（`本轮累计`/`会话累计`/`cachedInputTokens`/无 KV cache/`[Unreleased]` 含 Usage popover） | 2 | 2 | 0.95 | 5 | 1 | 1 | 1 | **6.33** | 防后续文档漂移；复用现有 CHANGELOG/README 断言模式，成本极低。 |
| R9-DOCS-FU3 | 隔离 Vault 桌面实测用量弹层新行（窄栏/亮暗/partial）+ 一次真实多轮模型调用核对 README 数值描述 | 3 | 2 | 0.7 | 4 | 2 | 1 | 1 | **4.20** | 本轮无真实 UI/模型证据，可同时回答范围词、状态与 Provider 口径等开放问题。 |

## 待验证问题

1. `contextTransfers.sourceTokenUsage` 在 `extractContextUsage` 中也标 `source:'providerTurn'`（`protocol-v2.ts:473`），UI 会加「最近一次响应」范围词；其语义是否确为最近一次响应？README 未写范围词故当前无文档风险，但后续 UI 扩写前需证实。
2. `cachedInputTokens ⊆ inputTokens` 是否对所有 ACP Provider（如 Claude Agent）成立？README 为无条件陈述；目前仅有 Codex/Responses + MiniMax 依据（`EVALUATION.md:153`；报告 36），若其他 Provider 不满足需加 Provider 限定。
3. 真实服务端是否会返回缺失/空/非字符串 `usageStatus`（当前被当作完成计入会话，`protocol-v2.ts:381-382,401`）？以及某轮缺 `cachedInputTokens` 时会话 Σcached/Σinput 是否被低估（`:402-405`）？
4. 上游 `turnTokenUsage.usageScope` 是否可能出现 `main_agent` 以外的值？解析器未校验该字段，而 README 称“主 Agent 的本轮累计”。
5. 隔离测试库 Obsidian 桌面中弹层新行的换行/滚动/对比度，以及真实多轮对话下 `本轮累计`/`会话累计` 的数值，均未在本轮实测（文档声明目前仅由单测与源码支撑）。
6. 仅含非 `complete` 状态、无数值字段的 `turnTokenUsage`（如 `{usageStatus:'unavailable'}`）会使 `parseTurnTokenUsage` 返回 undefined（`protocol-v2.ts:372-380`），此时 `本轮累计` 行与状态标签都不出现；需决定是保留状态-only 的 latestTurn 还是收窄 CHANGELOG 表述。
