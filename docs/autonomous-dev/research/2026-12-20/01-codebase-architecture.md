# 01 — 代码库架构与模块地图审计（2026-12-20，第 1 轮）

## 1 范围与方法

- 范围：`src/main.ts`、`src/t3/*`、`src/context/*`、`src/editing/*`、`src/sessions/*`、`src/skills/*`、`src/ui/*`、`styles.css`、`manifest.json`、构建/测试配置与基线日志；未改源码/测试/配置，未接触真实 Vault。
- 方法：逐文件阅读与调用关系 grep；`wc -l` 与函数长度统计；Node 脚本扫描跨文件未引用导出；读取 `.baseline-*.log`（12:42–12:46 基线运行结果）。证据标签：`[亲自验证]` 命令/日志实测，`[源码确认]` 源码阅读，`[文档描述]` 文档声明，`[推测]` 推断。
- 基线事实 `[亲自验证]`：35 个测试文件 / 263 用例通过；覆盖率 All files 87.25% Stmts / 79.63% Branch；`main.js` 273,020 B（门禁 294,912 B，余量 21,892 B ≈ 7.4%）；typecheck 0 错误；`lint:obsidian` 0 error / 1 warning（`settings-tab.ts:5` 未实现 `getSettingDefinitions`）；分支 `feat/autonomous-dev` 基于 `origin/main` 510c56c。
- 规模 `[亲自验证]`：TS 源码 13,471 行 + `styles.css` 1,892 行 = 15,363 行；`ObsidianT3CodeView.ts` 4,982 行占 TS 37.0%，`rpc-backend.ts` 1,139、`protocol-v2.ts` 1,042，三者合计 53%。

## 2 模块地图

