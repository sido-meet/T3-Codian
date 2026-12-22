# BACKLOG — 动态任务池

> 每轮更新。评分：用户价值 U（1–5）、影响范围 I（1–5）、证据可信度 E（0–1）、定位契合度 F（1–5）、开发成本 D（1–5）、维护成本 M（1–5）、安全及回归风险 R（1–5）。
> `Priority = U × I × E × F / (D + M + R)`。严重安全问题、数据丢失、关键功能回归优先，不受公式限制。
> 证据链接指向 `research/2026-12-20/` 的报告；已由主协调者复核的标「已复核」。

## 已完成（Round 1，2026-12-20）

| ID | 任务 | 结果 |
| --- | --- | --- |
| R1-01 | 初始化 100 天自主研发系统（CLAUDE.md、3 Skills、4 Subagents、docs/autonomous-dev、调度器与 Hooks、20 子 Agent 调研波次、基线评估） | 已完成并本地提交（`chore(autonomous-dev): bootstrap 100-day autonomous development system`，详见 `journal/2026-12-20.md`）。计划任务未注册、未启用 |
| R1-02 | 修复 Context Pack 将 `unavailable` 计为 `omitted` 导致的发送阻断与误导报错（01-F1） | 已完成并本地提交 `73a7dfc`：新增 `unavailable` 状态/计数（不计预算）、准确提示、发送按钮/横幅/检查器/芯片/历史摘要映射、缺失固定绑定与锚点标记、单测。独立 Reviewer 首轮 request-changes → 修复后复审 approve-with-fixes（残项已处理）；QA 首轮 pass-with-gaps → 复核 pass；门禁全绿（36 文件/298 用例，`main.js` 274,338 B） |
| R2-01 | BL-001 README/zh-CN 失实规则、只读表述与隐私披露修正（5 个 P0 + 关联使用说明与 FAQ，共各 8 处） | 已完成并本地提交 `0cb3f17`：重叠保护方向/仅 Vault 根重叠/解锁路径、Agent 写入 vs 用户主动插入、data.json 与 Skills 读写披露、移除 decisions/openQuestions 宣称、RPC/CLI 默认与 FAQ。独立研究员两轮对照源码复核、Reviewer approve、QA pass（36 文件/299 用例，`main.js` 274,387 B） |
| R2-02 | 修复 `threadBlocksSending` 在 `T3 项目目录` 留空时忽略高风险开关 `allowVaultNonApproval` 的问题（QA 第 2 轮发现） | 已完成并本地提交 `3c8d93a`：空路径分支遵守显式高风险开关；新增 sidebar-view 锁定/解锁回归用例（先红后绿）；CHANGELOG `[Unreleased]` 记录 |
| R2-03 | 产品方向确认与 T3 Code server 能力复核（BL-048 / D-006） | 用户确认方向 A（坚持 T3 Code 后端，不自研直连后端）；完成 `research/2026-12-20/21-t3-server-capabilities.md` 与 `docs/adr/0010`；拆出 BL-050～BL-054 |
| R3-01 | BL-049 CLI 降级模式下重叠 Vault 新会话的运行权限守卫缺口（安全） | 已完成并本地提交 `4d73a2c`：视图 `threadBlocksSending` 对 CLI+重叠+无高风险的新会话 fail-closed，横幅/按钮标题给出准确原因；`T3BackendManager.executeSend` 在 CLI 新建线程 + 重叠 Vault + 非高风险时抛出 `VaultSecurityError`（第二道防线）；`resolveStatusBanner` 支持自定义 `blocksVaultMessage`；新增/增强 backend-manager、sidebar-model、sidebar-view 测试（先红后绿）；README/zh 与 CHANGELOG `[Unreleased]` 同步；`SCHEDULER.md` 增加预算档位表。独立 Reviewer/QA 复核见 journal |
| R4-01 | BL-050 双机/Tailscale 远程连接 spike | 已完成（报告 `research/2026-12-20/22-t3-remote-spike.md`）：`t3 pair --tailscale --tailscale-serve-port 10000` + 第二台 Ubuntu 机实测 descriptor → `/oauth/token`（收窄为 `orchestration:read orchestration:operate`）→ `/api/auth/session` → `websocket-ticket/rpc` → `wss /ws` 101 成功；发现两台机器分属不同 tailnet（MagicDNS 不可解析、tailnet 双向不可达），故经 SSH 反向隧道 + 正确 SNI/Host 校验证书完成跨机验证；已清理（Serve 映射移除且前后 JSON 一致、撤销 spike 会话、删除含配对码的临时文件） |
| R5-01 | BL-052 远程连接 MVP（第一阶段，提交 `06d017b`） | 已完成：新增 `src/t3/remote.ts`（回环或显式 https origin 校验/配对 URL 与 t3code 链接解析/远程错误分类）；discovery 远端 descriptor 探测（无本机 runtime 文件、5s 超时）；auth 远端禁本机 CLI 签发/续期、配对码错误可诊断；backend-manager 远端 RPC 失败/重连耗尽不降级 CLI、CLI-only 拒绝远端、远端 workspaceRoot 不入本机路径逻辑、配对 URL origin 覆盖流；rpc-backend 远端跳过本机 CLI 上下文/撤销、provider refresh 不带 cwd、要求显式 projectId；settings UI 支持 https 地址与配对 URL/码并在配对后刷新表单；README/zh、CHANGELOG 同步。QA pass-with-gaps；Reviewer approve-with-fixes（F1–F8 已修：瞬时断线保留内存会话、表单陈旧回写、隐私披露同步、远程错误分类、远端 workspace 路径隔离、回环覆盖流、配对状态重置、解析边界）。37 文件/316 用例，`main.js` 282,801 B |
| R6-01 | BL-002 部署脚本安全护栏 + BL-003 上手文档/目录上架修正 + BL-005 贡献表面修复（提交 `9b85c9e`） | 已完成：`deploy-obsidian.ps1`/`rollback-obsidian.ps1` 移除默认 Vault、强制显式 `-VaultPath`（空/空白守卫）、ASCII 注释帮助、`-DryRun` WARNING、`-BackupDir` 空白守卫（PS 5.1/7 各 23/23 临时库校验）；README 英中（289 行/26 标题/10+8 表行/4 代码块一致）：T3 Code 安装渠道、Agent 登录、协议 v2 自检（PS 5.1/7 实测）、安装后清单、远程 caveat、配对先开侧栏、`t3 project add`、实际中文报错、移除 `3425`、账号/费用披露、独立声明；**纠正过期的“尚未上架”**：`t-three-codian` 已于 2026-12-20 列入官方社区目录（`community-plugins.json:82483-82489`，页面 200，条目注明未人工审核），安装改为 Option A Community plugins（推荐）+ B BRAT / C Manual / D From source；英文 CONTRIBUTING/SECURITY/issue 表单/PR 模板（五门禁、占位符 1.15.1/0.1.18-nightly.20261219.6491/0.3.2、PRD 可选、私密报告未启用如实说明）；修复 4 处 `file:///`；新增测试 53 条（39 文件/369 用例全过，87.39/80.48/90.07/87.39，`main.js` 282,801 B 未变）。20 子 Agent 波次；Reviewer 首轮 request-changes（3 阻断均测试问题）→ 修复后 **approve**；QA 首轮 FAIL → 修复后 **pass-with-gaps**；事实核查 P1–P5 修复确认；链接/对称复检 PASS |
| R7-01 | BL-061 minimax-m3.1-flash 实机评测 + 评测脚手架 | 已完成（提交见迭代 7 记录）：新增零依赖 Node 22 评测脚手架 `scripts/eval/t3-eval.mjs`（会话 issue/revoke 仅 read+operate、回环校验、WS Effect-RPC v2 帧协议、临时项目 add/remove --force 清理与验证、`kv-cache` 两轮、`tool-approval` 白名单审批、脱敏、报告 schema `t3-codian-eval/v1`、`--dry-run`/`--self-test`/`--help`）；真实本机 T3 `0.1.18-nightly.20261219.6491` + `codex` provider `minimax-cn/MiniMax-M3.1-Flash` 三次实跑（run-1 `ok=true` durationMs 22417；独立 QA 复跑 20493；安全修复后 run-2 23938、审批经 `turn-item:nativeItemRef` 严格关联、approval accept 18ms、reply `T3-CODIAN-TOOL-OK`、cleanup 5/5）：kv Turn1 `input 15119/cached 189=1.25%` → Turn2 `18411/18391=99.89%`（QA 0.9989、run-2 0.8198）；工具轮 providerTurn `16640/16870=98.64%`（QA 99.43%、run-2 99.43%）、聚合 `20992/33645=62.39%`（QA 50.24%、run-2 50.42%）；TTFT 6111/2302/7515ms 但 `streamed=false`（≈响应延迟，非 token 级）。新增 `tests/t3-eval.test.ts` 112 条；文档 `EVALUATION.md` 第 7 轮章节、报告 34–44、46–50。20 子 Agent（9 研究 + 4 实现/文档 + 7 独立复核）；Reviewer approve（首轮 approve-with-fixes，高危 cwd 剥离绕过/中危关联启发式已修）；QA pass-with-gaps（H1 脱敏关闭）；事实/指标/清理/发布复核完成。40 文件/481 用例全过，87.39/80.48/90.07/87.39，`main.js` 282,801 B 未变 |
| R8-01 | BL-004 配置类错误横幅「打开设置」 | 已完成（提交见迭代 8 记录）：`sidebar-model.ts` 导出 `isConfigurationErrorMessage`（7 组锚定正则 + 负向优先排除 `不支持 Orchestrator 协议 v2/版本与运行时文件不匹配`）与 `StatusBanner.showSettings?`；`!ready` 错误、`input.error`、`threadError`、`fallback-cli` 原因按配置类分类，`blocksVaultSend` 经显式 `blocksVaultNeedsSettings/blocksVaultRetry` 仅对 CLI 重叠 Vault 新会话横幅显示设置并隐藏无效重试（自动 CLI 降级保留重试+设置）；`ObsidianT3CodeView.ts` 在「重试」后创建 `t3c-banner-settings`「打开设置」按钮（`mod-cta`、`aria-label`/`title`、永不禁用、随横幅复位）；`styles.css` 横幅文字改 `--text-normal` 提升浅色对比度（色调仅边框）+ actions 换行防护；README 英中/CHANGELOG 措辞精准化（配置可修复错误才显示、瞬态仅重试、保存已改动后端设置自动重连）。测试 22 模型 + 51 视图（+11 共 492；覆盖率 87.51/80.60/90.24/87.51；`main.js` 284,743 B，余量 10,169 B/3.45%）。20 子 Agent（8 审计 + 3 实现/文档 + 9 独立复核）；Reviewer 首轮 approve-with-fixes（3 低项）→ 修复后 **approve**；QA pass-with-gaps；事实/UX/无障碍/包体/文档/发布/回归复核完成 |
| R9-01 | BL-066 用量 UI：提示缓存命中率、本轮累计与会话累计 | 已完成（提交见迭代 9 记录）：`src/t3/backend.ts` 新增 `TokenUsageTotals`/`TokenUsageBreakdown`（`latestTurn` 含 `usageStatus`/`models`，`session` 含 `turns`，不解析 `hasSubagents`），`ContextUsageSnapshot.source` 增 `'contextTransfer'`；`src/t3/protocol-v2.ts` 解析 `turnTokenUsage`（有限非负数；`parseUsageStatus` 非空串 trim、`''`/非字符串→`'unknown'`；仅状态 `unavailable`/`partial`/未知保留、仅状态 complete/缺失/unknown 丢弃；`session` 按原始状态缺失或 trim `'complete'` + 有数值、先按显示线程（active 或回退选中 turn 的 `providerThreadId`）过滤再按非空 id 去重（后写覆盖）；`provider-turn.updated` 缺省 payload 保留 `tokenUsage`/`turnTokenUsage`；仅 `providerTurn` 分支附加 breakdown）；`src/ui/sidebar-model.ts` `formatContextUsage` 新增 `提示缓存命中率 Z%（[最近一次响应 ]C / I 输入 tokens）`（仅 `providerTurn` 加范围词，input>0 且 0≤cached≤input）、`本轮累计：输入 X（提示缓存 Y[，命中率 Z%]） · 输出 O（思考 R）`（`partial`→`本轮累计（部分上报）：`、未知→`本轮累计（未知状态）：`、均无内联命中率且无数值时省略行；`unavailable`→恒 `本轮累计：未上报`）、`会话累计 N 轮：…`（首轮与最新完整/缺失轮相同则隐藏）；统一「提示缓存」措辞。测试：`protocol-v2.test.ts` 15→29、`sidebar-model.test.ts` 15→27（总 40 文件 / 511 用例，87.71/81.12/90.45/87.71，`main.js` 288,117 B，余量 6,795 B/2.30%；`styles.css` 54,329 B 不变）；README 英中 L184 + CHANGELOG `[Unreleased]` 同步。20 子 Agent（8 审计 66–73 → 3 实现/文档 → 9 复核 74–80 及 Reviewer/UX/无障碍）；Reviewer 首轮 request-changes（High 状态仅无数字被丢弃/`unavailable` 矛盾；Medium fallback 跨线程；Low `hasSubagents`/transfer 范围词/文案）→ 修复 + 加固 → 复核 **approve**；QA 首轮 pass-with-gaps → 复核 **pass-with-gaps**（无阻断，6 项变异检查均被捕获）；事实核查 **PASS**；未做隔离 Vault 桌面实测（弹层窄栏换行/主题/读屏为验证缺口） |
| R10-01 | BL-007 / SEC-1 插入回复与历史回复写笔记前的 Markdown 净化边界 | 已完成（提交见迭代 10 记录）：`src/ui/markdown.ts` 共享净化内核重构（`sanitizeCore(raw, insertion, state)`）+ 新增插入专用 API `sanitizeMarkdownForInsertion(raw): { text, neutralizedCount, inertFallback }`；插入专属规则 `<%`→`&lt;%`、行内代码 `$=`/`=` 反斜杠转义、正文 `%%`→`% %`、危险数学命令→`(blocked math)`、首行 `---`→`\---`、未闭合围栏自动闭合、>40,000 字符拒绝写入；`src/ui/ObsidianT3CodeView.ts` 两条插入路径接入并报告处数（既有撤销与 aria-label/title/CSS 不变）；README 英中 6 处同号改写 + CHANGELOG `[Unreleased]` 1 条；测试 `markdown.test.ts` 6→20、`sidebar-view.test.ts` 51→59（总 40 文件 / 533 用例，87.99/81.63/90.66/87.99，`main.js` 291,607 B，余量 **3,305 B/1.12%**）。**协调者复核（报告 95）另修复 F1/F2**：围栏内容改「代码模式」（修复 `i<j`→`i&lt;j` 等代码损坏）、≥4 空格/Tab 深缩进按容器处理（修复 4 空格缩进围栏绕过）。**独立审查缺口**：Wave C 8 个子 Agent 因 429 中断，仅 release-check 给 GO，替代性验证由协调者自执行 |

