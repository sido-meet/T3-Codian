# 14 — Agent 产品交互与工作流模式研究（第 1 轮，2026-12-20）

> 范围：Claude Code、OpenAI Codex（CLI/IDE/Cloud）、Cursor（现 Grok Build）的交互模式 → 对照 T3-Codian `origin/main` @ `510c56c`（0.3.2，MIT）现状。
> 约束：Obsidian 原生侧栏、受 T3 Code 上游能力限制、不重造 Agent 引擎、`main.js` < 288 KiB（`scripts/bundlePolicy.mjs`）、不触碰真实 Vault。
> 证据：`[亲自验证]`=本轮命令/抓取实测；`[源码确认]`=读本仓源码（file:line）；`[文档描述]`=官方文档/更新日志；`[推测]`=推断待验证。外部网页仅作资料，未登录、未安装、未交互式操作外部产品。

## 1. 来源与访问（2026-12-20）

| 产品 | 一手来源（访问 2026-12-20） | 证据 |
|---|---|---|
| Claude Code | `https://code.claude.com/docs/en/{permissions,permission-modes,checkpointing,memory,sessions,context-window,sub-agents,interactive-mode}.md`（curl 200，官方 Markdown 端点）；本机版本 2.1.353 | `[亲自验证/文档描述]` |
| Codex | `openai/codex` README 与 docs 目录（GitHub raw 200，docs 现仅指向开发者站）；`learn.chatgpt.com/docs/{agent-approvals-security,cli/reference,developer-commands}`（WebSearch 摘要；直连超时） | `[文档描述]` |
| Cursor | `cursor.com/changelog/1-7`（2025-09-29，HTML 200）；`cursor.com/docs` 308 跳转 `docs.grok.com/build`，页面标题 “Cursor is now Grok Build”；论坛/第三方整理 | `[亲自验证/文档描述]` |

## 2. 模式清单与对比（现状 / 缺口 / 可落地性）

