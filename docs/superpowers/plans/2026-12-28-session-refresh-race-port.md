# Session Refresh Race Porting Plan

## Goal

Port the still-valid lifecycle protections from the backed-up `fix/111-ci-timeout` worktree onto the current RPC-only `main` without copying the old branch wholesale.

## Source backup

- Backup patch: `E:\Projects\T3-Codian-pr111-uncommitted-2026-12-28.patch`
- SHA-256: `07A175215261A2F1DB5E2CEB107CD13FB59F2817338640F7AF740423112DE8AE`
- Source worktree: `E:\Projects\T3-Codian-pr111`

## Scope

Port only behavior that remains necessary in the current RPC-only Bridge.

1. Invalidate view refreshes when the sidebar closes, reconnects, or changes backend revision.
2. Prevent an old `refreshThreads()` result from writing into the current Store after the active backend changes.
3. Prevent an uncertain-write retry from continuing after its tab, connection, or pending record becomes stale.
4. Preserve the current RPC identity, idempotent command IDs, and draft persistence semantics.
5. Retain regression tests that reproduce the stale refresh and close-time draft races.

Do not port old CLI fallback assumptions, old branch-only documentation, or code that duplicates protections already present in the current lifecycle state machine.

## Acceptance criteria

- A refresh started before sidebar close cannot update the Store or reopen history UI after close.
- A refresh started on an old backend cannot publish its thread list after a backend revision change.
- An uncertain-write retry stops when its tab becomes stale or the pending record is replaced, and does not clear a newer record.
- Closing the view captures the latest draft before invalidating asynchronous work.
- Regression tests fail against the current `main` before implementation and pass after implementation.
- Existing tests, typecheck, lint, build, secret scan, dependency audit, and diff checks pass.
- Independent read-only review reports no blocker or major finding.

## Implementation sequence

1. Add focused failing tests in `tests/sidebar-view.test.ts` for close-time refresh invalidation, backend replacement, and stale retry cancellation. The existing manager generation tests remain the lower-level coverage for connection replacement.
2. Run the focused tests and record the expected failures.
3. Port the smallest compatible guards into `T3BackendManager` and `ObsidianT3CodeView`.
4. Run focused tests, then the complete suite.
5. Update `docs/STATUS.md` with actual verification results.
6. Run independent review and all repository gates before committing or opening a PR.

## Current implementation record

- Focused tests now pass after the RPC-only guards were added.
- `onClose()` starts snapshot persistence before immediately invalidating the view revision and manager generation.
- `refreshThreads()` accepts a view-currentness callback, only refreshes while the RPC connection is `connected-rpc`, and refuses stale Store writes after a generation or view change. This also prevents a concurrent `fetchShellSnapshot()` from publishing stale threads while the connection is still being established.
- `retryPendingDispatch()` accepts the same currentness callback and checks it during identity verification, before replay, and during the committed refresh path.
- `retryFromBanner()` and `send()` share one local currentness closure for their stale-tab checks and pass it to `refreshThreads()`.
- Full verification passed with 681 tests across 40 files, 90.2% statement coverage, 83.42% branch coverage, a 294,754-byte production bundle, zero accepted secret-scan violations, and zero high-severity production dependency vulnerabilities.
- First independent read-only review returned Go with no blocker or major finding. Its single minor finding (shell hydration could publish stale threads before `refreshThreads()` returned) was closed with the `connected-rpc` gate and regression tests. The second review confirmed Go with no blocker or major finding and only requested syncing the numbers in `docs/STATUS.md`.
