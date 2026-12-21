# 性能与包体积审计（2026-12-20，第 1 轮）

证据等级说明：`[实测]` 亲自运行命令；`[源码]` 源码确认；`[文档]` 文档描述；`[推测]` 未验证推断。

## 1 范围与方法 / 实测数字

范围：生产包体积与门禁（`scripts/bundlePolicy.mjs`、`verify-bundle.mjs`、`esbuild.config.mjs`、ADR-0007/0009）、`obsidian-index.ts`/`retrieval.ts` 5,000 笔记性能、`ObsidianT3CodeView.ts` 渲染节流与生命周期、启动/刷新频率、内存与增长风险。未改动源码/测试/配置，未接触真实 Vault。

- `[实测]` `ls -l`：`main.js` 273,020 B；`styles.css` 54,199 B（1,892 行，673 个选择器）。`manifest.json` 0.3.2。
- `[实测]` `node scripts/verify-bundle.mjs` → `[verify-bundle] OK: main.js 273020 bytes (< 294912), obsidian external, version 0.3.2.`
- `[实测]` 以同一 esbuild 参数只读重建到 `.autonomous-dev/perf/main.audit.js`（输出 273,020 B，与仓库 `main.js` 完全一致），metafile 存 `.autonomous-dev/perf/meta.json`。32 个输入全部为仓库源码，**0 个 npm 运行时依赖**（仅 `obsidian`/`electron`/`node:*` external，见 `esbuild.config.mjs:17`）。
- `[实测]` `main.js` 体积贡献（bytesInOutput，占 273,020）：
  - `src/ui/ObsidianT3CodeView.ts` 128,145（46.9%）；`src/t3/rpc-backend.ts` 23,287（8.5%）；`src/t3/protocol-v2.ts` 18,290（6.7%）；`src/t3/backend-manager.ts` 9,994；`src/ui/sidebar-model.ts` 7,471；`src/t3/auth.ts` 6,095；`src/t3/discovery.ts` 5,304；`src/skills/skill-content.generated.ts` 4,961；`src/context/obsidian-index.ts` 4,917；`src/t3/cli-backend.ts` 4,794；其余 22 个输入合计约 53KB。
- `[实测]` 门禁余量：`294,912 - 273,020 = 21,892 B`（占门禁 7.42%，已用 92.58%）。`bundlePolicy.mjs:18` 用 `>=` 硬失败；无软告警阈值。门禁在 `npm run build` 与 `.github/workflows/ci.yml`（`npm run build`）及 `release.yml:27` 调用。
- `[实测]` `npx vitest run tests/obsidian-index.test.ts tests/retrieval.test.ts` 12/12 通过（881ms / 282ms）。用 `.autonomous-dev/perf/bench.mjs` 复测同样的 5,000 笔记合成数据：
  - `retrieval.test.ts:98-117`（阈值 p95 < 200ms，20 次，第 19 位）：实测 p50 8.90ms，**p95 24.10ms**，max 66.33ms。
  - `obsidian-index.test.ts:176-219`（阈值 sync p95 < 500ms、async p95 < 1000ms；12 次）：实测 sync p50 14.16ms、**p95 109.28ms（=冷启动首次建索引）**，后续命中缓存约 0.2–14ms；async p50 34.44ms、**p95 79.66ms**；120 次 `cachedRead` 体扫描 p95 0.17ms。
  - 注意：12 样本下 `ceil(12*0.95)-1 = 11`，所谓 p95 实为最大值；异步阈值 1000ms 约为实测的 12.5 倍，sync 500ms 约为 4.6 倍。测试的 fake `cachedRead`/`getFileCache` 为瞬时返回，未覆盖真实 I/O 与 DOM。
- `[实测]` `esbuild.transform(styles.css, {loader:'css', minify:true})`：54,199 → 45,713 B（-8,486 B，-15.7%）；当前构建链路不压缩 `styles.css`。
- `[实测]` `src` 中无 `console.*`/`debugger`；`main.js` 为 133 行压缩产物。

## 2 热点与风险（按影响排序）

