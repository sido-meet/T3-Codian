# 68 — R9 用量缓存 UI 交叉核对（BL-066：作用域、会话求和、数字与测试）

- 日期：2026-12-20 · 角色：`r9-eval-crosscheck`（只读研究；未改源码/配置，未发起模型调用，未触碰真实 Vault）· 分支 `feat/autonomous-dev`
- 证据等级：`[亲自验证]` 本机只读计算/JSON 读取 · `[源码确认]` 读到文件与行号 · `[文档描述]` 报告/文档原文 · `[推测]` 待验证
- 来源（访问日期均为 2026-12-20）：报告 37/40/41/44/49；计划 `docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md`；`docs/autonomous-dev/EVALUATION.md:143-228`；`scripts/eval/t3-eval.mjs`；`src/t3/protocol-v2.ts`；`.autonomous-dev/eval/minimax-run-{1,2,qa}.json`（只读，分别见报告 44/49 与 EVALUATION:188-195）；上游镜像 `.research_repos/t3code` @ `70e4319d`（语义旁证；探针 commit `fcd1669` 的行号见报告 37）。

## 1. BL-066 语义确认（[源码确认] + [文档描述]）

| 作用域 | 确认语义 | 依据 |
| --- | --- | --- |
| `providerTurns[i].tokenUsage` / `providerTurn.tokenUsage` | **最近一次模型响应**快照，不是整轮/会话累计。`inputTokens` **含** cached input（Codex 将 cache read 计入输入）；`outputTokens` 含 `reasoningOutputTokens`（子集，不能另加）；`usedTokens = last.totalTokens = input + output`；`maxTokens` 是可用窗口（样本 950,000），表示上下文占用，不是花费/累计。同一 turn 多次响应会被后一次覆盖。 | 37:16-18,25-36；EVALUATION:153,182-185；`minimax-run-1.json`：tool `16870/16640/11/0/used 16881` |
| `providerTurns[i].turnTokenUsage` / `turnTokenUsage` | **同一 provider turn 内整轮 main-agent 聚合**（多次模型响应逐次累加）：`inputTokens/cachedInputTokens/cacheCreationTokens/reasoningTokens/outputTokens`、`hasSubagents`、`models`、`usageStatus`、`usageScope:"main_agent"`；`cachedInputTokens` 是 input 子集、`reasoningTokens` 是 output 子集；`otherUsage`（如 Claude 子 Agent/压缩账本）单独存在，不能并入。 | 37:17,33-36,58-61,76；`providerRuntime.ts:56-85` @ mirror；`ClaudeTurnTokenUsage.ts:166-171,193-215` @ mirror |
| 缓存命中率 | **同一作用域** `cachedInputTokens / inputTokens`（`inputTokens>0`；不是 `cached/(input-cached)`，也不是内部 KV cache 测量）。按字段先求和再算 session 比率：`Σcached / Σinput`，不是各轮百分比平均。 | 37:58-70；40:29-31；41:38-49；`t3-eval.mjs:447-460` |
| 两作用域展示 | `tokenUsage` 的“最近一次响应/上下文窗口”与 `turnTokenUsage` 的“本轮累计”分开标注；**不可相加、不可交叉相除、不可回退**：缺 `turnTokenUsage` 时不得拿 `tokenUsage` 冒充整轮数据。样本工具轮：最近响应 `16870/16640=98.64%`，整轮 `33645/20992=62.39%`。 | 37:74-76；EVALUATION:153,182-185；plan:24,31,42；`t3-eval.mjs:1852-1931,2735-2745` |
| 会话累计 | 对 `providerTurns[].turnTokenUsage` 在**同一 active provider thread** 内按字段求和；`turns` 应为**被计入的完整轮数**；只统计 `turnTokenUsage`（见 §2 资格规则）。样本 `kv-cache` 两轮合计 `input 33530 / cached 18580 / output 17`，不是两个 `tokenUsage` 相加。 | plan:24；37:68-70；EVALUATION:159-162；本次 Python 重算 |

- 补充：`usageScope` 当前固定 `main_agent`；`localCommand`/`otherUsage` 在 schema 可选（`providerRuntime.ts:63-70`），本计划不解析/不展示它们是可以接受的，但 UI 文案不得把会话累计称为“全部用量/总消耗”而不加主 Agent 限定。

