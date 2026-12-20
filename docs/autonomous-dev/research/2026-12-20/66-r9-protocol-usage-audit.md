# 66 — R9 协议用量解析可行性审计（BL-066 `usageBreakdown`）

- 日期：2026-12-20 ｜ 分支：`feat/autonomous-dev`（HEAD `acff248`）｜ 角色：`r9-protocol-usage-audit`（只读；仅写本报告）
- 依据：`docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md:9-26`；基线 `npx vitest run tests/protocol-v2.test.ts` → 15 passed（2.13s）`[亲自验证]`
- 证据：`[亲自验证]`=本机命令；`[源码确认]`=仓库源码/上游源码（2026-12-20 经 `gh api` 读取 `pingdotgg/t3code@fcd16695`）；`[文档描述]`=报告 37/44/69；`[推测]`=推断

## 1. 可行性与选择语义（结论：可行，无阻塞）

- **必须同循环返回原始 turn**：`findLatestTurnUsage`（`src/t3/protocol-v2.ts:355-372`）当前只返回 `snap`。改为返回 `{ snap, turn }`，在 `extractContextUsage:386-388` 直接用该 `turn.turnTokenUsage` 构造 `latestTurn`。**禁止**事后按 `usedTokens/updatedAt` 在 `providerTurns[]` 里二次匹配（同值/同时间戳可重复）；`upsertById`（`:805-811`）更新时保留原数组下标，数组中"最后一条"不等于 `>=` 选中的那条。`[源码确认]`
- **保持原选择规则**：`latestUpdatedMs` 从 `-1` 起；只读 `tokenUsage.updatedAt`（不读 turn 级 `updatedAt/completedAt`），`Date.parse` 失败或缺失按 `0`；`orderKey >= latestUpdatedMs` 使**时间戳并列时后出现的数组元素胜出**（与上游 `contextWindow.ts` 的 `latestProviderTurnTokenUsage` 一致，上游注释 “Ties go to the later entry”）。`[源码确认]`
- **active providerThread 过滤**：`findLatestTurnUsage(turns, activePtId)` 跳过 `providerThreadId` 为非空字符串且 `!== activePtId` 的 turn；**缺少/非字符串 `providerThreadId` 的 turn 不被跳过**。active 轮无命中时 `:386-387` 再跑一次无过滤 `findLatestTurnUsage(turns)`；`activePtId` 为空时第一次调用即无过滤。`[源码确认]`
- **回退分支不附加 breakdown**：`contextTransfers[].sourceTokenUsage`（`:390-397`，但 `source:'providerTurn'` 易误判，**不要**按 `source` 判断是否附 breakdown）、`providerThreads[].contextUsage`（`:399-407`）、`compaction.afterTokenCount`（`:409-417`）均在 `:388` providerTurn 分支之后；只有 `:388` 分支拿到原始 turn。`[源码确认]`
- **reducer 自动重算**：`provider-turn.updated`（`:989-1001`）与 `provider-thread.updated`（`:1002-1022`）在更新 `acc.rawProjection` 后都调用 `extractContextUsage(acc.rawProjection)` → 新字段自动生效；`parseThreadSnapshot:786` 同理；RPC 侧原样透传 `detail`（`src/t3/rpc-backend.ts:627-649,673-681,697-704`），`ThreadDetail` 无需新增字段。`[源码确认]`
- **合并缺口（需决定）**：`:994-996` 只在 `payload.tokenUsage == null` 时保留 `prevTurn.tokenUsage`，**未对 `turnTokenUsage` 做同样保留**；`upsertById` 整条替换 turn。实测上游 Codex 运行中事件只带 `tokenUsage`（`CodexAdapter.ts:6038-6058`），完成事件带 `turnTokenUsage` 不带 `tokenUsage`（`:8229-8257`）→ 真实流正常；但若完成后再来一条缺/`null` `turnTokenUsage` 的同 id 更新会丢失 breakdown（`turnTokenUsage: null` 已存为 null）。建议在 `mergedPayload` 对称保留 `prevTurn.turnTokenUsage` 并加测试（或明确固定"完成事件必带"契约）。`[源码确认]`
- **provider-thread.updated 切换 active**：`:1014-1016` 可把 `activeProviderThreadId` 改为新非占位线程，随后重算 → latest/session 自动切到新线程；排队占位线程不切换（已有测试 `tests/protocol-v2.test.ts:595-631`）。`[源码确认]`