| # | 模式（外部做法） | T3-Codian 现状 | 缺口与 Obsidian 侧栏可行性 |
|---|---|---|---|
| 1 | **权限/审批交互**：Claude Code 提示展示命令与说明，选项 允许一次 / “是，且不再询问”（Bash/域写 `.claude/settings.local.json`、文件编辑仅会话内）/ 切换 auto / 拒绝；允许或拒绝均可按 Tab 附评语，拒绝评语作为原因回传；`/permissions` 管理 allow/ask/deny，优先级 deny > ask > allow；规则由运行时强制而非模型。Codex 用 approval policy + sandbox 组合（on-request/workspace-write 等），审批可路由给 reviewer agent（auto-review），`/approve-for-me`。Cursor/Grok Build 用 allowlist + 沙箱终端，非白名单命令先在沙箱执行，失败时提示“沙箱外重试” `[文档描述]` | 审批卡已展示标题、工具、操作、风险、工作区、命令/detail、命令缺失提示；按钮 允许一次 / 本会话允许 / 拒绝；仅 `decline` 且 `supportsFeedback` 时可填拒绝原因。`[源码确认]` `src/ui/ObsidianT3CodeView.ts:4284-4355`、`src/t3/rpc-backend.ts:1116-1131`、`src/t3/protocol-v2.ts:558,619-685`。RPC 已解析 `answers` 字段但 UI 未使用 `src/t3/backend.ts:233` `[源码确认]` | 缺：允许时附说明、跨会话按范围允许规则、审批历史/审计、结构化问题（Claude Code AskUserQuestion 式）回答 UI。上游 `runtime-request.respond` 仅验证了 `accept/acceptForSession/decline`+拒绝 feedback，且 T3 才是权限执行者；本地不能伪造规则生效。可做：风险增强（识别触及 Vault 路径、`rm`/`git reset --hard` 等高危命令并醒目标注）、审批等待的面板标题/徽标提示、本会话审批记录只读列表（低风险）。跨会话规则需 T3 上游支持 `[推测]` |
| 2 | **计划模式/任务进度**：Claude Code `plan` 模式只读探索，Shift+Tab/`/plan` 切换，计划完成后三选一（自动模式/逐项审批/继续规划），`Ctrl+G` 外编计划，计划可存盘并在压缩后重载；已有观察到的待办清单（`Ctrl+T` 任务清单、`/tasks`）。Codex `/plan`（v0.94 起默认开启）、`update_plan` 工具（v0.152 opt-in）、`/goal` 跨轮持久目标。Cursor Plan Mode（1.7）+ 交互式 todos（1.7.14）`[文档描述]` | `T3Backend.setInteractionMode('default'\|'plan')` 已实现并派发 `thread.interaction-mode.set`；协议解析 `interactionMode`。`[源码确认]` `src/t3/backend.ts:252`、`src/t3/backend-manager.ts:423-425`、`src/t3/rpc-backend.ts:1097-1105`、`src/t3/protocol-v2.ts:253`。但全仓 UI 未找到任何调用或模式指示 `[源码确认]`（grep 无命中于 `ObsidianT3CodeView.ts`） | 缺口明确：已有后端能力未接入 UI。可在输入区加 Plan 模式切换与状态徽标，接收计划文本/审批请求时给出“批准并开始/继续规划”卡；Turn 进度目前仅显示最后 8 个 turn item 药丸（`ObsidianT3CodeView.ts:4241-4281` `[源码确认]`），无结构化 todo 提取。需实测 T3 服务端是否真正接受该命令及计划消息形态 `[推测]`；成本低、贴合“用户掌控写入” |
| 3 | **工具调用与思考过程**：Claude Code `Ctrl+O` 展开 transcript 查看工具细节/时间戳，折叠 MCP 调用；`Esc` 中断保留已完成工作；队列消息。Codex `/diff` 审阅工作树改动。Cursor 对话内展示命令/终端共享 `[文档描述]` | 工具调用/思考块渲染为可折叠药丸，标题=`title · status`，展开显示 detail(命令/输入 JSON) 与 body(输出/文本，4000 字符截断)；仅显示最近 8 条非消息 item；compaction 被过滤。`[源码确认]` `ObsidianT3CodeView.ts:4241-4281`、`src/t3/protocol-v2.ts:440-528`、`src/t3/backend.ts:149-151` | 缺：完整 transcript 视图/搜索、工具调用耗时与结果状态汇总、并行工具分组、子 Agent 区分。Obsidian 侧栏可加“本回合全部步骤”展开与按类型筛选（纯本地）；不需要新引擎能力；成本低-中。另注意思考文本若未由 T3 投影为 turn item 则无法显示（协议已支持 `reasoningOutputTokens` 但非文本）`[推测]` |
| 4 | **会话恢复与历史检索**：Claude Code 会话持续落盘 JSONL，`claude --continue/--resume [id|name|path]`、`/resume`、会话选择器、`/branch` 分叉、恢复时还原模型/权限模式/活跃目标/压缩摘要，后台未完成任务显式标注未完成；`/export`、脚本读取 `transcript_path`。Codex `codex resume --last/--all`、`codex fork`（分页历史、临时 fork）、archive/delete/unarchive。Cursor checkpoint 对话时间线回看 `[文档描述]` | 已有多标签、按时间分组/关键词筛选、会话历史 popover、命令面板“搜索会话历史”、旧 settled 会话分页（`backend-manager.ts:252`）、历史回复搜索并插入笔记（`ui/history-replies.ts`、`main.ts:168-177`）、按会话草稿暂存、重载恢复（`ui/session-snapshot.ts`，不存正文/凭据）。`[源码确认]` `README.md:36,123-128,152-158`；`main.ts:163-178` | 缺：会话命名/重命名、分支（fork）会话、归档/删除、导出 Markdown/JSON、恢复时显式说明未完成任务；且跨项目搜索仅覆盖当前项目 `[推测]`。在 T3 上游无 fork 命令时，本地可做“从某条回复开新会话并注入摘要”（作为上下文文本），导出为 Markdown 笔记则纯本地、对知识库有价值；成本中 |
| 5 | **上下文压缩/长会话管理**：Claude Code `/compact [instructions]`、自动压缩、`/context` 展示占用、rewind 菜单“从此处总结/总结到此处”、压缩后重载 CLAUDE.md/规则/计划/最近 5 个文件路径/运行中的后台任务。Codex `/compact`。AnythingLLM 85% 阈值触发摘要 `[文档描述]` | 已从 `providerThread.contextUsage`、compaction turnItem `afterTokenCount`、用量字段提取占用（`protocol-v2.ts:377-416` `[源码确认]`）；顶栏显示百分比，点开显示输入/输出/缓存/思考 tokens（`sidebar-model.ts:176-203`）。但 compaction 项在消息流被过滤（`ObsidianT3CodeView.ts:4243`），无阈值提醒、无手动压缩命令、无交接总结 `[源码确认]` | 缺：压缩事件可见（“较早消息已压缩”分隔）、80%/90% 压力提示与“建议新会话/总结交接”引导、交接摘要写入新会话或笔记（复用现有 knowledge-work skills）。手动触发 `/compact` 需 T3 协议提供 command；本轮未发现 `thread.compact` 类命令 `[源码确认]` 故属上游未知。前两项纯本地、低成本、高确定性 |
| 6 | **Diff 审阅与 checkpoints/撤销**：Claude Code 每轮自动 checkpoint 文件快照（保留最近 100 个，随会话保存、约 30 天清理）；`/rewind`/`/undo` 或 Esc Esc 提供“恢复代码与对话/仅对话/仅代码/从此处总结”，VS Code 面板有 Rewind/Fork 按钮；限制：仅覆盖文件工具编辑，不覆盖纯 Bash 改动，不替代 git。Codex `/diff`、`/review`。Cursor 消息悬停 Restore Checkpoint，仅回滚 Agent 编辑工具改的文件、不回滚聊天，后台/云 Agent 不提供 `[文档描述]` | 已有 `t3c-edit` 提案协议：replace-selection / insert-section / update-properties / create-note（可选 linkFrom），Diff 预览 + 逐提案审批 + revision 校验 + 路径逃逸中止 + 审计日志（只记 ID/路径/操作/时间/结果/可撤销，不存正文）。但仅 `replace-selection` 标记可撤销（靠 Obsidian 编辑器 Ctrl+Z），其余三类无回滚入口。`[源码确认]` `src/editing/proposals.ts:1-10`、`src/editing/apply.ts:73-188`、`ObsidianT3CodeView.ts:4757-4830`、`main.ts:18-45` | 缺：insert-section / update-properties / create-note 的撤销、按回合/会话 checkpoint 回滚；T3 Agent 直接改文件时插件无拦截权（只能依赖上游/用户 git/文件恢复）。可行：为已应用提案保存最小逆向补丁（仅内存或短期本地文件、不写 `data.json` 正文），在审计弹窗提供“撤销此提案/撤销本回合”，应用前再次做 revision 校验；风险中等（陈旧覆盖），需明确只覆盖 t3c-edit 路径。跨文件 checkpoint 不现实 `[推测]` |
| 7 | **记忆与项目规则**：Claude Code `CLAUDE.md` 多层级（用户/项目/子目录按需）、`@import`、`.claude/rules/`（支持 `paths:` 路径规则）、`AGENTS.md` 兼容、auto memory `MEMORY.md`、`/memory` 查看编辑；压缩后根规则与 auto memory 重新加载。Codex `AGENTS.md` 链路与 `/init` 生成脚手架。Cursor `.cursor/rules/*.mdc`（`alwaysApply`）、Team rules、memories `[文档描述]` | 仓库内无任何 CLAUDE.md/AGENTS.md/rules/memory 处理代码（grep 无命中 `[源码确认]`）；仅能力弹层只读展示 T3 provider 的 Skills 与 Slash commands 列表（`ObsidianT3CodeView.ts:1748-1766`）及三份知识工作 Skill 安装为 T3 `SKILL.md`（`src/skills/install.ts`、`knowledge-work.ts`）`[源码确认]` | T3 provider 很可能自行读取工作区规则（取决于 ACP agent），但插件未展示/管理，用户看不到本次用了哪些规则 `[推测]`。可做只读“项目规则与技能”面板（列出工作区顶层 `CLAUDE.md`/`AGENTS.md`/`.claude/rules`/T3 skills），但读取项目目录会扩大 README 声明的文件访问范围并需更新隐私说明；auto memory 写入不得静默落 Vault。优先级中 |
| 8 | **多 Agent/子任务可视化**：Claude Code 子 Agent 独立上下文只返回摘要，footer 子 Agent 面板、`/agents`、`/tasks`、agent view/agent teams、跨会话消息、后台任务与 `Ctrl+X Ctrl+K` 停止；VS Code 扩展等。Codex `/side` 侧聊、agents/queue。Cursor 多 Agent 窗口/云 Agent/菜单栏监控 `[文档描述]` | 多标签页各自独立会话、徽标（运行/待审批/未读，`ObsidianT3CodeView.ts:4411-4418`）；CLI JSON 解析 `parentThreadId`（`src/t3/cli.ts:100,127`）但 RPC protocol-v2 未解析父子/子 Agent 字段，UI 无树形或子任务列表 `[源码确认]` | 缺：子 Agent/子线程层级、并行任务总览、从主会话跳分子会话。RPC 投影是否暴露 `parentThreadId`/子代理事件未验证 `[推测]`；若上游提供，可用现有会话列表按父子缩进+徽标展示（纯 UI、成本低-中）；当前先验证上游，暂不作为实现任务 |
| 9 | **错误恢复与断线处理**：Claude Code Esc 中断保留已完成、后台任务恢复时标注未完成、`--resume` 保持权限模式与压缩状态。Codex 审批失败/沙箱失败可“沙箱外重试” `[文档描述]` | 较完整：RPC 优先+CLI 降级、回环发现、断线 `afterSequence` 增量/`snapshot-required` 快照、幂等 `commandId`/`messageId`、不确定写入 `UncertainWriteError` 禁止 CLI 重放并可核对后重试、重载恢复草稿与标签、Vault 重叠权限拦截。`[源码确认]` `src/t3/backend-manager.ts:288-400`、`src/t3/store.ts:34`、`src/t3/protocol-v2.ts:831-865`、`ObsidianT3CodeView.ts:2992-3030` | 缺：连接失败可复制的脱敏诊断摘要（服务地址/版本/协议/最近错误）、审批请求在断线重连后的状态对账提示、失败工具项的“重试本步”引导。已有基础好，增量收益中等偏低；注意不能扩大敏感信息输出 |
| 10 | **Slash commands 与快捷操作**：Claude Code `/` 命令与 Skills 统一（`/compact`、`/resume`、`/plan`、`/rewind`、`/permissions`、`/memory`、`/export`、`/context` 等），`!` shell 模式、草稿暂存 `Ctrl+S`、消息队列、外部编辑器编辑 prompt。Codex `/plan /diff /review /compact /init /new`。Cursor deeplink 分享 prompt、`Shift+Tab` 切模式 `[文档描述]` | 仅能力弹层展示 T3 暴露的 slashCommands/skills 名称与描述（`ObsidianT3CodeView.ts:1748-1766`）；输入框无 `/` 补全或命令插入，用户需手输且不知道是否被 T3 处理；Obsidian 命令面板已有打开面板/搜索历史/插入历史回复/查看审计 4 个命令（`main.ts:163-178`）`[源码确认]` | 缺：输入框 `/` 弹出 T3 暴露的 commands/skills 列表（仅插入文本，不重造执行/不做本地引擎），以及“/”后的可发现性；需确认 T3 是否把 `/xxx` 文本转交 provider（`ObsidianT3CodeView.ts` 直接发送草稿）`[推测]`。依赖现有协议字段，成本低，包体增量极小 |

