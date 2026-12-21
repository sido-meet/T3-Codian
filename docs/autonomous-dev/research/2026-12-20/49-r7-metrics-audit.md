# 49 — R7 实机评测指标独立复核（minimax-run-1.json ↔ EVALUATION / 报告 44）

- 角色/日期：`r7-metrics-auditor`（只写本报告；未改源码/配置/其它文档，未提交，未发起任何 live T3/模型调用）；2026-12-20；分支 `feat/autonomous-dev`。
- 复核对象（访问日期均为 2026-12-20）：`.autonomous-dev/eval/minimax-run-1.json`（`schema: t3-codian-eval/v1`，`generatedAt 2026-12-20T09:00:12.108Z`，8041 B）；`docs/autonomous-dev/EVALUATION.md:143-217`（第 7 轮节）；`docs/autonomous-dev/research/2026-12-20/44-r7-minimax-eval-run.md`；实现口径 `scripts/eval/t3-eval.mjs`；QA 门禁日志 `.autonomous-dev/qa/gate-*.log`。
- 方法：Python（`-I`）只读重算比率、求和与时间戳差；逐项对照两份文档；独立以 PowerShell 规范盘符路径重跑 `npm run test:coverage`；实测 `main.js` 字节、读 `package.json`、`git diff HEAD -- src styles.css package.json package-lock.json`（空）。[亲自验证]
- 证据等级：**[亲自验证]** 重算/实跑；**[源码确认]** 行号；**[文档描述]**；**[推测]**。

## 1. 指标总账（Ledger）

| 指标 | 重算值 | 文档报告值（EVAL / 44） | 一致？ |
| --- | --- | --- | :---: |
| `189/15119` | `0.0125008268` → **0.0125**（1.2501% → 1.25%） | 0.0125 / 1.25%（EVAL:161,165；44:39,69） | 是 |
| `18391/18411` | `0.9989136929` → **0.9989**（99.8914% → 99.89%） | 0.9989 / 99.89%（EVAL:162,165；44:40,69） | 是 |
| `16640/16870` | `0.9863663308` → **0.9864**（98.6366% → 98.64%） | 0.9864（EVAL:181；44:56） | 是 |
| `20992/33645` | `0.6239262892` → **0.6239**（62.3926% → 62.39%） | 0.6239（EVAL:182；44:57,100） | 是 |
| 四舍五入规则 | `Math.round(cached/input*10000)/10000`（`scripts/eval/t3-eval.mjs:440-452`） | 四组 JSON 值逐一吻合 | 是 |
| `cachedInputTokens <= inputTokens` | 4/4 作用域成立（189≤15119、18391≤18411、16640≤16870、20992≤33645） | 未逐项列 | 是 |
| `usedTokens = input+output`（reasoning=0） | 15127、18420、16881 全部成立（来自 T3 快照透传，`t3-eval.mjs:1844`） | 44:39-40,56；EVAL:181 | 是 |
| kv 两轮 `providerTurn ≡ turnTokenUsage` | 15119/189/8/0 与 18411/18391/9/0 逐字段相等 | 44:42；EVAL:164 | 是 |
| tool 聚合 − 末次 `providerTurn` | 差值：in **16775**、out **37**、cached **4352**（增量缓存比 0.2594） | 44:59 “≈ 2 × 16.8k”（定性） | 是（推断一致） |
| `cacheHitRatio` 是否 null | 4 处均非 null；null 仅在失败默认/ input≤0（`t3-eval.mjs:2216,2341,452`） | 同 | 是 |
| `cacheCreationTokens` | `providerTurn` 三处皆 `null`；`turnTokenUsage` 三处皆 `0` | EVAL:164,212；44:37-40,44,75（未混淆） | 是（措辞 C5） |
| kv 场景时长 | `9550 = 227 + 6213 + 351 + 2375 + 384`（overhead 962 ms） | 44:32,73 “6213+2375+轮间间隔/派发开销” | 是（细化见 C6） |
| tool 场景时长 | `8011 = 61 + 7608 + 342`（overhead 403 ms） | 44:46,73 “预等待+7608+清理核对” | 是（细化见 C6） |
| 总 `durationMs` | 22417 ms = 22.417 s；时间线 2395+9550+1+8011+2460 | EVAL:151；44:27 “22417（进程约 22.6s）” | 是 / 22.6s 见 C1 |
| `ttftMs` 与 `totalMs` 差 | 102 / 73 / 93 ms（1.64% / 3.07% / 1.22%） | 44:72 口径说明，未单列差值 | 是 |
| `approvalLatencyMs` | 27.594 − 27.575 = **19 ms**（本机时钟） | 19（EVAL:174；44:50） | 是 |
| `approvalResolveLatencyMs` | 本地收到 resolved 事件 − requestAt = **19 ms**；`resolvedAt`−requestAt = 10 ms | 19（EVAL:174；44:50） | 是（定义见 C2） |
| 命令执行 | 27.569→29.851 = **2282 ms**（respond→complete 2257 ms） | 44:51 “约 2.28s” | 是 |
| tool 时间分解 | 3460 + 19 + 2257 + 1779 = 7515（ttft）+ 93 + 61 + 342 = 8011 | 44:70 “模型生成主导（ttftMs 7515）” | 方向是 / 论证见 C4 |
| 测试文件 / 用例 | **40 / 475**（PowerShell 独立复跑；`tests/t3-eval.test.ts` 106 条） | 40 / 475（EVAL:199,204） | 是 |
| 覆盖率 Stmts/Branch/Funcs/Lines | **87.39 / 80.48 / 90.07 / 87.39**（PowerShell 复跑，无阈值 ERROR） | 同（EVAL:200） | 是 |
| `main.js` / 门禁余量 | **282,801 B**；294,912−282,801 = **12,111 B**（4.1066% → 4.11%） | 282,801 / 12,111（4.11%）（EVAL:201） | 是 |
| 运行时依赖 / devDeps | 无 `dependencies` 键（0）/ 11 | 0（EVAL:202） | 是 |
| src / 包体变化 | `git diff HEAD -- src styles.css package.json` 空；`main.js` 与第 6 轮同为 282,801 B；version 0.3.2 | 0 B、覆盖率持平（EVAL:200-201） | 是 |
| 探针值是否混入结果 | EVAL 第 7 轮无 16170/4096/16290/11068/32047/11257/67/18；仅在 44:74 作差异对照 | EVAL:212；44:74 | 是 |

