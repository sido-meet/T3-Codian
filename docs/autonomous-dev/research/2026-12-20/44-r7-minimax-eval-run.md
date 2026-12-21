# 44 — R7 实机评测运行报告（minimax-m3.1-flash：提示缓存 / 工具调用 / 审批）

- 角色/日期：`r7-impl-run-report`（只写本报告；未改源码/配置/其它文档，未提交，未发起 live 调用）；2026-12-20；分支 `feat/autonomous-dev`；证据源为已完成的真实运行 JSON（只读复核）。[亲自验证]
- 证据等级：**[亲自验证]** 本报告对 JSON/给定运行事实的逐字段核对；**[源码确认]** 读到脚手架源码；**[文档描述]** 报告 35/36/37/41 与计划文档；**[推测]** 推断。
- 证据文件：`.autonomous-dev/eval/minimax-run-1.json`（schema `t3-codian-eval/v1`，`.autonomous-dev/` 已 gitignore，**本地证据不入库**；关键数字已在本报告复现）。不含 token/wsTicket/真实 Vault 路径。

## 1. 环境与授权

| 项 | 值 | 证据 |
| --- | --- | --- |
| 日期 | 2026-12-20（报告 `generatedAt: 2026-12-20T09:00:12.108Z`） | JSON [亲自验证] |
| 授权指令 | 用户 2026-12-20 指示用 `minimax-m3.1-flash` 做真实机器验证、搭建评测、验证 KV cache 与工具调用 | 计划 `docs/superpowers/plans/2026-12-20-r7-minimax-eval.md:4` [文档描述] |
| 平台 / Node | Windows 11 Pro for Workstations（`win32`）/ Node `v22.23.1` | JSON `config.platform/node` [亲自验证] |
| T3 Server | 本机 `0.1.18-nightly.20261219.6491`，`http://127.0.0.1:3773`，orchestration protocol `2` | JSON `server` [亲自验证] |
| Provider / 模型 | `codex` / `minimax-cn/MiniMax-M3.1-Flash` | JSON `config` [亲自验证] |
| 脚手架 | `scripts/eval/t3-eval.mjs`，报告 schema `t3-codian-eval/v1`；场景 `kv-cache,tool-approval`，`timeoutMs:120000` | JSON `schema/config` [亲自验证] |
| 配额与网络 | JSON `quotaNotice`：经本机 T3 codex provider 调用模型，**消耗用户的 T3 provider 配额**（用户要求）；harness 不读取/不存储 provider API key；仅访问回环 T3 server | JSON `quotaNotice` [亲自验证] |
| 运行模式 / 隔离 | 两个场景均为 `runtimeMode: approval-required` 新线程；脚手架在 `os.tmpdir()` 建临时项目 + `t3 project add`；未触碰真实 Obsidian Vault | JSON 场景 `runtimeMode`、计划 §隔离 [文档描述] |

## 2. 复现与运行概况

```bash
node scripts/eval/t3-eval.mjs --provider codex --model minimax-cn/MiniMax-M3.1-Flash --out .autonomous-dev/eval/minimax-run-1.json
```

- 退出码 `0`；`ok: true`；`error: null`。[亲自验证（给定运行事实）]
- `durationMs = 22417`（22.4 s）；3 条用户 dispatch / harness turn（`kv-cache` 2 + `tool-approval` 1；`tool-approval` 单轮内含工具决策与最终回复两次模型响应，`turnTokenUsage` 为累计，`providerTurn.tokenUsage` 仅最后一次响应快照）；无自动重试。[亲自验证 + 文档描述]
- 前置：本机 T3 Server 运行中、`codex` provider `ready`、目录含该模型、`t3` CLI 可用；离线自检 `--dry-run`/`--self-test`/`npx vitest run tests/t3-eval.test.ts` 不触网（见计划交付物）。[文档描述]

## 3. 结果（全部取自 `minimax-run-1.json`，比率为脚本原样 4 位小数）

### 3.1 `kv-cache` 场景（`ok: true`，新线程，持续时间 `durationMs: 9550`）

- 提示词：Turn 1 `Remember this token for my next message: KV-MARKER-7421. Reply with exactly: EVAL-TURN-1`；Turn 2 `What token did I ask you to remember? Reply with the token only.`。[亲自验证]
- 场景 checks 全 `true`：`turnsCompleted`、`turn1Reply`、`turn2Marker`、`turn2CacheHit`；Turn 1 `kvCacheObserved: null`，Turn 2 `kvCacheObserved: true`。[亲自验证]