| 模块 | 行数 | 职责 | 关键依赖/数据流 |
|---|---:|---|---|
| `src/main.ts` | 246 | 插件生命周期：注册视图/4 命令/设置页；持久化 settings + sessionSnapshots + knowledgeSessions + editAudit（串行 `saving` Promise） | 依赖 view、settings、knowledge-sessions；`onload:150-185`，`updateSettings:70-105` |
| `src/t3/backend.ts` | 258 | 统一后端契约 `T3Backend`、`BackendCapabilities`、`Store` 数据结构；CLI 能力全 false 的诚实声明 `:29-41` | 被 manager、rpc/cli backend、view、store 引用 |
| `src/t3/backend-manager.ts` | 449 | RPC 优先 + CLI 降级编排；Vault 重叠/路径安全守卫；pending dispatch 幂等与 uncertain 写禁 CLI 重放 | `connect:135-185`、`handleRpcDropped:113-133`、`executeSend:267-326`、`retryPendingDispatch:352-400` |
| `src/t3/rpc-backend.ts` | 1,139 | WebSocket Effect RPC：发现→短期鉴权→ticket→WS；shell/thread 订阅、重连退避、HTTP bounded 重同步、写命令与不确定写检测 | 依赖 auth、discovery、protocol-v2、rpc、store；`connect:765-828`，`sendMessage:1000-1054` |
| `src/t3/protocol-v2.ts` | 1,042 | 服务端 v2 投影解析与流式归约（providers/quota/thread/turnItems/runtimeRequests/contextUsage）；纯函数、防御式校验 | 被 rpc-backend 调用；`reduceThreadStreamItem:823-1042`（221 行） |
| `src/t3/cli-backend.ts` + `cli.ts` | 305+205 | 降级后端：包装 `t3 thread list/start/send/show`；1.6s 轮询；`verifyWorkspaceProjectBinding:138-147`；流式/停止/切模型/权限/审批抛明确错误 | 依赖 settings、spawn（`node:child_process`）与 Windows `taskkill`；`openThread:149-269` |
| `src/t3/auth.ts` / `discovery.ts` / `rpc.ts` | 329/299/152 | CLI 签发 30m 会话（仅内存）+ OAuth 配对码；回环地址/launcher 校验；RPC 帧编解码、心跳、超时、脱敏 | 均无 Obsidian 依赖以外的 UI 耦合 |
| `src/t3/store.ts` / `session.ts` / `connection.ts` / `transcript.ts` | 136/128/122/67 | `T3Store` 单例投影缓存 + 订阅；后三者主要是旧版聊天路径（仅测试引用，见发现 F3） | store 被 manager/view 订阅；`store.subscribe:64-69` |
| `src/t3/vault-guard.ts` / `workspace.ts` | 77/13 | realpath 解析符号链接/junction、Vault 越界与重叠校验、非 approval-required 拦截 | 被 manager、`editing/apply.ts` 复用 |
| `src/context/context-pack.ts` / `obsidian-index.ts` / `retrieval.ts` + `context.ts` | 307/374/341/34 | Context Pack 预算/序列化/解析（trust 边界 nonce）；Vault 元数据/标签/别名/链接/反链索引与检索评分；`relatedContextSources` | view `collectContextSources:3520-3641` → `buildContextPack` → `serializeContextPack` → `send()` |
| `src/editing/apply.ts` / `proposals.ts` | 221/323 | 解析 `t3c-edit` 围栏提案；prepare（diff/修订哈希/前端校验）→ 用户审批 Modal → apply（哈希乐观锁、选区/章节/属性/新建+反链回滚）；审计记录 | view `openEditReview:4775-4841`；`FileSystemAdapter` + `VaultSafetyGuard` |
| `src/sessions/knowledge-sessions.ts` | 200 | 会话-笔记/项目入口绑定、绑定模式、输出记录、持久化清洗 | main `linkKnowledgeSession/recordKnowledgeOutput`；view 绑定/恢复 |
| `src/skills/knowledge-work.ts` / `install.ts` / generated | 71/101/6 | 3 个内置知识工作流 prompt 与契约；写入 `<workspace>/.agents/skills/<id>/SKILL.md`（防符号链接、临时文件+rename） | view `installKnowledgeSkills:1920-1945`；`scripts/sync-skills.mjs` 生成内容 |
| `src/ui/ObsidianT3CodeView.ts` + 8 个辅助模块 | 4,982+1,351 | 全部侧栏 UI/交互/状态/上下文构建/审批/编辑/技能/会话快照/回复插入；辅助模块为 markdown 安全渲染、sidebar-model 纯函数、session-snapshot、history-replies、modal 等 | view 直接依赖 15+ 模块；`sidebar-model.ts:380` 状态横幅 83 行，`markdown.ts` 防注入 + 离屏渲染 |
| `styles.css` | 1,892 | V2 双形态布局、弹层、diff/审批、动画；339 处 `var(--*)`，5 处 `!important`，含 hover/reduced-motion 媒体查询 | 仅 `.obsidian-t3-code` 作用域，主题适配总体良好 |

