# 71 — R9 BL-066 测试设计（TDD 先红后绿）：`usageBreakdown` 解析与提示缓存/累计 UI

- 角色/日期：`r9-test-design`；2026-12-20；分支 `feat/autonomous-dev`；HEAD `acff248`。
- 范围与边界：只读计划 `docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md:7-43`、`src/t3/protocol-v2.ts:29-31,331-420,989-1022`、`src/t3/backend.ts:126-137`、`src/ui/sidebar-model.ts:206-233`、`tests/{protocol-v2,sidebar-model,rpc-backend,sidebar-view}.test.ts`、报告 37/44/66/67/68/69；本 Agent 未改源码/测试/配置，未读真实 Vault，未联网。
- 基线：`npx vitest run tests/protocol-v2.test.ts tests/sidebar-model.test.ts` → 2 文件 37 用例全过 `[亲自验证 2026-12-20 20:17]`。百分比/求和经 `node -e` 实算 `[亲自验证]`。
- 证据等级：`[亲自验证]` 实跑/实算；`[源码确认]` 读源码/测试；`[文档描述]` 计划/报告；`[推测]` 推断。

## 1. 约定与关键判断（实施前先读）

1. **真实夹具口径**（报告 44:37-42,54-57）：kv Turn1 `tokenUsage`≡`turnTokenUsage` 15,119/189/8/0（used 15,127）；Turn2 18,411/18,391/9/0（used 18,420）；`turnTokenUsage` 另含 `cacheCreationTokens:0, usageStatus:'complete', models:['minimax-cn/MiniMax-M3.1-Flash']`（JSON 的 `usageScope:'main_agent', hasSubagents:false` **不得进入** `TokenUsageBreakdown`）。工具轮 `tokenUsage` 16,870/16,640/11/`reasoningOutputTokens:0`/used 16,881；`turnTokenUsage` 33,645/20,992/48/`reasoningTokens:0`/cacheCreation 0。
2. **命中率**：`(cached / input * 100).toFixed(2)`（保留末尾 0：`25.00`、`0.00`）`[文档描述 计划:28]`；仅 `input>0 && Number.isFinite(cached) && cached>=0 && cached<=input` 显示，`cached>input` 不显示、不 clamp。`[亲自验证]` 189/15119→1.25，18391/18411→99.89，16640/16870→98.64，20992/33645→62.39，5000/20000→25.00，2/3→66.67，18580/33530→55.41，1800/3000→60.00。
3. **行顺序**：严格「追加」：既有（已用/输入/输出）→ 命中率 → 本轮累计 → 会话累计（与报告 67/69 一致；文案差异见 §7.1）。命中率行**只用顶层** `inputTokens/cachedInputTokens`，不从 `usageBreakdown` 推断。
4. **累计行格式**：按计划模板逐字（注意 `）· 输出` 的 `·` 前无空格，而 ` · 思考`/` · 状态` 前后有空格）。`reasoningTokens` 仅 `>0` 显示；`usageStatus` 仅存在且 `!=='complete'` 显示 ` · 状态 X`；`models`/`cacheCreationTokens` 协议保留、UI 不渲染（与 67/68 的文案/partial 差异见 §7.1）。缺失字段省略对应段；`inputTokens:0` 或 `cached>input` 时省略 `，命中 X%` 仍保留 `（提示缓存 N）`。
5. **解析有效性**：数值仅收有限非负数（字符串/null/负/NaN/Infinity 忽略，不 clamp）；`turnTokenUsage` 至少 1 个有效数值字段才算有效；无有效值→**省略 `usageBreakdown` 键**（空对象也不可，保护既有精确 `toEqual` `[源码确认 tests/protocol-v2.test.ts:405-425]`）。单 turn 未提供的字段不补 0；多 turn 中部分 turn 缺字段的汇总规则（求和已有 vs 全有才汇总）见 Q6，本报告用例不固定；`turns`=入选 turn 数。
6. **合并缺口**：`provider-turn.updated` 目前只对 `tokenUsage` 做「payload 缺省/null 保留 prevTurn」(`src/t3/protocol-v2.ts:993-996` `[源码确认]`)；需对 `turnTokenUsage` 同样保留，否则同 turn 终态/部分更新会抹掉 `usageBreakdown`（P4 驱动；66:14、68:48 同识：真实流 running 只带 `tokenUsage`、completed 带 `turnTokenUsage` 不带 `tokenUsage`）。

