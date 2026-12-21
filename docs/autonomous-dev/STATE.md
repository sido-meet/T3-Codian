# STATE — 当前研发状态

> 新会话从这里恢复，不要依赖旧对话。最后更新：2026-12-21（第 2 天，迭代 10 完成并已合并入 `main`；用户要求收尾，循环暂停）

## 概览

- 计划：100 天自主研发（2026-12-20 → 2027-03-29），当前 **第 2 / 100 天**
- 阶段：**迭代 10 完成**（BL-007 插入回复净化边界 + 协调者复核修复 F1/F2）。**用户 2026-12-21 要求「做完直接收尾」，本轮后暂停自迭代循环**；恢复方式见「下一步操作」第 1 条。
- **PR #82 已由用户合并入 `main`（2026-12-21T02:35:40Z，合并提交 `56c5d79`，CI 双平台通过）**；迭代 1–10 的全部成果已在 `main` 上。**下一轮必须从新的 `origin/main`（`56c5d79`）切分支**（历史教训：仓库历史被重写过，新分支一律从 `origin/main` 切出）。
- 下一轮候选（若恢复）：BL-013 包体预警/esbuild metafile 15.20（**紧迫：余量 3,305 B / 1.12%**）、BL-012 标题祖先链 19.00、BL-014 错误分类/诊断 18.00、BL-056 稳定版协议实测 14.40、BL-070 横幅 live region 12.80、BL-060 config.yml 12.00、BL-072 保存后清理与重检 10.80、BL-051 服务状态引导 10.80、BL-068 审批/工具耗时 8.44、BL-075 光标上下文守卫 13.60（本轮新增 P1）、BL-076 `t3c-edit` 提案净化 13.50、BL-077 剪贴板出口净化 14.40、BL-006 Plan 模式（上游含计划卡协议，需拆分）
- 分支：本地当前在 `docs/autonomous-dev/post-merge-truth-correction`（从 `origin/main` @ `56c5d79` 切出）；`feat/autonomous-dev` 已全部合入 `main`，无独有提交
- 产品方向（2026-12-20 用户确认）：**方向 A —— 尽可能使用 T3 Code 作为 Agent 后端，不自研直连后端；插件专注 T3 Code 到 Obsidian 的适配层**（`docs/adr/0010`、D-006）
- 调度：**用户 2026-12-20 决定不启用外部调度器/计划任务、不设预算**，继续 `/loop` 自迭代（D-007）；**2026-12-21 用户要求收尾 → 本轮后停止 `/loop`**（`ScheduleWakeup stop:true` 已执行，无 cron、无 Monitor 残留）
- **上架状态（2026-12-21 复核）**：`community-plugins.json` 中 `t-three-codian` 条目仍在（id/name/author/description/repo，镜像提交 `1251faa35bb6`，2026-12-21T02:25:32Z）；目录页 200（0.3.2、MIT、Desktop only、1.7.2+、条目注明未人工审核）。**合并后复核发现：目录页仍渲染合并前的旧 README 快照**（页面仍含 `captured cursor` 旧文案，而 `origin/main:README.md` 已无该串、且含新的 "neutralizes unsafe Markdown constructs"）→ 站点/镜像缓存待刷新，**待下次镜像提交后复查**。应用内 Browse→Install 仍未实测。
- 提交（**已随 PR #82 合并入 `main` @ `56c5d79`**）：
  - `73a7dfc` fix(context)（迭代 1）；`76d9c67` chore(autonomous-dev) bootstrap（迭代 1）
  - `3c8d93a` fix(vault) 空路径高风险开关（迭代 2）；`0cb3f17` docs(readme) 真相修正（迭代 2）
  - `4d73a2c` fix(vault) CLI 降级重叠 Vault fail-closed（迭代 3，BL-049）
  - `06d017b` feat(remote) 实验性远程 T3 Code 连接（迭代 5，BL-052 phase 1）
  - `9b85c9e` fix(scripts): require explicit vault path and refresh onboarding docs（迭代 6，BL-002/003/005）
  - `d8e0826` feat(eval): add minimax real-machine evaluation harness（迭代 7，BL-061）
  - `06c24ab` feat(ui): add settings shortcut to configuration error banners（迭代 8，BL-004）
  - `7513101` feat(usage): show prompt-cache hit rate and turn/session totals in usage popover（迭代 9，BL-066）
  - 迭代 10：产品提交 `fix(security): neutralize untrusted markdown before inserting replies into notes`；记录提交 `docs(autonomous-dev): record round 10 insertion sanitization`；探针脚手架提交 `test(security): keep the insertion sanitizer probe and mutation harness in the repo`（哈希见 `git log -3`）
  - 记录提交：`b5df62f`、`9e4a979`、`ca20fc3`、`01c8e80`、`15498fb`、`b171910`、`48e6126`、`6212f80`、迭代 8 记录提交见 `acff248`、迭代 9 记录提交见 `8af4150`