## 2. `hasSubagents`、`usageStatus` 与缺字段：明确推荐

**推荐规则（合并为 BL-066 验收约束）：**

1. **`hasSubagents: true` 的 turn：纳入 session，但必须保留并显示作用域**（`latestTurn.hasSubagents` + `session.hasSubagents` 至少吸收 OR；建议加入 `TokenUsageTotals`）。理由：`turnTokenUsage` 的 schema 明确是 `usageScope:"main_agent"`，即使有子 Agent，其主 Agent 数值仍是有效账本；排除会让“会话累计”随是否调用子 Agent 而漏计。UI 在 `hasSubagents===true` 时追加“仅主 Agent（未含子 Agent）”；若严格要求完整总消耗，应隐藏“会话累计”而不能静默给出部分和。不要把 `otherUsage` 或子 Agent 的独立 `turnTokenUsage` 加进来（若其 providerThreadId 不同应被 active thread 过滤）。
2. **session 只计入 `usageStatus === "complete"` 的 turn**；`usageScope` 必须缺失或为 `main_agent`，且 `inputTokens`/`outputTokens` 为有限非负数。`partial`、`unavailable`、缺少 `usageStatus`、其它 scope：**不计入 session 求和，也不计算其命中率**。这比 plan:24 的“缺失或 complete”更严格；理由：schema 中 `partial`/`unavailable` 的 input/output 是可选的，缺失状态无法证明完整，计划声称“数值校验仅接受有限非负数”也与现有 `num()`（`protocol-v2.ts:29-31` 只检查有限数，负值会通过）不一致，需要专用 `nonNegativeNum`。若想保留旧服务端兼容，可把“缺失 status 且 input/output 均有效”单列为兼容分支并折入同一测试，但不应默认等同于完整。
3. **latestTurn 的展示**：`complete` 才显示命中率；`partial` 可保留存在的原始数值并显示 `状态 partial`，但**不显示命中率**；`unavailable` 只显示状态/省略数值。当前 plan:29 只要 ratio 存在就显示“命中 x%”，需加 `usageStatus === 'complete'` 条件，与 37:58-61,76 和 EVALUATION:153 对齐。
4. **缺失/非法字段**：无 `turnTokenUsage`、非对象、字段类型错误、NaN、负数、非字符串 `models` 的 turn 忽略且不得回退到 `tokenUsage`；无任何有效 breakdown 时不添加 `usageBreakdown`（保持旧快照形状，plan:24 的测试已要求）。可选的 `cachedInputTokens/reasoningTokens/cacheCreationTokens` 采用“该字段在全部被计入 turn 均有有限非负值才汇总”的完整案例规则；任一缺失则该 session 字段/比率省略（不要用 0 填补后冒充完整），`turns` 只计被计入的完整 turn。若存在被跳过的轮次，建议增加 `skippedTurns`/`unevaluatedTurns` 并在文案标注，否则“会话累计 N 轮”会被读成全部会话。
5. 所有比率同时要求 `0 <= cached <= input`；`cached > input`、`input <= 0` 或缺字段→不显示比率（数值仍可原样展示）。`cacheCreationTokens` 当前不必展示；若未来展示，记住 Codex 为 `0`、Claude 将 read+write 计入 input 的口径差异（37:76；EVALUATION:164,219-223）。

## 3. 数字核对与精度（[亲自验证]）

| 来源作用域 | cached / input | 精确值 | 2 位小数百分比 | 1 位小数百分比 | 与文档核对 |
| --- | ---: | --- | ---: | ---: | --- |
| run-1 kv Turn 1 | 189 / 15119 | 0.0125008268 → 0.0125 | **1.25%** | 1.3% | `1.25%`（EVAL:161,165；44:39）一致 |
| run-1 kv Turn 2 | 18391 / 18411 | 0.9989136929 → 0.9989 | **99.89%** | 99.9% | `99.89%`（EVAL:162,165；44:40）一致 |
| run-1 tool 最近响应 | 16640 / 16870 | 0.9863663308 → 0.9864 | **98.64%** | 98.6% | `0.9864`（EVAL:182；44:56）一致 |
| run-1 tool 整轮累计 | 20992 / 33645 | 0.6239262892 → 0.6239 | **62.39%** | 62.4% | `0.6239`（EVAL:183；44:57）一致 |

