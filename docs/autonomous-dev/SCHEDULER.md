# SCHEDULER — 跨会话自主运行调度器设计与风险说明

> 状态：**脚本、单测、试运行已完成；计划任务未注册、未启用，等待用户一次性确认。**
> 最后更新：2026-12-20

## 1. 目标

让 100 天自主研发计划在交互会话之外也能按状态恢复、受控运行：每个调度周期启动一个**全新的非交互 Claude Code 会话**，读取 `docs/autonomous-dev/` 持久化状态，执行且仅执行一轮 `autonomous-dev` 闭环，保存 checkpoint 并本地提交。

## 2. 组成

| 文件 | 作用 |
| --- | --- |
| `scripts/autonomous-dev/policy.mjs` | 纯函数策略：日期/天数、运行准入、结果记账、退避与熔断、`claude` 参数构造、输出解析、守卫判定、运行锁。 |
| `scripts/autonomous-dev/runner.mjs` | Node CLI：`status` / `pause` / `resume` / `stop` / `unstop` / `reset-circuit` / `run [--dry-run]`。负责锁、状态文件、子进程超时与进程树终止、日志。 |
| `scripts/autonomous-dev/config.json` | 策略配置：起止日期、每日次数、间隔、单轮时长、预算、退避、熔断、锁超时、CLI 命令与模型。 |
| `scripts/autonomous-dev/prompt.md` | 每轮传给 `claude -p` 的指令模板（`{{DAY}}`/`{{DATE}}`/`{{RUN_INDEX}}`/`{{MAX_RUNTIME_MINUTES}}`）。 |
| `scripts/autonomous-dev/guard-hook.mjs` | `PreToolUse` Hooks 守卫；只在 `T3_CODIAN_AUTONOMOUS=1` 时生效。 |
| `scripts/autonomous-dev/session-start.mjs` | `SessionStart` Hooks：输出 `STATE.md` 摘要，便于新会话恢复。 |
| `scripts/autonomous-dev/install-scheduled-task.ps1` | 注册 Windows 计划任务；**默认 dry-run**，只有显式 `-Enable` 才注册。 |
| `scripts/autonomous-dev/uninstall-scheduled-task.ps1` | 移除计划任务；默认只报告，`-Enable` 才删除。 |
| `.claude/settings.json` | 挂接上述两个 Hooks。 |
| `.autonomous-dev/`（gitignore） | 运行状态：`state.json`、`runner.lock`、`PAUSE`、`STOP`、`logs/`。 |
| `tests/autonomous-dev-policy.test.ts` | 31 条单测覆盖策略、锁定、运行准入、结果记账、参数构造、输出解析、守卫与提示词。 |

## 3. 单轮执行流程

1. `runner.mjs run` 读取配置并校验（`validateConfig`，非法配置退出码 2）。
2. 创建单实例锁 `.autonomous-dev/runner.lock`（`wx` 独占；持有者 PID 存活且未超时则退出码 2 放弃本轮；死进程/超时/损坏锁自动接管并记录）。
3. 读取 `state.json` 并对齐 `PAUSE` / `STOP` 标记；`evaluateRun` 依次判定：
   - `stopped` / `paused` / `circuit-open`
   - `before-start` / `plan-complete`（`day > 100` 或本地日期晚于 `endDate = 2027-03-29`，**第 100 天后自动停止**）
   - `backoff`（`nextEligibleAt` 未到）
   - `daily-run-limit`（`maxRunsPerDay = 4`）
   - `daily-budget`（`costTodayUsd >= maxDailyBudgetUsd = 4`）
4. 生成提示词，构造参数：
   ```
   claude -p --output-format json --permission-mode dontAsk
          --max-budget-usd <min(单轮上限, 当日剩余预算)>
          --allowedTools <逗号分隔白名单> [--model <可选>] <prompt>
   ```
   **不使用** `--dangerously-skip-permissions` / `bypassPermissions`。