| 轮次 | 回复（校验） | runStatus | `ttftMs`（`ttftSource: stream`, `streamed: false`） | `totalMs` | `providerTurn.tokenUsage`：input / cached / output / reasoning / `usedTokens` / `maxTokens` | `cacheCreationTokens`（providerTurn / turnTokenUsage） | `cacheHitRatio` |
| --- | --- | --- | ---: | ---: | --- | --- | ---: |
| Turn 1 | `EVAL-TURN-1`（通过） | `completed` | 6111 | 6213 | 15119 / 189 / 8 / 0 / 15127 / 950000 | `null` / `0` | `0.0125` |
| Turn 2 | `KV-MARKER-7421`（通过） | `completed` | 2302 | 2375 | 18411 / 18391 / 9 / 0 / 18420 / 950000 | `null` / `0` | `0.9989` |

- 两轮 `turnTokenUsage` 为 `usageScope: "main_agent"`、`hasSubagents: false`、`models: ["minimax-cn/MiniMax-M3.1-Flash"]`、`usageStatus: "complete"`、`reasoningTokens: 0`，数值与同轮 `providerTurn.tokenUsage` 一致（各仅一次模型响应）；`providerTurn.tokenUsageEvents = 3`（WS `provider-turn.updated` 事件次数，非模型调用次数）；`providerTurn.status: "completed"`。[亲自验证]
- **口径说明（沿用报告 36 §5）**：`cachedInputTokens` 是 T3 从 Codex app-server 透传的 provider 回报「提示缓存命中 token」（上游 Responses `usage.input_tokens_details.cached_tokens`，MiniMax 文档称 prompt cache hit tokens，自动前缀缓存），**不是**对模型内部 KV cache 块/TTL/显存状态的直接测量；Codex 将 cache read 计入 `inputTokens`，`cacheHitRatio = cachedInputTokens / inputTokens` 即缓存输入 token 占比。[文档描述 + 源码确认 36 §3]
- 观察：Turn 1 已有少量命中（189/15119，1.25%）；Turn 2 在同线程同前缀上命中 18391/18411（99.89%），与「第 1 轮输入被第 2 轮复用」的前缀缓存语义一致；`cacheCreationTokens: 0` 表示该口径未单独上报缓存写入（`providerTurn` 为 `null`、`turnTokenUsage` 为 0），**不代表未写缓存**。[推测 + 文档描述 36/37]

### 3.2 `tool-approval` 场景（`ok: true`，新线程，`durationMs: 8011`）

- 提示词：`Use the shell tool to run exactly this command: echo T3-CODIAN-TOOL-OK . Then reply with only the command output.`；回复 `T3-CODIAN-TOOL-OK`；`runStatus: completed`；`ttftMs 7515`（`stream`, `streamed: false`），`totalMs 7608`。[亲自验证]
- 审批信息：`observed: true`、`kind: "command"`、`commandSource: "turn-item"`、`harmless: true`（`harmlessReason: "allowlisted-echo"`）、`decision: "accept"`、`resolvedDecision: "accept"`、`requestsSeen: 1`、`requestsResponded: 1`；命令 `"C:\Program Files\PowerShell\7\pwsh.exe" -Command 'echo T3-CODIAN-TOOL-OK'`（`cwd: null`）。显示形式为归一化单反斜杠，原始 JSON 字符串为转义双反斜杠（语义相同）。[亲自验证]
- 时间戳：`approvalRequestAt 09:00:27.575Z` → `approvalRespondedAt 09:00:27.594Z`，`approvalLatencyMs: 19`；`resolvedAt 09:00:27.585Z`，`approvalResolveLatencyMs: 19`。注意 `resolvedAt` 早于 `approvalRespondedAt`（事件在 respond dispatch 返回前已收到），两者延迟同为 19ms。[亲自验证 + 推测（事件顺序）]
- 命令执行：`observed: true`、`status: "completed"`、`startedAt 09:00:27.569Z` → `completedAt 09:00:29.851Z`（约 2.28s，早于 accept 时间戳的 `startedAt` 反映 item 创建时刻）；`output: null`、`outputContainsMarker: null`——脚手架未从观测到的事件/快照中取得命令输出正文。[亲自验证]
- 必需 checks 全 `true`：`approvalObserved/commandHarmless/decisionAccepted/requestsAnswered/commandCompleted/replyContainsMarker/runCompleted/usageCachedReported`；`outputContainsMarker: null`（信息项，非必需，不计失败）。[亲自验证]

