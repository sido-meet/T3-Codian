# STATE — 当前研发状态

> 新会话从这里恢复，不要依赖旧对话。最后更新：2026-12-20（第 1 天，迭代 8 完成）

## 概览

- 计划：100 天自主研发（2026-12-20 → 2027-03-29），当前 **第 1 / 100 天**
- 阶段：**迭代 8 完成**；下一轮 = 迭代 9（候选：BL-066 用量 UI 提示缓存命中率/整轮聚合 14.40、BL-006 Plan 模式入口 20.00、BL-012 标题祖先链 19.00、BL-014 错误分类/诊断 18.00、BL-007 净化边界 18.00、BL-072 保存后清理与重检 10.80）
- 分支：`feat/autonomous-dev`（从 `origin/main` @ `510c56c` 切出）
- 产品方向（2026-12-20 用户确认）：**方向 A —— 尽可能使用 T3 Code 作为 Agent 后端，不自研直连后端；插件专注 T3 Code 到 Obsidian 的适配层**（`docs/adr/0010`、D-006）
- 调度：**用户 2026-12-20 决定不启用外部调度器/计划任务、不设预算**，继续 `/loop` 自迭代（D-007）
- **上架状态（2026-12-20 实测）**：`community-plugins.json:82483-82489` 含 `t-three-codian`（镜像提交 `6262d93b10`，04:21:38Z）；目录页 200（0.3.2、MIT、Desktop only、1.7.2+、Health Excellent / Review Satisfactory；条目注明未人工审核）；README 已修正；应用内 Browse→Install 未实测；合并 PR #82 前目录页仍渲染 `main` 旧 README。
- 提交（推送至 **PR #82** <https://github.com/sido-meet/T3-Codian/pull/82>，`feat/autonomous-dev` → `main`，用户授权；未合并）：
  - `73a7dfc` fix(context)（迭代 1）；`76d9c67` chore(autonomous-dev) bootstrap（迭代 1）
  - `3c8d93a` fix(vault) 空路径高风险开关（迭代 2）；`0cb3f17` docs(readme) 真相修正（迭代 2）
  - `4d73a2c` fix(vault) CLI 降级重叠 Vault fail-closed（迭代 3，BL-049）
  - `06d017b` feat(remote) 实验性远程 T3 Code 连接（迭代 5，BL-052 phase 1）
  - `9b85c9e` fix(scripts): require explicit vault path and refresh onboarding docs（迭代 6，BL-002/003/005）
  - `d8e0826` feat(eval): add minimax real-machine evaluation harness（迭代 7，BL-061）
  - `06c24ab` feat(ui): add settings shortcut to configuration error banners（迭代 8，BL-004）
  - 记录提交：`b5df62f`、`9e4a979`、`ca20fc3`、`01c8e80`、`15498fb`、`b171910`、`48e6126`、`6212f80`、迭代 8 记录提交见 `git log -1`
- 远程/PR：PR #82 在 `6212f80` 时 CI 双平台通过；迭代 8 提交（`06c24ab` + 记录提交）触发新 CI，下一轮开头核查。

## Checkpoint（均已验证）

### 迭代 1–5（摘要）
- [x] 迭代 1：自主系统（CLAUDE.md、3 Skills、4 Subagents、Hooks、调度脚本未启用、docs/autonomous-dev）、20 子 Agent 调研 01–20、Context Pack `unavailable` 修复（`73a7dfc`）
- [x] 迭代 2：README/zh 真相修正（`0cb3f17`）、空路径高风险开关（`3c8d93a`）、T3 server 能力复核 → ADR-0010（方向 A）
- [x] 迭代 3：CLI 降级重叠 Vault 新会话 fail-closed（`4d73a2c`）
- [x] 迭代 4：BL-050 双机 Tailscale spike（22 报告；SSH 隧道验证协议链路；不同 tailnet）
- [x] 迭代 5：远程连接 MVP（`06d017b`）：`src/t3/remote.ts` + 远程分支；README/zh 远程章节；37 文件/316 用例

### 迭代 6（已完成，`9b85c9e` + `48e6126`）
- [x] BL-002 部署/回滚脚本护栏（强制 `-VaultPath`、帮助、DryRun 警告、`-BackupDir` 守卫；PS 5.1/7 23/23）
- [x] BL-003 上手文档 + 社区目录已上架修正（README 英中各 289 行/26 标题/10+8 表行/4 代码块）
- [x] BL-005 英文 CONTRIBUTING/SECURITY/issue/PR 模板、修复 4 处 `file:///`；新测试 53 条；Reviewer approve；QA pass-with-gaps；39 文件/369 用例，`main.js` 282,801 B

