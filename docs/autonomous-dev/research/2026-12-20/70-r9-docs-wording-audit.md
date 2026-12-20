# 70 — 第 9 轮文档措辞审计：README 用量/提示缓存、CHANGELOG、隐私与 EVALUATION（BL-066）

- 日期：2026-12-20 ｜ 分支：`feat/autonomous-dev`（HEAD `acff248`，仅计划文件未跟踪）｜ 角色：`r9-docs-wording-audit`（只读；未改任何源码/测试/配置/产品文档，仅写本报告）
- 依据：`docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md`（下称 plan）、报告 37/66/67/69/72、`README.md`、`README.zh-CN.md`、`CHANGELOG.md`、`docs/autonomous-dev/EVALUATION.md`、`tests/onboarding-surface.test.ts`
- 证据等级：`[亲自验证]` 本轮命令/脚本输出 · `[源码确认]` 直接读取仓库源码 · `[文档描述]` 计划/既有报告记述 · `[推测]` 未实跑

## 1. 结论摘要（TL;DR）

- **README 最小改动 = 两版各替换 1 行（`README.md:184`、`README.zh-CN.md:184`）**：在现有「gauge/quota 只报告服务端真实暴露数据」句后，补充用量弹层显示 Provider 回报的提示缓存命中率（`cachedInputTokens` / `inputTokens`）、主 Agent 本轮累计（`本轮累计`）与会话累计（`会话累计`，按已完成轮次汇总），并注明缓存输入 token 已包含在输入 token 内。L41 Features、L206 Configuration 引入段与 Privacy 段均不改，不增删标题/代码块/表格。
- **基线结构（脚本亲验）**：两版 README 各 **289 行**、26 标题（h1×1 / h2×13 / h3×12，序列一致）、4 代码块、Configuration/配置表 10 数据行、Troubleshooting/常见问题表 8 数据行；两版基线均 0 次 “KV” 与 0 次 “cache” 字样 `[亲自验证]`。
- **CHANGELOG**：在 `[Unreleased]` → `### Added` 末尾（现 `CHANGELOG.md:12` 之后）新增 1 条英文 bullet；不改版本号、不写 UI 已验证。
- **Privacy 无需修改**：新字段只在内存 `T3StoreState.activeThreadDetails`/`ThreadDetail`；`PersistedTabSnapshot`/`SessionSnapshot` 白名单无 `contextUsage`；数据经既有 bounded 快照与 `/ws` 事件到达，无新持久化、无新网络端点。
- **EVALUATION**：第 7 轮 `EVALUATION.md:228`「后续候选」不应整条标完成——BL-066 只交付「UI 缓存命中率展示」与「`turnTokenUsage` 解析」，「与上游上下文用量口径对齐」仍是 BL-067（`BACKLOG.md:81`）。建议保留历史行文不动，记录阶段按第 8 轮格式在 L245 后追加「第 9 轮变更后快照」。

## 2. 基线核对（[亲自验证]）

| 检查项 | README.md | README.zh-CN.md | 约束来源 |
| --- | ---: | ---: | --- |
| 逻辑行数（`wc -l`，LF、末尾换行） | 289 | 289 | plan L36；报告 63 |
| 标题数（h1/h2/h3） | 26（1/13/12） | 26（1/13/12） | `tests/onboarding-surface.test.ts:323-331` |
| 围栏代码块 | 4 | 4（逐字节相同） | `tests/onboarding-surface.test.ts:333-338` |
| 表格数据行（Configuration / Troubleshooting） | 10 / 8 | 10 / 8 | `tests/onboarding-surface.test.ts:340-345` |
| `KV` / `cache` 字样 | 0 / 0 | 0 / 0 | 本轮不得引入 “KV cache” 声明 |

- 相关命中行（两版同号，`[亲自验证]`）：Features 用量句 `:41`；Usage「Agents, models, and permissions」用量句 **`:184`**（本轮唯一改动点）；Configuration 引入段 `:206`（无用量声明）；Privacy `:232`（账号/费用）、`:236`（`data.json` 清单）、`:239`（网络端点清单）、`:241`（无遥测）。
- `tests/onboarding-surface.test.ts` 只断言标题序列、代码块、表行数、相对链接、禁用串与 CHANGELOG `[Unreleased]` 必含串（`:319-416`）；行数 289 非测试硬约束，但为 plan L36 硬要求——1 行换 1 行同时满足。另用内存脚本模拟替换 L184 后复核：两版仍 289 行 / 26 标题 / 4 代码块 / 10 与 8 表行，且无 `KV`。

