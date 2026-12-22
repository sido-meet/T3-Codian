# 47 — R7 事实核查：`EVALUATION.md` 第 7 轮、运行报告 44、脚手架与门禁

- 角色/日期：`r7-fact-checker`（未参与本轮实现；只写本报告，不改源码/配置/其它文档，未发起 live 模型或 T3 写操作）；2026-12-20；分支 `feat/autonomous-dev` @ `48e6126` + 未提交 R7 文件。§1–§7 为首次核查（约 18:15–18:20，修复前工作树）；§8 为 18:40–18:50 复检（修复后工作树）。本文件 18:28 曾被一次脱敏批处理误改（小写 `a`→`b` 等），18:55 由作者全文重写恢复并追加 §8。
- 证据源：`docs/autonomous-dev/EVALUATION.md:143-228`、`.autonomous-dev/eval/minimax-run-1.json`（首次核查的权威 live 报告，下文 JSON 行号均指该文件）、`docs/autonomous-dev/research/2026-12-20/44-r7-minimax-eval-run.md`、`scripts/eval/t3-eval.mjs`、`tests/t3-eval.test.ts`、计划 `docs/superpowers/plans/2026-12-20-r7-minimax-eval.md`、报告 36/37/41/48；§8 另用 `minimax-run-qa.json`、`minimax-run-2.json`；外部抽查 `platform.minimax.io` 官方文档（访问 2026-12-20）。
- 证据等级：`[亲自验证]` 本机实跑/命令输出；`[源码确认]` 读到文件与行号；`[文档描述]` 文档/他人结论；`[推测]` 推断。
- 总体判定（首次核查）：**EVALUATION 与报告 44 的数值型声明全部与 run-1 JSON 一致，比率重算与四舍五入正确**；存在 8 处措辞/引用级小问题（无数字错误、无过度声称 KV cache/费用/统计显著性）、1 个测试并发 flaky 发现、2 处路径/标识卫生观察项。修复后复检结论见 §8（大部分已修；仍发现 2 个新增不准确点与 2 个脱敏残留/事故）。

## 1. 数字逐项核对（`EVALUATION.md` 143–217 vs run-1 JSON；行号为首次核查时）

