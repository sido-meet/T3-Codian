# 19 知识工作流与 Obsidian 原生知识能力研究（2026-12-20，第 1 轮）

- 基线：`feat/autonomous-dev` @ `510c56c`（0.3.2）；未访问真实 Vault，未改源码/配置，未联网登录。
- 方法：通读 `AGENTS.md`、`CLAUDE.md`、`GOAL.md`、ADR 0004/0005/0006/0008；源码 `file:line`；Obsidian API 以本地 `node_modules/obsidian/obsidian.d.ts`（1.14.4）为准；Issue #55/#56/#58/#59/#61/#62/#63 以 `gh issue view` 实读为准；运行聚焦单测 `npx vitest run tests/{obsidian-index,retrieval,knowledge-sessions,editing,context-pack}.test.ts` → **5 files / 35 tests passed**（均为 mock `App`/纯函数，未在真实 Obsidian 运行）[亲自验证]。
- 标注：`[亲自验证]` 实跑/实查；`[源码确认]` 代码事实；`[文档描述]` 官方文档/API 注释或项目文档；`[推测]` 未运行时验证。

## 1 现有能力清单与实际边界

### 1.1 真实可用（源码 + 单测确认）
| 能力 | 事实与边界 | 证据 |
| --- | --- | --- |
| Context Pack 统一预算与信封 | note/section/block/selection/attachment 5 类真实接入；`canvas-node/base-row/task` 仅为预留类型，无任何生产者；8,000 码点单一预算；`included/truncated/omitted`；nonce JSON 不可信信封；Inspector 与 `send()` 复用同一 Pack，omitted 时阻止发送 | [源码确认] `src/context/context-pack.ts:1,5-13,156-253,256-263`; `src/ui/ObsidianT3CodeView.ts:3641-3667,4094-4107`; [亲自验证] 35 测试通过 |
| `@` 语义发现 | alias/tag/heading/property/正文/outgoing/backlink 及 `@#heading`/`@^block`；元数据缓存按文件数+链接数+mtime+`metadataCache.changed` 失效；正文扫描仅取 mtime 最新 **120** 篇、结果上限 **16**；每次输入先同步、再异步读正文，无 debounce | [源码确认] `src/context/obsidian-index.ts:14,16,68-114,139-202,204-249`; `src/context/retrieval.ts:47-170`; `src/ui/ObsidianT3CodeView.ts:3100-3138` |
| Related 关系扩展 | 1/2 跳 outgoing/backlink/heading-ref/block-ref/same-tag/shared property；候选带 `relationType/source/relationPath/reason`；2 跳切换前预检成本；但共享属性白名单仅 `project/t3_project/area`；候选上限 8 且**整篇读入**；扩展起点固定 `activePath`（见缺口） | [源码确认] `src/context/retrieval.ts:172-304`; `src/context/obsidian-index.ts:326-374`; `src/ui/ObsidianT3CodeView.ts:102,3454-3494,3627-3636` |
| 知识会话绑定 | pinned/follow/none；绑定时若当前笔记 frontmatter 含 `t3_project/project_id/project` 则同时记 `projectId/projectEntryPath`；本地 `data.json` 存 `knowledgeSessions`；同步短 T3 tag `t3c:note:<fnv1a>`/`t3c:project:<fnv1a>`（best-effort，失败吞掉）；Inspector 显示“围绕这篇笔记的会话” | [源码确认] `src/sessions/knowledge-sessions.ts:10-40,193-200`; `src/main.ts:48-64,112-132`; `src/ui/ObsidianT3CodeView.ts:3695-3892,4064-4090` |
| 结构化编辑提案 | 5 类：`replace-selection/insert-section/complete-section/create-note/update-properties`；8 条上限；行/字符区间定位保留 CRLF/LF/CR 与代码围栏；revision hash 二次校验；`create-note` 可带 `linkFrom` 并回滚；Properties 走 `fileManager.processFrontMatter`；`complete-section` 与 `insert-section` 共用同一“在锚点后追加”实现 | [源码确认] `src/editing/proposals.ts:1-6,107-145,231-323`; `src/editing/apply.ts:57-200`; `docs/adr/0005` |
| 知识工作 Skills | `literature-review/project-resume/knowledge-audit` 作为 prompt 通过 `skill-content.generated.ts` 打包；弹层点击即把 prompt 填入草稿并设置 `contextMode`；安装需 Modal 确认，写入 `<workspace>/.agents/skills/<id>/SKILL.md`；`workspace` 未配置时默认=Vault 根（`resolveWorkspacePath`） | [源码确认] `src/skills/knowledge-work.ts:15-67`; `skills/*/SKILL.md`; `src/ui/ObsidianT3CodeView.ts:1854-1966`; `src/skills/install.ts:53-105`; `src/t3/workspace.ts:11-13` |

