# 迭代 7 实施计划 — minimax-m3.1-flash 实机评测（KV cache / 工具调用 / TTFT，BL-061）

- 日期：2026-12-20（第 1 天，迭代 7）
- 触发：用户 2026-12-20 指示「你用 minimax-m3.1-flash 就可以吧，进行实机验证，搭建评测，验证 kv cache 和调用工具」。
- 范围：新增零依赖评测脚手架 `scripts/eval/t3-eval.mjs` + 测试 `tests/t3-eval.test.ts`；用真实本机 T3 Code + `codex` provider 的 `minimax-cn/MiniMax-M3.1-Flash` 运行评测并记录结果到 `EVALUATION.md` 与研究/运行报告；**不改 `src/**` 与 `main.js`**（包体余量 12,111 B 不变），除非发现阻断性 bug（另行记录，不擅自扩范围）。

## 已核实事实（主协调者 2026-12-20 只读/实测探针；探针状态已清理）

- 本机 T3 server：`0.1.18-nightly.20261219.6491`，origin 从 `<T3CODE_HOME 或 ~/.t3>/userdata/server-runtime.json` 读取（本次 `127.0.0.1:3773`），协议 2。
- Provider 目录（`server.getConfig`，经 10m 短期会话只读查询并已 revoke）：`codex` 为 `ready`，含模型 `minimax-cn/MiniMax-M3.1-Flash`（也有 `minimax-cn/MiniMax-M4`）；`codex` 还有 6 个模型；`claudeAgent` 也有 `minimax-cn/MiniMax-M3.1-Flash[1m]`。**评测默认用 `--provider codex --model minimax-cn/MiniMax-M3.1-Flash`**（与历史 STATUS 实测一致）。
- CLI 探针（临时项目 `t3 project add` → `t3 thread start <project> "Reply with exactly: T3-CODIAN-EVAL-OK" --provider codex --model minimax-cn/MiniMax-M3.1-Flash --wait --json`）：成功，耗时 8,619 ms，输出 `{threadId, runId, status:"completed", reply:"T3-CODIAN-EVAL-OK", error:null}`。`t3 thread show --json` 不含 tokenUsage。
- 读用量必须用 HTTP bounded snapshot（`GET /api/orchestration/threads/<id>/bounded?compactTurnItems=1&deferWork=1`，Bearer + `x-t3-orchestration-protocol: 2`）或 WS 事件：
  - `projection.providerTurns[].tokenUsage` = `{usedTokens, maxTokens, inputTokens, cachedInputTokens, outputTokens, reasoningOutputTokens, updatedAt}`。
  - `turnTokenUsage` = `{usageScope:"main_agent", cachedInputTokens, cacheCreationTokens, reasoningTokens, hasSubagents, models:["minimax-cn/MiniMax-M3.1-Flash"], usageStatus:"complete", inputTokens, outputTokens}`。
  - 文本单轮实测：`inputTokens=16170, cachedInputTokens=4096, outputTokens=11, usedTokens=16181, maxTokens=950000`。
- 工具调用 + 审批链路（WS RPC 实测，runtimeMode `approval-required`）：
  - 创建：`orchestration.dispatchCommand` `{type:"thread.create", commandId, threadId(uuid), projectId, title, modelSelection:{instanceId, model}, runtimeMode:"approval-required", interactionMode:"default", branch:null, worktreePath:null, createdBy:"user", creationSource:"web"}`；随后 `orchestration.subscribeThread {threadId, acceptBoundedSnapshot:true, acceptCompactTurnItems:true, acceptDeferredWork:true, requestCompletionMarker:true}`；再 `message.dispatch {type:"message.dispatch", commandId, threadId, messageId, text, attachments:[], modelSelection, dispatchMode:{type:"start_immediately"}, createdBy:"user", creationSource:"web"}`。
  - 事件：`run.created/run.updated`（状态 `starting/running/completed/...`）、`turn-item.updated`（`assistant_message` 流式文本、`reasoning`、`command_execution`（`input`/`output`/`status`）、`approval_request`（`requestId`/`status`））、`runtime-request.updated`（payload `{id, nodeId, providerTurnId, kind:"command", status:"pending"|"resolved", decision?, responseCapability, createdAt, resolvedAt}`）、`provider-turn.updated`（带 `status` 与 `tokenUsage`）、`message.updated`、`thread.*`、`provider-thread.updated` 等。
  - 模型在运行 `\"C:\\Program Files\\PowerShell\\7\\pwsh.exe\" -Command 'echo T3-CODIAN-TOOL-OK'` 前挂起等待审批；批准方式：`orchestration.dispatchCommand {type:"runtime-request.respond", commandId, threadId, requestId, decision:"accept"}`（decision 取值：`accept|acceptForSession|acceptAlways|decline|cancel`）。批准后 ~0.55s 事件 `runtime-request.updated` resolved/accept；~4.0s 后 `command_execution` completed；~8.7s 后 `assistant_message` `T3-CODIAN-TOOL-OK`、`provider-turn.updated` completed、`run.updated` completed。工具结果回传后 `cachedInputTokens` 从 189 → 11068（同一 provider turn 的两次 provider-turn.updated）；最终 `providerTurns[0].tokenUsage = {inputTokens:16290, cachedInputTokens:11068, outputTokens:11, reasoningOutputTokens:0}`，`turnTokenUsage = {inputTokens:32047, cachedInputTokens:11257, cacheCreationTokens:0, reasoningTokens:18, outputTokens:67, usageStatus:"complete"}`。
