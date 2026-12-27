# UX-005 Tab Keyboard Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make multi-tab navigation predictable for keyboard users by keeping focus on tab controls, supporting adjacent and boundary navigation, and focusing the current tab when the overflow list opens.

**Architecture:** Keep the existing tab state and `activateTab` flow. Add a small focus-management layer in `ObsidianT3CodeView` that uses roving `tabindex`, a non-composer activation option, and data attributes to find the rendered tab control after a render. The overflow popover remains the existing dialog and restores focus through the existing `closePopovers(true)` path.

**Tech Stack:** TypeScript, Obsidian DOM helpers, Vitest sidebar view harness.

**Spec:** `docs/ux-audit/2026-12-27-experience-roadmap.md` — UX-005.

## Global Constraints

- Do not change RPC-only Bridge behavior, session snapshot format, or Vault data access.
- Preserve existing mouse click, middle-click close, `aria-current`, new-session labels, and overflow rendering contracts.
- Keep all implementation and tests inside the isolated `fix/ux-005-tab-keyboard-navigation` branch.
- Bug behavior must be reproduced by a failing regression test before production code changes.
- Update `docs/STATUS.md` and the UX roadmap with factual verification results before creating a PR.

## Review Focus

- Arrow navigation must not move focus to the Composer or lose the target after `activateTab` re-renders the badges.
- Roving `tabindex` must leave exactly the active tab in the tab order after every activation and render.
- Home/End and arrow navigation must wrap or land on the intended boundary without creating an invalid tab ID.
- Opening the overflow dialog must focus the current row, while Escape must restore focus to the overflow trigger.
- Closing an overflow row after keyboard or pointer activation must leave focus on the corresponding visible tab control.

### Task 1: Add red tests for tab and overflow focus behavior

**Files:**
- Modify: `tests/sidebar-view.test.ts` near the existing tab overflow regression coverage.

**Interfaces:**
- Consumes: Existing `setupView`, `waitReady`, `FakeEvent`, and `FakeDocument.activeElement` helpers.
- Produces: Regression tests for tab button `tabindex`, ArrowLeft/ArrowRight/Home/End navigation, overflow current-row focus, row navigation, and Escape focus restoration.

- [x] **Step 1: Write failing tests**
  - Assert the active tab select button has `tabindex="0"` and inactive buttons have `tabindex="-1"`.
  - Dispatch ArrowLeft, ArrowRight, Home, and End on a tab select button and assert the active tab and focused button move as specified.
  - Open the overflow trigger and assert the current `.t3c-tab-overflow-row` owns `FakeDocument.activeElement`.
  - Dispatch ArrowDown/ArrowUp/Home/End on overflow rows and assert focus moves among rows.
  - Dispatch Escape through the document and assert focus returns to `.t3c-tab-overflow-btn`.
  - Click an overflow row and assert the visible selected tab button owns focus after the popover closes.

- [x] **Step 2: Run the focused tests and verify the expected red failure**

Run: `npm test -- tests/sidebar-view.test.ts -t "keyboard navigates tabs|focuses the current overflow tab"`

Expected: FAIL because tab buttons have no roving `tabindex`, tab key handlers, or current-row focus behavior.

### Task 2: Implement minimal roving tab and overflow keyboard navigation

**Files:**
- Modify: `src/ui/ObsidianT3CodeView.ts:1726-1739, 1835-1842, 1888-1912, 4539-4601`.

**Interfaces:**
- Consumes: Existing `activateTab`, `togglePopover`, `closePopovers`, `renderTabBadges`, and `renderTabOverflowPopover` flows.
- Produces: `activateTab(tabId: string, focusComposer?: boolean)`, a private tab-button focus helper, and keyboard handlers attached to rendered tab controls.

- [x] **Step 1: Add a non-composer activation path**
  - Extend `activateTab` with an optional `focusComposer = true` argument.
  - Preserve the current default for mouse clicks, new tabs, close-tab fallback, and existing callers.
  - Skip `draftEl.focus()` only when keyboard tab navigation needs to retain tab-control focus.

- [x] **Step 2: Add roving `tabindex` and tab-control identity**
  - Add a stable `data-tab-id` attribute to each select button.
  - Render `tabindex="0"` only for the active tab and `tabindex="-1"` for all other tab select buttons.
  - Add ArrowLeft/ArrowRight/Home/End handlers that call `activateTab(nextId, false)`, prevent default browser scrolling, and focus the newly rendered select button.

- [x] **Step 3: Focus and navigate the overflow list**
  - When opening the tabs popover, focus the current overflow row after rendering, falling back to the dialog if needed.
  - Add row-level ArrowUp/ArrowDown/Home/End handlers that move focus among `.t3c-tab-overflow-row` buttons without changing the active tab until activation.
  - After a row activates, close the popover and focus the corresponding visible tab select button.
  - Keep Escape on the existing document handler so `closePopovers(true)` restores the overflow trigger.

- [x] **Step 4: Run focused tests and verify green**

Run: `npm test -- tests/sidebar-view.test.ts -t "keyboard navigates tabs|focuses the current overflow tab"`

Expected: PASS with all new assertions green.

