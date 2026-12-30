# Context Injection Evaluation Round 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复 Obsidian 会话恢复时丢失 Related 上下文排除选择的问题，并建立可复现的上下文注入与缓存评测契约。

**Architecture:** 保持现有混合注入策略。线程级身份继续通过 `thread.create` 发送，每轮 prompt 与 Context Pack 继续通过 `message.dispatch` 发送。Obsidian session snapshot 增加经过限制和净化的 `excludedContextPaths`，恢复时重新构造 `Set`，不改变 T3 协议或 provider session 行为。

**Tech Stack:** TypeScript, Vitest, Obsidian API mocks, agent-browser 0.45.0, Node.js 22 evaluation scripts.

**Spec:** `docs/superpowers/specs/2026-12-29-context-injection-evaluation-design.md`

## Global Constraints

- 只使用隔离 `test-vault` 验证桌面交互。
- Bug 修复必须先写能稳定复现的失败测试。
- 不新增运行时依赖，不修改 T3 Orchestration Protocol v2。
- 不把 `cachedInputTokens` 描述为内部 KV cache 的直接测量。
- 完成阶段更新 `docs/STATUS.md`、`docs/autonomous-dev/EVALUATION.md` 和 UX issue ledger。

## Review Focus

- 旧快照没有 `excludedContextPaths` 时仍然能恢复。
- 路径重复、空路径、过长路径和非字符串值不会进入快照。
- 清空上下文后排除集合被清除，重新选择 Related 模式不会保留旧排除。
- 当前笔记路径与 Related 来源同路径时不会出现重复 Context Pack item。
- 重启恢复后的排除结果与发送前 Context Pack 保持一致。

### Task 1: Persist Related context exclusions

**Files:**
- Modify: `src/ui/session-snapshot.ts`
- Modify: `src/ui/ObsidianT3CodeView.ts`
- Test: `tests/session-snapshot.test.ts`
- Test: `tests/sidebar-view.test.ts`

**Interfaces:**
- `PersistedTabSnapshot.excludedContextPaths?: string[]`
- `sanitizeSessionSnapshot()` returns unique, bounded, non-empty relative paths.
- `ObsidianT3CodeView.restoreTabsFromSnapshot()` rebuilds `SidebarTab.excludedContextPaths` as a `Set`.

- [ ] **Step 1: Write the failing snapshot sanitizer test**

  Add a test with duplicate paths, empty values, non-string values and an overlong list. Assert only unique bounded paths remain.

- [ ] **Step 2: Run the focused test and verify it fails**

  Run `npm test -- tests/session-snapshot.test.ts -t "excluded"`.
  Expected result is a failure because the snapshot schema currently drops the field.

- [ ] **Step 3: Implement snapshot sanitization**

  Add a bounded sanitizer beside `sanitizeNotePaths()`. Preserve backward compatibility when the field is absent.

- [ ] **Step 4: Run the focused test and verify it passes**

  Run `npm test -- tests/session-snapshot.test.ts -t "excluded"`.

- [ ] **Step 5: Write the failing view round-trip test**

  Seed a restored Related tab with an excluded path, capture the snapshot, restore it in a new view, rebuild the Context Pack and assert the excluded source is absent.

- [ ] **Step 6: Run the focused view test and verify it fails**

  Run `npm test -- tests/sidebar-view.test.ts -t "excluded context"`.

- [ ] **Step 7: Implement capture and restore**

  Persist `tab.excludedContextPaths` only when non-empty and restore it before the first context rebuild.

- [ ] **Step 8: Run focused tests and full test suite**

  Run `npm test -- tests/session-snapshot.test.ts tests/sidebar-view.test.ts`, then `npm test`.

- [ ] **Step 9: Commit**

  Use `fix(context): persist related context exclusions across session restore`.

### Task 2: Context injection contract and evaluation record

**Files:**
- Create: `docs/autonomous-dev/research/2026-12-29/context-injection-contract.md`
- Create: `docs/ux-audit/context-injection-issue-ledger.md`
- Modify: `docs/autonomous-dev/EVALUATION.md`
- Modify: `docs/STATUS.md`

- [ ] **Step 1: Record the source-level injection map**

  Identify thread-create fields, per-turn fields, persisted session fields and UI-only state with file and line references.

- [ ] **Step 2: Record the verified issue**

  Include reproduction steps, root cause, expected behavior, test names and the fix commit.

- [ ] **Step 3: Record evaluation limitations**

  State that provider prompt-cache counters are observable only when T3 returns them. Internal provider KV cache cannot be directly measured from the plugin.

- [ ] **Step 4: Update status and issue count**

  Add this round to `docs/STATUS.md` and increment only the verified, fixed issue count.

### Task 3: Verification and independent review

