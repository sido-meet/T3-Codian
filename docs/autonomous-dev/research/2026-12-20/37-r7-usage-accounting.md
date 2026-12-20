# 37 — R7 用量记账：T3 Code token/cache 字段语义、探针数字核对与 T3-Codian 解析现状（BL-061 口径）

- 日期：2026-12-20 · 分支：`feat/autonomous-dev` · 角色：`r7-usage-accounting`（只读研究；未改源码/配置，未发起 live 调用，未触碰真实 Vault）
- 证据等级：`[亲自验证]` 本机实测/命令输出 · `[源码确认]` 读到文件与行号 · `[文档描述]` 官方文档/注释 · `[推测]` 推断待验
- 来源（2026-12-20 只读 `gh api`）：
  - 探针所连本机服务 `0.1.18-nightly.20261219.6491` = 上游标签 `v0.1.18-nightly.20261219.6491` = commit `fcd16695803e5bb7db445c473d8d0c1bb737a81e`（`repos/pingdotgg/t3code/tags`）。**下文上游 `file:line` 均指该 commit 的 raw 文件**（为省篇幅不逐条重复 SHA）。
  - 稳定版 `v0.1.17` = `7d83e0cad934e53da313b1e4e410695d9706669d`（未单独比对；语义以 nightly 探针 commit 为准）。
  - 本地旧镜像 `.research_repos/t3code` = `70e4319d`（2026-11-17；`gh api compare` 显示落后探针 commit 9,314 commits），仅用于初筛，不作结论依据。
  - 探针实测值来自 `docs/superpowers/plans/2026-12-20-r7-minimax-eval.md:7-22`（主协调者 2026-12-20 实测；本文引用时记为 `[亲自验证]`，本研究员未复跑）。
- 问题：token/cache 各字段代表什么；探针两组数字如何得出；`usedTokens/maxTokens` 与上下文窗口/压缩的关系；T3-Codian 如何解析与展示；评测 harness 应采用的公式与口径。

## 1. 字段语义（[源码确认]）

