# 34 — R7 评测脚手架协议笔记（WS Effect RPC v2 + HTTP bounded snapshot）

- 日期：2026-12-20 · 角色：`r7-protocol-scout`（只读）· 分支：`feat/autonomous-dev` @ `48e6126`
- 范围：为 `scripts/eval/t3-eval.mjs`（零依赖 Node 22 ESM）提供实现级协议规格；未改源码/测试/配置，未联网、未调用 `t3`，未触碰真实 Vault。
- 来源：协调者探针（`docs/superpowers/plans/2026-12-20-r7-minimax-eval.md:9-22`，下称「探针」）；`src/t3/{rpc,rpc-backend,protocol-v2,backend,auth,discovery,connection,transcript,session}.ts`；`tests/{rpc,rpc-backend,protocol-v2,mock-server-e2e,connection,chat-integration,transcript}.test.ts`；`research/2026-12-20/{08,21,22}-*.md`；本机 `node -v`=`v22.23.1`，`WebSocket`/`MessageEvent`/`fetch`/`AbortSignal.timeout`/`crypto.randomUUID` 均为全局 function `[亲自验证 2026-12-20]`。
- 证据等级：`[亲自验证]` 本机实测；`[源码确认]` 仓库代码/测试；`[文档描述]` 探针/既有报告；`[推测]` 推断。

## 1. 认证 + WS 引导（按顺序）

1. **发现**：读 `<T3CODE_HOME 或 ~/.t3>/userdata/server-runtime.json`（回退 `userdata/dev/server-runtime.json`），校验 `pid` 存活、`origin` 为回环（`127.0.0.1`/`localhost`/`[::1]`），再匿名 `GET /.well-known/t3/environment` 要求 `orchestrationProtocolVersion===2` 且有 `environmentId`/`serverVersion`；`capabilities` 用于协商（`threadStop`、`wsAckWindow` 等）`[源码确认 src/t3/discovery.ts:234-307；src/t3/remote.ts:4-39]`。探针：`127.0.0.1:3773`、协议 2 `[文档描述 探针 L9]`。
2. **签发会话**：`t3 auth session issue [--base-dir <T3CODE_HOME 非默认时>] --ttl 15m --scope orchestration:read --scope orchestration:operate --label t3-codian-eval-<ts> --json` → JSON 含 `sessionId`、`token`、`scopes`、`expiresAt`（plugin 读 `token`/`sessionId`/`expiresAt` 并传 `--base-dir`）`[文档描述 探针 L21；源码确认 src/t3/auth.ts:213-232；src/t3/discovery.ts:198-216]`。可选但推荐：`GET /api/auth/session`（Bearer）核对 `authenticated:true`、scope 与 `expiresAt` `[源码确认 src/t3/auth.ts:155-179]`。
3. **WS ticket**：`POST /api/auth/websocket-ticket/rpc`（Bearer，无 body）→ `{ticket, expiresAt?}`；HTTP 404 回退 `POST /api/auth/websocket-ticket`；其它非 2xx 失败 `[源码确认 src/t3/rpc-backend.ts:253-266；tests/rpc-backend.test.ts:162-167；expiresAt 见 research/22:38]`。ticket TTL 5 分钟 `[源码确认 research/21:53 引上游 SessionStore.ts:493]`；mock 升级后即删除 ticket（每连接一张新票）`[源码确认 tests/mock-server-e2e.test.ts:147]`。
4. **WS 连接**：`ws://<origin-host>/ws?orchestrationProtocol=2&wsTicket=<ticket>`（https→wss），连接超时 10s `[源码确认 src/t3/rpc-backend.ts:34,268-320]`。旧 `T3Connection.socketUrl()` 参数顺序相反且 POST `/api/auth/websocket-ticket` 带 `{}` body；服务端按名取参，顺序无关 `[源码确认 src/t3/connection.ts:83-93；tests/mock-server-e2e.test.ts:139-142]`。
5. **撤销**：`t3 auth session revoke [--base-dir <home>] <sessionId>`（5s 超时、失败忽略）`[源码确认 src/t3/auth.ts:329-332]`。

