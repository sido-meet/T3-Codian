# STATE — 当前研发状态

> 新会话从这里恢复，不要依赖旧对话。最后更新：2026-12-20（第 1 天，迭代 7 完成）

## 概览

- 计划：100 天自主研发（2026-12-20 → 2027-03-29），当前 **第 1 / 100 天**
- 阶段：**迭代 7 完成**；下一轮 = 迭代 8（候选：BL-066 用量 UI 提示缓存命中率/整轮聚合 14.40、BL-004 配置错误横幅「打开设置」25.33、BL-006 Plan 模式入口 20.00、BL-012 标题祖先链 19.00）
- 分支：`feat/autonomous-dev`（从 `origin/main` @ `510c56c` 切出）
- 产品方向（2026-12-20 用户确认）：**方向 A —— 尽可能使用 T3 Code 作为 Agent 后端，不自研直连 Agent 后端；插件专注 T3 Code 到 Obsidian 的适配层**（`docs/adr/0010`、`DECISIONS.md` D-006）
- 调度：**用户 2026-12-20 决定不启用外部调度器/计划任务、不设预算**，继续当前会话 `/loop` 自迭代（D-007；脚本与 `SCHEDULER.md` 保留）。
- **上架状态（2026-12-20 实测）**：官方 `community-plugins.json:82483-82489` 含 `t-three-codian`（镜像提交 `6262d93b10`，2026-12-20T04:21:38Z）；目录页 <https://community.obsidian.md/plugins/t-three-codian> 200（0.3.2、MIT、Desktop only、1.7.2+、Health Excellent / Review Satisfactory）；条目注明 “has not been manually reviewed by Obsidian staff”。README 已修正；应用内 Browse→Install 未实测；合并 PR #82 前目录页仍渲染 `main` 旧 README。
- 提交（推送至 **PR #82** <https://github.com/sido-meet/T3-Codian/pull/82>，`feat/autonomous-dev` → `main`，用户 2026-12-20 授权推送与建 PR；未合并）：
  - `73a7dfc` fix(context)（迭代 1）；`76d9c67` chore(autonomous-dev) bootstrap（迭代 1）
  - `3c8d93a` fix(vault) 空路径高风险开关（迭代 2）；`0cb3f17` docs(readme) 真相修正（迭代 2）
  - `4d73a2c` fix(vault) CLI 降级重叠 Vault fail-closed（迭代 3，BL-049）
  - `06d017b` feat(remote) 实验性远程 T3 Code 连接（迭代 5，BL-052 phase 1）
  - `9b85c9e` fix(scripts): require explicit vault path and refresh onboarding docs（迭代 6，BL-002/003/005）
  - `d8e0826` `feat(eval): add minimax real-machine evaluation harness`（迭代 7，BL-061）
  - 其余记录提交：`b5df62f`、`9e4a979`、`ca20fc3`、`01c8e80`、`15498fb`、`b171910`、`48e6126`
- 远程/PR：PR #82 在 `48e6126` 时 CI 双平台通过；迭代 7 提交后再次触发 CI，下一轮开头核查。

## Checkpoint（均已验证）

### 迭代 1–5（摘要）
- [x] 迭代 1：自主系统（CLAUDE.md、3 Skills、4 Subagents、Hooks、调度脚本未启用、docs/autonomous-dev）、20 子 Agent 调研 01–20、Context Pack `unavailable` 修复（`73a7dfc`）
- [x] 迭代 2：README/zh 真相修正（`0cb3f17`）、空路径高风险开关（`3c8d93a`）、T3 server 能力复核 → ADR-0010（方向 A）
- [x] 迭代 3：CLI 降级重叠 Vault 新会话 fail-closed（`4d73a2c`）
- [x] 迭代 4：BL-050 双机 Tailscale spike（22 报告；SSH 隧道验证协议链路；发现不同 tailnet）
- [x] 迭代 5：远程连接 MVP（`06d017b`）：`src/t3/remote.ts` + 远程分支（禁本机 CLI/降级、显式 projectId、禁发 cwd、内存会话保留）；README/zh 远程章节；37 文件/316 用例

