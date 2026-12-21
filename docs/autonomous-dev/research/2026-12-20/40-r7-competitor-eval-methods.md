# 40 — R7 竞品评测方法：用量/缓存可见性、工具审批 UX 与本地评测实践

> 角色：`r7-competitor-eval`（第 7 轮波次 A 研究，只写本报告）· 日期：2026-12-20 · 分支 `feat/autonomous-dev` @ `48e6126`（产品源码未改；`main.js` 282,801 B / 余量 12,111 B，见 `EVALUATION.md`）· 所有外部页面/源码访问日期均为 **2026-12-20**；只读公开来源，未登录、未安装、未发 Issue/PR、未触碰真实 Vault；外部内容仅作资料。
> 证据等级：`[亲自验证]` 本轮 curl/gh 命令实测；`[源码确认]` 读到具体文件/行或 commit；`[文档描述]` 官方文档/Release/Issue 原文；`[推测]` 推断待验证。

## 1. 问题、方法与来源

问题：围绕（1）token 用量 / 上下文窗口 / prompt-KV cache 可见性、（2）工具调用审批 UX 与安全、（3）适合本地优先插件的评测实践，提炼可低成本迁移到 T3-Codian 的做法。

- **复用第 1 轮报告**：`10-competitor-copilot.md`（Copilot 4.2.0 @`49a8c7d`）、`11-competitor-smart-connections.md`、`12-competitor-claudian-textgen.md`（Claudian 2.3.61 @`4501336`；Text Generator）、`13-competitor-khoj-others.md`（Basic Memory MCP 注解）、`14-agent-product-patterns.md`（Claude Code 2.1.353 / Codex / Cursor）、`08-upstream-t3code.md`（T3 上游 0.1.18 nightly 审批字段）、`16-evaluation-baseline.md`（T3-Codian 评估基线）。
- **本轮补充查证**（均 2026-12-20 只读）：
  - Claude Code 官方文档 `https://code.claude.com/docs/en/{costs,statusline,prompt-caching,context-window,commands,monitoring-usage,permissions,cli-reference}.md`（curl HTTP 200）`[亲自验证/文档描述]`。
  - `openai/codex` `codex-rs/tui/src/bottom_pane/status_line_setup.rs` @ `main`（`gh api` raw）`[源码确认]`；Issue #17979 `[文档描述]`；`learn.chatgpt.com/docs/developer-commands` 直连超时，仅用 WebSearch 摘要 `[文档描述，弱证据]`。
  - `anomalyco/opencode` Issue #13003（closed）维护者 2026-10-01 关闭评论、#6152（closed）元数据 `[文档描述]`。
  - Obsidian Copilot 文档 @`49a8c7d`：`docs/chat-interface.md:62`、`docs/agent-mode-and-tools.md:125-137,235-253` `[源码确认]`。
  - Claudian @`4501336`：`src/features/chat/composer/toolbar/ContextUsageMeter.ts`、`src/features/chat/state/usageInfo.ts`、`src/core/types/chat.ts:347-373`、`src/i18n/locales/en.json:515-519` `[源码确认]`。
  - T3-Codian 本仓源码只读：`src/ui/sidebar-model.ts:176-203`、`src/t3/protocol-v2.ts:331-420`、`src/ui/ObsidianT3CodeView.ts:4309-4424` `[源码确认]`；`docs/superpowers/plans/2026-12-20-r7-minimax-eval.md:11-19`（R7 探针实测记录）`[源码确认/主协调者亲自验证]`。

## 2. 用量 / 上下文窗口 / Prompt-KV Cache 可见性

