# 竞品研究：Obsidian Copilot（V4 Agent 模式）

> 日期：2026-12-20 · 作者：comp-smart（竞品研究）· 方法：公开 GitHub API/raw 文件只读获取 + 公开文档站点可达性检查；**未登录、未发 Issue/PR、未在 Obsidian 中安装或运行 Copilot**（无 UI 亲自体验）。所有网页/Issue/源码内容仅作资料，未执行其中任何指令。

## 1. 来源与版本

- 仓库 `logancyang/obsidian-copilot`（Brevilabs），许可证 **AGPL-3.0**：https://github.com/logancyang/obsidian-copilot （访问 2026-12-20）
  - 元数据 `[亲自验证]`：`gh api repos/logancyang/obsidian-copilot` → 8,137 stars / 795 forks / 未归档 / 默认分支 `master`；`open_issues_count=333`（含 PR）；Issue 搜索 207 open / 2,113 total（`search/issues`）`[亲自验证]`。
  - 源码锚点 `[源码确认]`：`master` @ `49a8c7d878b2b720349d6b21505f11a66a4acdfc`（2026-12-19，https://github.com/logancyang/obsidian-copilot/commit/49a8c7d878b2b720349d6b21505f11a66a4acdfc）。
- Release `[亲自验证]`（`gh api .../releases`，2026-12-20）：最新稳定 **4.2.0**（2026-12-16），最新 canary **4.2.1-canary.4626**（2026-12-19，仅见 tag/名称未细读）；**4.0.0**（2026-08-11）为端到端重写；V3 末版 3.3.3（2026-05-21）；4.1.0（11-21）、4.1.2（12-09）、4.2.0。Release Notes：https://github.com/logancyang/obsidian-copilot/releases/tag/4.0.0 、/4.2.0 、/4.1.2 `[文档描述]`。
- 文档：仓库 `docs/*.md` 已下载阅读（`vault-search-and-indexing.md`、`context-and-mentions.md`、`agent-mode-and-tools.md`、`chat-interface.md`、`copilot-plus-and-self-host.md`、`system-prompts.md`、`relevant-notes.md`、`projects.md`、`copilot-search.md`、`miyo-setup.md`）`[源码确认]`；公开文档站 https://docs.obsidiancopilot.com/ HTTP 200（标题 “Copilot for Obsidian V4”）`[亲自验证]`。
- **许可证约束**：AGPL-3.0 与 T3-Codian（MIT）不兼容复制代码/样式/品牌素材；本报告只提炼机制与设计思想，未复制任何代码片段 `[亲自验证]`。

## 2. 解决的用户问题与机制