## 2. 建议夹具构造器（测试文件内局部定义）

`tests/protocol-v2.test.ts`：
```ts
const tt = (o: Record<string, unknown> = {}) => ({
  inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0, cacheCreationTokens: 0,
  usageScope: 'main_agent', hasSubagents: false, models: ['minimax-cn/MiniMax-M3.1-Flash'], usageStatus: 'complete', ...o,
});
const kvTurn1 = () => ({ id: 'turn-1', providerThreadId: 'pt-1', status: 'completed',
  tokenUsage: { usedTokens: 15127, maxTokens: 950000, inputTokens: 15119, cachedInputTokens: 189, outputTokens: 8, reasoningOutputTokens: 0, cacheCreationTokens: null, updatedAt: '2026-12-20T09:00:01.000Z' },
  turnTokenUsage: tt({ inputTokens: 15119, cachedInputTokens: 189, outputTokens: 8 }) });
const kvTurn2 = () => ({ id: 'turn-2', providerThreadId: 'pt-1', status: 'completed',
  tokenUsage: { usedTokens: 18420, maxTokens: 950000, inputTokens: 18411, cachedInputTokens: 18391, outputTokens: 9, reasoningOutputTokens: 0, cacheCreationTokens: null, updatedAt: '2026-12-20T09:00:03.000Z' },
  turnTokenUsage: tt({ inputTokens: 18411, cachedInputTokens: 18391, outputTokens: 9 }) });
const toolTurn = () => ({ id: 'turn-tool', providerThreadId: 'pt-2', status: 'completed',
  tokenUsage: { usedTokens: 16881, maxTokens: 950000, inputTokens: 16870, cachedInputTokens: 16640, outputTokens: 11, reasoningOutputTokens: 0, cacheCreationTokens: null, updatedAt: '2026-12-20T09:00:27.000Z' },
  turnTokenUsage: tt({ inputTokens: 33645, cachedInputTokens: 20992, outputTokens: 48 }) });
```
`tests/sidebar-model.test.ts`：
```ts
const latestKv2 = { inputTokens: 18411, cachedInputTokens: 18391, outputTokens: 9, reasoningTokens: 0, cacheCreationTokens: 0, usageStatus: 'complete', models: ['minimax-cn/MiniMax-M3.1-Flash'] };
const sessionKv = { inputTokens: 33530, cachedInputTokens: 18580, outputTokens: 17, reasoningTokens: 0, cacheCreationTokens: 0, turns: 2 };
const kvSnapshot = () => ({ status: 'available' as const, usedTokens: 18420, maxTokens: 950000, inputTokens: 18411, cachedInputTokens: 18391, outputTokens: 9, reasoningOutputTokens: 0, percent: 1.9389, source: 'providerTurn' as const, updatedAt: '2026-12-20T09:00:03.000Z', usageBreakdown: { latestTurn: latestKv2, session: sessionKv } });
```

## 3. Protocol 测试：`tests/protocol-v2.test.ts`（新 `describe('context usage breakdown (BL-066)')`）