| 产品 | 展示内容 | 缓存（cache）细节 | 证据 |
|---|---|---|---|
| **Claude Code** | `/usage`（别名 `/cost`、`/stats`）Session 块：估算成本、API/墙钟时长、`Usage by model: 1.2k input, 5.3k output, 940.0k cache read, 50.0k cache write ($)`；`/context` 彩色网格按类别展示当前占用与优化建议；状态栏脚本可读 JSON `context_window.*`（`total_input_tokens` 含缓存读写、`context_window_size`、`used_percentage`、`current_usage.{input_tokens,cache_creation_input_tokens,cache_read_input_tokens}`） | `/usage` 自 v2.1.251 增 `Prompt cache (main)` 行：请求数 · 缓存供给的输入 token 占比 · miss 次数/最近时间/重写 token/可能原因（v2.1.260+）· 预期重建（压缩或清理旧工具结果）· warm/cold + TTL。状态栏 `prompt_cache.{warm,caching_observed,ttl,expires_at,requests,misses,expected_rebuilds,hit_ratio,cache_write_tokens,miss_recache_tokens,last_miss_at,last_miss_cause,recache_tokens_if_cold}`；`hit_ratio`=缓存读取/(读+写+未缓存输入)，仅主对话不含子 Agent，`/clear` 重置。成本按本地 list price 估算（`modelPricing` 可覆盖），`--max-budget-usd` 计入 | costs.md、statusline.md、commands.md、prompt-caching.md `[文档描述]` |
| **Claude Code（缓存行为）** | — | 缓存按请求前缀精确匹配；模型切换、多数模型的 effort 切换、fast mode 切换、工具集/插件变化、`/compact` 都会重建缓存；TTL 5m/1h；切换权限模式 cache-safe（opusplan 除外）；建议会话开头固定模型/effort；`/rewind` 截断到已缓存前缀；子 Agent 独立缓存 | prompt-caching.md `[文档描述]` |
| **Codex CLI** | 状态栏可选条目：`ContextRemaining`/`ContextUsed`（窗口百分比，未知时省略）、`ContextWindowSize`、`UsedTokens`（0 时省略）、`TotalInputTokens`、`TotalOutputTokens`、`FiveHourLimit`/`WeeklyLimit` 限流、`EstimatedThreadCost`（仅 Enterprise，不可用省略）；`/status` 显示会话配置与 token 用量（WebSearch 摘要，未见直连页面） | 状态栏条目中**未见** cache read/write 或命中率项；上下文环曾于 Windows 版本消失引发 Issue #17979（已关闭）→ 用户在意可见上下文指示 | status_line_setup.rs、#17979 `[源码确认/文档描述]` |
| **OpenCode** | 维护者 2026-10-01：v2 TUI 侧栏 **Context 面板**显示 tokens、上下文窗口占用百分比与 cost；prompt footer 也显示上下文占用（#19347 引入，#31049 带入 v2）。社区评论建议区分“上下文统计”与会话累计统计 | 更细的按类别拆分（输入非缓存/输出/推理/cache read/write/命中率/cost）由 #13003 请求、维护者称在 #6152 跟踪（#6152 已关闭）；社区插件 `opencode-context-usage` 提供上述明细并排除子会话 | Issue #13003、#6152 `[文档描述]` |
| **Obsidian Copilot 4.2** | Quick Chat 顶栏 token 计数器：在该次回复后显示“最新回复所用上下文”，仅当 provider 上报 token 用量；Agent Chat 的 context ring 悬浮显示上下文窗口占用与额度/重置时间 | 未在所读文档/报告中发现缓存 token 或命中率展示 | chat-interface.md:62、报告 10 §3 `[源码确认/文档描述]` |
| **Claudian 2.3.61** | composer 工具栏模型选择器右侧 240° 弧形 `ContextUsageMeter`：`role=progressbar`、`aria-valuenow/valuetext`、tooltip `{pct}% · {used}k / {window}k`；>80% 加 warning 样式并提示 `Approaching limit, run /compact to continue`；无有效窗口/用量时隐藏 | `UsageInfo` 含 `cacheReadInputTokens`/`cacheCreationInputTokens`，但类型注释明确“功能展示用 provider 计算的 `contextTokens`，不要从缓存拆分重算”；grep 仅见 provider 归一化与类型使用，**未见 UI 渲染缓存数**；`mergeReportedUsage` 换模型且新报告无窗口时保留整份旧报告，避免旧 token 数配新窗口 | `ContextUsageMeter.ts`、`usageInfo.ts`、`chat.ts:347-373`、`en.json:515-519` `[源码确认]` |
| **T3-Codian（现状）** | `formatContextUsage`（sidebar-model.ts:176-203）：顶栏百分比 gauge；弹层三行 `已用 used / max tokens`、`输入 input（缓存 cached）`、`输出 output（思考 reasoning）`；`extractContextUsage`（protocol-v2.ts:331-420）解析 `providerTurns[].tokenUsage`（input/cached/output/reasoning/used/max）、`providerThreads[].contextUsage`、compaction `afterTokenCount` 回退 | 已展示缓存 token 绝对值但**无命中率 %、无会话累计、无缓存写入**；源码无 `turnTokenUsage`/`cacheCreationTokens` 消费；compaction 项被消息流过滤（`ObsidianT3CodeView.ts:4311`）。R7 探针：`providerTurns[].tokenUsage={inputTokens:16170,cachedInputTokens:4096,outputTokens:11,usedTokens:16181,maxTokens:950000}`，`turnTokenUsage` 另有聚合 `inputTokens:32047,cachedInputTokens:11257,cacheCreationTokens:0,reasoningTokens:18,outputTokens:67,usageStatus:"complete"`；工具轮内 cached 189→11068 | `[源码确认]` + `2026-12-20-r7-minimax-eval.md:11-19` |

