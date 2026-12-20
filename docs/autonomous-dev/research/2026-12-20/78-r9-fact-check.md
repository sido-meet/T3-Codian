# 78 — R9 BL-066 事实核查（claims / code / tests / numbers）

- 日期：2026-12-20 ｜ 分支：`feat/autonomous-dev`（HEAD `acff248` + 工作区改动）｜ 角色：`r9-fact-checker`（只读核查；仅写本报告；未 commit/push）
- 证据等级：`[亲自验证]` 本机命令/探针输出 · `[源码确认]` 文件:行 · `[文档描述]` 计划/报告/文档 · `[推测]` 推断
- 方法：读 `src/t3/{backend,protocol-v2}.ts`、`src/ui/sidebar-model.ts`、测试、README/CHANGELOG/计划与报告 66–73、75–77、79、80；PowerShell 跑门禁；`npx vitest run` 定向 4 文件；用 esbuild `write:false` 内存打包做只读探针（不落盘）。副作用仅 gitignored `main.js`/`coverage/`（由门禁重生成）。
- 对照规格：计划 `docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md`（下称 plan）+ 审计报告 66/67/68/70/71/72/73。

## 0. 结论

- **无阻塞性事实错误**：协议解析、reducer 合并、UI 文案与数字、README/CHANGELOG 主体陈述均与实现一致；门禁与包体数字全部复核通过（覆盖率实测 87.66/80.99/90.37/87.66 vs 声称 87.66/80.98/90.37/87.66，差 ≤0.02 pp，属既有抖动）。
- **需处理的不一致**：① fallback 时 session 跨 provider thread 全量求和，与 plan:24、报告 66 §5 case 5 相反，且被新测试固化；② `usageStatus` 非法值（`''`/数字）被当作“缺失”计入 session，`usageScope` 未校验；③ transfer 回退快照沿用 `source:'providerTurn'`，新 UI 会对其显示“最近一次响应”；④ plan 文案/字段滞后于实现，`RESEARCH.md:118`、`DECISIONS.md:60` 仍称不解析 `turnTokenUsage`（记录阶段待更新）。

## 1. 协议与解析（claim → verdict → evidence）

