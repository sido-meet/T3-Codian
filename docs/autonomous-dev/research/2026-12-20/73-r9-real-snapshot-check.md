# 73 — R9 真实快照用量字段路径与防御性解析复核（BL-066 依据）

- 日期：2026-12-20 · 分支 `feat/autonomous-dev` · 角色 `r9-real-snapshot-check`（只读；只写本报告；未发起 live 模型/T3 调用；未改源码/测试/配置；未触碰真实 Vault）
- 证据等级：`[亲自验证]` 本机文件/派生 JSON/公开 raw 拉取 · `[源码确认]` 文件:行/上游 commit · `[文档描述]` 既有报告/计划 · `[推测]` 推断
- 来源（均 2026-12-20 核对）：
  - 派生指标 `.autonomous-dev/eval/minimax-run-1.json`（另核对 `minimax-run-2.json`、`minimax-run-qa.json`；均为 harness 归一化输出，非原始快照）`[亲自验证]`
  - `scripts/eval/t3-eval.mjs`（`snapshotTurnTokenUsage` :1800-1808、`normalizeTokenUsage` :1814-1826、`normalizeTurnTokenUsage` :1832-1845、`extractUsageFromSnapshot` :1852-1932、快照拉取 :2203-2215 / :2725-2745）`[源码确认]`
  - 上游 `pingdotgg/t3code` commit `fcd16695803e5bb7db445c473d8d0c1bb737a81e`（=本机 `0.1.18-nightly.20261219.6491`，见 37 号报告；本次 raw.githubusercontent.com 只读拉取）：`packages/contracts/src/orchestrationV2.ts:321-334,1520-1545`、`packages/contracts/src/providerRuntime.ts:56-86`、`packages/shared/src/orchestrationV2Timeline.ts:9-23`、`apps/server/src/orchestration-v2/ProviderEventIngestor.ts`（分片核对 `provider_turn.updated` 处理段）`[源码确认]`
  - 本地旧镜像 `.research_repos/t3code@70e4319d`（2026-11-17）仅作对照：`orchestrationV2.ts:1229-1253,1256-1270,2149,2844` `[源码确认，版本较旧]`
  - 报告 34/37/44、计划 `docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md`、`tests/{protocol-v2,rpc-backend,t3-eval}.test.ts`、探针脚本 `.autonomous-dev/eval/{probe-tool,respond,probe-thread}.mjs` `[文档描述/源码确认]`

## 1. 已核实形状：位置与字段（真实/上游约束）

**位置**：`bounded` 响应 `{snapshotSequence, projection:{...}}` 的 `projection.providerTurns[]`，每个元素为上游 `OrchestrationV2ProviderTurn`（`orchestrationV2.ts:1520-1545`；投影 `providerTurns: Schema.Array(OrchestrationV2ProviderTurn)`，镜像 `:2149,2844`）。`turnTokenUsage` 是 **providerTurn 上的字段**（`:1540`），不是线程/投影顶层字段。