| 作用域（JSON 路径） | `inputTokens` | `cachedInputTokens` | `outputTokens` | 推理 token | `cacheCreationTokens` | 比率与其他 |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| `providerTurn.tokenUsage`（最后一次模型响应） | 16870 | 16640 | 11 | `reasoningOutputTokens: 0` | `null` | `cacheHitRatio 0.9864`；`usedTokens 16881`；`maxTokens 950000`；`tokenUsageEvents: 4` |
| `turnTokenUsage`（整轮累计） | 33645 | 20992 | 48 | `reasoningTokens: 0` | 0 | `turnAggregateCacheHitRatio 0.6239`；`usageStatus: "complete"`；`usageScope: "main_agent"`；`hasSubagents: false`；`models: ["minimax-cn/MiniMax-M3.1-Flash"]` |

- 观察：`turnTokenUsage.inputTokens 33645 ≈ 2 × 16.8k`，聚合了同一 provider turn 内的多次模型响应（工具调用决策 + 工具结果回传后的回答）；`providerTurn.tokenUsage` 只是最后一次响应快照，两者不可互换或交叉相除 [文档描述 37/41]。表中 `tokenUsageEvents: 4` 为同 turn 收到的 WS `provider-turn.updated` 事件次数（含中间更新与完成状态，不是模型调用次数）[源码确认 + 文档描述]。`maxTokens: 950000` 是 Codex 客户端可用窗口（1,000,000 × 95%，本机目录配置），非模型硬上限（官方 1M）[源码确认 + 文档描述 36 §3]。[亲自验证（数值）+ 文档描述]

### 3.3 清理验证

- JSON `cleanup`：`projectRemoved: true`、`projectVerified: true`、`sessionRevoked: true`、`sessionVerified: true`、`tempDirRemoved: true`、`errors: []`。[亲自验证]
- 协调者独立复查：`t3 auth session list --json` 不含本次 session id；无 `t3-codian-eval-*` 临时目录残留。[亲自验证（给定复查结论）]
- 真实 Vault 未读写（全程只在临时项目内）。

## 4. 观察与分析

- **提示缓存复用**：同线程 Turn 2 缓存输入占比 99.89%（18391/18411），对比 Turn 1 的 1.25%（189/15119）；`inputTokens` 从 15119 增至 18411（+3292，上一轮对话历史 + 回复）。只能表述为「provider 回报的提示缓存 token 命中增加」，不能写成「已验证 KV cache」[文档描述 36/41]。
- **审批非瓶颈**：脚手架侧审批往返延迟仅 19ms；命令执行约 2.28s；其余约 5.2s 含两次模型响应与调度，JSON 未拆分（`ttftMs 7515` 仍为端到端首个文本事件）。单样本，不可外推。[亲自验证 + 推测]
- **工具链路**：模型以白名单 `pwsh -Command 'echo T3-CODIAN-TOOL-OK'` 形式请求命令 → 守卫判定 harmless 并 accept → `command_execution` completed → 模型回复精确包含 `T3-CODIAN-TOOL-OK`。输出正文未出现在观测事件/快照中（`output: null`），**回复标记间接证明工具结果已回传并进入模型上下文**。[亲自验证 + 推测]
- **`streamed: false` 与 `ttftMs` 口径（重要限制）**：3 个 turn 的 `ttftSource` 均为 `stream` 但 `streamed: false`，即 `assistant_message` 事件到达时已是完整文本、没有增量更新；因此 `ttftMs`（6111/2302/7515）实际是「dispatch → 首个非空 `assistant_message` 事件」的时间，**接近端到端响应延迟而非 token 级 TTFT**。不可用 (totalMs − ttftMs) 推断解码速度。[源码确认 `scripts/eval/t3-eval.mjs:603`（`ttftFromEvents`） + 亲自验证]
- **Scenario 级 `durationMs` 分解**：场景 `durationMs` 在清理之前采集（清理在所有场景之后执行），不含清理耗时。`kv-cache` 9550 ≈ 227ms 前导 + 6213ms Turn1 + 351ms 间隔/快照 + 2375ms Turn2 + 384ms 收尾/快照；`tool-approval` 8011 ≈ 线程创建/订阅与 dispatch 前准备（约 61ms）+ 7608ms 轮时长 + 约 342ms 等待后快照与收尾；不含清理。[推测（按时间戳分解估算）+ 源码确认]
- **与探针数值差异（不得混用）**：计划文档记录的探针（Turn 1 input 16170/cached 4096；工具轮 providerTurn 16290/11068、aggregate 32047/11257/output 67/reasoning 18）与本次正式 `--out` JSON 明显不同（本次 kv Turn 1 15119/189、Turn 2 18411/18391；工具轮 16870/16640、aggregate 33645/20992/output 48/reasoning 0）。探针是探索性运行、非 harness 产物，其项目/会话/临时目录已另行清理验证；`EVALUATION.md` 与本报告**只使用本次 `--out` JSON 数字**。[亲自验证 + 文档描述 41 §2]
- **JSON 与计划/35 号设计稿的字段差异**：实际 `config` 无 `t3CliVersion`；`cleanup` 多出 `projectVerified`/`sessionVerified`；`providerTurn.tokenUsage.cacheCreationTokens` 为 `null` 而 `turnTokenUsage.cacheCreationTokens` 为 `0`；`approval.requestId` 等标识原样存在（不含凭据）。均不阻碍结论，归档时应以 JSON 为准。[亲自验证 + 文档描述 35 §2]