| 帧 | 方向 | 形态与规则 |
| --- | --- | --- |
| `Request` | C→S | `{_tag:"Request", id:"1", tag, payload, headers:[]}`；`id=String(++nextId)`（十进制字符串），服务端用 `String(frame.requestId)` 归一 `[源码确认 src/t3/rpc.ts:113,129,94；tests/rpc.test.ts:18-20]` |
| `Chunk` | S→C | `{_tag:"Chunk", requestId, values:[...]}`；`values` 必须是数组，逐元素回调 `onChunk`；**每帧只回一个** `Ack`（非每元素）`[源码确认 src/t3/rpc.ts:97-101；tests/rpc.test.ts:133-141]`；非数组→断开 `[源码确认 rpc.ts:98；tests/rpc.test.ts:85]` |
| `Ack` | C→S | `{_tag:"Ack", requestId}`；descriptor 能力 `wsAckWindow=4`，plugin 逐 Chunk 立即 Ack（未确认数≤1）`[源码确认 rpc.ts:100；research/08:9,54；research/21:33]` |
| `Exit` | S→C | `{_tag:"Exit", requestId, exit:{_tag:"Success", value} \| {_tag:"Failure", cause}}`；Success→resolve(value)；Failure→reject（取首个 `Fail.error.detail ?? message` 并脱敏，否则通用拒绝文案）`[源码确认 rpc.ts:17-29,102-107；tests/rpc.test.ts:144-181]` |
| `Ping`/`Pong` | 双向 | 服务端 JSON `Ping`→客户端回 `{_tag:"Pong"}`；客户端每 15s 发 JSON `Ping`，10s 内无 `Pong` 即 `close()` `[源码确认 rpc.ts:56-61,91-92；tests/rpc.test.ts:21-23,37-47]` |
| `Interrupt` | C→S | `{_tag:"Interrupt", requestId}`：取消/超时/退订时发送，本地立即 reject 并删 pending；迟到帧被忽略 `[源码确认 rpc.ts:115-121,102-103；tests/rpc.test.ts:96-109,139-145]` |
| `Defect` | S→C | 任意 `Defect` 帧→关闭整条连接并 reject 全部 pending `[源码确认 rpc.ts:93,75-83；tests/rpc.test.ts:84]` |
| 包络 | — | `event.data` 必须是字符串；JSON 可为**单帧或帧数组**；非 JSON/非字符串/异常帧→关连接；未知 `_tag` 与无匹配 requestId 的帧被忽略 `[源码确认 rpc.ts:75-83,94-96；tests/rpc.test.ts:21,50-66,80-94]` |

- 超时：非流式 `request()` 15s 后 `Interrupt`+reject；带 `chunk` 的订阅无 RPC 层超时（harness 自设总超时）`[源码确认 src/t3/rpc.ts:135,140-145]`。HTTP 默认 10s `AbortSignal.timeout`、`credentials:'omit'`、`redirect:'error'` `[源码确认 src/t3/rpc-backend.ts:217-243]`。
- 可选预检：`rpc.request('server.getConfig', {})` → Exit Success `{providers}`，可按 `instanceId`/`models[].slug` 校验目标模型存在 `[源码确认 src/t3/rpc-backend.ts:870-883；探针 L10]`。

## 2. `orchestration.dispatchCommand` 载荷（含响应）

- 通用：`rpc.request('orchestration.dispatchCommand', command)`；Success value=`{sequence}`（数字），plugin 归一为 `{sequence?}` `[源码确认 src/t3/rpc-backend.ts:1005-1021；tests/mock-server-e2e.test.ts:330；tests/rpc-backend.test.ts:142-144]`。`commandId`/`threadId`/`messageId`/`requestId` 均为字符串，`threadId`/`messageId` 客户端 `randomUUID()` 生成 `[源码确认 src/t3/rpc-backend.ts:156,1033；src/t3/backend-manager.ts:409-410]`。`toWireModelSelection` = `{instanceId, model, options?}`（`options` 非空才带）`[源码确认 src/t3/rpc-backend.ts:93-99]`。
- 旧 `ChatSession.messageCommand` 额外带 `deliveryIntent:'auto'`；`RpcBackend` 与探针均不带，**以 `RpcBackend` 为准** `[源码确认 src/t3/session.ts:9-14；src/t3/rpc-backend.ts:1063-1074]`。

```jsonc
// thread.create (rpc-backend.ts:1039-1053): commandId = `${commandId}:create`; title = 折叠空白 ≤80 字符
{ "type":"thread.create","commandId":"<uuid>:create","threadId":"<uuid>","projectId":"<id>","title":"<title>",
  "modelSelection":{"instanceId":"codex","model":"minimax-cn/MiniMax-M3.1-Flash"},
  "runtimeMode":"approval-required","interactionMode":"default","branch":null,"worktreePath":null,
  "createdBy":"user","creationSource":"web" }
// message.dispatch (rpc-backend.ts:1063-1074): modelSelection 仅在传入时附带; attachments 恒为 []
{ "type":"message.dispatch","commandId":"<uuid>","threadId":"<uuid>","messageId":"<uuid>","text":"<text>",
  "attachments":[],"modelSelection":{"instanceId":"codex","model":"..."},
  "dispatchMode":{"type":"start_immediately"},"createdBy":"user","creationSource":"web" }
// runtime-request.respond (rpc-backend.ts:1149-1163; decision 类型 backend.ts:227-234)
{ "type":"runtime-request.respond","commandId":"<uuid>","threadId":"<uuid>","requestId":"<req-id>","decision":"accept" }
```