### 迭代 6（已完成，`9b85c9e` + `48e6126`）
- [x] BL-002 部署/回滚脚本护栏（强制 `-VaultPath`、帮助、DryRun 警告、`-BackupDir` 守卫；PS 5.1/7 23/23）
- [x] BL-003 上手文档 + 社区目录已上架修正（README 英中各 289 行/26 标题/10+8 表行/4 代码块一致）
- [x] BL-005 英文 CONTRIBUTING/SECURITY/issue/PR 模板、修复 4 处 `file:///`；新测试 53 条
- [x] 20 子 Agent；Reviewer approve；QA pass-with-gaps；门禁 39 文件/369 用例，87.39/80.48/90.07/87.39，`main.js` 282,801 B

### 迭代 7（已完成，提交见 `git log`）
- [x] **BL-061 minimax-m3.1-flash 实机评测**（用户 2026-12-20 指示）：新增零依赖 Node 22 `scripts/eval/t3-eval.mjs`（会话 issue/revoke 仅 `orchestration:read`+`orchestrate:operate` 15m；回环 origin + 协议 2；WS Effect-RPC v2；`os.tmpdir()` 临时项目 + `project remove --force`/核验/撤销/删目录清理与 SIGINT/SIGTERM 幂等；`kv-cache` 两轮 + `tool-approval` allowlist-first 白名单与 `nativeItemRef` 强关联 fail-closed；脱敏；schema `t3-codian-eval/v1`；`--dry-run`/`--self-test`/`--help` 零副作用）
- [x] **三次真实运行均 `ok=true`、清理 5/5、零残留**（`.autonomous-dev/eval/` gitignored）：
  - run-1（主表）：`durationMs=22417`；kv Turn1 `EVAL-TURN-1`（ttft 6111/total 6213ms，input 15119/cached 189=1.25%，output 8）→ Turn2 `KV-MARKER-7421`（ttft 2302/total 2375ms，input 18411/cached 18391=99.89%，output 9）；tool：审批 command/accept 19ms，命令 `"C:\Program Files\PowerShell\7\pwsh.exe" -Command 'echo T3-CODIAN-TOOL-OK'` completed，reply `T3-CODIAN-TOOL-OK`，ttft 7515/total 7608ms，providerTurn input 16870/cached 16640=98.64%/output 11/used 16881/max 950000/tokenUsageEvents 4，turnTokenUsage 聚合 input 33645/cached 20992=62.39%/output 48/reasoning 0
  - QA 独立复跑：20493ms；kv 15052/128=0.85% → 18344/18324=99.89%；tool accept 23ms，providerTurn 16872/16775=99.43%，聚合 33647/16903=50.24%
  - 安全修复后 run-2：23938ms；`commandSource=turn-item:nativeItemRef`；accept 18ms；kv 15054/128=0.85% → 18423/15104=81.98%；tool providerTurn 16939/16843=99.43%，聚合 33783/17033=50.42%
  - 口径：全部 `streamed=false` → `ttftMs`≈响应到达延迟（非 token 级 TTFT）；`cachedInputTokens`=提示缓存命中（计入 inputTokens），非内部 KV cache 直接测量；`providerTurn`（最后响应）与 `turnTokenUsage`（整轮累计）分列；单样本波动
- [x] 新增 `tests/t3-eval.test.ts` 112 条；`EVALUATION.md` 第 7 轮章节（含复跑一致性/图例/局限）；报告 34–44、46–50；plan `2026-12-20-r7-minimax-eval.md`；BACKLOG BL-063～069；DECISIONS D-010；LESSONS L-024～026
- [x] 20 子 Agent 波次（Wave A 9 → Wave B 4 → Wave C 7）。Reviewer 首轮 approve-with-fixes（高：校验前剥离 `\ncwd` 可绕过白名单；中：approval 无关联时启发式回退）→ 修复后复核 approve-with-fixes（仅文档，已修）；QA 首轮 pass-with-gaps（H1：48 报告含 session UUID）→ 脱敏/重建 38、47 → 复核 **pass-with-gaps**（无提交阻断，最终扫描干净）；事实/指标/清理/UX/发布卫生均关闭阻断
- [x] 最终门禁（PowerShell 7.6.11）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **40 文件 / 481 用例全过**，**87.39% Stmts / 80.48% Branch / 90.07% Funcs / 87.39% Lines**；build + verify-bundle `main.js` **282,801 B**（未变；余量 12,111 B / 4.11%）；`--self-test` 106 passed；`src/**`、README、package、manifest 未改

