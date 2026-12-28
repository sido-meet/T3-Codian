# 连接与会话生命周期状态模型实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 RPC/CLI 后端管理增加可测试的 lifecycle generation 和 request token，阻止过期连接与运行请求覆盖当前状态。

**Architecture:** 新增纯函数模块 `src/t3/lifecycle.ts`，只负责 generation/token 创建、状态转移和过期判定。`T3BackendManager` 使用 manager generation 守护连接流程，`T3Store` 使用 request token 守护 pending dispatch 的终态提交。现有 RPC 订阅 generation 和侧栏 tab revision 保持不变。旧连接调用以 `LifecycleSupersededError` 结束，不能清理共享 backend 的新连接。

**Tech Stack:** TypeScript 5.x、Vitest 3.x、现有 `T3BackendManager`、`T3Store` 和 RPC/CLI 后端接口。

**Spec:** [docs/superpowers/specs/2026-12-26-session-lifecycle-design.md](../specs/2026-12-26-session-lifecycle-design.md)

## Global Constraints

- 不修改 T3 Code 远程协议。
- 不在插件内启动 T3 服务。
- 不改变 RPC 优先、CLI 降级和远程连接安全策略。
- 不改变 Vault 只读边界和用户显式写入规则。
- 不在本阶段重写 `ObsidianT3CodeView`。
- 所有生产代码必须先有失败测试。
- 完成阶段必须更新 `docs/STATUS.md`。

## Review Focus

- 并发 `connect()` 的较早结果完成后不能覆盖较新的连接状态。由 `tests/backend-manager.test.ts` 的替代连接测试覆盖。
- 旧 request 的成功或失败完成不能清除新 request 的 pending 状态。由 `tests/lifecycle.test.ts` 和 store 集成测试覆盖。
- 取消、未确认和重复终态事件必须幂等。由 `tests/lifecycle.test.ts` 覆盖。
- `dispose()` 后的连接完成不能恢复 backend 或 store。由管理器回归测试覆盖。
- `pairWithCode()` 作为新的连接入口推进 generation，RPC 自动重连不推进 manager generation。由管理器测试覆盖。
- 现有 RPC 重连、CLI 回退和 uncertain write 行为不能改变。由现有全量测试和新增回归测试共同覆盖。

---

### Task 1: 建立纯函数 lifecycle 契约

**Files:**
- Create: `src/t3/lifecycle.ts`
- Test: `tests/lifecycle.test.ts`

**Interfaces:**
- Produces `createLifecycleGeneration()` and `isCurrentGeneration(current, candidate)`.
- Produces `createRequestToken(generation, threadId, requestId, messageId)` and `isCurrentRequest(current, candidate)`.
- Produces `LifecycleSupersededError` and `reduceRequestLifecycle(state, event)` for `idle`, `sending`, `uncertain`, `committed`, `cancelled`, and `failed` states.

- [ ] **Step 1: Write the failing tests**

  Add tests for generation identity, request token identity, stale token rejection, valid transitions from `sending` to `committed`, `uncertain`, `cancelled`, and `failed`, `uncertain` retry to `sending`, plus idempotent duplicate terminal events.

- [ ] **Step 2: Run the focused test and verify it fails**

  Run `npm test -- tests/lifecycle.test.ts`. Expected result is a module or symbol failure because `src/t3/lifecycle.ts` does not exist yet.

- [ ] **Step 3: Implement the minimal pure functions**

  Keep the module free of Obsidian, timers, network calls, and mutable singleton state. Terminal states must remain terminal, and a request event with a different token must return the original state unchanged.

- [ ] **Step 4: Run focused and full tests**

  Run `npm test -- tests/lifecycle.test.ts`, then `npm test`. Both must pass.

- [ ] **Step 5: Commit**

  Use `git commit -m "feat(lifecycle): add request state model"`.

### Task 2: Protect manager connection generations

**Files:**
- Modify: `src/t3/backend-manager.ts`
- Test: `tests/backend-manager.test.ts`

**Interfaces:**
- `T3BackendManager.connect()` creates a new manager generation before any await.
- Internal connection helpers accept the generation they were started under and stop before mutating `activeBackend` or `T3Store` when it is stale.
- `dispose()` invalidates all in-flight manager work.

- [ ] **Step 1: Write the failing concurrency tests**

  Add a test that starts two connects, resolves the newer connect first, then resolves the older connect. Assert that the newer backend and connection phase remain active and the older call rejects with `LifecycleSupersededError`. Add a test that calls `dispose()` while connect is pending and asserts no later completion restores a connected state. Add a pairing test that confirms `pairWithCode()` invalidates a previous connect.

