# 11 — 竞品研究：Smart Connections 生态（第 1 轮，2026-12-20）

> 范围：`brianpetro/obsidian-smart-connections` 及其同作者生态（`obsidian-smart-env`、`jsbrains`、`smart-context-obsidian`、`smart-lookup-obsidian`、Smart Chat 仓库）。基线：本仓 `origin/main` @ `510c56c`（T3-Codian 0.3.2，MIT）。
> 证据等级：`[亲自验证]`=本轮 `gh api`/`ls` 实测；`[源码确认]`=读到 GitHub 原始源码/配置；`[文档描述]`=README/Release/Issue 原文；`[推测]`=推断待验证。仅读取公开内容，未登录外部账号、未发 Issue/PR、未安装插件、未读写真实 Vault。外部内容仅作资料。

## 1. 来源与版本（访问日期均为 2026-12-20）

| 项目 | 仓库 / HEAD | Star / 许可证 | 版本 / 活跃度 | 关键来源 |
|---|---|---|---|---|
| Smart Connections | `brianpetro/obsidian-smart-connections` @ `fae814c8e7e4`（2026-12-17T17:29Z） | 5,616 / **Smart Plugins License**（source-available，非 OSI） | manifest `4.7.2`，minAppVersion `1.8.7`；最新 release `4.7.2`（2026-08-06）；498 open issues | `gh api` repo/manifest/releases/tree/LICENSE [亲自验证] |
| Smart Environment | `brianpetro/obsidian-smart-env` @ `e5343f7ebdb6`（2026-12-19） | 17 / 同 Smart Plugins License | v3 系列，持续提交 | README、`smart_env.js`、`default.settings.js`、`src/**` [亲自验证/源码确认] |
| jsbrains（核心库） | `brianpetro/jsbrains` @ `c50ccf51e0ec`（2026-12-10） | 114 / **MIT** | 活跃；含 `smart-blocks/smart-sources/smart-embed-model/smart-entities/smart-contexts` | 源码 [亲自验证/源码确认] |
| Smart Context / Lookup | `smart-context-obsidian`（65★）、`smart-lookup-obsidian`（14★），均 2026-12-17 推送 | source-available | 从 Smart Chat 拆出的独立插件 | README、`src/actions/source/get_context.js` [亲自验证/文档描述] |
| Smart Chat | `smart-chatgpt-obsidian`（35★，2026-10-06）、`smart-chat-obsidian`（2★） | source-available | 已转向“在笔记内保存 ChatGPT/Claude 等会话 URL 的 codeblock” | README [文档描述] |
| 发布包体积 | release `4.7.2` 资产 | — | `main.js` **1,526,647 B** + `styles.css` 113,322 B；运行时 `@huggingface/transformers@4.2.0` 与 D3 由 CDN 外链 | `gh api releases/latest`、`esbuild.js`、`transformers_v4.worker.js` [亲自验证/源码确认] |

许可证警示：Smart Connections/Smart Environment/Smart Context 为 **Smart Plugins License**（Jobsi, Inc. 2025），含“不得作为与 Obsidian 知识管理类产品实质相同的竞品组件”条款 [亲自验证由 LICENSE 原文]；只有 `jsbrains` 为 MIT。T3-Codian（MIT）**不得复制其源码/文案/UI 素材**，仅可学习方法与机制。

## 2. 用户问题与机制

### 2.1 解决的知识工作问题
- 定位“AI link discovery copilot”：笔记多但未链接的洞见被淹没，用户边写边看语义相关笔记并拖拽插入链接；提供 Connections（笔记→相关笔记）、Lookup（问题→语义结果）、Smart Context（把当前笔记+链接邻居打包给任意 AI）[文档描述 README/smart-lookup README/smart-context README]。
- 自述卖点：零配置本地 embedding、默认离线私密、移动端可用、“超轻量 bundle 最少三方依赖” [文档描述 README]；但实测发布 `main.js` 1.53 MB（脚本/样式/模型运行时外置），与“ultra-lightweight”表述反差明显 [亲自验证]。