1. **包体积余量仅 7.4%，且门禁近两日连续上调** `[实测][文档]`
   `bundlePolicy.mjs:1-6` 注释显示 200 KiB → 256 KiB（ADR-0007）→ 288 KiB（ADR-0009）；ADR-0007 记录 0.3.2 前生产构建 259,698 B，ADR-0009 记录 0.3.0 余量仅 2,446 B。按当前 273,020 B 与 294,912 B 门禁，**约 1–2 个 UI 迭代即可触顶**；`ObsidianT3CodeView.ts` 单文件占 46.9%，是新 UI 功能的主要增长源。门禁仅硬失败、无逼近预警，容易再次在发布前被迫上调 ADR。
2. **Vault 索引在全量重建 + 编辑器高频事件下成本放大** `[源码][实测代理]`
   `obsidian-index.ts:125-137` 任一 `metadataCache 'changed'` 都递增 revision；`indexSignature`（139-146）包含 revision，`loadVaultIndex`（148-156）签名变化即对全部 5,000 笔记重跑 `indexRecord` 并 `withBacklinks` 全量扫描 `resolvedLinks`。而 `ObsidianT3CodeView.ts:1256-1273` 的 `editor-change`/`selectionchange`/`file-open`/`active-leaf-change` 都以 80ms 去抖触发 `scheduleContextRefresh`（3420-3429）；在 `related` 模式或跟随绑定时，`rebuildContextPack` → `relatedContextSources` → `getRelatedNotes` → `loadVaultIndex`（`obsidian-index.ts:326-333`）。真实编辑会持续触发 metadata 变化，因此每次停顿都可能触发全库同步重建；合成 5,000 笔记冷建已为 109.28ms，真实 `getFileCache` 更重时会阻塞主线程（`[推测]` 可达百毫秒级）。
3. **@ 提及搜索无去抖，并叠加同步 + 异步两遍全量打分** `[源码][实测]`
   `ObsidianT3CodeView.ts:3114-3138` 每次按键先同步 `searchVaultMentionsSync`（3119），再对长度 ≥2 的 query 发起异步 `searchVaultMentions`（3129），两遍都遍历 5,000 条记录。`obsidian-index.ts:158-164` 每次异步查询都复制并按 mtime 排序全量记录（O(n log n)），随后最多读 120 篇正文。合成数据下稳态 sync 约 14ms、async 约 34–80ms 每次按键；真实大笔记 `cachedRead` 与正则/小写转换成本更高（`[推测]`）。
4. **流式每个 chunk 触发全量 store 通知与消息 DOM 差量遍历** `[源码]`
   `rpc-backend.ts:641-680` 对每个流式 chunk 调用 `emitThreadDetail` → `store.setThreadDetail`（`store.ts:98-102`）；`ObsidianT3CodeView.ts:543-596` 对每个 tab 执行 `syncTabFromDetail`，活动 tab 调 `renderMessages`（627-647、4683-4710）逐条遍历全部消息、`syncRowActions`（4713-4737）扫描全部消息，并重建 `renderTurnItems`、审批卡、会话列表与控件。120ms 节流（4925-4947）只保护 Markdown 正文重渲染，不保护上述外层循环与 DOM 差量逻辑。长会话（上百条消息）与高频流式 chunk 下成本线性增长；真实 chunk 频率未在本地 T3 环境实测（`[推测]` 每 token/事件级）。
5. **上下文包在无关模式下也被事件驱动重建** `[源码]`
   `editor-change`（1273）无论当前 tab 是否 `includeCurrentNote`、是否 `related`、是否有附件都会排程 `rebuildContextPack`；`collectContextSources`（3520-3639）会重新读取当前笔记全文（`editor.getValue`）或附件/关系笔记，并触发 `renderAttachments`/`renderContextInspector`/`refreshSendButton`（3641-3667）。大笔记 + 频繁选区变化下存在重复整文拷贝与 DOM 重建（`[源码]`，性能量级 `[推测]`）。
6. **会话快照写放大** `[源码]`
   草稿每次 `oninput` 走 350ms 去抖 `scheduleSessionSnapshot`（`ObsidianT3CodeView.ts:832-843,2872-2879`），保存时 `JSON.stringify(snapshot.tabs)` 做签名（2885），`saveSessionSnapshot` 以 `maxDraftChars: Infinity` 保留完整草稿（`main.ts:136-146`），`persistData` 每次把 settings + 所有 snapshots + knowledgeSessions(≤200，`knowledge-sessions.ts:24`) + editAuditLog(≤100) 整体 `saveData`（`main.ts:55-62`）。最多 8 个 tab、超大草稿时每次停顿都全量 JSON 序列化并落盘（上限只在加载路径 `session-snapshot.ts:6` 生效）。