| 声明（EVALUATION 行） | 结论 | 证据 |
| --- | --- | --- |
| 数据源 `minimax-run-1.json`、schema `t3-codian-eval/v1`、`.autonomous-dev/` gitignored（145） | confirmed | JSON:2；`.gitignore:73`；文件 8,041 B 实存 [亲自验证] |
| 平台 `win32`、Node `v22.23.1`、T3 `0.1.18-nightly.20261219.6491`、`http://127.0.0.1:3773`、protocol `2`、`codex` / `minimax-cn/MiniMax-M3.1-Flash`（149） | confirmed | JSON:7-14,20-21（"Windows 11 Pro" 属环境事实，JSON 仅 `win32`）[亲自验证] |
| `approval-required`、两场景新线程（150） | confirmed | JSON:37-38,149-150；两 threadId 不同 [亲自验证] |
| `ok=true`、`error=null`、`durationMs=22417`、3 个 turn（151） | confirmed（"3 个模型 turn" 措辞见 §3.4） | JSON:5-6,4；`kv-cache` `turns` 长 2（42-137）+ `tool-approval` 单轮 [亲自验证] |
| exit `0`、进程约 22.6 s（151） | gap | JSON 不存 exit code/墙钟；exit 0 可由 `ok=true` → `t3-eval.mjs:3641`（首次核查时行号）推出；22417 ms = 22.417 s，"22.6 s" 无产物佐证 [源码确认+推测] |
| 零依赖 Node 22（150） | confirmed | 仅 `node:*` import（`t3-eval.mjs:5-17`）；`package.json` 未改 [源码确认] |
| 配额/回环/无 provider key（152） | confirmed（宿主机无 key 为环境自述） | JSON:234 `quotaNotice`；回环校验 `t3-eval.mjs:419-427,1013-1015`；脚本不读 provider key（`process.env` 仅 `ComSpec`/`SystemRoot`/`T3CODE_HOME`/`PATH`，932-967）[源码确认] |
| 口径：cached 计入 input、非 KV 内部测量、两作用域不可混算（153） | confirmed | `t3-eval.mjs:434-453`；报告 36 §3、37 §1（`CodexTurnTokenUsage.ts:171`）[文档描述+源码确认] |
| **kv Turn 1**：回复 `EVAL-TURN-1`、ttft 6111、stream/false、total 6213、input 15119、cached 189、ratio 0.0125、out 8、reasoning 0、cacheCreation(turn) 0（161） | confirmed | JSON:48-51,54,60-64,72-75,83,85-86,140 [亲自验证] |
| **kv Turn 2**：回复 `KV-MARKER-7421`、ttft 2302、stream/false、total 2375、input 18411、cached 18391、ratio 0.9989、out 9、reasoning 0、cacheCreation(turn) 0（162） | confirmed | JSON:95-98,101,107-111,119-122,130,132-133,141 [亲自验证] |
| 两轮 `providerTurn`/`turnTokenUsage` 字段（164） | confirmed（"无字段（null）" 措辞见 §3.1） | JSON:59-68,70-82,106-115,117-129 [亲自验证] |
| 观察 1.25% / 99.89%、checks 全 true、`kvCacheObserved` null/true（165） | confirmed（"冷" 措辞见 §3.3） | JSON:87,134,138-143；重算见 §2 [亲自验证] |
| tool `durationMs=8011`（167） | confirmed | JSON:153 [亲自验证] |
| 审批字段：observed/kind/commandSource/harmless/reason（171-172） | confirmed | JSON:158-165；命令解码后逐字一致（161）[亲自验证] |
| decision/resolvedDecision/requests 1/1（173） | confirmed | JSON:166,171,173-174 [亲自验证] |
| `approvalLatencyMs=19`、`approvalResolveLatencyMs=19`（174） | confirmed | JSON:169,172 [亲自验证] |
| 命令执行 `status=completed`、`output=null`、`outputContainsMarker=null`（175） | confirmed | JSON:176-183；null 不进必需 checks（`t3-eval.mjs:43-52,2810-2823`）[源码确认] |
| 回复 `T3-CODIAN-TOOL-OK`、`replyContainsMarker=true`（176） | confirmed | JSON:190,228 [亲自验证] |
| ttft 7515、stream/false、total 7608、`completed`（177） | confirmed | JSON:184-188 [亲自验证] |
| providerTurn：16870 / 16640 / 0.9864 / 11 / reasoning 0 / used 16881 / max 950000 / events 4（181） | confirmed | JSON:194-204；16870+11=16881 [亲自验证] |
| turnTokenUsage：33645 / 20992 / 0.6239 / 48 / reasoning 0 / cacheCreation 0 / complete / models（182） | confirmed（ratio 路径见 §3.6） | JSON:207-217,220 [亲自验证] |
| required checks 8 项全 true（184） | confirmed | JSON:222-226,228-230；`outputContainsMarker:null`（227）非必需 [源码确认] |
| cleanup 五项 true + `errors:[]`（188） | confirmed | JSON:24-31；独立审计报告 48 §1-2 亦 `clean` [亲自验证] |
| scope 仅 read+operate、TTL 15m；白名单外 decline 并判失败（190） | confirmed（措辞见 §3.7） | `t3-eval.mjs:28,1117-1120,3035-3038,2461-2470` [源码确认] |
| 未读写真实 Vault（仅 `os.tmpdir()`）（191） | confirmed | `t3-eval.mjs:3042-3046`；脚本无 Vault 路径 [源码确认] |
| 清理独立核查（189） | confirmed（非 JSON 字段，交叉证据） | 报告 48:30-37 独立 `t3 auth session list`/`/api/projects`/临时目录复查 [文档描述+亲自验证] |

## 2. 比率重算（`Math.round(c/i*10000)/10000`，`t3-eval.mjs:452`）

| 作用域 | 分子/分母 | 精确值 | 4 位小数 | EVALUATION 显示 | 结论 |
| --- | --- | ---: | ---: | --- | --- |
| kv Turn 1 | 189 / 15119 | 0.0125008 | 0.0125 | 0.0125；1.25%（1.2501%） | 正确 [亲自验证] |
| kv Turn 2 | 18391 / 18411 | 0.9989137 | 0.9989 | 0.9989；99.89%（99.8914%） | 正确 [亲自验证] |
| tool providerTurn | 16640 / 16870 | 0.9863663 | 0.9864 | 0.9864 | 正确 [亲自验证] |
| tool turnTokenUsage | 20992 / 33645 | 0.6239263 | 0.6239 | 0.6239（62.39%） | 正确 [亲自验证] |