### 2.2 本地 embedding 模型与索引
- 默认模型 `TaylorAI/bge-micro-v2`（384 维、512 tokens、mean pooling + normalize，约 17MB 级 ONNX，由 Transformers.js 在 Web Worker 加载，支持 WebGPU，失败回退 WASM；batch WebGPU 16 / CPU 8）[源码确认 `default.settings.js`、`transformers_v4_worker.js`、`transformers_v4.worker.js`]。
- 可选内置模型：Snowflake Arctic Embed XS/S（cls pooling、query 指令前缀）、multilingual-e5-small（`query:`/`passage:` 前缀）、Granite 97m 多语言等；每个模型配置 `embedding_space_id` 与 `model_fingerprint`，切换模型**不删除旧模型向量**，可切回 [源码确认 `transformers_v4_worker.js`、`embedding_item.js`、release 4.7 notes]。
- 块切分：按 Markdown 标题路径生成行范围（嵌套标题拼接为 key、同名标题加 `[2]`、frontmatter 与代码块内标题忽略、顶层列表项可作子块）[源码确认 `jsbrains/smart-blocks/parsers/markdown.js`、`content_parsers/parse_blocks.js`]；embedding 输入为 **breadcrumbs（标题路径）+\n+ 正文** [源码确认 `smart-blocks/actions/get_embed_input/markdown.js`]。
- 嵌入选择与增量：默认 `embed_blocks: true`、`smart_blocks.min_chars=200`、`smart_sources.min_chars=200`、`re_import_wait_time=13`；根据 `min_chars` 与模型 `max_tokens` 用 `select_block_embedding_plan` 选应嵌入的块（短块归并到父块、超长截断），块内容用 murmur32 hash 对比跳过未变块，仅变化/缺向量的入队 [源码确认 `smart_source.js`、`parse_blocks.js`]。
- 变更监听：`vault.on('create'|'modify'|'rename'|'delete')` 转为 `sources:*` 事件，去抖后重导入并重建 embed 队列 [源码确认 `smart-env/src/adapters/smart-fs/obsidian.js:318-370`、`smart_sources.js`]。
- 存储：vault 内 `.smart-env/` 目录；sources/blocks 元数据为顺序分片的 append-only `ajson` 日志（分片上限移动端 8MB / 桌面 64MB，每 1000 行分块，按行序回放最后一条为准）；向量按模型指纹单独存文件，脏文件批量追加/重写 [源码确认 `ajson_sharded_sources.js`、`src/modules/embeddings.js`、README “Local-first”]。
- 检索实现：**内存中暴力余弦**——`nearest()` 对过滤后的全部实体逐个 `cos_sim` 并用堆保留 top limit（默认 50）；Connections 默认 `results_limit=20`、结果可为 `smart_sources` 或 `smart_blocks`，支持 frontmatter include/exclude 过滤 [源码确认 `jsbrains/smart-entities/adapters/default.js`、`connections_lists.js`]。

