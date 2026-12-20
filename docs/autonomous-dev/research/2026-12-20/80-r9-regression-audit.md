# 80 — R9 回归审计（BL-066 用量缓存/累计 UI）

- 日期：2026-12-20 ｜ 分支：`feat/autonomous-dev`（HEAD `acff24825e0168c4b8ae91206df5ee0ae6adb83d`，改动为未提交工作区）｜ 角色：`r9-regression-checker`（只读；仅写本报告，未改源码/测试，未 commit）
- 范围：BL-066 工作区改动 `git diff -- tests/`、`git diff -- src/`（`src/t3/backend.ts`、`src/t3/protocol-v2.ts`、`src/ui/sidebar-model.ts`），以及相关调用方与持久化路径。
- 证据等级：`[亲自验证]`=本机命令/测试实跑输出；`[源码确认]`=逐行读取源码/测试/diff；`[推测]`=基于源码的推断。
- 方法：`git diff -U0 -- tests/ src/`、`git show HEAD:` 对照旧实现、`grep -rn` 追踪 `detailLines`/`formatContextUsage`/`contextUsage`/`turnTokenUsage`/`usageBreakdown`，随后实跑目标测试、全量测试与 typecheck。

## 1. 结论速览

- **无既有断言被弱化或删除**：`git diff -- tests/` 删除行数为 **0**；`protocol-v2.test.ts` 仅尾部追加 555 行（15→24 个 `it`，原 15 个字节不变）；`sidebar-model.test.ts` 仅新增 2 行到既有 `it`（夹具 `source:'providerTurn'` + 新增期望行）并追加新 `describe`（22→27 个 `it`）。`tests/rpc-backend.test.ts`、`sidebar-view`、`session-snapshot`、`store`、`history-replies` 零改动。`[亲自验证]`
- **实跑结果**：目标 7 个套件 126/126 通过；全量 `npx vitest run` 40 文件 506/506 通过；`npm run typecheck` 通过。`[亲自验证]`
- **提炼语义等价**：`extractContextUsage` 的优先级、active 过滤、回退、`updatedAt` 并列取后者、transfer/providerThread/compaction 分支均与旧实现一致；无 `turnTokenUsage` 的旧形状不新增 `usageBreakdown` 键。`[源码确认]`
- **reducer 仅改 `provider-turn.updated` 的 `mergedPayload`**，分支顺序、全局游标/去重/快照逻辑未动；`contextUsage` 不进会话快照；`ThreadDetail` 类型未变，仅 `ContextUsageSnapshot` 增可选字段；视图/CSS 未改。`[源码确认]`
- **未发现阻断性回归**；低风险观察见 §5（`cacheCreationTokens`/`hasSubagents` 解析但未渲染、回退态 session 不过滤、transfer 的 `source` 文案）。`[源码确认]`

## 2. 测试 diff 审计

| 文件 | diff 形态 | 既有断言变化 | 结论 |
| --- | --- | --- | --- |
| `tests/protocol-v2.test.ts` | 单一 hunk `@@ -819,0 +820,555 @@`，纯追加 | 0 行修改/删除；原 15 个 `it`（`:15-819`）原样保留；`:1-817` 无 `turnTokenUsage` | 既有 15 测未触碰（15→24，新增 9 个 `it` 在 `:852,905,950,974,1062,1136,1190,1216,1253`）`[亲自验证]` |
| `tests/sidebar-model.test.ts` | 纯插入：`@@ -397,0 +398 @@`、`@@ -404,0 +406 @@`、`@@ -808,0 +811,419 @@` | 所属 `it`（`:277`）夹具加 `source:'providerTurn'`（`:398`），`detailLines` 追加命中率行（`:406`）；`shortLabel:'25%'`、`percent:25`、其余 3 行不变；`:388`、`:409-413` 未动 | 未弱化，断言更贴近真实输出（22→27，新增 5 个 `it` 在 `:827,903,1009,1090,1200`）`[亲自验证]` |
| `rpc-backend.test.ts` 及其余 5 个目标套件 | 不在 `git diff -- tests/` | 无 | 零改动，13 测照常通过 `[亲自验证]` |

