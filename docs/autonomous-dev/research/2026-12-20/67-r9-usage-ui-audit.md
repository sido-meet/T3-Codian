# 67 · Round 9 用量弹层提示缓存命中率/累计 UI 呈现审计（BL-066）

- 日期：2026-12-20 · 角色：`r9-usage-ui-audit`（只读；仅写本报告；未改源码/测试/配置，未运行测试/构建，未启动 Obsidian，未触碰真实 Vault）
- 基线：`feat/autonomous-dev`，HEAD `acff248`；计划 `docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md` 尚未实现（`git status` 仅该计划未跟踪）[亲自验证]
- 证据等级：`[亲自验证]` 命令/数值计算；`[源码确认]` 当前源码/行号；`[文档描述]` 既有报告/上游 schema；`[推测]` 待实测。
- 审查对象：计划 §2 UI（`docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md:27-34`，简称“计划”）；`formatContextUsage`（`src/ui/sidebar-model.ts:206-233`）；`renderUsagePopover`（`src/ui/ObsidianT3CodeView.ts:2580-2667`）；`refreshUsageGauge`（`:4680-4703`）；样式（`styles.css:588-603,967-972,1001-1004,1177-1178`）；测试（`tests/sidebar-model.test.ts:388-411`）；口径（`docs/autonomous-dev/EVALUATION.md:153-186`；报告 37 `:17,33,58-61`；报告 49 `:12-16`）。

## 0. 结论摘要

1. **只需改 `formatContextUsage().detailLines`，不改视图/CSS**：弹层已把 `detailLines` 逐行渲染为 `.t3c-muted-note`（`ObsidianT3CodeView.ts:2620-2622`），仪表只用 `shortLabel/percent`（`:4681-4702`）；新增行自动获得现有样式、滚动与实时重渲染（`:614,1641-1647`）。
2. **推荐最终三行**（替代计划 `:28-30` 的格式）：① `提示缓存命中率 99.89%（最近一次响应 18,391 / 18,411 输入 tokens）`；② `本轮累计：输入 33,645（提示缓存 20,992，命中率 62.39%） · 输出 48`；③ `会话累计 2 轮：输入 33,530（提示缓存 18,580，命中率 55.41%） · 输出 17`。
3. **相对计划的关键修正**：补「最近一次响应」范围词以区分 98.64%（最近响应）与 62.39%（整轮）；`usageStatus` 非 `complete` 时**不显示命中率**并中文化状态（报告 37 `:58-61`）；`prompt cache` 统一写作「提示缓存命中率」（不写裸「缓存命中率」，绝不写 KV cache）。
4. **边界规则明确**：`cached>input`、`input<=0`、字段缺失不计算/不显示命中率；`cached=0` 如实显示 `0.00%`；`reasoning=0` 省略思考段；未知/CLI/providerThread/compaction 既有行为不变。
5. **不新增弹层免责声明行**：措辞与分母已限定“Provider 上报的提示缓存/输入 tokens”；公式、范围与非费用/非内部 KV cache 说明放 README；实测需要时再评估轻量提示（本轮避免堆叠换行）。

## 1. 范围判定：`detailLines` 是唯一必要改动 [源码确认]

- 弹层上下文块（`ObsidianT3CodeView.ts:2607-2632`）：标题与 `shortLabel` 在 `ctxHead`（`:2619`），随后 `for (const line of ctxInfo.detailLines) ctxBlock.createDiv({ cls: 't3c-muted-note', text: line })`（`:2620-2622`）。无行数上限、无正则/解析逻辑，新增行无需视图改动。
- 样式：`.t3c-usage-block` 纵向 flex、gap 3px（`styles.css:1177`）；`.t3c-muted-note` 为 `--text-muted` + `--font-ui-smaller`（`:1002-1004`）；`.t3c-popover` 自带 `overflow-y:auto` 与 `max-height`（`:588-603`），打开时 `fitPopoverToViewport` 设置上限（`ObsidianT3CodeView.ts:1587-1599,1646`）。
- 仪表：`refreshUsageGauge` 只读 `info.shortLabel/info.percent`（`ObsidianT3CodeView.ts:4681-4702`）；追加 `detailLines` 不影响 240° 弧线、`usageLabelEl` 或 `usageChipBtn.title`。必须保持 `shortLabel/percent` 计算完全不变（`sidebar-model.ts:217-218`）。
- 未知态提示（“尚未开始会话…”/“Provider 尚未上报本轮用量…”）在视图层按 `shortLabel === '—'` 追加（`:2623-2630`），与本改动不冲突。
- 否决的过度设计：(a) 把 `detailLines` 改为结构化 `{kind,text}` 或加 `.t3c-usage-subhead` 需同时改模型 API、视图、CSS 与测试，仅 3 条新增行不值当，且计划只允许改 `sidebar-model.ts`；(b) 合并进现有 `输入` 行（`输入 X（缓存 Y，命中率 Z%）`）更短，但会改动既有行契约与测试且偏离计划；如后续实测觉得重复，可列 FU2。
- 结论：**扁平 muted 行 + 行首前缀（`提示缓存命中率` / `本轮累计` / `会话累计`）已足够扫描**；不改 `ObsidianT3CodeView.ts` / `styles.css`。