## 下一步操作（供下一会话直接执行）

1. `git fetch origin`，确认 PR #82 最新提交 CI（`pull_request_read` include checks）；`node scripts/autonomous-dev/runner.mjs status`；检查 `origin/main` 新提交。
2. **迭代 8 候选**（按 BACKLOG 优先级与承接关系选一或一组）：
   - **BL-066（14.40）用量 UI**：解析 `turnTokenUsage`（整轮累计）+ 显示提示缓存命中率 `cachedInputTokens/inputTokens` 与会话累计；措辞用「提示缓存命中（prompt cache）」；改 `src/t3/protocol-v2.ts`/UI，注意包体余量 12,111 B（ADR-0009 288 KiB 门禁）与覆盖率阈值。
   - **BL-004（25.33）配置类错误横幅「打开设置」**：连接/配置错误横幅提供可操作入口 + 回归测试（`resolveStatusBanner`/view）。
   - **BL-006（20.00）Plan 模式入口**：暴露 `setInteractionMode('plan')`；显示当前模式、失败不假成功、可键盘操作；先实测本机 T3 是否接受。
   - **BL-012（19.00）Context Pack 标题祖先链/路径/行号**；**BL-014（18.00）结构化错误分类/脱敏诊断**；**BL-007（18.00）插入回复 Markdown 净化边界**。
   - **BL-056（14.40）** 协议 v2 最低版本与稳定版 v0.1.17 隔离实测；**BL-051** 只读服务状态引导；**BL-067/068/069** 评测衍生项；BL-015/BL-035 隔离 Obsidian 脚手架与真实截图（BL-039 显示就绪，9239 空闲）。
3. 每轮流程严格按 `.claude/skills/autonomous-dev/SKILL.md`：20 子 Agent（按任务规模调整）+ 独立 Reviewer/QA + 门禁 + 更新 STATE/journal/BACKLOG/EVALUATION + 本地 commit + 推送到 `feat/autonomous-dev`（PR #82）。
4. 第 7 天（2026-12-26）生成周报 `weekly/2026-W52.md` 并重新审视方向；第 100 天（2027-03-29）写 `FINAL.md` 并停止调度。

## 阻塞事项

- Issue #60（原生工具桥）：上游 `thread.create` 仍不能内联外部 MCP / toolProvider；路径 2（项目级 `mcpServers` + `tools.list` 可用，插件随包只读 stdio MCP server，由用户显式登记）见 BL-026，尚未 spike。
- PR #67（secret scanning gate）与 `main` 冲突；`main` 无 secret-scan/分支保护；`release.yml` 发布前不跑门禁（BL-010 待做）。
- 桌面实机验证缺口（隔离 Vault playbook 见 `research/2026-12-20/15-runtime-verification-capability.md` 与 39 报告；尚未首次启动隔离实例）；仓库无 `test-vault/` 模板；`docs/images/` 无真实截图。
- 应用内 Obsidian **Browse → Install** 未实测；合并 PR #82 前目录页仍渲染 `main` 旧 README，`bug_report.yml` 的 `blob/main/SECURITY.md` 合并后才生效。

## 待用户授权 / 待确认（不要自行执行）