5. 以 `cwd = 仓库根（盘符大写归一化）`、`T3_CODIAN_AUTONOMOUS=1` 启动子进程；输出采集上限 4 MiB；超时（`maxRuntimeMinutes = 90`）后 `taskkill /PID <pid> /T /F` 终止整棵进程树。
6. 解析 JSON 结果（`total_cost_usd`、`is_error`、`result`、`num_turns`、`session_id`），写 `logs/run-<时间戳>.log` 与 `.json`。
7. `recordRunResult`：成功 → 清零连续失败、`nextEligibleAt = now + 45min`；失败 → 连续失败 +1、退避 `[15, 60, 180]` 分钟；连续失败达到 3 次 → `circuitBroken = true`。
8. 原子写回 `state.json`，释放锁。

## 4. 需求对照

| 要求 | 实现 |
| --- | --- |
| 单实例运行锁 | `runner.lock`（`wx`）；PID 存活检测 + `lockStaleMinutes=120` 过期接管 |
| 每轮最大运行时间 | `maxRuntimeMinutes=90` + 进程树强杀；计划任务 `ExecutionTimeLimit=100min` |
| 每日调用次数与费用预算 | `maxRunsPerDay=4`；`maxBudgetUsdPerRun=1.5`；`maxDailyBudgetUsd=4`；CLI `--max-budget-usd` 取单轮与当日剩余的最小值 |
| 失败重试与退避 | `backoffMinutes=[15,60,180]`，由 `nextEligibleAt` 控制；调度器可高频触发，到点才执行 |
| 上下文不足时保存状态 | 提示词要求 checkpoint 优先；每轮必须更新 `STATE.md` + journal 并本地提交 |
| 中断恢复 | 每轮从 `STATE.md` / `BACKLOG.md` 恢复；锁过期自动接管；`state.json` 记录 `lastStatus`/`lastError` |
| 重复任务检测 | 锁 + `minIntervalMinutes=45` + 当日次数/预算上限；每轮开始必须核对 `BACKLOG` 与 `STATE` |
| 日志持久化 | `.autonomous-dev/logs/run-*.log` + `.json`（含成本、耗时、摘要、stderr 尾部） |
| 手动暂停/停止入口 | `pause` / `resume` / `stop` / `unstop` / `reset-circuit` / `status` |
| 第 100 天自动停止调度 | `evaluateRun` 在 day > 100 或日期 > 2027-03-29 时返回 `plan-complete`，不再调用 `claude` |
| 连续失败熔断 | 3 次连续失败 → `circuitBreaker`；人工 `reset-circuit` 解除 |
| 不跳过权限检查 | `--permission-mode dontAsk` + 显式 `--allowedTools` 白名单；无危险跳过参数 |
| 安全边界 | `guard-hook.mjs` 在自主环境拦截 push/tag/merge/release/publish/危险 Git、真实 Vault 读写、修改安全边界文件 |

## 5. 自主模式守卫（`T3_CODIAN_AUTONOMOUS=1`）

- **读取拦截**（`Read`/`Glob`/`Grep`）：路径/模式包含 `Obsidian-Vault` 时拒绝；绝对路径必须位于仓库根目录内（防止从 `E:\Documents` 等上级目录间接遍历真实 Vault）。
- **Bash 拦截**（去引号归一化后按命令段与 token 判定，防 `p""ush` 之类拼接）：`git push`、`git tag`、`git reset --hard`、`git clean -f*`、`git switch/checkout main`、`git branch -d/-D/-m/-M`、`gh pr merge/create/comment/edit/close/reopen/review`、`gh issue/release create/comment/edit/close/delete/upload`、`gh api -X POST/PUT/PATCH/DELETE`、`npm|pnpm|yarn publish`、`--dangerously-skip-permissions` / `bypassPermissions`、任何（含引号拼接的）`Obsidian-Vault` 路径；当命令包含安全边界文件路径且带写操作特征（重定向、`tee`、`sed -i`、`rm`/`del`/`mv`/`cp`/`touch`、`writeFileSync` 等）时拒绝。
- **Write/Edit 拦截**：路径包含 `Obsidian-Vault`；修改 `.claude/settings.json`、`.claude/settings.local.json`、`scripts/autonomous-dev/{config.json,policy.mjs,runner.mjs,guard-hook.mjs}`。
- 被拦截时 Hook 以退出码 2 返回原因；自主 Agent 应记入 `STATE.md` 待用户授权，而不是绕过。Hook 负载无法解析时在自主模式下 fail-closed（exit 2）。
- 工具白名单（`--allowedTools`）同样收紧：`npm run/test/audit/ls`、`npx vitest/tsc/eslint`、`node scripts/*`、只读 `gh` 子命令、本地 git 命令等；不再放行任意 `node *`、`npx *`、`cat*`。
- 非自主会话（未设置环境变量）Hook 直接放行，不影响日常交互。