- 附带算术核对：15119+8=15127、18411+9=18420、16870+11=16881（= `usedTokens`，JSON:65,112,201）；18411−15119=3292；9550−8588=962 ms（其中 `delay(300)`×2=600 ms，`t3-eval.mjs:2220`）[亲自验证+源码确认]。

## 3. 措辞/口径问题（首次核查的 required fixes；处置见 §8，均非数字错误）

1. **§3.1 `EVALUATION.md:164`："两轮 `providerTurn.tokenUsage` 均无 `cacheCreationTokens` 字段（`null`）"** — verdict: inaccurate（自相矛盾）。JSON:62,109 字段存在且值为 `null`（`normalizeTokenUsage` 对缺省/非数返回 null，`t3-eval.mjs:1841`）。Fix：改为"`providerTurn.tokenUsage.cacheCreationTokens` 均为 `null`（上游未上报）"，与第 212 行及报告 44:75 一致。→ §8 已修。
2. **§3.2 `EVALUATION.md:151` / 报告 44:26-27："exit 0" 与 "进程约 22.6 s"** — verdict: gap。JSON 无 exit code 与墙钟字段；`durationMs=22417`（22.417 s）。Fix：删去"22.6 s"或注明系主协调者外部计时；exit 0 可保留但注明由 `ok=true` 推出（`t3-eval.mjs:3641`）。→ EVALUATION 改 22.4 s；报告 44:27 残留"22.6s"（§8）。
3. **§3.3 `EVALUATION.md:165`："Turn 1 为冷/低命中"** — verdict: minor overclaim（"冷"）。报告 36 §4 指出首轮已有 189 cached 说明公共前缀已被缓存/预热，不能称冷启动。Fix：改"Turn 1 低缓存占比（189/15119，1.25%；不排除共享静态前缀）"；"高复用…语义一致" 有对冲，可保留或改"高缓存占比"。→ §8 已修。
4. **§3.4 `EVALUATION.md:151`"3 个模型 turn" / 报告 44:27"3 次模型 turn"** — verdict: minor inaccuracy。JSON 是 3 个用户轮（kv 2 + tool 1），而 tool 轮含多次模型响应（`turnTokenUsage` 33645≈2×16870，JSON:208 vs 196），实际模型响应 ≥4 次。Fix：改"3 个轮次（turn）"。→ §8 已修。
5. **§3.5 `EVALUATION.md:164`"每轮仅一次 provider 响应"、报告 44:42"（各仅一次模型响应）"** — verdict: confirmed-but-inferred。JSON 无响应次数字段；`tokenUsageEvents`（3/3/4，JSON:58,105,194）是 `provider-turn.updated` 事件计数（`t3-eval.mjs:1878-1894,1944`）非响应数。"仅一次响应"由 `providerTurn`≡`turnTokenUsage` 数值相等推得，属合理推断。Fix：措辞改"数值相等表明每轮仅一次模型响应"。→ §8 残留（未改，minor）。
6. **§3.6 `EVALUATION.md:182` 把 `turnAggregateCacheHitRatio` 列在 `turnTokenUsage` 行** — verdict: minor path imprecision。JSON 中该字段在 `scenarios[1].turnAggregateCacheHitRatio`（JSON:220），由 `t3-eval.mjs:2764-2765` 以 turnTokenUsage 计算；值 0.6239 正确。Fix：加注"场景级字段，由 turnTokenUsage 计算"。→ §8 已加注；但 182 行新增的 0.9864 路径注记有误（§8）。
7. **§3.7 `EVALUATION.md:190`"白名单只接受规范 `pwsh -Command 'echo T3-CODIAN-TOOL-OK'` 形态"** — verdict: confirmed（表述可更精确）。正则（`t3-eval.mjs:40-41`）接受 `pwsh`/`pwsh.exe` 或带引号的 `X:\...\pwsh.exe`（任意盘符）+ 固定 ` -Command 'echo T3-CODIAN-TOOL-OK'`；其余 decline 且 `errorCode=non-harmless-command`（:2461-2470）。可选加注。→ §8 未改（可接受）。
8. **`maxTokens=950000` 解释缺失（`EVALUATION.md:181` 仅列数值）** — verdict: gap（轻微）。报告 44:59 解释正确（Codex 可用窗口 1,000,000×95%，非模型硬上限，官方 1M；报告 36 §1,§3 佐证；2026-12-20 官方 `text-models-matrix.md` 抽查确认 `MiniMax-M3.1-Flash` 上下文 `1M`）。Fix：EVALUATION tool 表下补一行同口径注释。→ §8 已修。