- **P1** `it('derives usageBreakdown latestTurn and session from two real-shaped provider turns')` — `{thread:{activeProviderThreadId:'pt-1'}, providerTurns:[kvTurn1(), kvTurn2()]}`。整体 `toEqual`：顶层仍来自 turn2 `tokenUsage`（used 18,420/max 950,000/input 18,411/cached 18,391/output 9/reasoningOutputTokens 0/`percent:(18420/950000)*100`/source `'providerTurn'`/updatedAt turn2）；`usageBreakdown.latestTurn` `toStrictEqual` `{inputTokens:18411,cachedInputTokens:18391,outputTokens:9,reasoningTokens:0,cacheCreationTokens:0,usageStatus:'complete',models:['minimax-cn/MiniMax-M3.1-Flash']}`（无 usageScope/hasSubagents）；`usageBreakdown.session` `{inputTokens:33530,cachedInputTokens:18580,outputTokens:17,reasoningTokens:0,cacheCreationTokens:0,turns:2}`。
- **P2** `it('takes latestTurn from turnTokenUsage rather than tokenUsage on a tool turn')` — `{thread:{activeProviderThreadId:'pt-2'}, providerTurns:[toolTurn()]}`：顶层 input 16,870/cached 16,640/output 11/used 16,881/percent `(16881/950000)*100`；latestTurn `{inputTokens:33645,cachedInputTokens:20992,outputTokens:48,reasoningTokens:0,cacheCreationTokens:0,usageStatus:'complete',models:[...]}`；session 同 latestTurn 数值 + `turns:1`（证明不从 `tokenUsage` 抄、不混作用域）。
- **P3** `it('exposes usageBreakdown through parseThreadSnapshot without adding ThreadDetail fields')` — `parseThreadSnapshot({snapshotSequence:5, projection:{thread:{id:'th-1',title:'T',status:'waiting',activeProviderThreadId:'pt-1'}, messages:[], turnItems:[], providerTurns:[kvTurn1(),kvTurn2()], providerThreads:[]}}, 'th-1')`：`detail.contextUsage` 同 P1；`expect(snapshot.detail).not.toHaveProperty('usageBreakdown')`，键集仍为 `thread/messages/turnItems/runtimeRequests/contextUsage/runIds/lastSequence/synchronized`。
- **P4** `it('recomputes usageBreakdown across running/terminal provider-turn.updated events and preserves turnTokenUsage')` — 空 `providerTurns` 快照起（active `pt-1`，seq 1）。按真实流（66:14、68:48）：seq2 running turn-1 仅 `tokenUsage` → 顶 15,127、无 breakdown；seq3 completed turn-1 仅 `turnTokenUsage`（无 `tokenUsage`）→ 顶仍 15,127（旧逻辑保留 `tokenUsage`），breakdown=`{latestTurn: turn1 累计, session: 同值+turns:1}`；seq4 running turn-2 仅 `tokenUsage` → 顶 18,420、无 `latestTurn`、session 仍 turn1（turns 1）；seq5 completed turn-2 仅 `turnTokenUsage` → 顶仍 18,420，latestTurn=turn2、session=两轮和+turns:2（同时回归「重复 upsert 不重复求和」）；seq6 终态 `{id:'turn-2', providerThreadId:'pt-1', status:'completed'}`（无两字段）→ 顶与 breakdown 全保留，rawProjection turn-2 仍有 `turnTokenUsage`；seq7 显式 `tokenUsage:null, turnTokenUsage:null` → 仍保留（对齐 `:787-810`）。seq6/7 需 `protocol-v2.ts:993-996` 对称保留 `turnTokenUsage`。
- **P5** `it('filters session by activeProviderThreadId, tolerates missing providerThreadId, and keeps fallback latestTurn')` — active `pt-A`，均 complete，tokenUsage 的 input/cached/output/reasoningOutputTokens 与累计同值（cacheCreation 仅在累计；max 均 1000）：A1(`pt-A`,ts1,100/50/10/reasoning 2/cacheCreation 1)、A2(`pt-A`,ts2,120/60/12/1/0)、B(`pt-B`,ts3 最新,900/800/99)、NoPt(无 `providerThreadId`,ts0,30/10/3)。期望：顶层取 A2（used 150、percent 15、updatedAt ts2）；latestTurn=A2；session=`{inputTokens:250,cachedInputTokens:120,outputTokens:25,reasoningTokens:3,cacheCreationTokens:1,turns:3}`，B 数值不出现。变体 active `pt-new` 仅 B(`pt-old`) → 顶层与 latestTurn 走 fallback (`:386-387`) 取 B；session 排除 B → 无 `session` 键（Q2）。变体无 `activeProviderThreadId` → 不按线程滤，顶层/latestTurn 取 B（ts3），4 turn 全入 session（turns 4）。
- **P6** `it('excludes non-complete usageStatus from session while retaining latestTurn status')` — active pt-1：turn1(ts1 complete 100/50/10/0/0)、turn2(ts2 `usageStatus:'partial'` 200/10/20/reasoning 5/cacheCreation 0)。顶层取 turn2 used 200；latestTurn `{inputTokens:200,cachedInputTokens:10,outputTokens:20,reasoningTokens:5,cacheCreationTokens:0,usageStatus:'partial',models}`；session 仅 turn1 `{inputTokens:100,cachedInputTokens:50,outputTokens:10,reasoningTokens:0,cacheCreationTokens:0,turns:1}`。仅单个 partial turn → latestTurn 保留 `usageStatus:'partial'`、无 `session`（Q2）。另单独夹具：无 `usageStatus` 键的 turn + 一 complete turn → 计划口径两轮均入 session（turns 2）；若 Q1 裁决 complete-only（37:58-61,68,76；68:24）则只计 complete 轮（turns 1），实施前二选一并同步断言。
- **P7** `it('omits usageBreakdown for missing/invalid turnTokenUsage and ignores invalid fields')` — 仅 tokenUsage 无 tt → 既有 exact 输出且 `not.toHaveProperty('usageBreakdown')`；tt 为 `null`/`{}`/`'bad'`/`[]`/仅 `{usageStatus:'complete',models:['m']}` → 无键；仅 `turnTokenUsage` 无 `tokenUsage` 的 turn → `{status:'unknown'}`；混合 `tt({inputTokens:100,cachedInputTokens:'50',outputTokens:null,reasoningTokens:-3,cacheCreationTokens:NaN})` → latestTurn `{inputTokens:100,usageStatus:'complete',models:[...]}`、session `{inputTokens:100,turns:1}`（`toStrictEqual` 确认无 `undefined` 键）；负数不 clamp `tt({inputTokens:100,cachedInputTokens:-1,outputTokens:5})` → latestTurn `{inputTokens:100,outputTokens:5}`、session `{inputTokens:100,outputTokens:5,turns:1}`（未提供的 reasoning/cacheCreation 不补 0）；全 0 合法 `tt({inputTokens:0,cachedInputTokens:0,outputTokens:0})` → latestTurn 保留 0 字段、session `{inputTokens:0,cachedInputTokens:0,outputTokens:0,turns:1}`；`models:'x'`/`[42]`/`[]` → latestTurn 无 `models`（66:34,59 过滤非空串后空则省略；可另测 `['a',2,'']`→`['a']`）；`usageStatus:42`/`''` → latestTurn 无 `usageStatus`（session 资格按原始值判定，未在 P7 固定，见 Q1/§7.2）；可选防御：同数组重复 id 只计一次、后出现者胜（66:39-41）。
- **P8** `it('does not attach usageBreakdown to providerThread, contextTransfer, compaction, or unknown snapshots')` — providerThread（active `pt-1`，providerTurns 仅 ttu-only turn，providerThreads `[{id:'pt-1', contextUsage:{usedTokens:300,maxTokens:600}}]`）→ exact `{status:'available',usedTokens:300,maxTokens:600,percent:50,source:'providerThread'}`；contextTransfers（providerTurns 仅 ttu-only turn）：`{contextTransfers:[{sourceTokenUsage:{usedTokens:80,maxTokens:200}}]}` → exact `{status:'available',usedTokens:80,maxTokens:200,percent:40,source:'providerTurn'}`（Q3）；compaction → exact `{status:'available',usedTokens:4096,source:'compaction'}`；`{}` → `{status:'unknown'}`；均 `not.toHaveProperty('usageBreakdown')`。
- **P9** `it('uses the selected turn for latestTurn and selects by tokenUsage.updatedAt')` — t2(ts3 最新, 仅 tokenUsage 500/1000/200/20/5) + t1(ts1, tokenUsage+tt complete 100/50/10) active pt-1 → 顶层取 t2；`usageBreakdown` `toStrictEqual` `{session:{inputTokens:100,cachedInputTokens:50,outputTokens:10,reasoningTokens:0,cacheCreationTokens:0,turns:1}}`，无 `latestTurn`（不借 t2.tokenUsage，Q2）；`[kvTurn2(), kvTurn1()]` 逆序仍选 updatedAt 较新的 turn2（P1 同结果）。

