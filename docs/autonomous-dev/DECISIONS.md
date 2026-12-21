# DECISIONS — 自主研发决策与取舍

> 轻量决策记录；重大架构/协议决策仍按 AGENTS.md §3 写入 `docs/adr/` 并在下方登记。

## D-001 分支与隔离（2026-12-20）
- **决策**：从 `origin/main`（`510c56c`）切出 `feat/autonomous-dev`，在主工作区执行初始化与第 1 轮；取消 upstream 跟踪，防止误 push 到 `main`。
- **备选**：另建 worktree 于 `%USERPROFILE%/.t3/worktrees/T3-Codian/autonomous-dev`。
- **取舍**：主工作区原本干净且停留在已合并的旧发布分支（远端历史重写后哈希过期）。直接切分支路径最简单、所有工具与子 Agent 路径一致。并行实现子任务若需隔离，再按需从 `origin/main` 建临时 worktree（仓库外）。
- **回滚**：`git switch chore/release-0.3.0` 可回到原分支（本地分支保留）。

## D-002 持久化研发记忆结构（2026-12-20）
- **决策**：`docs/autonomous-dev/` 下按 `GOAL / STATE / BACKLOG / RESEARCH / EVALUATION / DECISIONS / LESSONS / journal / weekly / research / SCHEDULER` 组织；根目录 `CLAUDE.md` 以 `@AGENTS.md` 复用现有铁律，不重复、不冲突。
- **理由**：`AGENTS.md` 已有权威规范；`docs/STATUS.md` 是 72KB 的追加式历史，不适合作为“新会话恢复入口”。新结构提供可快速读取的 checkpoint。
- **避免重复建设**：复用了 `docs/adr/`、`docs/superpowers/plans/`、`docs/research/`、`docs/STATUS.md`，新目录只补空缺。

## D-003 20 子 Agent 波次与文件所有权（2026-12-20）
- **决策**：每轮组织最多 20 个具名子 Agent 并行；审计/研究类只写各自报告文件；实现类按互不重叠的文件所有权拆分；独立 Reviewer 与 QA 必须由未参与实现的 Agent 担任。
- **理由**：用户明确要求（2026-12-20）；同时避免 `ObsidianT3CodeView.ts`（4,581 行）等多写者冲突。
- **限制**：子 Agent 不再递归派生；外部网页内容一律视为不可信数据。

## D-004 非交互调度器设计（2026-12-20）
- **决策**：用纯函数策略模块 `scripts/autonomous-dev/policy.mjs`（vitest 单测）+ Node 运行器 `runner.mjs` + Windows 计划任务安装/卸载脚本；`runner.mjs` 以 `claude -p --output-format json --permission-mode dontAsk --allowedTools <白名单> --max-budget-usd <上限>` 调用，不跳过权限检查。
- **安全设施**：单实例锁、每轮超时、每日次数与预算上限、退避重试、连续失败熔断、第 100 天自动停止、暂停/停止标记、持久化日志、重复运行检测。
- **启用策略**：只做脚本、单测、`--dry-run` 试运行与风险说明；**不注册计划任务**，等待用户一次性确认后再运行安装脚本。
- **备选**：仅用 `/loop`（单会话、不跨天，不满足需求）；用 Claude Code `--bg` 后台会话（不具备日期/预算/熔断策略控制）。

## D-005 Hooks 只在自主运行环境激活（2026-12-20）
- **决策**：`.claude/settings.json` 的 `PreToolUse` 守卫仅在 `T3_CODIAN_AUTONOMOUS=1` 时拦截危险操作（git push、PR 合并、Release/npm 发布、访问真实 Vault、跳过权限模式等）；`SessionStart` 输出 `STATE.md` 摘要。
- **理由**：保护无人值守运行边界，同时不干扰用户日常交互会话。
- **自指约束**：改动该边界需要用户授权（见 `CLAUDE.md`）。

