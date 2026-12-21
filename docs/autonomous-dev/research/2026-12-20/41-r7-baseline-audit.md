# 41 — 第 7 轮评测基线与 `EVALUATION.md` 新增章节规格（r7-baseline-audit）

- 角色/日期：`r7-baseline-audit`（只读审计；仅写本报告，不改源码/配置/其它文档）；2026-12-20；分支 `feat/autonomous-dev` @ `48e6126`（第 6 轮记录提交，`git log -1`）[亲自验证]
- 结论：第 7 轮（BL-061）须继承第 6 轮工程基线并首次产出真实运行数据；新增章节的数字只能来自 `schema: t3-codian-eval/v1` 的 `--out` JSON 与实跑门禁，探针值（plan:12-22）不得写入结果表。

## 1. Round 7 必须继承/扩展的当前基线

| 指标 | 当前基线（第 6 轮后，2026-12-20） | 证据 |
| --- | --- | --- |
| 测试文件 / 用例 | 39 / 369（全过） | `EVALUATION.md:133`、`STATE.md:52` [文档描述]（实跑记录） |
| 覆盖率 Stmts / Branch / Funcs / Lines | 87.39 / 80.48 / 90.07 / 87.39 | `EVALUATION.md:134`、`STATE.md:52` [文档描述] |
| `main.js` 字节 / 门禁余量 | 282,801 B；硬门禁 294,912 B（288 KiB）；余量 12,111 B（4.11%）；运行时依赖 0 | `EVALUATION.md:135-136` [文档描述] |
| 门禁 | typecheck 0 / lint 0 / lint:obsidian 0 errors·1 warning（`src/settings-tab.ts:6` 既有） | `STATE.md:52` [文档描述] |
| 11 维度相关评分 | 核心工作流 4、T3 集成 4、稳定性 4、性能 4、可维护性 3；安装上手 R6 由 3 上调至 4 | `EVALUATION.md:39-51,139` [文档描述] |
| TTFT | **未测**；基线仅引历史 15.5s/19.8s（旧版“点击发送→首条回复”，未复测、不可比） | `EVALUATION.md:41,56`、`docs/STATUS.md:17` [文档描述] |
| 会话恢复 | 仅代码流程估算“恢复会话 2 步”；无实测恢复成功率、无断线重连/flaky 统计 | `EVALUATION.md:27,41,47` [文档描述] |
| 5,000 笔记 p95 | 测试只断言不打印：retrieval<200ms、sync<500ms、async<1000ms；06 报告一次性实测 retrieval p95 24.10ms、sync 109.28ms（冷启动建索引）、async 79.66ms；12 样本下 p95 实为最大值 | `tests/obsidian-index.test.ts:217-218`、`tests/retrieval.test.ts:116` [源码确认]；`06-performance-bundle-audit.md:16-18`、`EVALUATION.md:21` [文档描述] |
| 桌面 UI 实机与其他缺口 | 桌面实机未做：隔离 Obsidian + 真实 T3 Server 未验证；无真实截图；应用内 Browse 安装未实测；亦无 a11y 自动化、检索相关性样本集、macOS/Linux 验证 | `EVALUATION.md:53-61,141`、`STATE.md:70-71` [文档描述] |

## 2. `EVALUATION.md` 拟新增章节（精确模板，供文档实现者复制）

定位：追加在 `EVALUATION.md` 末尾（第 6 轮快照之后，现文件止于第 141 行）；标题固定 `## 第 7 轮实机评测（minimax-m3.1-flash）`。截至本审计 `.autonomous-dev/eval/` 只有探针脚本、**没有** `minimax-run-*.json` [亲自验证 `ls`]；`<...>` 必须由主协调者真实运行的 `--out` JSON 与实跑门禁输出替换，禁止用 `docs/superpowers/plans/2026-12-20-r7-minimax-eval.md:12-22` 的探针数字（16170/4096、16290/11068、32047/11257、8.6s 等）充当结果。

````markdown
## 第 7 轮实机评测（minimax-m3.1-flash）