- **`source:'providerTurn'` 夹具有效性核查**：生产中 `buildContextSnapshot` 对所有可用快照都写入 `source`（`src/t3/protocol-v2.ts:337-358`），由 `tokenUsage` 提炼的即 `'providerTurn'`（`:437`）；`tab.contextUsage` 只来自 `detail.contextUsage`（`src/ui/ObsidianT3CodeView.ts:656`），CLI 仅返回 `{status:'unknown'}`（`src/t3/cli-backend.ts:195`）。因此旧夹具（有 input/cached 却无 `source`）不合真实输出，补 `source` 更真实。缺 `source` 与 `providerThread` 两种文案仍由新测试覆盖（`:900`、`:889-899`）。`[源码确认]`
- `tests/t3-eval.test.ts:628` 的 `turnTokenUsage` 属评测报告夹具，不 import `protocol-v2`、不调用 `extractContextUsage`，全量实跑通过。`[源码确认]+[亲自验证]`

## 3. 实跑验证（`[亲自验证]`）

- `npx vitest run tests/protocol-v2.test.ts tests/sidebar-model.test.ts tests/rpc-backend.test.ts tests/sidebar-view.test.ts tests/session-snapshot.test.ts tests/store.test.ts tests/history-replies.test.ts` → **7 files / 126 tests passed**。
- `npx vitest run`（全量）→ **40 files / 506 tests passed**（无 skipped/failed 报告）。
- `npm run typecheck`（`tsc --noEmit`）→ 通过（无输出）。

## 4. 源码回归审查（`[源码确认]`）

### 4.1 `extractContextUsage` 选择与顺序（`src/t3/protocol-v2.ts:427-499`）

- `findLatestTurnEntry`（`:427-447`）对比旧 `findLatestTurnUsage`：过滤条件（`:435`）、`!turn.tokenUsage` 跳过（`:436`）、`buildContextSnapshot` 校验（`:437-438`）、`Date.parse` 与 `NaN→0`（`:439-440`）、`orderKey >= latestUpdatedMs` 并列取后者（`:441`）逐行一致；唯一变化是同时返回命中的原始 `turn`。
- 组合逻辑等价：旧 `find(turns, activePtId) ?? (activePtId ? find(turns) : undefined)`；新 `activeEntry = activePtId ? find(turns, activePtId) : undefined; latestEntry = activePtId ? activeEntry ?? find(turns) : find(turns)`（`:461-462`）。active 线程命中/未命中/无 active 三种情形结果一致。
- 无 breakdown 时返回 `latestEntry.snap` 原形状（`:466`），与旧返回对象字段完全一致；无 `turnTokenUsage` 时 `buildUsageBreakdown` 返回 `undefined`（`:418-420`）。既有精确 `toEqual`（`tests/protocol-v2.test.ts:414-425`）通过。
- 回退分支 `contextTransfers` 逆序、`providerThreads` 逆序（按 active 过滤）、`compaction` 逆序、默认 `{status:'unknown'}` 与旧代码逐行一致（`:469-498`），且均不附加 `usageBreakdown`。
- 缺口：既有与新增用例都没有显式测试 `updatedAt` 并列/缺失时间戳的取舍；仅靠源码等价判断。

### 4.2 reducer（`src/t3/protocol-v2.ts:1068-1103`）

- 仅 `provider-turn.updated` 分支 `mergedPayload` 改动（`:1073-1077`）；分支顺序、`snapshot`/`provider-thread.updated`/`thread.*` 分支与全局序列处理未动。
- `tokenUsage` 保留规则不变；新增 `turnTokenUsage` 在 `payload.turnTokenUsage == null` 时保留 `prevTurn.turnTokenUsage`（`:1076`）。副作用：即使 payload 显式为 `turnTokenUsage: null` 也会保留旧值（与 `tokenUsage` 既有语义一致，无清空路径）；且无合并需求时也返回新浅拷贝对象而非原 `payload` 引用（无调用方依赖引用相等）。`[源码确认]`

### 4.3 持久化、类型、UI 与调用方