## Active — 按 Priority 排序（Round 2 起候选）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 证据 / 备注 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-051 | **只读服务状态检测与引导**：读 `t3 status --json` 与 `server-runtime.json` 的 `serviceManaged`/`connectTunnel`，显示“桌面服务/后台服务/未运行、Connect、LAN、alwaysOn 与 service 的区别”，只给可复制命令（`t3 up --lan`、`t3 service install`、`t3 pair`），不代管安装/启动 | 4 | 3 | 0.9 | 4 | 2 | 1 | 1 | **10.80** | 21 报告 R3；README 自检（R6）已给出基础命令，UI 内引导仍缺 |
| BL-055 | **远程模式实机验证与偏好收尾**：真实同 tailnet/双向共享环境下用隔离 Obsidian + 测试 Vault 验证 https/wss（CORS/证书/混合内容）、错误分类提示、重启后重新配对流程；按需补 remote session 撤销指引 | 4 | 3 | 0.9 | 5 | 2 | 1 | 2 | **10.80** | 22 报告缺口 + 第 5 轮 Reviewer/QA 验证缺口；依赖用户调整 Tailscale 共享/同尾网 |
| BL-053 | **DPoP 配对/续期硬化**：WebCrypto P-256 内存密钥；`token_type:"DPoP"`、1h token 自动续期、DPoP ticket 与 WS `dpop` query；旧服务端/无 WebCrypto 回退 Bearer | 3 | 3 | 0.9 | 4 | 3 | 2 | 2 | **4.63** | 21 报告 R5；安全硬化，非首版阻塞 |
| BL-054 | **`t3 mcp url` 外部 Agent 引导（可选）**：设置页展示本机 MCP 端点与 outside-agent 说明、OAuth/配对码批准与权限范围 | 2 | 2 | 0.9 | 3 | 2 | 1 | 1 | **2.70** | 21 报告 R6；与本插件 RPC 主线弱相关 |
| BL-006 | **Plan 模式入口**：暴露后端已有的 `setInteractionMode('plan')`；显示当前模式、失败不假成功、可键盘操作；先实测本机 T3 是否接受 | 5 | 4 | 0.8 | 5 | 2 | 1 | 1 | **20.00** | 14 B1、01 F6；需真实 T3 验证 |
| BL-012 | **Context Pack 补标题祖先链、路径与行号引用**：入选相关笔记附 heading ancestry 与锚点，控制在 8,000 字符预算 | 4 | 4 | 0.95 | 5 | 2 | 1 | 1 | **19.00** | 13 R1、11 S3；与 BL-021 有重叠，可独立先做 |
| BL-014 | **结构化错误分类与恢复指南 / 连接诊断摘要**：失败态契约矩阵、脱敏可复制诊断、每类错误给出下一步动作 | 4 | 4 | 0.9 | 5 | 2 | 1 | 1 | **18.00** | 12、10、14 B6；复用 `redactSensitiveText` |
| BL-023 | **元数据未就绪/滞后显式提示**：metadataCache 未就绪或反链未解析时在上下文/关系扩展处提示，不静默降级 | 4 | 4 | 0.95 | 5 | 2 | 1 | 2 | **15.20** | 13 R3；需隔离库时序用例 |
| BL-008 | **统一覆盖率门禁并修复 Windows 盘符大小写重复条目**：Git Bash 下 `e:`/`E:` 导致同文件双条目与阈值误报；考虑全局阈值（Branch 79.63% 与 86/80 目标口径） | 4 | 4 | 0.95 | 4 | 2 | 1 | 1 | **15.20** | 03 #1、16 验证缺口；已复核复现（PowerShell 通过、Git Bash 失败） |
| BL-009 | **Obsidian lint 门禁补齐**：`lint:obsidian` 纳入 `manifest.json`/`LICENSE`/`package.json`，`globalIgnores` 补 `.claude`/`.autonomous-dev`，明确 CI 是否 fail-on-warning，同步文档 | 3 | 4 | 0.95 | 4 | 1 | 1 | 1 | **15.20** | 07、09 B-O3 |
| BL-010 | **发布前一致性校验脚本 `verify-release`**：版本四处一致、CHANGELOG 小节、bundle、测试数/日期、README 最低版本与 manifest 对齐；在 CI 与本地均可运行 | 4 | 4 | 0.95 | 4 | 2 | 1 | 1 | **15.20** | 07；当前 release.yml 发前不跑任何门禁 |
| BL-011 | **STATUS 发布状态回写与 0.3.1/0.3.2 发布报告**：顶部加“最新见文末/当前版本”指针；追加 0.3.1/0.3.2 合并与发布记录；补 `docs/releases/` 报告或明确豁免 | 4 | 3 | 0.95 | 4 | 1 | 1 | 1 | **15.20** | 02 #7/#8；发布事实已由 `gh release view` 核实 |
| BL-015 | **隔离 Vault 验证脚手架**：`scripts/verify/isolated-vault.ps1`（fixture、部署、按 PID 精确清理、证据模板） | 4 | 4 | 0.9 | 5 | 2 | 1 | 2 | **14.40** | 15 V1；不触碰真实 Vault |
| BL-016 | **上下文压缩事件可见与压力阈值提醒**：compaction 渲染为分隔标记；≥80% 提醒可关闭；交接摘要仅显式插入/新会话草稿 | 4 | 4 | 0.9 | 5 | 2 | 2 | 1 | **14.40** | 14 B2 |
| BL-017 | **Composer `/` 命令与技能补全（仅插入文本）**：数据只来自 provider 暴露的 `slashCommands`/`skills`，无暴露给空态 | 4 | 4 | 0.85 | 5 | 2 | 2 | 1 | **13.60** | 14 B3 |
| BL-018 | **update-properties 支持列表属性**（tags/aliases/related 等数组） | 4 | 3 | 0.9 | 5 | 2 | 1 | 1 | **13.50** | 19 R3 |
| BL-019 | **Related 来源区分与「仅未显式链接」过滤** | 4 | 3 | 0.9 | 5 | 2 | 1 | 1 | **13.50** | 11 S1 |
| BL-020 | **只读会话模式与写副作用守卫**：读取/上下文路径零写入，审计标注来源 | 4 | 3 | 0.9 | 5 | 2 | 1 | 1 | **13.50** | 13 R2 |
| BL-021 | **项目上下文包与会话状态补齐**：project-resume 拿到项目成员与会话元数据；Related 与 Pinned 同用时的根绑定；decisions/openQuestions 写入或移除宣称 | 5 | 4 | 0.9 | 5 | 3 | 2 | 2 | **12.86** | 19 R1/R2；与 BL-001/BL-012 协同 |
| BL-022 | **只读检索结果契约统一**（key/score/reasons/relations/content 可选 + read_only 注解） | 3 | 4 | 0.85 | 5 | 2 | 1 | 1 | **12.75** | 11 S2 |
| BL-024 | **审批卡命令/风险知情增强（SEC-2）**：确定性危险命令规则集（`rm -rf`、`git reset --hard`、写 Vault 路径等），不误报为已阻止，保持脱敏 | 5 | 4 | 0.85 | 5 | 3 | 2 | 2 | **12.14** | 04 R2、14 B4 |
| BL-025 | **编辑审批/审计/离线写锁 UI 闭环测试**：覆盖 `openEditReview`、`confirm-modal`、`edit-audit-modal`、`replace-selection`、`complete-section` | 4 | 3 | 0.95 | 4 | 2 | 1 | 1 | **11.40** | 03 #4 |
| BL-029 | **关闭标签页时的草稿保护**：有未发送草稿时确认或暂存，配回归测试 | 5 | 3 | 0.95 | 4 | 2 | 1 | 2 | **11.40** | 05 F1/B2 |
| BL-013 | **包体积预警与 esbuild metafile 报告**：接近 288 KiB 门禁时提醒；报告不进包/不入库 | 4 | 4 | 0.95 | 4 | 2 | 1 | 1 | **15.20** | 06 B1；迭代 10 后 `main.js` 291,607 B、余量仅 **3,305 B（1.12%）**，已越过 95% 警戒线，Reviewer/QA/事实核查均提示紧迫（U 3→4） |
| BL-030 | **命令面板入口**（围绕当前笔记/知识会话） | 3 | 3 | 0.95 | 4 | 1 | 1 | 1 | **11.40** | 19 R6 |
| BL-031 | **T3 只读探测 helper**（3773/版本/协议，不泄露凭据） | 3 | 3 | 0.95 | 4 | 1 | 1 | 1 | **11.40** | 15 V7；3425 是网关不是 T3 |
| BL-027 | **声明式设置双路径**：保留 `display()` + `getSettingDefinitions()`，override `getControlValue/setControlValue` 走 `plugin.updateSettings`（避免默认 `saveData(settings)` 丢快照/审计），配对码/高风险开关用 `render` | 5 | 4 | 0.9 | 5 | 3 | 2 | 3 | **11.25** | 09 B-O1；消除唯一 `lint:obsidian` warning |
| BL-028 | **i18n 基础 + 首批英文化**：en/zh 字典、locale 检测、设置页/命令/横幅/错误/弹窗 | 5 | 5 | 0.9 | 5 | 4 | 3 | 3 | **11.25** | 20 B3/B6；需产品确认默认语言与范围 |
| BL-032 | **发布与社区目录提交包**：`versions.json` 历史、`package.json` repository/homepage、用户向 release notes、提交清单复核 | 3 | 3 | 0.9 | 4 | 1 | 1 | 1 | **10.80** | 20 B5、07；提交动作归用户 |
| BL-033 | **非重叠工作区附带 Vault 内容时的风险披露** | 4 | 3 | 0.9 | 5 | 2 | 1 | 2 | **10.80** | 04 R3（设计取舍，需产品确认文案） |
| BL-034 | **RPC 消费 `tools.list` 联动能力面板**：按 thread/project 展示实际可用 MCP servers 与 skills，老服务端降级 | 3 | 3 | 0.95 | 5 | 2 | 1 | 1 | **10.69** | 08 T2；本机已实测 `orchestration:read` 可调用 |
| BL-035 | **真实截图/GIF 与 README 演示素材**：隔离 test-vault 采集暗/亮、宽/窄、Diff 审批、Context | 4 | 5 | 0.8 | 4 | 2 | 2 | 2 | **10.67** | 20 B4；需隔离 Vault 实测 |
| BL-036 | **ARCHITECTURE/PRD/TESTING 重写或标注历史**：与实际 0.3.x 结构、288 KiB 门禁、ADR-0003 对齐；报告 31 确认 README 链接的 PRD/ARCHITECTURE/TESTING/WORKFLOW 仍含 `3425`/`npm test` 等过时内容 | 4 | 4 | 0.95 | 4 | 3 | 2 | 1 | **10.13** | 02 #9–#11、18 T1、26/31 |
| BL-037 | **t3c-edit 全类型撤销**（单条/本回合，revision 校验，不在 data.json 存正文） | 4 | 4 | 0.9 | 5 | 3 | 2 | 3 | **9.00** | 14 B5 |
| BL-026 | **#60 路径 2 原型**：随包提供只读 stdio MCP server（`search_notes`/`get_backlinks`，经 VaultSafetyGuard），用户在 T3 Settings → Tools 显式登记，`tools.list` 探测，不静默改配置 | 5 | 4 | 0.9 | 5 | 4 | 3 | 3 | **9.00** | 08 T1/T2；需设计 ADR 与用户授权登记步骤；先做技术 spike |
| BL-043 | **协议兼容加固与事件夹具**：对照 `0.1.18-nightly.20261219.6491`，适配 `role="mode"` 安全拦截、审批 `options/warnings`、`reasoning` turn item | 4 | 4 | 0.9 | 4 | 3 | 2 | 2 | **8.23** | 08 T3 |
| BL-038 | **@ 提及搜索去抖与性能优化** | 3 | 3 | 0.9 | 4 | 2 | 1 | 1 | **8.10** | 06 #2 |
| BL-046 | **快捷指令/提示词模板**（用户可复用，仅显式插入） | 3 | 3 | 0.8 | 4 | 2 | 1 | 1 | **7.20** | 12 |
| BL-045 | **审批卡升级**：`options`/`warning`/`fullAccessOverride`、`user_input`/`mcp-elicitation` answers、`not_resumable` 提示 | 4 | 3 | 0.85 | 4 | 3 | 2 | 2 | **5.83** | 08 T4 |
| BL-039 | **清理死代码**：`connection/session/transcript/context.ts`、修正 `isTrustedPromptOnly` 语义、coverage 配置只保留有效模块 | 2 | 3 | 0.9 | 4 | 2 | 1 | 1 | **5.40** | 01 F3/F8 |
| BL-044 | **per-thread `toolOverrides` 开关** | 3 | 3 | 0.95 | 4 | 3 | 2 | 2 | **4.89** | 08 T5 |
| BL-040 | **Obsidian 原生 API 小改进**：`metadataCache.on('changed')` 走 `registerEvent`、`ensureSideLeaf`、`generateMarkdownLink` | 2 | 2 | 0.9 | 4 | 1 | 1 | 1 | **4.80** | 01 F5、09 B-O4/O5 |
| BL-047 | **metadataCache 增量索引与流式渲染合并** | 3 | 3 | 0.8 | 4 | 3 | 2 | 2 | **4.11** | 06 #3/#4/#6 |
| BL-041 | **文档细节批次**：CHANGELOG 0.2.2 的 versions 陈述、ADR-0007/0002 Superseded、端口示例统一为“留空自动发现”、补第 4 命令与审计入口、`includeNote` 文案 | 2 | 2 | 0.95 | 3 | 1 | 1 | 1 | **3.80** | 02 #6/#13–#19 |
| BL-042 | **CSS 压缩与体积卫生** | 2 | 2 | 0.9 | 3 | 1 | 1 | 1 | **3.60** | 06（可省约 8.5 KB） |