## 4. UI 测试：`tests/sidebar-model.test.ts`

- **UI-1（改既有 `:389-406`）** 同一 fixture，`detailLines` 3→4 行，`shortLabel:'25%'`、`percent:25` 不变：`已用 25,000 / 100,000 tokens`、`输入 20,000（缓存 5,000）`、`输出 5,000（思考 1,000）`、`提示缓存命中 25.00%（5,000 / 20,000 输入 tokens）`。
- **UI-2** `it('appends a prompt-cache hit line from top-level input/cached without breakdown')` — `{status:'available',usedTokens:18420,maxTokens:950000,inputTokens:18411,cachedInputTokens:18391,outputTokens:9,reasoningOutputTokens:0,percent:1.9389}` → `{shortLabel:'2%',percent:2,detailLines:['已用 18,420 / 950,000 tokens','输入 18,411（缓存 18,391）','输出 9（思考 0）','提示缓存命中 99.89%（18,391 / 18,411 输入 tokens）']}`；无 output/percent 的 `{status:'available',usedTokens:15127,maxTokens:950000,inputTokens:15119,cachedInputTokens:189}` → `{shortLabel:'15127',detailLines:['已用 15,127 / 950,000 tokens','输入 15,119（缓存 189）','提示缓存命中 1.25%（189 / 15,119 输入 tokens）']}`；providerThread 源仅 input/cached 也照出命中行、无累计行。
- **UI-3** `it('rounds prompt-cache hit percentages to two decimals')` — snapshot `{status:'available',usedTokens:input,maxTokens:100000,inputTokens:input,cachedInputTokens:cached}`，命中行逐例断言（cached/input→pct）：189/15119→`1.25`，18391/18411→`99.89`，16640/16870→`98.64`，20992/33645→`62.39`，2/3→`66.67`，5000/20000→`25.00`，0/1000→`0.00`，1/20000→`0.01`（仅当固定 `toFixed(2)`；Q6）。
- **UI-4** `it('renders latestTurn and session cumulative lines with exact real-shaped format')` — `kvSnapshot()` → `{shortLabel:'2%',percent:2,detailLines:['已用 18,420 / 950,000 tokens','输入 18,411（缓存 18,391）','输出 9（思考 0）','提示缓存命中 99.89%（18,391 / 18,411 输入 tokens）','本轮累计 输入 18,411（提示缓存 18,391，命中 99.89%）· 输出 9','会话累计 2 轮 输入 33,530（提示缓存 18,580，命中 55.41%）· 输出 17']}`。工具轮 snapshot（top used 16,881/max 950,000/input 16,870/cached 16,640/output 11/reasoningOutputTokens 0/`percent:1.7769` → `shortLabel:'2%',percent:2`，latest `{inputTokens:33645,cachedInputTokens:20992,outputTokens:48,reasoningTokens:0,cacheCreationTokens:0,usageStatus:'complete',models}`，session 同值+`turns:1`）→ 6 行：`已用 16,881 / 950,000 tokens`、`输入 16,870（缓存 16,640）`、`输出 11（思考 0）`、`提示缓存命中 98.64%（16,640 / 16,870 输入 tokens）`、`本轮累计 输入 33,645（提示缓存 20,992，命中 62.39%）· 输出 48`、`会话累计 1 轮 输入 33,645（提示缓存 20,992，命中 62.39%）· 输出 48`。
- **UI-5** `it('renders reasoning, non-complete status, and session ratio with two decimals')` — top `{status:'available',usedTokens:2500,maxTokens:10000,inputTokens:2000,cachedInputTokens:1500,outputTokens:120,reasoningOutputTokens:40,percent:25}` + latest `{inputTokens:2000,cachedInputTokens:1500,outputTokens:120,reasoningTokens:40,cacheCreationTokens:0,usageStatus:'partial'}` + session `{inputTokens:3000,cachedInputTokens:1800,outputTokens:200,reasoningTokens:40,cacheCreationTokens:0,turns:2}` → 6 行：`已用 2,500 / 10,000 tokens`、`输入 2,000（缓存 1,500）`、`输出 120（思考 40）`、`提示缓存命中 75.00%（1,500 / 2,000 输入 tokens）`、`本轮累计 输入 2,000（提示缓存 1,500，命中 75.00%）· 输出 120 · 思考 40 · 状态 partial`、`会话累计 2 轮 输入 3,000（提示缓存 1,800，命中 60.00%）· 输出 200 · 思考 40`。同 fixture `reasoningTokens:0`/缺失与 `usageStatus:'complete'`/缺失 → 行尾无 ` · 思考`/` · 状态` 段。
- **UI-6** `it('omits missing breakdown segments and ratio for zero input or cached above input')` — top `{status:'available',usedTokens:500}` + breakdown `{latestTurn:{inputTokens:1000},session:{turns:1,inputTokens:1000}}` → `{shortLabel:'500',detailLines:['已用 500 tokens','本轮累计 输入 1,000','会话累计 1 轮 输入 1,000']}`（无 `percent` 键/无命中行）；top `{status:'available',usedTokens:0,inputTokens:0,cachedInputTokens:0,outputTokens:5}` + latest `{inputTokens:0,cachedInputTokens:0,outputTokens:5}` / session `{turns:1,inputTokens:0,cachedInputTokens:0,outputTokens:5}` → 无命中行，`本轮累计 输入 0（提示缓存 0）· 输出 5`、`会话累计 1 轮 输入 0（提示缓存 0）· 输出 5`；latest `{inputTokens:100,cachedInputTokens:200,outputTokens:5}` → 无命中率 `本轮累计 输入 100（提示缓存 200）· 输出 5`；latest `{cachedInputTokens:500,outputTokens:20,usageStatus:'partial'}` → `本轮累计 输出 20 · 状态 partial`，session `{turns:2,outputTokens:20}` → `会话累计 2 轮 输出 20`；`usageBreakdown:{}`/latest `{}`/session `{turns:0,inputTokens:5}`/session `{turns:2}` → 不增行。session-only（top `{status:'available',usedTokens:500,maxTokens:1000,inputTokens:200,cachedInputTokens:20,outputTokens:5}` + `{session:{turns:1,inputTokens:200,cachedInputTokens:20,outputTokens:5,reasoningTokens:0,cacheCreationTokens:0}}`）→ 增 `提示缓存命中 10.00%（20 / 200 输入 tokens）` 与 `会话累计 1 轮 输入 200（提示缓存 20，命中 10.00%）· 输出 5`，无本轮行。
- **UI-7** `it('hides the cache hit line for non-positive input, invalid cached, or cached above input')` — `{status:'available',usedTokens:100,inputTokens:0,cachedInputTokens:5}` → `['已用 100 tokens','输入 0（缓存 5）']`；`{...,inputTokens:100,cachedInputTokens:200}` → `['已用 100 tokens','输入 100（缓存 200）']`；`inputTokens:100` 配 `cachedInputTokens` 为 `-1`/`NaN`/`Infinity`/`undefined`，以及 `inputTokens:-5,cachedInputTokens:2` → 无 `提示缓存命中` 行（既有行不动）。
- **UI-8** `it('keeps unknown, undefined, and non-cached outputs unchanged')` — `formatContextUsage(undefined)` 与 `{status:'unknown'}` → `{shortLabel:'—',detailLines:['当前会话暂无上下文窗口用量数据']}`；`{status:'available',inputTokens:10,outputTokens:2}` → `{shortLabel:'0',detailLines:['已用 0 tokens','输入 10','输出 2']}`（既有 `:407-410`）；`{status:'available',usedTokens:4096}` → `shortLabel:'4096'`、无 `percent` 键；加 breakdown 不改变 `shortLabel/percent`。