- **不持久化**：`PersistedTabSnapshot` 与 `sanitizeTab` 白名单不含 `contextUsage`（`src/ui/session-snapshot.ts:23-52,147-162`）；`buildSessionSnapshot` 不复制 `tab.contextUsage`（`src/ui/ObsidianT3CodeView.ts:2863-2890`）；`T3Store.activeThreadDetails` 为内存 `Map`（`src/t3/store.ts:38,56,98-102`）。`contextUsage`/`usageBreakdown` 不会写入磁盘或撑大快照。`[源码确认]+[亲自验证]`
- **类型**：`ThreadDetail` 未改（`src/t3/backend.ts:213-224`）；仅新增导出的 `TokenUsageTotals`/`TokenUsageBreakdown`（`:126-137`）并在 `ContextUsageSnapshot` 增可选 `usageBreakdown?`（`:150`）。CLI/测试中既有字面量仍合法，typecheck 通过。`[源码确认]+[亲自验证]`
- **视图未改**：`ObsidianT3CodeView.ts` 与 `styles.css` 均不在 diff；弹层仍 `for (const line of ctxInfo.detailLines) createDiv(...)`（`:2618-2622`），行数无上限但 `.t3c-popover` 基础样式有 `max-height`/`overflow-y:auto`（`styles.css:588-603`、`:967-972`）；`refreshUsageGauge` 只读 `shortLabel/percent`（`:4680-4703`）。`[源码确认]`
- **`detailLines` 长度/下标假设**：全仓 `src/`、`scripts/` 仅 `ObsidianT3CodeView.ts:2620` 的 `for...of` 遍历；无 `[0]`/`.length` 假设。`formatContextUsage` 调用方仅 `ObsidianT3CodeView.ts:2618,4681` 与 `tests/sidebar-model.test.ts`。`sidebar-view.test.ts:1152,1228` 夹具仅 `usedTokens/maxTokens/percent`，输出仍为单行「已用…」。`[源码确认]`
- **unknown/error 态不变**：`sidebar-model.ts:212-217` 对 `undefined` 及 `status !== 'available'` 提前返回不变；新增行只在基础行之后按条件追加；`usageStatus` 非 complete 不展示命中率（`:291,296`）。新测试 `:1200-1226` 与既有 `:388`、`:409-413` 均通过。`[源码确认]+[亲自验证]`

## 5. 风险与观察（非阻断）

- **R1（低）**：`contextTransfers[].sourceTokenUsage` 提炼的快照同样标 `source:'providerTurn'`（`protocol-v2.ts:473`），命中率行会写「最近一次响应」；该来源语义是迁移源 token 用量，措辞略有夸张。`[源码确认]+[推测]`
- **R2（低）**：`cacheCreationTokens` 与 `hasSubagents` 被解析/求和（`protocol-v2.ts:361-367,391-411`）并暴露于类型，但 `formatUsageBreakdownLine` 完全不渲染（`sidebar-model.ts:283-312`）；仅含 `cacheCreationTokens` 的 turn 会产出不可见的 `latestTurn`。`[源码确认]`
- **R3（低，已被测试固化）**：active 线程无 `tokenUsage` 而走任意 turn 回退时，session 汇总不过滤 `providerThreadId`（`:461-466` 的 `filterPtId` 为 `undefined`），可能混入其它 providerThread 的累计；新测试 `tests/protocol-v2.test.ts:1013-1041` 明确断言该行为，属既定设计而非回归。`[源码确认]`
- **R4（信息）**：`provider-turn.updated` 不能通过 null 清空旧的 `turnTokenUsage`（`:1076`），与 `tokenUsage` 既有保留逻辑对称。`[源码确认]`

## 关键结论（Takeaways）