### 1.2 依赖上游 T3（当前无法在插件内闭合）
- 原生工具桥（#60 OPEN；ADR-0006）：`readNoteMetadata`/`getBacklinks` 已导出且仅被测试调用，运行时无任何工具调用路径 [源码确认] `src/context/obsidian-index.ts:284-324`; `tests/obsidian-index.test.ts:127`；Skills 中的 `tools` 数组只是声明，三份 prompt 明确要求“不要声称调用 search_notes/get_backlinks” [源码确认] `src/skills/knowledge-work.ts:23,29,40,47,57,63`。
- `agentic` 模式没有工具可用：等价于不自动扩展关系且关闭当前笔记注入 [源码确认] `src/ui/ObsidianT3CodeView.ts:96-101,3444-3445`。
- Skills 的发现/执行由 T3/provider 负责，插件无法验证已安装 Skill 是否被 provider 扫描或实际执行；跨客户端会话标签依赖 T3 `thread.tag.set`，失败被静默忽略 [文档描述] `docs/adr/0008`; [源码确认] `src/ui/ObsidianT3CodeView.ts:3788-3790`。

### 1.3 仅上下文拼接、未接入或文档越界
- **决策/待解决问题永远为空**：`KnowledgeSessionLink.decisions/openQuestions` 只有 sanitize/初始化，全仓无任何写入点；`status` 在链接时恒写 `active`，无转 blocked/done 的 UI/逻辑；编辑审批记录产出时 `kind` 硬编码 `'note'`，`canvas/base` 永不出现 [源码确认] `src/sessions/knowledge-sessions.ts:18-19,124-142`; `src/ui/ObsidianT3CodeView.ts:3820,4809`。
- **README 越界**：README 声称“Decisions, open questions, and approved outputs stay attached to the knowledge object”，前两项当前无采集/展示路径，仅“已批准产出路径”真实保存 [文档描述+源码确认] `README.md:35`; `README.zh-CN.md:35`。
- **未使用的 Obsidian 原生关系**：`metadataCache.unresolvedLinks`、`CachedMetadata.frontmatterLinks`（Properties 中的 wiki 链接）、`embeds`、官方 helper `getAllTags` 均未使用；标签为手写解析；`project_id` 键在会话识别中存在但在 Related 属性索引中缺失 [源码确认] `src/context/obsidian-index.ts:68-98`; `src/context/retrieval.ts:192,275`; `node_modules/obsidian/obsidian.d.ts:2411,2540,5035,6506`。
- **完全未接入**：Canvas、Bases、Daily notes、Templates、块引用反查（`blocks` 仅用于 `@^block` 与 related 候选）、局部图谱可视化；`knowledge-audit` 宣称发现断链/孤立笔记，但索引不含 unresolvedLinks，也无 orphan 计算 [源码确认] `skills/knowledge-audit/SKILL.md:13`; `src/context/obsidian-index.ts` 全文。
- 权限边界：上下文注入不是工作区沙箱，Agent 仍可通过 T3 shell 访问整个 Vault；8000 字预算使多篇整文经常触发 `omitted` 阻止发送 [文档描述+源码确认] `docs/adr/0004:72-77`; `src/ui/ObsidianT3CodeView.ts:4032-4036`。

## 2 知识工作流缺口（围绕主题/项目/论文持续研究时卡在哪）