| 字段 | 位置 / 产生 | 语义 |
| --- | --- | --- |
| `providerTurns[].tokenUsage` | schema `packages/contracts/src/orchestrationV2.ts:321-332,1539`；Codex 由 `codexProviderTurnTokenUsage` 生成（`apps/server/src/orchestration-v2/Adapters/CodexAdapter.ts:366-379`），每次 `thread/tokenUsage/updated` 以 `status:"running"` 发 `provider_turn.updated`（`CodexAdapter.ts:6021-6059`） | **最近一次模型响应**的快照：`usedTokens=max(0,last.totalTokens)`、`maxTokens=modelContextWindow??null`、`inputTokens/cachedInputTokens/outputTokens/reasoningOutputTokens` 均取 Codex `tokenUsage.last.*`、外加 `updatedAt`。按 turn id upsert 覆盖旧值（`packages/client-runtime/src/state/orchestrationV2Projection.ts:468-475`）；完成事件不带 `tokenUsage`，投影保留已存值（`apps/server/src/orchestration-v2/ProviderEventIngestor.ts:436-439`；`packages/shared/src/orchestrationV2Timeline.ts:9-23`），故轮末值=最后一次响应快照。 |
| `providerTurns[].turnTokenUsage` | schema `packages/contracts/src/orchestrationV2.ts:1540` + `packages/contracts/src/providerRuntime.ts:56-86`；Codex 在 turn 完成时由 `completeCodexTurnTokenUsage` 生成（`CodexAdapter.ts:8228-8254`） | **同一 provider turn 内所有 main-agent 模型响应的累计**。累加器 `accumulateCodexTurnTokenUsage`（`apps/server/src/provider/CodexTurnTokenUsage.ts:69-149`）对每条通知取 `total - baseline`（注释：“total is thread-wide; last covers the newest model response”，`:81`）；基线缺失或计数回退（压缩/恢复）时退回 `last`（`:69-101`）。`usageScope:"main_agent"`、`hasSubagents` 为 schema 必有，`models?`、`cacheCreationTokens?`、`reasoningTokens?`、`usageStatus: complete|partial|unavailable`（`providerRuntime.ts:57-85`）。`inputTokens` 含 cache 读/写，`reasoningTokens` 为 `outputTokens` 子集，输出前 clamp（`CodexTurnTokenUsage.ts:171-181`）。测试名即口径：“adds each Codex response once and excludes the prior resumed history”“keeps previous responses when compaction resets Codex cumulative counters”（`apps/server/src/provider/TurnTokenUsage.test.ts:28-48,75-88`）。上游遥测/账本用它（`apps/server/src/telemetry/ProviderUsageAnalytics.ts:179,310-314`）。 |
| `usedTokens` / `maxTokens` | `CodexAdapter.ts:370-377`；Codex 协议 `packages/effect-codex-app-server/src/_generated/schema.gen.ts:29157-29175`（`last`/`total`/`modelContextWindow`） | `usedTokens` = 最新响应的 `last.totalTokens`（= input + output，含 cached）→ **当前上下文窗口占用**；`maxTokens` = provider 上报的 `modelContextWindow`（探针值 950,000）。**不是累计花费，也不是压缩阈值**。 |
| `cacheCreationTokens` | `CodexTurnTokenUsage.ts:31-39,144-148`；`providerRuntime.ts:60`（optional） | Codex 由 `cacheWriteInputTokens` 映射；生成 schema 中该字段为 `optionalKey` 默认 0（`schema.gen.ts:15254-15285`）。探针得到 0 表示 Codex 未报告/报告 0 cache 写 token。 |
| `cachedInputTokens` / `reasoningOutputTokens` | `providerRuntime.ts:56` 注释；`CodexTurnTokenUsage.ts:176,181` | 均为**子集**：cached 在 input 内（“Codex counts cache reads and writes inside inputTokens”），reasoning 在 output 内；不可相加。 |
| 流式节流 | `apps/server/src/orchestration-v2/turnUsageCheckpoints.ts:1-52`；`RunExecutionService.ts:1435,2181-2207` | 非当前查看线程上，仅 token 变化的 running `provider_turn.updated` 会被 10s 合并（其余字段相同才 hold）；不改变 bounded snapshot 的最终数值。 |

## 2. 探针数字核对（机制 [源码确认] + 数值 [亲自验证]）

**文本首轮**（`plans/…:15`）：`inputTokens 16170`、`cachedInputTokens 4096`、`outputTokens 11`、`usedTokens 16181`、`maxTokens 950000`。
- `16170 + 11 = 16181 = usedTokens`，与 `last.totalTokens` 语义吻合；`16181/950000 = 1.70%` 为上下文窗口占用；命中率 `4096/16170 = 25.33%`。
- 该轮 `turnTokenUsage` 计划未摘录；按累加器逻辑应与 `tokenUsage` 同值（`usageStatus:"complete"`，唯一一次响应）`[推测]`。