## 2. 精确格式、措辞与数值规则

记号：`n(x) = x.toLocaleString('en-US')`（与既有行 `sidebar-model.ts:220,224,229` 一致）；`hit(c,i) = ((c/i)*100).toFixed(2) + '%'`，仅在 `c,i` 为有限数、`c>=0`、`i>0`、`c<=i` 时计算。顺序固定为：既有 3 行 → 命中率行 → 本轮累计 → 会话累计。既有 `已用/输入/输出` 行与 `shortLabel/percent` 不改（`reasoningOutputTokens=0` 时既有行仍显示 `（思考 0）`，保持原样）。

| 行 | 追加条件 | 最终格式（精确） | 示例（实证数字） |
| --- | --- | --- | --- |
| 命中率（snapshot） | `inputTokens>0` 且 `cachedInputTokens` 有限且 `0<=cached<=input`；**不要求** `usageBreakdown` 存在 | `提示缓存命中率 ${hit}（最近一次响应 ${n(cached)} / ${n(input)} 输入 tokens）` | `提示缓存命中率 1.25%（最近一次响应 189 / 15,119 输入 tokens）`；`提示缓存命中率 99.89%（最近一次响应 18,391 / 18,411 输入 tokens）`；既有 fixture `提示缓存命中率 25.00%（最近一次响应 5,000 / 20,000 输入 tokens）` |
| 本轮累计 | `usageBreakdown.latestTurn` 存在且有有效数值，或 `usageStatus` 非空且非 `complete` | `本轮累计：` + 片段以 ` · ` 连接：`输入 ${n(input)}（提示缓存 ${n(cached)}，命中率 ${hit}）`；`输出 ${n(out)}（思考 ${n(reasoning)}）`；`状态 ${状态中文}` | `本轮累计：输入 33,645（提示缓存 20,992，命中率 62.39%） · 输出 48`；`本轮累计：输入 32,047（提示缓存 11,257，命中率 35.13%） · 输出 67（思考 18）`；`本轮累计：输入 32,047（提示缓存 11,257） · 输出 67（思考 18） · 状态 部分上报` |
| 会话累计 | `usageBreakdown.session` 存在、`turns>0` 且至少一个有效数值；命中率用聚合 `Σcached/Σinput`（同有效性规则；无状态段） | `会话累计 ${n(turns)} 轮：` + 同 input/output/reasoning 片段（` · ` 连接） | `会话累计 2 轮：输入 33,530（提示缓存 18,580，命中率 55.41%） · 输出 17`；`会话累计 1 轮：输入 33,645（提示缓存 20,992，命中率 62.39%） · 输出 48` |

规则细化：

