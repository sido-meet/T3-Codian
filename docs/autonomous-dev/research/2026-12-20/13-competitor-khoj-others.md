# 13 — 竞品研究：Khoj、Basic Memory、AnythingLLM（第 1 轮，2026-12-20）

> 范围：Khoj（`khoj-ai/khoj`）为主，另选 Basic Memory（Obsidian/知识图谱 MCP 记忆）与 AnythingLLM（本地优先 RAG/Agent 工作台）做对照。基线：本仓 `origin/main` @ `510c56c`（T3-Codian 0.3.2，MIT）。所有外部页面/源码仅作资料。
> 证据等级：`[亲自验证]`=本轮命令/API 实测；`[源码确认]`=读到 GitHub 原始源码；`[文档描述]`=README/官方文档；`[推测]`=推断待验证。未登录、未安装、未发 Issue/PR，未读写真实 Vault。

## 1. 来源与版本（访问日期均为 2026-12-20）

| 项目 | 仓库 / HEAD | Star / 许可证 | 版本 / 活跃度 | 关键来源 |
|---|---|---|---|---|
| Khoj | `khoj-ai/khoj` @ `42ebb1aaba0aa2e2de0156bbfc4058e37004b5d0`（2026-12-20T02:22Z） | 38,497 / AGPL-3.0 | latest release `2.0.0-beta.28`（2026-03-26）；Obsidian `manifest.json` 同版本 | `gh api` 元数据、README、`src/khoj/**`、`src/interface/obsidian/**`、`documentation/docs/**` [亲自验证/文档描述] |
| Khoj 社区信号 | 209 条 obsidian 相关 issue；开放 issue 仅 7 | — | README 明写 **“maintenance mode”**，仅接受 bug fix 与少量高价值请求 | README；issue #1239、#1437、#1499 [文档描述/亲自验证] |
| Basic Memory | `basicmachines-co/basic-memory` @ `5329c73be9bd54bd6366074d5d7a1752ad1ecab6`（2026-12-18T18:58Z） | 5,033 / AGPL-3.0 | 活跃（v0.18→0.20 近期更新）；可选云托管 $19/mo | README、`src/basic_memory/**` [亲自验证/文档描述] |
| AnythingLLM | `Mintplex-Labs/anything-llm` @ `72c99d3bb500739e49d0801cd95c2a9bf7cab0d4`（2026-12-19T05:54Z） | 69,432 / MIT | README 截图指向 `v1.11.2` | README、`server/utils/chats/**`、`server/models/**` [亲自验证/文档描述] |

许可证提示：Khoj、Basic Memory 均为 **AGPL-3.0**，T3-Codian 为 MIT——只可学习方法/机制，**不得复制代码、文案、品牌或素材**；AnythingLLM 为 MIT，仍需遵守署名与不照搬 UI。

## 2. 用户问题与机制