- `decision ∈ accept|acceptForSession|acceptAlways|decline|cancel`；`feedback` 仅在 `decline` 且缓存的 `supportsFeedback===true` 时发送；`answers` 可选 `[源码确认 src/t3/rpc-backend.ts:1150-1162；src/t3/backend.ts:227-234]`。探针实测 `runtime-request.respond` 仅带 `commandId/threadId/requestId/decision` 即成功 `[文档描述 探针 L19]`。
- 可选清理：`thread.stop` `{type,commandId,threadId,reason}`（仅 `capabilities.threadStop===true`）；否则 `run.interrupt` `{type,commandId,threadId,runId,reason,holdQueue:true}` `[源码确认 src/t3/rpc-backend.ts:1080-1102]`。
- 写失败语义：传输失败（错误文本含 连接/发送/超时/中断）在 plugin 视为 `UncertainWriteError`，**禁止盲目重发**；重试复用同一 `commandId`/`messageId`，并先用 bounded snapshot 核对 `messageId` 是否已落库 `[源码确认 src/t3/rpc-backend.ts:106-109,983-999,1016-1019；tests/rpc-backend.test.ts:545-574]`。

## 3. `orchestration.subscribeThread` 与回合结束判定

- **订阅载荷**：`{threadId, acceptBoundedSnapshot:true, acceptCompactTurnItems:true, acceptDeferredWork:true, requestCompletionMarker:true}`；仅续订且 `lastSequence>0` 时加 `afterSequence` `[源码确认 src/t3/rpc-backend.ts:554-562]`。旧 `ChatSession` 只发 `{threadId}`，不要照抄 `[源码确认 src/t3/session.ts:67]`。
- **时序（探针已验证）**：`thread.create` → `subscribeThread` →（可选等首个 `snapshot`/`synchronized`）→ `message.dispatch`；清理用 `unsubscribe()`（发 `Interrupt`）+ `rpc.close()` `[文档描述 探针 L17；源码确认 rpc.ts:115-121,147-151]`。

| chunk `kind` | 形态 | 语义（`reduceThreadStreamItem`，protocol-v2.ts:823-1042） |
| --- | --- | --- |
| `snapshot` | `{kind:"snapshot", snapshotSequence, projection:{...}}`，字段**平铺**在 chunk 上（不是 `chunk.snapshot`） | 重置投影；比当前 `lastSequence` 旧的快照被忽略；清空 `seenEventIds` `[源码确认 protocol-v2.ts:831-840,723-794；tests/protocol-v2.test.ts:451-465；tests/mock-server-e2e.test.ts:310-321]`。仅 shell 快照是 `chunk.snapshot` 嵌套 `[源码确认 rpc-backend.ts:447-449]` |
| `synchronized` | `{kind:"synchronized"}` | 初始回放结束；此前须已有 `snapshot`，否则忽略 `[源码确认 protocol-v2.ts:846-853]` |
| `event` | `{kind:"event", sequence, event:{id,type,payload}}` | `sequence<=lastSequence` 丢弃；重复 `event.id` 丢弃；**不连续序号不算缺口**（10→25 合法）；无 `event.id` 时仅按 sequence 去重 `[源码确认 protocol-v2.ts:855-874；tests/protocol-v2.test.ts:471-483]` |
| `unknown-event` | `{kind:"unknown-event", sequence}` | 仅前移游标 `lastSequence=sequence` `[源码确认 protocol-v2.ts:860-863；tests/protocol-v2.test.ts:485-487]` |
| `snapshot-required` | `{kind:"snapshot-required"}` | 触发 HTTP bounded 重同步（§5）；重同步中再收到则忽略（并发只请求一次）；期间 event/unknown-event 缓存后重放 `[源码确认 protocol-v2.ts:842-844；rpc-backend.ts:605-663,665-705；tests/rpc-backend.test.ts:986-1035]` |

- **活跃状态**：`ACTIVE_RUN_STATUSES = preparing|queued|starting|running|waiting`，其余视为终态（测试/探针观测 `completed`、`interrupted`、`failed`、`cancelled`）。`waiting` 是活跃态（等待审批），**不能**当作回合结束 `[源码确认 protocol-v2.ts:434-436；src/t3/transcript.ts:10；tests/protocol-v2.test.ts:561-567,780-785]`。
- **回合结束信号**：关联到本次 `messageId` 的 run 收到 `run.updated`（或 `run.created`）且 `status` 非活跃 → 回合结束。探针事件顺序：`runtime-request.updated` → `command_execution completed` → `assistant_message` 最终文本 → `provider-turn.updated`(completed) → `run.updated`(completed)，终态 `run.updated` 是最后事件 `[文档描述 探针 L18-19]`。结束后再拉一次 bounded snapshot 取权威文本与 usage（§5）。
- **run ↔ message 关联**：`run.created`/`run.updated` 载荷 `{id, status, userMessageId?}`；plugin `Transcript` 按 `run.userMessageId === messageId` 关联（且要求 `id/userMessageId/status` 均为字符串才接收该 run）`[源码确认 src/t3/transcript.ts:37-46；tests/transcript.test.ts:8-15；tests/chat-integration.test.ts:51-57；tests/mock-server-e2e.test.ts:371]`。探针给出的 run id 形态 `run:thread:<threadId>:ordinal:N` 在本仓库 0 命中（仅探针/任务说明）`[文档描述]`。**建议关联优先级**：① `run.userMessageId === messageId`；② 若缺失：`event.sequence > message.dispatch` 返回 `sequence` 的首个 `run.created`（可用 id 中的 ordinal 段辅助核对）；③ `turn-item.updated` 载荷 `runId` 反查。不要只解析 run id 字符串。
- **assistant 流式语义**：`turn-item.updated`（`type:"assistant_message"`）的 `text` 是**累计全文**而非增量片段；`message.updated`/`message.created`（`streaming:false`）落最终消息。plugin 规则：`textOmitted:true` 跳过；id=`messageId ?? id`；`streaming` 优先级=显式布尔 `item.streaming`→`item.status`（终态 completed/done/interrupted/failed/cancelled=false；活跃 running/in_progress/streaming/pending/starting/preparing=true）→所属 run 状态→任意活跃 run；**已 finalize 的消息不被迟到/乱序的非流式或更短更新覆盖** `[源码确认 protocol-v2.ts:438-481；tests/protocol-v2.test.ts:672-738,740-811]`。`ttftMs` 建议取首个非空 `assistant_message` text 到达时刻 − dispatch 时刻。