| # | 声称 | 判定 | 证据 |
| --- | --- | --- | --- |
| P1 | `latestTurn` 取被选中 providerTurn 自身的 `turnTokenUsage`；保持 `tokenUsage.updatedAt`、`>=` 平局后数组元素胜出、active 过滤与回退规则 | 通过 | `findLatestTurnEntry` 返回 `{snap,turn}`（`src/t3/protocol-v2.ts:427-447`）；`extractContextUsage:461-467` 用同一条 turn；新测试 `tests/protocol-v2.test.ts:852,905`；时间戳并列/latest 对应关系无新增测试（既有规则未改）`[源码确认+亲自验证]` |
| P2 | `session` 仅统计 `turnTokenUsage`，不读 `tokenUsage` 回退；`usageStatus` 缺失或 `complete` 计入，其他排除；`turns` 为计入轮数 | 通过（附 F2 边界） | `parseTurnTokenUsage:369-389`、`sumSessionTurnUsage:391-411`；测试 `:1062`（partial/unavailable 排除、missing 计入）；探针确认 input=0 保留并计 `turns` `[亲自验证]` |
| P3 | active 过滤：跳过 `providerThreadId` 存在且 ≠ active 的 turn；缺失 `providerThreadId` 放行；无 active 全量 | 通过 | `sumSessionTurnUsage:398`；测试 `:974`；探针 H：active=`pt-1` 无匹配 turn 时回退选中无 PT 的 turn，session 跳过 `pt-2` 计入无 PT 轮 `[亲自验证]` |
| P4 | 回退（active 无命中）时 session 范围 | **不一致（F1）** | 实现 `filterPtId = activeEntry ? activePtId : undefined`（`:464`）→ fallback 全量跨 thread 求和；探针 A：active=`pt-missing`、turns=`pt-A`+`pt-B` → session `inputTokens:300, turns:2`。plan:24 要求按 active 过滤；报告 66:61/97 明确“回退时 session 不含旧 pt（仅 latestTurn）”；报告 73:35 建议按选中 turn 的线程；新测试 `:974` 却断言 unfiltered `[亲自验证+源码确认]` |
| P5 | `hasSubagents` OR | 通过（未测 true） | `parseTurnTokenUsage:387` 保留 boolean；`sumSessionTurnUsage:406,410` 任一 true 则 `session.hasSubagents:true`；探针 C 确认 true/false 混合 → session true、latest 原值 false；新测试仅覆盖 false，无 `hasSubagents:true` 用例 `[亲自验证]` |
| P6 | `models` 仅字符串数组，过滤非法/空串，空则省略；`models` 只在 latestTurn | 通过 | `:383-386`；测试 `:1136`（`['minimax…',42,'']`→仅模型名）；空白串未 trim（上游为 TrimmedNonEmptyString，风险极低）`[源码确认+亲自验证]` |
| P7 | `nonNegNum` 仅有限非负；非法/缺失字段忽略；全非法不产生 breakdown | 通过（附 F2） | `nonNegNum:35-37`；测试 `:1136,1190`；`usageStatus` 用 `str()` 致 `''`/数字变 undefined（探针 B：两轮 `usageStatus:''`/`42` 均计入 session，`turns:2`），与报告 66:59 不符；complete 轮仅 cached 也计 `turns`（探针 E）；`usageScope:'subagent'` 未拦截（探针 G）`[亲自验证]` |
| P8 | 无有效 `turnTokenUsage` 时不添加 `usageBreakdown` 键；transfer/providerThread/compaction/unknown 不附 breakdown | 通过 | `:466` 条件展开；测试 `:1190`（`toStrictEqual` + `not.toHaveProperty`）、`:1216`；探针 F 确认 transfer 无 breakdown `[亲自验证]` |
| P9 | `parseThreadSnapshot` 自动得到新字段；不新增 `ThreadDetail` 字段 | 通过 | 测试 `:950` 断言 `snapshot.detail` 无 `usageBreakdown`；`backend.ts:126-151` 仅扩展 `ContextUsageSnapshot` `[源码确认+亲自验证]` |
| P10 | reducer `provider-turn.updated` 对称保留旧 `tokenUsage` 与 `turnTokenUsage`，并重算 breakdown | 通过 | `:1068-1082`；测试 `:1253`（running→completed 仅 `turnTokenUsage`→显式 null→同轮更新→新一轮）；`provider-thread.updated` 切换 active 重算由探针确认（pt-1→pt-2 latest/session 均切换），但新测试块未显式覆盖 `[亲自验证+源码确认]` |

## 2. UI `formatContextUsage`（claim → verdict → evidence）

- 探针实跑 `[亲自验证]`（与测试 `tests/sidebar-model.test.ts:812-1229` 一致）：
  - `15119/189` → `提示缓存命中率 1.25%（最近一次响应 189 / 15,119 输入 tokens）`；`18411/18391` → `99.89%`；`16870/16640` → `98.64%`；`33645/20992` → `62.39%`；`33530/18580` → `55.41%`；`32047/11257` → `35.13%`；`5000/20000` → `25.00%`；`2/3` → `66.67%`；`cached=0` → `0.00%`；`cached=input` → `100.00%`。
  - 累计行：`本轮累计：输入 33,645（提示缓存 20,992，命中率 62.39%） · 输出 48`；`会话累计 2 轮：输入 33,530（提示缓存 18,580，命中率 55.41%） · 输出 17`；`reasoning=0` 省略、`18` 显示 ` · 思考 18`；`partial` → 无命中率 + ` · 状态 部分上报`；`unavailable` → `状态 未上报`；未知串原样 `状态 degraded`。
  - 守卫：`input=0`、`cached>input`、负 cached 均不出命中率行（既有 `输入 100（缓存 150）` 等原值行不变）；`turns<=0`/缺失/无数值不显示会话行；`latestTurn:{}` 不显示本轮行；`shortLabel`/`percent` 不变（`2%/2`、`15127`、`4096`）；`unknown`（含带 breakdown）返回 `—` + `当前会话暂无上下文窗口用量数据`；CLI 模式 `supportsContextUsage:false` 走视图分支，不调用 formatter（`ObsidianT3CodeView.ts:2610-2616`，`backend.ts:39`，`cli-backend.ts:195`）。