说明：由探针 `usedTokens 16181 = inputTokens 16170 + outputTokens 11`（cached 4096 未另加）可推断 T3 `providerTurn.tokenUsage.inputTokens` **包含**缓存读取 token，故每轮命中率可近似 `cachedInputTokens / inputTokens`；不同 Provider 语义（Anthropic 分离报告）需在评测中确认 `[推测]`。

## 3. 工具调用审批 UX 与安全

| 产品 | 审批呈现 | 选项与范围 | 安全/审阅机制 | 证据 |
|---|---|---|---|---|
| **Claude Code** | 提示标题+动作说明+命令（如 `Run the test suite` / `npm test`）+ “Do you want to proceed?” | `Yes` / `Yes, and don't ask again for: npm test *` / `Yes, and switch to auto mode`（非每提示出现）/ `No`；Yes/No 可按 `Tab` 附评语（拒绝评语作为原因回传）；仅当提示能完整展示将要允许的范围时才提供持久/会话选项；复合命令按子命令各存一条规则（≤5 条）；文件编辑会话内有效；`dontAsk` 自动拒绝 | 规则由运行时强制而非模型；优先级 deny > ask > allow；`/permissions` 管理规则并可看 recent auto-mode denials；auto mode 由分类器审查 | permissions.md、commands.md、报告 14 §2 `[文档描述]` |
| **Codex CLI** | 状态栏常驻 `Permissions`（沙箱/权限档）与 `ApprovalMode`；审批策略与 sandbox 组合（on-request/workspace-write 等），可路由 reviewer agent `/approve-for-me` | 由 approval policy 决定 | 状态栏显式展示当前权限与审批模式；`/status` 含配置 | status_line_setup.rs、报告 14 §2 `[源码确认/文档描述]` |
| **Obsidian Copilot 4.2** | Safe/Plan/Auto 权限选择器按 Agent 能力映射（Claude: Safe/Plan/Auto；OpenCode: Safe/Auto；Codex 按适配器）；**Permission required** 卡显示拟变更或工具输入；Plan 卡可 Approve/Reject/输入反馈修订 | 代理提供的一次性/持久允许或拒绝；**一次性允许高亮**；悬停 “always” 显示覆盖内容与时长（Claude 给出规则名与保存的设置文件）；Claude 仅在确有规则可存时提供 Allow always；`Edit approved rules` 可移除，文件型规则移除后带删除线并可 **Undo**（Codex 已开聊天保留旧规则至新聊天）；Stop 取消未答请求 | 回合末 **Files changed** 卡：逐笔记增删行数、new/deleted 徽标、diff 标签页（`1 of 6` 导航）、按片段 **Revoke**/**Revoke all**（被用户或后续回合改过/新建/删除的笔记不可局部撤销；不告知 Agent）；诚实声明 shell `rm` 不计入、是 review aid 非完整审计；文档明示 Vault/项目不是安全沙箱，Auto/bypass 可触及其他文件 | 报告 10 §3、agent-mode-and-tools.md:125-137,147,235-253 `[源码确认]` |
| **Claudian 2.3.61** | 权限模式 Auto/Manual/Accept edits/YOLO（映射 `bypassPermissions`），bypass 模式显示 `shield-alert` 警示；审批卡 Deny / Allow once / Allow always（仅当 SDK 给出 suggestions）；问题卡支持多题、单选/多选/自定义答案 | always 仅在 Provider 支持时提供；超时倒计时 `expiresIn` 且指针/键盘操作 `hold()` 保留；晚到/重复/过期交互拒绝（stale 守卫） | 工具卡状态 running/completed/error/blocked/cancelled；Diff 统一 patch/apply_patch/hunk 与行内高亮，500/1000 行分页懒渲染；Inline Edit 在编辑器内预览接受后写回；但整体允许 YOLO 模式且无 Vault 重叠锁定 | 报告 12 §2.1 `[源码确认]` |
| **Basic Memory（MCP）** | 工具带 MCP 行为注解 `readOnlyHint`/`destructiveHint`/`idempotentHint`/`openWorldHint` 实现渐进式发现；读写工具分离 | 只读模式仅暴露只读工具 | 反例：只读模式索引器仍可能向 frontmatter 写 `permalink` → 须如实披露副作用 | 报告 13 §2.2 `[文档描述]` |
| **T3-Codian（现状）** | 审批卡（`ObsidianT3CodeView.ts:4352-4424`）：标题、`工具/操作/风险/工作区`、`code` 命令或 detail；无命令/参数时提示“运行时未提供…请在 T3 Code 中核对后再批准”；`pendingRequestCount` 标签徽标驱动 tab 徽标/状态 | 按钮 `允许一次`（实心）/`本会话允许`/`拒绝`；仅 `supportsFeedback` 且 `decline` 时发送拒绝原因；无等待计时、无选项范围说明、不渲染 provider options | Vault 重叠默认 `approval-required`；`t3c-edit` Diff 预览+逐提案审批+revision 校验+审计，但仅 replace-selection 可撤销；上游 0.1.18 `approval_request.options[]/warning/fullAccessOverride` 未解析（报告 08 §3.4；BL-024/BL-045 已立项） | `ObsidianT3CodeView.ts:4352-4424`、报告 08/14 `[源码确认]` |

## 4. 评测/基准实践（对本地优先插件）

- **Claude Code OTel 指标分类法（可直接对照）** `[文档描述]`（monitoring-usage.md）：请求级 `claude_code.llm_request` 含 `ttft_ms`（请求开始→流首个事件，早于首 token）、`first_content_ms`（首个内容块，仅成功尝试）、`duration_ms`（含重试）、`input_tokens`（不含缓存）、`output_tokens`、`cache_read_tokens`、`cache_creation_tokens`、`attempt`、`success`、`error_class`、`response.has_tool_call`、`stop_reason`；工具级把**权限等待**与**执行**拆开：`claude_code.tool.blocked_on_user`（`duration_ms`/`decision: accept|reject|cancelled`/`source: config|hook|user_temporary…`）与 `claude_code.tool.execution`（`duration_ms`/`success`/`error_class`）；事件 `tool_decision`（`decision`/`source`/`classifier_verdict`/`permission_mode`）与 `tool_result`（`success`/`duration_ms`）可算工具成功率与审批来源；指标 `claude_code.token.usage`、`cost.usage`、`code_edit_tool.decision`。非交互评测可用 `claude -p --output-format json|stream-json` 与 `--permission-prompt-tool`。
- **缓存命中率的口径与实验设计** `[文档描述]`（prompt-caching.md/statusline.md）：`hit_ratio` 分母 = 缓存读 + 缓存写 + 未缓存输入；区分 warm/cold、TTL 与 expected rebuild（压缩/工具结果清理）；模型/effort/fast mode/工具集变化会导致整段重建；子 Agent 独立缓存。→ 评测场景应在同一线程内固定模型/effort/上下文，逐 provider turn 记录 cached/input（勿只用线程聚合），并设“新线程冷缓存 vs 同线程热缓存”对照；空闲超过 TTL 后首轮预期重建（minimax 的 TTL/行为未知，需实测）。
- **社区如何消费这些数据** `[文档描述]`：OpenCode #13003 用户要求输入/输出/推理/缓存读写/命中率/成本及会话总计（维护者确认基础面板已上线、细分由 #6152 跟踪）；Codex #17979 上下文环消失被视为回归；报告 10 记录 Copilot V4 #5014 因 Context Limit Exceeded 终止、#4946 Agent 看似卡住无可见进度——均指向“用量与等待可见性”是真实痛点。
- **T3-Codian 的评测现状与缺口** `[源码确认/文档描述]`：R7 计划已定义 `scripts/eval/t3-eval.mjs` 与 schema `t3-codian-eval/v1`，采集 `ttftMs`、`totalMs`、`reply`、`providerTurn.tokenUsage`、`turnTokenUsage`、`cacheHitRatio = cachedInputTokens / inputTokens`、`approvalRequestAt/approvalRespondedAt/approvalLatencyMs`、命令完成、`cleanup`；`EVALUATION.md` 记录历史缺口：TTFT 未测（历史 15.5–19.8s）、5,000 笔记 p95 未打印、单次样本无分位统计；尚无“首次内容 vs 首 token”、审批等待 vs 工具执行拆分、冷/热缓存对照与拒绝审批路径。全程本地写 JSON/Markdown、不联网上报，契合零遥测定位。

## 5. 结论（Key takeaways）

- **缓存可见性是成熟 Agent 产品的“一等公民”**：Claude Code 给出每会话缓存命中率、miss 原因、预期重建与 warm/cold；OpenCode/Codex 至少给窗口 %、用量与会话累计；T3-Codian 已透传 `cachedInputTokens` 但只显示绝对值，补一个派生命中率是现有弹层内的纯文本低成本增量（`[源码确认]` `sidebar-model.ts:194`）。
- **展示口径要防误读**：Claudian 明确“用 provider 计算的 `contextTokens` 展示、不从缓存拆分重算”，并拒绝把旧模型 token 数配新窗口 `[源码确认]`；T3-Codian 若加会话累计/命中率，必须处理缺字段、换模型与 `usageStatus` 非 complete 的诚实态。
- **审批 UX 的共性是“先看懂再批准 + 可反悔 + 说清范围”**：Claude Code 把持久允许范围写进选项文案并允许 `Tab` 附评语；Copilot 一次性允许高亮、always 悬停解释规则与时长、revoke 校验和“非完整审计”免责声明；T3-Codian 卡片已含命令/风险/工作区，但缺等待时间、范围解释与 provider options 渲染（后者已由 BL-045/BL-024 覆盖）。
- **评测应把延迟与审批拆成可归因的阶段指标**：Claude Code OTel 拆分 TTFT/首内容/总时长、权限等待/工具执行与审批来源；R7 脚手架已量 TTFT、总时长、cacheHitRatio、approvalLatencyMs，下一步价值在重复采样与分位、冷热缓存对照、拒绝/取消路径。
- **体积约束下的落点**：`main.js` 余量仅 12,111 B（4.11%），上述启示宜落在现有用量弹层/审批卡文本与评测脚本内，不新增顶栏组件或图表。

## 6. 建议 BACKLOG 任务（7 项评分 + 一行理由）

> 评分：U 用户价值、I 影响范围（1–5）；E 证据可信度（0–1，按 `BACKLOG.md` 口径）；F 定位契合度（1–5）；D 开发成本、M 维护成本、R 风险（1–5）。`Priority = U × I × E × F / (D + M + R)`。

| ID | 任务 | 性质 | U | I | E | F | D | M | R | Priority | 一行理由 |
| --- | --- | --- | --: | --: | --: | --: | --: | --: | --: | --: | --- |
| CE-1 | **用量弹层显示缓存命中率**：由现有 `cachedInputTokens / inputTokens` 派生“缓存命中 X%”，缺字段或分母为 0 时保持未知态不显示；不改协议 | 证据支撑 | 4 | 3 | 0.9 | 5 | 1 | 1 | 1 | **18.00** | Claude Code `/usage` 命中率、OpenCode #13003 诉求；`sidebar-model.ts:194` 已展示缓存绝对值，纯文本增量、体量近零 |
| CE-2 | **用量弹层补会话累计用量**：解析 `turnTokenUsage`（累计 input/cached/cacheCreation/output/reasoning、`usageStatus`）或由 `providerTurns` 加总，显示“本会话累计”行；不可用/未完成时如实标注 | 证据支撑（字段来自 R7 探针） | 3 | 3 | 0.85 | 4 | 2 | 1 | 1 | **7.65** | Codex 状态栏 TotalInput/Output/UsedTokens、OpenCode 会话 cost/tokens、Claude Code Session 块均提供会话总计；需扩 `protocol-v2.ts` 解析与单测 |
| CE-3 | **审批等待与工具执行耗时可见**：待审批卡显示已等待时长；已解决请求/工具项在详情中显示“等待审批 Xs · 执行 Ys”（基于 `runtime-request.updated` createdAt/resolvedAt 与 `command_execution` 时间戳） | 部分推测（机制有据，用户价值待验） | 3 | 3 | 0.75 | 5 | 2 | 1 | 1 | **8.44** | 对齐 Claude Code `blocked_on_user` vs `tool.execution` 拆分与 R7 `approvalLatencyMs`；缓解 Copilot #4946 “看似卡住”，但需确认事件时间戳在 RPC 投影中可得 |
| CE-4 | **评测脚本升级（多轮重复 + 分位 + 阶段指标）**：重复 N≥3 次报告中位数/p95；记录首次内容延迟、审批等待 vs 工具执行、工具调用成功率、拒绝审批路径、冷/热缓存对照；字段命名对照 Claude Code OTel 便于横向比较 | 证据支撑（方法） | 4 | 3 | 0.85 | 5 | 2 | 1 | 1 | **12.75** | 补 `EVALUATION.md` 单次样本/TTFT/p95 缺口；仅改 `scripts/eval` 与文档，不动 `src/**` |
| CE-5 | **审批按钮“范围透明”**：当上游提供 `options[].label/warning/scope` 时优先渲染，如 “本会话/不再询问：`npm test *`”；无 scope 时不夸大“本会话允许”覆盖范围；含 always 悬停说明 | 证据支撑（与 BL-045/BL-024 去重） | 4 | 3 | 0.85 | 5 | 3 | 2 | 2 | **7.29** | Claude Code 仅在能展示全部允许范围时给持久选项、Copilot always 悬停列规则与时长；本质是 BL-045 的 UX 约束，宜合并推进 |

## 7. 待验证问题

1. T3 `providerTurn.tokenUsage.inputTokens` 与 `cachedInputTokens` 的包含关系是否对所有 Provider（codex/minimax、claudeAgent 等）一致（由探针数字推断为包含）`[推测]`；`turnTokenUsage` 是否也出现在 WS 事件（不仅 bounded snapshot HTTP）需在 R7 运行中核对。
2. Claude Code 文档把“输入 token 缓存占比”表述为“缓存供给的输入 token 占比”，而 `hit_ratio` 定义为 缓存读/(读+写+未缓存输入)；若 T3 要显示 `cacheCreationTokens`，需确定口径并写进 UI 说明，避免把写入当命中。
3. 审批卡等待计时依赖 `runtime-request.updated.createdAt/resolvedAt`（R7 探针 WS 事件可见），但 `protocol-v2.ts` 当前 runtime request 摘要是否保留时间戳未确认；`command_execution` 是否带开始/结束时间也未确认 `[推测]`。
4. Codex `/status` 展示文本与 Codex CLI 是否上报缓存命中率，仅通过 WebSearch 摘要与状态栏源码确认，未直连 `learn.chatgpt.com` 页面；OpenCode #6152 关闭时的最终实现范围未读评论。
5. Claudian 是否在其它 UI（如用量明细弹窗/命令）渲染缓存读写数未全仓核验（grep 仅见 provider 归一化与类型字段），本报告仅确认 `ContextUsageMeter` 不含缓存数。
6. 若未来在模型/effort 切换时提示“缓存将重建、首轮更慢更贵”（Claude Code 对 Anthropic 模型有明确文档），对 minimax/codex 等 Provider 是否成立未知，暂不作为任务 `[推测]`。