## 3. 建议的 README 修改（仅 `:184`，EN/ZH 同号 1 行换 1 行）

**`README.md:184`**（前）
```text
- The context-window gauge and account quota indicator report what the server actually exposes.
```
**`README.md:184`**（后）
```text
- The context-window gauge and account quota indicator report what the server actually exposes. The usage popover opened from the gauge also shows, when available, provider-reported prompt-cache hit percentages, the main agent's current-turn cumulative usage (`本轮累计`), and the session total across completed turns (`会话累计`); hit percentages are `cachedInputTokens` over `inputTokens`, and cached input tokens are included within input tokens.
```

**`README.zh-CN.md:184`**（前）
```text
- 上下文窗口用量与账号额度指示器只展示服务端真实提供的数据。
```
**`README.zh-CN.md:184`**（后）
```text
- 上下文窗口用量与账号额度指示器只展示服务端真实提供的数据。点击上下文窗口仪表打开的用量弹层还会在数据可用时显示 Provider 回报的提示缓存命中率、主 Agent 的本轮累计与会话累计（按已完成轮次汇总）；命中率为 `cachedInputTokens` / `inputTokens`，且缓存输入 token 已包含在输入 token 内。
```

逐项对称与事实锚点：

| 要素 | EN | ZH | 事实依据 |
| --- | --- | --- | --- |
| 触发方式 | “usage popover opened from the gauge” | 「点击上下文窗口仪表打开的用量弹层」 | `ObsidianT3CodeView.ts:831-834`（`usageChipBtn` 含 gauge 与百分比，点击 `togglePopover('usage')`）、`:728`（弹层 `aria-label`「上下文与账号额度」）、`:2580-2586`（标题「上下文与账号额度」）`[源码确认]` |
| 数据来源/可用性 | “provider-reported”, “when available” | 「Provider 回报的」「在数据可用时」 | plan L24-30、L42；报告 37 §1、§5；`EVALUATION.md:153` `[文档描述]`/`[源码确认]` |
| 提示缓存命中率 | “prompt-cache hit percentages”, “`cachedInputTokens` over `inputTokens`” | 「提示缓存命中率」「`cachedInputTokens` / `inputTokens`」 | plan L28；报告 37 §1、§4；`EVALUATION.md:153`；不写裸「缓存命中率」与 “KV cache” |
| 本轮累计 | “the main agent's current-turn cumulative usage (`本轮累计`)” | 「主 Agent 的本轮累计」 | plan L29（取自 `turnTokenUsage`）；报告 37 §1（`usageScope:"main_agent"`、`hasSubagents`）；避免 “per-turn = 每轮” 误读 |
| 会话累计 | “session total across completed turns (`会话累计`)” | 「会话累计（按已完成轮次汇总）」 | plan L24、L30（仅累加 `usageStatus` 缺失或 `complete` 的活跃 provider thread turn，`turns` 计数） |
| 包含关系 | “cached input tokens are included within input tokens” | 「缓存输入 token 已包含在输入 token 内」 | 报告 37 §1（Codex 把 cache 读/写计入 `inputTokens`；`turnTokenUsage.inputTokens` 含 cache 读/写）；`EVALUATION.md:153` |

- 明确不改的相邻句：`README.md:41`/`README.zh-CN.md:41`（Features：`The context-window gauge and quota indicators make limits visible.`/「并显示上下文窗口用量与账号额度」）仍属实，不重复写入；`:206` 配置引入段无用用量声明，不改。
- 不声称「仪表显示命中率」：`shortLabel`/`percent` 与环形仪表不变（plan L31；报告 67 §1 引 `ObsidianT3CodeView.ts:4681-4702`）；草稿只说弹层显示。
- **与报告 67 的对齐**：报告 67 建议 UI 独立行加范围词「最近一次响应」并把非 `complete` 状态不显示命中率、中文化状态（`部分上报`/`未上报`）。本稿 README 用「Provider 回报的提示缓存命中率」且不写「最近响应」——因为回退快照（`providerThreads[].contextUsage`/`contextTransfers`）是否同样代表「最近一次响应」尚未证实（报告 67 待验证 1、报告 66 §1）；`本轮累计`/`会话累计` 措辞与报告 67 完全兼容。报告 67 还建议 README 写「非 KV cache/非费用」；本稿**不引入 “KV cache” 字样**（正反均不提，符合协调者 “no KV cache internal claim” 与 plan L36「不声称内部 KV cache」），`Provider 回报的` 已限定口径，且全文无费用/成本声明。