## 4. 报告 44 专项核对（首次核查时；修复情况见 §8）

| 项（行） | 结论 | 证据 |
| --- | --- | --- |
| 环境/授权/配额/隔离（11-18） | confirmed | JSON:3-23,234；计划:4,6,10-22（`t3CliVersion` 设计稿见 35 §2）[文档描述] |
| 退出码 0、`durationMs=22417`、无自动重试（26-27） | confirmed（"22.6s" 见 §3.2；脚本无重试循环，仅 `attempted` 防重复 respond，`t3-eval.mjs:2430-2431`） | JSON:4-5；[源码确认] |
| "离线自检 `node --test`"（28） | **inaccurate**：`package.json` 无 `node --test` 脚本，测试用 vitest（`tests/t3-eval.test.ts:6` import `vitest`）。Fix：改 `npx vitest run tests/t3-eval.test.ts`（EVALUATION:216 正确） | `package.json:7-16` [源码确认] |
| kv 表、观察、口径（32-44） | confirmed | 同 §1；`inputTokens` +3292（69）算术正确；"+上一轮对话历史与回复" 为 [推测] 未直接拆分 |
| 审批时间戳：`resolvedAt 27.585Z` 早于 `approvalRespondedAt 27.594Z`（50） | confirmed（事实）；原因解读标 [推测] 恰当；`approvalResolveLatencyMs` 用本地接收时刻 `resolvedLocalAt`（`t3-eval.mjs:2421-2422`），故与 ISO 差 10ms 不矛盾 | JSON:167-172 [源码确认] |
| 命令执行 27.569→29.851Z ≈2.28 s、`output=null`（51） | confirmed（2.282 s）；"item 创建时刻" 属 [推测] | JSON:176-183 [亲自验证] |
| tool 双作用域表、checks（54-57） | confirmed | JSON:194-231 [亲自验证] |
| 950000 解释、+19ms/2.28s/7.6s 分析（59,70） | confirmed | 报告 36 §3；JSON:151-188 [文档描述+亲自验证] |
| TTFT 口径与源码引用 `t3-eval.mjs:683-695`（72） | confirmed；引用区间略宽（首个非空 `assistant_message` 处理在 661-689，streamed 在 683） | `t3-eval.mjs:661-689` [源码确认] |
| 场景 durationMs 分解 9550=8588+962、8011=7608+403（73） | confirmed（962 含 `delay(300)`×2=600 ms） | JSON:41,153;`t3-eval.mjs:2220` [亲自验证+源码确认] |
| 探针数值仅出现在"不得混用"对照段（74） | confirmed；数值与计划:15,19 一致，未混入结果表 | 计划:15,19；EVALUATION R7 段 grep 探针值 NONE [亲自验证] |
| 字段差异（75） | confirmed | JSON config 无 `t3CliVersion`；cleanup 多两项 verified；null vs 0 [亲自验证] |
| 局限/后续/结论（77-101） | confirmed；无费用/节省金额、无"KV cache 已验证"无保留表述、明确"不得表述为已验证/费用节省" | 全文 grep [亲自验证] |

## 5. 工程指标与门禁复跑（首次核查 `EVALUATION.md:193-204`）

| 声明 | 本研究员复跑结果 | 结论 | 证据 |
| --- | --- | --- | --- |
| typecheck 0 | `npm run typecheck` 通过（0 错） | confirmed | 实跑 2026-12-20 [亲自验证] |
| lint 0 / 0 | `npm run lint` 通过（含新脚本/测试） | confirmed | 实跑 [亲自验证] |
| lint:obsidian 0 errors / 1 warning（`src/settings-tab.ts:6`） | 0 errors / 1 warning，`src/settings-tab.ts:6:14 prefer-setting-definitions` | confirmed | 实跑 [亲自验证] |
| 40 文件 / 475 用例（+1 / +106） | QA `gate-test-coverage.log`：`40 passed / 475 passed`、`tests/t3-eval.test.ts (106 tests)`；单文件隔离复跑 106/106 通过；基线 369+106=475 | confirmed | `.autonomous-dev/qa/gate-test-coverage.log`（18:10:30）[亲自验证] |
| 覆盖率 87.39 / 80.48 / 90.07 / 87.39 | QA 日志 `All files 87.39 / 80.48 / 90.07 / 87.39`；`git status` 无 `src/**` 改动 | confirmed | 同上 [亲自验证] |
| `main.js` 282,801 B / 余量 12,111 B（4.11%） | `stat` 282,801 B；`git status main.js` 无改动；门禁 `MAX_BUNDLE_BYTES=288*1024=294,912`（`scripts/bundlePolicy.mjs:6`）；12111/294912=4.11% | confirmed（未重建重测，属"未变"） | 实跑 [亲自验证+源码确认] |
| 运行时依赖 0 / 脚本零新增依赖 | `package.json` 无 `dependencies`，未改；脚本仅 `node:*` | confirmed | 实跑 [亲自验证] |
| 测试"无网络调用"（204） | 仅 `spawnSync` 本地 Node CLI（`--help`/`--dry-run`/`--self-test`/非法参数，`tests/t3-eval.test.ts:585-649`）；无 http/net/fetch 引用 | confirmed | [源码确认] |