1. **没有“主题/范围”入口**：扩展只能从当前 Markdown 笔记或绑定笔记出发；不能按 tag、文件夹、Bases 视图或 Canvas 画板批量纳入“同一主题的 N 篇论文”，也没有可保存的研究范围（scope）[源码确认] `src/ui/ObsidianT3CodeView.ts:3627-3636`; `src/context/retrieval.ts:172-304`。
2. **项目续接名不副实**：`/project-resume` 声明输入为项目入口 + 会话元数据，但 `useKnowledgeSkill` 只设 `contextMode: 'active'` 并打开当前笔记注入；`collectContextSources` 不注入项目成员笔记、不注入会话元数据；decisions/openQuestions 永不写入；`t3_project` 仅用于识别当前入口，无新任务/产出自动回流到项目笔记 [源码确认] `src/skills/knowledge-work.ts:33-48`; `src/ui/ObsidianT3CodeView.ts:1946-1966,3520-3638`。
3. **Related 在真实研究笔记上易失效**：Pinned 到 A、当前打开 B 时仍从 B 扩展；8 篇候选整篇读入（`relatedContextSources` 用 `cachedRead` 读全文），在 8000 字预算下几乎必然产生 `omitted` → 发送被阻止，用户只能逐条移除；正文搜索只扫最近 120 篇，旧论文正文不可达 [源码确认] `src/ui/ObsidianT3CodeView.ts:3627-3636`; `src/context/obsidian-index.ts:158-181,335-374`。
4. **论文知识层不完整**：Properties 里的 `related: ["[[Paper B]]"]`（`frontmatterLinks`）、嵌入、未解析链接不进入索引/关系；`knowledge-audit` 无法用证据报告断链/孤立笔记；共享项目属性漏 `project_id` [源码确认] `node_modules/obsidian/obsidian.d.ts:2540`; `src/context/obsidian-index.ts:68-98`; `src/context/retrieval.ts:192,275`。
5. **回流写入能力不足**：`update-properties` 丢弃数组值，无法维护 Obsidian 常见的 `tags`/`aliases`/`related` 列表属性；`create-note` 无模板；无批量编辑；`complete-section` 与插入无行为区分；无法在指定 heading 下写 wikilink（仅 `create-note` 的 `linkFrom` 在文末追加）[源码确认] `src/editing/proposals.ts:55-66`; `src/editing/apply.ts:150-195`。
6. **发现与恢复入口弱**：绑定/恢复只在侧栏 Context Inspector；无命令面板/文件菜单入口；笔记会话列表仅当 thread 在 `cachedThreads` 中才可点击；每天/每次研究的连续感依赖用户手动找回同一 thread [源码确认] `src/ui/ObsidianT3CodeView.ts:4064-4090`; `src/main.ts:163-182` 仅 4 个命令。
7. **上游阻塞放大问题**：Agent 不能按需 `get_backlinks/get_section/search_notes`，又禁止 shell 扫盘，长研究只能靠一次性 Context Pack；这使 8000 字预算与整篇读取的缺陷被放大 [文档描述+源码确认] `docs/adr/0006:43-66`; `skills/knowledge-audit/SKILL.md:18`。

## 3 可落地改进提案（零新增依赖、无需上游；均与已关闭 #55/#58/#59/#61/#62/#63 不重复，仅补其未落地边界）

### R1 项目上下文包 + 会话工作状态可写（补 #61 未落地部分）
- 问题：项目会话不聚合项目笔记；decisions/openQuestions 无写入；status 恒 active；产出 kind 恒 note；project_id 键不一致。
- 机制：统一项目键解析（`t3_project/project_id/project`，含 retrieval 共享属性键）；绑定的项目入口触发 `project-members`（同属性值笔记，优先 frontmatter/摘要条目）+ `session-metadata`（本笔记/项目关联会话的 status/decisions/openQuestions/outputs，作为诚实的新 `KnowledgeKind` 或 `session-summary` 条目注入，带 `trust: user`）；Inspector 会话区增加极简“状态/记一条决策/记待解决”输入，写入插件 `data.json`；产出 kind 按扩展名 `canvas/base/note` 记录；同步更新 SKILL.md 输入说明与 README。
- Obsidian API：`metadataCache.getFileCache(file).frontmatter`、`vault.getMarkdownFiles()`（已有）；无新依赖、无上游依赖。成本 M / 风险低（不改笔记正文，仅插件数据）。
- 验收：fixture 项目入口 + 3 篇成员（含 `project_id`）→ `/project-resume` 的 Pack 出现 `project-entry/project-members/session-metadata` 条目；编辑状态/决策后重载仍存在；outputs kind 覆盖 canvas/base；README 与实现一致。