- **命名**：独立行用 `提示缓存命中率`（BL-066 标题即“显示提示缓存命中率”，`BACKLOG.md:80`；README 计划同词，计划 `:36`）；累计行括号内用 `命中率`（前面已有 `提示缓存`）。不写裸 `缓存命中率` 标题、不写 `KV cache`、不称“内部缓存/节省费用”。尾词 `率` 比计划原 `提示缓存命中` 更符合中文度量表达。
- **范围词**：`最近一次响应` 限定 snapshot 行来自 `providerTurn.tokenUsage`（最后响应，报告 37 `:17`），与 `本轮累计`/`会话累计` 形成三级作用域；在 `tool-approval` 实测中同一弹层会同时出现 98.64% 与 62.39%（`EVALUATION.md:180-183`），不加范围词易被误读为矛盾。若实测 240px 下换行过多，可退为计划原文省略该词（见待验证 4）。
- **百分比**：`toFixed(2)` 保留两位（与 eval JSON 4 位比率×100 对齐，`EVALUATION.md:161-162,182-183`；1 位会把 98.64→98.6、62.39→62.4，损失精度且与 eval 报告不一致）。已验算：`189/15119→1.2501→1.25`、`18391/18411→99.8914→99.89`、`16640/16870→98.6366→98.64`、`20992/33645→62.3926→62.39`、`18580/33530→55.4131→55.41`、`11257/32047→35.1326→35.13` [亲自验证]。极端舍入（如 999999/1000000→`100.00%`）按标准四舍五入，不做特例；`cached=0`→`0.00%` 如实显示。
- **数值格式**：token 计数统一 `n()`（`33,645`、`15,119`）；百分比不加千分位；`turns` 用 `n(turns)`（`2 轮`）。`en-US` 与既有行一致，跨 locale 稳定。
- **缺字段/非法值**：`cachedInputTokens` 缺失→不显示命中率（既有 `输入` 行也不带缓存括号）；`inputTokens` 缺失→无输入段、无命中率；`cached>input` 或负值/非有限数→该行不显示命中率，但仍按原值显示 `提示缓存 N`（与既有 `输入（缓存）` 行一致的原始数据，不 clamp 不造数）；`input=0`→不计算；`cached` 有值而 `input` 缺失→省略缓存片段（不孤立显示）。累计行 `outputTokens` 缺失但 `reasoningTokens>0`→显示 `思考 R`；`reasoningTokens` 缺失或 0→省略思考段（与计划 `reasoning ?` 一致）；没有任何数值且无待标注状态→整行省略。
- **状态**：`undefined`/`complete`→正常显示命中率、无状态段；`partial`→显示数值/缓存但**省略命中率**，追加 ` · 状态 部分上报`；`unavailable`→省略命中率，追加 ` · 状态 未上报`；其他未知串→省略命中率，追加原串 ` · 状态 ${status}`。无任何数值仅有非 complete 状态时输出 `本轮累计：状态 部分上报` 一类短行。依据：仅 `complete` 可比较，`partial` 保留原值并标注，`unavailable` 比率置空（报告 37 `:58-61,76`；`EVALUATION.md:153`）。中文化符合插件中文 UI 约定（`formatQuotaSummary` 等，`sidebar-model.ts:235-256`）。`session` 按协议只汇总 `missing/complete` 轮，故无状态段。
- **标签与分隔**：`本轮累计：` / `会话累计 N 轮：` 用全角冒号分隔范围与指标；片段间统一半角 ` · `（与插件 `本轮上下文 · N 个来源` 等一致）；括号/逗号全角；`tokens` 小写英文复数与既有行一致。

## 3. 边界/未知态矩阵

| 场景 | 结果 |
| --- | --- |
| `undefined` / `{status:'unknown'}` / CLI 模式 | 既有不变：`shortLabel:'—'`、`detailLines:['当前会话暂无上下文窗口用量数据']`（`sidebar-model.ts:211-216`）；CLI 弹层走 `supportsContextUsage=false` 分支，不调用 formatter（`ObsidianT3CodeView.ts:2610-2616`；测试 `sidebar-view.test.ts:967`）；仪表隐藏标签/弧线（`:4683-4696`） |
| `compaction` 快照（`{status:'available', usedTokens, source:'compaction'}`） | 仅 `已用 N tokens` 一行；无命中率/累计（`sidebar-model.ts:227-232` 现状 + 新条件不满足） |
| `providerThread` 快照或无 `usageBreakdown` 旧服务端 | 若带 `inputTokens/cachedInputTokens` 仍计算命中率行（纯 snapshot 字段函数）；否则仅既有行；不显示累计行（协议仅在选中 providerTurn 记录上附加 breakdown） |
| `usageBreakdown.latestTurn` 空数值且 `complete/undefined` | 省略本轮行；`usageStatus` 非 complete 则仅显示 `本轮累计：状态 …` |
| `usageBreakdown.session` 缺失、`turns` 缺失/0 或无数值 | 省略会话行；若 `session.turns=1` 且与本轮相同仍保留（单轮展示 `会话累计 1 轮`，避免在 latestTurn=partial、session 来自旧完整轮时误隐藏） |
| `input=0`、`cached=0`、`cached>input`、缺 `cached`/缺 `output`/`reasoning=0` | 见 §2；`shortLabel/percent` 永不受 breakdown 影响 |
| 既有测试 fixture（`sidebar-model.test.ts:407-411`） | 无 cached/无 breakdown，输出与 `shortLabel` 完全不变；仅 `:389-406` fixture 增加命中率一行 |