- [ ] Run `npm run typecheck`.
- [ ] Run `npm run lint`.
- [ ] Run `npm run lint:obsidian`.
- [ ] Run `npm run test:coverage`.
- [ ] Run `npm run build` and `node scripts/verify-bundle.mjs`.
- [ ] Run `npm run scan:secrets` and `git diff --check`.
- [ ] Use the isolated `ux007-30324b4af461` agent-browser session to verify the context UI and snapshot restore path without touching the real Vault.
- [ ] Dispatch an independent read-only code review before claiming the round complete.

## 后续轮次与验收

以本轮 100 个可复现问题为上限，按独立根因归入台账。每个问题先记录产品入口与期望，写失败用例并运行，再以最小改动修复、复跑同一组及所属模块全部测试。按模块检查重叠，集成后运行 Task 3 的完整门禁、真机回测与独立审查。所有任务均在已隔离的分支进行，保留 RPC-only 和原有接口。按现有行为查错，需求变化另记设计讨论项。

### Task 4: Obsidian 索引与关系来源

文件范围为 src/context/obsidian-index.ts、src/context/retrieval.ts、tests/obsidian-index.test.ts、tests/retrieval.test.ts。

从实际 @ 提及、关系候选、二跳理由、按文件刷新与缓存失效出发。核对近邻、同名、标签、重复边、排除项和引用。可查 Obsidian 本地类型。覆盖大库性能与返回顺序，避免读未选中或已排除正文。

先给出按文件与顺序的实施计划和明确验收断言，运行红测，修正后运行该模块测试与类型检查。报告区分独立根因、同根因边界样例和未证实的猜想，列出每一项的触发条件、修复及对应测试。

### Task 5: 用量投影与缓存数字

文件范围为 src/t3/protocol-v2.ts 的用量解析和聚合、src/ui/sidebar-model.ts 的用量部分、src/ui/usage-gauge.ts、tests/protocol-v2.test.ts、tests/sidebar-model.test.ts、tests/usage-gauge.test.ts。

检查过期事件、切换 provider thread、会话聚合、缺失或部分用量、缓存命中分母、压缩转移、异常数值，逐项对照本地上游源码和 UI。用已知数值确保统计可信。

先给出按文件与顺序的实施计划和明确验收断言，运行红测，修正后运行该模块测试与类型检查。报告区分独立根因、同根因边界样例和未证实的猜想，列出每一项的触发条件、修复及对应测试。

### Task 6: 笔记编辑与上下文写回

文件范围为 src/editing/apply.ts、src/editing/proposals.ts、tests/editing.test.ts。

针对选区、插入、章节、代码围栏、块锚点、换行、Properties、创建与关联笔记，复现变更前后和异步审批中的错写、内容丢失或定位失效。只能用临时测试目录及合成数据，所有编辑保留现有显式审批与版本保护。

先给出按文件与顺序的实施计划和明确验收断言，运行红测，修正后运行该模块测试与类型检查。报告区分独立根因、同根因边界样例和未证实的猜想，列出每一项的触发条件、修复及对应测试。

### Task 7: 本地会话恢复与知识关联

文件范围为 src/ui/session-snapshot.ts、src/sessions/knowledge-sessions.ts、tests/session-snapshot.test.ts、tests/knowledge-sessions.test.ts。

验证会话快照和知识会话真实恢复，重点检查合法模型 ID、草稿、绑定、来源过滤、上下文模式、顺序、错误归属。保留已实现的 CTX-001 手动排除恢复，验证旧数据和隐私边界。使用既有字段和公开函数。

先给出按文件与顺序的实施计划和明确验收断言，运行红测，修正后运行该模块测试与类型检查。报告区分独立根因、同根因边界样例和未证实的猜想，列出每一项的触发条件、修复及对应测试。

### Task 8: Context Pack 与历史回显

文件范围为 src/context/context-pack.ts、tests/context-pack.test.ts。

审计预算、码点完整性、序列化与解析往返、历史中标记形似用户输入、解析歧义、版本、不可读及截断状态。确保正常入口的修复，保持现有 envelope v1 格式和原有导出。支持复用生产序列化器做本机 Node 离线评测，按 CTX-016 保持同一会话内等价包的边界稳定。

先给出按文件与顺序的实施计划和明确验收断言，运行红测，修正后运行该模块测试与类型检查。报告区分独立根因、同根因边界样例和未证实的猜想，列出每一项的触发条件、修复及对应测试。

### Task 9: 侧栏与真机评测

文件范围为 src/ui/ObsidianT3CodeView.ts、tests/sidebar-view.test.ts、styles.css、esbuild.config.mjs。