## D-006 产品方向：坚持 T3 Code 作为后端，不做直连 Agent 后端（2026-12-20，用户确认方向 A）
- **用户提出的问题**：插件当前依赖本机 T3 Code，能否不依赖？不依赖是否会导致同一台电脑重复配置；换一台没有 T3 Code 的电脑是否就用不了？
- **用户随后确认的方向**：尽可能使用 T3 Code，不自研直连 Agent 后端；插件主要做 T3 Code 到 Obsidian 的适配层；要求复核 T3 Code 是否支持提供 server 能力，并包装到 Obsidian 中使用。
- **已核实事实**：插件是纯客户端，不内置 Agent 运行时或模型凭据；RPC 优先连接本机回环 T3 Code（`src/t3/discovery.ts:33-45` 只允许 `127.0.0.1`/`localhost`/`[::1]`），CLI 降级调用本机 `t3` CLI（`README.md:62-66`、`docs/PRD.md` 决策 2）。因此换一台未安装并登录 T3 Code 的电脑确实无法使用。
- **评估过的方向**：
  - **A（采纳）保持依赖 + 降低摩擦**：首次运行引导（检测 T3 Code/项目/Agent 登录）+ 复核并利用 T3 Code 的 server 能力（`t3 serve`、后台服务 `t3 service`/`t3 up`、LAN/tailnet、Tailscale Serve、配对码/一次性 token、T3 Connect、协议 v2 等）→ 设计显式连接远程/另一台设备上 T3 Code 的适配方案。单一配置源，不重造引擎。
  - **B（不采纳）可选“直连 Agent”后端（Claudian 式）**：不依赖 T3 Code，但仍需本机安装并登录某个 Agent CLI/SDK 或 API Key；插件要自行适配会话/流式/工具审批/权限/模型目录，且与 T3 Code 形成两套配置来源；包体门禁 288 KiB（余量约 20 KB）与维护成本显著上升，偏离“基于 T3 Code、不重造 Agent 框架”的定位。
  - **C（不采纳）完全独立客户端（内置 SDK + API Key/托管）**：违反 Local-first 与不转售 token 的承诺。
- **下一步**：复核已完成（`research/2026-12-20/21-t3-server-capabilities.md`）：T3 Code 提供协议 v2 HTTP+WS server、`t3 serve`/后台服务、LAN/Tailscale Serve、`t3 pair` 配对码、`/oauth/token` token exchange（只能收窄 scope）、wsTicket、DPoP 续期；T3 Connect 仅面向官方客户端，无第三方接入契约。已写入 `docs/adr/0010-t3-code-backend-adaptation-direction.md`（Accepted）：保持 loopback 默认，规划显式 HTTPS 远程配对（方案 A），不原生接入 T3 Connect、不做直连后端；只读检测服务状态并给出可复制命令，不代管安装/启动。落地任务：BL-050（双机/Tailscale spike，需用户配合）→ BL-052（远程 MVP）→ BL-051（服务状态引导）→ BL-053（DPoP 可选）。

## D-007 暂不启用外部调度器，继续会话内 `/loop` 自迭代（2026-12-20，用户决定）
- **用户反馈**：询问“调度器是什么意思”，说明“知道了这个就是 /loop 需要设置的预算”，并表示“我觉得没有预算，一直自迭代循环升级优化”。
- **决策**：不注册/不启用 Windows 计划任务 `T3-Codian-AutonomousDev`，不设调度预算上限；继续当前会话的 `/loop` 动态自唤醒（约 3 分钟）自迭代。`scripts/autonomous-dev/` 与 `SCHEDULER.md` 保留，未来用户要求“关掉会话后仍自动跑”时再按三档预算/无预算配置启用。
- **理由**：尊重用户对成本与运行方式的决定；`/loop` 已足以维持连续迭代并保留用户可见进度。

## D-008 部署/回滚脚本强制显式 `-VaultPath`（2026-12-20，迭代 6）
- **决策**：`scripts/deploy-obsidian.ps1`、`scripts/rollback-obsidian.ps1` 删除默认真实 Vault 路径，`[string]$VaultPath = ''` + `IsNullOrWhiteSpace` 守卫（在首个 Vault `Join-Path` 之前），错误消息给出 `<path-to-vault>` 与测试库提醒；不引入 `-AllowRealVault`；不使用 `[IO.Path]::GetFullPath`（`Set-Location` 不更新进程 CWD，会破坏相对路径语义）；添加纯 ASCII 注释帮助与 `-DryRun` 警告；rollback `-BackupDir` 空白按未指定处理。
- **备选（否决）**：保留默认真实路径 + `-AllowRealVault` 二次确认（仍需硬编码个人路径且把“显式路径”这一确认动作复杂化）；`[Parameter(Mandatory)]`（错误消息通用，空白仍通过）；黑名单/`DriveInfo` 识别真实 Vault（不可靠且访问驱动器元数据）。
- **理由**：显式传入 `-VaultPath` 本身就是用户的明确意图；消除公开仓库中的个人路径与默认误写风险，同时保持 PS 5.1/7 与原备份/迁移/回滚语义。