## 3. 最有价值的 5 个模式

1. **把已实现的 plan 能力接到 UI（模式 2）**：后端命令与字段都在（`setInteractionMode`、`interactionMode`），唯一缺口是 UI 入口与计划呈现。最小版本：输入区模式切换 + 当前会话 plan/default 徽标 + 规划消息旁的“批准开始/继续规划”提示。直接强化“用户掌控写入”定位，零上游改造风险（需实测 T3 接受命令）。`[源码确认/推测]`
2. **审批卡的风险知情与等待可见性（模式 1）**：Claude Code/Codex 的价值在“先看懂再批准”（命令、说明、范围、风险、评语回传）。T3-Codian 已有命令/操作/风险/工作区与拒绝原因，下一步用确定性规则补充危险命令/Vault 路径/外泄风险标注，并让待审批在标签与视窗上显著可见；跨会话规则编辑器与“允许附说明”应先验证上游协议能力，不本地伪造。`[文档描述/源码确认]`
3. **上下文压力与压缩可见（模式 5）**：已有用量百分比与 tokens 细节，但压缩事件被隐藏、无压力阈值、无交接路径。低成本补齐：压缩分隔标记、≥80% 非侵入提醒、一键“总结并开新会话/插入交接笔记”（复用知识工作 Skill 与现有上下文注入），让长会话可续、可读、可迁移到笔记。`[源码确认]`
4. **`t3c-edit` 提案的全类型撤销（模式 6）**：Claude Code Rewind、Cursor Restore Checkpoint 的共同点是给用户“反悔权”。插件只对 replace-selection 有 Obsidian 撤销，其余写入是单向的；为已应用提案记录最小逆操作并带 revision 校验的撤销（单条/本回合），是知识库安全定位下最直接的信任改进。`[源码确认/文档描述]`
5. **Composer 的 `/` 命令与技能可发现性（模式 10）**：T3 provider 已暴露 `slashCommands` 与 `skills`，但只在能力弹层只读列出。在输入框做 `/` 补全并插入文本（不重造路由/执行），让用户发现已有 Provider 能力，成本低、无新依赖、符合包体约束。`[源码确认]`