| 字段 | 约束（probe commit 源码） | 真实运行观测（派生指标） |
| --- | --- | --- |
| `id` | 必填 string（`ProviderTurnId`） | `provider-turn:provider:codex:native-turn:<uuid>`；harness 按 WS `provider-turn.updated.payload.id` 匹配到同一 id（`t3-eval.mjs:1878-1888`），`tokenUsageEvents` 3/3/4 `[亲自验证]` |
| `providerThreadId` | **必填** string（非 optional，`:1522`） | 派生指标未输出；probe 脚本按 `proj.providerTurns[].turnTokenUsage` 读取（`probe-tool.mjs:156-157`、`respond.mjs:88-90`）`[源码确认]` |
| `ordinal` | 必填 PositiveInt（`:1528`） | 未在派生指标输出；上游 `latestProviderTurnForAttempt` 取最大 ordinal（镜像 `:1256-1270`） |
| `status` | 必填枚举 `pending\|running\|completed\|interrupted\|failed\|cancelled`（`:1529-1536`） | 3 轮均 `completed` `[亲自验证]` |
| `startedAt` / `completedAt` | **存在**：`NullOr(DateTimeUtc)` → ISO 字符串或 `null`（`:1537-1538`） | 未在派生指标输出；任务中的“?”答案为“是” |
| 其他 | `nodeId`、`runAttemptId`、`nativeTurnRef`、`nativeThreadRef?`、`model?`、`promptDropped?: true`（`:1523-1544`） | 未输出；镜像 `70e4319d` 无 `promptDropped`（存在版本漂移） |
| `tokenUsage` | 可选；`usedTokens` 必填 NonNegativeInt、`maxTokens?`（NullOr Int）、`inputTokens?/cachedInputTokens?/outputTokens?/reasoningOutputTokens?`、`promptCacheTtlMs?/autoCompactThreshold?/promptCacheExpiresAt?`、`updatedAt` 必填 string（`:321-332`）。**没有 `cacheCreationTokens`，也没有 `reasoningTokens`** | 3 轮均含 `inputTokens,cachedInputTokens,outputTokens,reasoningOutputTokens,usedTokens,maxTokens(950000),updatedAt`；run-1 值见 JSON:59-68,106-115,195-204 `[亲自验证]` |
| `turnTokenUsage` | 可选；`usageScope` 字面量 `"main_agent"`；`cachedInputTokens?/cacheCreationTokens?/reasoningTokens?`（可选 NonNegativeInt）；`hasSubagents` 必填 boolean；`models?` 可选非空字符串数组；`localCommand?` boolean；`otherUsage?{inputTokens,outputTokens}`；`usageStatus` 联合：`"complete"`（此时 `inputTokens`+`outputTokens` **必填**）\| `"partial"` \| `"unavailable"`（此时二者**可选**）（`providerRuntime.ts:56-86`） | 3 个 run 全部 3 轮：`usageScope:"main_agent"`、`hasSubagents:false`、`models:["minimax-cn/MiniMax-M3.1-Flash"]`、`usageStatus:"complete"`、`cacheCreationTokens:0`；run-1:70-82,117-129,206-218；run-2 Turn1 `reasoningOutputTokens:78`↔`reasoningTokens:78` 证实两字段映射 `[亲自验证]` |

- **位置佐证**：`extractUsageFromSnapshot` 先读 `chosenSnapshot.turnTokenUsage`（`t3-eval.mjs:1927-1929`），仅失败才回退 `projection.turnTokenUsage ?? outer.turnTokenUsage`（`:1800-1807`）；上游 schema 无顶层 `turnTokenUsage`。派生 JSON 中三轮 `turnTokenUsage` 均非空（且每轮值不同）→ 真实快照来自 `projection.providerTurns[i].turnTokenUsage` `[源码确认 + 亲自验证]`。
- **`tokenUsage.cacheCreationTokens: null` 是 harness 归一化产物**：`normalizeTokenUsage` 对缺省字段输出 `null`（`:1824`），而上游 `tokenUsage` schema 不含该键；只有 `turnTokenUsage.cacheCreationTokens`（可选，Codex 报 0）存在。EVALUATION:164/报告 47 说“字段存在值为 null”仅对派生 JSON 成立，对原始快照不成立 `[源码确认]`。
- **WS 事件路径**：`ProviderEventIngestor.ts` 的 `provider_turn.updated` 处理段以 `payload: input.event.providerTurn` 发 `provider-turn.updated`（分片 raw 核对，对应报告 37 引用的 :704-721），即完整 providerTurn，可携带 `providerThreadId/ordinal/tokenUsage/turnTokenUsage`；上游 `withPreviousProviderTurnUsage`（`orchestrationV2Timeline.ts:9-23`）在终态省略 `tokenUsage` 时保留旧值，但**不**保留旧 `turnTokenUsage`；插件 reducer 同样只保留旧 `tokenUsage`（`protocol-v2.ts:994-996`）`[源码确认]`。

## 2. 与插件解析及测试夹具交叉核对