### R2 Related 以绑定笔记为根 + 候选预检选择
- 问题：Pinned A + 当前 B 时从 B 扩展；8 篇整文撑爆 8000 字导致阻断；候选无发送前预览。
- 机制：关系起点改为 `pinnedBinding.notePath ?? activePath`；Related 模式下先展示候选面板（路径、原因、`relationPath`、文件字节上限/预估 tokens），默认仅勾选可解释的首跳候选，用户取消勾选即“未选”而非 `omitted`；仅勾选后读取正文并注入；保留 `excludedContextPaths` 去重与“不伪造语义关系”。
- Obsidian API：`metadataCache.resolvedLinks/getFileCache/getFirstLinkpathDest`；`TFile.stat.size`。无新依赖、无上游。成本 M / 风险低。
- 验收：Pinned A + 活跃 B 时候选来自 A；未勾选候选的 `cachedRead` 不被调用；勾选后带 relationPath 进入 Pack；候选全不选时可正常只发送当前条目而不被 omitted 阻断；p95 5000 笔记基准不退化。

### R3 Properties 列表属性支持（tags/aliases/related）
- 问题：`sanitizeProperties` 只接受 string/number/boolean/null，无法更新 Obsidian 列表型 Properties；`complete-section` 语义与 `insert-section` 相同未说明。
- 机制：`update-properties` 允许 `string[]`（限 50 项、每项 200 字，仅字符串，拒嵌套对象/混合类型），在 `processFrontMatter` 中整体替换并保留其他键与类型；Diff 以列表行展示；`complete-section` 语义统一仅作为可选细化，不列为验收项。
- Obsidian API：`app.fileManager.processFrontMatter`（已有）、`metadataCache`。无新依赖、无上游。成本 S / 风险低。
- 验收：可向 `tags` 追加/删除、更新 `aliases`、写 `related: ["[[Paper A]]"]`；非法类型/超大数组被拒；prepare→apply 间文件变更仍中止；单测覆盖列表 Diff。

### R4 补全原生关系元数据（frontmatterLinks / unresolvedLinks / embeds / getAllTags）
- 问题：Properties wikilink、嵌入、未解析链接、官方标签规范化均缺失；`knowledge-audit` 的断链/孤立证据无来源；属性键不一致。
- 机制：`indexRecord` 纳入 `frontmatterLinks` 与 `embeds` 为 `linked` 关系（reason `fm-link`/`embed`，参与 Related 与 `@link:`）；记录 `unresolved` 目标；标签改用 Obsidian 导出 `getAllTags`；属性索引补 `project_id`；`@unresolved:` 与 `@orphan:` 搜索返回带原因的笔记（孤立=无反链且无出链），供 `knowledge-audit` 作为显式上下文候选。
- Obsidian API：`CachedMetadata.frontmatterLinks/embeds`、`metadataCache.unresolvedLinks`、`getAllTags`（obsidian.d.ts:2411,2540,5035,6506）。无新依赖、无上游。成本 S–M / 风险低。
- 验收：fake metadata 含 `related: "[[Paper B]]"`、未解析链接、孤立笔记 → Related 与 `@unresolved:`/`@orphan:` 返回正确 reasons；`project_id` 共享属性命中；5000 笔记 p95 守卫仍通过。

### R5 Canvas 文本卡片只读上下文（启用预留的 canvas-node）
- 问题：`canvas-node` 类型预留但无生产者；研究画板/开题图谱无法进入上下文；插件只识别 MarkdownView。
- 机制：当前活动文件为 `.canvas` 时（或命令入口），解析 JSON Canvas（[文档描述] https://jsoncanvas.org/spec/1.0/）列出 text/file/group 节点；用户选择后生成 `KnowledgeRef{kind:'canvas-node', path, anchor:nodeId}`，text 取节点文本、file 节点用现有 `readAnchoredExcerpt`/`cachedRead` 取目标笔记或 section；只读、`trust:'vault'`、解析失败标 `unavailable`；按 #62 非目标不提供 Canvas 写入。
- Obsidian API：`vault.cachedRead`、`vault.getAbstractFileByPath`、活动文件扩展名判断（无官方 Canvas TS API，仅依赖稳定文件格式；minAppVersion 1.7.2 已含 Canvas 核心插件 [推测]）。无新依赖、无上游。成本 M / 风险中（格式与视图识别）。
- 验收：fixture `.canvas` 覆盖 text/file/group/非法 JSON；file 节点解析为被引用笔记摘录；畸形 JSON 不崩溃且显示 unavailable；可移除/预算计数与 block 一致；不产生任何写入。