## 4. 建议 BACKLOG 任务（7 项评分 1–5；Priority = 价值×影响×证据×契合 / (开发+维护+风险)）

| 任务 | 价值 | 影响 | 证据 | 契合 | 开发 | 维护 | 风险 | Priority | 验收线索 |
|---|---|---|---|---|---|---|---|---|---|
| B1 Plan 模式入口与计划审阅卡（复用 `setInteractionMode`） | 5 | 4 | 4 | 5 | 2 | 1 | 1 | **100.0** | 先实测本机 T3 接受 `thread.interaction-mode.set`；UI 明确当前模式，切换失败不假成功；计划文本/批准入口可键盘操作；带单测与隔离库验证 |
| B2 上下文压缩事件可见 + 压力阈值 + 交接总结 | 4 | 4 | 5 | 5 | 2 | 2 | 1 | **80.0** | compaction 项渲染为分隔标记；≥80% 提醒可关闭；交接摘要不自动写入 Vault（仅插入/新会话草稿，显式确认）；保留现有用量格式化测试 |
| B3 Composer `/` 命令与技能补全（只插入文本） | 4 | 4 | 5 | 5 | 2 | 2 | 1 | **80.0** | 数据仅来自 provider 暴露的 `slashCommands`/`skills`；无暴露时明确空态；不新增依赖，bundle 校验通过；键盘可达 |
| B4 审批风险知情增强（危险命令/Vault 路径/等待可见） | 4 | 4 | 4 | 5 | 2 | 2 | 2 | **53.3** | 确定性规则集+单测（`rm -rf`、`git reset --hard`、写 Vault 路径等），不误报为已阻止；审批卡保持脱敏；不声称替代 T3 权限 |
| B5 `t3c-edit` 全类型撤销（单条/本回合，revision 校验） | 4 | 4 | 5 | 5 | 3 | 2 | 3 | **50.0** | 不把正文写入 `data.json`；无正文/凭据落盘；revision 变化拒绝并提示；审计记录撤销结果；覆盖 create-note/insert-section/update-properties |
| B6 连接诊断摘要（脱敏、可复制） | 3 | 3 | 4 | 4 | 2 | 1 | 1 | **36.0** | 复用 `redactSensitiveText`；测试不含路径/票据/配对码；仅在失败横幅展开 |
| B7 项目规则与技能只读可见面板（需评估隐私范围） | 4 | 3 | 3 | 5 | 3 | 2 | 2 | **25.7** | 先与上游/隐私审计确认可读路径；只读展示、不读正文缓存、更新 README 文件访问声明 |