- [ ] **Step 2: Run the focused tests and verify they fail**

  Run `npm test -- tests/backend-manager.test.ts`. Expected result is that the older completion currently overwrites the newer manager state or restores state after dispose.

- [ ] **Step 3: Implement generation guards**

  Add a private monotonically increasing generation and a small `isCurrentGeneration` guard. Check it after every asynchronous connect, provider load, thread load, fallback connect, and before each store/backend mutation. Preserve current error messages and RPC/CLI selection behavior.

- [ ] **Step 4: Run focused and full tests**

  Run `npm test -- tests/backend-manager.test.ts`, then `npm test`. Both must pass.

- [ ] **Step 5: Commit**

  Use `git commit -m "fix(backend): ignore stale connection completions"`.

### Task 3: Guard pending dispatch terminal updates

**Files:**
- Modify: `src/t3/store.ts`
- Modify: `src/t3/backend-manager.ts`
- Test: `tests/store.test.ts`
- Test: `tests/backend-manager.test.ts`

**Interfaces:**
- `PendingDispatch` stores a lifecycle request token or equivalent generation metadata.
- Store completion helpers only clear or transition the matching current request.
- Existing uncertain-write retry keeps the exact `commandId` and `messageId` behavior.

- [ ] **Step 1: Write failing stale-completion tests**

  Add a store test where request A is pending, request B replaces the same thread state, and request A completion is ignored. Add a manager test for a delayed send completion after a newer send begins.

- [ ] **Step 2: Run focused tests and verify they fail**

  Run `npm test -- tests/store.test.ts tests/backend-manager.test.ts`. Expected result is that an old completion clears or modifies the newer pending state.

- [ ] **Step 3: Implement token-aware pending updates**

  Add the smallest store API needed to compare the request token before terminal updates. Keep `commandId` as the request ID, include `messageId` in the token, and preserve it across uncertain-write retries. Do not change public backend command IDs or replay semantics.

- [ ] **Step 4: Run focused and full tests**

  Run `npm test -- tests/store.test.ts tests/backend-manager.test.ts`, then `npm test`.

- [ ] **Step 5: Commit**

  Use `git commit -m "fix(dispatch): ignore stale terminal updates"`.

### Task 4: Documentation and complete verification

**Files:**
- Modify: `docs/STATUS.md`
- Modify: `docs/adr/README.md`
- Modify: `docs/superpowers/specs/2026-12-26-session-lifecycle-design.md` when implementation decisions differ

- [ ] **Step 1: Update project status**

  Record Issue #112 progress, files changed, and exact local verification results. Do not claim remote CI or PR completion before those checks run.