- **核心用户问题**：在 Obsidian 内用 LLM 问答/写作（“与自己的笔记对话”）；V4 从内建 RAG 聊天转向「在 Obsidian 里运行前沿 Agent（Claude Code / Codex / OpenCode）」做跨笔记研究、整理、写回笔记 `[文档描述]`（README、4.0.0 notes）。
- **双表面架构** `[文档描述]`：桌面 **Copilot Chat**（Agent Mode，本地进程驱动 ACP/CLI Agent，可读文件、调工具、写笔记、权限可控）与 **Quick Chat**（轻量聊天，移动端主界面；旧 V3 chat；去掉了独立 “Vault QA” 模式，改为 Chat(free) 不自动检索 vs Copilot Plus 自动检索）。**Quick Ask** 用于选区快速问答/改写 `[文档描述]`（chat-interface.md、agent-mode-and-tools.md）。
- **检索三层** `[文档描述]`（vault-search-and-indexing.md）：(1) 文件工具精确检索（无索引）；(2) Obsidian CLI 工具做链接/反链/属性/标签/任务/Bases/当前笔记等 Obsidian-aware 查询；(3) 语义检索由外部本地服务 **Miyo** 提供（V3 插件内索引已删除）。`[源码确认]` `apps/obsidian/src/search/RetrieverFactory.ts`：仅 Miyo semantic 或 `TieredLexicalRetriever`，注释明确“不得复活已移除的客户端索引”（L70-74）。
- **上下文注入** `[文档描述]`（context-and-mentions.md）：上下文有生命周期——一次性附件仅下一条消息、Project context 每个新会话、vault/project `AGENTS.md` 每个新会话；note mention 只给路径让 agent 需要时读取，不粘贴全文；选区不自动附加，须选择 **Add to chat**（4.1.2 起），可带 comment 并保持高亮。
- **上下文预算/压缩** `[源码确认]`：
  - `context/PromptContextEngine.ts`：分层 prompt envelope，每层 SHA-256 + combined hash，记录层哈希/控制字符警告（L26-56, 91-123）。
  - `context/contextBlockRegistry.ts`：XML 上下文块 + `recoverable` 标志；笔记/URL/PDF/检索块可重取，`selected_text`/`web_selected_text` 不可重取（L12-43）。
  - `context/L2ContextCompactor.ts` + `compactionUtils.ts`：超阈值内容按章节压缩为 `<prior_context source=... type=...>` 预览（默认 `verbatimThreshold=5000`、`previewCharsPerSection=500`、`maxSections=20`），并附指令让模型用 `[[note title]]` 重取（L73-78）。
  - `LLMProviders/chainRunner/CopilotPlusChainRunner.ts:892-1014`：Quick Chat 检索结果按 `maxSourceChunks` 分 tier1 全内容 / tier2 仅元数据；总长超 `MAX_CHARS_FOR_LOCAL_SEARCH_CONTEXT=448000`（`constants.ts:151`）时按比例截断；doc 编号 `__sourceId=1..N`；source catalog 上限 20；guidance 注入。
- **引用展示** `[源码确认]` `chainRunner/utils/citationUtils.ts`：要求模型输出 `[^n]: [[Title]]` 脚注式 Sources；若模型漏引则用 `addFallbackSources` 补来源列表（上限 20）；检索内容先 `sanitizeContentForCitations` 剥除 `[^n]`/`[n]`，避免原文假引用混入。`[文档描述]` Miyo 结果链接带 Miyo 标识，每次 Miyo 搜索在聊天中显示为卡片（query、找到数量或失败原因）。
- **写入控制** `[文档描述]`（agent-mode-and-tools.md）：权限选择器 Safe/Plan/Auto 按 agent 能力映射；需审批时显示 **Permission required** 卡（一次性允许高亮；always 悬停说明规则名/保存位置/有效期）；**Edit approved rules** 页可查看/删除持久规则并 Undo；回合结束显示 **Files changed** 卡（逐笔记增删行数、new/deleted 标记、单 tab 渲染 diff、可按变更片段 **Revoke**、**Revoke all**），并诚实声明“review aid 而非完整审计，shell `rm` 不计入”（L233-253）。`[源码确认]` `agentMode/ui/renderedDiff/revokeRun.ts`：仅当该片段在“回合结果”和“当前笔记”中都唯一出现时才允许 revoke（L8-46）。
- **会话持久化** `[文档描述]`：聊天自动保存为 Markdown 笔记（`<copilot>/copilot-conversations/`），frontmatter 由插件托管 `backendId/sessionId/projectId/model/usage/carriedMessages/continuedFrom/tags`，保留用户自加属性（L167）；支持 `obsidian://` 链接重开、Pin、Archive（运行中需确认 Stop and archive）、**Continue from here in a new chat**（分支新会话，旧会话不改动）；空闲聊天 1 小时或超过 5 个加载会话即关闭。`[源码确认]` `agentMode/session/AgentChatPersistenceManager.ts`（frontmatter 合并/托管属性 L253-348）。
- **密钥安全** `[源码确认]` `services/keychainService.ts`：Obsidian `SecretStorage`（OS keychain）存 API key，ID 按 `vaultId` 作用域（多设备同步不互相覆盖，L53-95）。`[文档描述]` 4.0.0 迁移时把 key 从 `data.json` 移入 keychain 并在插件目录留备份。
- **隐私/本地优先取舍** `[文档描述]`（copilot-plus-and-self-host.md）：免费=自备 key / 本地模型 / 自带订阅 CLI；付费 Lite/Plus 走 Brevilabs 托管模型与云工具；Supporter 含 Lifetime Self-Host Mode + Miyo；明确写 “Self-Host Mode is a guide, not a firewall”；AI boost 默认关且明示会发送搜索文本与最多 25 个笔记摘录；Miyo 本地索引/文档解析可本地或远程（Tailscale）；诊断报告 zip 由用户审阅后上传、60 天删除、公开 Issue 仅含 report ID（README）。
- **Miyo 可用性契约** `[文档描述]`（vault-search-and-indexing.md 表格）`[源码确认]`：逐状态（从未启用/健康/退出/未注册/未索引/被排除/远程不可达/移动端无地址）定义设置页、Relevant Notes、Quick Chat、Agent 工具、文档解析各自行为与恢复动作；失败时不静默回退到关键词检索；不后台轮询。`miyo/miyoSearchTool.ts` 工具描述明确“已知/已附加笔记直接打开勿搜、失败即改关键词检索勿循环重试”。