## 4. 窄栏可读性、中文习惯与过度声明

- 弹层宽 = `.t3c-composer-dock` 宽（`styles.css:431-433`；`.t3c-popover` `left:0;right:0`，`:588-592`）= 视图宽 − composer 左右 padding 20px（`:247-253`）；内容宽再减 border 2px 与 padding 16px（`:597,601`）→ 300px 视图约 262px、240px 视图约 202px [源码确认+推测，未实机测量]。
- 新行长约 36–45 个中文字符当量；在 202–262px 内容宽下折成 2 行（最窄可能 3 行），均为空格/全角标点/CJK 可断点，无模型名/路径式不可断长串，`.t3c-muted-note` 无需新增 `overflow-wrap`。弹层可滚动（`styles.css:594-595`；`ObsidianT3CodeView.ts:1598`），高度增长可接受。新增总计最多 3 行（6 数据行），行首标签即层级，无需加粗/子标题。
- 免责声明决策：**不加**额外说明行/工具提示（工具提示需改视图，且窄栏再增 2–3 行）；「提示缓存命中率 + 输入 tokens 分母 + 三级作用域」已避免内部 KV cache 与费用误读。README 由 impl-docs 写明公式 `cachedInputTokens/inputTokens`、最近响应 vs 整轮（main-agent）vs 会话（已完整上报轮次）、非 KV cache/非费用（计划 `:36`）。若隔离实测仍混淆，入 FU2。

## 5. `formatContextUsage` 实现要点（仅 `src/ui/sidebar-model.ts`，约 +30 行）

```ts
const n = (v: number) => v.toLocaleString('en-US');
const ok = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const hit = (c: number | undefined, i: number | undefined, s?: string) =>
  ok(c) && ok(i) && i > 0 && c <= i && (s === undefined || s === 'complete')
    ? `${((c / i) * 100).toFixed(2)}%` : undefined;
const statusLabel = (s: string) => s === 'partial' ? '部分上报' : s === 'unavailable' ? '未上报' : s;
function totalLine(prefix: string, t: TokenUsageTotals, status?: string): string | undefined {
  const parts: string[] = [];
  const input = t.inputTokens, cached = t.cachedInputTokens;
  if (ok(input)) {
    const h = hit(cached, input, status);
    parts.push(`输入 ${n(input)}${ok(cached) ? `（提示缓存 ${n(cached)}${h ? `，命中率 ${h}` : ''}）` : ''}`);
  }
  const out = t.outputTokens, rea = t.reasoningTokens;
  if (ok(out)) parts.push(`输出 ${n(out)}${ok(rea) && rea > 0 ? `（思考 ${n(rea)}）` : ''}`);
  else if (ok(rea) && rea > 0) parts.push(`思考 ${n(rea)}`);
  if (status && status !== 'complete') parts.push(`状态 ${statusLabel(status)}`);
  return parts.length ? `${prefix}${parts.join(' · ')}` : undefined;
}
```

追加逻辑：既有 3 行后，`hit(usage.cachedInputTokens, usage.inputTokens)` 有值（已含 `0≤cached≤input`、`input>0` 校验）时 push 命中率行；`latest = usage.usageBreakdown?.latestTurn` 时 `totalLine('本轮累计：', latest, latest.usageStatus)` 有值则 push；`sess = usage.usageBreakdown?.session` 且 `ok(sess.turns) && sess.turns > 0` 时 `totalLine(\`会话累计 ${n(sess.turns)} 轮：\`, sess)` 有值则 push；最后 `return { shortLabel, ...(pct !== undefined ? { percent: pct } : {}), detailLines: lines }` 保持不变。类型侧要求 impl-protocol 在 `src/t3/backend.ts` 的 `ContextUsageSnapshot` 暴露可选 `usageBreakdown`（计划 `:10-23`）；UI 不新增 import 路径。