修正 Vault 修改后可见来源失效、Windows 绝对路径、跨轮锚点、恢复与重试、模式和绑定、异步竞态及键盘体验。原构建距包体上限 158 B，评估生产压缩自有私有成员，保护宿主与协议字段，保持 288 KiB 门禁。用 agent-browser 实测 test-vault。

先给出按文件与顺序的实施计划和明确验收断言，运行红测，修正后运行该模块测试与类型检查。报告区分独立根因、同根因边界样例和未证实的猜想，列出每一项的触发条件、修复及对应测试。

### Task 10: DeepSeek 评测与归因

文件范围为 scripts/eval/t3-eval.mjs、tests/t3-eval.test.ts、评测记录。

复用生产 Context Pack，比较新线程、同线程重复、正文变更、路径、选区、移除。按轮校验确切期望、输入与缓存计数、首次非空内容延迟、总时长和清理。只送合成探针。

先给出按文件与顺序的实施计划和明确验收断言，运行红测，修正后运行该模块测试与类型检查。报告区分独立根因、同根因边界样例和未证实的猜想，列出每一项的触发条件、修复及对应测试。

## 执行顺序与批次验收

1. 生产包。现有 verify-bundle 对 296403 B 失败。先在 tests/verify-bundle.test.ts 固定私有字段、外部同名、动态字符串与宿主字段的边界，再在 scripts/private-view-properties.mjs 生成仅限该视图私有成员的名单，esbuild.config.mjs 仅在生产构建启用。验收为小于 294912 B、真实插件可启动并操作、协议和公共方法名原样可用。
2. 评测。先给 tests/t3-eval.test.ts 增加严格匹配、缺测、分母、首内容和重复试次断言，再在 scripts/eval/ 下复用生产序列化与现有 T3 线程清理。至少对照同问重复、正文变更、只传路径、移除、选区和无来源，逐轮可核验来源数、大小、正确性与 provider 计数。
3. 检索。先用 tests/obsidian-index.test.ts 与 tests/retrieval.test.ts 的合成图固定自环、别名、重复边、二跳、重命名、缓存、排除、锚点，再修 src/context/ 下对应模块。逐例校验实际路径、排序、读正文次数与理由。
4. 注入与快照。由 tests/context-pack.test.ts、tests/session-snapshot.test.ts、tests/knowledge-sessions.test.ts 先验证旧版、边界值、路径、恢复身份和去重，再修对应生产模块。确保合法原文和旧快照可往返，错误数据不切换到别的笔记或线程。
5. 侧栏与编辑。按选区、手动引用、自动引用、绑定、切换、延迟完成、真实点击及键盘顺序验证 tests/sidebar-view.test.ts、tests/styles.test.ts、tests/editing.test.ts。逐批修视图、样式、编辑模块，检查实际发送的 envelope、审批前后和写入目标，失效操作写入次数必须为零。
6. 用量与历史。先在 tests/protocol-v2.test.ts、tests/sidebar-model.test.ts、tests/usage-gauge.test.ts 与历史投影测试中固定异常与切换场景，再修协议归约及 UI。计数与已知合成序列一致，漏报时隐藏不可定义的比率。
7. 每批回归后更新台账、状态和研究记录。最后完整重跑测试、覆盖率、构建、真机与只读审查，合并同一根因，按独立缺陷计数。

### Task 11: 断线、重试与输入的真机回归

1. 在 tests/sidebar-view.test.ts 中用可真正取消的订阅验证自动重连、终态断开和视图关闭。恢复后收到一条增量消息，监听器始终只有一个，关闭后为零。草稿、引用均保留。未同步时可点击审批数为零。
2. 在 tests/rpc-backend.test.ts 中复现重连后的首个增量、HTTP 补快照期间的失效审批、订阅失败以及服务重启。恢复同步标记前审批派发数为零，恢复后为一。同一服务可刷新版本与能力，origin 或 environment 变化时旧订阅与写入迁移数为零。
3. 红测后依次修改 src/ui/ObsidianT3CodeView.ts 与 src/t3/rpc-backend.ts，在原有 RPC 协议和重试预算内恢复，逐组跑全文件。以本地 HTTP/WS 测试服务验证重启，以隔离 Vault 中插件自己的 socket 验证掉线和重试。
4. 用 agent-browser 记录隔离 Obsidian 输入事件、联想状态、读屏名称和颜色。在 tests/sidebar-view.test.ts、tests/styles.test.ts 中覆盖实际触发路径。修正视图与 styles.css，要求单字符 @ 输入能打开联想，邮箱、输入法中间态不误触，Shift+Enter 可换行，已恢复文字对比度至少 4.5。
5. 检查构建产物与隔离插件哈希，按差异同步并重载隔离页。记录故障前后订阅数、遮挡与可达性、草稿和引用状态。将实测与用户截图可推断的范围分别记录在 docs/autonomous-dev/RESEARCH.md。
