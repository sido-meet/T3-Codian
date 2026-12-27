# UX-004 Session Origin Clarity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make new, restored, and existing conversation tabs distinguishable through visible origin badges and accessible labels.

**Architecture:** Keep the existing `SidebarTab.contextOrigin` state as the source of truth. Add a small presentation helper in `ObsidianT3CodeView` that maps tab state to a stable origin kind, render the kind as a non-interactive badge and `data-tab-origin`, and include the origin in accessible labels without changing session persistence or RPC behavior.

**Tech Stack:** TypeScript, Obsidian DOM helpers, Vitest, existing sidebar test harness, CSS.

**Spec:** `docs/ux-audit/2026-12-27-experience-roadmap.md` UX-004.

## Global Constraints

- Do not change the RPC-only bridge or session snapshot schema.
- Do not modify the user's real Obsidian Vault.
- Keep the existing `aria-current` behavior and avoid nested interactive elements.
- Use the repository's TDD flow and run the full verification gate before creating a PR.

## Review Focus

- A restored tab with a live `threadId` remains visibly marked as restored after the restore notice is cleared.
- A snapshot tab without a `threadId` is marked as a new session even when it carries a draft.
- Switching a restored tab to a historical thread changes the origin to existing and does not leave stale restored styling.
- Origin text remains available in the active tab's accessible name and does not create an extra button.
- Badge signature invalidation includes origin changes so the DOM cannot remain stale.

---

### Task 1: Add failing origin-badge regression tests

**Files:**
- Modify: `tests/sidebar-view.test.ts` near the existing tab badge and snapshot restoration tests.

**Interfaces:**
- Consumes the existing sidebar test harness and `sessionSnapshots` fixture.
- Produces assertions for `data-tab-origin`, `.t3c-tab-origin`, and accessible labels.

- [ ] **Step 1: Write the failing tests**
  - Add a test for a restored snapshot with a live thread asserting `data-tab-origin="restored"`, visible `已恢复`, and an active label containing `已恢复`.
  - Add a test for a draft-only snapshot asserting `data-tab-origin="new"` and visible `新会话`.
  - Add a test that activates a historical thread after restore and asserts `data-tab-origin="existing"`.

- [ ] **Step 2: Run the focused tests and verify they fail for the missing behavior**

Run: `npm test -- tests/sidebar-view.test.ts -t "session origin"`

Expected: FAIL because the tab badges do not expose `data-tab-origin` or origin text yet.

### Task 2: Implement origin presentation

**Files:**
- Modify: `src/ui/ObsidianT3CodeView.ts` around `tabDisplayTitle()` and `renderTabBadges()`.
- Modify: `styles.css` near the tab badge rules.

**Interfaces:**
- Add a private presentation helper returning `{ kind: 'new' | 'restored' | 'existing'; label: string }`.
- Render `data-tab-origin`, `.t3c-tab-origin`, and origin-aware `aria-label` values.

- [ ] **Step 1: Implement the smallest mapping**
  - `!tab.threadId` maps to `new` / `新会话`.
  - `tab.contextOrigin === 'restored'` with a live `threadId` maps to `restored` / `已恢复`.
  - All other tabs map to `existing` / `会话`.

- [ ] **Step 2: Render the origin without adding interaction**
  - Set `data-tab-origin` on each badge.
  - Add a `.t3c-tab-origin` span to the visible current-tab title area and include the origin in the button accessible label.
  - Keep inactive tabs compact while retaining the origin in their accessible label and title.

- [ ] **Step 3: Add minimal CSS**
  - Style `.t3c-tab-origin` as muted, compact metadata.
  - Use subtle accent colors for `new` and `restored` without changing status colors.

- [ ] **Step 4: Run focused tests and verify they pass**

Run: `npm test -- tests/sidebar-view.test.ts -t "session origin"`

Expected: PASS.

### Task 3: Document, review, and verify

**Files:**
- Modify: `docs/STATUS.md` with the UX-004 evidence and verification results.
- Modify: `docs/ux-audit/2026-12-27-experience-roadmap.md` to mark UX-004 implementation status.

- [ ] **Step 1: Run the full test and quality gates**

Run: `npm test`, `npm run typecheck`, `npm run lint -- --max-warnings=0`, `npm run lint:obsidian`, `npm run build`, `npm run scan:secrets`, `npm audit --omit=dev --audit-level=high`, and `git diff --check`.

- [ ] **Step 2: Request an independent read-only code review**

Review the branch diff against `fix/ux-003-connection-state-layering`, focusing on state mapping, accessibility, stale DOM invalidation, and no snapshot/RPC regressions.

- [ ] **Step 3: Commit, push, and create the stacked PR**

Use a Conventional Commit, push `fix/ux-004-session-origin-clarity`, and create a PR targeting `fix/ux-003-connection-state-layering`. Do not merge it.