| 事项 | 需要的授权 | 状态 |
| --- | --- | --- |
| 推送 `feat/autonomous-dev` 分支 / 创建 PR | 推送远程与 PR 操作 | **已完成（用户授权）**：PR [#82](https://github.com/sido-meet/T3-Codian/pull/82) 含迭代 1–7 提交（未合并） |
| 合并 PR #82 到 `main` | 用户独占的 PR 合并权 | 等待用户审阅合并；合并后复查目录页 README 与 SECURITY 链接 |
| 合并开放 PR #67 | 用户独占的 PR 合并权 | 待用户处理；与 main 有冲突 |
| 启用计划任务 `T3-Codian-AutonomousDev` + 预算 | 安装并启用长期后台调度 + 预算确认 | **用户 2026-12-20 决定：不启用、不设预算**；继续 `/loop`；将来需要跨会话自动运行时再启用（脚本见 `SCHEDULER.md`） |
| 社区目录 listing 元数据 / 人工审核状态 | 用户 Obsidian 账号 | 已列入官方目录（2026-12-20）；payment type（可能应为 Optional payment）等归用户账号（BL-032） |
| 启用 GitHub 私密漏洞报告 | 仓库设置（维护者权限） | 当前 `enabled:false`；SECURITY.md 如实说明仅联系 `@sido-meet`（BL-060） |
| 打 tag / 发布新版本 | 用户独占发布权（AGENTS.md §12） | 未计划；当前 0.3.2 + `[Unreleased]`；建议 PR #82 合并后再准备 0.4.0/BL-010/BL-032 |
| 真实同 tailnet 远程连接验证（BL-050/BL-055） | 用户把两台设备放入同一 tailnet/双向共享并启用 MagicDNS | 待用户调整 Tailscale 共享 |
| 产品方向：T3 Code 依赖 | **已确认方向 A（2026-12-20）** | 已决（`docs/adr/0010`、D-006） |

## 团队与工具

- 迭代 1：20 调研子 Agent + reviewer/qa；迭代 2–5：3–5 个具名子 Agent；迭代 6：20（8 审计 + 7 实现/测试 + 5 复核）；迭代 7：**20**（Wave A 9 研究/审计 34–42 → Wave B 4 实现/文档 44+EVAL+harness+tests → Wave C 7 Reviewer/QA/事实/清理/指标/UX/发布）。
- 报告归档：`docs/autonomous-dev/research/2026-12-20/`（01–50；其中 23–33 迭代 6、34–50 迭代 7）。
- 调度器/评测脚本：`scripts/autonomous-dev/`（未启用）、`scripts/eval/t3-eval.mjs`（离线 `--dry-run`/`--self-test`；live 运行消耗用户 T3 provider 配额）。
- 运行时状态：`.autonomous-dev/`（gitignored；含 `.autonomous-dev/eval/minimax-run-{1,qa,2}.json`）。

## 迭代 7 遗留观察（非阻塞）

- **实机评测口径**：全部 `streamed=false`（`ttftMs`≈响应延迟）；单样本/三次复跑波动明显（Turn2 0.8198–0.9989）；真实 token 级流式 TTFT 未测；命令正文输出未捕获（`output=null`，仅回复标记验证）；仅 Windows + nightly + `codex` provider；未测其他 provider（`claudeAgent` `[1m]`、MiniMax-M4）与长上下文缓存（BL-063/064）。
- **审批守卫残余**：`turn-item:single-command` 回退在“pending 先到且恰有一条其他 command item”时立即生效（未等 grace）；真实 run-2 已走严格 `nativeItemRef` 路径。可延迟到 grace（BL-069）。
- **脚本维护**：`scripts/eval/t3-eval.mjs` ~3.7k 行（零依赖）；若继续扩展可拆分模块（报告 50 R7-H4）。
- **产品缺口（评测衍生）**：`src/` 未解析 `turnTokenUsage`、UI 无提示缓存命中率/整轮聚合（BL-066）；审批等待/工具耗时未显示（BL-068）；上游 contextUsage 口径 3 处偏差（BL-067）。
- **隔离 Obsidian 就绪**（39 报告）：9239 空闲、agent-browser 0.45.0；真实实例持每用户管道（禁止 obsidian CLI/按进程名杀进程）；首次隔离启动/Browse→Install 实测留待 BL-015/BL-035。
- **合并后复查**：目录页 README 刷新、`blob/main/SECURITY.md`、`bug_report.yml:11` 链接；CI 结果下一轮核查。

## 迭代 5–6 遗留观察（摘要）

- 远程模式真实同 tailnet HTTPS/WSS 与 Obsidian CORS/证书未实测（BL-055）；远端重连耗尽 401 提示、`view.pairWithCode` 专门测试等残余低项；`main.js` 余量 12,111 B（4.11%）。
- Branch 覆盖率 80.48%（较迭代 5 的 80.50% -0.02pp；`src/**` 无改动）；BL-008 统一门禁时处理。
- README 链接的旧文档（PRD/ARCHITECTURE/TESTING/WORKFLOW）仍有过时 `3425`/`npm test`（BL-036/BL-041）；历史归档 27 处 `file:///`（BL-062）。
- `tests/onboarding-surface.test.ts` 含精确标题数（26）与版本占位符断言；发版/改版需同步。
