# Architecture and Interaction Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Split the sidebar's state, context, and thread-action responsibilities into testable controllers while restoring the daily T3 Code interactions users need inside Obsidian.

**Architecture:** Keep `ObsidianT3CodeView` as the composition root during this phase. Extract pure session state transitions, context freshness/build decisions, and thread action orchestration into small modules with explicit interfaces. Keep `RpcBackend` as the compatibility facade and route `message.dispatch`, capability-selected stop operations, and explicit `run.interrupt` compatibility through the split RPC services until the second-phase RPC split.

**Tech Stack:** TypeScript, Obsidian API, Vitest, existing T3 Orchestration Protocol v2 client.

**Spec:** `docs/CORE_PRINCIPLES.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, and the user-requested phase-one boundaries in this thread.

## Global Constraints

- Keep the feature branch isolated from `main`.
- Use failing tests before production changes for each behavior.
- Do not add runtime dependencies or raise the 288 KiB bundle gate.
- Preserve RPC-only architecture, explicit write approvals, and Context Pack as the single wire/inspector representation.
- Do not access or modify a user's real Obsidian Vault. Manual checks use a dedicated test Vault.
- Update `docs/STATUS.md` and relevant ADR/roadmap records when the phase is verified.

## Review Focus

- A busy thread accepts a deliberate user follow-up without losing the current draft or silently creating a second run. Test the chosen steer/queue behavior against the existing protocol capabilities.
- A stop that races with a late stream cannot overwrite a later send. Test run identity and stale event rejection.
- A stopped run leaves its unsent composer content recoverable and exposes a usable retry/continue path.
- Message text remains selectable while streaming and after re-rendering. Test that message DOM nodes are updated in place where possible.
- Markdown, code blocks, links, lists, and Chinese text copy to the clipboard with the expected plain-text result and without bypassing the safe renderer.

### Task 1: Session state controller

**Files:**
- Create: `src/ui/session-state.ts`
- Modify: `src/ui/ObsidianT3CodeView.ts`
- Test: `tests/session-state.test.ts`

**Interfaces:**
- Consumes: persisted tab fields from `session-snapshot.ts`, thread/draft identity values from the view.
- Produces: `SessionTabState`, `SessionState`, `createSessionTab`, `activateSessionTab`, `closeSessionTab`, `stashDraft`, `restoreDraft`, `buildSessionSnapshot`.

- [x] Write failing tests for tab creation, activation, close selection, per-thread draft stashing/restoration, and snapshot projection.
- [x] Run `npx vitest run tests/session-state.test.ts` and verify failure is caused by missing controller behavior.
- [x] Implement pure state transitions without DOM, timers, subscriptions, or Obsidian API access.
- [x] Migrate tab creation/activation/close and snapshot projection call sites in the view while preserving existing fields and persisted format.
- [x] Run the focused test and existing session snapshot/sidebar tests.

### Task 2: Context controller

**Files:**
- Create: `src/ui/context-controller.ts`
- Modify: `src/ui/ObsidianT3CodeView.ts`
- Test: `tests/context-controller.test.ts`

**Interfaces:**
- Consumes: note/selection/attachment/Related inputs and existing `collectContextSources`, `buildContextPack` functions.
- Produces: `ContextController`, `ContextBuildResult`, `ContextInvalidationReason`, revision and freshness APIs.

- [x] Write failing tests for revision increments, stale selection invalidation, current-note/Related source identity, and one shared pack used by inspector and send payload.
- [x] Run the focused test and verify the expected missing-interface failures.
- [x] Implement the controller as a small dependency-injected state machine with explicit invalidation reasons and freshness checks.
- [x] Move context revision bookkeeping and send-time validation behind the controller, leaving DOM rendering in the view.
- [x] Run context-pack, sidebar, and focused controller tests.

### Task 3: Thread actions controller

**Files:**
- Create: `src/ui/thread-actions.ts`
- Modify: `src/ui/ObsidianT3CodeView.ts`
- Test: `tests/thread-actions.test.ts`

**Interfaces:**
- Consumes: `Backend`, `ThreadAction`, `ThreadMenuItem`, current thread projection, and a refresh callback.
- Produces: capability-filtered actions, pending/error state and confirmed execution for pin, snooze, settle, unread and visit. Rename and copy-thread-link remain separately scoped in ADR 0013.

- [x] Write failing tests for capability filtering, pending serialization, projection confirmation, stale run protection, and recoverable errors.
- [x] Run the focused test and verify failure before implementation.
- [x] Implement action orchestration without rendering or direct DOM access.
- [x] Migrate menu actions and thread command call sites to the controller.
- [x] Run focused menu/action/sidebar tests.

### Task 4: Daily conversation interactions

**Files:**
- Modify: `src/ui/ObsidianT3CodeView.ts`
- Modify: `src/ui/markdown.ts`
- Modify: `styles.css`
- Modify: `src/t3/backend.ts`, `src/t3/rpc-backend.ts`, `src/t3/backend-manager.ts` only if the existing command contract needs an explicit steer/queue option
- Test: `tests/sidebar-view.test.ts`, `tests/markdown.test.ts`, `tests/rpc-backend.test.ts`

- [x] Write failing tests for busy-thread follow-up handling, stop-then-send recovery, stale stream protection, message copy feedback, and safe Markdown copy of code/list/link content.
- [x] Run each focused test and verify the failures describe missing behavior.
- [x] Implement the smallest compatible interaction path using the existing RPC protocol. Preserve drafts on stop, distinguish active and latest run IDs, and keep stale stream updates from replacing the new run.
- [x] Add per-message selection-friendly markup and copy actions. Reuse `renderSafeMarkdown` and add a deterministic plain-text extraction path for clipboard output.
- [x] Adjust CSS only where it blocks text selection, pointer interaction, or stable streaming updates.
- [x] Run focused UI/RPC/Markdown tests and inspect the generated DOM through the existing Obsidian test harness.

### Task 5: RPC transport, subscriptions and thread service

**Files:** `src/t3/rpc-transport.ts`, `rpc-subscriptions.ts`, `rpc-thread-service.ts`, `rpc-backend.ts`, `backend-manager.ts`, `store.ts`, `protocol-v2.ts` and corresponding RPC and integration tests.

- [x] Capture the facade contract with reconnect, disconnect-during-open, stale callbacks, subscription cleanup, pagination, receipt and uncertain-dispatch tests.
- [x] Move HTTP, ticket, websocket, reconnect timers, single-flight and connection generation into transport. Keep shell/provider/thread stream state, resync and sequence reduction together in subscriptions.
- [x] Move query, paging, action, send, reconciliation and stop commands to thread service. Compose them behind RpcBackend with the same exports, public methods and error identity.
- [x] Run RPC unit and mock-server integration tests. Require one connection per generation, one callback per accepted event and no writes to a replacement session.

### Task 6: Verification and project records

**Files:**
- Consolidate repeated sidebar markup and popover state in `src/ui/dom.ts` and `ObsidianT3CodeView.ts`. Keep screen reader labels, focus restoration, native Obsidian DOM APIs and existing styles. Reuse the same DOM helpers in the review and audit modals where they render identical elements.
- Use native private fields for internal module references in `rpc-subscriptions.ts`, `rpc-thread-service.ts` and `rpc-transport.ts`. Verify the production build against the existing 288 KiB limit after measuring the facade cost.
- Modify: `docs/STATUS.md`
- Modify: `docs/ROADMAP.md`
- Modify: `docs/ARCHITECTURE.md` or add an ADR under `docs/adr/` if the controller/RPC boundary changes a documented decision

- [x] Run `npm run typecheck`.
- [x] Run `npm run lint` and `npm run lint:obsidian`.
- [x] Run `npm test` and `npm run test:coverage`.
- [x] Run `npm run build`, then `npm run verify-bundle` and `npm run scan:secrets`.
- [x] Verify bundle size remains under 294,912 bytes and record fresh measurements.
- [x] Perform a dedicated test-Vault manual check for selection, copy, stop, recovery, and busy follow-up behavior.
- [x] Update status, architecture and roadmap with verified changes for both phases and any outstanding runtime limitations.
- [x] Run an independent review before any commit or PR.

## Additional acceptance cases

- Switching or restoring a thread never aliases drafts across projects. Two simultaneous close confirmations leave at least one tab. All surviving tab object identities stay stable.
- Only relevant file, editor selection, metadata and attachment changes invalidate a build. A slower preview cannot replace a newer pack. A chat selection cannot cancel a send.
- RPC follow-ups carry one explicit delivery choice and the captured run identity where required. No stop precedes context validation. An uncertain retry preserves command, message and delivery identity. Late terminal events and queued runs cannot replace the active run.
- Copy user prompt and rendered reply text without hidden context or action labels. Retain Markdown copy. Hold updates during an active DOM selection and apply the newest text on release, including async renderer and terminal updates.
- Exercise the production bundle in a dedicated local Obsidian Vault. Record actual provider results separately from controlled RPC fixtures.
