# 69 — R9 用量缓存/累计 UI 夹具影响审计（BL-066）

- 日期：2026-12-20 ｜ 分支：`feat/autonomous-dev`（HEAD `acff248`）｜ 角色：`r9-fixture-impact-audit`（只读；未改源码/测试，未跑测试，仅写本报告）
- 依据计划：`docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md:9-35`
- 证据等级：`[源码确认]`=静态读取文件/行；`[推测]`=基于源码的预测（未运行测试）；本报告无 `[亲自验证]`。
- 方法：`git grep -n "contextUsage\|formatContextUsage\|tokenUsage\|turnTokenUsage\|providerTurns" -- src tests`；逐文件读取断言与夹具；核对 `src/ui/session-snapshot.ts`、`src/t3/store.ts`、`src/t3/session.ts`。

## 1. 结论速览

- **唯一确定会失败的既有断言**：`tests/sidebar-model.test.ts:389-406`（`detailLines` 精确 `toEqual`）。`[源码确认]` 夹具含 `inputTokens: 20_000, cachedInputTokens: 5_000` 且无 `usageBreakdown` → 按计划必增 1 行命中率文案。`[推测]`
- **`tests/protocol-v2.test.ts` 既有断言 0 处需改**，前提是“无有效 `turnTokenUsage` 时不输出 `usageBreakdown` 键”（不能输出空对象或 `undefined` 键）。`[源码确认]`（唯一精确 `toEqual` 夹具 `:409-413` 仅有 `tokenUsage`）
- **`ThreadDetail` 夹具 0 处精确相等断言**；所有完整 `ThreadDetail` 夹具都没有 `turnTokenUsage`（`tests/rpc-backend.test.ts:585-597`、`tests/store.test.ts:5-16`、`tests/sidebar-view.test.ts` 各夹具）。`[源码确认]`
- **`usageBreakdown` 不持久化**：`ThreadDetail` 只在内存 `T3Store.activeThreadDetails`（`src/t3/store.ts:32-41,98-109`）；`src/ui/session-snapshot.ts:23-52,147-162` 白名单不含 `contextUsage`。无存储/恢复/体积影响。`[源码确认]`
- **视图零改动**：`src/ui/ObsidianT3CodeView.ts:2618-2622` 逐行渲染 `detailLines`，`:4681-4688` 只用 `shortLabel/percent`。`[源码确认]`

## 2. 逐文件影响矩阵

