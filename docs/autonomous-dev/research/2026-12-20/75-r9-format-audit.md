# 75 — R9 用量数值与格式化语义独立审计（`formatContextUsage` / `protocol-v2` 解析）

- 日期：2026-12-20 ｜ 分支 `feat/autonomous-dev` ｜ HEAD `acff248` + 未提交 R9 工作区改动（8 文件 +1163/−12）｜ 角色 `r9-format-checker`（只读；仅写本报告）
- 证据等级：`[亲自验证]`=本机命令/Node 探针；`[源码确认]`=仓库文件行号；`[文档描述]`=计划/README/报告 37/66/67/73；`[推测]`=推断
- 方法：直接读源码与测试；用 `node --experimental-strip-types` 直接导入 `src/ui/sidebar-model.ts` 探测格式边界；把 `src/t3/protocol-v2.ts` 用仓库内 esbuild 打包到系统临时目录后探测解析边界（未改任何仓库文件）；BigInt 精确有理数舍入对照 JS `toFixed(2)`。
- 测试基线：`npx vitest run tests/sidebar-model.test.ts tests/protocol-v2.test.ts` → **51 passed**；`npx vitest run tests/sidebar-view.test.ts tests/rpc-backend.test.ts` → **64 passed** `[亲自验证]`（未跑 typecheck/lint/build，由其他 Agent 负责）。

## 1. 命中率重算表（精确舍入 vs JS `toFixed(2)`）

精确值按 BigInt 半值进位（四舍五入）到 2 位；实现公式见 `src/ui/sidebar-model.ts:263,273`。

| cached / input | 精确 %（raw） | JS `(c/i*100).toFixed(2)` | 代码/测试期望与位置 | 结论 |
| --- | --- | --- | --- | --- |
| 189 / 15,119 | 1.250082… → 1.25 | 1.25 | 1.25%（`tests/sidebar-model.test.ts:828-842`） | 一致 |
| 18,391 / 18,411 | 99.891369… → 99.89 | 99.89 | 99.89%（`:844-863,:904-942`） | 一致 |
| 16,640 / 16,870 | 98.636633… → 98.64 | 98.64 | 98.64%（`:865-879,:944-981`） | 一致 |
| 20,992 / 33,645 | 62.392628… → 62.39 | 62.39 | 62.39%（`:978`） | 一致 |
| 18,580 / 33,530 | 55.413062… → 55.41 | 55.41 | 55.41%（`:940`） | 一致 |
| 5,000 / 20,000 | 25 → 25.00 | 25.00 | 25.00%（`:388-408,:882`） | 一致 |
| 11,257 / 32,047 | 35.126532… → 35.13 | 35.13 | 35.13%（`:1010-1025`） | 一致 |
| 2 / 3 | 66.666… → 66.67 | 66.67 | 66.67%（`:884`） | 一致 |
| 1 / 3 | 33.333… → 33.33 | 33.33 | 无测试（报告 67:92 列出） | 测试缺 |
| 0 / 1,000 | 0 → 0.00 | 0.00 | 0.00%（`:883`） | 一致 |
| 200,000 / 200,000 | 100 → 100.00 | 100.00 | 100.00%（`:885`） | 一致 |
| 1 / 1,000,000 | 0.0001 → 0.00 | 0.00 | 无测试 | 非零缓存显示 0.00%（两位小数固有） |
| 3 / 20,000 | 0.015 → **0.02** | **0.01** | 无测试 | 半值被向下舍入 |
| 201 / 20,000 | 1.005 → **1.01** | **1.00** | 无测试 | 半值被向下舍入 |
| 12 / 16,000 | 0.075 → **0.08** | **0.07** | 无测试 | 半值被向下舍入 |

- 半值偏差统计（逐 `cached` 全量比对）`[亲自验证]`：`input=20,000` 有 4,822/20,001 个值不一致（奇数 cached 几乎一半向下）；`16,000/32,000/64,000/128,000` 各 817 个；`40,000/100,000/200,000` 各 4,822 个；`10,000/50,000/950,000` 为 0；均匀随机 token 对 0/300,000。即只影响“整输入 + 精确半值”组合（20k/40k/100k/200k 上下文很常见），误差 0.01 个百分点。
- 结论：实现字面符合计划公式 `(cached/input*100).toFixed(2)`（`docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md:28`），探针数据与测试全部一致；但计划 `:34` 的“四舍五入两位”在精确半值上不等于 JS `toFixed` 语义，测试未覆盖半值。`[亲自验证]` + `[文档描述]`

