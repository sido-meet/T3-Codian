# Runtime Version Diagnostics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expose the connected T3 Code runtime version and protocol version in the Obsidian sidebar so users can distinguish a plugin version, runtime version, and transport failure.

**Architecture:** Preserve the discovered server identity in the client-side T3 store. `RpcBackend` already receives `serverVersion` and `orchestrationProtocolVersion` during discovery, so the change threads that identity through `RpcConnectionIdentity` and `T3StoreState`. The capabilities popover renders the metadata as read-only diagnostics and shows an honest disconnected state when no runtime is connected.

**Tech Stack:** TypeScript, Vitest, Obsidian API mocks, existing sidebar rendering.

**Spec:** `docs/superpowers/specs/2026-12-29-context-injection-evaluation-design.md`

## Global Constraints

- Keep RPC-only behavior and Orchestration Protocol v2 unchanged.
- Do not auto-update, start, stop, or restart T3 Code.
- Do not read or write a user's real Obsidian Vault.
- Add a regression test before the implementation and verify the focused test fails.
- Update `docs/STATUS.md`, `docs/autonomous-dev/RESEARCH.md`, `docs/autonomous-dev/EVALUATION.md`, and the UX issue ledger after verification.

## Review Focus

- A connected server with a valid runtime version exposes that exact version and protocol value.
- Disconnecting or reconnecting does not leave a stale version displayed as an active connection.
- Older test doubles without version metadata remain valid and render an honest unknown state.
- The version diagnostic remains usable in the narrow sidebar and is available to assistive technology.

### Task 1: Preserve runtime identity

**Files:**
- Modify: `src/t3/rpc-backend.ts`
- Modify: `src/t3/store.ts`
- Modify: `src/t3/backend-manager.ts`
- Test: `tests/rpc-backend.test.ts`
- Test: `tests/store.test.ts`

- [ ] Write tests asserting `getConnectionIdentity()` exposes `serverVersion` and store connection state carries it.
- [ ] Run the focused tests and verify they fail because the fields are currently discarded.
- [ ] Thread `serverVersion` and protocol `2` through the identity and store connection lifecycle.
- [ ] Run the focused tests and verify they pass.

### Task 2: Render diagnostics in the sidebar

**Files:**
- Modify: `src/ui/ObsidianT3CodeView.ts`
- Test: `tests/sidebar-view.test.ts`

- [ ] Write a failing view test that opens the capabilities popover and expects runtime, protocol, and plugin version labels.
- [ ] Run the focused view test and verify it fails.
- [ ] Render a read-only connection diagnostics row using the store metadata and `plugin.manifest.version`.
- [ ] Render `未连接` when no runtime metadata is available and keep the row accessible.
- [ ] Run the focused view test and verify it passes.

### Task 3: Verify and document UX-005

- [ ] Run the focused module tests, full test suite, typecheck, lint, Obsidian lint, coverage, build, bundle verification, secret scan, and diff check.
- [ ] Verify the isolated Obsidian view contains the new diagnostics and does not touch the real Vault.
- [ ] Record UX-005 with red-test, root cause, fix, and green-test evidence.
- [ ] Update status, research, and evaluation records with the actual runtime-version finding.