| 文件:行 | 夹具/断言 | 含 `turnTokenUsage`? | 计划规则下影响 | 等级 |
| --- | --- | --- | --- | --- |
| `tests/protocol-v2.test.ts:405-425` | `extractContextUsage(...)` 精确 `toEqual`（`providerTurns` 在 `:409-413`，仅 `tokenUsage`） | 否 | 不变（不产生 `usageBreakdown` 键） | `[源码确认]` |
| `tests/protocol-v2.test.ts:428-431,434-436,439-442` | `toMatchObject` 回退断言 | 否 | 不变 | `[源码确认]` |
| `tests/protocol-v2.test.ts:445-448` | 精确 `toEqual`（compaction/unknown） | 否 | 不变 | `[源码确认]` |
| `tests/protocol-v2.test.ts:518-530`、`:634-669`、`:788-810` | `detail.contextUsage` 均 `toMatchObject`；payload 仅 `tokenUsage`/`contextUsage` | 否 | 不变（且容错） | `[源码确认]` |
| `tests/protocol-v2.test.ts:219,238,329,355,462,590` | 快照夹具 `providerTurns: []` | 否 | `{status:'unknown'}` 形状不变 | `[源码确认]` |
| `tests/protocol-v2.test.ts` 其余 `toEqual`（`:682,701,708,717,725,751,778` 等） | 只比 `messages`/字段，无整对象 `detail` 相等 | 否 | 不变 | `[源码确认]` |
| `tests/sidebar-model.test.ts:388` | `formatContextUsage(undefined)` 精确相等 | — | 不变 | `[源码确认]` |
| `tests/sidebar-model.test.ts:389-406`（所属 `it` 在 `:277`） | `used 25,000/100,000, input 20,000, cached 5,000, output 5,000, reasoning 1,000`；精确 `detailLines` 在 `:401-405` | 无 breakdown | **会失败**：必增 `提示缓存命中 25.00%（5,000 / 20,000 输入 tokens）`；插入位置依赖 Q1 | `[推测]` |
| `tests/sidebar-model.test.ts:407-410` | `inputTokens: 10, outputTokens: 2`（无 `cachedInputTokens`） | 否 | 不变（不满足缓存命中行条件） | `[源码确认]` |
| `tests/sidebar-model.test.ts:411` | 仅断言 `shortLabel` | 否 | 不变 | `[源码确认]` |
| `tests/sidebar-view.test.ts:1152,1228` | 可用态夹具仅 `usedTokens/maxTokens/percent`（无 input/cached） | 否 | `detailLines` 仍只有「已用 …」一行 | `[源码确认]` |
| `tests/sidebar-view.test.ts:652,967,1194-1197,3467-3476` | 用量芯片/弹层断言仅 `—`/`40%`/arc/`CLI 暂未提供数据`/`暂不支持额度查询`/`尚未开始会话`；无比率明细文案断言 | 否 | 不变 | `[源码确认]` |
| `tests/sidebar-view.test.ts:1308,1448,1520,1678,1811,2005,2291,3112,3257` | 完整 `ThreadDetail` 夹具 `contextUsage:{status:'unknown'}`，仅传给 store/callback，未做整对象相等断言 | 否 | 不变 | `[源码确认]` |
| `tests/rpc-backend.test.ts:585-597` | 完整 `ThreadDetail`（`contextUsage:{status:'unknown'}`）交给 `setThreadDetail`，无 detail 相等断言 | 否 | 不变 | `[源码确认]` |
| `tests/rpc-backend.test.ts:71-83,456-468,667-674,991-1000,1070-1080` | bounded/stream 快照投影无 `providerTurns`/`tokenUsage`；断言仅 `events`/`messages` | 否 | `extractContextUsage` 仍返回 `{status:'unknown'}` → 不变 | `[源码确认]` |
| `tests/mock-server-e2e.test.ts:113-121,263-265,312-320` | mock 快照投影无 `providerTurns`/`tokenUsage`；断言 `messages`/`lastSequence`（`:548-596`） | 否 | 不变 | `[源码确认]` |
| `tests/store.test.ts:5-16` | `makeDetail` 完整 `ThreadDetail`，`contextUsage:{status:'unknown'}`；仅测 Map 行为 | 否 | 不变 | `[源码确认]` |
| `tests/session-snapshot.test.ts:23-60` | 只测 tab 白名单字段（见 §3） | — | 不变 | `[源码确认]` |
| `tests/t3-eval.test.ts:600,627-628` | `turnTokenUsage` 属评测报告类型，对应 `scripts/eval/t3-eval.mjs:750,1804,1927-1931,3652`，不 import `protocol-v2` | 独立字段 | 不变 | `[源码确认]` |

## 3. 持久化核查（`contextUsage` 是否进会话快照）

- `src/t3/store.ts:32-41,98-109`：`activeThreadDetails: ReadonlyMap<string, ThreadDetail>` 为纯内存 Map；`reset()`（`:124-135`）清空，无序列化。`[源码确认]`
- `src/ui/session-snapshot.ts:23-52,147-162`：`PersistedTabSnapshot` 与 `sanitizeTab` 只保留 `threadId/draft/notePaths/anchoredRefs/includeCurrentNote/contextMode/relationDepth/knowledgeBinding/selection/extraOptions/selectionExplicit`；`contextUsage`（及新嵌套 `usageBreakdown`）不在白名单，恢复后由 RPC 重新拉取。`tests/session-snapshot.test.ts:23-60` 的精确 `toEqual` 不含用量字段 → 不变。`[源码确认]`
- `src/t3/session.ts:16-29` 仅是命令构造/ChatSession，无持久化；`src/ui/session-snapshot.ts` 才是唯一快照持久化。`[源码确认]`
- 结论：无 storage/restore/size/test 影响（新字段仅存在于内存对象与 `main.js` 代码中）。`[源码确认]` + `[推测]`（体积仅由绑定包内新增代码决定）

## 4. 受影响测试数量估计