| BL-056 | **协议 v2 最低兼容版本与稳定版实测**：确认最低 T3 Code 版本，在隔离环境实测稳定版 `v0.1.17` 的 discovery/配对/RPC/`t3 status --json` 字段 | 4 | 4 | 0.9 | 5 | 2 | 1 | 2 | **14.40** | 报告 23；避免 README/Issue 过度承诺，补全“仅 nightly 运行时实测”缺口 |
| BL-060 | **启用 GitHub 私密漏洞报告并补 `.github/ISSUE_TEMPLATE/config.yml`**：维护者启用仓库设置后，SECURITY.md 更新为 Security 标签页报告入口；config.yml 链接 SECURITY/私密报告 | 3 | 3 | 1 | 4 | 1 | 1 | 1 | **12.00** | 报告 25；启用为维护者动作（当前 `enabled:false`），config.yml 可先行 |
| BL-059 | **默认模型/Agent 预检**：默认 `codex`/`gpt-6-astra` 不在实时目录时，首次发送前采用推荐模型或明确阻断并给「打开模型选择」入口 | 4 | 4 | 0.9 | 4 | 2 | 2 | 2 | **9.60** | 报告 26 R6-FU3；`ObsidianT3CodeView.ts:4198-4203`、`settings.ts:29-30`；与 BL-004 协同 |
| BL-058 | **设置页配对不依赖侧栏已打开**：`pairWithCode` 无视图时自动打开侧栏或在设置页就地完成，替代文档提示 | 4 | 3 | 0.95 | 4 | 2 | 1 | 2 | **9.12** | 报告 26 R6-FU2；`src/main.ts:199-205`、`settings-tab.ts:97-136`；R6 README 已补“先打开侧栏”提示缓解 |
| BL-062 | **历史归档 `file:///` 清理/历史快照声明**：`docs/research/**`、`docs/superpowers/plans/**`（旧）27 处 `file:///`（指向已不存在的 `.research_repos`），批量改为代码文本或加“历史快照”声明 | 2 | 2 | 0.95 | 3 | 2 | 1 | 1 | **2.85** | 报告 25/29；仅影响归档可读性 |