- `parseThreadSnapshot`（`protocol-v2.ts:723-794`）：`rawProjection = outer.projection ? record(outer.projection) : outer`（:727-728），再 `contextUsage: extractContextUsage(rawProjection)`（:786）；外层快照或裸投影均支持。**注意**：`extractContextUsage` 入参是 projection，直接传外层 `{projection:{...}}` 会退化为 unknown；新增测试需按现有签名传投影 `[源码确认]`。
- `findLatestTurnUsage`（`:355-372`）：要求 `turn.tokenUsage` 为真且 `buildContextSnapshot` 需要数值 `usedTokens`（:335-336；`turnTokenUsage` 无 `usedTokens`，只能挂在被选中的 providerTurn 上）；`providerThreadId` 过滤仅在“非空字符串且 ≠ active”时跳过（:360），缺失时放行（宽松，但 schema 要求必填）；`Date.parse(updatedAt)` 缺失/NaN 视为 0，比较用 `>=`（:366）→ **相同 `updatedAt`（或均缺失）时数组靠后的元素胜出**。函数只返回快照、不返回被选中的原始 turn；BL-066 需把选中 turn 透传出来（或内部共用选择函数），避免 `latestTurn` 与仪表数值来自不同 turn `[源码确认]`。
- **active 回退不对称**：`findLatestTurnUsage(turns, activePtId) ?? findLatestTurnUsage(turns)`（:386-387）在活跃线程无 usage 时会选中旧线程 turn；若 `session` 严格按 `activePtId` 过滤，则出现 `latestTurn` 有值而 `session` 缺席。建议 `session` 以“被选中 turn 的 `providerThreadId`（若存在），否则 activePtId”为有效线程，或明确文档化并加测试 `[推测]`。
- `buildContextSnapshot`（:331-353）只读 `tokenUsage`：字段名 `usedTokens/maxTokens/inputTokens/cachedInputTokens/outputTokens/reasoningOutputTokens/updatedAt` 与上游完全一致；忽略 `promptCacheTtlMs/autoCompactThreshold/promptCacheExpiresAt`。`src/` 仍零引用 `turnTokenUsage/usageStatus/hasSubagents/reasoningTokens/cacheCreationTokens` `[源码确认]`。
- `extractContextUsage` 优先级（:380-420）：providerTurn.tokenUsage → `contextTransfers[].sourceTokenUsage`（也打 `source:'providerTurn'` 但无 turn 记录！）→ `providerThreads[].contextUsage` → compaction → unknown。**陷阱**：若以 `snap.source === 'providerTurn'` 判断是否附加 breakdown，会误伤 contextTransfer 回退；应在 providerTurn 分支内、拿到选中 turn 时附加 `[源码确认]`。
- reducer：`provider-turn.updated`（:989-1001）整包 upsert payload、仅保留旧 `tokenUsage`；`snapshot` chunk 也走 `parseThreadSnapshot`（:832）；`provider-thread.updated`（:1002-1022）与用量无关 `[源码确认]`。
- 夹具现状（`tests/protocol-v2.test.ts`）：`:405-449` 的 providerTurns 夹具仅 `{id, providerThreadId, tokenUsage}`（无 `ordinal/status/startedAt/completedAt/turnTokenUsage`）；`:428-431` 为 active 回退夹具；`:434-436` 为 contextTransfer；`:579-670` provider-turn 测试含 running 带 usage（:640-646）与 terminal 无 usage（:656-662）。全文件无 `turnTokenUsage`。`tests/rpc-backend.test.ts:71-82` bounded 夹具无 `providerTurns`；`tests/t3-eval.test.ts:600-628` 仅测摘要。现有断言不会被 `usageBreakdown` 破坏，但新测试夹具应升级为真实完整形状 `[源码确认]`。

## 3. 防御性解析建议（对齐 BL-066 计划）