- 远程/PR：**PR #82 已合并**（`56c5d79`，2026-12-21T02:35:40Z，用户操作）；合并提交上 CI 双平台通过（`gh run list --branch main` → `56c5d791 success`）。合并后目录页仍渲染旧 README 快照，待镜像/站点缓存刷新后复查。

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

### 迭代 9（已完成，`7513101` + 记录提交）
- [x] **BL-066 用量 UI：提示缓存命中率 + 本轮累计 + 会话累计**：
  - `src/t3/backend.ts`：新增 `TokenUsageTotals`、`TokenUsageBreakdown`（`latestTurn` 含 `usageStatus?`/`models?`；`session` 含 `turns?`；不解析 `hasSubagents`）；`ContextUsageSnapshot` 增 `usageBreakdown?`，`source` 增 `'contextTransfer'`。
  - `src/t3/protocol-v2.ts`：`nonNegNum`/`parseUsageStatus`（`null/undefined` 省略；非空串 trim；`''`/数字→`'unknown'`）/`parseTurnTokenUsage`（有限非负数值；仅状态 `unavailable`/`partial`/未知保留为无数值 `latestTurn`；仅状态 `complete`/缺失/`unknown` 丢弃；`models` 非空字符串）/`sumSessionTurnUsage`（原始状态缺失或 trim `'complete'` 且有数值；先按显示线程过滤再按非空 id 去重，后写覆盖）/`buildUsageBreakdown`；`extractContextUsage` 仅 `providerTurn` 分支附加 breakdown，`filterPtId = activeEntry ? activePtId : (选中 turn.providerThreadId || activePtId)`；`contextTransfers` 分支 `source:'contextTransfer'`；`findLatestTurnEntry` 保持 `updatedAt` 最大、并列后者胜、缺失按 0；`reduceThreadStreamItem` `provider-turn.updated` 缺省 payload 保留既有 `tokenUsage` 与 `turnTokenUsage`。
  - `src/ui/sidebar-model.ts`：`formatContextUsage` 顶层 `输入 X（提示缓存 Y）`、`输出 O（思考 R）`；新增独立行 `提示缓存命中率 Z%（[最近一次响应 ]C / I 输入 tokens）`（范围词仅 `providerTurn`；`input>0` 且 `0≤cached≤input`）；`本轮累计：输入 X（提示缓存 Y[，命中率 Z%]） · 输出 O（思考 R）`（`complete`/缺失；reasoning >0 才显示）、`本轮累计（部分上报）：…`（无内联命中率，无可显示数值则省略行）、`本轮累计（未知状态）：…`（同上，原始枚举不外泄）、`本轮累计：未上报`（`unavailable` 恒显示）；`会话累计 N 轮：…`（`turns>0` 且非「1 轮且最新轮 `complete`/缺失且数值相同」时显示）；`isDuplicateFirstTurnSession` 用 `usageStatus !== undefined && !== 'complete'`。
  - 文档：README 英中 L184（补充缺失状态按完成处理、会话行作用域/首轮去重、`partial`/未知无数值不显示行、仪表描述当前上下文窗口快照、范围词）与 CHANGELOG `[Unreleased]` Added；计划 `2026-12-20-r9-usage-cache-ui.md` 含「最终实现契约」。
  - 测试：`tests/protocol-v2.test.ts` 15→29（时间戳并列、active 线程切换、仅 session、仅状态 `unavailable`/`partial`、原始状态资格、`' complete '`、跨线程重复 id、reducer 保留）；`tests/sidebar-model.test.ts` 22→27（命中率/范围词、本轮变体、会话行/首轮去重、无数值省略、`usageStatus: ''`）。