## 4. 建议的 CHANGELOG 修改（`[Unreleased]` → `### Added`，现 L12 之后新增 1 行）

现状：`CHANGELOG.md:5` `## [Unreleased]`、`:7` `### Added`，末条 bullet 在 `:12`（Banner settings shortcut），`:13` 空行、`:14` `### Changed` `[亲自验证]`。新增 bullet 作为新 `:13`，空行变 `:14`，`### Changed` 顺延 `:15`（CHANGELOG 无行数/表格对称约束；`tests/onboarding-surface.test.ts:400-416` 只查 `[Unreleased]` 既有必含串）。

```markdown
- **Usage popover cache and totals**: the context-window usage popover (RPC mode) now also shows provider-reported prompt-cache hit percentages, the current-turn main-agent cumulative usage (`本轮累计`, from `turnTokenUsage`), and the session total across completed turns (`会话累计`), alongside the existing used/input/output figures. Cached input tokens are included within input tokens; turns whose reported status is not `complete` are excluded from the session total and show their status on the current-turn line, values the server or provider does not report are omitted, and the gauge percentage is unchanged.
```

核对：单条英文 bullet；不改 `manifest.json`/`package.json`/`versions.json`；无 “verified/tested/实测” 字样；`(RPC mode)` 与 `src/t3/cli-backend.ts:195`（CLI `contextUsage:{status:'unknown'}`，弹层显示「CLI 暂未提供数据」，`ObsidianT3CodeView.ts:2610-2616`）及报告 37 §5（RPC `supportsContextUsage:true`）一致；非 `complete` 状态标注与排除规则来自 plan L24、L29；`shortLabel`/`percent` 不变来自 plan L31。该句不断言非 `complete` 是否显示命中率（plan 与报告 67 在这一点上尚待 impl-ui 定稿），也不断言 `turns` 展示格式。

## 5. 隐私与安全段检查（结论：无需改动）

| 行（EN / ZH） | 现有声明摘要 | 是否受本轮影响 | 依据 |
| --- | --- | --- | --- |
| `README.md:232` / `README.zh-CN.md:232` | 需要账号；Provider 可能另行收费；MIT | 否：仅展示已回报的 token 数，不引入费用/计费/成本声明 | 本轮无账单/定价功能；`EVALUATION.md:222` 费用未计 `[文档描述]` |
| `README.md:236` / `README.zh-CN.md:236` | `data.json` 保存设置、会话快照白名单字段、知识会话元数据、最近 100 条编辑审计；不存笔记正文 | 否：`contextUsage`/`usageBreakdown` 不持久化 | `src/t3/store.ts:32-41`（`activeThreadDetails` 仅在内存 state）；`src/ui/session-snapshot.ts:23-52`（`PersistedTabSnapshot` 无 `contextUsage`）；报告 69:13,42-43 `[源码确认]` |
| `README.md:239` / `README.zh-CN.md:239` | 仅回环或显式 HTTPS 远程；列出 HTTP 端点与 `/ws`、`wss://…/ws` | 否：由既有 bounded 快照（`/api/orchestration/threads/.../bounded`）与 WS `provider-turn.updated`/`provider-thread.updated` 事件计算；plan 限定 `src/**` 仅 `backend.ts`/`protocol-v2.ts`/`sidebar-model.ts` | plan L37,43；`src/t3/protocol-v2.ts:786,1001`（快照/事件归约内重算 `extractContextUsage`）`[源码确认]` |
| `README.md:241` / `README.zh-CN.md:241` | 无遥测、无额外后台网络调用 | 否：无新增 fetch/WS 订阅 | 同上；plan L42 无新依赖/无网络变更 `[文档描述]` |

- 不要为了「用量」在 `data.json` 清单里加字段（会失实）。实施后复核 `git diff --stat` 仅涉及 plan 允许的 3 个 `src/` 文件，即可佐证无新网络/持久化。

## 6. EVALUATION 第 7/8 轮检查与记录建议

