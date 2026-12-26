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