1. **只读 `projection.providerTurns[].turnTokenUsage`**，不读顶层 `projection.turnTokenUsage`（上游无此字段）。
2. **复用选中 turn**：`latestTurn` 必须来自 `findLatestTurnUsage` 实际选中的同一条 providerTurn；保持既有 `tokenUsage` 选择顺序与 `>=` 平局规则不变，不改 `contextUsage` 行为。
3. **数值校验**：仅接受 `typeof v === 'number' && Number.isFinite(v) && v >= 0`（现有 `num()` :29-31 只查 finite，负数会通过）；不做字符串强制转换；`null` 视为缺失；输出对象缺字段则省略，汇总求和时缺失可选字段按 0 处理。
4. **`usageStatus`**：仅识别 `complete|partial|unavailable`；`session` 只累加缺失或 `complete` 的 turn。`partial/unavailable` 时 `inputTokens/outputTokens` 按 schema 可能**不存在**——不得静默当 0 计入；`latestTurn` 保留状态与原值供 UI 标注。
5. **`models`**：`Array.isArray` 且过滤 `typeof m === 'string' && m.trim().length > 0`（上游 TrimmedNonEmptyString）；缺失/空则不输出该字段。**`hasSubagents`**：仅接受 boolean；**`usageScope`**：仅接受缺失或 `'main_agent'`。
6. **线程过滤**：`activePtId` 非空时，跳过 `str(turn.providerThreadId)` 存在且 ≠ active 的 turn（与 :360 同谓词）；`providerThreadId` 缺失时放行。`activePtId` 缺失时，建议按选中 turn 的 `providerThreadId` 过滤，否则全部累加。
7. **`session` 求和**：按 `id` 去重（Map，后出现覆盖前者，防重复计数）；只纳入含有效 `turnTokenUsage` 且状态合格的 turn（`complete` 宜要求 `inputTokens/outputTokens` 为数值；缺失视为畸形并跳过）；可选子字段缺失按 0；`turns` 为纳入条数；`turns===0` 省略 `session`；`latestTurn` 与 `session` 均无有效值时整体省略 `usageBreakdown`。
8. **相同 `updatedAt` / 多 turn**：`latestTurn` 随 contextUsage 选中项（平局取数组尾部）；`session` 累加所有不同 id 的合格 turn。加测试：两条相同 `updatedAt`、缺失 `updatedAt`、`ordinal` 存在但不参与选择（如需按 ordinal 平局，必须与 contextUsage 共用选择函数，上游 `latestProviderTurnForAttempt` 用最大 ordinal，镜像 :1256-1270）。
9. **`localCommand`/`otherUsage`/`hasSubagents`**：schema 可选字段；`localCommand===true` 的计数描述本地命令而非模型工作，建议不计入 `session`/`latestTurn`（或至少注释说明）；`hasSubagents===true` 时 `turnTokenUsage` 仅 main-agent，`otherUsage` 不应相加——UI“会话累计”措辞存在口径上限。
10. **可选 reducer 加固**：`provider-turn.updated` 若未来出现先带后省 `turnTokenUsage`，可仿 `tokenUsage` 保留旧值（:994-996）；当前上游终态才带该字段，优先级低。
11. **仅 providerTurn 分支附加**：contextTransfer/providerThread/compaction 回退时不附加 `usageBreakdown`。

## 4. 验证缺口

- 本轮**未重新拉取**真实 bounded 快照，也未保存原始快照；`.autonomous-dev/eval/minimax-run-{1,2,qa}.json` 是 harness 归一化后的派生指标（`providerThreadId/ordinal/startedAt/completedAt/nodeId/model/promptDropped` 均未出现在其中）。
- 真实快照字段形状的直接证据来自：上游契约 commit `fcd16695` raw 源码、探针脚本读取路径（`proj.providerTurns[].turnTokenUsage`）、报告 37 的探针原始载荷摘录；派生 JSON 仅间接证明 `providerTurns[i].id/status/tokenUsage/turnTokenUsage` 可用。
- 真实样本未覆盖：`usageStatus` 为 `partial/unavailable`、`hasSubagents:true`/`otherUsage`/`localCommand`、`models` 缺失、仅有 `turnTokenUsage` 无 `tokenUsage`、重复 id、相同 `updatedAt`、rolled_back run、`tokenUsage.maxTokens=null`。
- 公开 raw 拉取过程网络不稳定（超时/重置）；`ProviderEventIngestor.ts` 仅在分片覆盖段核对到 `payload: input.event.providerTurn`，未完整下载 `CodexAdapter.ts`，WS 事件携带 `turnTokenUsage` 依赖报告 37 与 timeline/schema 交叉印证。
- 未在 Obsidian UI/实时会话中验证（本轮无 live 需求）。