- `EVALUATION.md:228`：「后续候选（待入 BACKLOG）：… UI 缓存命中率展示、`turnTokenUsage` 解析与上游上下文用量口径对齐 …」`[亲自验证]`。该行实为三件事：**UI 缓存命中率展示**（BL-066 交付）、**`turnTokenUsage` 解析**（BL-066 交付）、**上游上下文用量口径对齐**（BL-067，`BACKLOG.md:81`，仍开放：rolled-back 过滤、fork 限定、compaction 优先均未做）`[源码确认：BACKLOG.md:81；报告 37 §5]`。
- `EVALUATION.md:230-245`（第 8 轮变更后快照）未提用量渲染，无需更正；`EVALUATION.md:220` 的缺口「未验证隔离 Obsidian 桌面中的…用量展示」在本轮无桌面实测时仍成立。
- **建议（由主循环/记录更新阶段执行，不属 `r9-impl-docs`）**：
  1. **不改** `EVALUATION.md:228` 历史行文（避免把 BL-067 未完成项连带标成完成）；
  2. 按第 8 轮先例，在 `EVALUATION.md:245` 之后追加 `## 第 9 轮变更后快照（2026-12-20，迭代 9，BL-066）`（模板 §7.4）；工程指标必须由 QA 实跑填入（当前仅基线报告 72：40 文件/492 用例、87.51/80.60/90.24/87.51、`main.js` 284,743 B、`lint:obsidian` 0/1）；
  3. 同步清理本轮后变为过期的记录：`docs/autonomous-dev/RESEARCH.md:118`（「`src/` 零引用 `turnTokenUsage`；UI 仅显示…无缓存命中率/整轮累计」）、`docs/autonomous-dev/DECISIONS.md:60`（「`src/t3/protocol-v2.ts` 不解析 `turnTokenUsage`」）`[亲自验证]`；`STATE.md:60` 的 BL-066 条目随记录更新改为完成。

## 7. 推荐文本汇总（可直接交付 `r9-impl-docs`）

### 7.1 `README.md:184`
```text
- The context-window gauge and account quota indicator report what the server actually exposes. The usage popover opened from the gauge also shows, when available, provider-reported prompt-cache hit percentages, the main agent's current-turn cumulative usage (`本轮累计`), and the session total across completed turns (`会话累计`); hit percentages are `cachedInputTokens` over `inputTokens`, and cached input tokens are included within input tokens.
```

### 7.2 `README.zh-CN.md:184`
```text
- 上下文窗口用量与账号额度指示器只展示服务端真实提供的数据。点击上下文窗口仪表打开的用量弹层还会在数据可用时显示 Provider 回报的提示缓存命中率、主 Agent 的本轮累计与会话累计（按已完成轮次汇总）；命中率为 `cachedInputTokens` / `inputTokens`，且缓存输入 token 已包含在输入 token 内。
```

### 7.3 `CHANGELOG.md` 新 `:13`（插在现 `:12` 之后）
```markdown
- **Usage popover cache and totals**: the context-window usage popover (RPC mode) now also shows provider-reported prompt-cache hit percentages, the current-turn main-agent cumulative usage (`本轮累计`, from `turnTokenUsage`), and the session total across completed turns (`会话累计`), alongside the existing used/input/output figures. Cached input tokens are included within input tokens; turns whose reported status is not `complete` are excluded from the session total and show their status on the current-turn line, values the server or provider does not report are omitted, and the gauge percentage is unchanged.
```

### 7.4 EVALUATION 第 9 轮快照（可选，记录阶段追加于 L245 后；`<…>` 由 QA 实跑填写）
```markdown
## 第 9 轮变更后快照（2026-12-20，迭代 9，BL-066）

变更范围：`src/t3/backend.ts`、`src/t3/protocol-v2.ts`、`src/ui/sidebar-model.ts`、对应测试与 `README.md` / `README.zh-CN.md` / `CHANGELOG.md`——用量弹层新增 Provider 回报的提示缓存命中率、本轮累计（`turnTokenUsage`）与会话累计（活跃 provider thread 内 `usageStatus` 缺失或 `complete` 的 turn 求和）；仪表 `shortLabel`/`percent` 与既有 unknown 状态不变；不新增持久化与网络请求。第 7 轮后续候选中的「UI 缓存命中率展示」与「`turnTokenUsage` 解析」由本轮交付；「上游上下文用量口径对齐」仍为 BL-067。工程指标按第 8 轮表格填入 QA 实跑值（第 8 轮：40 文件 / 492 用例、87.51 / 80.60 / 90.24 / 87.51、`main.js` 284,743 B）。验证缺口：<按 QA 实情填写桌面实测/真实模型调用/单测覆盖范围>。
```

## 关键要点