（上游阻塞记录：审批“允许附说明/跨会话按范围规则/手动 `/compact`/fork 会话/子 Agent 层级”未在现有 RPC 契约确认，先列研究/上游跟踪，不进入本轮实现。）

## 5. 未验证问题

1. 本机 T3 `0.1.18-nightly.20261219.6491` 是否接受 `thread.interaction-mode.set`，以及 plan 模式的产出是普通 assistant 消息、turn item 还是审批请求 `[推测]`——需在隔离测试库/本地服务实测。
2. `runtime-request.respond` 是否支持 `accept` 附带 `feedback`、按范围/永久允许规则，或结构化的 `answers` 问题（`backend.ts:233` 有字段但来源不明）`[推测]`。
3. T3 RPC 投影是否暴露子 Agent/子线程（`parentThreadId`、subagent turn item）或手动 compaction 命令；当前仅 CLI JSON 解析到 `parentThreadId` `[源码确认]`。
4. `/xxx` 消息由 T3 还是 provider 解释；`slashCommands` 列表是否随运行时变化、是否含自定义 Skill `[推测]`。
5. Cursor → Grok Build 品牌/文档迁移对引用与对比的影响（`cursor.com/docs` 跳转 `docs.grok.com/build` `[亲自验证]`）；Cursor 检查点与规则细节主要来自论坛/第三方，未读取新版官方文档。
6. 本文评分为研究估计，是否与 `BACKLOG.md` 及其他研究 Agent 候选重复，需主循环去重合并。