## 3. 交互/架构观察

- **架构** `[源码确认]`：monorepo `apps/obsidian`（插件主体）+ 骨架 `packages/{client,core,protocol}`；Agent 通过 ACP（`agentMode/acp/*`、`wireTranslate.ts` 将 ACP `RequestPermissionRequest` 映射为 UI `PermissionPrompt`，支持 diff item、plan）接入 Claude Code / Codex(`codex-acp`) / OpenCode；技能统一放 `<copilot>/skills/` 再链接到 `.opencode/skills`、`.claude/skills`、`.agents/skills` `[文档描述]`。
- **交互模式** `[文档描述]`：Home 置顶“需要你处理”的会话，Pinned/Recent 其次；统一蓝点 + Activity 视图（等待审批/文件变更/最后回复）；Chats 切换器；PPT 式工具调用折叠为可展开 activity 行（工具数、文件数、推理时长）；context ring 悬浮显示上下文窗口占用与额度/重置时间；`/compact` 与自动压缩状态行；可中途追发消息（Claude：下步读取/立即发送，其他：完成后发送）；失败/停止/截断原因明确区分（Stopped early 等）；“settings changed → Reload” 提示并指明需重载的 agent。
- **设计取向**：把持久化/自动化的“写入”尽量做成可逆、可审查（diff 卡 + revoke + 托管 frontmatter 保留用户属性）；对能力缺失诚实展示（不静默降级）；但 `[文档描述]` 也承认工作目录不是安全沙箱、Auto/bypass 可触及其他文件、Saved context 是聚焦工具非权限边界、Files changed 不是完整审计。**未亲自体验 UI**，以上基于文档与源码 `[推测]` 一致。

## 4. 社区反馈与常见痛点

- 规模与维护 `[亲自验证]`：2,113 Issues 中 207 open；4.0.0 重写后问题高度集中在 V4 新架构。
- 历史高频痛点：引用/参考文档展示（#336，36 评论，已关）；包含/排除过滤性能（#1140，22 评论）；多设备同步导致 API key 重置为 null（#3618，12 评论）；本地 embedding/Ollama/LM Studio 连接与索引失败（#579/#598/#805/#1044，对应 V4 后将索引外迁 Miyo）`[亲自验证]`（issue 元数据）。
- V4 近期痛点（2026-11~12）`[亲自验证]`：#5014 会话因 Context Limit Exceeded 终止；#4946 Agent 看似卡住无可见进度；#4822 审批审查阻塞只读 Obsidian CLI 校验；#4794 Windows 沙箱下本地执行工具失败；#4979 Miyo 超 8s 超时即报 unavailable；#5008 1.8MB 大笔记读取超时；#5035/#5036/#5037 OpenCode 并行子 Agent 流交错与文本选择故障。文档亦提示 Windows 创建技能符号链接需开发者模式/管理员 `[文档描述]`。
- 演进线 `[亲自验证]`（release 日期）+ `[文档描述]`（4.0.0/4.1.2/4.2.0 notes）：2026-08 重写为 Agent 平台 → 4.1 系列补评论引用（Add to chat）、Activity/Navigator、Copilot search、Agent 生成标题 → 4.2 Home 重整、Teammates/Connectors 入 Plus、Find in chat、PDF 表格选区引用；语义检索逐步外置 Miyo，代码库持续以大规则/测试文件名可见（`*.test.ts` 伴随实现文件）`[源码确认]`。