## 5. 既有测试影响（精确清单）

- **必改 1 处**：`tests/sidebar-model.test.ts:389-406`（`detailLines` 追加命中行）；同 `it` 其余断言及 `:388`、`:407-411` 不变。
- **保持 0 改动**：`tests/protocol-v2.test.ts:405-448`（exact `toEqual` 无 ttu，兼作「无 breakdown 键」回归守卫）、`:518-530`、`:633-669`、`:787-810`（`toMatchObject`，payload 仅 tokenUsage/contextUsage）、`providerTurns: []` 夹具 `:219,238,329,355,462,590`；`tests/rpc-backend.test.ts:585-597`（`contextUsage:{status:'unknown'}`，bounded/stream 投影无 providerTurns）；`tests/sidebar-view.test.ts:1152,1228` 与 `:1308,1448,1520,1678,1811,2005,2291,3112,3257`（仅 used/max/percent 或 unknown，无 `detailLines` 精确断言）；`tests/store.test.ts:5-16`、`tests/session-snapshot.test.ts:23-60`（`usageBreakdown` 不持久化，报告 69:13,43）、`tests/mock-server-e2e.test.ts:113-121,263-265,312-320`（报告 69:35）、`tests/t3-eval.test.ts:600,627-628`（评测报告独立类型）。
- 新增用例：protocol 9 个 `it`（P1–P9）；sidebar-model 1 更新 + 7 个新 `it`（UI-2–UI-8）。