### R6 命令面板 + 文件菜单入口：从当前笔记开始/恢复知识会话
- 问题：绑定只能从侧栏 Inspector 操作，难以在研究流中自然进入；笔记关联会话无命令入口。
- 机制：新增命令“从当前笔记开始/恢复知识会话”（`addCommand`），打开侧栏并以当前笔记为 seed 设置 pinned 绑定但不自动发送/建 thread；若 `sessionsForKnowledgePath` 有记录，先列出 `taskTitle/status/lastVisitedAt/outputs` 供恢复；新增 Markdown 文件的 `file-menu` 项复用同一逻辑；命令注册加入现有 4 个命令附近。
- Obsidian API：`Plugin.addCommand`、`workspace.getLeaf/getRightLeaf`、`workspace.on('file-menu')`（obsidian.d.ts:10919,11073）；复用 `sessionsForKnowledgePath`。无新依赖、无上游。成本 S / 风险低。
- 验收：命令在两处入口可见；打开侧栏后绑定为 pinned 且草稿为空、不自动发送；无会话时会话列表给“新建”提示；非 md 文件不出现菜单项；纯逻辑 helper 单测 + sidebar-view 集成测试。

## 4 建议 BACKLOG 任务（7 项评分 1–5）

公式：`Priority = 用户价值(UV) × 影响范围(R) × 证据可信度(E) × 定位契合度(F) / (开发成本(D) + 维护成本(M) + 风险(K))`

| 任务 | UV | R | E | F | D | M | K | Priority | 建议 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R1 项目上下文包 + 会话状态 | 5 | 4 | 5 | 5 | 3 | 2 | 2 | **71.43** | 高价值但有 UI/协议面，需单列实施计划 |
| R4 原生关系元数据补全 | 4 | 4 | 5 | 5 | 3 | 2 | 1 | **66.67** | 优先小切片：索引层独立、可先落地 |
| R3 Properties 列表属性 | 4 | 3 | 4 | 5 | 2 | 1 | 1 | **60.00** | 最小成本、补齐 Properties 编辑写入侧（搜索/Related 已读 tags/aliases） |
| R6 命令面板入口 | 3 | 3 | 5 | 4 | 1 | 1 | 1 | **60.00** | 最小成本，提升可发现性 |
| R2 Related 绑定根 + 候选预检 | 5 | 3 | 4 | 5 | 3 | 2 | 2 | **42.86** | 与 R1 协同，需较大 UI/交互改动 |
| R5 Canvas 只读节点 | 4 | 3 | 4 | 5 | 4 | 3 | 3 | **24.00** | 探索性，放中后期 |

实施建议：第 1 轮若要单任务闭环，选 **R3** 或 **R4**（均不改 View 大文件过多）；R1 与 R2 联动价值最高但应拆阶段并写实施计划/ADR 更新。并列 60 分时以定位契合度与成本细分，R3 先于 R6。

## 5 未验证问题（不臆断为事实）
1. 未在 Obsidian 1.15.1 隔离 Vault 实测；所有 UI/API 行为仅源码+单测+mock 确认 [未验证]。
2. T3/provider 是否实际扫描并注入 `.agents/skills`（安装后需新会话）仅 ADR 描述；`projectPath` 为空时安装会把 `.agents` 写进 Vault 根目录，是否被用户接受需产品确认 [文档描述/推测] `docs/adr/0008`; `src/t3/workspace.ts:11-13`。
3. Canvas 文件格式在目标 Obsidian 版本是否稳定、活动视图如何识别、minAppVersion 1.7.2 下 Canvas 是否默认启用，未实机验证 [推测]；`obsidian.d.ts` 无 Canvas 公开类型 [源码确认]。
4. Bases：`registerBasesView` 注释 `@since 1.10.0`，高于 `minAppVersion 1.7.2`；且无公开 API 在视图外评估任意 `.base` 查询，无 YAML/公式引擎依赖难以做 `base-row` 上下文 [文档描述/源码确认] `node_modules/obsidian/obsidian.d.ts:7281`; `manifest.json:4`。
5. Daily notes / Templates：typings 中无公开 API 解析日记路径/模板路径（`getConfig` 仅见于注释，非公开方法）；若要接入需自建约定或读取内部插件配置，风险待评估 [源码确认/推测]。
6. `switchThread` 恢复不在当前列表缓存的会话、daemon `processFrontMatter` 对 null 值是删除还是写 null、扩展名判定产出 kind 的实际写入表现，均未运行验证 [推测] `src/ui/ObsidianT3CodeView.ts:4085-4088`; `src/editing/apply.ts:160-168`。
7. Issue #60 在 T3 `0.1.18-nightly.20261219.6491` 是否解封由 `t3-upstream` 研究员负责，本报告不重复结论 [未验证]。