## 5. 可迁移性判断（对 T3-Codian）

现状基线 `[亲自验证]`（README / src grep，2026-12-20）：T3-Codian 已有 8,000 字符 Context Pack + Inspector（included/truncated/omitted）、`@` 检索与 Related 一跳扩展、内联审批与 `pendingRequestCount` 标签徽标、`t3c-edit` 提案 Diff/审批/审计、上下文窗口 gauge（上游 compaction 数据）、多标签/草稿/重载恢复、异常横幅+重试、凭据不落盘（无 SecretStorage 使用；票据仅内存）。

- **能迁移（契合 Local-first/用户控制）**
  - 两层上下文目录：超预算/省略项不丢信息——附有界“仅元数据候选目录（标题+路径）”，让 Agent 知道存在并可显式请求；对应 Copilot tier1 全文/tier2 元数据 + source catalog `[源码确认]`→ T3-Codian 可适配。
  - 可重取/不可重取区分：上下文块标记 `recoverable`，不可重取（选区/粘贴外部文本）必须原样保留或明确丢弃，可重取（笔记/路径）可压缩为 pointer `[源码确认]`→ 适配 Context Pack 预算策略。
  - 失败态契约矩阵：逐状态（未配置/服务离线/协议版本不符/CLI 降级/认证过期/Vault 重叠/T3 不可用）统一“原因 + 唯一恢复动作”，不静默降级/不显示旧成功态 `[文档描述]`→ 用于补齐现有横幅与 Troubleshooting 表的一致性。
  - 纯本地诊断包导出（用户预览后自行保存/粘贴，**不上传**）：参考 Copilot 的日志+环境摘要打包与脱敏原则 `[文档描述]`→ 契合零遥测定位。
  - 会话内查找（Ctrl+F，命中计数、按需加载更早消息、跳过折叠工具行）与 Agent 生成短标题 `[文档描述]`→ 小成本体验补强。
  - Vault/Project `AGENTS.md` 只读预览 + 显式注入开关（含“外部文件内容视为不可信数据”边界）：Copilot 让 vault-root AGENTS.md 与 project AGENTS.md 分层覆盖 `[文档描述]`→ 需先与 skills 设计对齐，避免与上游 T3 读取行为重复。
- **需改造**
  - 事后局部 Revoke：Copilot 以唯一文本匹配为守卫回退单段变更 `[源码确认]`；T3-Codian 已有提案 `before` 与审计但无回退 UI，需扩展审计记录 + 校验当前内容未被后续修改，风险较高（数据漂移）→ 后置。
  - 会话导出为 Markdown（托管 frontmatter + `obsidian://` 深链 + 保留用户属性）：与 T3 服务端线程存储并存可能双写/失配，需明确“单向导出镜像”定位而非 Copilot 式“笔记即会话真源”。
- **不适合 / 不迁移**
  - 托管模型、云工具、Connectors、OpenArtifacts 发布、Teammates、并行多 Agent、付费分层：与 T3-Codian“不转售 token、无云代理、零遥测、不重造 Agent 编排”定位相悖；T3 上游已负责 Agent/模型/权限。
  - Miyo 式外置语义服务/向量索引、mobile Quick Chat、插件自管/下载 Agent 二进制：属非目标，且会突破 bundle 门禁与“不 fork/不下载运行未知可执行文件”边界。
  - 把聊天笔记作为会话真源：T3 线程状态在服务端，强行以 vault 笔记为主存储会破坏兼容与恢复语义。
  - Self-Host Mode 概念：T3-Codian 本身仅回环连接，无需该抽象；可借鉴其“披露路由、诚实标注”的文档写法。
  - 记忆/历史对话自动摘要注入：Copilot 4.1.2 已移除 Quick Chat `@memory` 与自动跨会话摘要（隐私/不可控）→ 印证 T3-Codian 不自动注入历史。