## 2. 格式化语义核对（UI）

- **数字本地化**：新行全部用 `toLocaleString('en-US')`（`sidebar-model.ts:225,230,243,274,297,300,303,306`），与既有 `已用/输入/输出` 行（`:221,225,230`）一致；`shortLabel` 仍不加分隔符（`:219`，既有测试 `:413` 期望 `'4096'`），按计划未改。`[源码确认]`
- **分隔符与标点**：` · `（前后空格）与既有额度/模型行（`:333,343,348,353,359`）一致；括号/逗号/冒号用全角 `（），：`，与既有 `输入 …（缓存 …）` 一致；命中率行内 `cached / input 输入 tokens` 与 `已用 used / max tokens` 空格风格一致。无 `·`/`，` 混用问题。`[源码确认]`
- **命中率显示条件**：`input > 0`、`cached <= input`、两者均有限非负才显示（`:260,:268-269`）；`input=0`、`cached>input`、负数、NaN/Infinity 均省略命中率（`tests/sidebar-model.test.ts:1090-1110,1130-1135`）。注意顶层 `输入 X（缓存 Y）` 行仍原样显示原始值（含负值，既有行为，`:223-227`；测试 `:1105-1110`）。`[源码确认]` + `[亲自验证]`
- **非 complete 状态**：`complete = !usageStatus || usageStatus === 'complete'`（`:291`），`partial/unavailable/其它` 时 `allowRatio=false`，只显示绝对值并追加 `状态 部分上报/未上报/原样`（`:277-281,:296-297,:308-310`）；测试覆盖 `partial/unavailable/degraded`（`:1039-1088`）。`session` 行由解析层保证只含 complete/缺省状态，UI 不传状态。空字符串状态被 `str()` 视为缺省 → 按 complete 处理（探针 + 测试 `:1120-1134`）。`[源码确认]` + `[亲自验证]`
- **思考为 0**：breakdown 仅在 `reasoningTokens > 0` 时追加 ` · 思考 N`（`:305-307`；测试 `:1027-1037`）；顶层既有行仍显示 `输出 9（思考 0）`（`:228-232`；测试 `:844-863`），新旧行口径不一致但属计划保留的既有行为。`[源码确认]`
- **会话轮数**：解析层 `turns` 为计入的 complete/缺省状态 turn 数（`protocol-v2.ts:407-410`，恒为整数）；UI 要求有限、`>=0` 且 `>0`（`sidebar-model.ts:241`），并用 locale 格式化（`:243`，探针 `turns:1000` → `1,000 轮`）。UI 不要求整数：直接构造 `turns:1.5` 会显示 `会话累计 1.5 轮`（解析器不会产生）。`[源码确认]` + `[亲自验证]`
- **仪表不变**：`shortLabel`/`percent` 计算未动（`:218-219,248`）；视图仅用这两个字段画弧（`src/ui/ObsidianT3CodeView.ts:4680-4702`），弹层把 `detailLines` 逐行纯文本渲染（`:2618-2622`）；测试 `:1200-1228` 锁定。`[源码确认]`
- **`hasSubagents`**：解析层保留 `latestTurn.hasSubagents`（含 false），`session.hasSubagents` 为纳入轮次 OR（`protocol-v2.ts:387,406,410`；探针验证）；UI 完全不读取，README/CHANGELOG 也未声称展示，无直接矛盾。但 `turnTokenUsage` 仅 main-agent 口径、`otherUsage` 不加总（报告 37:76、73:51），而英文 README `:184` 只把“current-turn”限定为 main agent，`session total` 未限定；中文 README `:184` 用“主 Agent 的本轮累计与会话累计”较准确；CHANGELOG `:13` 同英文问题。`[源码确认]` + `[文档描述]`

## 3. 解析校验与边界探针