**工具审批轮**（`plans/…:19`）：一个 provider turn 内两次模型响应（审批前决策调用 + 工具结果回传后的回答调用）→ 两次 `provider-turn.updated` 快照：
1. 快照 1（响应 1）：`input 15757 / cached 189 / output 56 / reasoning 18` → 命中率 `189/15757 = 1.20%`；推导 `usedTokens = 15757+56 = 15813`（1.66%）；reasoning 占 output `32.14%`。
2. 快照 2（响应 2）：`input 16290 / cached 11068 / output 11 / reasoning 0` → 命中率 `11068/16290 = 67.94%`；推导 `usedTokens = 16290+11 = 16301`（1.72%）。
3. 最终 `providerTurns[0].tokenUsage = {inputTokens:16290, cachedInputTokens:11068, outputTokens:11, reasoningOutputTokens:0}` = **仅快照 2**：每次快照按 turn id 覆盖，完成事件无 `tokenUsage` 时保留最后一次（`orchestrationV2Projection.ts:468-475`；`ProviderEventIngestor.ts:436-439`；`orchestrationV2Timeline.ts:9-23`）。
4. 最终 `providerTurns[0].turnTokenUsage`：`inputTokens 32047 = 15757+16290`；`cachedInputTokens 11257 = 189+11068`；`outputTokens 67 = 56+11`；`reasoningTokens 18 = 18+0`；`cacheCreationTokens 0`；`usageStatus:"complete"`；`models:["minimax-cn/MiniMax-M3.1-Flash"]`。
   - 机制：turn 开始时 `beginTurnTokenUsage` 设置 `activeTurnId` 并清空累加器（`CodexAdapter.ts:2662-2670,3262`）。首条通知基线为空 → delta=`last`=15757/189/56/18（`CodexTurnTokenUsage.ts:82-89`）；第二条通知 delta=`total₂-total₁`=16290/11068/11/0（`:90-100`）；累加得 32047/11257/67/18（`:140-148`）。探针值证明 `turnTokenUsage` 把同一 turn 的两次响应各计一次；严格说它聚合的是 **Codex 线程级累计 `total` 的差值**，而非对 `provider-turn.updated` JSON 的求和——两者仅在每次通知恰为一次完整响应且事件未合并/重复时数值相等。
   - 计划摘录省略了 schema 必有的 `usageScope:"main_agent"` 与 `hasSubagents:false`（`providerRuntime.ts:57-62,72-85`）；实际 JSON 应包含。位置是 `providerTurns[0].turnTokenUsage`（`orchestrationV2.ts:1540` 为 provider turn 字段，非线程顶层字段）。
   - 聚合命中率 `11257/32047 = 35.13%`；若只看最终 `tokenUsage`，该轮 token 量被低估近一半（16290+11 vs 32047+67）。

## 3. `usedTokens/maxTokens` 与上下文窗口 / 压缩

- 客户端 `deriveLatestContextWindowSnapshot`：`usedPercentage = min(100, used/max*100)`、`remainingTokens = max-used`、`compactsAutomatically:true`、`autoCompactThreshold = liveUsage.autoCompactThreshold ?? null`（`packages/client-runtime/src/state/contextWindow.ts:179-209`，关键行 182-183、205-206）。`autoCompactThreshold` 是 `orchestrationV2.ts:329` 的独立可选字段；Codex 适配器未设置它（`CodexAdapter.ts:370-378`），阈值来自 session 的 `compactionThreshold(nativeThreadId)`（`RunExecutionService.ts:2193-2198`）。
- 若最新一次**已完成** compaction 晚于最近 usage 上报，客户端改用 compaction 的 `afterTokenCount`（used）与 `beforeTokenCount`（totalProcessedTokens），而非过期的 `liveUsage.usedTokens`（`contextWindow.ts:155-177`）。
- 后台压缩启动点 = 阈值的 65%（`BACKGROUND_COMPACTION_START_RATIO = 0.65`，`apps/server/src/orchestration-v2/BackgroundCompaction.ts:16-18,48-60`）；running 中跨阈值会绕过 10s 合并立即落事件（`RunExecutionService.ts:2181-2207`）。
- Codex 压缩后累计 `total` 可能回退；累加器检测回退时以 `last` 作为该条 delta（`CodexTurnTokenUsage.ts:69-101`；`TurnTokenUsage.test.ts:75-88`），因此“轮内压缩”不会丢前段用量，累计 `turnTokenUsage` 不因压缩归零。
- bounded snapshot（`?compactTurnItems=1&deferWork=1`）原样保留 `providerTurns`（`apps/server/src/orchestration-v2/threadHistoryPaging.ts:1425-1433,1543-1554`；`ThreadStream.ts:66-91` 只裁 turnItems；`WireProjection.ts:707-732` 仅投影 checkpoints/contextHandoffs/turnItems），`tokenUsage` 与 `turnTokenUsage` 均可直接读取。
- 结论：探针 16k/950k ≈ 1.7% 说明新线程远未接近压缩点；若压缩发生，下一条响应快照的 `last.inputTokens` 与 `usedTokens` 回落，而 `turnTokenUsage` 仍累计整轮。

## 4. 评测 harness 口径与公式（建议，供 `scripts/eval/t3-eval.mjs` / `EVALUATION.md`）

从 bounded snapshot 的 `projection.providerTurns` 取在场 turn（单轮场景为 `providerTurns[0]`；多轮按 `ordinal`/`runAttemptId` 对齐用户消息）：