### 2.3 Connections 视图、Smart Lookup 与 Smart Chat
- Connections：跟随当前笔记自动更新，可暂停/继续、切换最近笔记/某块/拖入 vault 文件为锚点、分数下划线、展开片段、hover 预览、右键隐藏/钉住（Unhide all / Unpin all）、拖入笔记创建链接、复制全部链接、随机连接、图形/列表/Foooter 组件切换 [文档描述 README/release 4.7；源码确认 actions 目录]。
- Smart Lookup：问题优先语义检索；支持 `query` 与 `hypothetical_document` 两路嵌入（类似 HyDE），分数相加融合；document 路失败时回退 query 并发出 `lookup:hyde_fallback` 警告事件；query/document 使用不同 `purpose` 前缀 [源码确认 `smart-env/src/actions/lookup-list/get_results.js`]。
- 上下文打包（Smart Context）：`get_links_to_depth` 对缓存链接表做 **BFS**，方向 `out|in|both`、深度 0–5（README 推荐先用 Depth 0，再按需 Depth 1）；`SmartContext` 以树状条目保存（source/block/image/pdf 适配器），可存“命名上下文”，模板输出可带源路径、depth、mtime、文件树；Connections/Lookup 结果可 “Send to Smart Context” 后审阅裁剪再复制 [源码确认 `smart-context-obsidian/src/actions/source/get_context.js`、`jsbrains/smart-sources/actions/get_links_to_depth.js`；文档描述 README]。
- Smart Chat：已从“带引用的 RAG 对话”演变为把外部 AI 会话 URL 以 codeblock 绑定到笔记；检索/打包职责分离到 Smart Lookup/Context [文档描述 README]。旧的“回答内引用+回链”诉求见开放 issue #380 [文档描述]。
- 暴露为 Agent 工具：`connections_list.get_results` 声明了 `smart_connections_list` 工具 schema（只读、幂等、`open_world:false`，返回 key/score/feedback/可选 content，说明 pinned/hidden 为 target-local 反馈而非全局偏好）；另有 `smart_lookup_query` [源码确认 `src/actions/connections-list/get_results.js`]。

### 2.4 与 Obsidian 原生 links/backlinks 的关系
- 核心相似度**默认不使用**显式双链：`score_algo_key='similarity'` 仅余弦；用户长期请求“只显示未链接的 connections”（#1288，2026-01-14 开放，称“最相关的往往是已链接笔记”）与“提高手动双链结果权重”（#212，2023 开放）[源码确认 settings + 文档描述 issues]。
- 链接是**输出动作**（拖拽插入、复制链接列表）而非召回信号；原生链接图仅用于 Smart Context 的深度展开与 `outlinks/inlinks` 缓存 [源码确认/文档描述]。因此它补的是“隐式语义邻居”，与 Obsidian 显式链接是并列而非融合 [推测]。

### 2.5 隐私与性能取舍（大 Vault）
- 本地模型默认离线，但首次使用需从 jsDelivr/Hugging Face 下载运行时与模型权重；“Provider-backed workflows”才把选中上下文发往云 [源码确认 worker CDN URL + README]。
- 全部向量常驻内存 + 线性扫描 cosine，大库内存/启动压力显著：issue #356（16,000 笔记、vault 705MB 中 `.smart-env` 约 500MB、数小时未完成索引、卡顿）开放至今；#473 启动冻结、#595 索引变慢、#646 新建文件卡顿 [文档描述 issues]。
- 常见社区反馈：反复重建 embeddings 与同步冲突（#496，111 条评论已关闭；#32 向量文件未保存）、模型加载/后端错误（#634、#817、#1316、#430）、移动端延迟加载死循环（#1301）、Connection 无结果但 Chat 正常（#1130、#495）、2025 年对本地/Ollama 选项与付费模型的信任担忧（#1269）[文档描述 issues]。移动端默认 deferred load 以规避资源占用 [源码确认 `smart_env.js:200-205`]。

## 3. 交互/性能取舍

| 取舍 | Smart Connections 做法 | 收益 | 代价 |
|---|---|---|---|
| 语义 vs 显式链接 | 只算余弦；链接作为用户输出动作 | 能发现未连接的同义/相关笔记 | 已链接笔记常占满结果，无“未链接过滤”与链接加权（#1288/#212） |
| 自动更新 vs 稳定阅读 | 默认随活动笔记刷新，提供暂停；锚点可换最近笔记/块/文件 | 写作时不跳转即可看见关联 | 编辑时频繁重算与刷新 |
| 块级细粒度 vs 体积 | 默认同时嵌入 source 与 block（min_chars 200，breadcrumbs 拼入输入） | 命中到标题/块级，精度高 | 向量与元数据量翻倍（大库 500MB 级），元数据分片日志复杂 |
| 本地模型 vs 轻量 | 独立 worker + ONNX Runtime，外部加载模型，WebGPU/WASM 自适应 | 零 API key、离线私密 | 首启需下载；发布包 1.53MB；依赖浏览器/Electron 运行时特性 |
| 索引健康与可解释 | Source inspector、嵌入健康（Current/Missing/Skipped/Unexpected）、事件通知、导入/重嵌入进度 | 排障清晰 | 旧用户问题仍集中在“卡在 loading/反复重嵌” |
| 功能分层 | 核心精简，高级排序/Inline/Bases/自定义模型进 Pro 插件 | 维持维护资金 | 2025 年社区出现“功能被付费墙收紧”的不信任（#1269） |