## 2. 建议类型与解析 helper（与计划类型一致）

- `src/t3/backend.ts:126-137` 旁新增并导出 `TokenUsageTotals`、`TokenUsageBreakdown`（计划 12-22 行原样），`ContextUsageSnapshot` 加 `usageBreakdown?: TokenUsageBreakdown`；`protocol-v2.ts` 仅 `import type`。`[源码确认]`
- 字段映射：`turnTokenUsage.reasoningTokens` → `TokenUsageTotals.reasoningTokens`（上游无 `reasoningOutputTokens`，勿误读）；`cacheCreationTokens` 保留 `0`；不复制 `usageScope/hasSubagents/otherUsage/localCommand`（计划类型不含）。`[源码确认]`

```ts
const TURN_USAGE_KEYS = ['inputTokens', 'cachedInputTokens', 'outputTokens', 'reasoningTokens', 'cacheCreationTokens'] as const;
const nonNegNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

function parseTurnTotals(raw: unknown): TokenUsageTotals | undefined {
  const rec = record(raw), totals: TokenUsageTotals = {}; let n = 0;
  for (const k of TURN_USAGE_KEYS) { const v = nonNegNum(rec[k]); if (v !== undefined) { totals[k] = v; n++; } }
  return n > 0 ? totals : undefined;
}
function parseLatestTurn(raw: unknown): TokenUsageBreakdown['latestTurn'] | undefined {
  const rec = record(raw); const totals = parseTurnTotals(rec); if (!totals) return undefined;
  const usageStatus = str(rec.usageStatus);
  const models = Array.isArray(rec.models) ? rec.models.filter((m): m is string => typeof m === 'string' && m.length > 0) : [];
  return { ...totals, ...(usageStatus ? { usageStatus } : {}), ...(models.length ? { models } : {}) };
}
function sumSessionTurns(turns: unknown[], activePtId?: string): TokenUsageBreakdown['session'] | undefined {
  const seen = new Set<string>(), totals: TokenUsageTotals = {}; let count = 0;
  for (let i = turns.length - 1; i >= 0; i--) {           // 末尾优先：同 id 重复时后出现者胜出（防御性）
    const turn = record(turns[i]); const id = str(turn.id);
    if (id) { if (seen.has(id)) continue; seen.add(id); }
    if (activePtId && str(turn.providerThreadId) && str(turn.providerThreadId) !== activePtId) continue;
    const raw = record(turn.turnTokenUsage), st = raw.usageStatus;
    if (st !== undefined && st !== null && st !== 'complete') continue;  // 仅缺省或 complete 进入 session
    const parsed = parseTurnTotals(raw); if (!parsed) continue;
    for (const k of TURN_USAGE_KEYS) { const v = parsed[k]; if (v !== undefined) totals[k] = (totals[k] ?? 0) + v; }
    count++;
  }
  return count > 0 ? { ...totals, turns: count } : undefined;
}
function buildUsageBreakdown(turn: Record<string, unknown>, turns: unknown[], activePtId?: string): TokenUsageBreakdown | undefined {
  const latestTurn = parseLatestTurn(turn.turnTokenUsage), session = sumSessionTurns(turns, activePtId);
  if (!latestTurn && !session) return undefined;
  return { ...(latestTurn ? { latestTurn } : {}), ...(session ? { session } : {}) };
}
// extractContextUsage：保留原两次查找；仅命中 providerTurn 时附 breakdown，否则返回原 snap 对象（无键）
```

- **数值/字段校验**：`num()`（`:29-31`）接受负数，不能直接用；用 `nonNegNum`（有限且 `>=0`，`0` 合法）。逐字段忽略非法/缺失，不整体丢弃合法字段；全部数值字段无效 → 该 turn 不计。`usageStatus` 用 `str()` 保留整串（`complete/partial/unavailable` 或未来值）；session 资格按原始值 `undefined/null/'complete'` 判断（`usageStatus:''` 或数字等非法类型 → 不计入 session）。`models` 仅字符串数组、过滤空串；过滤后为空则省略。`[源码确认]` + `[推测]`
- **`hasSubagents:true`：建议计入 session**（不从 breakdown 排除）。理由：上游 schema 明确 `usageScope:"main_agent"`，`turnTokenUsage` 只累计 main-agent；`hasSubagents` 仅表示另有 `otherUsage`（子代理/压缩），排除会少算该轮 main-agent 用量，且与 `latestTurn` 不一致。可在文档/后续 UI 标注"主 Agent 累计"（BL 本轮不改类型）。`[源码确认]`
- **回退时的 session 过滤**：严格按计划始终用 `activePtId`（`activePtId` 存在时跳过 `providerThreadId` 存在且不等于它的 turn；缺失 `providerThreadId` 的 turn 保留；无 `activePtId` 时全量）。后果：若 latest 由回退分支选中旧 provider thread 的 turn，则该 turn 不计入 session（可能只剩 `latestTurn` 或 `session` 缺失）——建议按要求固定此行为并补测试；不要为"补全"而改按选中 turn 的线程过滤。`[推测]`
- **重复/顺序**：重复 `id` 防御性去重（后者胜出，对齐 reducer 语义）；求和与数组顺序无关；`turns` 为计入的有效 complete/缺省状态 turn 数。`[推测]`