## 6. 实施/验证清单

- [ ] **Protocol 先红**：加 §2 构造器与 P1–P9 到 `tests/protocol-v2.test.ts`；`npx vitest run tests/protocol-v2.test.ts` 预期新用例失败、既有用例保持绿。
- [ ] **类型/实现**：`src/t3/backend.ts:126-137` 导出 `TokenUsageTotals`/`TokenUsageBreakdown` 并加 `usageBreakdown?: TokenUsageBreakdown`；`src/t3/protocol-v2.ts` 实现 `extractContextUsage`（不改变 `:355-420` 选择顺序）并在 `:993-996` 增补 `turnTokenUsage` 保留。
- [ ] **Protocol 绿**：新旧用例全过；用 `toStrictEqual`/`not.toHaveProperty` 验证无 `undefined`/空对象键；既有 exact 用例 0 改动。
- [ ] **UI 先红**：改 `:389-406` 第 4 行并加 UI-2–UI-8；`npx vitest run tests/sidebar-model.test.ts` 预期失败。
- [ ] **UI 绿**：仅改 `src/ui/sidebar-model.ts:206-233`（不动 `ObsidianT3CodeView.ts`）；`shortLabel/percent` 不变。
- [ ] **门禁（impl/QA 执行，本报告未跑）**：`npm run typecheck`、`lint`、`lint:obsidian`、`test:coverage`（覆盖率不低于 87.51/80.60/90.24/87.51，计划 `:37`）、`build`、`node scripts/verify-bundle.mjs`；`main.js` < 294,912 B。
- [ ] **安全**：测试全内存 fixture，0 真实模型调用、0 真实 Vault 读写、0 外网；不改 `scripts/eval/` 与 `tests/t3-eval.test.ts`。