## D-009 贡献表面统一英文 + 如实声明社区上架状态（2026-12-20，迭代 6）
- **决策**：`CONTRIBUTING.md`、`SECURITY.md`、issue 表单与 PR 模板使用英文，并在 CONTRIBUTING/issue 表单中明确欢迎中文 Issue/PR 描述；`AGENTS.md` 与既有中文文档保持中文（CONTRIBUTING 注明其为中文 15 条规范）。README 英中同步：已列入 Obsidian 社区目录（ID `t-three-codian`），Option A 为 Community plugins（推荐），并如实注明目录条目“has not been manually reviewed by Obsidian staff”；不声称已人工审核或官方认可。
- **备选（否决）**：仅英文 README/模板且不欢迎中文（对中文用户不友好）；称“已通过官方审核”（与 registry 事实不符）；保留“尚未上架”（与目录 registry/页面自相矛盾）。
- **理由**：目录页渲染仓库主 README（英文），GitHub 外部贡献者以英文界面为主；同时保留中文用户参与渠道。
## D-010 实机评测脚手架（minimax-m3.1-flash）架构与安全边界（2026-12-20，迭代 7）
- **用户指示**：2026-12-20 用户要求使用 `minimax-m3.1-flash` 做实机验证、搭建评测、验证 KV cache 与工具调用。
- **决策**：新增零依赖 Node 22 评测脚手架 `scripts/eval/t3-eval.mjs`（不进入 Obsidian 包体）：默认 `--provider codex --model minimax-cn/MiniMax-M3.1-Flash`；通过本机回环 T3 的 WebSocket Effect-RPC v2 + HTTP bounded snapshot 驱动（与插件相同协议路径）；`t3 auth session issue` 只申请 `orchestration:read` + `orchestration:operate`（15m，finally revoke）；`os.tmpdir()` 临时项目经 `t3 project add` 注册并在 finally `project remove --force` 清理与验证；场景 `kv-cache`（两轮提示）+ `tool-approval`（`echo T3-CODIAN-TOOL-OK`，allowlist-first 白名单 + `nativeItemRef` 强关联、其余 fail-closed）；报告 schema `t3-codian-eval/v1` 写 `.autonomous-dev/eval/`（gitignored）；真实模型调用只由主协调者/QA 显式执行，实现/审计子 Agent 仅运行 `--dry-run`/`--self-test`。
- **备选（否决）**：仅用 `t3 thread start --wait --json`（无 tokenUsage、无法代答审批）；在 vitest 中导入插件 TS 模块（Node 22 不能直接导入 TS，rpc-backend 依赖 window/obsidian 别名）；把评测接入插件运行时（增加包体与生产风险）。
- **取舍**：以独立脚本换取协议可控与零依赖；重复协议解析（迭代 7 时点 `src/t3/protocol-v2.ts` 不解析 `turnTokenUsage`，脚本直接读 snapshot 字段；**迭代 9 起插件已解析 `turnTokenUsage` 并显示在用量弹层，见 D-012**）；代价是脚本较长（约 3.7k 行）与契约测试维护成本，已用 112 个 Vitest 用例 + 106 条 `--self-test` 锁定安全逻辑。

## D-011 配置类错误横幅「打开设置」的路由与呈现（2026-12-20，迭代 8，BL-004）
- **决策**：在 `sidebar-model.ts` 以纯函数 `isConfigurationErrorMessage`（7 组锚定正则 + 负向优先排除 `不支持 Orchestrator 协议 v2|版本与运行时文件不匹配`）分类真实配置类错误（项目 ID/目录、T3 服务地址/后端模式、远程配对、CLI 路径/.cmd 启动器、远程缺项目 ID）；`StatusBanner.showSettings?` 仅在 true 时输出；`!ready` 错误、`input.error`、`threadError`、`fallback-cli` 原因按渲染/原因消息分类；`blocksVaultSend` 经显式 `blocksVaultNeedsSettings/blocksVaultRetry` 仅对 CLI 重叠 Vault 新会话横幅显示设置并隐藏无效重试；视图在「重试」之后新增 `t3c-banner-settings`「打开设置」按钮（`mod-cta`、`aria-label`/`title`、永不禁用、随横幅复位）；横幅文字改 `--text-normal`、色调仅保留边框。
- **备选（否决）**：对所有 `!ready`/连接错误一律显示设置（会误导协议过旧/服务未启动/网络 TLS 错误，且触碰高风险提示）；按错误类型重构全链路 `ConfigError(field)`（成本高，留作 BL-014/BL-071）；在消息中追加字段指引/改写报错文案（牵动 README 事实表与断言，留作后续深链 BL-071）。
- **取舍**：消息正则分类有维护成本（新增文案需同步规则与测试），但改动最小、可单测、零新依赖；已知残余：`actionError` 保存后清理（BL-072）、live region 语义（BL-070）、字段级深链（BL-071）、真实桌面/读屏/窄栏未实测。