- 顺序：既有 3 行 → 命中率行 → 本轮累计 → 会话累计（`sidebar-model.ts:220-247`）；reasoning 放 ` · 思考`（与 plan:29 一致，报告 67 示例为 `输出（思考）`，实现取 plan 形式）；会话行无状态段。`[源码确认+亲自验证]`
- 探针 F（F3）：`contextTransfers[].sourceTokenUsage` 带 `inputTokens/cachedInputTokens` 时，快照 `source:'providerTurn'`（`protocol-v2.ts:473`，本轮前既有），UI 输出 `提示缓存命中率 25.00%（最近一次响应 50 / 200 输入 tokens）`——对 transfer 来源标注“最近一次响应”语义存疑（报告 67 待验证 1、报告 70 待验证 2）。`[亲自验证]`
- 探针 partial：顶层 `tokenUsage` 行仍显示最近响应 `35.13%`，同时本轮累计行省略命中率并标 `部分上报`；二者作用域不同，但 README/CHANGELOG 未说明“顶层命中率来自最近响应、不受 turn 状态门控”。`[亲自验证]`

## 3. 文档 claims vs 行为

- `README.md:184` / `README.zh-CN.md:184`：与行为一致（“when available/数据可用时”、公式 `cachedInputTokens/inputTokens`、缓存含于输入、主 Agent 本轮累计与会话累计）；细微：未说明非 complete 不显示命中率/旧非 complete 轮不计入且不标注；英文 “main agent's” 仅修饰本轮累计，会话累计同为主 Agent 口径但未限定（F4）。`[源码确认+文档描述]`
- `CHANGELOG.md:13`：位于 `[Unreleased]` → `### Added` 末条，`(RPC mode)` 与 CLI 行为一致；“non-complete excluded / show status on current-turn line” 准确（仅最新被选中轮显示状态）；“across completed turns” 略去“缺失状态也计入”（旧/畸形服务端才出现）与“被跳过的旧非 complete 轮无提示”（报告 68:26 曾建议 skipped 计数）。`[源码确认+亲自验证]`
- 结构：两版 README 均 **289 行、26 标题、4 代码块（8 围栏行）、Configuration/配置 10 行、Troubleshooting/常见问题 8 行、0 处 “KV”**；`tests/onboarding-surface.test.ts` 35 用例通过。`[亲自验证]`
- **plan 漂移**：plan:24 写复用 `num`（实现新增 `nonNegNum`）、未含 `hasSubagents`；plan:28-30 文案为 `提示缓存命中 …`/`本轮累计 输入 …`/`会话累计 N 轮 输入 …`，实现为 `提示缓存命中率 …（最近一次响应 …）`/`本轮累计：…`/`会话累计 N 轮：…` 并中文化状态（采纳报告 67 建议）；plan:24 session 过滤与 fallback 行为不符（F1）。报告 79:52 已提示 `num` 措辞。`[源码确认+文档描述]`
- **过期记录（待记录阶段更新）**：`docs/autonomous-dev/RESEARCH.md:118`（“`src/` 零引用 `turnTokenUsage`；UI …无缓存命中率/整轮累计”）、`DECISIONS.md:60`（“`src/t3/protocol-v2.ts` 不解析 `turnTokenUsage`”）、`STATE.md:60`（BL-066 仍列待办）、`EVALUATION.md:228`（第 7 轮后续候选）——报告 70:91 已列出，本次确认仍未更新。`[亲自验证]`

## 4. 门禁与数字核对（PowerShell 7，2026-12-20）