## 3. 边界情况与建议

| 场景 | 行为/建议 |
| --- | --- |
| 仅部分 turn 有 `turnTokenUsage` | session 求和有则计；`latestTurn` 仅当被选中 turn 自身有有效值。两者可单独存在：选中 turn 无值而旧 turn 有值 → 只输出 `{session}`（UI 按条件行显示）；都无 → 不输出 `usageBreakdown` 键（保护 `toEqual`）`[源码确认]` |
| 运行中 turn 有 partial `turnTokenUsage` | 上游 Codex 运行中事件不带 `turnTokenUsage`（`CodexAdapter.ts:6038-6058`），结束时一次给 `partial/complete/unavailable`（`CodexTurnTokenUsage.ts` complete 函数）；规则：latest 保留 `usageStatus`（如 `partial`），session 排除非 complete；`unavailable` 通常无数值 → latest 也省略 `[源码确认]` |
| `hasSubagents:true` | 计入 latest 与 session（main-agent 口径）；不输出 `hasSubagents/otherUsage` `[源码确认]` + `[推测]` |
| fork / contextTransfer | `sourceTokenUsage` 回退无 turn 记录 → 无 breakdown；fork 后线程若含 `providerTurns` 则按 active 过滤求和；不特殊处理（fork 是否复制源 turn 未实测）`[推测]` |
| 有 `tokenUsage` 无 `turnTokenUsage` | 快照仍可用；latest 无；session 可来自其他 turn；老服务端自然降级（无键）`[源码确认]` |
| 有 `turnTokenUsage` 无 `tokenUsage` | 不参与 latest 选择；若其他 turn 提供快照且 active 匹配，仍计入 session；若全线程仅此类 turn，则走 transfer/providerThread/compaction/unknown 且无 breakdown `[源码确认]` |
| 终态 `tokenUsage:null`/缺省 | reducer 保留旧 `tokenUsage`（`:994-996`）；若终态带 `turnTokenUsage` 则 upsert 后重算得到 latest/session。若终态也缺 `turnTokenUsage` → 建议对称保留旧值（见 §1）`[源码确认]` |
| `cachedInputTokens > inputTokens` | 解析器保持原值不 clamp（上游 `completeCodexTurnTokenUsage` 已 `Math.min`；异常服务端数据不伪造）；session 同样不 clamp；UI 按计划仅在 `input>0 && cached<=input` 时显示命中率 `[源码确认]` |
| `inputTokens:0` | `0` 为合法值，必须保留并计入（含 `turns`）；禁止 `if (v)` 真值判断；命中率由 UI 隐藏 `[源码确认]` |
| 非法值 | 负数/NaN/Infinity/字符串/null/数组：忽略对应字段；`turnTokenUsage:null` 或标量 → `record` 得 `{}` → 该 turn 忽略；`models` 非数组忽略 `[源码确认]` |
| providerThread/compaction 快照 | 不附 breakdown；`providerThreads[].contextUsage` 若带 `input/cached` 仍可能触发 UI 命中率行但无 breakdown（报告 69 Q2）`[源码确认]` |
| 重复 turn id / 无 id | 有 id 去重（末条胜出）；无 id 各计一次；`provider-turn.updated` 无 id 会追加（现有 `:997-999`） `[推测]` |

## 4. 受影响的既有测试/夹具（精确断言）