## 2. 比率的 token 口径核对

- 四组比率与百分比全部重算一致；JSON 的比率字段即 `cacheHitRatio()` 的四舍五入到 4 位小数的结果（`t3-eval.mjs:440-452`），无手算误差。[亲自验证 + 源码确认]
- `usedTokens` 由 T3 快照透传（`t3-eval.mjs:1844`），三处均等于 `inputTokens + outputTokens + reasoningOutputTokens(=0)`；脚本不自行计算该字段。[亲自验证 + 源码确认]
- kv 两轮 `turnTokenUsage` 与 `providerTurn.tokenUsage` 完全相等，支持“每轮 1 次 provider 响应、`tokenUsageEvents=3` 是同一响应的累计更新”的说法（44:42）。tool 轮 `providerTurn` 只是末次响应；聚合 33645/20992/48 与末次 16870/16640/11 之差为 16775/4352/37，与“工具调用决策 + 工具结果回传后的回答”两次响应一致，但 JSON 未逐次列出响应记录，无法独立证明恰为 2 次；44:59 已标 [文档描述 37/41]。[亲自验证 + 源码确认 + 推测]
- `turnAggregateCacheHitRatio` 用 `turnTokenUsage` 计算（`t3-eval.mjs:2762-2766`）；两份文档均未把 `providerTurn` 与 `turnTokenUsage` 交叉相除或相加（EVAL:153 明确禁止），口径正确。[亲自验证 + 源码确认]
- `cacheCreationTokens`：JSON 中 `providerTurn` 字段存在且值为 `null`，`turnTokenUsage` 为 `0`；44:37-40,75 与 EVAL:212 表述正确，无混用。仅 EVAL:164 “均无 `cacheCreationTokens` 字段（`null`）”措辞不准（字段存在，值为 null），见 C5。[亲自验证]
- kv Turn 1 `kvCacheObserved: null` 是设计行为（仅 `spec.index === 2` 计算，`t3-eval.mjs:2244-2247`；报告 35 设计亦注明），文档写法（EVAL:165；44:35）未误读为失败。[源码确认 + 文档描述]

## 3. 时间线核对