| 场景 | 实测/源码结果 | 证据 |
| --- | --- | --- |
| `nonNegNum` 输入校验 | NaN、±Infinity、−1、`'50'`、`true`、`null` 均被忽略；`-0` 视为 `0`；**小数 1.5 被接受**（上游为 NonNegativeInt） | `protocol-v2.ts:35-37`；测试 `:1136-1188`；探针 `[亲自验证]` |
| 缺字段求和（A: input100/cached50；B: input200/output5） | `session {input:300,cached:50,output:5,turns:2}`；缺失字段不落键、不伪造 0；求和时实际按 0 贡献 | 探针 `[亲自验证]`；报告 73:45 |
| 会话 `cached > input` | 原值保留（input200/cached250）；UI 省略命中率、仍显示 `提示缓存 250` | 探针 + `sidebar-model.ts:260`；UI 测试仅覆盖 `latestTurn`（`:1130-1135`） |
| 缺失 `outputTokens` / 仅 `inputTokens` | 对应段省略，不报错（`输入 1,000`） | 测试 `:1137-1146` |
| `latestTurn` 无 `turnTokenUsage`、旧轮有 | 只产出 `{session}`（不虚构 latest 行）；UI 正常显示会话行 | 探针 `[亲自验证]`；**解析测试缺此用例**（现有 `:1117-1118` 是反向：有 latest、无 session） |
| `turns=0` / 空 breakdown / 无有效 `turnTokenUsage` | 无 session 行 / 无附加行 / 不添加 `usageBreakdown` 键 | 测试 `sidebar-model.test.ts:1169-1190`、`protocol-v2.test.ts:1190-1214` |
| 非 complete 状态 | latest 保留 `partial/unavailable/degraded/'  '`；session 排除任何已定义且非 `complete` 的状态；`''` 视为缺省并计入 session；`'  '` 在 UI 显示为空白 `状态   ` | 测试 `:1062-1134`；探针 `[亲自验证]` |
| `models` 过滤 | 保留非空字符串，过滤 `42`/`''`；**未 trim**，`['   ']` 被保留（上游 TrimmedNonEmptyString） | `protocol-v2.ts:383-386`；报告 73:47；探针 `[亲自验证]` |
| 重复 `id` | 不去重：两条同 id 各计一次（session input 翻倍、`turns=2`） | 探针 `[亲自验证]`；报告 66:62/73:49 建议去重 |
| `localCommand`/`usageScope` | 不读取、不过滤，照常计入 latest/session | `protocol-v2.ts:369-389`；报告 73:51；探针 `[亲自验证]` |
| `usageStatus:'complete'` 但缺 input/output | 仅 `reasoningTokens` 或仅 `cacheCreationTokens` 的 turn 仍计入 `turns`；后者 UI 不渲染任何行（`hasNumericField` 不含 `cacheCreationTokens`，`:288-289`） | 探针 `[亲自验证]`；报告 73:49 |
| `hasSubagents` OR | 任一纳入轮为 true → `session.hasSubagents:true`；latest 保留自身值；partial 轮不参与 OR | 探针 `[亲自验证]`；无对应单测 |
| active 线程无 `tokenUsage` 回退 | `filterPtId = activeEntry ? activePtId : undefined` → session **不过滤**，混加多个 provider thread（pt-1+pt-2 → input300/turns2） | `protocol-v2.ts:461-466`；测试 `:1012-1039` 锁定；与计划 `:24` 字面及报告 66:61 建议不一致 |
| `providerThreadId` 缺失的 turn | active 过滤放行（宽松），计入 session | `protocol-v2.ts:398`；报告 66:11/73:48 |
| 求和溢出 | 两个 `1e308` input 相加为 `Infinity`（JSON 序列化为 `null`），UI 用 `isNonNegativeFinite` 静默跳过该字段 | 探针 `[亲自验证]` |
| `contextTransfers` 回退 | 不附 `usageBreakdown`（符合测试 `:1216-1251`）；但 `source` 仍为 `'providerTurn'`（`:473`），带 input/cached 时命中率行会加“最近一次响应” | 探针 `[亲自验证]`；报告 66:12/67:147/70:134 |
| reducer 保留 `turnTokenUsage` | 同 id 更新缺省/`null` 时保留旧值并重算；新 turn 累加 session | `protocol-v2.ts:1073-1077`；测试 `:1253-1373` |