- 来源澄清：以上四对是**正式 run-1 JSON** 的数字（`.autonomous-dev/eval/minimax-run-1.json`；报告 44/49；本次只读核对），不是计划 `2026-12-20-r7-minimax-eval.md:15,19` 的探索性探针（`16170/4096=25.33%`、`16290/11068=67.94%`、`32047/11257=35.13%`）。前者可作测试夹具；后者仅可标“探索性探针”，不得混入 EVALUATION 结果表（41:38-49,123；49:67）。
- 派生夹具：kv 两轮 session 和 `18580/33530 = 0.5541306 → 55.41%`；各轮比率直接平均会得 `(0.0125+0.9989)/2 = 50.57%`（错误口径），可用于固定“先求和再相除”。若错误地把 tool 的 `tokenUsage` 与 `turnTokenUsage` 相加会得 `(16640+20992)/(16870+33645)=74.50%`，应作为负向测试。
- 精度建议：**统一 2 位小数**，用 `(cached / input * 100).toFixed(2)`（或与 eval 一致先算 4 位小数比率再乘 100；这四组结果相同）。1 位小数会把 1.25% 圆成 1.3%、98.64% 圆成 98.6%、62.39% 圆成 62.4%，丢信息且与 EVALUATION 的两位百分比展示不一致；测试覆盖 1.25/99.89/98.64/62.39 与边界 `cached=0`、`cached=input`、`cached>input`、`input=0`、缺 cached。作为 **test fixtures** 使用完全可验证；作为 UI/README 示例须注明“R7 单次 `minimax` 样本，非典型分布，尤其 99.89% 接近全命中”。

## 4. 与 EVALUATION/计划的矛盾、歧义与实现风险

1. **无数字矛盾，但有作用域标注缺口**：EVALUATION:153,185 明确 `providerTurn` 是最近响应、`turnTokenUsage` 是整轮累计、不可相加/交叉相除；plan:28-30 也分列两段，数值一致。但 plan:28 的 `提示缓存命中 98.64%` 依赖外层 `tokenUsage`，紧接其后 plan:29 的“本轮累计 … 62.39%”若外层行不标“最近一次响应”，用户容易把 98.64% 当成整轮/会话值。建议把外层行标为“最近一次响应/当前上下文”，或把独立命中率行写成“最近一次调用提示缓存命中”，保持“本轮累计/会话累计”各带自身作用域。
2. **措辞边界**：EVALUATION:153,219-223 禁止把 `cachedInputTokens` 说成内部 KV cache；plan:31 与 plan:36（README 条目）已要求“提示缓存命中、不写 KV cache”，无矛盾，README/CHANGELOG 必须沿用“provider 回报的提示缓存命中 token 占比”，不要写“KV cache 命中率已验证”。`cacheCreationTokens` 的 `null`（`providerTurn`）与 `0`（`turnTokenUsage`）不得混写（EVALUATION:164,223；44:37-40）。
3. **plan:24 与 37:61,76 不一致**：plan 允许 `usageStatus` 缺失计入 session，plan:29 还允许非 complete 的 `latestTurn` 显示 ratio；报告 37 的公式与本次评测结果只按完整作用域计算（EVALUATION 未定义会话求和规则），且明确 `partial` 保留数值并标注、`unavailable` 置空、非 complete 不跨轮求和。按 §2 修正。
4. **plan:25 的“有限非负数”未落到现有 helper**：`protocol-v2.ts:29-31` 的 `num` 只检查 `Number.isFinite`，负数会进入 totals/比率；需新增或内联非负校验，并测试 `-1`、`NaN`、`Infinity`、数字字符串。
5. **事件保留缺口（plan:26 假设“自动得到”不成立）**：`protocol-v2.ts:989-1001` 对 `provider-turn.updated` 只保留旧 `tokenUsage`，不保留旧 `turnTokenUsage`；`provider-thread.updated`（1002-1022）同理。上游完成事件携带 `turnTokenUsage` 但不带 `tokenUsage`（镜像 `CodexAdapterV2.ts:6866-6875`；`ProviderEventIngestor.ts:529-546`），当前 reducer 会保留 tokenUsage 并读入 turnTokenUsage 完成新快照；但后续无字段事件会丢掉 turnTokenUsage，且 plan 未列此合并测试。须沿用 `tokenUsage` 的保留逻辑扩展 `turnTokenUsage`，并测试“running 带 tokenUsage → completed 带 turnTokenUsage 无 tokenUsage → 后续无字段事件”的连续路径（以及显式 null 与旧测试一致的保留策略，`tests/protocol-v2.test.ts:579-670,787-808`）。
6. **hasSubagents/其他字段缺位**：plan 的 `TokenUsageTotals` 没有 `hasSubagents`、`usageScope`、`otherUsage`；若按 §2 纳入 hasSubagents 轮次，至少需加 `hasSubagents`（latestTurn/session），否则 UI 无法给出“仅主 Agent”限定，且测试无法固定该策略。
7. **会话计数语义**：`turns` 是 provider turn 数，不是用户消息轮数；在 goal/continuation/回滚等场景一个用户消息可能对应多个 provider turn。plan 未处理 `runs.status === 'rolled_back'` 的 providerTurns 过滤（报告 37 BL-B/上游 `contextWindow.ts:46-61` 提到），会话求和可能把被回滚 attempt 的 `turnTokenUsage` 重复计入；至少列为后续验证/BL-067 协同，不应在 UI 宣称为“全部账单”。