## 5. 局限与验证缺口

1. **单样本**：每场景 1 次运行，无重复、无 p50/p95/置信区间，不构成统计显著性；仅 Windows 11 + Node v22.23.1 + 本机 nightly `0.1.18-nightly.20261219.6491` + `codex` provider；未测 macOS/Linux、稳定版 `v0.1.17`、远端连接、`claudeAgent` 或 `MiniMax-M4`。[亲自验证 + 文档描述 41]
2. **非 Obsidian UI 验证**：脚手架经 T3 HTTP/WS RPC 直接驱动，不经过 `ObsidianT3CodeView`；插件渲染、审批卡与用量弹层未在隔离桌面实测。
3. **缓存口径**：仅观测 provider 回报的提示缓存命中 token（`cachedInputTokens`），未测长上下文/多块缓存、缓存 TTL/失效、`prompt_cache_key`、`cacheCreationTokens` 计费或实际 reasoning effort；不能写成「KV cache 已验证」；本机经 magpie 网关路由与计费币种未核实（报告 36 §4）。
4. **成本**：未计算费用/节省金额（定价随网关与币种而变，报告 36 仅列官方 list price 估算为 [推测]）；本评测只报 token。
5. **命令输出未捕获**：`commandExecution.output` 为 `null`，`outputContainsMarker` 为 `null`；仅以模型回复标记间接验证。
6. **`ttftMs` 非 token 级 TTFT**（见 §4）；未测拒绝/取消审批路径、多审批、工具失败路径。

## 6. 后续建议（候选，尚未写入 BACKLOG；供主循环去重，来源：报告 35/36/37/38/40/41）

| 候选 | 内容 | 来源 | 备注 |
| --- | --- | --- | --- |
| BL-M1（对应 41 的 BL-063/BL-064；35 中同 ID 指向长上下文变体/多 provider 矩阵，需去重） | `t3-eval` 增加 `--repeat N`（N≥5）输出每场景 TTFT/总时长/审批延迟 p50/p95，及 Context Pack 长笔记缓存效果场景（冷/热、3–5 轮） | 41 §6、35、40 | 单样本 → 分布；成本需上限控制 |
| BL-M2 | 用量透明：`src/` 解析 `providerTurns[].turnTokenUsage`，弹层显示缓存命中率（CE-1）与本轮累计/最近调用分离；对齐上游上下文口径（回滚过滤、native-fork transfer、compaction 优先） | 37 §5、40 CE-1/CE-2 | 纯文本增量，注意 `main.js` 余量 12,111 B |
| BL-M3 | 工具审批行为矩阵：decline/cancel、多 kind、单轮多次审批、`approvalLatencyMs` 分布（BL-065） | 41 §6 | 当前仅白名单 echo accept 路径 |
| BL-M4 | 若上游支持流式增量：记录真正首 token/首内容延迟（区分 OTel 的 `ttft_ms` 与 `first_content_ms`）；同时捕获 `command_execution.output` 正文 | 35 §7、40 §4、本报告 §4 | 取决于 provider/事件是否推送增量 `assistant_message` |
| BL-M5 | 路由/计费元数据只读核实（magpie 上游、币种、usage 透传、实际 effort） | 36 §7 M2 | 需用户允许查网关配置/账单 |
| BL-M6 | 会话恢复成功率度量（BL-066） | 41 §6 | 与 GOAL 核心工作流对齐 |

## 7. 结论

- 正式实机运行成功：`ok: true`、exit 0、3 条用户 dispatch / harness turn、总时长 22417ms；清理五项全部 `true` 且独立复查无残留。[亲自验证]
- 两轮对话第 2 轮提示缓存命中 18391/18411（0.9989），首轮 189/15119（0.0125）；工具轮审批往返 19ms、命令完成、回复含精确标记；聚合缓存 20992/33645（0.6239）。[亲自验证]
- 该结果应作为**本计划/本轮统一脚手架下的首次实机评测基线**（历史 TTFT 15.5–19.8s 口径不同，不可直接比较），但受单样本、非 UI、`streamed=false` 导致 TTFT≈端到端延迟、命令输出未捕获等限制约束；不得表述为「KV cache 已验证」「费用节省」或统计显著的性能改善。[亲自验证 + 文档描述 41 §3]