### 2.1 Khoj（“AI second brain”，服务端 + 多客户端）
- **问题**：让个人笔记/文档（Obsidian、Markdown、PDF、Notion、GitHub…）可被对话式检索、研究自动化与代理复用。
- **检索/上下文**：Markdown 按标题层级抽取条目，**把祖先标题链拼回条目正文**并记录行号，URI 形如 `file://<path>#line=N`；按 max_tokens 切分（默认 256）；先 bi-encoder 向量召回 `top_k`，再可选 cross-encoder rerank 排序（`text_search.py` `rerank_and_sort_results`、`markdown_to_entries.py` `process_single_markdown_file`）[源码确认]。回答带 `compiled_references` / `context` 来源列表，无命中时显式返回“Document search failed, respond without references”（`api_chat.py:1126-1135`）[源码确认]。
- **增量索引**：Obsidian 插件按 **mtime** 只上传变更文件，50 项/10MB 分批，把 vault 中已删除文件作为删除项回传，支持排除目录、按文件类型开关与手动 Force Sync；定时器按分钟周期同步（`src/interface/obsidian/src/utils.ts:104-248`、`main.ts:151-171`）[源码确认]。注意：索引在 **Khoj 服务端**，插件只负责采集与上传 [源码确认]。
- **Agent 工作流**：`research.py` 迭代式研究循环，可为每次迭代记录 `ResearchIteration`，**对已执行过的在线子查询去重并跳过**（“Detected previously run online search queries. Skipping iteration”），对文档搜索/在线搜索设置上限（`max_document_searches`、`max_online_searches`），并以 `status_collector` 输出过程状态 [源码确认]。Automations：APScheduler cron 任务，按用户时区触发，结果以邮件发送（需 Resend/Auth），支持手动触发/编辑/删除（`routers/api_automation.py`、`features/automations.md`）[源码确认/文档描述]。Memory：`UserMemory` 存储 + 列表/删除 API（`routers/api_memories.py`）[源码确认]。Agents：自定义 persona/prompt 的可共享代理（`features/agents.md`）[文档描述]。
- **本地优先与隐私**：[推测/文档描述] 自托管可行（`--anonymous-mode`），但**默认开启匿名 telemetry**（client、API、server_id 等），需 `KHOJ_TELEMETRY_DISABLE=True` 关闭（`utils/helpers.py:276+`、`miscellaneous/telemetry.md`）[源码确认/文档描述]；Automation 曾因 `ipapi.co` 地理查询失败导致触发时间错误（issue #1499）[文档描述]；Obsidian 同步需把整库内容上传给本地/云端 Khoj 服务 [源码确认]。
- **Obsidian 集成 UX**：独立侧栏 Chat、Search 模态框、Find Similar Notes 视图、设置页连接状态提示、命令面板入口（`clients/obsidian.md`、`src/interface/obsidian/src/{chat_view,search_modal,similar_view,settings}.ts`）[文档描述/源码确认]。索引归属问题见 issue #1239：插件导入内容与桌面端同记 `EntrySource="computer"`，无法单独筛选/清理 Obsidian 来源（已关闭）[文档描述]；#1437 长笔记中“无标题的标题标记”会导致 Markdown 索引永不完成（已关闭）[文档描述]。
- **社区反馈归纳**：以插件形式外接一个重服务端，部署/鉴权/同步成本高；项目进入维护模式；Obsidian 端功能（同步、搜索、相似笔记）依赖外部服务，而非原生知识库行为 [推测]。

### 2.2 Basic Memory（AI 与人类共写 Markdown 的知识图谱 MCP 服务）
- **问题**：LLM 对话短暂、RAG 只能读不能写回；希望知识以纯 Markdown 保存，人和 AI 双向读写并累积图谱。
- **知识格式与检索**：每个文件是一个 Entity，`Observations`（`- [category] 事实 #tag`）与 `Relations`（`- relation_type [[Target]]`，裸链接记为 `links_to`）；前置元数据含 `title/type/permalink/tags` [文档描述]。`SearchService` 顺序为精确 permalink → 标题/permalink → 全文检索，并支持混合向量检索（FastEmbed）与可选 cross-encoder rerank（`jina-reranker-v1-tiny-en` 或 LiteLLM）；rerank 默认关闭，启用后失败**不静默降级**回检索顺序（README、`services/search_service.py`、`repository/hybrid_ranking.py`）[文档描述/源码确认]。
- **上下文工程（最值得借鉴）**：`bm_context` 以 `depth`（1–5 跳）沿 wikilink 关系构建图上下文，返回主笔记 + observations + relations + related，支持 `since` 时间过滤、`include_summaries`、`has_more`，默认 JSON、可 `compact` 压缩观测文案；当图谱尚未稳定时显式返回 `relations_pending` 并警示“缺失反链不代表没有，稍后重试”（`mcp/tools/context.py:195-227`）[源码确认]。搜索结果内联匹配片段文本而非仅给命中列表（README“Richer search results”）[文档描述]。
- **Agent 工具设计**：工具按语义命名（`bm_write/read/edit/move/delete`、`bm_search/list/find`、`bm_context`、schema/项目管理），并附带 MCP 行为注解（`readOnlyHint`、`destructiveHint`、`idempotentHint`、`openWorldHint`）实现“渐进式工具发现”；`bm_edit` 与 `bm_write` 分离，写入防误覆盖（README）[文档描述]。**Read-only 模式**仅暴露只读注解工具，但 README 明示索引器仍会运行、并**会把 `permalink:` 写入文件 frontmatter**、启动文件监听；多客户端共库时需再用 `BASIC_MEMORY_INDEX_CHANGES=false` 开单写者（README“Read-only mode”）[文档描述]——这是“AI 写用户笔记产生隐式副作用”的现成反例。
- **Schema 系统**：`bm_schema_validate/infer/diff` 可推断笔记类型字段、报告新字段/废弃字段的漂移（`mcp/tools/note_schemas.py`）[源码确认]。
- **Obsidian 关系**：不是 Obsidian 插件；通过直接读写同一 Markdown 目录 + 文件监听与 Obsidian 共存，图谱视图与 Obsidian 双链/frontmatter 互通（README）[文档描述]。GDP/隐私：本地 SQLite，云可选；有可选本地嵌入模型下载 [文档描述]。