- **总时间线**：`generatedAt` = `startMs`（`t3-eval.mjs:2872`），09:00:12.108 → kv `startedAt` 14.503（+2395 ms）→ kv 结束 24.053 → tool 24.054→32.065 → `generatedAt + durationMs` ≈ 34.525（末场景结束后 2460 ms 收尾/清理）。`startedAt`/`finishedAt` 与各自 `durationMs`（9550、8011）逐毫秒吻合；`durationMs` 在 `t3-eval.mjs:3127` 以 `Date.now()-startMs` 计算。[亲自验证 + 源码确认]
- **kv 9550**：227（场景开始→Turn 1 派发）+ 6213 + 351（Turn 1 结束→Turn 2 派发）+ 2375 + 384（Turn 2 结束→场景 finishedAt）。351/384 主要由脚本固定 `delay(300)` + 快照读取/处理构成（`t3-eval.mjs:2220`）。44:73 概括正确，建议补精确拆分（C6）。[亲自验证 + 源码确认]
- **tool 8011**：61（场景开始→派发）+ 7608 + 342（= `delay(300)`（`t3-eval.mjs:2742`）+ 快照/关闭）。`finishedAt` 在 `finally` 中设置（`t3-eval.mjs:2836-2837`），真正的 cleanup 发生在场景之后；44:73 “清理核对”不够精确（C6）。[亲自验证 + 源码确认]
- **ttft 口径**：`totalMs` 为 dispatch→终态事件（`t3-eval.mjs:2201,2732`）；`ttftMs` 为 dispatch→首个非空 `assistant_message` 事件，`streamed=false` 表示仅收到一条完整文本、无增量（`t3-eval.mjs:683-695`）。因此 102/73/93 ms 是 `assistant_message`→终态事件的事件到达差，不是解码耗时；44:72 与 EVAL:210 的“response-level 而非 token 级 TTFT、不可由 totalMs−ttftMs 推解码速度”表述准确。[亲自验证 + 源码确认]
- **审批时间戳**：`approvalRequestAt` 是本地收到 pending 事件的时刻（`ev.at = Date.now()`，`t3-eval.mjs:1546,1583,2624`）= 27.575；`approvalRespondedAt` 是 respond RPC 返回后的本地时刻（`t3-eval.mjs:2445-2447`）= 27.594 → 19 ms；`resolvedAt` 是服务端 payload 字符串（`t3-eval.mjs:2669`）= 27.585；`approvalResolveLatencyMs` = 本地收到 resolved 事件的 `resolvedLocalAt − requestAt`（`t3-eval.mjs:2421-2422,2667-2674`）= 19 ms。所以 27.585−27.575=10 ms 与 19 ms 不矛盾：两者时钟/采样点不同。44:50 的括注“事件在 respond dispatch 返回前已收到”只是推测（文档已标 [推测]），建议改为源码事实（C2）。[亲自验证 + 源码确认]
- **命令执行**：`commandExecution.startedAt` = 首次观测到 `command_execution` turn-item 的本地时刻 `firstAt = Date.now()`（`t3-eval.mjs:2582,2795`）= 27.569（比 `approvalRequestAt` 早 6 ms、比 `approvalRespondedAt` 早 25 ms）；`completedAt` = 观测到 status `completed` 的本地时刻（`t3-eval.mjs:2584-2585`）= 29.851，跨度 2282 ms。44:51 “反映 item 创建时刻”是推断，准确说法是“harness 本地首次观测时刻”（C3）。[亲自验证 + 源码确认]
- **tool 轮分解**（全部由 JSON 时间戳相减，毫秒精度闭合）：dispatch→approvalRequest 3460（模型发起工具请求）+ 审批 19 + respond→命令完成 2257 + 命令完成→首个 `assistant_message` 1779 = 7515（`ttftMs`）；+93 = 7608（`totalMs`）；+61+342 = 8011。推断模型耗时 ≈ 5239 ms（占场景 65.4%、占 `ttftMs` 69.7%），命令 2282 ms（28.5%），审批 19 ms。结论“模型生成主导”方向成立，但 7515 含审批+命令执行，44:70 的论证应改用该分解（C4）。[亲自验证 + 推测]

## 4. 工程指标核对