- **新发现（flaky 测试，首次核查）**：本研究员 `npm run test:coverage` 于 18:09:43 启动，途中 QA 于 18:10:13 写出 `.autonomous-dev/qa/gate-lint-obsidian.log`，触发 `tests/t3-eval.test.ts:48` 失败（474/475）；18:14:25 单文件隔离复跑 106/106 通过，QA 覆盖日志 475/475。根因：当时 `runEvalCli`（`tests/t3-eval.test.ts:21-48`）对**整个** `.autonomous-dev/` 做前后快照断言零新增，任何并发写该目录的进程都会造成假阳性失败；脚本 `--dry-run` 本身未写文件。→ §8：已修复。

## 6. 泄露与路径扫描（首次核查；修复后复查见 §8）

| 检查项 | 结果 | 证据 |
| --- | --- | --- |
| token / `wsTicket=` / Bearer 凭据 / 长随机串 | 0 真实命中；仅测试夹具（`ticket123`、`abc.def.ghi`、合成 `Authorization` 字符串，位于 `t3-eval.mjs:3332-3575`、`tests/t3-eval.test.ts:337-358,492-534`） | grep [亲自验证] |
| 已撤销 session id | 脚本/测试/EVALUATION/报告 44/JSON：0 命中（含 8 位前缀）。**范围外观察**：报告 48:31 首次核查时明文含完整 session id（报告 48:30 已截断），与报告 41:108"报告不出现 sessionId"不一致 → §8：已替换为占位符 | grep [亲自验证] |
| 真实 Vault 路径 | 脚本/测试/EVALUATION/报告 44：0。**计划文档** `2026-12-20-r7-minimax-eval.md:45` 首次核查时含真实 Vault 绝对路径（作为"不读写"约束说明）→ §8：已去除；报告 38:38 首次核查时为匿名合成例 `<user-home>\<vault>`（可接受，但 §8 发现该文件被脱敏批处理损坏） | grep [亲自验证] |
| 个人本机路径 | 无 `C:\Users\<name>`；`E:\Projects\T3-Codian\.autonomous-dev\verify\r7-obsidian`（报告 39:49）为仓库路径，`E:/x/t3-eval.mjs` 为 url 测试夹具，可接受 | grep [亲自验证] |
| 报告 44"不含 token/wsTicket/真实 Vault 路径"（5） | confirmed | grep [亲自验证] |

## 7. 其他次要观察（首次核查）

- JSON `generatedAt` 实为运行开始时间（`new Date(startMs)`，`t3-eval.mjs:2872`）：`generatedAt 09:00:12.108Z` 早于 scenario1 `startedAt 09:00:14.503Z`（JSON:39），scenario2 结束 `09:00:32.065Z`（JSON:152），加约 2.5 s 清理 ≈ start+22417 ms。报告 44:11 仅当"日期"用，无误导；EVALUATION 未引用。建议后续 schema 更名 `startedAt` 并加 `finishedAt`。
- 报告 48 确认存在第二份 QA 运行 `minimax-run-qa.json`（20,493 ms、ok true、cleanup 五项 true）；§8 已补核 run-2。
- MiniMax 事实抽查（2026-12-20，curl `platform.minimax.io/docs/guides/text-models-matrix.md`、`.../text-prompt-caching.md`）：`MiniMax-M3.1-Flash` 上下文 `1M`；提示缓存文档确认自动前缀缓存、`cache_read_input_tokens`/`cached_tokens` 字段、示例 `cache_creation_input_tokens: 0`，与报告 36 §2 一致；Round 7 文档未引用定价数字，无无依据声明 [亲自验证+文档描述]。

## 关键要点（首次核查）