## 4. 发现与文档不一致（无阻塞性数值错误）

1. **F1（中-低）`contextTransfers` 回退误标「最近一次响应」**：`formatPromptCacheHitLine` 仅凭 `usage.source === 'providerTurn'` 加范围词（`sidebar-model.ts:272`），而 transfer 回退也打 `source:'providerTurn'`（`protocol-v2.ts:469-476`）。实测：无 providerTurn 快照、仅 transfer `{inputTokens:50,cachedInputTokens:20}` 时输出 `提示缓存命中率 40.00%（最近一次响应 20 / 50 输入 tokens）`，实际并无选中的 providerTurn。`[亲自验证]` + `[源码确认]`；报告 67:147 待验证 1 已被证实。
2. **F2（低-中）回退时 session 跨 provider thread 求和**：active 线程无 `tokenUsage` 时 `filterPtId` 变 `undefined`（`protocol-v2.ts:464`），session 混加全部线程；测试 `:1012-1039` 将其固化。与计划 `:24`“跳过 providerThreadId 存在且不等于 active 的 turn”字面不符，也与报告 66:61 建议（始终按 active 过滤）不同；fork/切换线程后可能瞬时重复计入。`[亲自验证]` + `[源码确认]`
3. **F3（低）`toFixed(2)` 精确半值向下舍入**：见 §1；`20,000/40,000/100,000/200,000` 等整输入下影响可达 2.4%–24.1% 的 cached 值（0.01pp），随机非整输入几乎不触发；测试未覆盖半值（`1/3` 也未测）。`[亲自验证]`
4. **F4（低）口径与文案精度**：`hasSubagents`/`otherUsage` 表明 `turnTokenUsage` 仅 main-agent，英文 README `:184` 与 CHANGELOG `:13` 的 “session total” 未限定主 Agent（中文 README 已限定）；`会话累计 N 轮` 只计 complete/缺省状态轮，非最新 partial 轮被静默排除且不显示状态，CHANGELOG “show their status on the current-turn line” 仅当最新轮非 complete 时成立；`localCommand:true` 未排除。`[源码确认]` + `[文档描述]`
5. **F5（低）解析器卫生缺口**（报告 73 §3 已建议，未实现）：`models` 未 trim；session 未按 id 去重；`complete` 未要求 input/output；未校验 `usageScope`/`localCommand`；`usageStatus` 接受任意非空串（含纯空白）；数值接受小数；求和无溢出保护。真实上游 schema/样本下大多不可达，但 `localCommand`、重复 id 有真实扩展风险。`[亲自验证]`
6. **F6（信息）UI 边角**：`turns` 未要求整数；仅 `cacheCreationTokens` 的 breakdown 不渲染行但计入 `turns`；仅 cached + partial 时只显示 `本轮累计：状态 部分上报`；顶层 `思考 0` 与 breakdown 省略 0 不一致（既有行为）；`formatPromptCacheHitLine` 与 `formatPromptCacheHitPercent` 重复比率逻辑；`contextTransfers`/`providerThreads` 带 input/cached 时无范围词或误加范围词（见 F1）。`[亲自验证]`
7. **F7（信息）计划/报告 67 措辞漂移**：计划 `:28` 写「提示缓存命中」，实现/测试/README 为「提示缓存命中率」；计划 `:29-30` 无冒号，实现为 `本轮累计：` 并给 ` · ` 加空格；报告 67:80,122 把思考写成 `输出（思考 N）`，实现/计划/测试为 `输出 N · 思考 M`。实现与测试、README 内部一致，仅计划/报告文本过时。`[文档描述]` + `[源码确认]`

## 5. 对 T3-Codian 的启示

- 核心数值链路（探针数据 → 解析 → 格式化 → 测试）一致，六组实测命中率与两位小数全部复算通过，可作为 R9 可交付证据；`toFixed` 半值与 `contextTransfer` 范围词属可记录、可后置的边界。
- 涉及“多线程/子 Agent/本地命令”的累计口径，最好在类型注释或 UI 措辞中显式标注“仅主 Agent、仅已完成轮次”，避免把 main-agent 账本读成线程总账。
- 解析器对上游 schema 的信任度较高（不校验 complete 必填字段、不去重、不过滤 localCommand），适合在下一轮真实多 provider 样本前加固。