```text
# A. 每轮账本口径（主口径）—— providerTurns[i].turnTokenUsage
turnInput        = turnTokenUsage.inputTokens            # 含 cache read + cache write
turnCached       = turnTokenUsage.cachedInputTokens ?? 0
turnCacheWrite   = turnTokenUsage.cacheCreationTokens ?? 0
turnOutput       = turnTokenUsage.outputTokens           # 含 reasoning 子集
turnReasoning    = turnTokenUsage.reasoningTokens ?? 0
turnCacheHitRatio  = (usageStatus == "complete" && turnInput > 0) ? turnCached / turnInput : null
turnUncachedRatio  = (usageStatus == "complete" && turnInput > 0) ? (turnInput - turnCached - turnCacheWrite) / turnInput : null
turnReasoningShare = (usageStatus == "complete" && turnOutput > 0) ? turnReasoning / turnOutput : null
# usageStatus == "complete" 才可比；partial 保留原值并标注；unavailable 一律 null。

# B. 最近一次模型响应 / 上下文窗口口径（辅助口径）—— providerTurns[i].tokenUsage
lastCacheHitRatio  = lastInput > 0 ? lastCached / lastInput : null      # cached/input ≤ 1
contextUsedRatio   = maxTokens > 0 ? usedTokens / maxTokens : null       # 上下文占用，非花费
lastReasoningShare = lastOutput > 0 ? lastReasoningOutput / lastOutput : null

# C. 线程级（可选）—— 仅 active provider thread 且 usageStatus=="complete" 的 main-agent turn
threadCacheHitRatio = Σ turnCached / Σ turnInput
threadInput = Σ turnInput; threadOutput = Σ turnOutput; threadReasoning = Σ turnReasoning
```

- 场景 `kv-cache`：Turn1/Turn2 各是一个 provider turn（Codex 每个用户 turn 建一个 provider turn）。断言建议 `providerTurns[1].turnTokenUsage.usageStatus === "complete" && cachedInputTokens > 0`；同时记录 `providerTurns[1].tokenUsage.cachedInputTokens` 与两种比率（有工具调用时两者会分叉）。首轮基线示例：4096/16170 = 25.33%。
- 场景 `tool-approval`：以 `turnTokenUsage` 报该轮用量与缓存（示例 32047/11257/67/18 → 35.13%）；`providerTurns[0].tokenUsage` 仅报“最近一次模型调用”（16290/11068/11 → 67.94%）与上下文占用（used/max）。**不要**把“两次 `provider-turn.updated` 快照相加”写成通用公式；以 `turnTokenUsage` 为准。
- 报告字段命名区分：`latestSnapshot`（used/max、input/cached/output/reasoning、`lastCallCacheHitRatio`、`contextUsedRatio`）与 `turnAggregate`（turnTokenUsage 原字段、`turnCacheHitRatio`、`usageStatus`、`models`、`hasSubagents`）；每个比率注明分子分母与缺值→null 规则。
- 其他 caveats：`usedTokens` 不是累计花费/成本；`inputTokens` 为 0 或缺字段时比率置 null；`cacheCreationTokens` 在 Codex 为 0，换 Claude 时 `inputTokens` 已含 cache read+write（`TurnTokenUsage.test.ts:90-116`）；`hasSubagents=true` 或存在 `otherUsage` 时 `turnTokenUsage` 只计 main agent；`usageStatus !== "complete"` 不计算比率、不跨轮求和。
- `models` 来自 Codex 上报的执行模型（`reportedTurnModel`，`CodexAdapter.ts:8227,8253`）；发生 model reroute 时可能与请求模型不同，报告同时保留请求模型与 `models`。

## 5. T3-Codian 当前解析/展示与缺口（[源码确认]）