**已知局限（如实记录）**：守卫是基于命令文本与 token 的 best-effort 拦截，只防误操作与明显越界，**不是沙箱**；真正的隔离还依赖 `--permission-mode dontAsk` + 工具白名单 + 分支/仓库边界 + 人工审阅提交。不要把守卫当作对抗恶意提示注入的唯一防线。

## 6. 操作手册

```powershell
# 状态（JSON：第几天、是否允许、今日次数/花费、退避、锁、暂停/停止）
node scripts/autonomous-dev/runner.mjs status

# 试运行：只做策略判定与参数预览，不调用 claude；日志 logs/run-*-dry-run.json
node scripts/autonomous-dev/runner.mjs run --dry-run

# 手动执行一轮（会真实调用 claude 并消耗额度）
node scripts/autonomous-dev/runner.mjs run

# 暂停 / 恢复 / 停止 / 清除停止 / 熔断复位
node scripts/autonomous-dev/runner.mjs pause
node scripts/autonomous-dev/runner.mjs resume
node scripts/autonomous-dev/runner.mjs stop
node scripts/autonomous-dev/runner.mjs unstop
node scripts/autonomous-dev/runner.mjs reset-circuit

# 计划任务（默认 dry-run，不注册任何东西）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/autonomous-dev/install-scheduled-task.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/autonomous-dev/uninstall-scheduled-task.ps1
# 仅在用户明确同意后才加 -Enable 真正注册/卸载
```

任务计划程序注册内容（`-Enable` 时）：任务名 `T3-Codian-AutonomousDev`，每 4 小时触发一次，工作日/休眠错过时 `-StartWhenAvailable` 补跑，单次执行上限 100 分钟，`IgnoreNew` 防止并发，失败后 10 分钟重试 1 次（runner 自身的退避与熔断仍然生效）。

## 7. 试运行与校准记录（2026-12-20，真实输出）

1. `runner.mjs status`：day 1，`decision.allowed=true`，branch `feat/autonomous-dev`，无锁、无暂停/停止。
2. `runner.mjs run --dry-run`：生成参数 `-p --output-format json --permission-mode dontAsk --max-budget-usd 1.50 --allowedTools <白名单...>`，写入 `logs/run-*-dry-run.json`；未调用 `claude`。
3. 守卫冒烟：`git push` / `git p""ush` / `git switch main` / `git branch -D main` → exit 2 拦截；`Read`/`Glob`/`Grep` 指向 `Obsidian-Vault` 或仓库外绝对路径 → exit 2 拦截；`Edit E:\Documents\Obsidian-Vault\a.md`、`node -e "fs.writeFileSync('.claude/settings.json',...)"` → exit 2 拦截；`npm run test:coverage`、`node scripts/autonomous-dev/runner.mjs status` → exit 0；无效或空 Hook 负载 → 自主模式下 exit 2；未设 `T3_CODIAN_AUTONOMOUS` 时上述被拦截命令 → exit 0。
4. `install-scheduled-task.ps1`（无 `-Enable`）：打印计划与风险说明，未注册任务（`Get-ScheduledTask T3-Codian-AutonomousDev` 仍为空）。
5. `--dry-run` 不加锁、不回收锁、不调用 `claude`；只读检查已有锁状态并写 `logs/run-*-dry-run.json`。`pause/resume/stop/unstop/reset-circuit` 现在也在运行锁保护下修改标记与 `state.json`，避免与运行中的 `recordRunResult` 覆盖竞态。
6. 当 `claude` 退出码为 0 但 stdout JSON 无法解析（`costKnown=false`）时，按当轮 effective budget 保守计入花费，防止未知成本绕过日预算上限；日志中标注 `costKnown`。
7. `claude -p` 非交互冒烟：
   - `--max-budget-usd 0.05` + 简单 prompt：返回 `subtype=error_max_budget_usd`、`total_cost_usd=0.147555`。原因：本会话系统提示/技能/MCP 首轮约 29,446 输入 token，Claude Code 对该自定义模型（`commandcode/deepseek/deepseek-v4.1-flash[1m]`）报 `unrecognized_model`，按约 $5/M token 的回退价估算，单轮即超过 $0.05。
   - `--max-budget-usd 0.40` 同一 prompt：成功（`is_error=false`、`result="OK"`、`num_turns=1`、`total_cost_usd=0.116545`），stdout 为干净 JSON，stderr 仅有 `unrecognized_model` 警告。
   - **推论**：`maxBudgetUsdPerRun=1.5` / `maxDailyBudgetUsd=4` 只是保守初值；20 子 Agent 的完整一轮可能远超 $1.5 的回退计价。启用前需要用户确认预算档位，或为调度运行降低子 Agent 并发/轮次（例如计划任务用更小的波次）。达到预算上限时 CLI 会以 `error_max_budget_usd` 终止，runner 记为失败并进入退避/熔断（保护有效，但可能截断未完成的一轮）。