| 指标 | 声称 | 实测 | 判定 |
| --- | --- | --- | --- |
| 定向测试 | — | 4 文件 69 通过（protocol 24、sidebar-model 27、rpc-backend 13、session-snapshot 5） | 通过 `[亲自验证]` |
| 全量测试 | 40 文件 / 506（protocol 24、model 27） | 40 / 506 通过；较基线 492 +14（protocol +9、model +5） | 通过 `[亲自验证]` |
| 覆盖率 All files | 87.66 / 80.98 / 90.37 / 87.66 | 干净单跑：**87.66 / 80.99 / 90.37 / 87.66**（exit 0）；`sidebar-model.ts` 100/97.73/100/100、`protocol-v2.ts` 95.47/79.02/94.87/95.47；报告 76 两次为 87.68/81.00/90.37/87.68 | 各指标与声称差 ≤0.02 pp（Branch 差 0.01 pp），属 v8 既有抖动（报告 72 基线 80.60–80.62）；建议记录阶段以最终 QA 实跑为准 `[亲自验证]` |
| `typecheck` / `lint` / `lint:obsidian` | 通过 / 0 / 0 errors 1 warning | exit 0 / 0 errors 0 warnings / 0 errors 1 既有 warning（`src/settings-tab.ts:6:14`） | 通过 `[亲自验证]` |
| `build` + `verify-bundle` | OK | exit 0；两次构建 `main.js` 均 **287,396 B**、SHA-256 `E5016D64…B427AC` 一致 | 通过 `[亲自验证]` |
| `main.js` / 余量 | 287,396 B / 7,516 B（2.55%） | 287,396 B；294,912−287,396=**7,516 B（2.5486%→2.55%）**；较基线 284,743 **+2,653 B** | 通过（超 plan ~1–2 KB 预期，但在报告 72 的 1.5–2.7 KB 内）`[亲自验证]` |
| `styles.css` | 54,329 B | 54,329 B，未修改 | 通过 `[亲自验证]` |
| 改动范围 | 仅 3 个 `src/` 文件 | `git status`：`backend.ts`/`protocol-v2.ts`/`sidebar-model.ts` + 2 测试 + README×2 + CHANGELOG；无 view/CSS/依赖改动 | 通过 `[亲自验证]` |

- 过程观察：共享 `coverage/` 与并行子 Agent 冲突——两次并发/相邻运行分别报 `ENOENT coverage/.tmp/coverage-39.json`（exit 1）与部分合并（All files 44.59/80.46/87.4/44.59，exit 1，`sidebar-model.ts` 重复行）；干净单跑 exit 0。记录阶段必须用单次串行运行取数。`[亲自验证]`

## 5. 发现与建议修复（无阻塞项；按严重度）

- **F1（中，需裁决）fallback session 跨 thread 求和**：实现 `:464` 在 active 无命中时 `filterPtId=undefined`，探针 A 把 `pt-A`+`pt-B` 相加；与 plan:24、报告 66:61/97 矛盾，测试 `:974` 固化该行为。修复二选一：按 plan/报告 66 严格用 `activePtId`（fallback 仅 `latestTurn`）；或按报告 73 用选中 turn 的 `providerThreadId`；若坚持全量，更新 plan/报告并记录风险（fork/重试线程可能重复累计）。
- **F2（低–中）状态/字段校验**：`str(rec.usageStatus)` 把 `''`/数字归一为缺失 → 计入 session（探针 B），与报告 66:59 不符；`usageScope` 未限 main_agent（探针 G，报告 68:24/73:47）；complete 轮缺 input/output 仍计 `turns`（探针 E）；重复 `id` 未去重（探针 D，报告 66:62 [推测]）。上游 schema 要求合法枚举与 complete 必带 input/output，真实数据风险低；建议在 `parseTurnTokenUsage` 前按原始值判定资格并补测试。
- **F3（低）transfer 快照作用域词**：`contextTransfers` 快照 `source:'providerTurn'`（既有）→ 新 UI 标“最近一次响应”（探针 F）。建议区分 transfer 来源或 UI 仅在 `usageBreakdown` 存在时加范围词，并在测试/README 说明。
- **F4（低）hasSubagents 未展示**：已解析并 OR 到 `session.hasSubagents`，但 UI/README/CHANGELOG 未在主 Agent 口径上限定；真实样本均 false（报告 68:23 建议 true 时标“仅主 Agent（未含子 Agent）”）。
- **F5（低）测试缺口**：无 `hasSubagents:true`、`provider-thread.updated` 切换 active 后 breakdown 重过滤、latestTurn 时间戳并列、非法 `usageStatus` 用例；探针已确认前两项行为正确。
- **F6（文档）**：同步 plan:24/28-30（或注明最终文案以报告 67/实现为准）；记录阶段更新 `RESEARCH.md:118`、`DECISIONS.md:60`、`STATE.md`、`EVALUATION.md` 并考虑 CHANGELOG “across completed turns”/跳过轮说明；报告 67/70 围栏尾空格可按报告 79 顺手清理。TDD 先红后绿无法从工作区状态复核（无中间提交），记为验证缺口。
- 包体提示：余量 2.55% 已跌破 3%，BL-013 软预警仍未落地（报告 72:62/81、76:5）；本轮无新增依赖、无 view/CSS 改动，符合收紧要求。