- `tests/protocol-v2.test.ts:405-425`：`extractContextUsage(...)` 精确 `toEqual`，夹具仅 `tokenUsage`（`:409-413`）→ 只要"无有效 `turnTokenUsage` 不添加 `usageBreakdown` 键"就**零改动**；`:428-431,434-436,439-442` 为 `toMatchObject`；`:445-448` 精确（compaction/unknown）不变。`[源码确认]`
- `tests/protocol-v2.test.ts:518-530,634-669,787-810`：`contextUsage` 均 `toMatchObject`，payload 仅 `tokenUsage/contextUsage` → 不变；`:219,238,329,355,462,590` 为 `providerTurns:[]`。`[源码确认]`
- `tests/rpc-backend.test.ts:585-597`：完整 `ThreadDetail` 夹具 `contextUsage:{status:'unknown'}`，无 `providerTurns`，无整对象相等断言 → 不变。`tests/store.test.ts:11`、`tests/sidebar-view.test.ts:1152,1228,1308,...` 同理。`[源码确认]`
- `tests/t3-eval.test.ts:627-628`：`turnTokenUsage` 属评测报告脚本（不 import `protocol-v2`）→ 不变。全仓 `turnTokenUsage` 在 `src/` 无匹配、tests 仅此 1 处。`[源码确认]`
- 唯一必改既有断言是 UI 侧 `tests/sidebar-model.test.ts:389-406`（命中率行，非 breakdown），详见 `docs/autonomous-dev/research/2026-12-20/69-r9-fixture-impact-audit.md:10,26-27`。`[文档描述]`

## 5. 新增测试矩阵（`extractContextUsage` / snapshot / reducer）

| # | 夹具/场景 | 断言 |
| --- | --- | --- |
| 1 | 同 pt 两轮，均 `tokenUsage`+`turnTokenUsage` complete（含 cached/reasoning/cacheCreation） | latest=按 `tokenUsage.updatedAt` 选中轮的 `turnTokenUsage`（含 `usageStatus:'complete'`）；session 五项求和、`turns:2` |
| 2 | active `pt-1`；`pt-1` 与 `pt-2`（更新时间更晚）均有 complete | 快照/ latest 取 `pt-1`；session 仅 `pt-1` |
| 3 | 三种状态：complete、partial、unavailable、无 `usageStatus` | session 仅 complete+缺省，`turns` 相应；若 latest 为 partial → 保留 `usageStatus:'partial'` 与数值 |
| 4 | 时间戳并列/缺失/非法（`>=`） | 后出现数组元素胜出，且 latest 对应其 `turnTokenUsage`（两轮数值不同） |
| 5 | active 无 `tokenUsage`，回退选中旧 pt turn | 快照来自旧 pt；按 §2 规则 session 不含旧 pt（仅 latestTurn）；缺 `providerThreadId` 的 turn 可被计入 |
| 6 | 选中 turn 无 `turnTokenUsage`，另一 complete turn 有 | `usageBreakdown` 仅含 `session`，无 `latestTurn` 键 |
| 7 | `turnTokenUsage` 非法/部分非法（负、字符串、NaN、Infinity、models 含非串） | 仅合法字段进入 totals；`models` 仅合法非空串；全非法 → 无 `usageBreakdown` 键（精确 `toEqual` 原形） |
| 8 | input=0、cached>input、`hasSubagents:true` | 0 被保留并计 `turns`；cached 原样不 clamp；hasSubagents 计入 |
| 9 | `tokenUsage:null` 终态；显式 `turnTokenUsage:null`（若加保留逻辑） | 旧值保留，breakdown 不丢；无保留逻辑则固定"丢失"行为 |
| 10 | 仅 `turnTokenUsage` 的 turn + transfer / providerThread / compaction 回退 | 回退快照无 `usageBreakdown`；transfer `source:'providerTurn'` 也不得误附 |
| 11 | reducer：snapshot → running(`tokenUsage`) → terminal(仅 `turnTokenUsage`)；第二 job 更新；`provider-thread.updated` 切换 active | 每次重算 latest/session；切换后 session 按新 active 过滤；占位线程不切换 |
| 12 | 重复 id（末条不同值） | 去重后只计一次、末条值胜出（防御性） |

## 6. 实施步骤（建议）

1. `src/t3/backend.ts`：加 `TokenUsageTotals`、`TokenUsageBreakdown`、`ContextUsageSnapshot.usageBreakdown?`。
2. `src/t3/protocol-v2.ts`：加 `nonNegNum`/`parseTurnTotals`/`parseLatestTurn`/`sumSessionTurns`/`buildUsageBreakdown`；`findLatestTurnUsage` 返回 `{snap, turn}`（保持循环与 `>=`、过滤原样）；`:386-388` 分支附加 breakdown（无值不设键）；`:994-996` 对称保留 `turnTokenUsage`（建议）。
3. `tests/protocol-v2.test.ts`：先写 §5 失败用例（TDD），再实现；既有精确用例应 0 改动。
4. 验证：`npx vitest run tests/protocol-v2.test.ts` → 后续跑 typecheck/lint/test:coverage/build；不触碰 UI/README（并行所有权）。