- **解析**：`buildContextSnapshot`（`src/t3/protocol-v2.ts:331-353`）要求数值 `usedTokens`，读取 `maxTokens/inputTokens/cachedInputTokens/outputTokens/reasoningOutputTokens/updatedAt`，计算 `percent = clamp(0,100, used/max*100)`，标 `source: 'providerTurn' | 'providerThread'`；丢弃 `autoCompactThreshold`、`promptCacheTtlMs`、`promptCacheExpiresAt`。`findLatestTurnUsage`（`:355-372`）在 `providerTurns[]` 中按 `updatedAt` 取最新（优先 `providerThreadId === activeProviderThreadId`，否则退回任意 turn）。`extractContextUsage`（`:374-420`）实际优先级：1) 最新 `providerTurns[].tokenUsage` → 2) `contextTransfers[].sourceTokenUsage` → 3) 活跃 `providerThreads[].contextUsage` → 4) 最后一个 compaction turnItem 的 `afterTokenCount` → `unknown`（函数头注释只列 3 级，漏写第 2 级）。bounded snapshot 解析在 `:779-793`；`provider-turn.updated` 事件 upsert 时若 payload 缺 `tokenUsage` 则保留旧值并重算（`:989-1001`）；`provider-thread.updated` 同理（`:1002-1022`）。
- **`turnTokenUsage` 在 `src/` 中零引用**（`rg` 无匹配）：既不解析也不展示每轮累计用量、`usageStatus`、`models`、`hasSubagents`、`cacheCreationTokens`、`reasoningTokens`。类型 `ContextUsageSnapshot`（`src/t3/backend.ts:126-137`）无 turn 聚合字段；RPC 模式 `supportsContextUsage: true`（`src/t3/rpc-backend.ts:87`），CLI 模式 `false`（`src/t3/backend.ts:39`）且 `contextUsage: { status:'unknown' }`（`src/t3/cli-backend.ts:195`）。
- **展示**：工具栏仪表（`refreshUsageGauge`，`src/ui/ObsidianT3CodeView.ts:4670-4693`）只显示四舍五入百分比与弧线（≥75% warn，≥90% danger），title “上下文与账号额度”；**不显示缓存 token**；无 percent 时隐藏标签/弧线。用量弹层“上下文窗口（当前会话）”（`renderUsagePopover`，`ObsidianT3CodeView.ts:2573,2600-2625`）调用 `formatContextUsage`（`src/ui/sidebar-model.ts:175-203`）：`已用 {used} / {max} tokens`、`输入 {in}（缓存 {cached}）`、`输出 {out}（思考 {reasoning}）`。即缓存 token 仅在弹层明细以**绝对值**出现，无命中率、无每轮汇总、无“最近一次调用 vs 整轮”区分；数据来自 `tab.contextUsage = detail.contextUsage`（`ObsidianT3CodeView.ts:649-656`）。现有测试固定该输出（`tests/protocol-v2.test.ts:405-449`；`tests/sidebar-model.test.ts:387-412`）。
- **与上游探针 commit `contextWindow.ts` 的口径偏差**：1) 上游 `keptProviderTurns` 剔除 `runs.status==="rolled_back"` 对应 attempts 的 providerTurns（`contextWindow.ts:46-61`），T3-Codian 的 `findLatestTurnUsage` 不过滤 → 回滚后可能仍显示被回滚轮 usage，直到新快照出现；2) 上游仅对命中 `thread.forkedFrom` 的 native-fork `contextTransfers[].sourceTokenUsage` 回退（`contextWindow.ts:84-97`），T3-Codian 对任意带 `sourceTokenUsage` 的 transfer 都接受（`protocol-v2.ts:390-397`）；3) 上游在“已完成 compaction 晚于最近 usage 上报”时优先 compaction 的 `afterTokenCount`（`contextWindow.ts:155-177`），T3-Codian 把 compaction 放在最后且不比较时间。以上为代码比对结论，未在隔离测试库实测复现。

## 关键要点