### 迭代 7（已完成，`d8e0826` + `6212f80`）
- [x] **BL-061 minimax-m3.1-flash 实机评测**：零依赖 Node 22 `scripts/eval/t3-eval.mjs`（短会话 read+operate、回环、WS RPC、临时项目、两场景、allowlist+nativeItemRef 审批守卫、脱敏、清理、`t3-codian-eval/v1`）；三次实跑 `ok=true` 清理 5/5：
  - run-1：22417 ms；kv Turn1 `EVAL-TURN-1`（ttft 6111/total 6213ms，input 15119/cached 189=1.25%，output 8）→ Turn2 `KV-MARKER-7421`（ttft 2302/total 2375ms，input 18411/cached 18391=99.89%，output 9）；tool 审批 command/accept 19ms、reply `T3-CODIAN-TOOL-OK`、providerTurn 16870/16640=98.64%、聚合 33645/20992=62.39%
  - QA 复跑：20493 ms；kv 15052/128=0.85% → 18344/18324=99.89%；tool accept 23ms，providerTurn 99.43%，聚合 50.24%
  - run-2（安全修复后）：23938 ms；`commandSource=turn-item:nativeItemRef`；kv 0.85% → 81.98%；tool providerTurn 99.43%，聚合 50.42%
  - 全部 `streamed=false` → `ttftMs`≈响应到达延迟；`cachedInputTokens`=提示缓存命中（非内部 KV cache 直接测量）；`providerTurn`（最后响应）与 `turnTokenUsage`（整轮累计）分列
- [x] `tests/t3-eval.test.ts` 112 条；`EVALUATION.md` 第 7 轮章节（含复跑一致性/图例/局限）；报告 34–44、46–50；DECISIONS D-010；LESSONS L-024–026；20 子 Agent；Reviewer approve-with-fixes→修复→approve-with-fixes(文档已修)；QA pass-with-gaps；40 文件/481 用例，`main.js` 282,801 B

### 迭代 8（已完成，`06c24ab` + 记录提交）
- [x] **BL-004 配置类错误横幅「打开设置」**：
  - `src/ui/sidebar-model.ts`：`StatusBanner.showSettings?: boolean`；导出 `isConfigurationErrorMessage(message?)`（7 组锚定正则 + 负向优先排除 `不支持 Orchestrator 协议 v2|版本与运行时文件不匹配`；排除 `仅允许连接本机回环地址` 与安全/高风险提示）；`!ready` 错误、`input.error`、`threadError` 按消息分类、`fallback-cli` 按原始原因分类；`blocksVaultSend` 显式 `blocksVaultNeedsSettings/blocksVaultRetry`；`showSettings` 仅 true 时写入。
  - `src/ui/ObsidianT3CodeView.ts`：`bannerSettingsBtn` 位于 Retry 之后（`t3c-banner-settings`、`mod-cta`、`aria-label="打开设置：T3-Codian 插件设置"`、`title`、默认 hidden、永不禁用、点击 `openPluginSettings()`）；`cliVaultBlock` 传 `blocksVaultNeedsSettings:true`、`blocksVaultRetry: !cliOnlyMode`；`bannerSettingsBtn.hidden = !banner?.showSettings`。
  - `styles.css`：`.t3c-banner-actions` wrap/shrink 防护；警告/错误色调仅保留边框，`.t3c-banner-text { color: var(--text-normal) }` 提升浅色对比度。
  - 测试：`tests/sidebar-model.test.ts` 15→22（真实源码字面量正/负例、拼接错误负向优先、分支语义、reconnecting、显式 CLI flags）；`tests/sidebar-view.test.ts` 47→51（配置错误显示设置主按钮并依次 `app.setting.open()`→`openTabById('t-three-codian')`、非配置隐藏、CLI-only 重叠 Vault 隐藏重试显示设置、通用 RPC Vault 阻断隐藏设置、fallback-CLI 配置原因显示重试+设置；夹具 `manifest.id` + 逐用例 `app.setting`）。
  - 文档：README 英中 L206/L254 措辞精准化（仅设置可修复配置错误显示、瞬态仅重试、有重试可用时并列、仅 CLI 重叠显示设置而非无效重试、保存已改动后端设置自动重连）；CHANGELOG `[Unreleased]` 含对比度说明。