- EVALUATION 第 7 轮表值（run-1 的 4 组比率、TTFT、token、审批延迟、cleanup、durationMs/schema/ok）与 run-1 JSON 逐字段一致；比率重算 0.0125 / 0.9989 / 0.9864 / 0.6239 舍入正确；工程指标经复跑与 QA 日志证实。
- 首次核查的小修项：`EVALUATION.md:164`"无字段（null）"、`:151`"3 个模型 turn"与"22.6 s"、`:165`"冷"、`:182` 比率归属、`:181` 补 950000 注释、报告 44:28 `node --test`；处置见 §8。
- 口径合规：未把提示缓存写成"已验证 KV cache"，未写费用/节省，探针值仅出现在报告 44 的"不得混用"对照段，未把 950000 写成模型硬上限，未做统计显著性外推。
- 首次核查发现 `tests/t3-eval.test.ts` 对 `.autonomous-dev/` 全树快照导致并发 flaky；§8 确认已修复。
- 首次核查的卫生项（计划路径、报告 48 session id、报告 47 前缀）已在 §8 复核：已处理，但脱敏批处理造成报告 38/47 文本损坏，报告 38 待修。

## 候选 Backlog（7 项评分；`Priority = U×I×E×F/(D+M+R)`，U/I/F/D/M/R∈1–5，E∈[0,1]）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 | 状态（§8） |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| FC-1 | 修复 `tests/t3-eval.test.ts:21-48` 的 `runEvalCli` 快照范围，消除并发写入下 flaky | 2 | 2 | 0.95 | 4 | 1 | 1 | 1 | **5.07** | 多 Agent 并行跑门禁时必然并发写 `.autonomous-dev/`，测试会假阳性失败；改动仅测试文件 | **已完成**（§8） |
| FC-2 | Round 7 文档精确性小修 + 脱敏报告 48 session id、计划真实 Vault 路径 | 2 | 1 | 1.0 | 3 | 1 | 1 | 1 | **2.00** | 零成本消除可被外部审阅指出的表述瑕疵与路径/标识残留 | **部分完成**；残留见 §8 |
| FC-3 | harness schema 可读性：`generatedAt`（实为开始时间）改名/补 `startedAt`/`finishedAt` | 1 | 1 | 0.9 | 3 | 1 | 1 | 1 | **0.90** | 仅影响 JSON 自描述清晰度，当前文档未误用该字段，优先级低 | 未做 |

## 待验证问题（首次核查；状态见 §8）

1. "进程约 22.6 s"与 exit 0 是否有当时 stdout/runner 日志可核对？→ §8：EVALUATION 已改 22.4 s；报告 44:27 仍 22.6s。
2. 工具轮是否确有 2 次模型响应（由 `turnTokenUsage`≈2×`providerTurn` 推得）？→ §8：EVALUATION 已明确表述 + 定义 `tokenUsageEvents`。
3. 报告 48 session id 与计划 Vault 路径是否需提交前脱敏？→ §8：已替换；但报告 38 新发现损坏，报告 48:24 线程前缀仍在。
4. 测试 flaky 是否已在 QA 门禁备注？→ §8：测试已修复，481/481 通过。

## 8. 追加核查（18:40–18:50 复检；修复后工作树）

- 范围：复核 `EVALUATION.md:143-228`、报告 44（101 行）、38/46/48/50、计划、`scripts/eval/t3-eval.mjs`（3,747 行）、`tests/t3-eval.test.ts`（733 行）与 `.autonomous-dev/eval/minimax-run-{1,qa,2}.json`；未发起 live 调用。首次核查 §1–§6 的 `t3-eval.mjs` 行号属 18:11 修订（3,651 行版）；当前锚点见下。