## 4. 评测原始事件形态、runtime 请求与用量

| 事件载荷 | 关键字段（原始 payload） | plugin 处理 / 注意 |
| --- | --- | --- |
| `turn-item.updated` / `assistant_message` | `id, messageId, runId, text, status?, streaming?, textOmitted?` | 合并进 `messages`；累计全文；finalize 后拒覆盖 `[源码确认 protocol-v2.ts:438-481,886-923]` |
| `turn-item.updated` / `reasoning` | `id, runId, type, status, title?, text` | `parseTurnItem`: `title`、`body=text` `[源码确认 protocol-v2.ts:504-529；tests/protocol-v2.test.ts:175-198]` |
| `turn-item.updated` / `command_execution` | `id, runId, providerTurnId?, nodeId?, ordinal?, type, status, input, command?, output?, description?, outputOmitted?` | `detail = command ?? JSON(input) ?? description`（对象 input 序列化为 JSON 串）；`body=output`（截 4000 字符）；`outputOmitted`→占位 `[源码确认 protocol-v2.ts:485-529；tests/protocol-v2.test.ts:175-198,233-278；探针 L18 观测 input/output/status]` |
| `turn-item.updated` / `approval_request` | `id, runId, providerTurnId?, nodeId?, ordinal?, requestId, status, title?, prompt?, reason?` | `title=title??prompt`，保留 `requestId`；**不含命令本体**，命令来自关联 `command_execution` `[源码确认 protocol-v2.ts:504-529,623-686；tests/protocol-v2.test.ts:200-231]` |
| `runtime-request.updated` | `id, providerTurnId?, nodeId?, kind:"command", status:"pending"\|"resolved", decision?, responseCapability:{type,supportsFeedback?}, detail{command?,description?,prompt?,toolName?,cwd?,turnItemId?,input{command?/cmd?},params{...}}, createdAt, resolvedAt?` | plugin 解析 `id/kind(default 'command')/status/nodeId/providerTurnId/title/detail/responseCapability/decision/createdAt/turnItemId/command`；**不解析 `resolvedAt`**（需读原始载荷）；pending 数=`status==="pending"`；`supportsFeedback = responseCapability.type==="live" && supportsFeedback===true` `[源码确认 protocol-v2.ts:531-580,924-937；探针 L18]` |
| `provider-turn.updated` | `{id, providerThreadId?, status, tokenUsage?}`；`tokenUsage={usedTokens,maxTokens,inputTokens,cachedInputTokens,outputTokens,reasoningOutputTokens,updatedAt}` | 按 `id` upsert `providerTurns[]` 并重算 contextUsage；新载荷 `tokenUsage==null` 保留旧值；`status` 观测 `running`/`completed` `[源码确认 protocol-v2.ts:989-1001；tests/protocol-v2.test.ts:579-670,787-810；探针 L18-19]` |
| `message.updated` / `message.created` | `{id, role:"user"\|"assistant", text, streaming}` | 按 `id` upsert 消息（role 仅 user/assistant）`[源码确认 protocol-v2.ts:422-432,883-885]` |
| `provider-thread.updated` | `{id, appThreadId?, status, firstRunOrdinal?, nativeThreadRef?, providerSessionId?, contextUsage?, tokenUsage?}` | upsert `providerThreads[]`；`not_loaded`+三空字段占位不替换 `activeProviderThreadId`；null 不抹旧 usage `[源码确认 protocol-v2.ts:796-803,1002-1022；tests/protocol-v2.test.ts:595-631]` |
| `thread.*`（如 `metadata-updated`） | `{id, title?, status?, runtimeMode?, interactionMode?, ...}` | 与旧 raw thread 合并重解析；局部 delta 不丢字段；`pendingRequestCount` 重算 `[源码确认 protocol-v2.ts:1023-1038；tests/protocol-v2.test.ts:532-559]` |
| `run.created` / `run.updated` | `{id, status, userMessageId?}` | 见 §3；非活跃状态清 `activeRunId`、该 run 流式消息置 `streaming:false`、`thread.status=runStatus` `[源码确认 protocol-v2.ts:938-988]` |