8. 现有环境：`claude.exe` 位于 `%USERPROFILE%\.local\bin`；模型与网关来自用户级 `~/.claude/settings.json`（`ANTHROPIC_BASE_URL=http://127.0.0.1:3425` 为本地网关，不是 T3 服务；T3 服务实际在 `127.0.0.1:3773`）。

## 8. 启用前需要用户确认的事项（一次性）

1. 是否允许注册并启用计划任务 `T3-Codian-AutonomousDev`（每 4 小时检查一次，最多每日 4 轮，单轮最长 90 分钟）。
2. 预算档位：`maxBudgetUsdPerRun` / `maxDailyBudgetUsd`（见下表；考虑上述回退计价与 20 子 Agent 波次的真实消耗）。
3. 确认调度轮次只在分支 `feat/autonomous-dev` 上本地提交，不 push/合并/发布（自主守卫会拦截；推送由主会话在用户授权后手动执行）。
4. 确认 `.claude/settings.json` 的 SessionStart/PreToolUse Hooks 保留；如需移除可随时删除对应条目。

### 预算档位参考（2026-12-20 校准）

单次 `claude -p` 首请求约 29k 输入 token，按当前未识别模型的回退计价（约 $5/M token）≈ $0.12–0.15；多子 Agent 轮次显著更高（迭代 1 的 20 子 Agent 调研约 2.77M token，迭代 2 约 1.14M token，按 harness 汇报累计）。`--max-budget-usd` 按 Claude Code 计算值截断，触顶会以 `error_max_budget_usd` 结束并计为一次失败（进入退避/熔断）。

| 档位 | `maxBudgetUsdPerRun` | `maxDailyBudgetUsd` | `maxRunsPerDay` | 适合 |
| --- | ---: | ---: | ---: | --- |
| 保守（当前默认） | $1.50 | $4 | 4 | 小步任务/少子 Agent，或先观察真实成本；20 子 Agent 大轮可能被截断 |
| 标准（推荐启用起点） | $4.00 | $10 | 4 | 常规自主轮（含调研 + 审查 + QA 子 Agent） |
| 积极 | $8.00 | $20 | 4 | 频繁的大型调研/20 子 Agent 波次，成本较高 |

- 也可以不改高预算，而把调度轮次的子 Agent 并发/数量限制在 3–6 个，或只把 20 子 Agent 波次留给人工触发的迭代（`prompt.md` 中约束）。
- 修改方式：编辑 `scripts/autonomous-dev/config.json` 的 `maxBudgetUsdPerRun` / `maxDailyBudgetUsd` / `maxRunsPerDay`（或 `--config <file>`），先 `node scripts/autonomous-dev/runner.mjs run --dry-run` 核对参数，再 `install-scheduled-task.ps1 -Enable`。

用户确认后执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/autonomous-dev/install-scheduled-task.ps1 -Enable
```

## 9. 回滚与停用

- 立即停止：`runner.mjs stop`（永久标记）或 `runner.mjs pause`（临时）；也可在任务计划程序禁用/删除任务（`uninstall-scheduled-task.ps1 -Enable`）。
- 清理运行态：删除 `.autonomous-dev/`（已 gitignore）不会影响仓库内容；`docs/autonomous-dev/` 的研发记忆保留。
- Hooks 回滚：从 `.claude/settings.json` 移除 `hooks` 条目；脚本本身不会在非自主环境触发拦截。