- [x] 20 子 Agent（Wave A 8 审计 51–58 → Wave B 3 实现/文档 → Wave C 9 复核 60–65 + Reviewer/UX/无障碍）。Reviewer 首轮 approve-with-fixes（3 低项）→ 修复后 **approve**；QA 首轮 pass-with-gaps → 复核 **pass-with-gaps**（无阻断，214/214 探针）；UX must-fix（主按钮/文档/对比度）已处理；无障碍/包体/文档/事实/发布/回归通过或仅低风险备注。
- [x] 最终门禁（PowerShell 7.6.11）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **40 文件 / 492 用例全过**，**87.51% Stmts / 80.60% Branch / 90.24% Funcs / 87.51% Lines**（`sidebar-model.ts` 100/97.64/100/100）；build + verify-bundle `main.js` **284,743 B**（+1,942 B；余量 10,169 B / 3.45%）；`styles.css` 54,329 B（+31 B）；version 0.3.2；0 依赖

## 下一步操作（供下一会话直接执行）

1. `git fetch origin`；核查 PR #82 最新提交 CI（`pull_request_read` include checks）；`node scripts/autonomous-dev/runner.mjs status`；检查 `origin/main` 新提交。
2. **迭代 9 候选**：
   - **BL-066（14.40）用量 UI**：解析 `turnTokenUsage`（整轮累计）与 `providerTurn.tokenUsage`（最后响应）分开展示，增加提示缓存命中率 `cachedInputTokens/inputTokens` 与会话累计；措辞用「提示缓存命中（prompt cache）」；改 `src/t3/protocol-v2.ts` + store/UI；注意包体余量 10,169 B（3.45%）与覆盖率阈值；可顺带做 BL-067 上游 contextUsage 口径对齐（7.65）。
   - **BL-006（20.00）Plan 模式入口**：暴露 `setInteractionMode('plan')`；显示当前模式、失败不假成功、可键盘操作；先实测本机 T3 是否接受。
   - **BL-012（19.00）Context Pack 标题祖先链/路径/行号**；**BL-014（18.00）结构化错误分类/诊断**（可吸收 BL-071 字段深链/类型化 ConfigError）；**BL-007（18.00）插入回复 Markdown 净化边界**。
   - **BL-072（10.80）** 保存设置后清 `actionError`/无变更重检；**BL-070（12.80）** 横幅 live region 无障碍；**BL-071（7.20）** 设置字段深链/字段级提示；**BL-068（8.44）** 审批等待/工具耗时显示。
   - **BL-015/BL-035/BL-056**：隔离 Obsidian 脚手架（39 报告 READY-WITH-SPIKE-CAVEAT，9239 空闲）、真实截图、稳定版协议实测。
3. 每轮流程严格按 `.claude/skills/autonomous-dev/SKILL.md`：20 子 Agent（按任务规模调整）+ 独立 Reviewer/QA + 门禁 + 更新 STATE/journal/BACKLOG/EVALUATION + 本地 commit + 推送 `feat/autonomous-dev`（PR #82）。
4. 第 7 天（2026-12-26）生成周报 `weekly/2026-W52.md` 并重新审视方向；第 100 天（2027-03-29）写 `FINAL.md` 并停止调度。

## 阻塞事项

- Issue #60（原生工具桥）：上游 `thread.create` 仍不能内联外部 MCP / toolProvider；路径 2（项目级 `mcpServers` + `tools.list`，插件随包只读 stdio MCP server，由用户显式登记）见 BL-026，尚未 spike。
- PR #67（secret scanning gate）与 `main` 冲突；`main` 无 secret-scan/分支保护；`release.yml` 发布前不跑门禁（BL-010 待做）。
- 桌面实机验证缺口（15/39 报告 playbook；尚未首次启动隔离 Obsidian）；仓库无 `test-vault/` 模板；`docs/images/` 无真实截图。
- 应用内 Obsidian **Browse → Install** 未实测；合并 PR #82 前目录页仍渲染 `main` 旧 README，`bug_report.yml` 的 `blob/main/SECURITY.md` 合并后才生效。

## 待用户授权 / 待确认（不要自行执行）