- WS 传输：`POST /api/auth/websocket-ticket/rpc`（Bearer）→ `ticket`；`ws://<origin>/ws?orchestrationProtocol=2&wsTicket=<ticket>`；帧：`{_tag:"Request", id, tag, payload, headers:[]}`、`{_tag:"Chunk", requestId, values}`（需回 `Ack`）、`{_tag:"Exit", requestId, exit:{_tag:"Success", value}|{_tag:"Failure", ...}}`、服务端 `Ping` 回 `Pong`。
- 认证：`t3 auth session issue --scope orchestration:read --scope orchestration:operate --ttl 15m --label t3-codian-eval-<ts> --json` → `{sessionId, token, scopes, ...}`；结束时 `t3 auth session revoke <sessionId>`。**只申请 read+operate 两个 scope**。
- 探针项目（`<probe-project-id>`）已 `t3 project remove --force`（线程一并删除）、会话已 revoke、临时目录已删；`auth session list` 无 eval/probe 残留。

## 交付物与验收标准

1. **`scripts/eval/t3-eval.mjs`**（零依赖 Node 22 ESM，纯内建 `node:child_process`/`node:fs`/`node:crypto`/`fetch`/`WebSocket`；导出纯函数供测试，`node scripts/eval/t3-eval.mjs` 作为 CLI）：
   - 参数：`--provider`（默认 `codex`）、`--model`（默认 `minimax-cn/MiniMax-M3.1-Flash`）、`--scenarios`（默认 `kv-cache,tool-approval`）、`--out <json>`、`--timeout-ms`（默认 120000）、`--dry-run`、`--self-test`、`--help`。
   - 隔离：默认在 `os.tmpdir()` 建唯一临时项目目录（写 `notes/eval-note.md` 之类无害 fixture），`t3 project add` 注册；`finally` 中 `t3 project remove <id> --force`、删除临时目录、revoke 会话；输出 cleanup 状态（`projectRemoved`、`sessionRevoked`、`tempDirRemoved`）。失败/超时也必须清理并以非零码退出。
   - 只连回环 origin（`127.0.0.1`/`localhost`/`[::1]`）；不打印 token/ticket；错误文本经脱敏（`Bearer …`、`wsTicket=…`、`token=…` 等）。
   - **场景 `kv-cache`**：新线程（approval-required）两轮文本：Turn 1 让模型记住标记（如 `KV-MARKER-7421`）并只回复 `EVAL-TURN-1`；Turn 2 问标记并只回复标记。记录每轮：`dispatchAt`、首个 `assistant_message` 增量延迟（`ttftMs`）、`totalMs`、`runStatus`、`reply`、`providerTurn.tokenUsage`（input/cached/output/reasoning/used/max）、`turnTokenUsage`（aggregate：cachedInputTokens/cacheCreationTokens/reasoningTokens/outputTokens/inputTokens/models/usageStatus）、`cacheHitRatio = cachedInputTokens / inputTokens`。断言：Turn 1 回复含 `EVAL-TURN-1`；Turn 2 回复含 `KV-MARKER-7421`；两轮均 completed；`turn2.cachedInputTokens > 0`（KV cache 命中；若为 0 则 `kvCacheObserved=false` 并如实标失败/缺口）。
   - **场景 `tool-approval`**：新线程（approval-required），消息要求用 shell 运行 `echo T3-CODIAN-TOOL-OK` 并只回复输出。监听 pending `runtime-request.updated`；从 `turn-item.updated` 的 `command_execution`（`input`/`command`）或 `approval_request` 取命令；**安全守卫**：仅当命令匹配无害白名单（必须含 `echo T3-CODIAN-TOOL-OK`，且不含 `;&|<>`、反引号、`$(`、换行、`rm/del/erase/format/curl/wget/iex/invoke/cmd/bash/sh` 等危险模式）才 `decision:"accept"`，否则 `decline` 并记失败；每个 requestId 只响应一次。记录 `approvalObserved`、`kind`、`command`、`decision`、`approvalRequestAt`、`approvalRespondedAt`、`approvalLatencyMs`、命令完成与 assistant 回复、工具轮 `providerTurn.tokenUsage` 与 `turnTokenUsage`、TTFT/总时长。断言：请求被观察到且命中白名单、decision accept、`command_execution` completed、assistant 回复含 `T3-CODIAN-TOOL-OK`、usage 有 `cachedInputTokens` 数值。
   - 报告 JSON `schema: "t3-codian-eval/v1"`：`generatedAt`、`server {origin, serverVersion, orchestrationProtocolVersion}`（不回显敏感字段）、`config`、`scenarios[]`、`cleanup`、`ok`；`--out` 写文件（UTF-8，父目录自动创建），stdout 打印人类可读摘要（不打印 token）。
   - `--dry-run`：不调用 T3 CLI/网络/不写报告；打印解析后的配置、场景与将执行的步骤；exit 0。
   - `--self-test`：纯函数自检（白名单/危险命令拒绝、脱敏、cacheHitRatio、参数校验、报告摘要），无需网络；exit 0/1。
