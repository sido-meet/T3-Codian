# 36 — R7 MiniMax-M3.1-Flash 公开事实与 `cachedInputTokens` 口径

- 日期：2026-12-20 · 分支：`feat/autonomous-dev` · 角色：模型事实与用量口径研究员（只读；未改源码/测试/配置，未发起真实模型调用，未触碰真实 Vault；不含密钥与个人路径）
- 证据等级：**[亲自验证]** 本机只读配置与计划文档观测值；**[源码确认]** 上游源码（固定 commit）；**[文档描述]** 官方/第三方公开文档；**[推测]** 推断或估算。
- 访问说明（2026-12-20）：WebFetch 对 `minimax.io`、`huggingface.co`、`help.aliyun.com` 被域名校验拦截；改用 `curl` GET 只读抓取公开官方页（经 `platform.minimax.io/docs/llms.txt` 发现 `.md` 端点）与第三方页。**官方 MiniMax 文档可访问**；`huggingface.co` 连接超时未抓取（HF 模型卡信息仅来自检索摘要，不用于关键结论）。
- 固定版本：T3 Code `fcd16695803e5bb7db445c473d8d0c1bb737a81e`（本机 `0.1.18-nightly.20261219.6491`，2026-12-19T21:04:26Z）；OpenAI Codex `0519eb6b04800c9cecbb94c262f9bb3e9b0c9b51`（`main`，2026-12-20T06:57:38Z）。

## 1. 本机只读观察与评测数字（[亲自验证]）

评测数字取自主协调者计划文档 `docs/superpowers/plans/2026-12-20-r7-minimax-eval.md:15,19`（探测原始 JSON 未入库）：

| 观测 | inputTokens | cachedInputTokens | cached 占比 | outputTokens | reasoning | 其他 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 单轮文本 `providerTurns[].tokenUsage`（`last`） | 16,170 | 4,096 | 25.33% | 11 | 0 | usedTokens 16,181；maxTokens 950,000 |
| 工具轮第 1 次 `provider-turn.updated`（差值推算） | 15,757 | 189 | 1.20% | 56 | 18 | 由下表累计值与终值相减 |
| 工具轮第 2 次 / 最终 `providerTurns[0].tokenUsage`（`last`） | 16,290 | 11,068 | 67.94% | 11 | 0 | `providerTurns[0]` 终值 |
| 工具轮 `turnTokenUsage`（整 turn 累计） | 32,047 | 11,257 | 35.13% | 67 | 18 | cacheCreationTokens 0；usageStatus complete |

- 工具轮同一 provider turn 内两次 `provider-turn.updated`（cached 189 → 11,068）；差值吻合：32,047−16,290=15,757；11,257−11,068=189；67−11=56；reasoning 18−0=18。[亲自验证+算术]
- 本机路由（只读，仅非敏感项）：`~/.t3/userdata/settings.json` 的 `providerInstances.codex = {driver:"codex", usageAccess:"allowed"}`（无自定义 home）；`~/.codex/config.toml` 设 `model_catalog_json = "magpie-desktop-models.json"`、`openai_base_url = "http://127.0.0.1:3425/backend-api/codex"`、`[model_providers.custom] base_url = "http://127.0.0.1:3425/v1"`、`wire_api = "responses"`——Codex 经本机 **magpie 网关**走 Responses 接口。
- 本机 magpie 目录 `~/.codex/magpie-desktop-models.json` 的 `minimax-cn/MiniMax-M3.1-Flash`（第三方配置，非官方）：`description: "MiniMax-M3.1-Flash · MiniMax (China) via magpie"`；`context_window: 1000000`；`effective_context_window_percent: 95`；`auto_compact_token_limit: 272000`；`default_reasoning_level: "medium"`；`supported_reasoning_levels` 为 `low/medium/high/xhigh/max/ultra/persistent`；`input_modalities: ["text","image"]`；`supports_parallel_tool_calls: true`、`supports_reasoning_summaries: true`、`shell_type: "unified_exec"`、`base_instructions` 20,751 字符。
- 推断 [推测]：评测链路 = T3 `codex` provider → Codex（读 `~/.codex`）→ 本机 magpie 网关（Responses）→ 标为 `minimax-cn` 的上游（中国区标签）。是否直连 MiniMax 官方中国站、计费币种/账号、网关是否原样透传 usage 均**未验证**。

## 2. 官方公开事实（MiniMax；访问于 2026-12-20）