> 数据源：`scripts/eval/t3-eval.mjs` 真实运行（JSON schema `t3-codian-eval/v1`，存 gitignored `.autonomous-dev/eval/`）与实跑门禁输出。表内每个数字必须可在该 JSON 或命令输出中找到；未取得写 `未测`，不写 0。除注明外证据等级为 [亲自验证]（主协调者实跑，2026-12-20）。TTFT = `dispatchAt` → 首个 `assistant_message` 增量；总时长 = `dispatchAt` → run completed（脚本口径）。

### 环境 / 服务 / 模型

| 项 | 值 | 证据 |
| --- | --- | --- |
| 日期 / 分支 / commit / 平台 | 2026-12-20 / `feat/autonomous-dev` @ `<measured>` / Windows 11 Pro for Workstations / Node `<measured>` | `git log -1`、`node -v` |
| T3 Server | 版本 `<measured>`；回环 origin `<measured>`；orchestration protocol `<measured>` | JSON `server` |
| Provider / 模型 | `<measured>`（预期 `codex` / `minimax-cn/MiniMax-M3.1-Flash`） | JSON `config` |
| 运行模式 / 隔离 | `approval-required`、`interactionMode: default`；`os.tmpdir()` 唯一临时项目（fixture `notes/eval-note.md`）+ `t3 project add`；未触碰真实 Vault | 脚手架 + 清理验证 |

### KV cache 两轮（场景 `kv-cache`，新线程）

对话：Turn 1 要求记住 `KV-MARKER-7421` 并仅回复 `EVAL-TURN-1`；Turn 2 询问标记并仅回复标记。`cache hit ratio = cachedInputTokens / inputTokens`（同作用域、`inputTokens > 0` 时计算，否则 `n/a`）；Codex 将 cache read 计入 `inputTokens`（见局限 2）。

| 轮次 | 作用域（JSON 路径） | 回复校验 | run 状态 | TTFT (ms) | 总时长 (ms) | `inputTokens` | `cachedInputTokens` | `cacheCreationTokens` | cache hit ratio |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Turn 1 | `providerTurns[].tokenUsage`（最后一次模型响应） | 含 `EVAL-TURN-1`：`<通过/失败>` | `<measured>` | `<measured>` | `<measured>` | `<measured>` | `<measured>` | `<未提供/不适用>` | `<measured/n/a>` |
| Turn 1 | `turnTokenUsage`（轮累计，`usageScope=<measured>`） | 同轮上条 | 同轮上条 | 同轮上条 | 同轮上条 | `<measured>` | `<measured>` | `<measured/未提供>` | `<measured/n/a>` |
| Turn 2 | `providerTurns[].tokenUsage` | 含 `KV-MARKER-7421`：`<通过/失败>` | `<measured>` | `<measured>` | `<measured>` | `<measured>` | `<measured>` | `<未提供/不适用>` | `<measured/n/a>` |
| Turn 2 | `turnTokenUsage` | 同轮上条 | 同轮上条 | 同轮上条 | 同轮上条 | `<measured>` | `<measured>` | `<measured/未提供>` | `<measured/n/a>` |

- 结论与口径：`kvCacheObserved = <true/false>`（以脚本断言 Turn 2 `cachedInputTokens > 0` 为准）；必须同时列出 Turn 1 与 Turn 2 数值——首轮也可能命中系统提示前缀缓存，**不得仅凭 Turn 2 > 0 归因于 Turn 1 对话复用**；`cacheCreationTokens` 缺失/未上报写 `未提供`，不写 0；`providerTurn`（最后一次模型响应）与 `turnTokenUsage`（该轮多次模型调用累计）不可相加、不可交叉相除。

### 工具调用与审批（场景 `tool-approval`，新线程）

指令：要求模型用 shell 执行 `echo T3-CODIAN-TOOL-OK` 并仅回复输出。