## 6. 测试清单（`tests/sidebar-model.test.ts`，先红后绿）

1. 更新既有完整 fixture（`:389-406`）：追加 `'提示缓存命中率 25.00%（最近一次响应 5,000 / 20,000 输入 tokens）'`；`shortLabel:'25%'`、`percent:25` 不变。
2. 命中率值（cached/input）：`189/15,119→1.25%`、`18,391/18,411→99.89%`、`16,640/16,870→98.64%`、`20,992/33,645→62.39%`、`18,580/33,530→55.41%`、`11,257/32,047→35.13%`、`1/3→33.33%`、`2/3→66.67%`、`0/15,119→0.00%`、`200,000/200,000→100.00%`。
3. 命中率缺失/防御：无 `cachedInputTokens`（既有 `:407-410` 原断言不变）、无 `inputTokens`、`inputTokens:0`、`cached>input`（仅不显示命中率行，`输入（缓存）`行仍原样）、`cached` 非法时均不追加；`{status:'unknown'}` 与 `undefined` 返回完全一致。
4. `本轮累计`：`latestTurn {input 33645, cached 20992, output 48, reasoning 0, usageStatus:'complete'}` → 精确整行；`{input 32047, cached 11257, output 67, reasoning 18}` → `…（思考 18）`；`reasoning:0` 省略；`partial` → 无 `命中率`、末尾 ` · 状态 部分上报`；`unavailable` → `状态 未上报`；未知状态原样；缺 `output`/缺 `input`/缺 `cached`/`input:0`/`cached>input`/空对象（省略整行）各一例；`usageStatus` 省略时仍显示命中率。
5. `会话累计`：`turns:2` 两轮聚合 `33530/18580/17` → 精确整行；`turns:1` tool 聚合；`turns:0/undefined` 省略；`input:0` 无命中率；缺数值省略；会话行不受 `usageStatus` 影响（协议已过滤）。
6. 顺序与隔离：同时含 snapshot+latestTurn+session 的完整对象断言顺序与 `toEqual`；无 breakdown 仅有 snapshot 命中率；compaction/providerThread 形状无累计；断言 `shortLabel/percent` 不因 breakdown 改变。
7. 视图测试无需改动（`tests/sidebar-view.test.ts:1193-1197,3467-3476` 均为 `textContent.toContain`，不数行数）；可选加一条 mock `contextUsage` 断言弹层出现新行。

## 7. 推荐最终输出与实施步骤

```text
# 例 A：tool-approval（minimax-run-1：snapshot 16881/950000, 16870/16640/11/0；latestTurn 33645/20992/48 complete；session.turns=1）
shortLabel: 2% · percent: 2
detailLines:
  已用 16,881 / 950,000 tokens
  输入 16,870（缓存 16,640）
  输出 11（思考 0）
  提示缓存命中率 98.64%（最近一次响应 16,640 / 16,870 输入 tokens）
  本轮累计：输入 33,645（提示缓存 20,992，命中率 62.39%） · 输出 48
  会话累计 1 轮：输入 33,645（提示缓存 20,992，命中率 62.39%） · 输出 48

# 例 B：kv-cache Turn 2 后（snapshot 18420/950000, 18411/18391/9/0；最新轮同上；session 2 轮 33530/18580/17）
shortLabel: 2% · percent: 2
  已用 18,420 / 950,000 tokens
  输入 18,411（缓存 18,391）
  输出 9（思考 0）
  提示缓存命中率 99.89%（最近一次响应 18,391 / 18,411 输入 tokens）
  本轮累计：输入 18,411（提示缓存 18,391，命中率 99.89%） · 输出 9
  会话累计 2 轮：输入 33,530（提示缓存 18,580，命中率 55.41%） · 输出 17

# 例 C：partial 状态（报告 37 工具探针 32047/11257/67/18）
  本轮累计：输入 32,047（提示缓存 11,257） · 输出 67（思考 18） · 状态 部分上报

# 例 D：unknown/CLI（不变）
shortLabel: — · detailLines: [当前会话暂无上下文窗口用量数据]
```