## 关键要点

- 协议/UI/测试/门禁主体全部复核通过：40 文件/506 用例、87.66/80.99/90.37/87.66（报告 76 为 87.68/81.00/90.37/87.68，均在声称 87.66/80.98/90.37/87.66 的 ±0.02 pp 抖动内）、`main.js` 287,396 B（+2,653 B，余量 7,516 B/2.55%）、`styles.css` 54,329 B、typecheck/lint/lint:obsidian 0 错、build 确定性一致。
- 探针确认 UI 精确文案与守卫：1.25/99.89/98.64/62.39/55.41/35.13%、partial 无命中率+`部分上报`、unavailable `未上报`、reasoning=0 省略、unknown/shortLabel/percent 不变；reducer 对称保留 `turnTokenUsage`、`provider-thread.updated` 重算正确。
- 最重要不一致是 **F1 fallback session 跨 thread 全量求和**（与 plan:24/报告 66 相反且被测试固化）；其次 F2 非法 `usageStatus`/`usageScope` 校验、F3 transfer 标“最近一次响应”。
- 文档主体（README L184 英中、CHANGELOG L13、README 结构）准确；plan 文案滞后；`RESEARCH.md:118`、`DECISIONS.md:60`、`STATE.md:60`、`EVALUATION.md:228` 仍过期，记录阶段需更新。
- 共享 `coverage/` 并发运行会互相破坏（ENOENT/部分报告）；记录阶段须单次串行跑覆盖率。

## 候选 Backlog（U/I/E/F/D/M/R，1–5；Priority = U×I×E×F/(D+M+R)）

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-066-FU1 | 记录同步：更新 RESEARCH:118 / DECISIONS:60 / STATE / EVALUATION 第 9 轮快照，并对齐 plan:24/28-30 与 CHANGELOG 细节 | 3 | 2 | 0.95 | 5 | 1 | 1 | 1 | **9.50** | 过期记录会误导后续轮次重复评估 BL-066，纯文档低成本 |
| BL-066-FU2 | 裁决 fallback session 语义（严格 active / 选中 turn 线程 / 全量）并同步代码、测试、plan | 3 | 3 | 0.9 | 4 | 1 | 1 | 1 | **10.80** | 当前实现与 plan/报告 66 相反，跨 thread 累计可能重复计数 |
| BL-066-FU3 | 协议硬化：原始值判定 `usageStatus` 资格、`usageScope` 门控、complete 需 input/output、id 去重、models trim；补 hasSubagents:true / provider-thread 切换 / 平局测试 | 3 | 3 | 0.85 | 4 | 2 | 1 | 1 | **7.65** | 真实 schema 风险低但属审计明确的防御缺口，改动集中 |
| BL-066-FU4 | hasSubagents=true 时 UI/文档标注“仅主 Agent（未含子 Agent）” | 2 | 2 | 0.8 | 4 | 1 | 1 | 1 | **4.27** | 已解析 flag，仅缺文案；避免把部分和当全会话总量 |
| BL-066-FU5 | transfer 来源作用域修正：区分 `contextTransfers` 与 `providerTurn`，避免对 transfer 显示“最近一次响应” | 2 | 2 | 0.85 | 4 | 2 | 1 | 1 | **3.40** | 探针已复现，涉及既有 source 标签与测试，收益中低 |

## 待验证问题

1. F1 的最终产品口径：active 线程无用量时，会话累计应显示为空、跟随被选中 turn 的线程，还是跨线程全量？需主循环/用户裁决后同步 plan、报告与测试。
2. 真实 provider 是否存在 `usageStatus` 缺失/非法、`usageScope` 非 `main_agent`、complete 缺 input/output、重复 turn id 的载荷（当前 3 个 minimax run 均完整 main_agent）？需跨 provider 样本。
3. `contextTransfers.sourceTokenUsage` 是否等同“最近一次响应”？若不等同，UI 是否应仅对 providerTurn 分支加范围词（需在快照上保留来源标记或按 breakdown 判断）？
4. `hasSubagents:true` / `otherUsage` / `localCommand:true` 真实样本下的会话累计口径与文案（报告 68/73 未实测）。
5. 共享 `coverage/` 并发冲突是否需在记录/QA 流程中固定“单次串行运行”，或为覆盖率输出使用独立临时目录（不改产品配置前提下）。

