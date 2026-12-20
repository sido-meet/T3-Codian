# 迭代 9 实施计划 — 用量 UI 显示提示缓存命中率与整轮/会话累计（BL-066）

- 日期：2026-12-20（第 1 天，迭代 9）
- 依据：迭代 7 实机评测（报告 37/40/41/44/49）证明 `providerTurns[].tokenUsage`（最后响应）与 `providerTurns[].turnTokenUsage`（整轮 main-agent 累计）均可用；当前 `src/` 零引用 `turnTokenUsage`，用量弹层只显示绝对值（已用/输入（缓存）/输出（思考）），无命中率、无整轮/会话累计。BL-066（Priority 14.40）。
- 选型说明：BL-006（Plan 模式入口，20.00）经本机只读探针确认 `thread.create interactionMode:'plan'` 与 `thread.interaction-mode.set` 被 T3 `0.1.18-nightly.20261219.6491` 接受（序列 371623–371625），但上游 plan 模式含 `proposed_plan`/`plan.updated`/`hasActionableProposedPlan` 计划卡协议（`orchestrationV2.ts`），完整实现远超原 20.00 假设；本轮先交付完整可验证的 BL-066，BL-006 另轮拆分。

## 目标与验收标准

1. **协议解析**（`src/t3/protocol-v2.ts` + `src/t3/backend.ts`）：
   - `ContextUsageSnapshot` 增加可选 `usageBreakdown?: TokenUsageBreakdown`：
     ```ts
     export interface TokenUsageTotals {
       inputTokens?: number;
       cachedInputTokens?: number;
       outputTokens?: number;
       reasoningTokens?: number;
       cacheCreationTokens?: number;
     }
     export interface TokenUsageBreakdown {
       latestTurn?: TokenUsageTotals & { usageStatus?: string; models?: string[] };
       session?: TokenUsageTotals & { turns?: number };
     }
     ```
   - `extractContextUsage(projectionRaw)` 在返回 providerTurn 快照时附加 `usageBreakdown`：`latestTurn` 取被选中 `providerTurn` 记录自身的 `turnTokenUsage`（字段：`inputTokens/cachedInputTokens/outputTokens/reasoningTokens/cacheCreationTokens/usageStatus/models`）；`session` 为同一 provider thread（遵循 active `providerThreadId` 过滤：跳过 `providerThreadId` 存在且不等于 active 的 turn）下所有含有效 `turnTokenUsage` 的 turn 求和（input/cached/output/reasoning/cacheCreation + `turns` 计数）。**仅统计 `turnTokenUsage`，不以 `tokenUsage` 回退**（避免混淆作用域；老服务端无该字段时自然省略）。只累加 `usageStatus` 缺失或为 `'complete'` 的 turn 进入 `session`；`latestTurn` 保留原状态供 UI 标注。无有效 `turnTokenUsage` 时不添加 `usageBreakdown`（保持既有对象形状/测试兼容）。
   - 数值校验：仅接受有限非负数（`num`）；`models` 仅字符串数组；忽略非法/缺失字段；不修改既有 `tokenUsage`/`contextUsage` 选择顺序。
   - `reduceThreadStreamItem` 的 `provider-turn.updated`/`provider-thread.updated` 与 `parseThreadSnapshot` 沿用 `extractContextUsage(acc.rawProjection)`，自动得到新字段；不新增 `ThreadDetail` 字段。
2. **UI 呈现**（`src/ui/sidebar-model.ts` `formatContextUsage` → 已有用量弹层 `detailLines`，无需改 `ObsidianT3CodeView.ts`）：
   - 若 `inputTokens > 0` 且 `cachedInputTokens` 为有限数，追加一行：`提示缓存命中 ${pct}%（${cached} / ${input} 输入 tokens）`，`pct=(cached/input*100).toFixed(2)`，数字用 `toLocaleString('en-US')`。仅当 `cached<=input` 等正常数值；输入 ≤0 不显示。
   - 若 `usageBreakdown.latestTurn` 有有效数值，追加：`本轮累计 输入 ${input}（提示缓存 ${cached}${ratio?`，命中 ${ratio}%`:''}）· 输出 ${output}${reasoning ? ` · 思考 ${reasoning}` : ''}${usageStatus && usageStatus!=='complete' ? ` · 状态 ${usageStatus}` : ''}`（缺字段时优雅省略对应段）。
   - 若 `usageBreakdown.session` 的 `turns>0` 且有数值，追加：`会话累计 ${turns} 轮 输入 ${input}（提示缓存 ${cached}${ratio?`，命中 ${ratio}%`:''}）· 输出 ${output}${reasoning ? ` · 思考 ${reasoning}` : ''}`。
   - 措辞用「提示缓存命中」（不写“KV cache 命中率”）；不改变 `shortLabel`/`percent` 与环形仪表；unknown 状态与既有输出不变。