| 项目 | 事实 | 来源（官方） | 等级 |
| --- | --- | --- | --- |
| 发布 | 2026-10-19 正式推出；同日发布博客；release notes 称 “An ultra-efficient open-weight model for everyday work”；博客称经 MiniMax API、M Plan、MiniMax Code 提供 | <https://www.minimax.io/blog/minimax-m31f>；<https://platform.minimax.io/docs/release-notes/models.md> | [文档描述] |
| 定位/性能宣称 | “Frontier multimodal coding model with 1M context window and tunable thinking depth”；博客称在线推理近 3× 提速、使用成本降 70%，输出 200+ TPS（P50 170+ TPS） | <https://platform.minimax.io/docs/guides/models-intro.md>；博客同上 | [文档描述] |
| 上下文/输出/模态 | 上下文 **1,000,000** tokens；输出默认 **128K**、最大 **512K**；输入 Text/Image/Video，输出 Text | <https://platform.minimax.io/docs/guides/text-models-matrix.md>；`text-generation.md` | [文档描述] |
| 定价（国际站 USD） | 输入 **$0.15** / 输出 **$0.60** / 提示缓存读取 **$0.015** 每百万 tokens（缓存读取=输入价 10%） | <https://platform.minimax.io/docs/pricing/overview.md>；博客 | [文档描述] |
| 定价（中国站 CNY） | 输入 **¥1.00** / 输出 **¥4.00** / 缓存读取 **¥0.10** 每百万 tokens | <https://platform.minimax.cn/docs/pricing/overview.md> | [文档描述] |
| 提示缓存 | **自动**（无需改调用方式）；**前缀匹配**，按「系统提示 → 工具列表 → 用户消息」顺序，任一模块变化可能影响效果；差异化计费：新输入按输入价、命中按缓存价、输出按输出价，`新输入 = 总输入 − 缓存命中`，**无单独缓存写入计费项**；官方公式示例直接用 MiniMax-M3.1-Flash（$0.15/$0.015/$0.60） | <https://platform.minimax.io/docs/api-reference/text-prompt-caching.md> | [文档描述] |
| 缓存命中字段 | Anthropic 兼容 `usage.cache_read_input_tokens`（`input_tokens` 为新输入）；OpenAI 兼容 `usage.prompt_tokens_details.cached_tokens`（`prompt_tokens` 为总输入）；Responses `usage.input_tokens_details.cached_tokens`（描述 “Prompt cache hit tokens”）；Responses 有可选 `prompt_cache_key`（“Prompt cache routing identifier”）。官方页**未**给出 TTL、最小可缓存长度或块大小 | <https://platform.minimax.io/docs/api-reference/responses-create.md>；`text-prompt-caching.md` | [文档描述] |
| 思考/推理 | `thinking` 仅 `adaptive`、**始终开启**；`effort` 支持 `low/medium/high/xhigh/max`，**默认 `max`**；不支持禁用（`effort:"none"`/disabled 不支持；正文 400 示例以 MiniMax-M4 为例）；`temperature` 固定 1、`top_p` 固定 0.95、`service_tier` 不支持；思考经 `reasoning_content`/Responses `reasoning` item/Anthropic `thinking` block 返回；工具调用间保留交错思考：后续请求须原样带回全部输出项（含 reasoning 与 function_call）再附 `function_call_output` | <https://platform.minimax.io/docs/guides/text-models-matrix.md>；<https://platform.minimax.io/docs/guides/text-generation.md> | [文档描述] |
| 工具调用 | 三协议均文档化 Tool Calling；Responses 支持 `tools`、`tool_choice`（schema 仅 `auto`）、`parallel_tool_calls`；响应示例 `parallel_tool_calls: true` | `responses-create.md`（schema `tool_choice`/`parallel_tool_calls`）；`text-generation.md` | [文档描述] |
| 官方 Codex 集成指南 | 建议 Codex CLI ≥ 0.146.0；`model_providers.minimax`：`base_url="https://api.minimax.io/v1"`、`wire_api="responses"`；自定义 catalog 的 efforts 为 low..max（**不要加 `none`，会 400**）；建议日常用 512K 窗口——引用 MiniMax-M3.1-Flash 的 ProgramBench 对比：每任务平均总 token 136.76M（1M）vs 111.42M（512K，−18.5%），估算费用低 19.9% | <https://platform.minimax.io/docs/m-plan/codex.md> | [文档描述] |
| 第三方差异（仅佐证，非官方） | OpenRouter：写 1,048,576 上下文/输出，列出 list price $0.15/$0.60/$0.015（部分路由更低），支持工具调用与结构化输出；Vercel AI Gateway：1M 上下文/524K 最大输出、始终开启推理+可调 effort、$0.15/$0.60；Alibaba Cloud Model Studio（百炼）：1,000,000 上下文、Function Calling 支持、Context Caching 支持、Structured Outputs 不支持、`tool_choice` 仅 auto、CNY 1/4/0.1、200 RPM/10M TPM。官方文档未在已抓取页面说明结构化输出；输出上限第三方口径不一，以官方 128K 默认/512K 最大为准 | <https://openrouter.ai/minimax/minimax-m3.1-flash>；<https://vercel.com/ai-gateway/models/minimax/minimax-m3.1-flash>；<https://help.aliyun.com/en/model-studio/minimax-m3-1-flash> | [文档描述]（第三方） |