- README 只需 EN/ZH 同号 `:184` 各 1 行替换：在「只报告服务端真实暴露数据」后补充用量弹层的 Provider 回报提示缓存命中率（`cachedInputTokens` / `inputTokens`）、主 Agent 本轮累计（`本轮累计`）与会话累计（`会话累计`，按已完成轮次汇总），并注明缓存输入 token 计入输入 token；不写 “KV cache”，不声称仪表本身变化。
- 改后两版保持 289/289 行、26 标题、4 代码块、10/8 表行（内存模拟已验证）；L41、L206 与 Privacy 段（`data.json`、网络声明）均无需改动，新数据仅内存计算且走既有端点。
- CHANGELOG 在 `[Unreleased]` → `### Added` 末条（`:12`）之后加 1 条英文 bullet，含 RPC 限定、`turnTokenUsage` 来源、非 `complete` 排除/状态、省略规则与仪表不变；不 bump 版本、不声称 UI 已验证。
- EVALUATION 第 7 轮 `:228` 不得整条标完成（BL-067 仍开放）；建议记录阶段追加第 9 轮快照，并同步更新 `RESEARCH.md:118`、`DECISIONS.md:60` 两处即将过期的「不解析 `turnTokenUsage` / 无缓存命中率」声明。

## 建议 Backlog（U×I×E×F/(D+M+R)，1–5 分）

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| R9-DOC-FU1 | 记录同步：EVALUATION 追加第 9 轮快照（含第 7 轮候选完成/未完成拆分），并更正 `RESEARCH.md:118`、`DECISIONS.md:60` 过期声明 | 3 | 2 | 0.95 | 5 | 1 | 1 | 1 | **9.50** | 三处过期记录会误导后续轮次重复评估或误判 BL-066 未做；纯文档、行号证据明确、成本低。 |
| R9-UX-FU1 | 用量弹层命中率作用域标签：独立命中率行显式标注为最近模型响应，与「本轮累计」「会话累计」区分 | 2 | 3 | 0.8 | 4 | 2 | 1 | 1 | **4.80** | 工具轮含多次模型响应时三处分母不同（`EVALUATION.md:180-185`），显式作用域可避免误读，但需改 `sidebar-model.ts`、测试与 README（与报告 67 的 UI 建议方向一致）。 |

## 待验证问题

1. `r9-impl-ui` 最终输出与 plan L28-30 / 报告 67 建议的取舍：是否加「最近一次响应」范围词、非 `complete` 是否隐藏命中率并中文化状态（`部分上报`/`未上报`）、是否带全角冒号。README/CHANGELOG 现有句子对这些选择保持兼容，但 `r9-impl-docs` 落地前须对照最终 `src/ui/sidebar-model.ts` 与 `tests/sidebar-model.test.ts`；若最终不含「状态」文案，CHANGELOG 的 “show their status on the current-turn line” 需删改。
2. 独立命中率行来自快照 `usage.inputTokens`/`cachedInputTokens`（providerTurn 分支=最近响应；回退的 `contextTransfers`/`providerThreads` 路径是否同义未证实，报告 66 §1、报告 67 待验证 1）；如后续确认回退路径语义不同，README 不应改用「最近响应」措辞。
3. 「`cachedInputTokens` 计入 `inputTokens`」由 Codex/Claude 上游源码与第 7 轮评测支撑（报告 37 §1）；其他 ACP Provider 未实测，若存在不计入的实现，README 该分句需收窄为 Provider 口径限定。
4. 主 Agent 限定：`turnTokenUsage` 仅 main-agent 累计、`hasSubagents` 本轮不解析/不展示（报告 66 §2；plan 类型不含），README 写「主 Agent 的…」准确但 UI 不显示该限定；是否需要后续 UI 标注或由 BL-066-FU1（报告 67）承接？
5. EVALUATION 第 9 轮快照的测试数、覆盖率、`main.js` 字节与余量必须取自 QA/门禁真实输出（当前仅基线报告 72），不得预填；是否做隔离 Obsidian 桌面实测与真实模型调用由 QA 结论决定，未做则不得出现「已验证/实测」。
6. 实施后复核 `src/**` 仅改 plan 允许的 3 个文件（`backend.ts`、`protocol-v2.ts`、`sidebar-model.ts`），以确认 Privacy 的「无新网络/无新持久化」结论成立；若牵动 `ObsidianT3CodeView.ts`/`styles.css`，需复查新增文案/可访问性声明。
7. 报告 67 建议 README 显式写「非 KV cache/非费用」；本稿选择不引入 “KV cache” 字样且不作费用声明。若主循环要求显式否定，需 EN/ZH 同步加句（如 “these are provider-reported prompt-cache figures, not a measurement of model-internal cache or a billing statement”）并评估是否值得引入该术语。