## 5. 建议测试（锁定作用域隔离与求正确性）

- **协议层 `tests/protocol-v2.test.ts`**：
  1. **不同作用域夹具**（用 tool-approval 形态）：一个 turn 的 `tokenUsage={input:16870,cached:16640,output:11,usedTokens:16881,maxTokens:950000}`、`turnTokenUsage={input:33645,cached:20992,output:48,reasoning:0,cacheCreation:0,usageStatus:'complete',hasSubagents:false}`；断言外层 snapshot 仍是 `16870/16640`，`usageBreakdown.latestTurn` 为 `33645/20992/48`，`session` 为 `33645/20992`，若误加/误用 tokenUsage 必失败。
  2. **两轮会话求和**：kv Turn 1/2 的 `turnTokenUsage` 15119/189/8 与 18411/18391/9 → `session={input:33530,cached:18580,output:17,reasoning:0,cacheCreation:0,turns:2}`；`latestTurn` 仅取 Turn 2；验证不是各轮百分比平均（50.57% 为负例；55.41% 为正确和比）。
  3. **边界/过滤**：active providerThreadId 之外的 turn（即使数值更大）不计入 session；无 active 时按计划规则固定；只有 `tokenUsage` 无 `turnTokenUsage` 不产生 breakdown（无回退）；非法/负数/字符串 `models`/缺失字段被忽略或按完整案例规则省略；`usageStatus` 为 `partial`/`unavailable`/缺失不计入 session，`latestTurn` 保留 `partial` 状态但不产生 ratio；`hasSubagents:true` 计入并保留标记。
  4. **流式事件**：`reduceThreadStreamItem`（或 `parseThreadSnapshot`）连续事件覆盖 §4.5 的保留路径；重复 upsert 不重复求和；`provider-thread.updated` 重算 breakdown。
- **UI `tests/sidebar-model.test.ts`**：
  5. 旧 fixture 不变（`388-411`）；unknown 不变；无 breakdown 时仅有命中率行且原三行保持。
  6. 精确文案断言（en-US 千分位）：`提示缓存命中 1.25%（189 / 15,119 输入 tokens）`、`99.89%（18,391 / 18,411 输入 tokens）`、`98.64%（16,640 / 16,870 输入 tokens）`；`本轮累计 … 命中 62.39%`；kv 两会话 `会话累计 2 轮 输入 33,530（提示缓存 18,580，命中 55.41%）…`。`reasoning=0` 按计划省略“思考”；`input=0`、缺 cached、`cached>input` 不显示命中率；`cached=0` 显示 `0.00%`；`shortLabel/percent` 仍取外层快照。
  7. 工具轮明确同时出现 `98.64%` 与 `62.39%` 两个不同作用域；断言不会出现相加后的 `74.50%` 或平均值；部分状态不显示命中率；hasSubagents 提示文案（若按 §2 加）与“会话累计”跳过轮次说明各一条。