3. **测试（TDD，先红后绿）**：
   - `tests/protocol-v2.test.ts`：`extractContextUsage`/`parseThreadSnapshot`/`reduceThreadStreamItem(provider-turn.updated)` 带 `tokenUsage` + `turnTokenUsage`（两轮）→ `usageBreakdown.latestTurn/session` 正确求和与 `turns=2`、过滤其他 providerThreadId、`usageStatus` 非 complete 的 turn 不计入 session、缺失/非法 turnTokenUsage 不产生 breakdown、老快照形状不变。
   - `tests/sidebar-model.test.ts`：`formatContextUsage` 命中率行（99.89%、1.25%、四舍五入两位）、本轮累计/会话累计行（含思考/状态/缺字段省略）、input=0 不显示命中率、无 breakdown 时仅命中率行/原行为不变、unknown 不变。
   - `tests/rpc-backend.test.ts` 等既有精确断言按需最小更新（仅当 fixture 含 turnTokenUsage）。
4. **文档**：README 英中「上下文窗口用量」相关描述（Configuration 前文或 Features/Usage 中现有句子）补充：用量弹层显示 provider 回报的提示缓存命中率、本轮累计与会话累计；不声称内部 KV cache；README 结构保持 289/289 行、26 标题、4 代码块、10/8 表行。CHANGELOG `[Unreleased]` Added 一条。EVALUATION/报告记录（如有必要）。
5. **门禁**：`npm run typecheck`、`lint`、`lint:obsidian`（0 errors / 1 既有 warning）、`test:coverage` 全过且覆盖率不低于 87.51/80.60/90.24/87.51、`build` + `verify-bundle`；`main.js` 必须 < 294,912 B（当前 284,743 B，余量 10,169 B / 3.45%；预期增量 ~1–2 KB），记录新字节数；`src/**` 仅允许 `src/t3/backend.ts`、`src/t3/protocol-v2.ts`、`src/ui/sidebar-model.ts`（如需最小 view 调整须先记录理由）。

## 约束

- 不新增依赖；不改 `main.js`/manifest/package；不读写真实 Vault；不发起真实模型调用（本轮无 live 需求；如需验证可用既有 `.autonomous-dev/eval/` 证据）。
- 措辞避免将 `cachedInputTokens` 说成内部 KV cache；`providerTurn.tokenUsage`（最后响应）与 `turnTokenUsage`（整轮累计）分列且不可相加/交叉相除。
- 并行文件所有权：`r9-impl-protocol` 仅改 `src/t3/backend.ts`、`src/t3/protocol-v2.ts`、`tests/protocol-v2.test.ts`（及必要的 `tests/rpc-backend.test.ts` 夹具）；`r9-impl-ui` 仅改 `src/ui/sidebar-model.ts`、`tests/sidebar-model.test.ts`；`r9-impl-docs` 仅改 `README.md`、`README.zh-CN.md`、`CHANGELOG.md`。实现顺序：protocol → ui。

## 20 子 Agent 波次

- Wave A（8 审计/研究，报告 66–73）：协议用量解析审计、用量 UI 格式审计、评测数据交叉核对（作用域/边界）、既有测试夹具影响、文档/i18n 措辞、测试覆盖设计、基线门禁与包体、真实快照字段路径复核。
- Wave B（3 实现/文档）：impl-protocol、impl-ui、impl-docs。
- Wave C（9 独立复核）：reviewer、qa、ux、a11y、bundle、docs、fact-check、release、regression（报告 74–80 及 Reviewer/UX/无障碍文字回报）。

## 最终实现契约（Wave C 复审修订后回写，2026-12-20）

> 以上「目标与验收标准」为初始设计；以下为复审修订后的实际契约，实现/测试/文档以此为准。