- **必须修改的既有断言：1 处**（`tests/sidebar-model.test.ts:398-406` 内 `detailLines` 数组，所属 1 个 `it`）。`[推测]`
- **条件性修改：0–1 处**：仅当实现输出空/`undefined` 的 `usageBreakdown` 键时会波及 `tests/protocol-v2.test.ts:414-425`；按计划规则应为 0。`[推测]`
- **零改动的测试文件**：`protocol-v2.test.ts`、`sidebar-view.test.ts`、`rpc-backend.test.ts`、`mock-server-e2e.test.ts`、`session-snapshot.test.ts`、`store.test.ts`、`t3-eval.test.ts`。`[源码确认]`
- **新增用例（计划 §3）**：protocol ~5–7 个、sidebar-model ~4–6 个（含 `usageStatus` 非 complete、缺失/非法值、无 breakdown、input=0、四舍五入 25.00%/99.89%/1.25%）。`[推测]`

## 5. 最小影响实施顺序

1. **协议层**（`src/t3/backend.ts` + `src/t3/protocol-v2.ts`）：仅当存在有效 `turnTokenUsage` 时才加 `usageBreakdown` 键；`latestTurn` 必须取自 `findLatestTurnUsage`（`protocol-v2.ts:355-372`）**实际选中的那条原始 turn**（需让其返回原始记录或重构选择逻辑，当前只返回快照 `:362`）。完成后 `protocol-v2.test.ts` 既有用例应 0 变更。`[源码确认]`
2. **协议新测试**（`tests/protocol-v2.test.ts`）：两轮 `turnTokenUsage` 求和、active `providerThreadId` 过滤、`usageStatus` 非 complete 不入 session、缺失/非法不产生键、老快照形状不变；再跑 `reduceThreadStreamItem`（`protocol-v2.ts:989-1001,1022`）。
3. **UI 格式层**（`src/ui/sidebar-model.ts:206-233`）：同一步更新 `tests/sidebar-model.test.ts:398-406` 期望数组并新增用例（TDD 先写新期望，先红后绿）。
4. **文档**：README/CHANGELOG（注意 `tests/onboarding-surface.test.ts:319-410` 对 README 英中对称与 CHANGELOG `[Unreleased]` 有约束，供 `r9-impl-docs` 参考）。`[源码确认]`

## 6. 具体建议（可执行）

- **R1**：无有效 `turnTokenUsage` 时**省略** `usageBreakdown` 属性（不要 `usageBreakdown: {}` / `undefined`），保护 `tests/protocol-v2.test.ts:414` 精确 `toEqual`。`[源码确认]`
- **R2**：只在 providerTurn 分支附加 `usageBreakdown`；回退分支（`protocol-v2.ts:388-419`）返回对象保持原形（见 Q2）。`[源码确认]` + `[推测]`
- **R3**：`tests/sidebar-model.test.ts:398-406` 与 `formatContextUsage` 同提交更新；新增断言明确断言 5 行/4 行顺序（见 Q1）。`[源码确认]`
- **R4**：不要改 `tests/protocol-v2.test.ts` 既有夹具（除非发现 `turnTokenUsage` 泄漏进旧夹具）；不要动 `scripts/eval/t3-eval.mjs` 与 `tests/t3-eval.test.ts`。`[源码确认]`
- **R5**：`protocol-v2.ts:994-996` 仅对 `tokenUsage` 做「payload 缺省时保留 prevTurn」；考虑对 `turnTokenUsage` 采用同样保留规则或在测试中固定“完成事件总携带 `turnTokenUsage`”契约（见 Q3）。`[源码确认]`

## 关键结论（Takeaways）

- 既有测试影响面极小：唯一确定改动是 `tests/sidebar-model.test.ts:401-405` 的精确 `detailLines` 期望数组，加 1 行 `提示缓存命中 25.00%（5,000 / 20,000 输入 tokens）`（位置待 Q1 定）。`[推测]`
- 协议测试全部安全的前提是严格「无有效 `turnTokenUsage` → 无 `usageBreakdown` 键」；`toEqual` 对属性存在性敏感（`tests/protocol-v2.test.ts:414-425`）。`[源码确认]`
- `contextUsage`/`usageBreakdown` 不进入会话快照或磁盘存储，`tests/session-snapshot.test.ts`、`store.test.ts` 与存储体积不受影响。`[源码确认]`
- 视图层（`ObsidianT3CodeView.ts:2618-2622,4681-4688`）与 `sidebar-view.test.ts`、`rpc-backend.test.ts`、`mock-server-e2e.test.ts` 无需任何夹具更新。`[源码确认]`
- 实施顺序 protocol → ui 可行且各自独立绿：协议既有用例应零改动，UI 仅 1 处期望更新。`[推测]`