## 7. 易错点摘要

- 不要事后按值/时间二次查找 turn（`upsertById` 保留下标）；不要读 turn 级时间戳；不要把 `reasoningTokens` 写成 `reasoningOutputTokens`；不要用 `num()` 接受负数；不要用 `tokenUsage` 回退整轮累计；不要在无值/非 providerTurn 分支输出空键或误附 transfer；不要把 `cachedInputTokens` clamp 成 `inputTokens`；源字段 `models` 过滤后为空要省略而非 `[]`；`usageStatus` 非 complete 不进 session 但仍可作 latest 标注。

## 关键要点

- 可行且改动集中：`findLatestTurnUsage` 返回原始 turn，`extractContextUsage:386-388` 同分支附 `usageBreakdown`；reducer 两分支与 `parseThreadSnapshot` 已自动重算，RPC `ThreadDetail` 无需改。
- 选择语义必须逐字保留：`tokenUsage.updatedAt`、缺失=0、`>=` 后数组元素胜出、active 过滤只跳过"有 `providerThreadId` 且不等"的 turn，active 无命中才回退任意 turn。
- 只统计 `turnTokenUsage`；session 仅计 `usageStatus` 缺省或 `complete` 的 turn，`turns` 为有效 turn 数；`hasSubagents:true` 建议计入（main_agent 口径）；无任何有效值时不产生 `usageBreakdown` 键。
- 风险点：`:994-996` 只保留 `tokenUsage` 不保留 `turnTokenUsage`（真实 Codex 流正常，建议对称加固）；回退选中的旧线程 latest 与 active 过滤 session 可能不一致，需按计划固定并测试。
- 既有协议测试在"无有效 `turnTokenUsage` 不添加键"前提下零改动；唯一必改既有断言是 UI 侧 `tests/sidebar-model.test.ts:389-406`（报告 69）。

## 候选 BACKLOG（U/I/E/F/D/M/R，Priority = U×I×E×F/(D+M+R)）

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BL-A | **保留 `turnTokenUsage`**：`provider-turn.updated` 在 payload 缺/`null` 时保留 `prevTurn.turnTokenUsage` + 回归测试（若未并入 BL-066） | 2 | 2 | 0.9 | 4 | 1 | 1 | 1 | **4.80** | 真实 Codex 完成事件总带该字段，仅在异常/乱序流下丢失 breakdown；2 行改动低风险 |
| BL-B | **上下文用量口径对齐上游 `contextWindow.ts`**：过滤 `rolled_back` run 的 turn（影响 latest 与 session）、仅 native-fork transfer、较新已完成 compaction 优先 | 3 | 3 | 0.85 | 4 | 2 | 1 | 1 | **7.65** | 回滚 turn 会同时污染 latest 与 session 累计；上游已实现，需先写复现测试 |

## 待验证问题

1. **回退时 session 范围**：确认按本报告"始终 active 过滤"（回退 latest 可能不在 session 中），还是希望 session 跟随选中 turn 的线程（需改计划契约）。
2. **真实流是否会出现"已有 `turnTokenUsage` 后再来缺/`null` 的更新"**（Codex goal-hold 重发 `completedTurn` 自带该字段，`ProviderEventIngestor` 有 `repeatsEndedRootTurn` 去重；需其他 adapter/重连场景确认）——决定 BL-A 是否并入本轮。
3. **`localCommand:true` 与子代理 turn**：上游 `TurnTokenUsage` 含 `localCommand?`（"provider ran a local command"）与 `otherUsage?`；若有 adapter 发出 `localCommand:true` 的 turn，是否应从 session 排除？子代理 providerTurn 是否进入根线程 `providerTurns`（会否被 active 过滤）？未实测。
4. **fork 线程的 `providerTurns`**：是否复制源线程 turn 及 `turnTokenUsage`（会使 session 含 fork 前用量）？需真实 fork 会话快照验证。
5. **`models: []` 语义**：空数组合法时省略还是保留；当前 UI 不消费，可先省略。