## 4. 可迁移性判断（约束：Obsidian 原生 + T3 Code 编排 + 288 KiB 门禁当前余量 ~21.9 KiB + Context Pack 8000 字符 + ADR-0004 不做 embedding/整图 + 无运行时依赖）

| 机制 | 证据 | 可迁移性 | 适配做法与理由 |
|---|---|---|---|
| 本地 ONNX embedding 索引（.smart-env + 暴力余弦） | 源码/issue | **不可迁移** | 模型权重与运行时需外置下载，违反零重依赖/无静默外部网络/ADR-0004；即使外置，内存常驻与全库扫描正是大库卡顿来源 [推测]。未来若要语义召回，应走用户自选的外部 T3 工具/服务而非插件内建。 |
| 块级 breadcrumbs 拼接 + 标题路径行锚点 | 源码确认 | **中高** | T3-Codian 当前 `relatedContextSources` 只把整篇笔记正文放入 Pack（`src/context/obsidian-index.ts:336-371`），索引已含 headings/blocks/headings 引用。可降维为“只在 Context Pack 头部附标题路径 + 命中块/标题锚点”，纯字符串、零依赖；需评估 21.9 KiB 余量与 8000 字符预算。 |
| 显式链接 vs 隐式关系的来源区分与“仅未链接”过滤 | 源码 + #1288 | **高** | T3-Codian `findRelatedCandidates` 已把 tagged/property/linked 混排且 `source` 均为 `'metadata'`（`src/context/retrieval.ts:203-282`）；可把 `linked` 标为 explicit、tag/property 为 metadata，并加“只看未显式链接/推断关系”过滤，直接回应 Smart Connections 用户最痛的“已链接占位”问题。 |
| 链接深度 0/1/2 + 方向 out/in/both 由用户选择 | 源码确认 | **中高** | T3-Codian 已支持 depth 1–2 与出链/反链/标签/属性混合 BFS；缺的是方向/类型开关与成本可见。借鉴 Smart Context `out|in|both` 与“Depth 0 优先”引导，复用现有 `relationPath`，增量小。 |
| 检索结果隐藏/钉住等 target-local 反馈 | 源码确认 | **中** | 隐藏/钉住“不要这条/优先这条”是轻量相关性反馈（不训练模型）；可用会话级/本地 `data.json` 保存，需注意性能审计指出的 `saveData` 写放大，优先会话内或独立节流。 |
| 锚点就地切换（当前笔记/最近笔记/块/拖入文件）+ 暂停刷新 | 文档/源码 | **中** | 可迁移到 T3-Codian `related`/`active` 上下文模式：提供锚点选择器与暂停开关，避免用户为提问切换活动笔记；注意与编辑器 80ms 去抖刷新链路配合。 |
| 只读检索工具 schema（key/score/reasons/relations/可选 content，`read_only`/`idempotent`/`open_world:false`） | 源码确认 | **中** | T3-Codian 已有 Context Pack 与 `retrievalReason`；可统一为结构化只读结果契约，供上下文检查器/未来 Issue #60 桥接与 Agent 调用。桥接本身仍受上游阻塞，短期价值在内部一致性与测试。 |
| 两路 query+hypothetical_document 分数融合（HyDE） | 源码确认 | **低（当前）** | 无向量嵌入时无直接对应；可降维为“关键词 + 由 Agent 生成的假设性检索词”双路词法召回，但收益未验证，暂不立项 [推测]。 |
| 模型指纹分文件保留旧向量 / Pro 插件分层 | 源码/文档 | **不适用** | 与 T3-Codian 开源承诺、零依赖与当前范围不符。 |