**命令关联（`attachRuntimeContext`，protocol-v2.ts:623-686）**——与事件到达顺序无关：`turn-item.updated` 到达时刷新全部 runtimeRequests（919-921），`runtime-request.updated` 到达时用当前 turnItems 关联（927-930），乱序可收敛。
1. `request.command` 优先：`detail.command`、`req.command`、`detail.input.command|cmd`、`detail.params.command|cmd`（542-551）。
2. `approval` 项：`request.turnItemId` 精确匹配，否则 `type==="approval_request" && item.requestId===request.id`（627-629）。
3. 无 `request.command` 时，候选 `command_execution`（排除 approval 自身；approval 有 `runId` 时要求候选无 runId 或同 runId），按 `providerTurnId` 或 `nodeId` 匹配请求，按 `ordinal` 升序取最后（最大 ordinal）（630-641）。
4. 无 approval 且无匹配：仅当**恰好一条**活跃候选（running/in_progress/streaming/pending/starting/preparing）才采用，绝不猜；多条/无命令→不附命令（642-647）。
5. 命令尾部 `\r?\n(cwd <dir>)$` 被剥离为 `cwd`（653-661）。
6. **harness 守卫建议**：优先用请求自带 command；否则用上述关联的 `command_execution`（原始 `payload.command ?? payload.input`；input 为对象时取 `input.command|cmd` 否则拒绝）；剥离唯一尾部 `cwd` 行后再做白名单校验；无法确定/歧义→`decline` 并记失败。`pwsh.exe` 以 `sh` 结尾，危险模式 `sh` 不能纯子串匹配，须按命令 token/词边界匹配 `[推测]`。

## 5. HTTP bounded snapshot 与 contextUsage

- **端点**：`GET /api/orchestration/threads/${encodeURIComponent(threadId)}/bounded?compactTurnItems=1&deferWork=1` `[源码确认 src/t3/rpc-backend.ts:615-618,988-991]`。
- **请求头**：`Authorization: Bearer <token>` + `x-t3-orchestration-protocol: 2`（后者仅 orchestration 路由；ticket/session 端点只带 Bearer）；`credentials:'omit'`、`redirect:'error'`、默认 10s 超时 `[源码确认 src/t3/rpc-backend.ts:217-243；探针 L12]`。
- **响应**：`{snapshotSequence, projection:{thread, messages, runs, turnItems, visibleTurnItems, runtimeRequests, providerTurns, providerThreads, contextTransfers, ...}}`，与 WS `snapshot` chunk 同构（`parseThreadSnapshot` 兼容外层 `projection` 或裸投影）`[源码确认 protocol-v2.ts:723-794；tests/rpc-backend.test.ts:72-82；探针 L12]`。
- **用量路径**：
  - `projection.providerTurns[].tokenUsage` = `{usedTokens, maxTokens, inputTokens, cachedInputTokens, outputTokens, reasoningOutputTokens, updatedAt}`；plugin 精确解析这些字段 `[源码确认 protocol-v2.ts:331-353；探针 L13]`。
  - `turnTokenUsage` = `{usageScope:"main_agent", cachedInputTokens, cacheCreationTokens, reasoningTokens, hasSubagents, models, usageStatus, inputTokens, outputTokens}`；**plugin 完全不读它**（`src/`、`tests/` grep `turnTokenUsage|usageScope|cacheCreationTokens` 0 命中），承载位置（`projection.turnTokenUsage` 还是响应顶层）与口径需实测确认 `[文档描述 探针 L14；源码确认 grep 0 命中]`。
  - 选值：不要盲取 `providerTurns[0]`；按本 run 的 `providerTurnId` 或最新 `updatedAt` 选最终 provider turn；同一 turn id 的多次 `provider-turn.updated` 是**累计快照**（探针 cachedInputTokens 189→11068 同 turn 两次更新），不可跨更新求和 `[源码确认 protocol-v2.ts:355-372,989-996；文档描述 探针 L19]`。
  - `cacheHitRatio = cachedInputTokens / inputTokens`（`inputTokens<=0` 记 0/null 防 NaN）`[文档描述 探针 L14/L30；推测 边界]`。