### 2.3 AnythingLLM（本地优先 RAG + 多用户 + Agent 工作台）
- **问题**：给文档/工作区提供私有 ChatGPT 式对话，含多用户、向量库、Agent 与自动化。
- **检索/上下文**：检索上下文由 **pinned 文档**（token 上限内）与向量相似度检索（默认 `similarityThreshold=0.25`、`topN=4`，可按工作区启用 rerank）合并；`sources` 只保留**本轮**来源，历史引用留在消息历史中（`utils/chats/stream.js:145-241`、`vectorDbProviders/base.js:128-205`）[源码确认]。`query` 模式下若无任何上下文则明确不编造（stream.js:245）[源码确认]。
- **上下文压缩**：会话上下文占用达到窗口 85% 时自动触发压缩（`COMPACTION_TRIGGER_SHARE=0.85`），摘要约占窗口 10%（200–2000 token）、只读至多 2 个窗口的历史，压缩后为后续轮次释放窗口；未启用压缩的会话最多加载 100 条历史（`utils/chats/compaction/{index,summarize}.js`）[源码确认]。
- **Agent 工作流**：工作区内嵌 Agent、`aibitat` 多工具协作、Agent Flows 无代码编排（含 web scraping/LLM instruction/API call 执行器）、MCP 兼容、智能技能选择（文档称可减少最高 80% token）；Scheduled Tasks 用 cron 校验与 `nextRunAt`，支持启用上限、下次运行计算与运行记录（`models/scheduledJob.js`、`utils/agentFlows/**`）[文档描述/源码确认]。
- **记忆**：`Memory` 分 workspace（上限 20）与 global（上限 5）两种 scope，可提升为全局；`save-memory` 工具**仅在用户明确要求记住时才保存**，并对重复内容去重（`models/memory.js:90-195`、`aibitat/plugins/context-search/save-memory.js`）[源码确认]；另有自动记忆（README）[文档描述]。
- **隐私**：MIT、默认本地运行，但内置可选 PostHog 遥测（README 称仅事件不含内容，“if enabled”），multi-user/白标等为 Docker 版能力 [文档描述]。

## 3. 可迁移性判断（约束：Obsidian 原生 + T3 Code 编排 + 288 KiB + Context Pack 8000 字符 + 无 embedding/整图 + 用户掌控写入）

| 机制 | 来源 | 可迁移性 | 适配做法与理由 |
|---|---|---|---|
| 标题祖先链拼入上下文条目 + `path#line` 引用 | Khoj | **高** | Context Pack 条目头补上标题 ancestry 与相对路径/行号，提升引用可定位与可核对性；纯字符串处理，无新依赖，符合预算。 |
| 上下文“未就绪/可能滞后”显式声明 | Basic Memory（`relations_pending`） | **高** | Obsidian `metadataCache`/反链解析存在延迟或缓存未就绪；Context Pack 若引用反链/属性，应显式标注“索引可能尚未更新”，避免 Agent 把缺失当事实。成本极低、信任收益大。 |
| 只读/写权限在能力列表层面显式化 + 写副作用不隐藏 | Basic Memory（readOnlyHint、permalink 注入反例） | **高** | T3-Codian 已有 `t3c-edit` 审批；可补“只读会话”开关（不暴露/不执行写提案）与审计来源标记，并加回归断言“上下文构建绝不写 frontmatter”。 |
| 当前笔记“钉住”/显式上下文范围 | AnythingLLM pinned docs；Khoj file filters | **中高** | 默认把当前活动笔记钉入 Context Pack 顶部（可取消），并提供 `@note`/范围提示；Obsidian-native、无需索引，符合 8000 字符预算需预留配额。 |
| 检索/上下文来源集合化与“无上下文不编造” | AnythingLLM query 模式；Khoj 降级提示 | **中** | 可作为技能/提示约束：Context Pack 为空时 UI/系统提示明示“无笔记上下文”，禁止假装引用；成本低。 |
| 增量索引（mtime 批上传 + 删除回收） | Khoj | **不适合直接迁移** | T3-Codian 本地且 ADR-0004 明确不做 embedding/向量库；外接服务端违背 Local-first 与零遥测。仅“基于 mtime 的变更文件列表”可降维用于“最近变更笔记”上下文提示 [推测]。 |
| 定时任务 / 邮件自动化 | Khoj Automations、AnythingLLM Scheduled Jobs | **不适合** | 需要后台调度与外部投递，T3 上游会话不提供，且铁律限制长期后台任务；可由用户手动触发对应 Skill 替代。 |
| 跨项目图谱遍历 `depth` + schema 漂移 | Basic Memory | **部分** | 深度遍历与整图被 ADR-0004 否决；`bm_schema_diff` 思路可降维为只读“属性一致性检查”候选，但优先级低于前四项。 |
| Agent memory 自动写入 | AnythingLLM | **暂不适合** | 无持久记忆后端；自动写用户 Vault 违背“用户掌控写入”。仅在用户显式操作下通过 `t3c-edit` 提案写入记忆笔记 [推测]。 |