- BL-066 的测试改动是纯增量（删除行 0）：`protocol-v2.test.ts` 既有 15 测原样保留，`sidebar-model.test.ts` 仅 1 个既有 `it` 按新文案追加 1 行并给夹具补上生产中必有的 `source:'providerTurn'`，未弱化任何断言。`[亲自验证]`
- 目标 7 套件 126 测、全量 40 文件 506 测、`tsc --noEmit` 全部通过，无回归失败。`[亲自验证]`
- `extractContextUsage` 对旧形状（含 active 过滤/回退/transfer/providerThread/compaction/`updatedAt` 并列）选择结果与旧实现等价，且无有效 `turnTokenUsage` 时不新增 `usageBreakdown` 键。`[源码确认]`
- reducer 仅 `provider-turn.updated` 增加 `turnTokenUsage` 保留；`contextUsage` 不持久化，`ThreadDetail`、视图/CSS、仪表计算均未变。`[源码确认]`
- 剩余风险均为低优先级文案/展示/边界问题（cacheCreationTokens 不展示、transfer 文案、回退态聚合口径），不阻断合入。`[源码确认]`

## 建议进入 Backlog 的条目

- **R9-REG-F1 为 `updatedAt` 并列/缺失时间戳与回退态聚合补显式协议测试**：U2 I1 E0.9 F2 D1 M1 R1 → Priority = 2×1×0.9×2/(1+1+1) = **1.20**。理由：本次重构把 `findLatestTurnUsage` 改为返回 turn+snap，源码虽等价但无 tie 用例锁住“后者胜出”，低成本防未来重构漂移。`[源码确认]`
- **R9-REG-F2 明确 `cacheCreationTokens`/`hasSubagents` 是展示还是移出 UI 类型**：U2 I1 E0.8 F3 D1 M1 R1 → Priority = 2×1×0.8×3/(1+1+1) = **1.60**。理由：字段已被解析进 `usageBreakdown` 却不渲染，可能在 Anthropic 真实上报下造成“数据在但不显示”的困惑，需产品口径确认。`[源码确认]`

## 待验证问题（Open Questions）

1. `cacheCreationTokens`（Anthropic 缓存写入）与 `hasSubagents` 是否故意不在弹层展示？若上游真实上报非零值，用户只看到输入/缓存/输出/思考，是否会误解总量口径？
2. 回退态 session 跨 providerThread 汇总（不过滤）是否为期望口径？若 active 新线程暂无 `tokenUsage`，会话累计会显示旧线程轮次，建议与 EVAL 口径核对。
3. `contextTransfers` 快照标 `source:'providerTurn'` 导致命中率行出现「最近一次响应」，是否可接受，或应区分来源文案？
4. `usageStatus` 未知字符串（如 `degraded`）原样展示为 `状态 degraded`（测试 `:1078-1087` 固化）；上游是否可能出现其它值需补映射？

## 来源（访问日期 2026-12-20）

- 仓库状态：`feat/autonomous-dev`，HEAD `acff24825e0168c4b8ae91206df5ee0ae6adb83d`，工作区未提交改动（`git status --short`、`git diff --stat`）。
- 源码：`src/t3/backend.ts:126-151,213-224`；`src/t3/protocol-v2.ts:35-37,337-499,865,1068-1103`；`src/ui/sidebar-model.ts:207-312`；`src/ui/ObsidianT3CodeView.ts:656,1476,2290,2618-2622,2863-2890,4680-4703`；`styles.css:588-603,967-972,1177`；`src/ui/session-snapshot.ts:23-52,147-162`；`src/t3/store.ts:38,56,98-102`；`src/t3/cli-backend.ts:195`。
- 测试：`tests/protocol-v2.test.ts:15-819,821-1374`（新用例 `:852,905,950,974,1062,1136,1190,1216,1253`）；`tests/sidebar-model.test.ts:277,388-413,812-1229`；`tests/sidebar-view.test.ts:1152,1190-1198,1228,3462-3478`；`tests/t3-eval.test.ts:628`；`tests/session-snapshot.test.ts`、`tests/store.test.ts`、`tests/history-replies.test.ts`、`tests/rpc-backend.test.ts`（未改动，实跑通过）。
- 实跑命令：目标 7 套件 `npx vitest run ...`（7 files/126 tests）；全量 `npx vitest run`（40 files/506 tests）；`npm run typecheck`（通过）。
- 计划与既有报告：`docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md`；`docs/autonomous-dev/research/2026-12-20/69-r9-fixture-impact-audit.md`。