## 关键要点

- 真实路径确认：`projection.providerTurns[i].turnTokenUsage`（可选，上游 `orchestrationV2.ts:1540`），`projection.providerTurns[i].tokenUsage` 是“最近一次模型响应”，前者是整轮 main-agent 账本；`startedAt`/`completedAt`/`providerThreadId`/`ordinal` 均存在且必填（除时间戳可 null）。
- 字段名不可混用：`tokenUsage.reasoningOutputTokens` vs `turnTokenUsage.reasoningTokens`；`cacheCreationTokens` 只属于 `turnTokenUsage`（派生 JSON 中 `tokenUsage.cacheCreationTokens:null` 是 harness 归一化产物，上游 schema 无此键）。
- `turnTokenUsage` 是联合类型：`complete` 必带 `inputTokens/outputTokens`，`partial|unavailable` 二者可选；因此 session 求和必须只累加 complete（或缺失状态）并防缺失值被静默当 0。
- 插件现有 `findLatestTurnUsage`（`protocol-v2.ts:355-372`）不返回选中 turn、平局取数组尾部、且 active 回退可能选中旧线程；BL-066 需透传选中 turn、避免用 `source==='providerTurn'` 误判 contextTransfer、并明确回退时的 session 过滤。
- 现有 `protocol-v2.test.ts` 夹具缺少 `turnTokenUsage` 与真实完整字段，建议补真实形状夹具（等时间戳、partial 缺字段、tool 轮 `turnTokenUsage ≠ tokenUsage`、fallback 线程）。

## 候选 BACKLOG（仅建议，未改 BACKLOG.md；U/I/E/F/D/M/R，Priority = U×I×E×F/(D+M+R)）

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BL-A | 真实快照形状夹具与边界单测（随 BL-066）：完整 providerTurn 字段、`partial` 缺 inputTokens、同 `updatedAt`/重复 id、fallback 线程、contextTransfer 不附 breakdown | 2 | 2 | 0.9 | 4 | 1 | 1 | 1 | **4.80** | 成本极低，把本次核实的真实形状与边界固化进 `protocol-v2.test.ts`，防解析漂移 |
| BL-B | 可选加固：`provider-turn.updated` 保留旧 `turnTokenUsage`，并对 `localCommand`/`usageScope`/`hasSubagents` 做语义处理与说明 | 2 | 2 | 0.8 | 3 | 1 | 1 | 1 | **3.20** | 真实样本未出现但 schema 存在，改动小，提升对未来 provider 的稳健性 |
| BL-C | 下次 live 评测时保存脱敏原始 bounded 快照样本作离线夹具（`.autonomous-dev/eval/raw-*.json`），替代间接证据 | 2 | 3 | 0.85 | 4 | 1 | 1 | 2 | **5.10** | 一次性脚本改动即可消除形状盲区，但需消耗用户配额且涉脱敏 |

## 待验证问题

1. 真实原始快照中 `providerTurns[]` 的数组顺序是否总按 `ordinal` 升序（本次派生指标未输出 `ordinal`）？这决定相同 `updatedAt` 时“数组尾部胜出”是否等价于“最新 ordinal”。
2. `ProviderEventIngestor.ts` 终态 `provider-turn.updated` 是否总是携带 `turnTokenUsage`（还是仅 snapshot 有）？需在下次真实运行抓取事件或完整核对 `CodexAdapter.ts:8228-8254`。
3. 非 codex provider（如 `claudeAgent`）的 `usageStatus` 是否会出现 `partial/unavailable`、`models` 缺失、`hasSubagents:true`？需跨 provider 样本。
4. `localCommand:true` 与 `otherUsage` 在何种 provider/场景出现，UI 的“会话累计”是否需要标注“仅主代理”？
5. active provider thread 回退（`protocol-v2.ts:386-387`）下，BL-066 期望 `session` 为空还是纳入被选中 turn 所在线程的 turn？需与 BL-066 验收口径确认。