- **plugin 的 contextUsage（protocol-v2.ts:331-420；计划写 330-390，行号略偏）**：
  - `buildContextSnapshot(raw)`：需数字 `usedTokens` 否则无效；`percent = maxTokens>0 ? clamp(0,100, usedTokens/maxTokens*100)`；带 `inputTokens/cachedInputTokens/outputTokens/reasoningOutputTokens/updatedAt` 与 `source`（331-353）。
  - `extractContextUsage(projection)` 优先级：① 活跃 provider thread 的 `providerTurns[].tokenUsage`（`thread.activeProviderThreadId` 过滤 `turn.providerThreadId`，取 `updatedAt` 最新；无则回退任意线程）；② 倒序 `contextTransfers[].sourceTokenUsage`；③ 倒序 `providerThreads[].contextUsage`（活跃过滤）；④ 倒序 `turnItems[]` 中 `type==="compaction"` 的 `afterTokenCount`；⑤ `{status:"unknown"}`（380-420）。注释称对齐上游 `packages/client-runtime/src/state/contextWindow.ts` `[源码确认 protocol-v2.ts:374-420；tests/protocol-v2.test.ts:405-449]`。
- **本地可见项**：bounded 快照的 `turnItems` 可能省略本地行；plugin 合并 `visibleTurnItems[]` 中 `visibility==="local"` 或 `sourceThreadId===threadId` 的 `item`（按 id 去重）；`assistant_message` turn item 可补齐/覆盖 `messages`（仅当旧消息仍在 streaming 且新文本更长）`[源码确认 protocol-v2.ts:700-766；tests/protocol-v2.test.ts:363-403,672-686]`。

## 6. Node 22 harness 陷阱

- **全局对象**：本机 Node `v22.23.1` 内置 `WebSocket`/`MessageEvent`/`fetch`/`AbortSignal.timeout`/`crypto.randomUUID`（均 function）`[亲自验证 2026-12-20]`，无需依赖。文本帧 `event.data` 为 string；二进制/非 JSON 按致命处理 `[源码确认 rpc.ts:77-82；tests/rpc.test.ts:80-86；推测 undici 文本帧行为]`。
- **消息处理**：`JSON.parse` 后按 `Array.isArray(decoded)?decoded:[decoded]` 遍历；**chunk 回调必须 try/catch**（plugin 中回调抛错会冒泡到 message 处理器并关闭连接）`[源码确认 rpc.ts:75-83,97-101]`；处理完 `values` 立即 `Ack`；`Ping` 回 `Pong`；`Defect`/坏帧→连接失效并 reject 全部 pending `[源码确认 rpc.ts:90-108]`。
- **心跳与定时器**：`setInterval(15000)` 发 Ping + `setTimeout(10000)` Pong 截止，收 Pong 清 deadline；`close` 时清 interval/deadline 并 reject pending `[源码确认 rpc.ts:54-74,86-91]`。所有定时器、`AbortSignal.timeout` 与 WebSocket 必须在 `finally` 关闭/清理，否则 Node 进程不退出 `[推测]`。
- **错误与取消**：`Exit Failure` 的 `cause` 可能为数组、`{reasons:[...]}` 或单对象；只取 `Fail.error.detail ?? message`（忽略 `Die`）并脱敏；Failure 只影响该请求（订阅失败时 socket 仍可复用）`[源码确认 rpc.ts:17-29；tests/rpc.test.ts:146-179；tests/rpc-backend.test.ts:1174-1244]`。`unsubscribe()`/超时使 `result` promise reject（'T3 请求已取消或超时。'），须预挂 `.catch` 防 unhandledRejection `[源码确认 rpc.ts:115-121；tests/rpc.test.ts:142-144]`。订阅失败/中断 → 尝试一次 bounded 快照核对 `messageId` 再决定是否重试（同 `commandId/messageId`）；回合超时 → 如拿到 active runId 可发 `thread.stop`（或 `run.interrupt`），再退订、关 socket、revoke、remove project、删临时目录 `[源码确认 rpc-backend.ts:1080-1102,983-999；文档描述 探针 L28,48]`。
- **脱敏**：沿用 `redactSensitiveText` 四类正则（`Bearer|DPoP <tok>`；`wsTicket|ticket|token|access_token|subject_token|refresh_token|pairingCode|code|secret=…`；JSON 字符串字段；转义 JSON 字段）；不打印 Authorization、session token、ticket、含 `wsTicket` 的完整 URL；错误文本与 CLI stderr 先脱敏再落报告 `[源码确认 src/t3/rpc.ts:8-15]`。
- **CLI 调用（Windows）**：`t3` 不在 Git Bash PATH，应定位 `~/.t3/bin/t3.cmd`；Node `spawn` 走 `cmd.exe /d /v:off /s /c` 引号包裹或等价解析 14 行 `.cmd` 启动器（可解析 `T3CODE_HOME`）；非默认 home 传 `--base-dir` `[源码确认 src/t3/cli.ts:8-22；src/t3/discovery.ts:62-107,124-216；CLAUDE.md 环境事实]`。
- **重同步**：`snapshot-required` 只发一次 bounded 请求并缓冲期间事件；合并保持 `lastSequence` 单调（旧快照不覆盖新状态）`[源码确认 rpc-backend.ts:605-663；tests/rpc-backend.test.ts:986-1172]`。

## 7. 对协调者探针笔记的交叉核对