## D-012 用量弹层显示提示缓存命中率、本轮累计与会话累计（2026-12-20，迭代 9，BL-066）
- **决策**：
  - 协议（`src/t3/backend.ts`、`src/t3/protocol-v2.ts`）：`ContextUsageSnapshot` 增可选 `usageBreakdown`（`latestTurn` 为 `turnTokenUsage` 数值 + `usageStatus` + `models`；`session` 为累计值 + `turns`）；仅 `providerTurn` 分支附加；`source` 增 `'contextTransfer'`。`usageStatus`：缺失省略、非空串 trim、`''`/非字符串 → `'unknown'`；仅状态 `unavailable`/`partial`/未知保留为无数值 `latestTurn`，仅状态 `complete`/缺失/`unknown` 丢弃；`session` 仅纳入原始状态缺失或 trim 为 `'complete'` 且有数值的轮次，按显示中的 provider thread 过滤（active 有对应 turn 用 active，否则回退选中 turn 的 `providerThreadId`），之后按非空 `turn.id` 去重（后写覆盖）；不解析 `hasSubagents`（未使用死字段）。`reduceThreadStreamItem` 在 `provider-turn.updated` 缺省 payload 时保留既有 `tokenUsage`/`turnTokenUsage`。
  - UI（`src/ui/sidebar-model.ts`）：顶层保留 `已用`/`输入 X（提示缓存 Y）`/`输出 O（思考 R）`；命中率独立行 `提示缓存命中率 Z%（[最近一次响应 ]C / I 输入 tokens）`（范围词仅 `source === 'providerTurn'`；`input>0` 且 `0≤cached≤input`）；`本轮累计：输入 X（提示缓存 Y[，命中率 Z%]） · 输出 O（思考 R）`（`partial`→`本轮累计（部分上报）：`、未知→`本轮累计（未知状态）：`，均无内联命中率且无可显示数值时省略整行；`unavailable`→恒 `本轮累计：未上报`；reasoning 仅 >0 显示）；`会话累计 N 轮：…`（仅 `turns>0` 且非「1 轮且最新轮状态为 `complete`/缺失、数值与最新轮相同」时显示）。措辞统一「提示缓存」，不写内部 KV cache/费用；仪表 `shortLabel`/`percent` 不变。
  - 文档：README 英中 L184 与 CHANGELOG `[Unreleased]` Added 同步最终文案与边界（缺失状态按完成处理、会话行作用域/去重、无数值不显示行、仪表描述当前上下文窗口快照）；计划追加「最终实现契约」。
- **备选（否决）**：只显示 `providerTurn` 命中率不做整轮/会话累计（价值不足，用户明确要求验证 KV cache 与用量）；在行内拼接原始状态枚举或 ` · 状态 partial`（枚举外泄、中文 UI 不统一）；把数值与状态混在同一行且 `unavailable` 同行显示数字（自相矛盾）；`hasSubagents` 原样暴露（UI 不展示、徒增字段与包体）；在视图层新开用量面板或改环形仪表（改动大、仪表语义为上下文窗口而非用量累计）。
- **取舍**：`session` 仅统计 `turnTokenUsage`（main_agent 聚合，不含子 agent；旧服务端无该字段时自然省略）；`usageScope`/`localCommand` 过滤与 `toFixed(2)` 半值舍入留 BL-073；包体 +3,374 B，余量 6,795 B（2.30%）需 BL-013 预警；真实桌面弹层窄栏换行/主题/读屏未实测（验证缺口）。