7. **定时器/监听器总体清理良好，残留少量缺口** `[源码][测试缺口]`
   良好项：`onClose` 清 `elapsedTimer`（490-491）、`flushSessionSnapshot` 清 `snapshotTimer`（2866-2869）、`abortTab` 与 `disposeRow` 释放订阅/组件（494-497,650-659）；`T3Rpc` 心跳/超时在 close 清理（`rpc.ts:56-76`）；CLI 轮询经 `pollerCancels`/AbortSignal 清理（`cli-backend.ts:62-65,242-259`）；`rpc-backend` `reconnectTimer` 在 disconnect 清理（829-835）。残留：`contextRefreshTimer` 未在 `onClose` 清除（254,479-498），虽回调检查 `visible`/`activeTab`（3421,3642）仅多一次空转；`metadataCache.on('changed')` 以 WeakSet 每 App 只注册一次（`obsidian-index.ts:121-137`），随 App 生命周期不泄漏。视图级 `registerEvent`/`registerDomEvent` 依赖 Obsidian `Component` 卸载清理，但测试桩把 `registerEvent` 设为空操作（`tests/sidebar-view.test.ts:631`），重复 `onOpen/onClose` 场景没有监听器计数断言。
8. **启动与刷新频率合理** `[源码]`
   `main.ts:150-185` `onload` 只做 `loadData` + 清洗 + 注册 view/设置页/面板/4 个命令，无网络、无定时器、无索引构建；后端连接在打开视图后 `onOpen`→`backendChanged`→`check()`（440-476,2923-2986）才发起。模型/能力目录仅在连接时拉取（`backend-manager.ts:172-177`）及服务端事件触发的 `getProviders(false)`（`rpc-backend.ts:490-492`），刷新按钮手动调用 `refreshProviders`（`ObsidianT3CodeView.ts:2402-2405`），无轮询；线程列表只在连接/发送/手动/打开历史时刷新（1976-2000），`CLI` 降级仅对打开的线程 1.6s 轮询（`cli-backend.ts:153-214`）。启动风险主要是 `loadData` 体积随快照/草稿增大（与第 6 条相关，`[推测]`）。

## 3 可优化机会（收益 / 成本）

| 机会 | 收益 | 成本/风险 |
|---|---|---|
| A. `verify-bundle` 增加软告警阈值（如 ≥90%/95% 门禁即输出 warning，仍只在超限时失败）并输出各模块 metafile top 贡献 | 提前暴露触顶风险，避免“发布前被迫提额”；零运行时影响 | 低：改 1 个脚本 + 测试，需注意 CI 日志可读性 |
| B. `styles.css` 构建期压缩（esbuild 已为 devDependency，无需新依赖） | 直接 -8.5KB（-15.7%）样式体积与解析量；可顺势纳入体积报告 | 低-中：需把 `styles.css` 改为构建产物或单独 `scripts/build-css.mjs`，更新 `build`/CI/`release.yml` 产物校验 |
| C. 提及搜索优化：异步查询 100–150ms 去抖；在缓存索引中保存按 mtime 预排序列表；按需缓存规范化字段或避免每次 `toLocaleLowerCase` 重算 | 降低每次按键 pause 的主线程开销（当前稳态 14/34–80ms），5,000 笔记体验更稳 | 低（去抖+预排序）到中（预计算字段增加约 5k 笔记内存）；与原断言兼容 |
| D. 流式渲染合并：在 RPC 层或视图层用 rAF/80–120ms 合并 ThreadDetail 通知，只对变化消息做 `renderMessages` 增量更新；将 `renderTurnItems`/审批卡/控件更新移入合并帧 | 长会话流式时大幅减少 DOM 遍历与布局抖动 | 中：触及 `rpc-backend`/`store`/视图与大量既有测试，需严格回归；可能改变测试时序 |
| E. 索引增量更新：订阅按文件 `changed` 事件仅重建受影响记录（含反向链接受影响集），或限制全量重建频率（如 ≥1s 节流 + 下次搜索时补建） | 消除编辑/选区变化触发的 100ms 级主线程卡顿 | 中-高：链接/反链跨文件依赖复杂，需新增测试；节流方案较保守（中低风险） |
| F. 上下文刷新裁剪：仅当 tab 依赖编辑器内容/选区或关系模式时才响应 `editor-change`/`selectionchange`；按 mtime/revision 复用上次读取；渲染前比较签名 | 大笔记/高频选区变化下减少整文读取与 DOM 重建 | 低-中；需保证上下文 Inspector 状态仍即时准确 |
| G. 快照/持久化合并：保存前跳过仅空白变化；大草稿下增加更长空闲去抖或分字段签名；为 `data.json` 增加体积/写入耗时观测 | 减少 350ms 一次的全量落盘，降低磁盘与主线程序列化压力 | 中：不可截断用户草稿（避免破坏恢复功能）；需测试覆盖 |

