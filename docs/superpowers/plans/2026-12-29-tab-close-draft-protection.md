# Tab Close Draft Protection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prevent silent loss of unsent composer text and attached Obsidian references when a user closes a T3-Codian tab.

**Architecture:** Reuse the existing confirmation modal and route both close-button and middle-click actions through one asynchronous `closeTab()` path. Capture the active tab's live composer value before checking whether the tab has unsent state, then perform the existing cleanup only after confirmation.

**Tech Stack:** TypeScript, Obsidian API mocks, Vitest, isolated Obsidian desktop verification.

**Spec:** `docs/superpowers/specs/2026-12-29-context-injection-evaluation-design.md`

## Global Constraints

- Never modify the user's real Obsidian Vault.
- Reproduce the bug with a failing regression test before applying the fix.
- Preserve existing subscription cleanup, pending-write cleanup, and focus restoration after confirmation.
- Keep the T3 Orchestration Protocol v2 contract unchanged.

## Review Focus

- A draft typed into the active tab is read from the live textarea at close time.
- Explicit note attachments and section/block references count as unsent state.
- Cancelling confirmation leaves the tab, draft, and references intact.
- Confirming close continues the existing tab disposal path.

## Implementation Record

- [x] Add and run the failing close-tab draft regression.
- [x] Make `closeTab()` asynchronous and gate cleanup on `requestConfirmation()`.
- [x] Route close button and middle-click through the asynchronous method.
- [x] Run focused sidebar tests, typecheck, lint, Obsidian lint, build, and isolated Vault verification.

## Acceptance Criteria

- Closing a tab containing unsent state always requests confirmation.
- Cancelling leaves the tab count and composer state unchanged.
- The focused sidebar suite passes with 115 tests.
- The production build remains below the bundle limit.