- **方法**：独立以 PowerShell（`Set-Location 'E:\Projects\T3-Codian'; npm run test:coverage`）重跑，输出 `RUN E:/Projects/T3-Codian`、`Test Files 40 passed (40)`、`Tests 475 passed (475)`、`All files 87.39 | 80.48 | 90.07 | 87.39`、无阈值 ERROR；与 `.autonomous-dev/qa/gate-test-coverage.log`（18:10，QA 运行）完全一致。[亲自验证]
- 说明：首次经 Git Bash 调 `cmd` 复跑时 `RUN` 显示小写 `e:/`，触发 EVALUATION:7 记录的 v8 重复条目伪影（覆盖率显示 39.95%，`src/context.ts` 等 per-file 阈值报错，但仍是 40 文件 / 475 用例全过）；非本轮代码回归，也不宜作为覆盖率证据。[亲自验证 + 文档描述]
- `tests/t3-eval.test.ts`：QA 日志与本次复跑均报 106 tests（源码 47 处 `it(` + `it.each` 表展开）；仅 `spawnSync` 运行 `--help/--dry-run/--self-test/非法参数` 等离线模式，无 `fetch`/T3 调用；`--dry-run` 用例断言不写输出文件并清理临时目录（`tests/t3-eval.test.ts:587-648`）。[亲自验证 + 源码确认]
- `main.js` 282,801 B（`ls -la` 与 `gate-build.log`/`gate-verify-bundle.log` 一致）；硬门禁 `MAX_BUNDLE_BYTES = 288 * 1024 = 294,912 B`（`scripts/bundlePolicy.mjs:6`）；余量 12,111 B = 4.1066% → 4.11%。`package.json` 无 `dependencies`、11 个 devDependencies；`t3-eval.mjs` 仅导入 `node:` 内建模块（`:5-17`）。[亲自验证 + 源码确认]
- `lint:obsidian` 0 errors / 1 warning（`src/settings-tab.ts:6:14`，`gate-lint-obsidian.log`），与 EVAL:198 一致。[亲自验证]

## 5. 范围混用与探针值检查

- EVALUATION 第 7 轮与报告 44 的结果数字均只来自正式 `--out` JSON；探针值（16170/4096；16290/11068；32047/11257/67/18）只出现在 44:74 的“不得混用”对照段与计划文档 `docs/superpowers/plans/2026-12-20-r7-minimax-eval.md:15,19`，数值与计划一致，未作为结果呈现。[亲自验证 + 文档描述]
- `providerTurn` vs `turnTokenUsage` 的作用域在两张表和正文中标注清楚（EVAL:153,179-182；44:54-59），无交叉相除；kv 单响应等价说明与 tool 多响应聚合说明分开。[亲自验证]
- 限制项齐全：单样本、非统计显著性、仅 Windows/Node v22.23.1/本机 nightly/`codex`、非 Obsidian UI、`streamed=false` 导致 TTFT≈端到端、未计费用、命令输出未捕获（44:77-84；EVAL:206-212）；无“KV cache 已验证”或费用节省表述。[亲自验证]
- 措辞小问题：“3 个模型 turn”（EVAL:151；44:27）实为 3 个 harness turn；tool 轮聚合显示至少 2 次模型响应（总计至少 4 次模型调用，[推测]），建议改称“3 个评测 turn”（C7）。[亲自验证 + 推测]

## 6. 差异清单

- **Must-fix（算术错误、错误舍入、作用域混用、探针冒充结果）：无。**
- **Clarification（不影响数字，建议合入前修订措辞/来源标注）**：
  - **C1** `22.6 s`（EVAL:151；44:27）不是 JSON 字段；JSON 只给出 `durationMs=22417`（22.417 s）。若来自外部壁钟（含 Node 启动/退出），请注明测量方式；否则改为“约 22.4 s”。[推测]
  - **C2** 44:50 的 resolvedAt/`approvalResolveLatencyMs` 说明：改为源码口径（`resolvedAt` 为 payload 时间戳；19 ms 是本机 `resolvedLocalAt − requestAt`），否则读者会算出 27.585−27.575=10 ms ≠ 19 ms；括注“事件在 respond dispatch 返回前已收到”保留 [推测] 或删去。[源码确认]
  - **C3** 44:51 “startedAt 反映 item 创建时刻” → “harness 本地首次观测到 command_execution turn-item 的时刻（`firstAt`）”。[源码确认]
  - **C4** 44:70 “模型生成主导（ttftMs 7515）”：改用 §3 分解（模型推断 ≈5239 ms vs 命令 2282 ms vs 审批 19 ms），并说明 `ttftMs` 包含工具执行段。[亲自验证]
  - **C5** EVAL:164 “均无 `cacheCreationTokens` 字段（`null`）” → “字段存在且值为 `null`”，与 EVAL:212 一致。[亲自验证]
  - **C6** 44:73 场景时长：建议补 `9550 = 227 + 6213 + 351 + 2375 + 384`、`8011 = 61 + 7608 + 342`，注明 300 ms 为固定 settle delay（`t3-eval.mjs:2220,2742`），其余为快照/关闭；cleanup 在场景后发生。[源码确认]
  - **C7** EVAL:151 / 44:27 “3 个模型 turn” → “3 个评测 turn（工具轮至少 2 次模型响应，[推测]）”。[亲自验证 + 推测]
  - **C8（低）** 44:11 “报告 `generatedAt`” → 注明该字段是运行开始时刻 `startMs`（`t3-eval.mjs:2872`），所以比首个场景 `startedAt` 早 2395 ms；可考虑在 schema 增加报告级 `finishedAt`。[源码确认]