## 建议进入 Backlog 的条目

- （可选新增）**R9-F1 `provider-turn.updated` 部分更新保留 `turnTokenUsage` + 回归测试**：U3 I2 E0.7 F4 D1 M1 R1 → Priority = 3×2×0.7×4/(1+1+1) = **5.60**。理由：`protocol-v2.ts:994-996` 只保留 `tokenUsage`，若完成后再来缺 `turnTokenUsage` 的状态事件会丢失 breakdown；证据来自源码推断，需 Reviewer 复核该事件序列是否真实存在。`[推测]`
- 其余夹具更新与新增测试已包含在 BL-066（R9 当前迭代）范围内，不另立条目。

## 待验证问题（Open Questions）

1. **命中率行在 `detailLines` 的插入位置**：计划只写「追加一行」。是 `已用 → 输入 → 输出 → 提示缓存命中 → 本轮累计 → 会话累计`（严格追加，`tests/sidebar-model.test.ts:401-405` 末尾插入），还是 `已用 → 输入 → 提示缓存命中 → 输出 → …`（紧邻输入行）？需 `r9-impl-ui` 在实现说明中确认并与报告 67（用量 UI 格式审计）一致。
2. **回退源的 breakdown 语义**：`extractContextUsage` 回退到 `contextTransfers`（`:390-397`）、`providerThreads[].contextUsage`（`:399-407`）或 `compaction`（`:409-417`）时，即使 `providerTurns` 有 `turnTokenUsage`，是否仍不加 `usageBreakdown`？另：`buildContextSnapshot`（`:345-348`）对任意 `raw` 提取 `inputTokens/cachedInputTokens`，故 `providerThreads[].contextUsage` 带 input/cached 时会触发命中率行而无 breakdown——是否有意？需补 1 个 sidebar-model 用例固定。
3. **reducer 保留规则**：`provider-turn.updated` 若先收到带 `turnTokenUsage` 的事件、随后收到同 id 且缺 `turnTokenUsage` 的更新，`upsertById` 会丢掉它（`protocol-v2.ts:994-1000`，对比 `tokenUsage` 的保留逻辑）；真实流是否会出现这种顺序？需 `r9-impl-protocol` 与 Reviewer 确认，必要时补保留逻辑与测试。
4. **active providerThread 回退时的 session 聚合过滤**：`findLatestTurnUsage(turns, activePtId)` 未命中后回退 `findLatestTurnUsage(turns)`（`:386-387`），此时无 active turn；session 求和按哪个 `providerThreadId` 过滤（仍按 `thread.activeProviderThreadId` 跳过其它线程，还是不过滤）？计划未明确。
5. **基线未实跑**：本审计未执行 `npm run test:coverage`；上述「仅 1 处失败」为静态推断，建议 QA 在实现前后各跑一次 `npx vitest run tests/protocol-v2.test.ts tests/sidebar-model.test.ts tests/sidebar-view.test.ts` 核对。

## 来源

- 计划：`docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md`（2026-12-20 读取）
- 源码：`src/t3/protocol-v2.ts:331-420,786,989-1022`；`src/t3/backend.ts:126-137,199-210`；`src/ui/sidebar-model.ts:205-233`；`src/ui/ObsidianT3CodeView.ts:2618-2622,4681-4688,650-656`；`src/t3/store.ts:32-41,98-109,124-135`；`src/ui/session-snapshot.ts:23-52,147-162`；`src/t3/cli-backend.ts:195`；`src/t3/session.ts:16-29`
- 测试：`tests/protocol-v2.test.ts:405-448,451-577,579-670,760-819`；`tests/sidebar-model.test.ts:277,388-411`；`tests/sidebar-view.test.ts:652,967,1152,1194-1197,1228,1308-3467-3476`；`tests/rpc-backend.test.ts:71-83,585-597,667-674,991-1000,1070-1080`；`tests/mock-server-e2e.test.ts:312-320,548-596`；`tests/store.test.ts:5-16`；`tests/session-snapshot.test.ts:23-60`；`tests/t3-eval.test.ts:600,627-628`；`tests/onboarding-surface.test.ts:319-410`
- 仓库状态：分支 `feat/autonomous-dev`，HEAD `acff24825e0168c4b8ae91206df5ee0ae6adb83d`（2026-12-20）