- [x] 20 子 Agent（Wave A 8 审计 66–73 → Wave B 3 实现/文档 → Wave C 9 复核 74–80 及 Reviewer/UX/无障碍）。Reviewer 首轮 **request-changes**（High：仅状态 `unavailable`/`partial` 被丢弃且 `unavailable` 同行数字矛盾；Medium：fallback session 跨 provider thread；Low：`hasSubagents` 死字段、transfer 误标「最近一次响应」、原始状态资格/空白状态、文案）→ 两轮修复（含线程过滤先于去重、`' complete '` trim）→ 复核 **approve**；QA 首轮 pass-with-gaps → 复核 **pass-with-gaps**（无阻断，6 项变异检查均被测试捕获）；事实核查 **PASS**（含最终文案微调复核）；格式/包体/文档/发布/回归复核完成。
- [x] 最终门禁（PowerShell 7.6.11，串行）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **40 文件 / 511 用例全过**，**87.71% Stmts / 81.12% Branch / 90.45% Funcs / 87.71% Lines**（`protocol-v2.ts` 95.56/79.93/95.12/95.56、`sidebar-model.ts` 100/97.25/100/100、`backend.ts` 100）；build + verify-bundle `main.js` **288,117 B**（+3,374 B；< 294,912 B，余量 **6,795 B / 2.30%**）；`styles.css` 54,329 B（未变）；version 0.3.2；0 依赖。

### 迭代 10（已完成，产品提交 + 记录提交）
- [x] **BL-007 / SEC-1 插入回复与历史回复写笔记前的 Markdown 净化边界**：
  - `src/ui/markdown.ts`：共享净化内核重构（`sanitizeCore(raw, insertion, state)`）+ 新增插入专用 API `sanitizeMarkdownForInsertion(raw): { text, neutralizedCount, inertFallback }`；插入专属规则：`<%`→`&lt;%`、行内代码以 `$=`/`=` 开头则反斜杠转义、正文 `%%`→`% %`、危险数学命令→`(blocked math)`、首行 `---`→`\---`、未闭合围栏自动补闭合、>40,000 字符拒绝写入（`inertFallback`）。
  - `src/ui/ObsidianT3CodeView.ts`：两条插入路径（整条回复 / 历史回复面板）接入净化；Notice 报告中性化处数；超长拒绝写入并提示分段插入；既有撤销（Ctrl/Cmd+Z）不变；未改 aria-label/title/CSS/弹窗。
  - **协调者复核（报告 95）新增 F1/F2 修复**：围栏内容改用「代码模式」（只转义活跃标签、不折叠 `%%`），修复 R10 引入的代码损坏（`i<j`→`i&lt;j`、`Array<string>`→`Array&lt;string>`）；`isContainerPrefix()` 把 ≥4 空格/Tab 的深缩进按容器处理，修复 4 空格缩进围栏的绕过。
  - 文档：README 英中 L48/L49/L195/L199/L234/L238 同号改写（说明中性化范围、处数提示、超长拒绝、撤销）；CHANGELOG `[Unreleased]` 新增 1 条 `### Fixed` bullet；计划 `docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md` 增补 §6 契约修订。
  - 测试：`tests/markdown.test.ts` 6→**20**（新增 14 项：良性逐字节不变与幂等、嵌入/图片/危险链接与计数、引用定义、脚注、货币 `$`、容器围栏、深缩进、`<%`/`%%`/Dataview 行内/危险数学/首行 `---`/未闭合围栏、40,000 与 40,001 边界、性能）；`tests/sidebar-view.test.ts` 51→**59**（8 项：历史回复点击/Enter 插入、整条回复插入、超长拒绝、良性逐字节回归、目标切换守卫仍生效）。