| 探针说法（计划 L9-22） | 代码核对结果 |
| --- | --- |
| `thread.create`/`message.dispatch`/`runtime-request.respond` 字段与 `decision` 枚举 | **一致** `[源码确认 rpc-backend.ts:1039-1074,1149-1163；backend.ts:227-234]`。补充：`thread.create.commandId` 为 `<commandId>:create`、`title` 折叠空白 ≤80 字；`message.dispatch.modelSelection` 条件附带、`attachments:[]` 恒定；RPC 响应仅 `{sequence}`（探针 L11 的 `{threadId, runId, status, reply}` 是 CLI `--json` 输出，不是 RPC 返回）`[源码确认 rpc-backend.ts:1005-1012,1039-1077；探针 L11]` |
| `subscribeThread` 四开关 | **一致** `[源码确认 rpc-backend.ts:554-562]`；`afterSequence` 仅续订带 |
| WS ticket 端点/回退/URL/帧/Ping-Pong | **一致** `[源码确认 rpc-backend.ts:253-276；rpc.ts:56-61,90-108]`。补充：每 Chunk 帧一个 Ack（`values` 为数组）；客户端也主动 Ping（15s/10s）；有 `Interrupt`/`Defect`；消息可为帧数组；`id` 为字符串 |
| 活跃 run 状态 `starting/running/waiting` | **一致但不全**：另含 `preparing`、`queued` `[源码确认 protocol-v2.ts:434；transcript.ts:10]`；`waiting` 确为活跃态 |
| `runtime-request.updated` 含 `resolvedAt` | 字段在探针原始载荷中存在，但 plugin `parseRuntimeRequest` **不解析 `resolvedAt`**；harness 需直接读原始 payload `[源码确认 protocol-v2.ts:531-580]` |
| "从 `command_execution`（`input`/`command`）**或** `approval_request` 取命令" | **需收紧**：plugin 命令只来自 `request` 自带字段或 `command_execution`（`detail=command??serialized(input)`）；`approval_request` 只提供 `requestId`/title/detail 与 `runId` 约束；按 `providerTurnId`/`nodeId` + 最大 `ordinal`（或唯一活跃命令）关联，并剥离尾部 `\ncwd …` 行 `[源码确认 protocol-v2.ts:623-686,504-529]` |
| run id 形态 `run:thread:<threadId>:ordinal:N` | 仓库内 0 命中（仅探针/任务说明）；plugin 用 `run.userMessageId` 关联（`transcript.ts:37-46`），而 `protocol-v2` reducer 及其夹具不用 `userMessageId`；建议以 `userMessageId` 为主、dispatch sequence/runId 后缀为备 `[源码确认 transcript.ts:37-46；tests/protocol-v2.test.ts:561-567]` |
| `providerTurns[0].tokenUsage` 最终值 | 仅"单 provider turn"时成立；工具运行若有多个 providerTurns，`[0]` 未必最新；应选该 run 的 `providerTurnId` 或 `updatedAt` 最大者 `[源码确认 protocol-v2.ts:355-372]` |
| `protocol-v2.ts:330-390` 计算 contextUsage | 行号略偏：`buildContextSnapshot` 331-353、`extractContextUsage` 380-420 |
| 同 turn 两次 `provider-turn.updated`（cached 189→11068） | 与 plugin upsert + `tokenUsage==null` 保留旧值逻辑相容 `[源码确认 protocol-v2.ts:989-1001；tests/protocol-v2.test.ts:633-669]`；`turnTokenUsage` 不在 plugin 解析范围 |
| 白名单含 `sh` 等危险模式（计划 L31） | **实现风险**：探针实测命令为 `"…\pwsh.exe" -Command 'echo T3-CODIAN-TOOL-OK'`，`pwsh` 以 `sh` 结尾；若子串匹配 `sh` 会把合法命令误判危险而 decline；须按 token/词边界匹配，且先剥离尾部 `cwd` 行 `[文档描述 探针 L19,L31；推测]` |

## 8. 10 条实现规则（摘要）