| BL-067 | **对齐上游 contextUsage 口径**：过滤 rolled-back attempts、`contextTransfers.sourceTokenUsage` 仅限 fork、较新 compaction 时优先 `afterTokenCount` | 3 | 4 | 0.9 | 4 | 2 | 1 | 1 | **7.65** | 报告 37 BL-B（源码确认，待实测）；迭代 9 已为 transfer 标注 `contextTransfer` 来源，其余口径未动 |
| BL-068 | **审批等待与工具执行耗时显示**：记录并展示 approval wait / tool duration，便于识别瓶颈（回到 EVALUATION 评测） | 3 | 3 | 0.85 | 4 | 2 | 1 | 1 | **8.44** | 报告 40 CE-3、迭代 7 观察（审批 19ms vs 工具执行 ~2.3s） |
| BL-063 | **评测长上下文/多轮缓存变体**：opt-in 3 轮或 `--kv-padding-chars`，观察多块缓存与 `cacheCreationTokens` | 3 | 2 | 0.8 | 4 | 2 | 1 | 1 | **4.80** | 报告 35；默认关闭避免成本 |
| BL-064 | **多 provider/模型评测矩阵与重复样本**：`claudeAgent` `minimax-cn/MiniMax-M3.1-Flash[1m]`、`minimax-cn/MiniMax-M4`，N=3 中位数/p50/p95 | 3 | 3 | 0.85 | 4 | 2 | 2 | 2 | **5.10** | 报告 35；降低单样本波动 |
| BL-065 | **评测结果台账**：归档每轮 `--out` 摘要并对比上一轮（历史数字可跨轮比较） | 2 | 2 | 0.9 | 3 | 1 | 1 | 1 | **3.60** | 报告 35；`.autonomous-dev/` 报告目前不入库 |
| BL-069 | **评测脚本加固**：`turn-item:single-command` 回退延迟到 grace 窗口、pending-cleanup journal、SIGBREAK/异常钩子、`--out` 覆盖提示 | 2 | 2 | 0.9 | 4 | 1 | 1 | 1 | **4.80** | Reviewer 复审残余 #3、报告 38 R7-SAFE-1；不阻断本轮 |
| BL-070 | **横幅实时区无障碍与告警语义**：把 `role="status"` 移到 `.t3c-banner-text`（按钮移出 live region）、文本未变时跳过 `setText`、评估 error 用 `role="alert"`、可选 tone 图标 | 4 | 3 | 0.9 | 4 | 1 | 1 | 1 | **12.80** | 报告 56 R8-NEW1、54、a11y 复核；既有问题，需读屏实测 |
| BL-071 | **设置字段深链与字段级提示**：`settingsHint` 映射（项目 ID/项目目录/服务地址/CLI 路径/后端模式/配对）→ `title`/`aria-label` 与打开设置后滚动高亮对应字段 | 4 | 3 | 0.9 | 4 | 2 | 1 | 1 | **7.20** | 报告 54/56 R8-NEW2；当前 `title` 为通用文案 |
| BL-072 | **保存设置后的清理与重检**：`permissionsChanged()`/`modelsChanged()` 清 `actionError` 并在 `!ready` 时轻量 `check()`；无字段变更保存时提示/轻检；设置保存 Notice 提示已触发重连 | 4 | 3 | 0.9 | 4 | 2 | 1 | 1 | **10.80** | 报告 53 G1/G2（安全开关修复后横幅残留；无变更保存不重连） |
| BL-073 | **用量统计口径收尾**：校验/过滤 `usageScope`（非 `main_agent`）与 `localCommand: true`（Claude `/compact` 零 token 轮当前计入 `turns`）、`models` 去空白、评估 `toFixed(2)` 半值舍入策略 | 3 | 2 | 0.85 | 4 | 1 | 1 | 1 | **6.80** | 迭代 9 报告 73 §3 / 75 F3/F5 / Reviewer 复核 #6；真实上游样本下大多不可达，属边角加固 |
| BL-075 | **插入时光标上下文守卫（P1，安全残留）**：插入位置处于用户自己未闭合的围栏内、或 frontmatter 内、或段落续行位置时，围栏语义可能被宿主解析器改写，使围栏内容不再惰性；需在插入前判定上下文并调整（拒绝/转义/提示） | 5 | 4 | 0.95 | 5 | 3 | 2 | 2 | **13.60** | 迭代 10 报告 95 §5.1；计划 §4 明列为非目标 P1；协调者复核确认的残留，非理论风险 |
| BL-076 | **`t3c-edit` 结构化编辑提案的净化边界**：审批写入路径同样要过嵌入/图片/HTML/危险协议净化（与 BL-024 确定性危险命令规则集、BL-074 提案协议协同） | 5 | 3 | 0.9 | 5 | 2 | 1 | 2 | **13.50** | 迭代 10 计划 §4 非目标；报告 84 指出竞品写入路径同样缺少净化 |
| BL-077 | **剪贴板复制出口的净化边界**：复制为 Markdown 时是否同样给出净化版本（粘贴到其他笔记/外部编辑器时不再带活跃构造） | 4 | 3 | 0.9 | 4 | 1 | 1 | 1 | **14.40** | 迭代 10 计划 §4 非目标；复制是第二条「模型内容离开插件」的出口 |
| BL-078 | **历史回复 `streaming` 过滤**：历史回复选择器不展示未完成的流式片段（避免插入半截回复） | 3 | 2 | 0.9 | 4 | 1 | 1 | 1 | **7.20** | 迭代 10 计划 §4 非目标；BL-074 相关 |
| BL-079 | **净化结果在真实 Obsidian 渲染器中的运行时实测**：隔离测试库中验证 Dataview 行内 JS、Templater `<%`、MathJax `\href`、嵌套容器围栏、CRLF 输入的实际渲染与不渲染 | 4 | 3 | 0.9 | 4 | 2 | 1 | 1 | **10.80** | 迭代 10 报告 95 §6 验证缺口；BL-015 隔离脚手架的前置子项 |
## Blocked / 需要用户授权或上游变化