| 事项 | 需要的授权 | 状态 |
| --- | --- | --- |
| 推送 `feat/autonomous-dev` 分支 / 创建 PR | 推送远程与 PR 操作 | **已完成（用户授权）**：PR [#82](https://github.com/sido-meet/T3-Codian/pull/82) 含迭代 1–8 提交（未合并） |
| 合并 PR #82 到 `main` | 用户独占的 PR 合并权 | 等待用户审阅合并；合并后复查目录页 README 与 SECURITY 链接 |
| 合并开放 PR #67 | 用户独占的 PR 合并权 | 待用户处理；与 main 有冲突 |
| 启用计划任务 `T3-Codian-AutonomousDev` + 预算 | 安装并启用长期后台调度 + 预算确认 | **用户 2026-12-20 决定：不启用、不设预算**；继续 `/loop` |
| 社区目录 listing 元数据 / 人工审核状态 | 用户 Obsidian 账号 | 已列入官方目录（2026-12-20）；payment type 等归用户账号（BL-032） |
| 启用 GitHub 私密漏洞报告 | 仓库设置（维护者权限） | 当前 `enabled:false`；SECURITY.md 如实说明仅联系 `@sido-meet`（BL-060） |
| 打 tag / 发布新版本 | 用户独占发布权（AGENTS.md §12） | 未计划；当前 0.3.2 + `[Unreleased]`；建议 PR #82 合并后再准备 0.4.0/BL-010/BL-032 |
| 真实同 tailnet 远程连接验证（BL-050/BL-055） | 用户把两台设备放入同一 tailnet/双向共享并启用 MagicDNS | 待用户调整 Tailscale 共享 |
| 产品方向：T3 Code 依赖 | **已确认方向 A（2026-12-20）** | 已决（`docs/adr/0010`、D-006） |

## 团队与工具

- 迭代 6/7/8：每轮 20 个具名子 Agent（调研/实现/独立复核三波次）；迭代 1：20 调研 + reviewer/qa；迭代 2–5：3–5 个具名子 Agent。
- 报告归档：`docs/autonomous-dev/research/2026-12-20/`（01–50 迭代 1–7；51–58、60–65 迭代 8）。
- 脚本：`scripts/autonomous-dev/`（调度器未启用）、`scripts/eval/t3-eval.mjs`（离线 `--dry-run`/`--self-test`；live 运行消耗用户 T3 provider 配额）。
- 运行时状态：`.autonomous-dev/`（gitignored）。

## 迭代 8 遗留观察（非阻塞）

- **桌面验证缺口**：240/300px 横幅换行、默认/社区主题对比度、`app.setting.openTabById('t-three-codian')` 聚焦/返回、读屏对 `role="status"` 内按钮的播报未在真实 Obsidian 实测（15/39 报告 playbook 可做）。
- **TDD 证据**：红→绿过程只在实现子 Agent 报告中，仓库内不可独立复核（HEAD 缺少新导出/类名可静态证明旧代码上测试会失败）。
- **分类器维护**：消息正则需随新增错误文案同步更新与补测；`仅允许连接本机回环地址` 归非配置（运行态文件异常）；BM:172 `VaultSecurityError` 归类待安全复核（报告 57 开放问题）。
- **保存后行为**：`allowVaultNonApproval`/模型字段保存不清 `actionError`、无字段变更保存不重连、设置保存 Notice 不提示已触发重连（BL-072）；自动重连视图测试直接调用 `backendChanged()` 而非经 `updateSettings`。
- **横幅边界**：仅 CLI 模式 + 已有非审批线程 + 重叠 Vault 仍走通用横幅（重试无意义、无设置按钮）；live region 包裹按钮（BL-070）；字段级深链/提示（BL-071）。
- **包体**：`main.js` 284,743 B，余量 10,169 B（3.45%）；后续功能需控制体积（BL-066 预估 +1.5–3.5 KB，可承受但接近 95% 警戒——BL-013 软阈值需重校）。
- **PR #82 CI**：迭代 8 文档提交的 CI 结果待下一轮开头核查。

## 迭代 7 遗留观察（摘要）

- 评测口径：`streamed=false`（`ttftMs`≈响应延迟）；单样本/三次复跑波动（Turn2 0.8198–0.9989）；命令正文输出未捕获；真实 token 级流式 TTFT、长上下文缓存、多 provider 未测（BL-063/064）；`turn-item:single-command` 回退可延迟到 grace（BL-069）。
- `scripts/eval/t3-eval.mjs` ~3.7k 行零依赖；QA 首轮 pass-with-gaps 已复核；run-2 清理 5/5 独立核查无残留。
- 隔离 Obsidian 就绪（39 报告）：9239 空闲、agent-browser 0.45.0；真实实例持每用户管道（禁用 obsidian CLI/按进程名杀进程）。

## 迭代 5–6 遗留观察（摘要）

- 远程模式真实同 tailnet HTTPS/WSS 与 Obsidian CORS/证书未实测（BL-055）；远端重连耗尽 401 提示、`view.pairWithCode` 专门测试等残余低项。
- Branch 覆盖率达 80.60%；BL-008 统一全局阈值/基准 p95 输出仍待做；README 链接的旧文档（PRD/ARCHITECTURE/TESTING/WORKFLOW）过时内容（BL-036/041）；历史归档 27 处 `file:///`（BL-062）。
- `tests/onboarding-surface.test.ts` 含精确标题数（26）与版本占位符断言；发版/改版需同步。