## 5. 建议 BACKLOG 任务（7 项 1–5 分；Priority = 用户价值×影响范围×证据可信度×定位契合度 / (开发成本+维护成本+风险)）

| 候选任务 | 价值 | 影响 | 证据 | 契合 | 开发 | 维护 | 风险 | Priority | 说明 / 验收线索 |
|---|---|---|---|---|---|---|---|---|---|
| S1 相关笔记来源区分（explicit/metadata）与“仅未显式链接”过滤 | 4 | 3 | 4 | 5 | 2 | 1 | 1 | **60.0** | 改 `retrieval.ts` 输出与 UI 过滤；验收：已链接笔记默认降权/可隐藏，`relations.source` 准确，单测覆盖混合邻接 [源码确认缺口] |
| S2 只读检索结果契约统一（key/score/reasons/relations/content 可选 + read_only 注解） | 3 | 4 | 4 | 5 | 2 | 1 | 1 | **60.0** | 不依赖 #60 解封；先服务 Context Inspector 与未来桥接；验收：schema 校验 + 现有 Pack 行为不回归 |
| S3 Context Pack 相关条目补标题路径与块/标题锚点（预算内） | 4 | 4 | 4 | 5 | 3 | 2 | 2 | **45.7** | 仅对入选的相关笔记附 heading ancestry 与锚点，控制在 8000 字符预算；与报告 19（知识工作流）去重后再立项 |
| S4 链接深度与方向可控（0/1/2、out/in/both）+ 展开成本可见 | 3 | 3 | 4 | 5 | 2 | 1 | 2 | **36.0** | 复用 BFS 与关系提示，默认 Depth 0/1；验收：方向/深度切换结果与 `relationPath` 一致，预算用量可见 |
| S5 候选隐藏/钉住反馈（target-local，会话级优先，节流持久） | 3 | 3 | 4 | 4 | 2 | 2 | 2 | **24.0** | 避免每次写盘；验收：隐藏后相关模式不再出现、可全部恢复，不改变显式链接 |
| S6 检索锚点切换（当前/最近笔记、块、拖入文件）+ 暂停自动刷新 | 3 | 3 | 3 | 4 | 3 | 2 | 2 | **15.4** | 与编辑器事件去抖链路对齐；需隔离测试库验证刷新时序 |

注：S1/S3 与其它研究 Agent 的上下文候选可能重叠，由主循环去重；按当前 21.9 KiB 硬余量，S1/S2 为纯逻辑改动优先于任何新增 UI。

## 6. 未验证问题

1. 未安装 Smart Connections 4.7.2 实机体验；Connections/Lookup UI、隐藏/钉住持久化与拖拽插入行为来自 README/Release/源码，交互细节 [推测]。
2. `.smart-env/` 具体目录常量未在 `gh api` 代码搜索中直接定位（README 明示位于 vault 内 `.smart-env/`），向量二进制文件格式与逐文件大小未实测 [文档描述/推测]。
3. issue #356 的 `.smart-env` 500MB 是 2023 年旧版本数据，v4 分片/模型指纹存储后的实际体积与 5,000 笔记内存占用未验证。
4. `select_block_embedding_plan` 的导入路径未在本次读取中找到定义文件，其“短块合并/长块截断”细节仅由调用参数与命名推断 [推测]。
5. 首次模型下载的来源域名、是否可完全离线预置、以及 Smart Lookup “hypothetical_document” 在 UI 中的触发入口未核对（仅确认 action 层实现）[推测]。
6. Smart Plugins License 竞品条款对“借鉴机制后独立实现”的边界需法务视角确认；本报告不提供代码复用建议。