### Task 3: Address independent review and reproduce narrow-pane failures

In an isolated offline Obsidian 1.16.2 test vault, updating a background unread badge dropped focus from both the selected tab and a different overflow row to the document body. With three tabs in a 300 px pane, the strip had 84 px available and the selected title had 0 px for 46 px of text.

- [x] Reproduce the loss of focus in `tests/sidebar-view.test.ts` using store updates. Cover selection, close buttons, a non-current row, the popover close button and focus outside the tab controls.
- [x] Add tests for modified, composing and already handled events, both wrap directions, boundary keys and expanded details on an unchanged selection.
- [x] In `src/ui/ObsidianT3CodeView.ts`, share key handling, preserve the focused control by tab ID within its own container, and separate the focused row from the current tab. Keep the native button semantics in the dialog.
- [x] In `styles.css`, keep the current title and close control visible. Wrap the navigation actions when necessary and show keyboard focus in the overflow list. Limit horizontal scrolling to the tab strip.
- [x] In the isolated Obsidian process, assert nonzero title width and full containment of the current badge at 240, 300 and 420 px. Exercise navigation, background refresh, Escape and activation through agent-browser.
- [x] Cover a strip-only resize in the sidebar test, then reuse the existing ResizeObserver for the strip. During a plugin reload the strip shrank from 276 to 226 px after styles loaded and left 17 px of the current badge outside the viewport despite a fixed pane width.
- [x] Reproduce and recover focus after closing an inactive tab or resizing away the trigger. In the test vault, resizing from 300 to 420 px dropped row focus to the body with two tabs. At 680 px the trigger disappeared but the dialog stayed open with three tabs. Return focus to the remaining selected button, or the composer in wide mode, only when focus was in the disappearing control.

- [x] Reproduce the second review findings in the isolated app and in `tests/sidebar-view.test.ts`. Enter and Space on the current tab both sent focus to the composer. A composing Escape dismissed the tab list and moved focus off the composer.
- [x] Route native keyboard clicks through the existing tab navigation path while preserving pointer behavior. Verify expanded tool details and focus survive both keyboard activation sequences.
- [x] Share the navigation key guard with the tab dialog Escape handler. Check each modifier, composition, already prevented events, and ordinary Escape with focus restoration.

### Task 4: Run the complete verification and update project records

**Files:**
- Modify: `docs/STATUS.md` with UX-005 implementation, test, review, and PR facts.
- Modify: `docs/ux-audit/2026-12-27-experience-roadmap.md` with UX-005 reproduction, fix, and verification facts.

- [x] **Step 1: Run the sidebar regression file**

Run: `npm test -- tests/sidebar-view.test.ts`

Expected: all sidebar tests pass.

- [x] **Step 2: Run full project gates**

Run: `npm run typecheck`

Expected: exit code 0.

Run: `npm run lint`

Expected: exit code 0.

Run: `npm test`

Expected: all test files and tests pass.

Run: `npm run test:coverage`

Expected: the full suite and coverage thresholds pass.

Run: `npm run build`

Expected: production bundle succeeds and remains within the existing bundle limit.

Run: `npm run lint:obsidian`

Expected: no errors, with only the documented existing warning if it remains.

Run: `node scripts/secret-scan.mjs --worktree --history`

Expected: 0 violations.

Run: `npm audit --omit=dev --audit-level=high`

Expected: 0 vulnerabilities.

Run: `git diff --check`

Expected: no whitespace errors.

- [x] **Step 3: Request an independent read-only review**
  - Provide the reviewer the base SHA, head SHA, acceptance criteria, and the complete diff.
  - Review result: Go with no blocker or major findings. The only documentation wording finding was already corrected in the plan's test filter.
  - Fix every blocker or important finding, then rerun affected tests and full gates.

- [ ] **Step 4: Commit using Conventional Commits**

```bash
git add src/ui/ObsidianT3CodeView.ts styles.css tests/sidebar-view.test.ts docs/STATUS.md docs/ux-audit/2026-12-27-experience-roadmap.md docs/superpowers/plans/2026-12-28-ux-005-tab-keyboard-navigation.md
git commit -m "fix(ux): improve tab keyboard navigation"
```

- [ ] **Step 5: Push and create the stacked PR only after review and verification**
  - Push `fix/ux-005-tab-keyboard-navigation` to the authorized remote.
  - Create a PR against `fix/ux-004-session-origin-clarity` and report the URL and checks honestly.

## Acceptance Criteria

- Keyboard users can use ArrowLeft/ArrowRight to move between tabs, with Home and End selecting the first and last tab.
- The active tab select button is the only select button with `tabindex="0"`. Inactive select buttons use `tabindex="-1"`.
- Keyboard activation does not force focus into the Composer.
- Opening the overflow list focuses the current tab row.
- Overflow rows support ArrowUp/ArrowDown and Home/End focus movement.
- Escape closes the overflow popover and restores focus to its trigger.
- Activating an overflow row closes the popover and focuses the corresponding visible tab control.
- Existing click, middle-click close, `aria-current`, session-origin labels, and RPC-only boundaries remain intact.