| 检查项 | 记录值 | 证据 |
| --- | --- | --- |
| 观察到审批请求 `approvalObserved` / `kind` / 命令 | `<true/false>` / `<measured>` / `` `<measured（脱敏）>` `` | `runtime-request.updated`/`approval_request`、`command_execution` |
| 白名单判定 / `decision` | `<命中/拒绝>` / `<accept/decline/cancel>` | 脚手架守卫 → `runtime-request.respond` |
| 审批延迟 `approvalLatencyMs` | `<measured>`（`approvalRespondedAt − approvalRequestAt`） | 事件时间戳 |
| 命令完成 | `<command_execution status；输出摘要>` | `turn-item.updated` |
| 助手回复校验 | `<通过/失败；回复摘要>` | `assistant_message` |
| run 状态 / TTFT / 总时长 | `<measured>` / `<measured>` ms / `<measured>` ms | JSON |

| 作用域（JSON 路径） | `inputTokens` | `cachedInputTokens` | `outputTokens` | `reasoning*` | `cacheCreationTokens` | 其他字段 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `providerTurns[].tokenUsage` | `<measured>` | `<measured>` | `<measured>` | `reasoningOutputTokens=<measured>` | `<未提供/不适用>` | `usedTokens=<measured>`、`maxTokens=<measured>` |
| `turnTokenUsage`（aggregate） | `<measured>` | `<measured>` | `<measured>` | `reasoningTokens=<measured>` | `<measured/未提供>` | `usageStatus=<measured>`、`models=<measured>`、`usageScope=<measured>` |

### 清理验证与复现命令

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 清理字段（`cleanup`） | `projectRemoved=<true/false>`、`sessionRevoked=<true/false>`、`tempDirRemoved=<true/false>`（`t3 project remove <id> --force`；`t3 auth session revoke <sessionId>`） | JSON `cleanup` |
| 残留复查 | `t3 project list` / `t3 auth session list` 无评测项目与 `t3-codian-eval-*` 会话：`<输出摘要>` | 主协调者实跑 |
| 真实 Vault | 未读取、未写入 | 全程仅临时项目 |

```bash
node scripts/eval/t3-eval.mjs --provider codex --model minimax-cn/MiniMax-M3.1-Flash --out .autonomous-dev/eval/minimax-run-<ts>.json
```

前置：本机 T3 Server 运行中、`codex` provider 为 `ready`、目录含 `minimax-cn/MiniMax-M3.1-Flash`、`t3` CLI 可用。离线检查：`node scripts/eval/t3-eval.mjs --dry-run`、`--self-test`、`npx vitest run tests/t3-eval.test.ts`。stdout 仅打印摘要，不打印 token/ticket。

### 本轮工程指标继承（须实测，不得沿用旧值）

| 指标 | 第 6 轮后 | 第 7 轮后 | 变化 |
| --- | --- | --- | --- |
| typecheck / lint / lint:obsidian / 运行时依赖 | 0 / 0 / 0 errors·1 warning / 0 | `<measured>` | `<measured>` |
| 测试文件 / 用例 | 39 / 369 | `<measured>`（含新增 `tests/t3-eval.test.ts`） | `<measured>` |
| 覆盖率 Stmts / Branch / Funcs / Lines | 87.39 / 80.48 / 90.07 / 87.39 | `<measured>` | `<measured>` |
| `main.js` 字节 / 门禁余量 | 282,801 / 12,111 B（4.11%） | `<measured>` | `<measured>` |

### 局限与验证缺口（必须保留）