## 6. 关键要点与推荐（简版）

- 接受 BL-066 的双作用域设计；实现前按 §2/R9-E1 把 complete-only、hasSubagents 标签、非负校验与事件保留写进 plan 验收和测试，再开始实现。
- `providerTurn.tokenUsage` 是**最近一次响应**（cached 在 input 内、reasoning 在 output 内、used/max 只是上下文窗口）；`turnTokenUsage` 才是**整轮 main-agent 累计**；两者必须分字段、分文案、分测试，绝不能相加或回退。
- 会话累计只对 active provider thread 中 `usageStatus==="complete"` 且 input/output 有效的 `turnTokenUsage` 求和（按字段完整案例；缺失状态不默认完整）；比率用 `Σcached/Σinput`，不是均值；`hasSubagents:true` 纳入但保留 flag 并标注“仅主 Agent/未含子 Agent”，不混 `otherUsage`。
- 四组 R7 run-1 数字全部与 2/1 位小数一致；UI 统一 2 位小数，直接作测试夹具，不作为典型截图/结论；真正探索性探针（16170/4096 等）不得与正式 run-1 混用；补充 kv 会话 55.41% 与误加 74.50%/均值 50.57% 负向断言。
- 保持 EVALUATION 的“提示缓存、非 KV cache、不可交叉”措辞；补外层“最近一次响应”标签和 hasSubagents 主 Agent 限定，避免把 98.64% 误读为整轮或会话命中率。

## 7. 候选 Backlog（7 项评分：`U×I×E×F/(D+M+R)`；供主循环去重）

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| R9-E1（并入 BL-066） | 按本报告硬化 BL-066 验收：complete-only session、非负校验、hasSubagents 限定/标签、`turnTokenUsage` 事件保留及双作用域测试 | 4 | 4 | 0.95 | 5 | 2 | 1 | 2 | **15.20** | 修正计划缺口，防止把最近响应/整轮/会话混算；均在既有协议/UI 文件内，成本低。 |
| R9-E2（后续） | 会话累计的 rolled-back attempt 过滤与 `otherUsage`/混合模型标注（与 BL-067 协同） | 3 | 3 | 0.85 | 5 | 2 | 1 | 1 | **9.56** | 真实回滚、子 Agent、Claude 多模型场景下的汇总完整性；当前无样本，先固定字段口径再实测。 |

## 8. 待验证问题

1. Codex 的 `hasSubagents:true` 时 `turnTokenUsage` 的 root `inputTokens` 是否**排除**子 Agent 账本（镜像只有 flag，无 `otherUsage`）？需一条真实子 Agent 样本，确认“仅主 Agent”标签是否涉及 Codex。
2. 计划未解析的 `otherUsage`（Claude 子 Agent/压缩）在 `hasSubagents:false` 时是否可能出现（如 `claude_compact_after_peer_turn` fixture）；若出现，会话汇总是否需额外“未含其他用量”提示。
3. `providerTurns[]` 中是否存在 rolled-back attempts、其 `runAttemptId` 与 `runs.status` 如何在 bounded snapshot 中过滤？需要真实回滚/恢复事件夹具，或与 BL-067 一并处理。
4. `provider-turn.updated` 完成事件是否总携带 `turnTokenUsage`（镜像 `CodexAdapterV2.ts:6866-6875`），以及重连/快照补齐时是否可能只有 `turnTokenUsage` 无 `tokenUsage`；需在 nightly 探针确认。
5. 多个 `models` 或 providerThread 切换时，session 比率跨模型/跨 provider 的含义；当前 run-1/2/qa 均为单一 `minimax-cn/MiniMax-M3.1-Flash`、`hasSubagents:false`、`complete`。
6. UI 示例是否采用 R7 run-1 的四组数字作为截图/README 文案；若采用，需保留“单次样本、99.89% 近全命中不代表典型”的说明。