| 更新项（位置） | 结论 | 证据 |
| --- | --- | --- |
| 22.4 s（EVAL:151） | confirmed | run-1 JSON:4 `durationMs=22417` → 22.417 s；但报告 44:27 仍"约 22.6s"，与 EVAL 不一致（残留 minor） |
| 3 条用户 dispatch / harness turn、tool 轮两次响应、`tokenUsageEvents=4` 定义（EVAL:151,166；44:27,42,59） | confirmed | run-1 JSON:42-137（kv 2 turns）；`turnTokenUsage` 33645 vs `providerTurn` 16870（JSON:196,208）；事件计数定义 `t3-eval.mjs:1856-1867,1913,1922` |
| `cacheCreationTokens` 字段存在但值为 null（EVAL:164；44:42,75） | confirmed | run-1 JSON:62,109（`null`）vs :74,121（`0`） |
| Turn 1 低缓存措辞（EVAL:165） | confirmed | 189/15119=1.25%；"冷"已删；与报告 36 §4 一致 |
| 图例 bullet、TTFT 口径（EVAL:166） | confirmed | 当前 `t3-eval.mjs:603-671`（`ttftFromEvents`），streamed 653-654；`ttftSource=stream` 取自 `turn-item.updated` 的 `assistant_message` |
| maxTokens 950000 解释（EVAL:182） | confirmed | 1,000,000×95%=950,000；报告 36 §1,§3；官方矩阵抽查 `MiniMax-M3.1-Flash` 1M |
| commandSource 标签（EVAL:172） | confirmed | run-1/run-qa JSON:162 `turn-item`（旧版）；run-2 JSON:162 `turn-item:nativeItemRef`；当前脚本 `t3-eval.mjs:527-582` 实现 `turn-item:nativeItemRef`/`turn-item:single-command` |
| 命令显示说明（EVAL:173；44:49） | confirmed | `JSON.parse` 后 run-1 JSON:161 值含双反斜杠（`C:\\Program…`），展示归一化为单反斜杠，语义相同 |
| model slug 注释（EVAL:149） | confirmed（`claudeAgent` slug 为 [文档描述 plan:9]） | 预检失败报 `model-not-available`：`t3-eval.mjs:1964-1976` |
| ratio 0.6239 scope（EVAL:183） | confirmed（建议注 `scenarios[1].turnAggregateCacheHitRatio`） | run-1 JSON:220；`t3-eval.mjs:2743` |
| **EVAL:182 `（providerTurn.tokenUsage.cacheHitRatio）` 路径注记** | **inaccurate（新残留）**：`providerTurn.tokenUsage` 无 `cacheHitRatio` 键（run-1 JSON:195-204）；0.9864 位于 `scenarios[1].cacheHitRatio`（JSON:219，`t3-eval.mjs:2739`）。Fix：改"`scenarios[1].cacheHitRatio`（由 providerTurn.tokenUsage 计算）" |
| 独立 QA 复跑（EVAL:192） | confirmed | run-qa JSON：durationMs 20493(:4)、ok(:5)；15052/128=0.0085(:60-61,83；128/15052=0.008503)；18344/18324=0.9989(:107-108,130)；16872/16775=0.9943(:196-197,219)；33647/16903=0.5024(:208-209,220)；approvalLatencyMs 23(:169；resolve 为 24(:172)，未列)、reply(:190)、cleanup 5/5(:24-31) |
| **run-2 `durationMs=24090`（EVAL:193）** | **inaccurate（新残留）**：`minimax-run-2.json:4` 为 `durationMs: 23938`（generatedAt 09:32:04.682Z → 末场景完 09:32:26.079Z + 清理 ≈2.5s）；全部文档/`.autonomous-dev` 无 24090 佐证。Fix：改 23938（若 24090 为外部墙钟，另注） |
| run-2 其余值（EVAL:193） | confirmed | ok(:5)；15054/128=0.0085(:60-61,83)；18423/15104=0.8198(:107-108,130；0.819845)；16939/16843=0.9943(:196-197,219)；33783/17033=0.5042(:208-209,220)；accept 18/resolve 18(:169,172)；`turn-item:nativeItemRef`(:162)；reply(:190)；cleanup 5/5(:24-31)。另注 run-2 Turn 1 `reasoningTokens=78`(:75)、output 85(:63)，与"始终思考"一致、不与 EVAL 矛盾 |
| "独立核查无残留会话/临时目录"（EVAL:193） | gap（轻微）：报告 48 标题/内容仅覆盖 run-1 与 run-qa；run-2 清理依据为 JSON cleanup 5/5(:24-31)。建议改"JSON cleanup 五项 true"或补审计记录 |
| 三次运行定性结论（EVAL:195） | confirmed | 三份 JSON 均 ok=true；Turn 2 `kvCacheObserved=true`；tool 8 项必需 checks true；cleanup 5/5 |
| 工程指标 40/481、112 Vitest、106 self-test、覆盖率、main.js（EVAL:204-215） | confirmed | 复跑 `npm run test:coverage`（cwd `E:/Projects/T3-Codian`，18:44）：40 passed / 481 passed、`tests/t3-eval.test.ts (112 tests)`、All files 87.39/80.48/90.07/87.39；`node scripts/eval/t3-eval.mjs --self-test`：106 passed, 0 failed；typecheck/lint 0、lint:obsidian 0 errors/1 warning(:6:14)；`main.js` 282,801 B 且 git clean（未重建）；QA recheck 日志 18:37:59 一致 |
| 报告 44 修复项（28,42,49,52,59,70,73,86,101） | confirmed；残留 minor：44:27 仍"约 22.6s"；44:72 仍引 `t3-eval.mjs:683-695`（当前该函数在 603-671，建议改 `:603-671`）；44:73 tool 分解"约 300ms"实际余量 342ms（61+7608=7669，8011−7669=342；kv 227+6213+351+2375+384=9550 吻合）；44:69"+上一轮对话历史与回复"未就地标 [推测] |
| 首次核查残留 minor：EVAL:151/44:26,99 "exit 0"；EVAL:164"每轮仅一次 provider 响应" | 未改（可接受） | exit 0 未存 JSON，可由 ok=true→`t3-eval.mjs:3737` 推出；"一次响应"由两作用域数值相等推得，建议加"数值一致表明" |
| flaky 测试（原 §5） | **已修复** | `tests/t3-eval.test.ts:22-42` 改为私有临时目录 + `TMP/TEMP` + `--out` 断言；复跑 481/481 通过 [源码确认+亲自验证] |
| 脱敏：plan / EVAL / 44 / 46 / 48 | confirmed | 计划:22 `<probe-project-id>`、:45 不再含路径；脚本/测试/EVAL/44/46/48 中真实 Vault 名称全串与个人盘符路径前缀均 0；完整 UUID 仅见 gitignored JSON 与既有 tracked 文档；已撤销 session、审计会话、探针项目与 QA 瞬态项目/临时目录标识（7 类片段）全 0；48 已用 `<redacted-session-id>`/`<audit-session-*>` 占位 |
| 脱敏残留：报告 48:24 | minor：仍含 run-1/qa 的 threadId 8 位前缀（`e0607bf3…`、`05ec3ab5…`、`04fe8a9f…`、`636c971a…`）；非会话/项目标识，可选脱敏 |
| 脱敏残留：报告 50:36 | minor：审计表引用 47 旧行号并带个人盘符目录前缀的占位文本（已脱敏，不复述）；建议改写为"已改为占位"不带路径前缀（他人报告，未改） |
| **脱敏事故：报告 38** | **未修复/损坏**：行 32-35、38 的规范白名单命令字面量 `T3-CODIAN-TOOL-OK` 被误改——其中大写 `O` 全部变成 `b`（6 处）；行 38/57 的 `Obsidian` 首字母同样变成 `b`；`<real-vault>` 出现 0 次；行 38 仍含 `<user-home>\` + Vault 名（首字母已误改），未正确替换为 `<real-vault>`。需修复 6 行（32,33,34,35,38,57）并替换为 `<real-vault>` |
| **脱敏事故：本报告 47** | 18:28 被误改（小写 `a`→`b`、`<`→`r`，如英文 "Vault""minimax" 等词被破坏）；本次由作者全文重写恢复，并移除会话前缀与路径字面量 |

- 工具观察（非仓库缺陷）：从 Git Bash 小写盘符 cwd（`e:\Projects\T3-Codian`）跑 `npm run test:coverage` 时，v8 文本报告把每个 `src` 文件列两次（一次 0%），汇总变 39.94% 并报 per-file 阈值错；从 `E:/Projects/T3-Codian`（大写/ PowerShell）运行得到 87.39/80.48/90.07/87.39。建议 CI/本地复跑使用大写盘符或 PowerShell。
- 当前 `t3-eval.mjs` 关键锚点（3,747 行；修正首次核查旧行号）：`REQUIRED_SCOPES` 28；ALLOWLIST 37-38；`TOOL_REQUIRED_CHECKS` 40-49；`cacheHitRatio` 447；`extractApprovalCommand` labels 527-582；`ttftFromEvents` 603-671（streamed 653-654）；`normalizeTokenUsage` cacheCreationTokens 1819；`tokenUsageEvents` 1922；preflight `model-not-available` 1964-1976；`kvCacheObserved` 2225；`approvalResolveLatencyMs` 2400；decline 2440-2450；`scenario.cacheHitRatio` 2739 / `turnAggregateCacheHitRatio` 2743；`outputContainsMarker` checks 2795-2800；`scenario.durationMs` 2816；`scopesOk` 3019；`mkdtemp` 3025；cleanup await 3127；`report.durationMs` 3139；exit 3737。