1. **单次样本与环境**：每场景 1 次运行；无重复、无 p50/p95、无置信区间；不作统计显著性结论。仅本机 Windows 11 + Node v22.23.1 + 本机 T3 Server（nightly）；未测 macOS/Linux、远程 T3、稳定版 `v0.1.17`。
2. **Provider 与缓存字段**：仅 `codex`；`cachedInputTokens`/`cacheCreationTokens` 是否上报及含义随 provider 而异（`claudeAgent` 未测）；Codex 把 cache read 计入 `inputTokens`，`cache hit ratio` 只是“缓存输入占 input token 的比例”，不等同模型内部 KV cache 精确命中率。
3. **非 Obsidian UI 测试**：脚手架经 T3 HTTP/WS RPC 直接驱动，不经过 `ObsidianT3CodeView`；插件渲染、审批卡与 usage 展示未在桌面实机验证。
4. **TTFT 口径与其他未测**：脚本侧派发→首个 `assistant_message` 增量墙钟延迟，含本地调度/网络/模型首 token，不含插件 UI 渲染；与历史 15.5–19.8s（旧版本“点击→首回复”）不可直接比较。另未测：费用金额（未核实该模型经用户 T3 provider 的定价/缓存折扣）、>2 轮长会话缓存衰减、Context Pack 长笔记缓存效果、5,000 笔记实际 p95（测试仍只断言不打印）、会话恢复成功率、拒绝/取消审批路径、桌面 UI 实机。
````

## 3. 不得声称的内容（文案禁区）

1. **不得把 `cachedInputTokens` 观测写成无保留的“KV cache 已验证/命中率 X%”**：它是 provider 上报的缓存输入 token；Codex 将 cache read 计入 `inputTokens` 且 `cachedInputTokens ≤ inputTokens`，Claude adapter 以 `inputTokens = uncached + cacheRead + cacheWrite` 为分母——口径随 provider 变。`cache hit ratio` 仅可定义为 `cachedInputTokens / inputTokens`（`inputTokens > 0`）[源码确认 `CodexTurnTokenUsage.ts:156-169`、`CodexAdapterV2.ts:214-227`、`ClaudeTurnTokenUsage.ts:157-170` @ mirror `70e4319`]。
2. **不得用 Turn 2 `cachedInputTokens > 0` 单独证明跨轮对话复用，也不得混用作用域**：探针记录显示新线程首轮即可有 `cachedInputTokens=4096`（系统提示/前缀缓存），必须并列两轮数值、不归因于 Turn 1 标记 [文档描述 `plan:15`]；`providerTurn.tokenUsage` 取最后一次模型响应（Codex `last`），`turnTokenUsage` 是轮内累计增量，探针工具轮两者 `inputTokens` 为 16290 vs 32047（比值 67.9% vs 35.1%），相加或交叉相除均错 [文档描述 `plan:19`；源码确认 `CodexTurnTokenUsage.ts:69-95`]。
3. **不得写费用/节省**：未核实 `minimax-cn/MiniMax-M3.1-Flash` 经用户 T3 provider 的单价与缓存折扣；只报 token，不写金额、成本节省百分比或“每次约 ¥X” [文档描述 `plan:10,45-46`]。
4. **不得由单样本推断速度、改进或显著性**：没有多轮 p50/p95 与置信区间；TTFT 与历史 15.5–19.8s 口径/版本/模型不同，不可写成“较历史改善”；不可外推其它模型/provider/平台 [文档描述 `STATUS.md:17`、`EVALUATION.md:41,56`]。
5. **不得声称插件 UI 或审批卡已验证**：脚手架走 T3 WS RPC，不经过 `ObsidianT3CodeView`；只测白名单 `echo` 命令的 `accept` 路径，未测 decline/cancel、其它 kind、`acceptForSession` 或桌面 UI [文档描述 `plan:30-31,38,47`]。
6. **不得在未实跑时声称清理完成或门禁持平**：任一 `cleanup` 字段为 false 或未做残留复查须列为缺口；未重新 build+verify-bundle 不得写 `main.js`“不变” [文档描述 `plan:28,41,48`]。
7. **不得把未测项写成已通过，不泄露敏感值**：5,000 笔记 p95（只 `toBeLessThan` 不打印，基线 12 样本下 p95=max）、会话恢复成功率、Context Pack 缓存效果、桌面实机均未测 [源码确认 `tests/obsidian-index.test.ts:217-218`、`tests/retrieval.test.ts:116`；文档描述 `EVALUATION.md:53-61`、`06-performance-bundle-audit.md:16-18`]；报告与 JSON 摘要不出现 token、ticket、sessionId、真实 Vault 或本机用户目录路径 [文档描述 `plan:29,45`]。