## 7. 关键结论（Takeaways）

- 所有头条数字与比率均通过独立重算：0.0125 / 0.9989 / 0.9864 / 0.6239 的舍入、百分比、token 守恒与测试/覆盖率/包体指标全部与文档一致，无算术错误或舍入误。[亲自验证]
- 口径隔离良好：`providerTurn`（末次响应）与 `turnTokenUsage`（整轮聚合）在 EVALUATION 与报告 44 中未混用，`cacheCreationTokens` 的 `null`/`0` 未混淆，kv 单响应等价关系有 JSON 支撑；聚合 33645 与 16870 的差 16775/37/4352 自洽（但 JSON 无逐次响应明细）。[亲自验证 + 推测]
- 时间线闭合：9550/8011/22417 均可由时间戳分解复现；`streamed=false` 下的 `ttftMs` 被正确描述为响应级延迟而非 token 级 TTFT；审批 19 ms 与命令 2.282 s 的时间戳可复算，但两处因果说明（resolvedAt 领先 9 ms、startedAt 早 6 ms）应改用源码口径。[亲自验证 + 源码确认]
- 工程指标经独立 PowerShell 复跑确认：40 文件 / 475 用例全过，覆盖率 87.39/80.48/90.07/87.39（与第 6 轮持平），`main.js` 282,801 B / 余量 12,111 B（4.11%），运行时依赖 0，`src/**` 无改动；Git Bash 下的小写盘符覆盖率伪影不影响结论。[亲自验证]
- 无 must-fix；共有 8 条澄清（C1–C8），全部是措辞/来源标注/论证依据问题，不改变已记录的任何数值。[亲自验证]

## 8. 建议 Backlog 项（7 项评分；`Priority = U×I×E×F/(D+M+R)`）

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| MA-1 | 修订 R7 文档口径（本报告 C1–C8：22.6s 来源、resolvedAt/startedAt 说明、ttft 分解、字段措辞、turn 措辞、generatedAt 语义） | 3 | 2 | 1 | 4 | 1 | 1 | 1 | **8.00** | 低成本的审计闭环，避免已入库基线的措辞被后续轮次误引。 |
| MA-2 | `t3-eval` 报告时序/用量可审计性：报告级 `startedAt/finishedAt/processDurationMs`；`approval.resolvedLocalAt` 与 payload `resolvedAt` 分列；`commandExecution.startedAtSource`；逐次响应 usage 列表 | 3 | 3 | 0.95 | 4 | 2 | 1 | 1 | **8.55** | 本次审计需读源码才能解释 9 ms/6 ms 差与聚合拆分；补齐字段后可直接由 JSON 复核，与 BL-M1/BL-M2 协同。 |
| MA-3 | `t3-eval` 报告/摘要自检不变量（`cached<=input`、`used==in+out+reasoning`、聚合≥末次、`finish>=start` 等），失败标警告 | 2 | 2 | 0.9 | 3 | 2 | 1 | 1 | **2.70** | 纯函数即可实现，可防未来改动引入的度量/舍入错误；优先级低，可与 MA-2 合并。 |

（与 44 §6 的 BL-M1–BL-M6、报告 41 的 BL-063–BL-066 去重后入池；MA-1 属本轮文档修订，可随本轮提交完成。）

## 9. 待验证问题

1. `22.6 s` 的测量来源是什么（外部壁钟命令还是估算）？JSON 仅能证明 `durationMs=22417`。[推测]
2. Tool 轮聚合 33645/20992/48 对应的逐次响应（是否恰为 2 次；16775/4352/37 属于哪一次）？JSON 无 per-response 明细，需事件历史或多条 `providerTurns[]`。[推测]
3. `resolvedAt`（27.585）与 `resolvedLocalAt`（≈27.594）的 9 ms 差是否含服务端/本机时钟偏差？需同一主机时钟或服务端日志对照。[推测]
4. `providerTurn.tokenUsage.cacheCreationTokens` 为 `null` 是上游未返回该字段还是透传丢弃？需核对 T3 server/codex provider 实现。[推测]
5. `usedTokens` 在 `reasoningOutputTokens>0`（如探针 reasoning 18）时是否仍等于 input+output+reasoning？本次样本 reasoning 全为 0，未能验证。[推测]
6. `generatedAt` 实际语义为运行开始时刻（`startMs`），后续消费者/报告是否需要 `finishedAt` 或更名以避免误读？[源码确认 + 推测]