1. **协议层（`src/t3/backend.ts`、`src/t3/protocol-v2.ts`）**
   - `TokenUsageTotals`：`inputTokens/cachedInputTokens/outputTokens/reasoningTokens/cacheCreationTokens`（均为有限非负数，否则丢弃）；`TokenUsageBreakdown.latestTurn = TokenUsageTotals & { usageStatus?: string; models?: string[] }`，`session = TokenUsageTotals & { turns?: number }`；**不解析 `hasSubagents`**（未使用，避免死字段）。
   - `usageStatus`：`null/undefined` → 省略；非空字符串 → `trim()` 后保留；`''`/数字等非字符串 → `'unknown'`。
   - `parseTurnTokenUsage`：带数值的 turn 保留状态；**仅状态**的 `unavailable`/`partial`/未知串也保留为 `latestTurn`（无数值字段），仅状态且 `complete`/缺失/`unknown` 的对象丢弃。
   - `session` 汇总：原始 `usageStatus` 缺失/`null` 或 `trim()` 后为 `'complete'` 且含至少一个数值的 turn；先按 provider thread 过滤、再按非空 `turn.id` 去重（范围外轮次不占用 id；后写覆盖，最终保留最后一条）；provider thread 过滤跟随当前显示快照：`activeProviderThreadId` 有对应 turn 时用它，否则用回退选中 turn 的 `providerThreadId`（再回退 active）。
   - 选择顺序不变（`findLatestTurnEntry` 保持 `updatedAt` 最大、并列时数组靠后者胜、缺失/非法时间戳按 0）；`reduceThreadStreamItem` 在 `provider-turn.updated` 缺省 payload 时保留既有 `tokenUsage` 与 `turnTokenUsage`，`provider-thread.updated` 切换 active 线程后重算 breakdown。
   - `ContextUsageSnapshot.source` 增补 `'contextTransfer'`；仅 `providerTurn` 分支附加 `usageBreakdown`；无有效数据时不添加该字段。
2. **UI 层（`src/ui/sidebar-model.ts` `formatContextUsage`）**
   - 既有行保持：`已用 …`、`输入 X（提示缓存 Y）`、`输出 O（思考 R）`（统一使用「提示缓存」措辞，不再单独写裸「缓存」）。
   - 命中率独立行：`提示缓存命中率 Z%（[最近一次响应 ]C / I 输入 tokens）`，仅当 `input>0` 且 `0<=cached<=input`；范围词「最近一次响应 」仅 `source === 'providerTurn'`（`contextTransfer`/`providerThread` 不加）。
   - `本轮累计`：`complete`/缺失 → `本轮累计：输入 X（提示缓存 Y[，命中率 Z%]） · 输出 O（思考 R）`；`partial` → `本轮累计（部分上报）：…`（无内联命中率；无非负数值时省略整行）；`unavailable` → 恒显示 `本轮累计：未上报`（忽略可能同行的数值）；其他未知状态 → `本轮累计（未知状态）：…`（无内联命中率，原始枚举不外泄）；`reasoning` 仅在 `>0` 时显示「（思考 R）」；缺 output 时退化为 `思考 R` 片段。
   - `会话累计 N 轮：…`（允许内联命中率；仅 `turns>0` 且非「1 轮且最新轮状态为 `complete`/缺失、数值与最新轮相同」时显示，避免首轮重复行）。
   - 不改变 `shortLabel`/`percent` 与仪表。
3. **文档**：README 英中 L184 与 CHANGELOG `[Unreleased]` Added 已同步到上述最终文案（含 `本轮累计（部分上报）`/`本轮累计（未知状态）`/`本轮累计：未上报`、缺失状态按完成处理、会话行作用域与首轮去重、`partial`/未知状态无数值时不显示该行、仪表描述当前上下文窗口快照）。
4. **测试**：`tests/protocol-v2.test.ts` 29 项（15 既有 + 14 新增，含时间戳并列、active 线程切换、仅 session 有 breakdown、仅状态 `unavailable`/`partial`、原始状态资格、空白包裹 `' complete '`、跨线程重复 id）；`tests/sidebar-model.test.ts` 27 项（含 `usageStatus: ''` 不视为完成、不参与首轮去重的断言）；`tests/rpc-backend.test.ts` 13 项不变。全套 40 文件 / 511 用例。