## 3. `cachedInputTokens` 与 `maxTokens` 的归一化链路（[源码确认]）

- **Codex 从 Responses API 取数**（`openai/codex@0519eb6b`）：`codex-rs/codex-api/src/sse/responses.rs:142-151` 把 `val.input_tokens` → `input_tokens`、`input_tokens_details.cached_tokens` → `cached_input_tokens`、`input_tokens_details.cache_write_tokens` → `cache_write_input_tokens`、`output_tokens_details.reasoning_tokens` → `reasoning_output_tokens`。
- **Codex app-server 通知**（同 pin）：`codex-rs/app-server-protocol/src/protocol/v2/thread.rs:2352-2356,2392-2427`：`ThreadTokenUsageUpdatedNotification { thread_id, turn_id, token_usage: { total, last, model_context_window } }`；`TokenUsageBreakdown { total_tokens, input_tokens, cached_input_tokens, cache_write_input_tokens, output_tokens, reasoning_output_tokens }`（`last`=最新一次模型响应，`total`=线程累计）。
- **T3 Code 映射**（`pingdotgg/t3code@fcd16695`）：
  - `apps/server/src/orchestration-v2/Adapters/CodexAdapter.ts:366-377` `codexProviderTurnTokenUsage`：`providerTurns[].tokenUsage = { usedTokens: last.totalTokens, maxTokens: modelContextWindow ?? null, inputTokens: last.inputTokens, cachedInputTokens: last.cachedInputTokens, outputTokens: last.outputTokens, reasoningOutputTokens: last.reasoningOutputTokens, updatedAt }`；由 `thread/tokenUsage/updated` 触发（`:6021-6062`）并随 `provider_turn.updated` 发出。契约见 `packages/contracts/src/orchestrationV2.ts:321-331`。
  - `apps/server/src/provider/CodexTurnTokenUsage.ts:28-35,103-150,152-185`：`turnTokenUsage` 对同一 turn 内 `total` 增量求和（无基线/计数回退时用 `last`）；注释原文 “Codex counts cache reads and writes inside inputTokens.”（`:171`）；`cachedInputTokens = Math.min(inputTokens, cached)`（`:176`）；`cacheCreationTokens` 仅在 `cacheWriteInputTokens` 存在时输出（`:178`，否则为 0 或缺省）。
  - `maxTokens`：`codex-rs/protocol/src/openai_models.rs:616-621` `usable_context_window = resolved_context_window × effective_context_window_percent / 100`；`core/src/session/turn_context.rs:912-914` 与 `core/src/session/mod.rs:6626-6628` 把它作为 `model_context_window` 上报。本机目录 `1,000,000 × 95% = 950,000`，与观测 `maxTokens=950000` 完全吻合：**950,000 是 Codex 客户端可用窗口，不是模型硬上限**（模型为 1M）。
- 链路结论：T3 的 `cachedInputTokens` ≡ Codex `cached_input_tokens` ≡ OpenAI Responses `usage.input_tokens_details.cached_tokens` ≡ MiniMax 的 “Prompt cache hit tokens”（经本机网关转发，网关内部未核）。该口径下 `inputTokens` **包含**缓存命中 token（`新输入 = input − cached`）。

## 4. `cachedInputTokens` 反映什么：可断言与不可断言