- [x] 20 子 Agent（Wave A 8 审计 81–88 → Wave B 2 实现（core/view）→ Wave C 9 复核 89–97）。**Wave C 中 8 个因 OpenCode Go 周用量上限（HTTP 429）中断**，仅 `r10-release-checker` 完成并给出 **GO**；协调者以 44 条攻击面探针 + 9 个变异体做替代性独立验证（报告 95），发现并修复 F1/F2 两处真实缺陷。
- [x] 最终门禁（PowerShell 7.6.11）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning（`src/settings-tab.ts:6:14`）；test:coverage **40 文件 / 533 用例全过**，**87.99% Stmts / 81.63% Branch / 90.66% Funcs / 87.99% Lines**（`markdown.ts` 100/94.86/100/100）；build + verify-bundle `main.js` **291,607 B**（F1/F2 后 +283 B；< 294,912 B，余量 **3,305 B / 1.12%**）；`styles.css` 54,329 B（未变）；version 0.3.2；0 依赖。

## 下一步操作（供下一会话直接执行）

1. **恢复自迭代（用户 2026-12-21 收尾要求，恢复前先与用户确认）**：读本文件 → 读 `docs/autonomous-dev/journal/2026-12-21.md` 末节 → `git fetch origin` → **从新的 `origin/main`（`56c5d79`）切分支**（不要复用已合并的 `feat/autonomous-dev`）→ 核查 `main` 最新 CI → 选下一候选继续。
2. **迭代 11 候选**（按优先级）：
   - **复跑协调者探针套件**（任何改动 `src/ui/markdown.ts` 后必跑）：
     `node scripts/autonomous-dev/probes/gen-mutants.mjs` → `npx vitest run --config tests/probes/vitest.probe.config.mts`
     （44 条攻击面探针 + 9 个变异体；变异体锚点失配时生成器直接失败退出）。新增/修改净化规则时，
     同时补「保真探针」，避免用一个安全缺陷换掉一个保真缺陷（L-032）。
   - **BL-013（15.20，最紧迫）包体预警与 esbuild metafile**：`main.js` 余量仅 **3,305 B（1.12%）**；在 `esbuild.config.mjs`/build 脚本加软阈值告警与 metafile 报告（不进包/不入库，检查 `.gitignore`），避免下一功能撞 288 KiB 门禁。
   - **BL-075（14.00，本轮新增）光标上下文守卫**：插入位置处于用户未闭合围栏 / frontmatter 内时，围栏语义可能被宿主解析器改写，使围栏内容不再惰性（计划 §4 非目标 P1）。
   - **BL-012（19.00）Context Pack 标题祖先链/路径/行号**；**BL-014（18.00）结构化错误分类/诊断**（可吸收 BL-071 字段深链/类型化 ConfigError）。
   - **BL-056（14.40）稳定版协议实测**；**BL-070（12.80）横幅 live region 无障碍**；**BL-060（12.00）`.github/ISSUE_TEMPLATE/config.yml`**；**BL-072（10.80）** 保存设置后清 `actionError`/无变更重检；**BL-051（10.80）** 服务状态只读引导；**BL-059（9.60）** 默认模型/Agent 预检；**BL-058（9.12）** 设置页配对不依赖侧栏；**BL-068（8.44）** 审批/工具耗时；**BL-073（6.80）** 用量口径收尾。
   - **BL-006 Plan 模式**：本机只读探针确认 T3 `0.1.18-nightly.20261219.6491` 接受 `thread.create interactionMode:'plan'` 与 `thread.interaction-mode.set`（序列 371623–371625），但上游含 `proposed_plan`/`plan.updated`/`hasActionableProposedPlan` 计划卡协议，需拆分为可独立交付的子任务再排期。
   - **BL-015/BL-035**：隔离 Obsidian 桌面实测（用量弹层窄栏换行/主题/读屏、横幅 240/300px、Browse→Install、**插入净化在真实渲染器中的表现**）；真实截图。