- `providerTurns[].tokenUsage` 是**最近一次模型响应**的快照（`usedTokens = last.totalTokens` = 当前上下文占用，`maxTokens = modelContextWindow`），同一 turn 内多次模型调用会被覆盖；它不是整轮累计，也不是花费。
- `providerTurns[].turnTokenUsage` 才是**整轮 main-agent 账本**：Codex 由 `thread/tokenUsage/updated` 的线程级 `total` 差值（回退时用 `last`）累加；探针 `32047/11257/67/18` 与两次响应快照 `15757+16290`、`189+11068`、`56+11`、`18+0` 吻合，`usageScope`/`hasSubagents` 为 schema 必有。
- 汇总命中率用 `turnTokenUsage.cachedInputTokens / turnTokenUsage.inputTokens`（工具轮 35.13%）；“最近一次调用”命中率用 `tokenUsage.cachedInputTokens / tokenUsage.inputTokens`（工具轮 67.94%）；文本首轮 25.33%（4096/16170）。cached 在 input 内、reasoning 在 output 内，不能重复相加。
- 上下文窗口百分比 = `min(100, usedTokens/maxTokens*100)`（探针 1.70%）；压缩落点另由 `autoCompactThreshold`/session 阈值与 0.65 系数决定；压缩完成后客户端可改用 `afterTokenCount`，且累计计数回退不会丢失已记录用量。
- T3-Codian 已解析并展示 `tokenUsage`（弹层可见“缓存 N”绝对值与百分比仪表），但**完全未解析 `turnTokenUsage`**；`extractContextUsage` 在回滚过滤、fork transfer 限定、compaction 时间优先三点上与上游探针 commit 有偏差（源码比对，待实测）。

## 候选 BACKLOG（仅建议，未修改 BACKLOG.md；U/I/E/F/D/M/R 七项，Priority = U×I×E×F/(D+M+R)）

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BL-A | **用量透明（`turnTokenUsage`）**：在 `protocol-v2.ts` 解析 `providerTurns[].turnTokenUsage`（含 `usageStatus/models/hasSubagents/cacheCreationTokens/reasoningTokens`），弹层区分“本轮累计”与“最近一次调用/上下文窗口”并显示缓存命中率；事件合并同时保留 `tokenUsage` 与 `turnTokenUsage`；补单测 | 3 | 3 | 0.9 | 3 | 2 | 1 | 1 | **6.08** | 消除“工具轮只看到 16290/11068、看不到整轮 32047/11257”的误读；只动协议解析+弹层+测试，成本小 |
| BL-B | **上下文用量口径对齐上游**：`extractContextUsage` 过滤 rolled-back run、限定 native-fork `contextTransfers`、较新已完成 compaction 的 `afterTokenCount` 优先；补回归测试（先红后绿） | 3 | 3 | 0.85 | 4 | 2 | 1 | 1 | **7.65** | 修正回滚/压缩后的仪表陈旧值，与上游 `contextWindow.ts:46-61,84-97,155-177` 对齐；E=0.85 因未实测复现 |

## 待验证问题

1. `modelContextWindow=950000` 的来源（Codex 模型目录/服务端元数据 vs 代理折算；与 `claudeAgent` 显示的 `[1m]` 关系）？T3 Code 仅透传（`CodexAdapter.ts:372`），需查模型配置或再做一次只读 `model/list` 观察。
2. `cacheCreationTokens=0` 是否意味着 MiniMax 经 Codex 完全不报告 cache 写（`cacheWriteInputTokens` 缺省 0）？需 Claude provider 对照样本（`inputTokens` 应含 cache read+write，`TurnTokenUsage.test.ts:90-116`）。
3. 首响应 `cachedInputTokens=189`（1.20%）偏低是首请求冷缓存还是代理行为？需重复运行与更长会话（Turn 2/Turn 3）样本才能给出稳定 KV cache 结论。
4. 计划中的 `turnTokenUsage` 取自 bounded snapshot 的 `providerTurns[0].turnTokenUsage` 还是 WS 完成事件 `payload.turnTokenUsage`？两者同 schema（`ProviderEventIngestor.ts:704-721`）；`--out` 实现建议统一从 bounded snapshot 读取并注明 JSON 路径。
5. 第 5 节三点上游口径偏差在真实回滚/压缩会话中是否可观测（需隔离测试库 + 协议 v2 事件夹具或真实会话实测）。
6. `.research_repos/t3code` 镜像 `70e4319d` 落后探针 commit 9,314 commits；后续轮次引用上游源码应改用 `gh api` 指定 tag/commit 或更新镜像。