---

## 复审（第二次修复后，2026-12-20 21:20）— 结论：PASS（无阻塞；3 处细微措辞 + 1 处数字待更新）

- 触发：第二次修复后工作区（仍未提交）。核查时 `src/t3/protocol-v2.ts`（1144 行）与 `src/ui/sidebar-model.ts`（645 行）于 21:18:31–32 再次改动（见 R-A/R-D），以下均以 21:18 后工作区为准。
- 方法：重读源码/测试/`README.md:184`/`README.zh-CN.md:184`/`CHANGELOG.md:13`/`plan:51-69`；esbuild 内存探针；PowerShell 7 门禁（`Set-Location 'E:\Projects\T3-Codian'`）。

### 逐条核对（陈述 → 判定 → 证据）

| # | 陈述 | 判定 | 证据 |
| --- | --- | --- | --- |
| R1 | `unavailable` 恒显示 `本轮累计：未上报`（仅状态/带数值均如此） | 通过 | `sidebar-model.ts:316`；`sidebar-model.test.ts:1107-1135`；探针：仅状态 `{usageStatus:'unavailable'}` 与带数值均输出 `本轮累计：未上报` |
| R2 | `partial` → `本轮累计（部分上报）：…` 无内联命中率；无数值省略整行 | 通过 | `sidebar-model.ts:320-322`；测试 `:1090-1105,1228-1233`；探针仅状态 partial 不产生本轮行 |
| R3 | 未知状态 → `本轮累计（未知状态）：…` 无命中率且不泄原始枚举；`''`/数字→`unknown` | 通过 | `protocol-v2.ts:369-399`；`sidebar-model.ts:323`；测试 `protocol-v2.test.ts:1201-1220`、`sidebar-model.test.ts:1137-1160`；探针 `'degraded'`/`''`/`42`/`'COMPLETE'` 均显示未知状态且不含原串；仅状态 `''`/数字/空白不产生 latestTurn |
| R4 | `' complete '` trim 显示并计入 session；session 仅 missing/null 或 trim 后 complete 且至少 1 数值 | 通过 | `protocol-v2.ts:401-404`；测试 `:1237-1255`；探针：`' complete '` 计入；`'COMPLETE'`/`''`/`42`/`partial` 排除 |
| R5 | fallback session 跟随被选中 turn 的 `providerThreadId`（再回退 active）；按非空 id 去重（后写胜） | 通过 | `protocol-v2.ts:480-488,410-418`；测试 `:972-1100,1592-1620`；探针：跨线程 fallback 仅 `pt-A`（400/2 轮）；跨线程同 id 不再抑制有效线程（21:18 修正），同线程重复取末条（300/1 轮） |
| R6 | `source:'contextTransfer'`；「最近一次响应 」仅 providerTurn；transfer 无 breakdown | 通过 | `backend.ts:148`、`protocol-v2.ts:494`、`sidebar-model.ts:274`；测试 `protocol-v2.test.ts:1338-1350`、`sidebar-model.test.ts:904-915`；探针 transfer 输出 `提示缓存命中率 25.00%（50 / 200 输入 tokens）` |
| R7 | `hasSubagents` 从类型与求和移除 | 通过 | `backend.ts:126-137`；`grep hasSubagents src/` 0 匹配；`sumSessionTurnUsage:429` 仅 `{...totals, turns}` |
| R8 | UI 既有行 `输入 X（提示缓存 Y）`/`输出 O（思考 R）`；命中率行；本轮行 `输出 O（思考 R）`（reasoning>0）；会话首轮去重 | 通过 | `sidebar-model.ts:220-249,268-338`；测试 `sidebar-model.test.ts:831-1308`；探针：complete/missing 同值 turns=1 隐藏会话行，partial 同值保留，不同值/turns=2/思考差保留，缺 output → `本轮累计：输入 100 · 思考 5` |
| R9 | README EN/ZH L184 与 CHANGELOG L13 同步最终文案 | 通过（细微见 R-B） | 三处文件逐句核对；结构 289/289 行、26 标题、4 代码块、10/8 表行、0 "KV"；`onboarding-surface` 35 用例通过 |
| R10 | plan「最终实现契约」 | 通过（细微见 R-C） | `plan:51-69`；测试计数 28（15+13）/27/13 核对一致 |