## 4. 建议 BACKLOG 任务（7 项 1–5 分；Priority = 用户价值×影响范围×证据可信度×定位契合度 / (开发成本+维护成本+风险)）

| 候选任务 | 价值 | 影响 | 证据 | 契合 | 开发 | 维护 | 风险 | Priority | 说明 / 验收线索 |
|---|---|---|---|---|---|---|---|---|---|
| R1 Context Pack 条目补标题祖先链、路径与行号 | 4 | 4 | 5 | 5 | 2 | 1 | 1 | **100.0** | 纯本地文本，无新依赖；测试覆盖多级标题/同名标题/超预算截断；受 288 KiB 门禁约束 |
| R2 只读会话模式 + 写副作用守卫（无 frontmatter 注入、审计来源） | 4 | 3 | 5 | 5 | 2 | 1 | 1 | **75.0** | 复用现有审批链路；测试断言上下文/读取路径零写入；审计记录标来源与会话 |
| R3 Context Pack 元数据滞后/未就绪显式提示 | 4 | 4 | 5 | 5 | 2 | 1 | 2 | **80.0** | 当 metadataCache 未就绪/反链未解析时加一句提示；[亲自验证] 需在隔离测试库构造时序用例 |
| R4 活跃笔记“钉住”与显式上下文范围（可关闭、配额可见） | 4 | 4 | 5 | 5 | 3 | 2 | 2 | **57.1** | 默认钉当前笔记但尊重 8000 字符预算；验收：钉住/取消后 Context Pack 与 UI 用量一致 |
| R5 基于 mtime 的“最近变更笔记”上下文提示（供 project-resume） | 4 | 4 | 4 | 5 | 3 | 2 | 2 | **45.7** | 只做文件 mtime 列表 + 可点击引用，不做索引；与现有 project-resume skill 对接 |
| R6 研究/深度任务 Skill 模板：迭代上限、子查询去重、过程状态可诊断 | 3 | 3 | 4 | 4 | 3 | 2 | 2 | **20.6** | 仅提示词/Skill 层约束，依赖 T3 会话事件；效果需实测，证据等级暂低 |

（R3 与 R1 可合并为同一小任务；若只交付一项，建议 R1+R3。）

## 5. 未验证问题

1. Khoj 未本地运行/未安装，Obsidian 插件实际交互、同步延迟与错误提示仅由源码推断 [推测]；`2.0.0-beta.28` 之后的 Obsidian 插件是否已更新未核对发布渠道。
2. Khoj “maintenance mode” 的长期含义（是否还有新功能/安全修复节奏）需观察后续 release 与 commit 频率 [推测]。
3. Basic Memory 本地版本对 Obsidian frontmatter/标题/块引用（`^block-id`）的解析保真度未实测；`relations_pending` 在实际 Obsidian 文件监听下的触发频率未验证。
4. AnythingLLM 的重排实现位置（`vectorSearchMode==="rerank"` 对应实现未在 `base.js` 确认）与遥测默认开关状态未验证；仅确认模型层与压缩/记忆逻辑。
5. 本文所有 Priority 评分为基于机制与约束的估计，R1–R6 是否与既有 `BACKLOG.md`/其他研究 Agent 候选重复，需由主循环去重合并。