## 6. 候选任务与建议评分（Priority = U×I×E×F/(D+M+R)）

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-066-FU1 | 修正回退快照范围词：仅当存在选中 providerTurn（或区分 transfer source）才加「最近一次响应」+ 回归测试 | 2 | 2 | 0.85 | 4 | 1 | 1 | 1 | **4.53** | transfer 回退会把非最近响应误标为最近响应，已实测复现，改动小 |
| BL-066-FU2 | 会话累计口径对齐：决定 fallback 过滤策略（active/选中线程/全量并文档化）、英文 README/CHANGELOG 限定主 Agent 与已完成轮次、补混合线程/非最新 partial 用例 | 3 | 2 | 0.85 | 4 | 2 | 1 | 1 | **5.10** | 跨线程求和与口径措辞可能误读累计值，涉及产品决定但成本低 |
| BL-066-FU3 | 解析器卫生：`models.trim()`、session id 去重、`complete` 要求 input/output、`localCommand`/`usageScope` 处理、整数校验 | 2 | 2 | 0.85 | 3 | 2 | 1 | 1 | **2.55** | 真实样本未触发但 schema 存在，防未来 provider 漂移 |
| BL-066-FU4 | 命中率精确半值舍入（整数缩放/精确舍入）并补 `1/3`、`3/20000`、`201/20000`、`12/16000` 测试 | 2 | 1 | 0.9 | 3 | 1 | 1 | 1 | **1.80** | 整输入（20k/40k/100k/200k）下约 2%–24% cached 值差 0.01pp，显示层小修 |

## 关键要点

- 无阻塞性数值/格式错误：六组探针命中率（1.25/99.89/98.64/62.39/55.41/25.00）精确复算与 JS 输出、测试断言全部一致；`toLocaleString('en-US')`、` · `、全角括号/逗号与既有行一致。
- 命中率仅在 `input>0 && 0<=cached<=input` 且状态缺省/`complete` 时显示；`partial/unavailable/其它` 隐藏比率并标注状态；`reasoning=0` 在累计行省略（顶层仍显示 `思考 0`）；`turns>0` 才显示会话行；`shortLabel/percent` 与仪表未变。
- 解析校验 `nonNegNum` 正确拒绝 NaN/±Infinity/负数/字符串/布尔/null，缺失字段不落键、只在有值时累加；`usageBreakdown` 无有效值时省略，回退分支不附加。
- 主要发现：transfer 回退误标「最近一次响应」（F1，实测）；fallback session 跨线程混加（F2，测试固化）；`toFixed` 精确半值向下舍入（F3，20k 等整输入常见）；英文文档未把会话累计限定为主 Agent（F4）；解析器未 trim models/去重/过滤 localCommand（F5）。
- 已跑 115 个相关 Vitest 用例全绿；`1/3`、半值舍入、session-only breakdown、`hasSubagents` OR、session `cached>input`、transfer 范围词均无测试覆盖。

## 待验证问题

1. `contextTransfers[].sourceTokenUsage` 的真实 payload 是否含 `inputTokens/cachedInputTokens`，其语义是否等同“最近一次响应”（报告 67 Q1）；若不同，范围词应按选中 providerTurn/breakdown 而非 `source` 判定。
2. `localCommand:true`、`hasSubagents:true`、`usageScope` 非 main_agent（schema 外）在真实 provider（Claude Agent 等）中是否出现，是否应从 session 排除或标注“仅主 Agent”。
3. active 线程无 `tokenUsage` 时，session 应严格按 active 过滤、按选中 turn 的线程过滤，还是维持当前全量求和（计划 `:24` vs 测试 `:1012-1039`）。
4. 非最新 partial 轮被排除且无提示、`会话累计 N 轮` 是否改称“已完成 N 轮”，以及是否在弹层提示被排除轮次（报告 67 Q5）。
5. 产品是否要求严格四舍五入（影响 20k/40k/100k/200k 整输入）；若接受 JS `toFixed(2)` 语义，F3 可仅记录不改。