## 7. 与同轮 66/67/68 报告的分歧（协调者先裁决，再转绿）

1. **UI 文案与 partial 命中率（67 vs 计划）**：67:11,29-43 建议独立行 `提示缓存命中率 99.89%（最近一次响应 18,391 / 18,411 输入 tokens）`、累计行 `本轮累计：输入 33,645（提示缓存 20,992，命中率 62.39%） · 输出 48`、`会话累计 1 轮：… · 输出 48`，且非 complete（如 `partial`）不显示命中率、状态中文化（`状态 部分上报`）；本报告 §4 按计划模板/任务书示例（`提示缓存命中 …`、`本轮累计 …）· 输出`、` · 状态 partial`，partial 仍显命中率）。若采纳 67：UI-1–UI-6 期望字符串整体替换（67 §7 例 A/B/C 可直接作期望），UI-5 latest 改为 `本轮累计：输入 2,000（提示缓存 1,500） · 输出 120（思考 40） · 状态 部分上报`（无命中率）。
2. **`usageStatus` 缺失/非法资格**：计划 `:24` 与 66:59 允许缺失（`undefined`/`null`）计入，66 对 `''`/数字等非法类型不计；37:58-61,68,76 与 68:24 主张仅 `complete` 计入（68 另要求 `input/output` 有效且 `usageScope` 缺失或 `main_agent`）。本报告 P6 按计划写缺失计入，单列夹具以便翻转。
3. **`hasSubagents` 是否纳入类型/UI**：68:23,49 建议 `TokenUsageTotals` 加 `hasSubagents` 并在 UI 标注「仅主 Agent」；计划类型、66:20 与本报告均不暴露（P1 仅断言不泄漏 `usageScope/hasSubagents`）。若采纳，P1/P2 夹具与 UI-5 需增字段/标签，属计划范围扩充。
4. **多 turn 部分缺字段求和**：68:26 主张「全部计入 turn 均有该字段才汇总，否则省略该字段」；本报告 §1.5 倾向「至少一个提供则求和已有」，但未加混缺用例。需裁决是否新增混缺夹具（turn1 有 cached、turn2 缺 cached）。
5. **`input/output` 有效性与 `usageScope` 门禁**：68:24 建议 session 还要求 `inputTokens`/`outputTokens` 有限非负且 `usageScope` 缺失或 `main_agent`；计划仅要求至少 1 个有效数值字段；本报告 P1/P5/P6 夹具均为 `main_agent` 且 input/output 齐全，未固定该门禁。

## 关键结论（Takeaways）

- 真实数值已钉死：kv 两轮 latestTurn 18,411/18,391/9、session 33,530/18,580/17/turns 2（55.41%）；工具轮 latestTurn 33,645/20,992/48 对顶层 16,870/16,640/11（98.64% vs 62.39% 分列，不交叉相除）`[亲自验证+文档描述]`。
- TDD 规模：protocol 9 个新 `it`（P1–P9）+ sidebar-model 1 处更新 + 7 个新 `it`（UI-2–UI-8）；既有测试仅 `tests/sidebar-model.test.ts:389-406` 需加 1 行 `提示缓存命中 25.00%（5,000 / 20,000 输入 tokens）`，其余全部安全 `[源码确认+报告 69]`。
- 发现并需本轮修复的缺口：`provider-turn.updated` 合并（`protocol-v2.ts:993-996`）只保留 `tokenUsage`，同 turn 终态事件若缺 `turnTokenUsage` 会抹掉 `latestTurn/session`；P4 驱动增补保留逻辑 `[源码确认]`。
- 测试已固定口径：session 仅排除显式非 `complete`（缺失按计划计入，需 Q1 裁决）；未提供字段不补 0；`input=0`/`cached>input` 隐藏命中率；两位小数保留末尾 0；`usageBreakdown` 只在 providerTurn 分支附加。