### 数字复核（PowerShell 7）
- 定向 4 套件 73 通过（protocol 28、sidebar-model 27、rpc-backend 13、session-snapshot 5）。
- `test:coverage`：EXIT=0，40 文件 / 510 用例；**87.71 / 81.12 / 90.45 / 87.71**（与声称一致）；`protocol-v2.ts` 95.56/79.93/95.12/95.56，`sidebar-model.ts` 100/97.25/100/100。
- `typecheck` 0、`lint` 0、`lint:obsidian` 0 errors / 1 既有 warning（`src/settings-tab.ts:6:14`）。
- `build` + `verify-bundle`：exit 0，但 **`main.js` 实测 288,117 B**（两次构建一致，SHA-256 `3A850022…D9A8`），非声称的 288,108 B；余量 **6,795 B（2.30%）**，较基线 284,743 B +3,374 B；`styles.css` 54,329 B 未变。`main.js` 21:16 旧产物为 288,108 B，源码 21:18:31–32 改动后为 288,117 B。

### 复审发现（均非阻塞）
- **R-A（数字）**：`main.js` 应为 288,117 B（余量 6,795 B / 2.30%），不是 288,108 B；记录阶段更新 STATE/EVALUATION/日志与包体报告 76。
- **R-B（README 细微）**：① README 称会话累计 “across completed turns/按已完成轮次汇总”，未写 CHANGELOG 已写的 “complete or missing”；② README 称 partial/无法识别“在本轮累计行标注…”，未写 CHANGELOG 已写的“无数值时整行省略”（仅 `unavailable` 恒显示 `未上报`）；③ “gauge/`已用` describe the latest response's context window” 对 providerThread/contextTransfer/compaction 回退快照不精确（宜称当前上下文窗口快照）。各加 1 个限定词即可。
- **R-C（plan 细微）**：`plan:68` 将“首轮会话行去重”列入 README+CHANGELOG 同步项，但 README 未提去重（仅 CHANGELOG 有）；`plan:57` 未提空白串 `'   '` 也映射 `'unknown'`；`plan:59` 去重是“先线程过滤、再范围内按非空 id 去重”，末条不合格时该 id 整体不计（探针）。
- **R-D（测试缺口）**：21:18 去重顺序修正（跨线程同 id）与首轮判定 `usageStatus:''` 分支无专门用例（`protocol-v2.test.ts:1592` 仅同线程重复），仅探针验证；建议各补 1 条。
- **R-E（环境）**：Git Bash 启动 node 时 cwd 为小写 `e:\…`，vitest v8 coverage 会把每个文件重复计为“已覆盖 + 0%”并 exit 1；PowerShell（`E:\…`）正常。记录/QA 必须用 PowerShell 串行运行。

## 最终确认（第三次修订后，2026-12-20 21:28）— PASS

- 仅核对变更行：`README.md:184`、`README.zh-CN.md:184`、`CHANGELOG.md:13`、`plan:51-70` 与新增测试均与当前代码/行为一致（`src/` 未变，mtime 仍为 21:03/21:18）。`main.js` 288,117 B / SHA-256 `3A850022…D9A8` / verify-bundle OK；PowerShell 串行 `test:coverage` EXIT=0，40 文件 / 511 用例，87.71 / 81.12 / 90.45 / 87.71；定向 74 通过（protocol 29、sidebar-model 27、rpc-backend 13、session 5）；README 结构 289/289 行、26 标题、4 代码块、10/8 表行、0 "KV"。
- 唯一可选微调（非阻塞）：`README.zh-CN.md:184` “仅一轮且与最新轮相同时隐藏该行”未写“最新轮为完成/缺失状态”这一前提（最新轮为 partial/unavailable/未知状态且数值相同时会话行保留；EN/CHANGELOG/plan 已写明）。