3. 每轮流程严格按 `.claude/skills/autonomous-dev/SKILL.md`：20 子 Agent（按任务规模调整）+ 独立 Reviewer/QA + 门禁 + 更新 STATE/journal/BACKLOG/EVALUATION + 本地 commit + 推送特性分支并开 PR（合并权归用户）。
4. 第 7 天（2026-12-26）生成周报 `weekly/2026-W52.md` 并重新审视方向；第 100 天（2027-03-29）写 `FINAL.md` 并停止调度。**因 2026-12-21 收尾，周报与最终总结尚未生成，恢复后补。**

## 阻塞事项

- Issue #60（原生工具桥）：上游 `thread.create` 仍不能内联外部 MCP / toolProvider；路径 2（项目级 `mcpServers` + `tools.list`，插件随包只读 stdio MCP server，由用户显式登记）见 BL-026，尚未 spike。
- PR #67（secret scanning gate）与 `main` 冲突；`main` 无 secret-scan/分支保护；`release.yml` 发布前不跑门禁（BL-010 待做）。
- 桌面实机验证缺口（15/39 报告 playbook；尚未首次启动隔离 Obsidian）；仓库无 `test-vault/` 模板；`docs/images/` 无真实截图。
- 应用内 Obsidian **Browse → Install** 未实测；**目录页仍渲染合并前的旧 README 快照**（页面含 `captured cursor`，`origin/main:README.md` 已无该串）→ 待镜像/站点缓存刷新后复查；`bug_report.yml` 的 `blob/main/SECURITY.md` 链接**现已生效**（合并后指向 `main` 上的实际文件）。

## 待用户授权 / 待确认（不要自行执行）

