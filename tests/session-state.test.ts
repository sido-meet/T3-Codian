import { sanitizeSessionSnapshot } from '../src/ui/session-snapshot';
import { describe, expect, it } from 'vitest';
import {
  activateSessionTab,
  buildSessionSnapshot,
  closeSessionTab,
  createSessionTab,
  restoreDraft,
  stashDraft,
  changeSessionThread,
  resetSessionThread,
  restoreSession,
  type SessionState,
} from '../src/ui/session-state';

describe('session-state', () => {
  it('creates a tab with isolated draft and runtime state', () => {
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1, draft: 'hello' });

    expect(tab).toMatchObject({ id: 'tab-1', badgeNumber: 1, draft: 'hello' });
    expect(tab.threadId).toBeUndefined();
    expect(tab.notes).toEqual([]);
    expect(tab.stashedDrafts).toEqual(new Map());
  });

  it('activates a tab and returns the previous draft to its tab state', () => {
    const first = createSessionTab({ id: 'tab-1', badgeNumber: 1, draft: 'first' });
    const second = createSessionTab({ id: 'tab-2', badgeNumber: 2, draft: 'second' });
    const state: SessionState = { tabs: [first, second], activeTabId: first.id };

    const next = activateSessionTab(state, second.id, 'edited first');

    expect(next.activeTabId).toBe(second.id);
    expect(next.tabs[0]).toBe(first);
    expect(next.tabs[1]).toBe(second);
    expect(next.tabs[0].draft).toBe('edited first');
    expect(next.tabs[1].draft).toBe('second');
  });

  it('stashes and restores a draft by thread identity', () => {
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1, threadId: 'thread-1' });

    const stashed = stashDraft(tab, {
      draft: 'continue this run',
      notes: [{ path: 'Inbox/brief.md' }],
    });
    const restored = restoreDraft(stashed, 'thread-1');

    expect(restored.draft).toBe('continue this run');
    expect(restored.notes).toEqual([{ path: 'Inbox/brief.md' }]);
    expect(restored.stashedDrafts).toEqual(new Map());
  });

  it('keeps new-session drafts distinct and clears unrelated anchors on restore', () => {
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1 });
    stashDraft(tab, { draft: 'unsent', notes: [{ path: 'a.md' }] });
    tab.anchoredRefs = [{ path: 'b.md', kind: 'section', anchor: 'Other' }];
    restoreDraft(tab, '__new__');
    expect(tab.draft).toBe('unsent');
    expect(tab.notes).toEqual([{ path: 'a.md' }]);
    expect(tab.anchoredRefs).toEqual([]);
  });

  it('restores parked drafts through a sanitized v1 snapshot, omitting thread and run metadata', () => {
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1, threadId: 'a', draft: 'A draft' });
    tab.notes = [{ path: 'a.md' }];
    tab.anchoredRefs = [{ path: 'a.md', kind: 'block', anchor: 'line' }];
    tab.activeRunId = 'private-run';
    changeSessionThread(tab, undefined);
    const snapshot = buildSessionSnapshot({ key: 'project', tabs: [tab], updatedAt: 1, activeTabId: tab.id });
    expect(JSON.stringify(snapshot)).not.toContain('private-run');
    const state = restoreSession(sanitizeSessionSnapshot(snapshot)!, path => ({ path }));
    const restored = state.tabs[0];
    expect(restored.draft).toBe('');
    restoreDraft(restored, 'a');
    expect(restored.draft).toBe('A draft');
    expect(restored.notes).toEqual([{ path: 'a.md' }]);
    expect(restored.anchoredRefs).toEqual([{ path: 'a.md', kind: 'block', anchor: 'line' }]);
    expect(restored.stashedDrafts.size).toBe(0);
  });

  it('clears prior project thread state, recovery hints and uncertain writes on reset', () => {
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1, threadId: 'a', draft: 'compose' });
    tab.uncertainCommandId = 'old';
    tab.activeRunId = 'old-run';
    tab.pendingRuntimeMode = 'auto';
    tab.interrupting = true;
    stashDraft(tab, { draft: 'old', notes: [] });
    resetSessionThread(tab);
    expect(tab).toMatchObject({ draft: 'compose', selectionRevision: 1, sessionOrigin: 'new' });
    expect(tab.uncertainCommandId).toBeUndefined();
    expect(tab.activeRunId).toBeUndefined();
    expect(tab.pendingRuntimeMode).toBeUndefined();
    expect(tab.interrupting).toBeFalsy();
    expect(tab.stashedDrafts.size).toBe(0);
    expect(tab.draftHint).toBeUndefined();
  });

  it('closes a tab and chooses the nearest remaining tab as active', () => {
    const tabs = [
      createSessionTab({ id: 'tab-1', badgeNumber: 1 }),
      createSessionTab({ id: 'tab-2', badgeNumber: 2 }),
      createSessionTab({ id: 'tab-3', badgeNumber: 3 }),
    ];
    const state: SessionState = { tabs, activeTabId: 'tab-2' };

    const next = closeSessionTab(state, 'tab-2');

    expect(next.tabs.map(tab => tab.id)).toEqual(['tab-1', 'tab-3']);
    expect(next.activeTabId).toBe('tab-3');
  });

  it('projects only persisted fields into a session snapshot', () => {
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1, threadId: 'thread-1', draft: 'draft' });
    tab.notes = [{ path: 'Notes/a.md' }];
    tab.busy = true;
    const snapshot = buildSessionSnapshot({
      key: 'vault::project',
      activeTabId: tab.id,
      tabs: [tab],
      updatedAt: 123,
    })!;

    expect(snapshot).toMatchObject({ key: 'vault::project', activeIndex: 0, updatedAt: 123 });
    expect(snapshot.tabs[0]).toEqual(expect.objectContaining({ threadId: 'thread-1', draft: 'draft', notePaths: ['Notes/a.md'] }));
    expect(snapshot.tabs[0]).not.toHaveProperty('busy');
  });

  it('keeps runtime thread details and invalid keys out of parked drafts', () => {
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1 });
    stashDraft(tab, {
      draft: '草稿',
      notes: [{ path: 'a.md' }, { path: '../outside.md' }],
      thread: { threadId: 'a', title: 'private-title', status: 'running', latestRunId: 'private-run' },
    }, 'a');
    for (const key of ['__new__', 'constructor', 'prototype', '__proto__', 'a/b']) {
      stashDraft(tab, { draft: '新对话', notes: [] }, key);
    }
    const snapshot = buildSessionSnapshot({ key: 'vault', activeTabId: tab.id, tabs: [tab], updatedAt: 1 });
    expect(JSON.stringify(snapshot)).not.toContain('private-');
    const parked = sanitizeSessionSnapshot(snapshot)!.tabs[0].stashedDrafts!;
    expect(Object.keys(parked)).toEqual(['a', '__new__']);
    expect(parked.a.notes).toEqual([{ path: 'a.md' }]);
    expect(Object.getPrototypeOf(parked)).toBe(Object.prototype);
  });
});