## 建议进入 Backlog 的条目

| ID | 任务 | U | I | E | F | D | M | R | Priority | 理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| R9-F1 | `provider-turn.updated` 合并保留 `turnTokenUsage`（缺省/`null` 沿用 prevTurn）+ P4 回归；若本轮未并入 BL-066 则立此条 | 3 | 2 | 0.9 | 4 | 1 | 1 | 1 | **7.20** | 终态事件可擦除 `latestTurn/session`；仅 3 行改动，建议直接并入本轮 `[源码确认+推测]` |
| R9-F2 | 冻结脱敏真实 bounded 快照夹具（kv 两轮 + 工具轮）+ 可选 `formatContextUsage(extractContextUsage(proj))` 跨模块测试 | 2 | 2 | 0.9 | 3 | 2 | 1 | 1 | **2.70** | 防止协议/UI 对真实字段漂移，离线可重复且无成本 `[推测]` |
| R9-F3 | 统一 `usageStatus` 缺失与 fallback session 口径，并同步 EVALUATION/README 注释 | 2 | 1 | 0.9 | 3 | 1 | 1 | 1 | **1.80** | 避免计划与报告 37 口径分叉导致过度声称会话累计 `[文档描述]` |

## 待验证问题（Open Questions，Q1–Q7）

1. **`usageStatus` 缺失/非法类型资格**：计划 `:24` 与 66:59 允许缺失（`undefined`/`null`）计入，但 66 对 `''`/数字等非法类型不计；37:58-61,68,76 与 68:24 要求仅 `complete` 才计入（还建议校验 `usageScope` 与 `input/output`）。P6 按计划写缺失计入；裁决后翻转断言（见 §7.2）。
2. **部分/零 session 形状**：仅非 complete turn 或 fallback 选中旧线程 turn 时，推荐 `session` 键整体省略（UI 天然无行）；选中 turn 无 ttu 而较早 turn 有 → 只输出 `{session}` 无 `latestTurn`。需 `r9-impl-protocol` 确认；若保留 `turns:0` 则 P6/P9 断言调整（UI 仍不出行）。
3. **`contextTransfers` 回退与 `cached>input`**：`contextTransfers` 返回 `source:'providerTurn'` 但无选中 providerTurn 记录，本设计假定无 `usageBreakdown`（P8）；`cached>input` 解析层保留原值不 clamp，UI 隐藏命中率但仍显示 `（提示缓存 N）`（UI-6/7）。需计划/UX 确认。
4. **空格与省略组合**：完整行按计划模板 `）· 输出`（`·` 前无空格）而 ` · 思考`/` · 状态` 有空格；本设计在缺 input 段时用 `本轮累计 输出 20 · 状态 partial`。需报告 67/UX 确认后固定唯一字符串。
5. **回退源过滤**：active `pt-new` 无数据、fallback 选到 `pt-old` 时，session 按 active 过滤为空，仅 `latestTurn` 保留（P5）；与报告 69 Q4 一致，需确认。
6. **舍入边界、`models` 混合与多 turn 部分缺字段**：`1/20000×100=0.005` 在 JS `toFixed(2)` 得 `0.01`、`3/20000` 得 `0.01`（二进制浮点），本设计仅可选测 `1/20000`；`models:['a',2]` 按 66:34,59 应为 `['a']`（若改为整字段丢弃需同步 P7）；多 turn 中有 turn 缺某数值字段时，求和已有（§1.5 倾向）还是 68:26 的「全有才汇总否则省略」，本报告未加混缺用例，需裁决。
7. **命中率行位置与整组文案**：本设计按严格追加（输出行之后），报告 69 Q1 另提「紧随输入行」；报告 67 同序但整组文案不同（§7.1）。需协调者一次性写死 `detailLines` 顺序与字符串。