步骤（按所有权与依赖）：① impl-protocol 按计划在 `backend.ts`/`protocol-v2.ts` 补 `usageBreakdown` 类型与解析（`latestTurn` 保留 `usageStatus`，`session` 仅收 missing/complete，无有效 `turnTokenUsage` 不附加）；② impl-ui 仅改 `sidebar-model.ts` `formatContextUsage`（上述字符串/规则），不动 `ObsidianT3CodeView.ts`/`styles.css`；③ impl-ui 按 §6 更新/新增 `tests/sidebar-model.test.ts`；④ impl-docs 在 README 英中/CHANGELOG 用同口径描述并声明非费用/非 KV cache；⑤ 跑 `typecheck`/`lint`/`lint:obsidian`/`test:coverage`/`build`/`verify-bundle`，记录 `main.js` 字节；隔离 Vault 桌面窄栏实测若未做，记为验证缺口（可入 FU2）。

## 关键要点

- `formatContextUsage().detailLines` 是唯一 UI 改动面：弹层按 `.t3c-muted-note` 逐行渲染、可滚动并能实时重渲染，仪表只用 `shortLabel/percent`，不需要视图或 CSS 改动 [源码确认]。
- 三级文案应为 `提示缓存命中率 X.XX%（最近一次响应 …）`、`本轮累计：…`、`会话累计 N 轮：…`；`最近一次响应` 避免与整轮聚合（98.64% vs 62.39%）被误读为矛盾，`toFixed(2)` 与 eval 两位小数一致 [源码确认+亲自验证]。
- 非 `complete` 状态不展示命中率并中文化为 `部分上报/未上报`；仅 `complete`/缺失状态可比较，`session` 仅含协议筛选后的轮次 [文档描述：报告 37、EVALUATION]。
- `cached>input`、`input<=0` 及缺字段均跳过命中率而不捏造；`cached=0` 如实 `0.00%`、`reasoning=0` 省略思考段；既有未知/CLI/compaction 输出不变 [源码确认]。
- 不新增弹层免责声明行；README 承担公式/范围/非费用与非内部 KV cache 披露；窄栏换行与亮暗对比仍需隔离 Vault 实测 [推测]。

## 建议 Backlog（7 项评分；`Priority = U×I×E×F/(D+M+R)`）

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-066-FU1 | 用量累计口径增强：解析并展示 `hasSubagents`（标注仅主 Agent）与 `cacheCreationTokens`；如上游补充 `partial` 原因则展示 | 2 | 2 | 0.8 | 3 | 2 | 1 | 1 | **2.40** | 探针均 `hasSubagents=false`、`cacheCreationTokens=0`，真实子 Agent/Claude 样本出现前收益低 |
| BL-066-FU2 | 隔离 Vault 桌面 240/300px 亮暗实测用量弹层（换行/滚动/partial 行/未知态），据截图评估是否加分段标题、合并输入行或去重单轮会话累计 | 3 | 2 | 0.7 | 4 | 2 | 1 | 1 | **4.20** | 本审计仅源码几何推算未实机；一次截图实测可定层级/去重方案，可与 BL-035 演示采集合并 |

## 待验证问题

1. `providerThread.contextUsage` / `contextTransfers.sourceTokenUsage`（同样标 `source:'providerTurn'`）是否也代表“最近一次响应”？若语义不同，命中率行的范围词应否按 `usageBreakdown` 存在性区分 [推测，需真实快照或协议测试]。
2. 上游 `usageStatus: partial|unavailable` 的实际 payload 形态（是否仍带数值/全 0、是否产生 `turnTokenUsage`）未观测；当前 UI 规则基于 schema 与报告 37，需夹具或真实事件验证。
3. `extractContextUsage` 是否只在选中 `providerTurns[].tokenUsage` 路径附加 `usageBreakdown`（而非 `contextTransfers.sourceTokenUsage` 回退路径）？若误附会把别的轮次累计显示到当前快照旁 [需实现/测试确认]。
4. 240px 视图下 `最近一次响应` 与全角标点的实际换行行数、`--text-muted` 在亮/暗主题对比度，以及是否需要在窄栏隐藏范围词或去重 `会话累计 1 轮` [需隔离 Obsidian 实测]。
5. `session.turns` 只计完整/缺失状态轮次时，文案是否应说明“已完整上报 N 轮”（当存在 partial 轮被排除时）；当前保持 `会话累计 N 轮` 简洁表述 [产品文案取舍]。