2. **`tests/t3-eval.test.ts`**：导入 `scripts/eval/t3-eval.mjs` 的纯函数测试白名单/拒绝用例、脱敏、比率、参数解析；spawn `node scripts/eval/t3-eval.mjs --dry-run` 与 `--self-test` 验证退出码与输出；绝不发起真实网络/T3 调用。不破坏覆盖率阈值（`src/**` 无改动，新增测试文件不影响）。
3. **真实运行（主协调者执行）**：`node scripts/eval/t3-eval.mjs --provider codex --model minimax-cn/MiniMax-M3.1-Flash --out .autonomous-dev/eval/minimax-run-<ts>.json`；记录 stdout 摘要与 JSON 证据（`.autonomous-dev/` 已 gitignore；关键数字写入 `EVALUATION.md` 与研究报告）。若失败按需修复重跑（控制次数/成本），如实记录。
4. **文档**：
   - `docs/autonomous-dev/EVALUATION.md` 追加「第 7 轮实机评测（minimax-m3.1-flash）」表：模型/服务版本、KV cache 两轮数字（input/cached/cacheHitRatio）、工具轮缓存数字、TTFT、总时长、审批延迟、工具调用结果、复现命令、验证缺口（仅 Windows/本机、单次样本、非统计显著性、仅 codex provider、非隔离 Obsidian UI）。
   - 研究报告 `docs/autonomous-dev/research/2026-12-20/44-r7-minimax-eval-run.md`：命令、环境、原始 JSON 摘要、观察与结论、成本/清理证据、后续建议。
   - 更新 `STATE.md`、`BACKLOG.md`（BL-061 完成）、`RESEARCH.md`、`LESSONS.md`/`DECISIONS.md`（如有）、`journal/2026-12-20.md`、`docs/STATUS.md`；提交并推送 `feat/autonomous-dev`（PR #82）。
5. **门禁**：`typecheck`、`lint`（含 `scripts/eval/*.mjs` 新文件）、`lint:obsidian`、`test:coverage`（全过，覆盖率与上轮一致 87.39/80.48/90.07/87.39 或记录实测）、`build` + `verify-bundle`（`main.js` 282,801 B 不变）。

## 约束

- 不读写用户真实 Vault（禁止触碰；不在仓库文档中重复其路径）；不修改系统设置/计划任务；不新增运行时或 dev 依赖；不申请超出 `orchestration:read` + `orchestration:operate` 的 scope。
- 不虚构评测数据：所有数字来自 `--out` JSON 报告；未测项写入验证缺口。
- 真实模型调用仅由主协调者（及复核阶段 QA 的独立复跑）执行；实现子 Agent 只运行 `--dry-run`/`--self-test`/纯函数测试，不得自行发起真实模型请求或 `t3` 写操作。
- 清理顺序：`project remove --force` → `auth session revoke <id>` → 删临时目录；若某步失败在报告中如实列出并手动补救。

## 20 子 Agent 分工

- Wave A（9，研究与审计，只写各自报告 34–42）：protocol-scout、eval-design、minimax-facts、usage-accounting、safety-review、obsidian-readiness、competitor-eval、baseline-audit、test-hooks-audit。
- Wave B（4，实现与文档）：impl-harness（`scripts/eval/t3-eval.mjs`）、impl-tests（`tests/t3-eval.test.ts`）、impl-eval-doc（`EVALUATION.md`，待真实数据）、impl-run-report（`research/…/44-…`，待真实数据）。真实运行由主协调者执行。
- Wave C（7，独立复核）：reviewer、qa（复跑门禁 + 独立 live 复跑一次）、fact-checker、cleanup-auditor、metrics-auditor、ux-docs-reader、release-checker。