1. 只连回环 origin（`127.0.0.1`/`localhost`/`[::1]`）；从 `server-runtime.json` 发现并校验 `orchestrationProtocolVersion===2`。
2. 会话只申请 `orchestration:read`+`orchestration:operate`；token/ticket 只留内存；错误、日志、报告统一脱敏，绝不打印 token、`Authorization`、`wsTicket` 或完整 WS URL。
3. 引导固定：session issue（可选 `GET /api/auth/session` 校验）→ `POST /api/auth/websocket-ticket/rpc`（404 回退 `/api/auth/websocket-ticket`）→ `ws(s)://<origin>/ws?orchestrationProtocol=2&wsTicket=<ticket>`。
4. 帧处理严格：`Request.id` 十进制字符串；`Chunk.values` 为数组、逐元素回调后每帧回一个 `Ack`；回 `Pong` 给服务端 `Ping`；`Defect`/非法帧/回调抛错视为连接失败；兼容单帧与帧数组。
5. 写命令用 `orchestration.dispatchCommand`：`thread.create`（`<commandId>:create`）→ `subscribeThread`（四开关全 true）→ `message.dispatch`（`attachments:[]`、`start_immediately`）；只信 `{sequence}` 响应。
6. 回合结束只认 run 状态：活跃=`preparing/queued/starting/running/waiting`（`waiting` 是审批等待，不是结束）；终态 `run.updated` 才是回合最后事件；用 `run.userMessageId===messageId` 关联（备选 dispatch sequence / runId ordinal）。
7. `assistant_message` 文本是累计全文；TTFT 取首个非空文本到达；已 finalize 消息不被迟到流式更新覆盖；最终文本与 usage 以回合结束后拉取的 bounded snapshot 为准。
8. 用量读取：`GET /api/orchestration/threads/<id>/bounded?compactTurnItems=1&deferWork=1` + `Authorization: Bearer` + `x-t3-orchestration-protocol: 2`；取最终 `projection.providerTurns[].tokenUsage`（按 `providerTurnId`/`updatedAt` 选，不跨更新求和）；`turnTokenUsage` 位置待实测、plugin 不解析。
9. 审批仅在命中严格白名单时 `accept`：优先请求自带命令，否则关联 `command_execution`（`providerTurnId`/`nodeId` + 最大 `ordinal` 或唯一活跃项，剥离尾部 `cwd` 行）；命令不明/歧义/危险 token（词边界匹配防 `pwsh` 误伤）一律 `decline`；每个 `requestId` 只响应一次。
10. 清理必达：退订发 `Interrupt` 并 `close()` socket、清定时器与 pending 拒绝；`project remove --force` → `auth session revoke <sessionId>` → 删临时目录；失败/超时同样清理并以脱敏后的原因非零退出。

## 9. 关键结论

- 探针与仓库协议实现高度一致；差异集中在文档化细节：`resolvedAt`/`turnTokenUsage` 不在 plugin 解析范围，run 关联靠 `userMessageId`，命令关联只走 `request` 自带字段 + `command_execution`（`providerTurnId`/`nodeId` + ordinal）。
- 回合结束唯一可靠信号是终态 `run.updated`（`waiting` 是活跃态）；usage 在回合后拉 bounded snapshot 读取，`providerTurns[].tokenUsage` 对同一 turn id 是累计覆盖。
- 审批安全守卫的两个实现坑：`pwsh.exe` 含 `sh` 子串（须词边界匹配）与命令可能带尾部 `\ncwd …` 行（须先剥离）；歧义/未解析命令应 `decline`。
- Node 22 全局 `WebSocket`/`fetch` 可直接用；关键是每 Chunk 立即 Ack、回调不抛错、拦截 `Defect`/坏帧、`finally` 清理定时器与 socket，且写请求超时后不盲目重发。

## 10. 候选 BACKLOG 项（7 项评分）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| R7-P1 | 评测脚手架协议实现（本轮 BL-061，`scripts/eval/t3-eval.mjs` + 测试） | 5 | 4 | 0.9 | 5 | 4 | 2 | 3 | **10.00** | 计划内主交付，直接产出 KV cache/工具审批实测数据；风险是 live nightly 漂移与清理副作用 |
| R7-P2 | 评测结果沉淀与复跑参数化（`EVALUATION.md` 基线 + provider/model/scenario 参数） | 4 | 4 | 0.9 | 5 | 2 | 1 | 1 | **18.00** | 极低成本把一次性实测转成后续可对比的基线 |
| R7-P3 | 重同步/不确定写加固与失败路径自检（`snapshot-required`+`afterSequence`+`Interrupt`+超时清理测试） | 3 | 3 | 0.8 | 4 | 2 | 1 | 2 | **5.76** | 仅当实机出现断线/事件缺口时优先，零新依赖 |

## 11. 待验证问题

1. `turnTokenUsage` 的确切路径（`projection.turnTokenUsage` 还是响应顶层）与口径（是否跨 provider turn/子 agent 汇总）：用保存的 bounded 快照离线确认，不花 token。
2. live `run.created`/`run.updated` payload 是否含 `userMessageId`（plugin `Transcript` 依赖它）；若缺失，确认 run id 后缀 `ordinal:N` 与 turn-item `runId` 是否足以关联。
3. live `command_execution` 的 `input` 是字符串还是对象、是否带尾部 `\ncwd <dir>`；`approval_request.requestId` 是否与 `runtime-request.updated.id` 一致（影响守卫提取与关联）。
4. 工具轮 `projection.providerTurns` 条目数与顺序（`[0]` 是否为最终 turn）、终态 `provider-turn.updated` 是否可能携带 `tokenUsage:null`。
5. `providerThreads[].contextUsage` 与 `providerTurns[].tokenUsage` 在 `deferWork=1` 下是否延迟/一致。
6. Node 22 undici `WebSocket` 对接真实 T3 WS 端口时 `event.data` 类型、服务端 JSON Ping 兼容性（仅实机可确认；`--dry-run` 不覆盖）。
7. `t3 auth session issue --json` 的完整字段（`expiresAt` 格式、`scopes`）以及 revoke 后 `t3 auth session list` 无残留的核验方式。