不做建议：拆分动态 chunk（ADR-0007 已评估兼容风险）、引入新运行时依赖、为省体积删减已有交互功能。

## 4 建议 BACKLOG 任务（7 项评分 + Priority 公式）

`Priority = 用户价值 × 影响范围 × 证据可信度 × 定位契合度 / (开发成本 + 维护成本 + 风险)`，各维 1–5 分（证据可信度：实测 5、源码 4、文档/推测 2–3）。

| # | 任务 | 用户价值 | 影响范围 | 证据 | 契 合 | 开发 | 维护 | 风险 | Priority |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 包体积预警 + metafile 贡献报告（软告警 90%/95%，不改硬门禁语义） | 3 | 4 | 5 | 4 | 1 | 1 | 1 | **80.0** |
| 2 | 提及搜索稳态优化（异步去抖 + 预排序缓存 + 进一步规范化缓存评估） | 4 | 3 | 4 | 5 | 2 | 1 | 2 | **48.0** |
| 3 | 流式渲染合并与消息增量更新（长会话） | 4 | 4 | 4 | 4 | 3 | 2 | 2 | **36.6** |
| 4 | 上下文刷新按需触发与读取复用 | 3 | 3 | 4 | 4 | 2 | 1 | 1 | **36.0** |
| 5 | 性能回归测试补强：节流/合并渲染、5k 稳态 p95、监听器与 `contextRefreshTimer` 清理断言 | 3 | 3 | 4 | 4 | 2 | 1 | 1 | **36.0** |
| 6 | Vault 元数据索引增量化/节流重建（含跨文件反链一致性测试） | 4 | 3 | 4 | 5 | 3 | 3 | 3 | **26.7** |
| 7 | `styles.css` 构建期压缩流水线（预计 -8.5KB） | 2 | 2 | 5 | 3 | 2 | 1 | 2 | **12.0** |

说明：任务 1、3、5 可直接服务于当前 7.4% 余量与长会话目标；任务 2、4 收益来自源码与合成基准，建议先加基准测试再改实现；任务 6 成本最高，待实证主线程卡顿后实施。快照写放大（§2.6）建议在任务 5 中先补观测，再决定是否单列。

## 5 未验证问题

- 真实 5,000 笔记 Vault（`metadataCache.getFileCache`/`cachedRead` 真实耗时、`'changed'` 频率、单次编辑重建实际主线程阻塞时长）未测；本轮只用合成数据与测试桩（`[推测]`）。
- 真实 T3 Server 流式 chunk 频率、长 transcript（数百条消息）下 `renderMessages`/`syncRowActions` 实际帧耗时未测。
- Obsidian 宿主在 `ItemView.onClose` 时是否必然卸载 `Component` 从而清理 `registerEvent/registerDomEvent`；测试桩未验证重复 open/close 是否叠加监听器。
- `data.json` 在大草稿（数 MB）场景的实际写入耗时与 Vault 同步影响未测。
- `styles.css` 未做未使用选择器分析；minify 对 Obsidian 主题变量/hack 选择器兼容性未做桌面验证。
- `main.js` 实际启动解析耗时、内存增量未做 Obsidian 隔离测试库实测（本轮未启动桌面应用）。
- ADR-0009 的“约 272 KB”与实测 273,020 B 存在约 1KB 表述差异，属文档精度问题；历史 `main.js` 未入库，无法从 git 直接复核历次体积序列。