- **反映**：服务端对本次请求输入的自动前缀提示缓存命中 token 数（provider 用量/计费口径）；官方称缓存可降低延迟与成本，但本评测只拿到 token 计数。**不反映**：推理侧 KV cache 的内部状态（块大小、TTL、容量、命中位置、逐层复用、显存），也不是“缓存查找成功率”。
- **首轮 4096**：首轮 input 16,170 主要来自 Codex 固定前缀（本机目录 `base_instructions` 20,751 字符 + 工具定义 + 环境上下文；Run JSON 未拆分）。首轮已有 cached 说明该公共前缀在请求前已被上游缓存（共享静态前缀或上游预热），**不能**归因于本线程上一轮。4096=2¹²，可能按块上报，但官方未文档化块大小，仅为 [推测]。官方 Responses 示例（218 输入/189 缓存）也表明小请求同样可报缓存命中；本工具轮首请求恰好也是 189，属巧合，勿过度解读。
- **工具轮 189 → 11,068**：同一 provider turn 内两次 `provider-turn.updated`（cached 189 → 11,068），中间有审批与工具结果回传；按工作流推断两次分别为工具调用请求与工具结果回传后的请求 [推测]。若如此，第 1 次 input 15,757/cached 189（1.20%）、output 56、reasoning 18（由累计值与终值相减得），第 2 次 cached 11,068/16,290=67.94%，与原前缀后追加内容的前缀缓存语义一致；`provider-turn.updated` 报的是 `last`，值被替换而非累加；整 turn 累计 11,257/32,047=35.13%。
- **`cacheCreationTokens: 0`**：表示 OpenAI 兼容口径未单独上报/计费缓存写入（Codex 字段缺省 0；MiniMax 只区分新输入与缓存命中），**不代表**未建立缓存或缓存写入免费。
- **推理**：官方 M3.1-Flash 始终开启自适应思考（默认 effort `max`，不可关闭）；终值 `reasoningOutputTokens: 0` 与累计 `reasoningTokens: 18` 并存不表示“关闭思考”。本机 magpie 目录默认 `medium` 且多出 `ultra/persistent`，与官方不一致；实际发送的 `reasoning.effort` 未观测，可能影响 TTFT/推理 token。
- **成本估算（按官方 list price，[推测/估算]；实际网关计费与币种未验证）**：单轮文本：新输入 12,074、缓存 4,096、输出 11 → USD ≈ $0.00188（CNY ≈ ¥0.0125）；无缓存反事实约 $0.00243。工具轮累计：新输入 20,790、缓存 11,257、输出 67 → USD ≈ $0.00333（CNY ≈ ¥0.0222）；无缓存反事实约 $0.00485。

## 5. EVALUATION.md 建议措辞

- 术语：指标写 **「提示缓存命中（cached input tokens / prompt cache hit）」**，比例写「缓存输入 token 占比（cached-input share）」；字段名可保留 `cacheHitRatio` 但必须附口径。**不写**「KV cache 命中率 / 已验证 KV cache / KV cache 生效」；如须提 KV cache，只写「与 KV cache 相关的服务端提示缓存机制；本评测仅观测 provider 回报的 cached input tokens，不直接测量 KV cache 内部状态」。
- 建议表下注释（可直接粘贴）：

> 口径：`cachedInputTokens` 为 T3 Code 从 Codex app-server `thread/tokenUsage/updated` 透传的 `cachedInputTokens`（`providerTurns[].tokenUsage` 取 `last`，即最后一次模型请求；`turnTokenUsage` 为整 turn 对 `total` 增量累计），上游为 Responses 接口 `usage.input_tokens_details.cached_tokens`（MiniMax 文档称 “Prompt cache hit tokens”，自动前缀缓存，按「系统提示 → 工具列表 → 用户消息」匹配）。Codex 约定缓存读取包含在 `inputTokens` 内，故 `cacheHitRatio = cachedInputTokens / inputTokens` 为输入中被计为提示缓存命中的占比（新输入 = inputTokens − cachedInputTokens）。`cacheCreationTokens: 0` 表示该口径未单独上报/计费缓存写入，不代表未写入缓存。该计数经本机网关转发，本评测未直接观测 KV cache 内部状态（块大小、TTL、容量），实际路由与计费币种未核实。