## D-013 插入笔记前的中和策略：共享内核 + 插入专属规则 + 代码模式（2026-12-21，迭代 10，BL-007 / SEC-1）
- **决策**：
  - 写入路径必须过净化：整条回复与历史回复两条插入路径在 `editor.replaceRange` **之前**调用新增 API
    `sanitizeMarkdownForInsertion(raw): { text, neutralizedCount, inertFallback }`；渲染路径与写入路径共用同一净化内核
    `sanitizeCore(raw, insertion, state)`，避免两套规则漂移。
  - 插入专属规则（仅写入路径启用，渲染输出不变）：`<%`→`&lt;%`、行内代码以 `$=`/`=` 开头则在首字符前加 `\`、
    正文 `%%`→`% %`、危险数学命令（`\href`/`\url`/`\require`/`\includegraphics`/`\html*`/`\style`/`\class`/`\cssId`）
    →`(blocked math)`、首行 `---`→`\---`、未闭合围栏自动补闭合、>40,000 字符**拒绝写入**（`inertFallback:true`，
    `text:''`，绝不返回原文）。
  - 中和的资产：Vault 嵌入、远程图片、原始 HTML、不安全链接协议与引用定义、非被动代码围栏、Templater 标签、
    Dataview 行内 JS、危险数学命令、隐藏注释。Obsidian 官方会净化笔记中的 HTML，但**不会**净化嵌入、远程图片、
    Dataview 行内 JS 与 Templater 标签——后者才是中和的重点。
  - **围栏内容区分「代码模式」**：容器围栏（含列表/引用/任务/脚注前缀）与 ≥4 空格/Tab 的深缩进围栏，其内容按代码
    规则处理——只转义真正会激活的标签（script/iframe/object/embed/img/audio/video/source/picture/style/link/meta/
    base/form/svg/math/applet/frameset/noscript/marquee/template）、不折叠 `%%`；嵌入/图片/不安全链接照常中和。
  - 顶层被动围栏（0–3 空格缩进）内容保持原样：CommonMark 中它确实是代码块、内容惰性。
  - 用户反馈：中性化发生时 Notice 报告处数；超长拒绝写入时提示复制后分段插入；撤销（Ctrl/Cmd+Z）语义不变。
- **备选（否决）**：
  - 只在渲染层净化（竞品做法，报告 84）：对已落盘的笔记无效，不解决 BL-007 的原始缺口。
  - 对所有围栏内容（含顶层）一律中和：会把代码块里的 Markdown 图片（`![logo](url)`）改写，常见于 HTML/JSX/
    Markdown 样例，保真损失大于收益。
  - 用通用 `<`→`&lt;` 转义处理围栏内容：会把代码里的 `<` 全部改写（`i<j`→`i&lt;j`、`Array<string>`→`Array&lt;string>`），
    即本轮自身引入后又修掉的保真回归（报告 95 F1）。
  - 把深缩进（≥4 空格/Tab）当真围栏：CommonMark 规定围栏最多缩进 3 空格，深缩进是缩进代码块——不中和即绕过
    （报告 95 F2）。
  - 只做「检测并提示」而不中和：用户可能忽略提示，且提示无法替代写入前的实际处理。
  - 把 `t3c-edit` 提案、剪贴板复制出口一并纳入本轮：改动面与风险显著扩大，拆为 BL-076/BL-077。
- **取舍与已知残留**：
  - 安全协议的引用定义保留（图片用法已阻断，URL 仍可点击，非自动加载）；容器围栏内的 Markdown 图片仍被改写
    （远程图片隐私资产的既定取舍）。
  - **P1 残留（BL-075）**：插入位置处于用户自己未闭合的围栏内或段落续行位置时，顶层围栏的惰性可能不成立；
    本轮按计划 §4 不扩张范围，登记为后续项。
  - 包体 +3,490 B，余量 3,305 B（1.12%），已越过 95% 警戒线 → BL-013（软阈值 + metafile）升为最紧迫。
  - 未做真实 Obsidian 渲染器实测（Dataview/Templater/MathJax/嵌套围栏/CRLF）→ BL-079。
  - 独立审查缺口：Wave C 8 个子 Agent 因 OpenCode Go 周用量上限（429）中断，仅 release-check 给 GO；
    由协调者以 44 条探针 + 9 个变异体做替代性独立验证（报告 95），自审偏差风险如实记录。