| 事项 | 需要的授权 | 状态 |
| --- | --- | --- |
| 推送 `feat/autonomous-dev` 分支 / 创建 PR | 推送远程与 PR 操作 | **已完成（用户授权）**：PR [#82](https://github.com/sido-meet/T3-Codian/pull/82) 含迭代 1–10 提交，**已由用户合并**（`56c5d79`） |
| 合并 PR #82 到 `main` | 用户独占的 PR 合并权 | **已完成**（用户 2026-12-21 合并，`56c5d79`）；合并后已复查：CI 双平台通过、目录页仍为旧 README 快照待刷新 |
| 合并开放 PR #67 | 用户独占的 PR 合并权 | 待用户处理；与 main 有冲突 |
| 启用计划任务 `T3-Codian-AutonomousDev` + 预算 | 安装并启用长期后台调度 + 预算确认 | **用户 2026-12-20 决定：不启用、不设预算**；继续 `/loop` |
| 社区目录 listing 元数据 / 人工审核状态 | 用户 Obsidian 账号 | 已列入官方目录（2026-12-20）；payment type 等归用户账号（BL-032） |
| 启用 GitHub 私密漏洞报告 | 仓库设置（维护者权限） | 当前 `enabled:false`；SECURITY.md 如实说明仅联系 `@sido-meet`（BL-060） |
| 打 tag / 发布新版本 | 用户独占发布权（AGENTS.md §12） | 未执行；当前 `manifest.json` 0.3.2 + `[Unreleased]` 已累积迭代 5–10 的条目 → **0.4.0 是自然的下个版本**，需用户决定并配合 BL-010（发布前一致性校验）/BL-032（发布包清单） |
| 真实同 tailnet 远程连接验证（BL-050/BL-055） | 用户把两台设备放入同一 tailnet/双向共享并启用 MagicDNS | 待用户调整 Tailscale 共享 |
| 产品方向：T3 Code 依赖 | **已确认方向 A（2026-12-20）** | 已决（`docs/adr/0010`、D-006） |

## 团队与工具

- 迭代 6/7/8/9：每轮 20 个具名子 Agent（调研/实现/独立复核三波次）；迭代 1：20 调研 + reviewer/qa；迭代 2–5：3–5 个具名子 Agent。
- 报告归档：`docs/autonomous-dev/research/2026-12-20/`（01–50 迭代 1–7；51–58、60–65 迭代 8；66–80 迭代 9）。
- 脚本：`scripts/autonomous-dev/`（调度器未启用）、`scripts/eval/t3-eval.mjs`（离线 `--dry-run`/`--self-test`；live 运行消耗用户 T3 provider 配额）。
- 运行时状态：`.autonomous-dev/`（gitignored）。

## 迭代 10 遗留观察（非阻塞）

- **独立审查缺口（最重要）**：Wave C 8 个审查子 Agent 因 429 中断，只有 release-check 给出 GO；本轮的替代性验证由协调者本人执行（报告 95），存在自审偏差风险，恢复后应补一次真正的独立 Reviewer/QA。
- **桌面验证缺口**：净化结果在真实 Obsidian 渲染器中的表现（Dataview/Templater/MathJax/嵌套容器围栏/CRLF）**未实测**，仅有源码与官方文档依据；CommonMark 缩进语义为规范推导，未做桌面渲染对照。
- **已知残留（P1，BL-075）**：顶层被动围栏内的构造保持原样（围栏在 Obsidian 中确实是惰性代码块），但若插入位置处于用户未闭合围栏内或段落续行位置，围栏语义可能被宿主解析器改写 → 惰性不再成立。计划 §4 已列为非目标。
- **残留 2**：安全协议的引用定义（`[ref]: https://…`）保留，图片用法被阻断但 URL 仍可点击（非自动加载）。
- **残留 3**：容器围栏内的 Markdown 图片仍被改写（远程图片隐私资产的既定取舍）。
- **包体告警**：`main.js` 291,607 B，余量 **3,305 B（1.12%）**，已越过 95% 警戒线；BL-013（软阈值 + metafile）应优先于任何新功能。
- **CRLF 工作副本**：`tests/markdown.test.ts` 工作副本为 CRLF，提交时由 `.gitattributes`（`eol=lf`）归一化；`git diff --check` 干净。
- **PR #82 CI**：**已合并**（`56c5d79`，CI 双平台通过）；合并后目录页仍渲染旧 README 快照，待缓存刷新复查。

## 迭代 9 遗留观察（非阻塞）

- **桌面验证缺口**：用量弹层（`t3c-usage-popover`）在窄栏 240/300px 的换行、默认/社区主题、读屏播报未在真实 Obsidian 实测；弹层由既有 `ObsidianT3CodeView` 渲染，本轮未改视图/样式。
- **TDD 证据**：红→绿过程只在实现子 Agent 报告中；仓库内可用 HEAD~ 缺少新字段/函数证明旧代码上测试会失败，但无独立日志。
- **口径边角（BL-073）**：`usageScope`/`localCommand` 未过滤（上游当前仅 `main_agent`；Claude `/compact` 零 token `localCommand` 轮会以 `complete` 计入 `turns`）；`models` 仅校验非空字符串（未 trim）；命中率用 `toFixed(2)`（半值向零/二进制表示舍入，报告 75 F3）；真实仅状态 `partial`/`unavailable`、子 agent、fork、rollback 样本未观测（基于本地源码镜像与报告 37/73）。
- **会话累计**：仅统计 `turnTokenUsage` 且为 main_agent 聚合；老服务端无该字段时自然省略；非最新轮的 `partial` 状态不在会话行显示（被静默排除）。
- **包体**：`main.js` 288,117 B，余量 6,795 B（2.30%）；BL-013（15.20）优先级已上调，下一轮应优先处理或在选型时严控体积。
- **CRLF 工作副本**：`src/t3/backend.ts`、`protocol-v2.ts`、`tests/protocol-v2.test.ts` 工作副本为 CRLF、提交时由 Git 归一化为 LF（`git diff --check` 干净；不影响仓库内容）。
- **PR #82 CI**：`7513101` + 记录提交推送后触发新 CI，下一轮开头核查。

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