- [ ] **Step 2: Run the full verification gate**

  Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:coverage`, `npm run build`, and `npm run scan:secrets`.

- [ ] **Step 3: Inspect the final diff**

  Run `git diff --check`, `git status --short`, and inspect all changed files for unintended protocol, Vault, or generated-file changes.

- [ ] **Step 4: Request an independent code review**

  Review the complete branch against Issue #112, the design doc, and this plan. Resolve any high or medium findings before creating a PR.

### 第一阶段复核计划

1. 将 PR #111 已审查的侧栏历史刷新及重试测试修复同步到本分支，保持提交可追溯。复核 `tests/sidebar-view.test.ts` 的关闭、重连和草稿恢复用例。
2. 在 `tests/backend-manager.test.ts` 暂停断开连接，先完成下一次连接，再结束旧清理。验收要求为当前连接和列表不变，旧失败不再启动 CLI 或覆盖远程状态。只有复现后才修改 `src/t3/backend-manager.ts`。
3. 在同一测试文件控制发送和服务端核查的完成顺序。旧请求不得复活已清空的记录、覆盖同命令的新消息，或根据上一次连接的核查结果清除、重放消息。正常重试继续复用原消息 ID。按失败用例收紧管理器和 `src/t3/store.ts` 的条件更新。
4. 在 `tests/rpc-backend.test.ts` 用可控的目录解析、RPC 请求、订阅和连接替换验证传输层。新连接的 socket、项目根目录和历史游标应保持有效。旧连接的分步发送不得继续在新连接上执行。只修复有回归用例证明的 `src/t3/rpc-backend.ts` 异步边界。
5. 运行双平台完整门禁，确保生产包小于 294,912 B。更新 `docs/STATUS.md` 和 PR #113 实际验证数据，独立审查通过后推送。错误分类、审批恢复与控制器迁移仍属后续工作。

### 第一期复审验收

- 用 `tests/rpc-backend.test.ts` 的模拟传输复现首条消息等待确认期间切换 CLI、切换服务再重试、两次自动重连先后完成和分页期间收到实时更新。管理器、RPC 与 Store 必须保留待核查线程 ID，仅允许在原服务、环境和项目核查重试。稳定连接只能有一份 shell 订阅，已删除或更新的会话不能被较早的分页结果还原。
- 用 `tests/auth.test.ts` 和 `tests/rpc-backend.test.ts` 控制会话续签、配对和断开的顺序，验证 `src/t3/auth.ts` 的旧操作不能替换新会话或复活已清空的会话。只用内存夹具，不改配对协议或授权策略。
- 在 `tests/lifecycle.test.ts` 验证发送中及未确认状态均可进入已完成、已取消、失败三个终态，且所有后续事件保持终态。维护默认超时和现有体积门禁。

### 第一期复审执行记录（2026-12-26）

- [x] 为待确认线程、服务身份、并发传输尝试、鉴权续签和历史分页实时事件补充稳定失败回归测试。
- [x] 完成 `RpcBackend`、`T3BackendManager`、`T3AuthManager` 和历史 shell 合并逻辑修复，保留同服务重试并阻止跨服务重放。
- [x] 运行 44 个测试文件、610 条测试，语句覆盖率 89.26%；类型检查、lint、生产构建、密钥扫描和生产依赖审计通过。
- [x] 独立只读复审完成，未发现 blocker 或 major；复审者复跑 typecheck、全量测试和 `git diff --check` 均通过。
- [x] 提交 `28f3f86` 并推送 PR #113，三个远程检查均通过。合并仍由用户执行。

### 第一期第二轮复审计划（2026-12-27）

1. 复跑类型检查与三个后端测试文件，恢复 `src/t3/rpc-backend.ts` 订阅回调缺失的传输尝试标识，撤销测量包体留下的构建配置空行。
2. 用 `tests/backend-manager.test.ts` 覆盖侧栏空项目 ID、同服务项目未解析或切换、核查期间身份改变及过期分页。修改 `src/t3/backend-manager.ts`，以实际发送项目保存待确认记录，核查前后验证身份，保留同项目原 ID 重试。
3. 用 `tests/auth.test.ts` 与 `tests/rpc-backend.test.ts` 控制配对、重连和 HTTP 401 的顺序。调整 `src/t3/auth.ts` 及 RPC，旧请求不能续签，失败的配对不能清空仍然有效的原会话。
4. 在 RPC 测试中交错发送快照、实时项目与线程事件、分页及异步目录解析。只允许当前传输和最新项目解析写入，合并按记录序号保留更新及删除状态，项目切换后丢弃旧分页和计数。
5. 补全 `tests/sidebar-view.test.ts` 中重试所需的 RPC 服务与项目身份。在 `tests/rpc-backend.test.ts` 中暂停首条消息订阅和 HTTP 正文读取，验证自动重连或项目改变不能触发跨连接派发、过期核查或旧会话同步。只在复现后调整 `src/t3/rpc-backend.ts`，保留同一项目重试所需的线程 ID。
6. 在 RPC、鉴权测试中让配对与显式连接、自动重连及其他环境的签发交错。显式连接应优先于尚未完成的配对，同环境签发可共用，跨环境不能复用。配对失败后原连接仍能按现有次数限制恢复。仅修复测试复现的鉴权与重连问题。
7. 用 `tests/rpc-backend.test.ts` 验证同序号完整快照、配置失败后迟到的历史列表、握手时掉线及重试上限。在 `src/t3/rpc-backend.ts` 统一清理与传输失效，失败连接不能再发布数据或重置重试次数。
8. 复用管理器与 RPC 中的重复处理，保留协议、构建目标及 294,912 字节硬上限。验证 lint、typecheck、完整测试、覆盖率、构建、Obsidian lint、密钥扫描、生产依赖审计和差异检查。更新 `docs/STATUS.md`，独立只读复审通过后推送已有 PR #113，核对远程检查并由用户合并。

### 第一阶段第二轮补充验收（2026-12-27）

1. 在 `tests/backend-manager.test.ts` 用模拟时钟驱动真实 CLI 轮询，分别让发现服务和配对码兑换失败。两个分支都要把后续完成状态送到 Store 和监听器。成功替换后不能继续接收旧事件。复现后在 `src/t3/backend-manager.ts` 将订阅失效时机与配对尝试分开，保持连接操作序号单调递增。
2. 在 `tests/rpc-backend.test.ts` 让另一个线程的实时更新先于完整快照返回。快照中的新项目应出现在实际的 `thread.create` 中，较新的会话与删除记录保留，缺席的旧记录移除。补测较旧完整快照、增量和历史游标。复现后在 `src/t3/rpc-backend.ts` 分开记录完整快照序号和续传进度，逐条保留更新。
3. 在同一文件验证未改变项目和分页位置的重新解析会维持同一游标，切换到分页参数相同的其他项目仍替换游标。以此保证侧栏加载状态不会被无关更新重置。
4. 使用模拟路径解析验证本地项目别名更换后，管理器应返回当前已确认的根目录。尚未匹配时只使用本地 Vault 路径。若复现旧路径残留，在 `src/t3/backend-manager.ts` 读取当前连接的根目录，保留远程路径隔离和已有并发连接用例。整个测试只比对字符串。
5. 在 `tests/sidebar-view.test.ts` 用两个可控请求切换游标。新游标立即可用，旧请求不能把错误或加载状态传给新请求，同游标的真实错误仍可重试。只调整 `src/ui/ObsidianT3CodeView.ts` 的分页请求状态，继续通过 Store 订阅显示会话列表，保持布局与交互入口不变。
6. 在 `tests/auth.test.ts` 分别暂停配对码兑换和会话校验。清除凭据后过期的配对必须拒绝返回会话、缓存保持为空，已取消的兑换不得再发起会话校验。在复现后调整 `src/t3/auth.ts` 的兑换与校验边界。
7. 在 `tests/rpc-backend.test.ts` 切换服务环境并重新打开同名线程。新连接不应自动发送旧订阅或沿用旧详情，旧的取消操作也不能关闭新订阅。复现后调整 `src/t3/rpc-backend.ts` 的显式连接清理，保留同一连接自动重连的续传序号、待确认消息与原始命令 ID。
8. 在 `tests/rpc-backend.test.ts` 重放 HTTP 和订阅先后返回的同序号完整快照，验证缺席线程和项目被移除、保留的记录可更新、同序号实时变更与删除仍然优先。补测相同序号的历史页与活动线程详情。先确认失败，再在 `src/t3/rpc-backend.ts` 按数据来源决定同序号记录是否可被完整快照替换。复跑原有增量续传和历史分页测试，重新执行全量验证和独立复审。
9. 在同一文件延续分页场景，分别使完整快照与历史页或后续计数同序号。与历史页同序号时保留已加载的会话和游标。快照更新且省略了先前加载的历史时，游标须能重新加载这些会话，不能因计数较新而跳过它们。

### 第一阶段第二轮复审执行记录（2026-12-27）

- [x] 先复现再修复过期分页、项目匹配乱序、旧快照覆盖实时事件、重连期间跨连接派发、旧鉴权请求及响应正文迟到问题。同步侧栏测试中的 RPC 身份和设计文档的错误处理范围。
- [x] 用模拟时钟验证加载配置期间反复断线的情况。32 秒内创建的连接从 43 个降至初始连接加 5 次重试，耗尽通知只触发一次。
- [x] 复现并修复完整快照被无关事件丢弃和配对失败后丢失 CLI 完成状态的问题。补测分页游标、配对中断、目录别名和显式换连接，确认旧订阅无法干扰新连接。
- [x] 独立复审指出同序号完整快照未替换旧记录。回归测试先复现残留线程、目录未更新和实时标题回退，再按来源及序号合并。另验证计数比历史页更新时不会跳过已被移除的页面。
- [x] 本地 lint、类型检查、44 个测试文件共 670 个用例及覆盖率复跑通过。语句覆盖率为 89.57%，分支覆盖率为 82.87%。以种子 112 打乱复跑 121 个后端用例并全部通过。构建产物为 293,599 字节。Obsidian lint 有一条既有设置搜索警告，密钥扫描无违规，生产依赖审计无漏洞。
- [x] 最终独立复审通过。审查者确认同序号快照替换、实时事件优先级和历史页恢复符合预期，复跑 69 个 RPC 用例、类型检查和差异检查均通过。
- [ ] 更新 PR #113 并确认本轮提交的远程检查。