- 数据流（RPC）：`view.check()` → `manager.connect()` → `RpcBackend.connect()` → store 广播（providers/threads/connection）→ `view.handleStoreUpdate:543` 渲染；`openThread` 订阅 → `parseThreadSnapshot/reduceThreadStreamItem` → `store.setThreadDetail` → 视图同步 tab。
- 数据流（CLI）：`RpcBackend.connect` 失败 → `connectCliOnly` → `CliBackend` 轮询 `t3 thread show` → `thread.detail` 事件；`send` 走 `t3 thread start/send`，无流式/停止/审批，能力位全部 false。
- 数据流（知识写回）：Agent 输出 ```` ```t3c-edit ```` → `parseEditProposals` → `openEditReview` → `prepareEditProposal` → Modal 逐条批准 → `applyPreparedEdit` → audit + knowledge output 持久化。

## 3 发现（按严重度/价值排序）

- **F1 [源码确认] 高 — 上下文“不可用”被误判为“超预算”，阻断发送且报错失真。** `context-pack.ts:172` 将 `unavailable:true` 合并进 `omitted`；`ObsidianT3CodeView.ts:4032` 与 `:4102` 只要 `omittedCount>0` 就阻止发送并提示“因预算被排除”。实测路径：挂载笔记被删除/重命名/读失败（`collectContextSources` 记 `unavailable:true`）后用户无法发送，且错误原因误导。建议拆分 `unavailableCount` 与 `omittedCount`，前者在检查器明示并可从本轮剔除。
- **F2 [源码确认] 高 — God-class：`ObsidianT3CodeView.ts` 4,982 行/约 100 方法，承担 UI、状态机、持久化、上下文、编辑审批、技能安装、会话绑定、后端编排。** 单文件覆盖 82.07% Stmts / 73.65% Branch（低于全库），且有 `renderModelPopover:2343`（208 行）、`renderContextInspector:3894`（200 行）、`buildComposerArea:724`（164 行）等巨型函数；`SidebarTab` 含约 50 字段（`:149-190`）。强耦合导致任何新功能都需改动此文件，违背文件所有权并行开发。机会：按 controller/state/render/context/edit/skills 分片抽取，先抽纯逻辑与模板再动 DOM。
- **F3 [源码确认] 中高 — 旧协议路径与死代码并存，形成“双实现”陷阱。** `src/t3/connection.ts`、`src/t3/session.ts`、`src/t3/transcript.ts` 的 `Transcript` 类仅被测试引用（`tests/connection.test.ts`、`tests/chat-integration.test.ts`、`tests/session.test.ts`、`tests/transcript.test.ts`），生产入口不可达；`src/context.ts:17` 仅测试使用。另有多处运行时未使用导出：`editing/proposals.ts:147 hasEditProposals`、`context/obsidian-index.ts:284 readNoteMetadata` 与 `:298 getBacklinks`（后台仅内部用 `collectBacklinkPaths`）、`context-pack.ts:105 countCharacters`。最具误导的是 `context-pack.ts:305 isTrustedPromptOnly()` 返回 `items.length > 0`，语义与其名字相反（有上下文时返回 true）。`docs/ARCHITECTURE.md` 仍描述 PR #13 前的 WebSocket/配对/`src/connection/` 结构（`:92-129`），只在末尾附一段 CLI/ADR 说明，易误导新人。
- **F4 [源码确认] 中 — 预算与估算的“知识库精度”不足。** `context-pack.ts:109-111` 用 `ceil(chars/4)` 估 token，对中文笔记严重低估（中文约 1 token/字），预算 8,000 也只是 Unicode code point 数（`:157`），未读取 provider 的 context window（尽管 `ProviderDescriptor` 已有 `reportsContextWindow` 字段）。`not related` 扩展固定 1–2 跳、每项独立截断后整条发送，缺少逐项预算提示与基于 Obsidian 语义（heading/section/block）的取舍策略；与定位中“知识关联可量化基准”直接相关。
- **F5 [源码确认] 中 — Obsidian 原生 API 覆盖尚可，但存在明确缺口：**
  - 已用：`Plugin/ItemView/PluginSettingTab/Setting/Modal/Notice/setIcon/MarkdownRenderer/MarkdownView/Editor/TFile/TAbstractFile/WorkspaceLeaf/FileSystemAdapter`；`metadataCache.getFileCache/resolvedLinks/on('changed')`；`vault.getMarkdownFiles/getAbstractFileByPath/cachedRead/process/create/createFolder/adapter`；`fileManager.processFrontMatter/trashFile`；workspace `getLeavesOfType/getRightLeaf/revealLeaf/getMostRecentLeaf/on(active-leaf-change|file-open|editor-change)`；`registerView/addCommand×4/addRibbonIcon/addSettingTab/registerEvent/registerDomEvent` 集中在 `main.ts:160-184`、`ObsidianT3CodeView.ts:1206-1273`。
  - 缺口 1 `[亲自验证]`：`SettingsTab` 未实现声明式 `getSettingDefinitions()`，`lint:obsidian` 1 warning（`settings-tab.ts:5`），且在 Obsidian 1.13+ 设置搜索不可见。
  - 缺口 2 `[源码确认]`：`obsidian-index.ts:121-137` 直接 `metadataCache.on('changed')` 并存入模块级 WeakMap/WeakSet，未走插件 `registerEvent`，插件重载后回调仍存活；缓存失效依赖 `files.length/linkCount/mtimeSum/revision` 签名（`:139-146`），同类事件缺显式 `vault.on` 处理。
  - 缺口 3 `[源码确认]`：反链与关联计算在 `obsidian-index.ts:100-114` 和 `retrieval.ts:333-341` 每次遍历 `metadataCache.resolvedLinks` 全量对象，未用 `metadataCache.getBacklinksForFile`/`resolvedLinks` 索引复用；在 5,000 笔记下每次 `loadVaultIndex` 重建时近似 O(V·E)，现靠缓存与 p95 测试兜底（`tests/obsidian-index.test.ts` 827ms），但大 Vault 首次索引与频繁修改仍是风险 `[推测]`。
  - 缺口 4 `[源码确认]`：`KnowledgeKind` 含 `canvas-node`/`base-row`/`task`（`context-pack.ts:5-13`），但插件未使用 Canvas/Bases 原生 API，也未做任务/日期属性语义；无 `isDesktopOnly` 以外的移动端分支（`manifest.json:9` 明确桌面专用，合理）。
  - 缺口 5 `[源码确认]`：编辑写回未使用 Obsidian 原生 `Editor.transaction` 批量包装（除选区替换外走 `vault.process`/`processFrontMatter`），非选区写入不进入编辑器撤销栈；审计中 `undoable` 只在 `replace-selection` 为 true（`ObsidianT3CodeView.ts:4806`）。
- **F6 [源码确认] 中 — T3 能力矩阵（RPC vs CLI 降级）总体诚实，局部体验有断层：**

| 能力 | RPC | CLI 降级 | 降级界面处理 |
|---|---|---|---|
| 连接/项目发现 | 本地 runtime 发现 + v2 协议校验 + 短期鉴权/配对 | `t3 thread list` 校验目录+项目绑定 | 连接横幅展示 fallback 原因；`backendPreference='cli'` 下禁用配对切换（`backend-manager.ts:217-219`） |
| Provider/模型目录 | `server.getConfig` + 可选 refresh + 推理/额外选项 + 配额 | 仅设置中 `modelPresets`；配额 unsupported | 模型弹层显示“当前会话模型已固定”（view:2349） |
| 流式回复 | WS `subscribeThread` + 重同步 + 断线重连 | 1.6s 轮询 `thread show`，无增量/停止 | 消息仍可展示但无流式指示（能力位 false） |
| 停止/中断 | `thread.stop` 或 `run.interrupt`（按 server capability） | 抛“不支持停止” | 停止按钮受 `supportsStop` 控制（view:4553） |
| 会话中切模型/权限/交互模式 | `thread.model-selection/runtime-mode/interaction-mode.set` | 全部抛错 | 切模型/权限按能力位只读提示，诚实 |
| 审批与运行请求 | `runtime-request.respond`（含 feedback/answers）+ turn items | 无（抛错） | 审批区在 `supportsApprovals=false` 时不伪造（view:4286） |
| 用量/额度 | `extractContextUsage` + quota | 显示 `—`/unsupported | 用量仪表受 `supportsContextUsage/QuotaUsage` 控制 |
| 更早会话分页/标签 | `getOlderSettledThreads`、`thread.tag.set` | 不支持 | 按能力位抛明确中文错误 |
| 交互模式 Plan | 后端类型与命令已具备（`backend.ts:222,252`；`rpc-backend.ts:1097`），**但视图从未暴露** | 不支持 | 无入口，属未兑现的已有能力 |
| 上下文注入 | 统一 `T3C_CONTEXT_BEGIN nonce` JSON 信封 + trust 标注；标题仅取 Prompt 不含 Vault | 同左 | 一致 |

  - 观察：能力声明总体诚实，不会在 CLI 模式伪造流式/审批/用量；但 `CLI_BACKEND_CAPABILITIES` 未给出 `supportsOlderSettled:false`（靠 optional undefined 判 false，可读性差），且 `CliBackend.getProviders` 返回 `supportedRuntimeModes` 含 `full-access`（`:121`），尽管 CLI 后端不能切换权限，仅用于静态展示，易被新代码误读。`rpc-backend.ts:778-779` 有重复 `setOlderSettled(undefined)`。
- **F7 [源码确认] 中 — Vault 安全边界总体扎实，但技能安装与知识会话持久化有“旁路”与可移植性问题。** 安全链：路径 realpath + junction 防越界（`vault-guard.ts`、`skills/install.ts:11-44`）、编辑哈希乐观锁、选区校验、失败回滚、审批留痕、Vault 重叠时强制 approval-required 且默认不可解除（`settings.ts:17-18`、`vault-guard.ts:64-76`）、错误脱敏（`rpc.ts:9-15`）、不可信 Markdown 中和（`markdown.ts`）均实现并有测试。但：①`installKnowledgeSkills` 默认 workspace 就是 Vault 根（`ObsidianT3CodeView.ts:1928-1930`），会把 `.agents/skills/**` 直接写入 Vault 且不走编辑审批/审计（仅有确认弹窗）；②知识会话绑定与产出、审计日志、会话快照保存在插件 `data.json`（`main.ts:55-62`），不随笔记库同步/版本化，跨设备不可迁移，且快照保存路径 `maxDraftChars: Infinity`（`main.ts:138`）可让 `data.json` 随草稿膨胀；③300+ 行 UI 逻辑关心 `FileSystemAdapter` 与非本地 Vault 的降级分支，分散且重复（view:1746,1894,1920,2754,3646,3750）。
- **F8 [源码确认/亲自验证] 低中 — 工程健康与可验证性。** ①bundle 距 288 KiB 门禁仅剩 7.4%，而 `ObsidianT3CodeView` 单文件 4,982 行，继续加功能（尤其引入解析器/UI 组件）容易触碰门禁；②`vitest.config.mts` 的覆盖率阈值只锁 `context.ts` 与 `t3/{rpc,transcript}.ts` 两个通配项（`:18-21`），其中 `connection.ts/session.ts/context.ts` 为死代码，却仍计入总覆盖率；`.baseline-test.log` 出现重复文件行与阈值失败，而 2 分钟后 `.baseline-test-ps.log` 通过（87.25%/79.63%），`[推测]` 为并行跑 coverage 共享 `coverage/` 目录导致合并污染，建议测试脚本清理 coverage 或隔离输出；③`.baseline-*` 日志以未跟踪文件留在仓库根目录（`.gitignore` 外），非持久 CI 产物；④`styles.css` 有 5 处 `!important` 与 `line 485 height:0 !important`，均窄作用域，非阻塞。
- **F9 [源码确认] 低 — 代码重复与强耦合点清单：** ①重复的 `FileSystemAdapter` basePath 获取与 `resolveWorkspacePath` 兜底至少 5 处；②`safeThreadLink` 白名单 `https://app.t3.codes/threads/`（view:2743）；③编辑审计/知识输出写入在 view 闭包内 `Promise.allSettled` 拼装（view:4799-4810），业务规则散落在 UI 层；④`sidebar-model.ts`、`session-snapshot.ts`、`history-replies.ts`、`markdown.ts` 是较干净的可测纯逻辑，说明“从 view 抽纯函数”路线已验证可行。

## 4 建议加入 BACKLOG 的任务（评分：价值/范围/契合度 1–5，可信度 0–1，成本/风险 1–5；Priority=价值×范围×可信度×契合度/(开发+维护+风险)）

| # | 任务 | 价值 | 范围 | 可信度 | 契合 | 开发 | 维护 | 风险 | Priority |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| B1 | 修复 Context Pack 将 unavailable 记为 omitted 导致的发送阻断与误导报错；拆分计数并补充单测/UI 提示（F1） | 4 | 2 | 0.95 | 4 | 2 | 1 | 1 | **7.60** |
| B2 | 拆分 `ObsidianT3CodeView`：先抽会话绑定/技能安装/工作区路径/编辑提交流程为独立模块与纯函数，保持行为等价（F2） | 3 | 5 | 0.9 | 4 | 5 | 4 | 3 | **4.50** |
| B3 | 清理旧版 `connection/session/transcript.Transcript/context.ts` 与死导出，迁移测试、修正 coverage 阈值与 `ARCHITECTURE.md`（F3） | 2 | 3 | 0.9 | 4 | 2 | 1 | 1 | **5.40** |
| B4 | 改进上下文预算模型：区分 unavailable/truncated/omitted、引入更准确的 CJK token 估算并读取 `reportsContextWindow`（F4） | 4 | 3 | 0.7 | 5 | 3 | 2 | 2 | **6.00** |
| B5 | 将内置 Skills 安装与知识会话/审计元数据纳入可审计、可移植策略（Vault 内 .agents 提示/路径选择；元数据随笔记或明确导出）（F7） | 3 | 3 | 0.75 | 5 | 3 | 2 | 3 | **4.22** |
| B6 | 补齐 Obsidian 原生 API 缺口：声明式 `getSettingDefinitions()`、`registerEvent` 化 metadataCache 监听、反链索引优化（F5） | 2 | 2 | 0.95 | 4 | 2 | 1 | 1 | **3.80** |
| B7 | 打通已有协议能力：交互模式 Plan 入口 + protocol-v2 事件夹具回归测试 + 清理重复调用/能力字段（F6） | 3 | 3 | 0.8 | 4 | 3 | 1 | 2 | **4.80** |
| B8 | 修复 coverage 并行污染与基线产物管理：清理 coverage、隔离输出、移除根部 `.baseline-*`（F8） | 1 | 1 | 0.8 | 3 | 1 | 1 | 1 | **0.80** |

- 说明：B1 为低风险高收益 bugfix，建议第 1 轮优先；B3/B6/B8 可并行作为“工程卫生”一批；B2/B4 需先写设计/基准，不宜与其他重构共改 view 文件。

## 5 未验证问题

1. `ObsidianT3CodeView` 中 `getMostRecentLeaf(rootSplit)` 在侧栏自身获得焦点/多分栏时的“当前笔记”选择是否始终符合用户预期，未做桌面实测 `[推测]`。
2. `obsidian-index.ts` 模块级 `metadataCache.on('changed')` 在插件禁用/重载后是否真实泄漏或重复计数，需要隔离测试库复现验证。
3. `context-pack.ts` token 估算偏差对真实中文笔记/长会话的实际截断行为与模型表现影响，尚无基准数据。
4. `.baseline-test.log` 与 `.baseline-test-ps.log` 覆盖率差异的根因（共享 `coverage/` 还是并发写入）未复现确认；`npm run test:coverage` 在单机顺序执行是否稳定通过需 QA 复核。
5. CLI 降级模式在真实 `t3 v0.1.18-nightly` 上的 `thread list/start/send/show` 输出字段与 `cli.ts:119-156` 解析假设是否完全一致，本轮未调用真实 CLI/服务（仅源码与既有测试）。
6. 技能安装到 `.agents/skills` 在 T3 Code 上游的实际扫描/生效语义与版本兼容性，依赖 Issue #60 相关上游确认。