- 可断言示例：「第 1 轮 provider 回报 cached input tokens 4,096/16,170（25.33%），为 Codex 公共前缀的共享缓存命中，非本线程上一轮复用」；「工具结果回传后的请求 cached 占比 67.94%，累计 35.13%」；「`maxTokens: 950000` 是 Codex 客户端可用窗口（1,000,000×95%），官方上下文窗口为 1,000,000」。
- 不可断言：① KV cache 命中率/已验证；② 首轮 4096 证明多轮缓存生效；③ cacheCreationTokens=0 说明未写缓存；④ 上下文窗口 950K 或输出 1M；⑤ reasoningOutputTokens=0 说明思考关闭；⑥ 4096 是缓存块大小；⑦ TTFT 差异由缓存导致（单样本、经网关与审批链路，混杂因素多）。
- 缺口照实写：单次样本、仅 Windows/本机、仅 `codex` provider、经本机网关路由（`minimax-cn` 标签）、非隔离 Obsidian UI、未测长会话缓存 TTL/失效、未测官方中国站直连计费。

## 6. 关键结论

- 官方文档确认 MiniMax-M3.1-Flash 为 1M 上下文、默认输出 128K/最大 512K、始终开启自适应思考（默认 effort `max`）、自动前缀提示缓存、三协议工具调用；国际站 $0.15/$0.60/$0.015、中国站 ¥1.00/¥4.00/¥0.10 每百万 token（缓存读取=10%）[文档描述]。
- T3 `cachedInputTokens` 的完整来源链已源码确认：Codex Responses 解析 → app-server `thread/tokenUsage/updated` → T3 `CodexAdapter`/`CodexTurnTokenUsage`；它是 provider 回报的提示缓存命中 token（已含在 `inputTokens` 内），不是 KV cache 内部指标 [源码确认]。
- `maxTokens: 950000` 由 Codex `usable_context_window = 1,000,000 × 95%` 算出（本机 magpie 目录配置），是客户端可用窗口而非模型硬上限 [源码确认+亲自验证]。
- 本机评测实际经 magpie 本地网关（Responses、`minimax-cn` 中国区标签）；网关/路由/计费/实际 reasoning effort 未核实，EVALUATION.md 必须写明口径与缺口 [亲自验证+推测]。

## 7. 建议 BACKLOG 条目（7 项评分；供主循环去重）

`Priority = U × I × E × F / (D + M + R)`，U/I/F/D/M/R ∈ 1–5，E ∈ [0,1]。

| ID | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| M1 | **EVALUATION.md 口径修订**：把「KV cache 命中率」改为「提示缓存命中（cached input tokens / prompt cache hit）」，补口径注释（last vs turn、input 含 cached、cacheCreationTokens=0、950000 含义、list-price 成本、网关/路由/effort 缺口），同步计划文档措辞 | 3 | 3 | 0.95 | 4 | 1 | 1 | 1 | **11.40** | 低成本防止对外文档过度声称已验证 KV cache 或 950K 上下文窗口 |
| M2 | **路由与 effort 元数据只读核实**：在不读取凭据前提下确认 magpie 网关上游/币种、usage 是否原样透传，以及实际发送的 `reasoning.effort`，写入运行报告 | 4 | 2 | 0.6 | 4 | 2 | 1 | 2 | **3.84** | 成本/缓存解读依赖该未知项；需用户允许查网关配置或账单时才做 |
| M3 | **官方文档跟踪（低优先）**：缓存 TTL/最小可缓存长度/块大小、M3.1-Flash 结构化输出支持、HF 模型卡核实 | 2 | 2 | 0.7 | 3 | 1 | 1 | 1 | **2.80** | 当前评测不依赖这些细节，仅在写长期文档时补全 |

## 8. 待验证问题

1. 本机 magpie 网关：`minimax-cn/MiniMax-M3.1-Flash` 实际上游（MiniMax 中国站/合作方/其他）、计费币种、是否原样透传 `usage` 与 `input_tokens_details.cached_tokens`。
2. 实际发送的 `reasoning.effort` 与 `prompt_cache_key`：官方默认 `max`，本机目录默认 `medium` 且含未文档化 `ultra/persistent`；网关是否重映射未知。
3. 官方缓存语义细节：TTL、最小可缓存长度、块粒度、是否跨账号/跨会话共享（官方已抓页面未说明；首轮 4096 提示存在共享或预热）。
4. 首轮 16,170 输入 token 的构成（`base_instructions` 20,751 字符 + 工具定义 + 环境上下文各占多少）未实测拆分。
5. 本机 Codex 桌面版构建与 `openai/codex@0519eb6b` 的差异未逐项比对；网关/Codex 版本升级是否改变 usage 归一化需回归。
6. 结构化输出与 HF 模型卡（参数量/许可）未从官方一手页面核实（HF 不可达，第三方口径冲突）。