## 4. 后续轮次建议补充的指标

- **多轮统计与工具审批矩阵**：`--repeat N`（建议 N≥5，最好 10）输出每场景 TTFT、总时长、`approvalLatencyMs` 的 p50/p95（标注冷/暖线程）；扩展 decline/cancel、`file-change`/`user_input` 等 kind、单轮多次审批（与 BL-024/BL-045 对齐）。
- **Context Pack 缓存效果**：固定长笔记入上下文，对照“有/无该笔记”及 3–5 轮，观察 `cachedInputTokens/inputTokens` 与 TTFT 变化（前缀稳定性）。
- **5,000 笔记实际 p95 输出**：测试/基准打印 retrieval、index sync/async、1 跳扩展 p50/p95/max，样本量由 12 提至 ≥20（当前 p95=max）；该项已由 BL-008（15.20）承载。
- **会话恢复成功率**：重载 Obsidian/断线重连 N 次，统计标签与草稿恢复、RPC `afterSequence` 追平、失败分类（对应 GOAL 核心工作流）。
- **插件 UI 端到端与平台/版本矩阵**：隔离 Obsidian 内测用户感知 TTFT 与审批卡；`claudeAgent` 变体、稳定版 T3 `v0.1.17`（BL-056）、macOS/Linux；成本仅在定价可核实时分项记录。

## 5. 关键要点

- 第 7 轮起点：39 测试文件 / 369 用例、覆盖率 87.39/80.48/90.07/87.39、`main.js` 282,801 B（余量 12,111 B）；计划不改 `src/**`，工程指标须实跑确认持平 [文档描述 `EVALUATION.md:133-136`、`STATE.md:52`]。
- 既有评估缺口集中在真实运行维度：TTFT 从未实测、会话恢复无成功率、5k p95 只断言不打印（且 12 样本下 p95=max）、无桌面 UI 实机 [文档描述 `EVALUATION.md:53-61`、`06-performance-bundle-audit.md:16-18`]。
- `cachedInputTokens` 是 provider 用量字段而非模型内部 KV cache 观测；Codex/Claude 均把 cache read 计入 `inputTokens`，`providerTurn`（last）与 `turnTokenUsage`（累计）口径不同，必须分作用域报告 [源码确认 mirror `70e4319`]。
- 模板要求所有数字来自 `schema: t3-codian-eval/v1` JSON 与实跑门禁；探针值只能用于设计说明，不得进 `EVALUATION.md` 结果表 [文档描述 `plan:9-22,36-41`]。
- 单次样本、仅本机 Windows、仅 codex provider、缓存字段依赖 provider、非 Obsidian UI 测试这五条局限必须原样保留；不得写费用、统计显著性或不加限定的“KV cache 已验证” [文档描述 `plan:38,45-48`]。

## 6. 候选 Backlog 项（7 项评分；公式 `U×I×E×F/(D+M+R)`）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-063 | `t3-eval` 多轮重复与 p50/p95 统计（`--repeat N`；TTFT/totalMs/approvalLatencyMs 分布；冷/暖标注） | 3 | 3 | 0.9 | 4 | 2 | 1 | 1 | **8.10** | 单样本无法区分噪声与回归，重复运行是让 BL-061 基线可用于后续对比的最小增量。 |
| BL-064 | Context Pack 长笔记缓存效果评测场景（长笔记入上下文，多轮测 `cachedInputTokens/inputTokens`、TTFT 及无上下文对照） | 4 | 3 | 0.85 | 5 | 3 | 2 | 1 | **8.50** | 把通用缓存观测转为 T3-Codian 知识工作流的核心价值指标（长上下文是否真正复用前缀缓存）。 |
| BL-065 | 工具审批行为矩阵（decline/cancel、多 kind、单轮多次审批、`approvalLatencyMs` 分布） | 3 | 3 | 0.9 | 5 | 2 | 1 | 1 | **10.13** | 当前只验证白名单 `echo` 的 accept 路径；用户控制写入还依赖拒绝/取消与多审批路径的实测证据。 |
| BL-066 | 会话恢复成功率度量（重载/断线重连 N 次：标签与草稿恢复、`afterSequence` 追平、失败分类） | 4 | 4 | 0.8 | 5 | 3 | 2 | 2 | **9.14** | GOAL 核心工作流包含会话恢复，当前只有代码估算 2 步、无实测成功率（与 BL-015 协同）。 |