## 6. 建议 BACKLOG 任务（7 项评分，1–5；Priority = 用户价值×影响范围×证据可信度×定位契合度 / (开发成本+维护成本+风险)）

| 任务 | 用户价值 | 影响范围 | 证据可信度 | 定位契合度 | 开发成本 | 维护成本 | 风险 | Priority | 说明/证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A. 省略上下文元数据目录（有界路径清单，可被 Agent 请求展开） | 4 | 3 | 5 | 5 | 2 | 1 | 1 | **75.0** | 对应 `CopilotPlusChainRunner.ts:916-996` tier1/tier2 + catalog 上限 20；补足 T3-Codian omitted 后信息全丢 |
| B. 失败/降级状态契约矩阵落地（文档+状态机+恢复动作一致性） | 4 | 4 | 4 | 5 | 2 | 1 | 1 | **80.0** | 对应 `vault-search-and-indexing.md` 状态表；需先与 ux-audit 去重（现有横幅/重试已覆盖一部分） |
| C. 本地诊断包导出（脱敏、预览、不联网上传） | 3 | 4 | 4 | 5 | 2 | 1 | 1 | **60.0** | 对应 README “Report an issue” zip+同意流程，改造为纯本地导出 |
| D. 会话内查找（Ctrl+F，命中计数、加载旧消息、跳过折叠工具行） | 3 | 3 | 4 | 4 | 2 | 1 | 1 | **36.0** | 对应 4.2.0 release notes “Find in chat” (#4869) |
| E. 单会话 Markdown 导出（托管 frontmatter + `obsidian://` 回链，保留用户属性） | 4 | 3 | 5 | 5 | 4 | 3 | 2 | **33.3** | 对应 `AgentChatPersistenceManager.ts` + chat-interface.md；限定“导出镜像”避免双真源 |
| F. Vault/Project `AGENTS.md` 只读预览与显式注入（不可信内容边界） | 4 | 3 | 4 | 4 | 3 | 2 | 2 | **27.4** | 对应 `system-prompts.md`；需确认与 T3 上游/Claude 原生读取不重复 |
| G. 审计记录驱动的局部回退（内容未被后续修改才可用） | 4 | 2 | 5 | 5 | 4 | 3 | 4 | **18.2** | 对应 `revokeRun.ts` 唯一匹配守卫 + agent-mode-and-tools.md Revoke；需先确认 t3c-edit 审计持久化范围 |

注：B 与 A 同分/接近，B 影响面更广但可能与在研 UX 审计重叠；A 成本更低、可独立验证，建议本轮优先评估 A（`[推测]`）。

## 7. 未验证问题

- 未在 Obsidian 中实际安装运行 Copilot 4.2.0：UI 细节、响应时延、权限卡真实交互仅来自文档/源码 `[推测]`。
- 未细读 4.2.1-canary.4626 及私有仓库（源码注释引用 `Brevilabs/obsidian-copilot-private`，不可访问）；Quick Chat 检索质量、Miyo 本地性能、Windows 符号链接技能行为均未实测 `[推测]`。
- 未核实 T3-Codian 与 T3 上游对 `AGENTS.md` 的现有读取/注入行为（仅 grep 本仓库 `src/` 无命中）；F 项需与 t3-upstream/arch-audit 对齐后再决策 `[推测]`。
- 未统计各 Issue 的高赞反应（GitHub API `reactions` 在列表搜索中为空），社区痛点排序仅依据评论数与可见样本 `[亲自验证]`（样本局限）。
- 未确认 T3-Codian 现有 `pendingRequestCount` 徽标是否已覆盖跨标签/跨会话“待你处理”汇总，故未将 Copilot Activity/Home 注意力模型列为独立任务，需与 ux-audit 报告合并判断 `[推测]`。