| 事项 | 阻塞原因 | 下一步 |
| --- | --- | --- |
| Issue #60 路径 1（`thread.create` 内联 `mcpServers[]` / toolProvider 回调） | 上游无该 API（ADR-0006）；候选 2 已在本机实测可用（见 BL-026） | 等待上游或走 BL-026 |
| 推送特性分支 / 创建 PR | 需要用户授权（AGENTS.md、CLAUDE.md） | **已完成（用户授权）**：PR [#82](https://github.com/sido-meet/T3-Codian/pull/82) 已于 2026-12-21 合并（`56c5d79`）；2026-12-22 起新分支一律从最新 `origin/main` 切出 |
| 合并开放 PR #67（secret scanning gate） | 用户独占 PR 合并权 | **冲突已于 2026-12-22 解决**：分支重基到 `origin/main`（`ef147f0`），本地门禁全绿（554/554 测试、secret-scan 0 violation）；已推送，等待用户合并授权 |
| 合并 PR #82 到 `main` | 用户独占 PR 合并权 | **已完成**（用户 2026-12-21 合并，`56c5d79`，CI 双平台通过）；`bug_report.yml` 的 `blob/main/SECURITY.md` 链接现已生效；目录页仍渲染旧 README 快照，待镜像/站点缓存刷新后复查 |
| 发布新版本 / 打 tag / 社区插件目录提交 | 用户独占发布权；listing 元数据（payment type 可能应为 Optional payment）归用户账号 | 已列入官方目录（2026-12-20）；`0.4.0`/`0.4.1` 的 PR 已合并（#84/#88），**打 tag 与发 Release 由用户执行**；目录页快照待镜像刷新后复查 |
| 启用计划任务 `T3-Codian-AutonomousDev` 与预算档位 | 需要用户一次性确认（脚本/试运行/风险说明已完成，见 `SCHEDULER.md`） | **用户 2026-12-20 决定：不启用外部调度器、不设预算**，继续会话内 `/loop` 自循环；将来需要跨会话自动运行时再启用 |
| 启用 GitHub 私密漏洞报告 | 仓库设置（维护者权限） | 当前 `enabled:false`；SECURITY.md 如实说明联系 `@sido-meet`；启用后见 BL-060 |
| **BL-048 产品方向：T3 Code 依赖与分发模式**（A 保持依赖 + 引导 + 远程 T3 / B 可选直连 Agent 后端 / C 独立客户端） | **用户已确认方向 A（2026-12-20）**：尽可能用 T3 Code，不自研直连 Agent 后端；复核 T3 server 能力并包装到 Obsidian（见 `DECISIONS.md` D-006、`docs/adr/0010`） | 复核完成：`research/2026-12-20/21-t3-server-capabilities.md`；已决定 loopback 默认 + 显式远程配对（方案 A，不做原生 T3 Connect / 不做直连后端）；落地任务见 BL-050～BL-054 |
| `release.yml` 发布前不跑门禁 / main 无分支保护 | 仓库设置属远端管理操作 | 先落 BL-010 脚本；分支保护/工作流变更需用户确认后 push |

## 已放弃 / 暂缓（记录理由）

- **本地 embedding / ONNX 模型（Smart Connections 式语义检索）**：违反 288 KiB 包门禁与零依赖约束，且引入模型分发/隐私复杂度；改用显式链接/元数据关系 + 标题路径增强。
- **托管 RAG 服务 / 云索引 / 遥测**：违反 Local-first 与隐私承诺（Copilot Miyo 模式不采纳）。
- **默认 YOLO / `bypassPermissions` 权限（Claudian 式）**：与“用户控制写入、绝不跳过审批”冲突。
- **自动把记忆/摘要写入 Vault**：未经显式审批不写笔记；记忆仅保存在插件数据或经用户确认插入。
- **Canvas/Bases 写入、移动端、插件内 MCP 市场、语音、Git Worktree 可视化**：PRD 明确 Out of Scope 或需更高 minAppVersion，暂缓（Bases 只读探索 BL 级以下）。
- **历史上架/0.2.2 版本回溯**：仅在 BL-032 中补齐必要元数据，不重写历史。