## 7. 待验证问题

1. 本机 nightly `0.1.18-nightly.20261219.6491` 是否与镜像 `70e4319`（2026-11-17）用量语义一致（`inputTokens` 是否含 cached/write、`cacheCreationTokens` 是稳定 0 还是可能缺失）？需对照真实 `--out` JSON；该模型经用户 T3 provider 的缓存命中是否有独立计费口径（核实前只报 token）[推测]？
2. Turn 1 已有前缀缓存时，Turn 2 的 `cachedInputTokens` 是否足以说明跨轮对话复用，还是需 3+ 轮/时间间隔衰减观测 [推测]。
3. 模型是否每次都以白名单可接受的形式（PowerShell `echo` 引号/转义）请求命令？未命中脚本会 decline 并记失败，需实跑确认真实命令形态 [推测]。
4. 实际评测是否已运行并产出 `--out` JSON？截至本审计 `.autonomous-dev/eval/` 无 `minimax-run-*.json`；若失败/超时，`EVALUATION.md` 应记录失败而非填入数字 [亲自验证 + 推测]。
5. 插件 `ObsidianT3CodeView` 路径（审批卡、`src/ui/sidebar-model.ts:194` 缓存展示、UI 渲染耗时）与 harness RPC 路径差异多大？需隔离 Obsidian 桌面实测（BL-015/BL-035）[推测]。

## 8. 文档实现者检查清单

- [ ] 位置与标题：`EVALUATION.md` 末尾（现第 141 行之后）新增 `## 第 7 轮实机评测（minimax-m3.1-flash）`；不修改既有基线与第 1–6 轮快照。
- [ ] 数据来源与风格：仅取主协调者 `--out` JSON（`schema: t3-codian-eval/v1`）、stdout 摘要与实跑门禁输出；无值写 `未测`，禁止用探针数字填表；评测表用第 2 节模板，工程指标沿用 `指标 | 第 6 轮后 | 第 7 轮后 | 变化`；每个数字标注证据（JSON 路径或命令）。
- [ ] KV 两轮与审批轮：KV 同时填 `providerTurn`/`turnTokenUsage` 两作用域，`cacheHitRatio` 仅 `cachedInputTokens/inputTokens`（`inputTokens>0`），`cacheCreationTokens` 缺失写 `未提供`，回复校验与 `kvCacheObserved` 按脚本断言如实写；审批轮填 `approvalObserved`、`kind`、命令（脱敏）、白名单判定、`decision`、`approvalLatencyMs`、命令完成、助手回复校验、两作用域 token，失败/超时/decline 记为失败。
- [ ] 清理、复现、局限与文案禁区：填 `projectRemoved`/`sessionRevoked`/`tempDirRemoved` 与残留复查输出，复现命令/前置/离线检查完整；原样保留第 2 节“局限与验证缺口”4 条（单样本+本机环境、仅 codex+缓存字段 provider 相关、非 Obsidian UI 测试、TTFT 口径）；文案不得含费用/节省、统计显著性、“KV cache 已验证/命中率 X%”式无保留结论或插件 UI 已验证表述。
- [ ] 重新实跑 `typecheck`/`lint`/`lint:obsidian`/`test:coverage`/`build`+`verify-bundle` 后更新工程指标（含新增测试文件/用例数、覆盖率、`main.js` 字节）；未重跑不写“不变”。
- [ ] 同步更新 `STATE.md`、`BACKLOG.md`（BL-061 完成）、`RESEARCH.md`、`journal/2026-12-20.md`、`docs/STATUS.md`（按 plan:38-40）；报告不含 token/ticket/sessionId 或真实 Vault 路径。
