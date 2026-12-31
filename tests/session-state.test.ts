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

  it('isolates the active-note and Related mode when switching history sessions', () => {
    const threadA = { threadId: 'th-a', title: 'A', status: 'idle' };
    const threadB = { threadId: 'th-b', title: 'B', status: 'idle' };
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1, threadId: 'th-a', draft: 'A draft' });
    tab.contextMode = 'related';
    tab.includeCurrentNote = true;
    tab.contextOrigin = 'manual';

    changeSessionThread(tab, threadB);
    expect(tab).toMatchObject({ contextMode: 'explicit', includeCurrentNote: false });

    changeSessionThread(tab, threadA);
    expect(tab).toMatchObject({
      contextMode: 'related',
      includeCurrentNote: true,
      contextOrigin: 'manual',
    });
  });

  it('keeps two-hop Related expansion with the session that enabled it', () => {
    const threadA = { threadId: 'th-a', title: 'A', status: 'idle' };
    const threadB = { threadId: 'th-b', title: 'B', status: 'idle' };
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1, threadId: 'th-a', draft: 'compare notes' });
    tab.contextMode = 'related';
    tab.includeCurrentNote = true;
    tab.relationDepth = 2;

    changeSessionThread(tab, threadB);
    expect(tab.relationDepth).toBe(1);

    changeSessionThread(tab, threadA);
    expect(tab.relationDepth).toBe(2);
  });

  it('keeps excluded Related notes isolated to their session', () => {
    const threadA = { threadId: 'th-a', title: 'A', status: 'idle' };
    const threadB = { threadId: 'th-b', title: 'B', status: 'idle' };
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1, threadId: 'th-a', draft: 'compare notes' });
    tab.contextMode = 'related';
    tab.includeCurrentNote = true;
    tab.excludedContextPaths.add('Related/blocked.md');

    changeSessionThread(tab, threadB);
    expect(tab.excludedContextPaths.size).toBe(0);

    changeSessionThread(tab, threadA);
    expect([...tab.excludedContextPaths]).toEqual(['Related/blocked.md']);
  });

  it('preserves a pinned note across a history visit even before the draft is typed', () => {
    const threadB = { threadId: 'th-b', title: 'B', status: 'idle' };
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1 });
    tab.knowledgeBinding = {
      mode: 'pinned',
      notePath: 'Projects/Alpha.md',
      projectId: 'project-alpha',
      projectEntryPath: 'Projects/Alpha.md',
    };
    tab.includeCurrentNote = true;
    tab.contextMode = 'active';

    changeSessionThread(tab, threadB);
    expect(tab.knowledgeBinding).toEqual({ mode: 'none' });

    changeSessionThread(tab, undefined);
    expect(tab.knowledgeBinding).toEqual({
      mode: 'pinned',
      notePath: 'Projects/Alpha.md',
      projectId: 'project-alpha',
      projectEntryPath: 'Projects/Alpha.md',
    });
  });

  it('restores the parked-draft Return banner after a snapshot reload', () => {
    const threadA = { threadId: 'th-a', title: 'A', status: 'idle' };
    const threadB = { threadId: 'th-b', title: 'B', status: 'idle' };
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1, threadId: 'th-a', draft: 'parked draft' });
    tab.thread = threadA;
    changeSessionThread(tab, threadB);
    expect(tab.draftHint).toEqual({ key: 'th-a', title: 'A' });

    const snapshot = sanitizeSessionSnapshot(buildSessionSnapshot({
      key: 'vault::project',
      tabs: [tab],
      activeTabId: tab.id,
      updatedAt: 1,
    }));
    expect(snapshot?.tabs[0]?.draftHint).toEqual({ key: 'th-a', title: 'A' });

    const restored = restoreSession(snapshot!, path => ({ path }));
    expect(restored.tabs[0]!.draftHint).toEqual({ key: 'th-a', title: 'A' });
    expect(restored.tabs[0]!.stashedDrafts.has('th-a')).toBe(true);
  });

  it('round-trips a parked draft with its context and knowledge binding through reload', () => {
    const threadB = { threadId: 'th-b', title: 'B', status: 'idle' };
    const tab = createSessionTab({ id: 'tab-1', badgeNumber: 1, threadId: 'th-a', draft: 'continue in A' });
    tab.includeCurrentNote = true;
    tab.contextMode = 'related';
    tab.contextOrigin = 'manual';
    tab.relationDepth = 2;
    tab.excludedContextPaths.add('Related/blocked.md');
    tab.knowledgeBinding = {
      mode: 'pinned',
      notePath: 'Projects/Alpha.md',
      projectId: 'project-alpha',
      projectEntryPath: 'Projects/Alpha.md',
    };
    changeSessionThread(tab, threadB);

    tab.draft = 'continue in B';
    tab.includeCurrentNote = false;
    tab.contextMode = 'explicit';
    tab.contextOrigin = 'manual';
    tab.relationDepth = 1;
    tab.excludedContextPaths.clear();

    const snapshot = sanitizeSessionSnapshot(buildSessionSnapshot({
      key: 'vault::project',
      tabs: [tab],
      activeTabId: tab.id,
      updatedAt: 2,
    }));
    const restored = restoreSession(snapshot!, path => ({ path }));
    const restoredTab = restored.tabs[0]!;
    restoreDraft(restoredTab, 'th-a');

    expect(restoredTab).toMatchObject({
      draft: 'continue in A',
      contextMode: 'related',
      includeCurrentNote: true,
      contextOrigin: 'manual',
      relationDepth: 2,
      knowledgeBinding: {
        mode: 'pinned',
        notePath: 'Projects/Alpha.md',
        projectId: 'project-alpha',
        projectEntryPath: 'Projects/Alpha.md',
      },
    });
    expect([...restoredTab.excludedContextPaths]).toEqual(['Related/blocked.md']);
  });
});
