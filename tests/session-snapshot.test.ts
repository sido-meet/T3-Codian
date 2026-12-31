import { describe, expect, it } from 'vitest';
import {
  MAX_SNAPSHOT_DRAFT_CHARS,
  MAX_SNAPSHOT_NOTE_PATHS,
  MAX_SNAPSHOT_PROFILES,
  MAX_SNAPSHOT_TABS,
  buildProjectStorageKey,
  sanitizeSessionSnapshot,
  sanitizeSnapshotMap,
} from '../src/ui/session-snapshot';

describe('session snapshot module', () => {
  it('builds isolated project storage keys per vault and project identity', () => {
    expect(buildProjectStorageKey({ vaultPath: '/vault-a', projectPath: '/work/a', projectId: '' }))
      .toBe('/vault-a::/work/a');
    expect(buildProjectStorageKey({ vaultPath: '/vault-a', projectPath: '/work/a', projectId: 'proj-1' }))
      .toBe('/vault-a::proj-1');
    expect(buildProjectStorageKey({ vaultPath: '/vault-b', projectPath: '/work/a', projectId: 'proj-1' }))
      .not.toBe(buildProjectStorageKey({ vaultPath: '/vault-a', projectPath: '/work/a', projectId: 'proj-1' }));
    expect(buildProjectStorageKey({ vaultPath: ' /v ', projectPath: ' /p ', projectId: '  ' })).toBe('/v::/p');
  });

  it('round-trips whitelisted tab fields and strips unknown secret-like keys', () => {
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: '/vault::proj-1',
      activeIndex: 1,
      updatedAt: 1234,
      pairingCode: 'secret-code',
      bearerToken: 'tok-secret',
      tabs: [
        {
          threadId: 'th-1',
          draft: 'first draft',
          notePaths: ['a.md', 'b.md', 'a.md'],
          selection: { provider: 'codex', model: 'gpt-5.4', option: 'reasoningEffort=high' },
          extraOptions: { fastMode: true, note: 'secret body' },
          selectionExplicit: true,
          noteBodies: ['should never persist'],
        },
        { draft: 'second draft', notePaths: [], bad: { nested: true } },
      ],
    });
    expect(snapshot).toEqual({
      version: 1,
      key: '/vault::proj-1',
      activeIndex: 1,
      updatedAt: 1234,
      tabs: [
        {
          threadId: 'th-1',
          draft: 'first draft',
          notePaths: ['a.md', 'b.md'],
          selection: { provider: 'codex', model: 'gpt-5.4', option: 'reasoningEffort=high' },
          extraOptions: { fastMode: true },
          selectionExplicit: true,
        },
        { draft: 'second draft', notePaths: [] },
      ],
    });
    expect(JSON.stringify(snapshot)).not.toContain('secret');
  });

  it('persists only safe unique Related-context exclusions', () => {
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: '/vault::proj-1',
      tabs: [{
        draft: '',
        notePaths: [],
        excludedContextPaths: [
          'Related/one.md',
          'Related/one.md',
          ' Related/two.md ',
          '',
          42,
          'x'.repeat(501),
        ],
      }],
    });

    expect(snapshot?.tabs[0]).toMatchObject({
      excludedContextPaths: ['Related/one.md', 'Related/two.md'],
    });
  });

  it('keeps restored source and binding paths inside the Vault-relative boundary', () => {
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: '/vault::proj-1',
      tabs: [{
        draft: 'continue',
        notePaths: ['Notes/keep.md', '../outside.md', '/absolute.md', '\\absolute.md', 'bad\n.md'],
        excludedContextPaths: ['Related/keep.md', '../outside-related.md', '/absolute-related.md'],
        anchoredRefs: [
          { path: 'Notes/keep.md', kind: 'section', anchor: 'Intro' },
          { path: '../outside.md', kind: 'block', anchor: '^bad' },
          { path: 'bad\r.md', kind: 'block', anchor: '^bad' },
        ],
        knowledgeBinding: {
          mode: 'pinned',
          notePath: '../outside-pinned.md',
          projectId: 'project-1',
          projectEntryPath: 'Projects/entry.md',
        },
      }],
    });

    expect(snapshot?.tabs[0]).toMatchObject({
      notePaths: ['Notes/keep.md'],
      excludedContextPaths: ['Related/keep.md'],
      anchoredRefs: [{ path: 'Notes/keep.md', kind: 'section', anchor: 'Intro' }],
      knowledgeBinding: {
        mode: 'pinned',
        projectId: 'project-1',
        projectEntryPath: 'Projects/entry.md',
      },
    });
    expect(snapshot?.tabs[0]?.knowledgeBinding).not.toHaveProperty('notePath');
  });

  it('rejects drive prefixes and control characters before normalizing restored references', () => {
    const paths = ['C:/Vault/private.md', 'D:relative.md', '\tWrong.md', 'Wrong.md\n', 'Good.md'];
    const snapshot = sanitizeSessionSnapshot({
      version: 1, key: 'vault',
      tabs: [{
        notePaths: paths, excludedContextPaths: paths,
        anchoredRefs: [{ kind: 'section', path: 'Good.md', anchor: 'Guide\r' }],
        knowledgeBinding: { mode: 'pinned', notePath: paths[0], projectEntryPath: paths[2] },
      }],
    });
    expect(snapshot?.tabs[0]).toStrictEqual({
      draft: '', notePaths: ['Good.md'], excludedContextPaths: ['Good.md'],
      knowledgeBinding: { mode: 'pinned' },
    });
  });

  it('drops malformed snapshots and clamps unsafe sizes and indexes', () => {
    expect(sanitizeSessionSnapshot(null)).toBeUndefined();
    expect(sanitizeSessionSnapshot({ version: 2, key: 'k', tabs: [{ draft: 'x' }] })).toBeUndefined();
    expect(sanitizeSessionSnapshot({ version: 1, key: 'k', tabs: [] })).toBeUndefined();
    expect(sanitizeSessionSnapshot({ version: 1, key: 'k', tabs: ['bad', 7, null] })).toBeUndefined();

    const hugeDraft = 'x'.repeat(MAX_SNAPSHOT_DRAFT_CHARS + 500);
    const manyNotes = Array.from({ length: MAX_SNAPSHOT_NOTE_PATHS + 5 }, (_, i) => `note-${i}.md`);
    const manyTabs = Array.from({ length: MAX_SNAPSHOT_TABS + 4 }, (_, i) => ({ draft: `draft-${i}` }));
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: 'k',
      activeIndex: 999,
      updatedAt: 'not-a-number',
      tabs: [{ draft: hugeDraft, notePaths: manyNotes, threadId: 'bad id with spaces', selection: { provider: 'bad provider', model: 'm' } }, ...manyTabs],
    });
    expect(snapshot).toBeDefined();
    expect(snapshot!.tabs).toHaveLength(MAX_SNAPSHOT_TABS);
    expect(snapshot!.tabs[0]!.draft).toHaveLength(MAX_SNAPSHOT_DRAFT_CHARS);
    expect(snapshot!.tabs[0]!.notePaths).toHaveLength(MAX_SNAPSHOT_NOTE_PATHS);
    expect(snapshot!.tabs[0]!.threadId).toBeUndefined();
    expect(snapshot!.tabs[0]!.selection).toBeUndefined();
    expect(snapshot!.activeIndex).toBe(MAX_SNAPSHOT_TABS - 1);
    expect(snapshot!.updatedAt).toBe(0);

    const negative = sanitizeSessionSnapshot({ version: 1, key: 'k', activeIndex: -5, tabs: [{ draft: 'ok' }, { draft: 'ok2' }] });
    expect(negative!.activeIndex).toBe(0);
  });

  it('sanitizes stored snapshot maps and keeps only the most recent profiles', () => {
    const raw: Record<string, unknown> = { 'bad-key': { version: 1, tabs: [] } };
    for (let i = 0; i < MAX_SNAPSHOT_PROFILES + 3; i++) {
      raw[`/vault::p-${i}`] = { version: 1, key: `/vault::p-${i}`, updatedAt: i * 100, activeIndex: 0, tabs: [{ draft: `d-${i}`, notePaths: [] }] };
    }
    const map = sanitizeSnapshotMap(raw);
    expect(Object.keys(map)).toHaveLength(MAX_SNAPSHOT_PROFILES);
    expect(Object.keys(map)).not.toContain('bad-key');
    expect(Object.keys(map)).not.toContain('/vault::p-0');
    expect(map['/vault::p-7']?.key).toBe('/vault::p-7');
    expect(sanitizeSnapshotMap(null)).toEqual({});
    expect(sanitizeSnapshotMap({ k: { version: 1, key: 'other', updatedAt: 1, activeIndex: 0, tabs: [{ draft: '', notePaths: [] }] } })['k']?.key)
      .toBe('k');
  });

  it('keeps full drafts on unlimited save limits and rejects prototype-polluting keys', () => {
    const fullDraft = 'y'.repeat(MAX_SNAPSHOT_DRAFT_CHARS + 500);
    const saved = sanitizeSessionSnapshot(
      { version: 1, key: '/v::p', updatedAt: 1, activeIndex: 0, tabs: [{ draft: fullDraft, notePaths: [] }] },
      '/v::p',
      { maxDraftChars: Number.POSITIVE_INFINITY },
    );
    expect(saved).toBeDefined();
    expect(saved!.tabs[0]!.draft).toBe(fullDraft);
    expect(sanitizeSessionSnapshot({ version: 1, key: '__proto__', tabs: [{ draft: 'x' }] })).toBeUndefined();
    const raw = JSON.parse('{"__proto__":{"version":1,"tabs":[{"draft":"x"}]},"constructor":{"version":1,"tabs":[{"draft":"y"}]},"safe":{"version":1,"updatedAt":1,"tabs":[{"draft":"ok"}]}}');
    const map = sanitizeSnapshotMap(raw);
    expect(Object.keys(map)).toEqual(['safe']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('does not split a Unicode code point when a restored draft is capped', () => {
    const snapshot = sanitizeSessionSnapshot(
      { version: 1, key: 'k', tabs: [{ draft: 'A😀B', notePaths: [] }] },
      undefined,
      { maxDraftChars: 2 },
    );

    expect(snapshot?.tabs[0]?.draft).toBe('A😀');
  });

  it('keeps provider-owned model identifiers that contain an at-sign', () => {
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: 'k',
      tabs: [{
        draft: '',
        notePaths: [],
        selection: { provider: 'custom/provider', model: 'vendor/model@2026.12' },
      }],
    });

    expect(snapshot?.tabs[0]?.selection).toEqual({
      provider: 'custom/provider',
      model: 'vendor/model@2026.12',
    });
  });

  it('drops anchored references whose anchor contains control characters', () => {
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: 'k',
      tabs: [{
        draft: '',
        notePaths: [],
        anchoredRefs: [
          { path: 'Notes/Safe.md', kind: 'section', anchor: 'Intro' },
          { path: 'Notes/Safe.md', kind: 'block', anchor: 'claim\nforged' },
        ],
      }],
    });

    expect(snapshot?.tabs[0]?.anchoredRefs).toEqual([
      { path: 'Notes/Safe.md', kind: 'section', anchor: 'Intro' },
    ]);
  });

  it('accepts save-path draft limits when sanitizing a snapshot map', () => {
    const fullDraft = 'x'.repeat(MAX_SNAPSHOT_DRAFT_CHARS + 10);
    const sanitizeMapWithLimits = sanitizeSnapshotMap as (
      raw: unknown,
      limits?: { maxDraftChars?: number },
    ) => Record<string, { tabs: Array<{ draft: string }> }>;

    const map = sanitizeMapWithLimits({
      safe: {
        version: 1,
        updatedAt: 1,
        tabs: [{ draft: fullDraft, notePaths: [] }],
      },
    }, { maxDraftChars: Number.POSITIVE_INFINITY });

    expect(map.safe?.tabs[0]?.draft).toBe(fullDraft);
  });

  it('tracks the active draft past discarded tabs even when two tabs share a thread', () => {
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: 'k',
      activeIndex: 1,
      tabs: [
        null,
        { threadId: 'th-a', draft: '  selected\n', notePaths: ['A.md'] },
        { threadId: 'th-a', draft: 'other', notePaths: ['B.md'] },
      ],
    })!;

    expect(snapshot.tabs).toHaveLength(2);
    expect(snapshot.tabs[snapshot.activeIndex]).toEqual({
      threadId: 'th-a', draft: '  selected\n', notePaths: ['A.md'],
    });
  });

  it('reserves a slot for the active draft beyond the tab limit', () => {
    const tabs = Array.from({ length: MAX_SNAPSHOT_TABS }, (_, index) => ({ draft: String(index) }));
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: 'k',
      activeIndex: tabs.length,
      tabs: [...tabs, { draft: 'working copy', threadId: 'th-active', notePaths: ['New.md'] }],
    })!;

    expect(snapshot.tabs).toHaveLength(MAX_SNAPSHOT_TABS);
    expect(snapshot.tabs[0]?.draft).toBe('0');
    expect(snapshot.tabs[snapshot.activeIndex]).toEqual({
      draft: 'working copy', threadId: 'th-active', notePaths: ['New.md'],
    });
  });

  it('keeps the newest draft per normalized profile before applying the profile limit', () => {
    const profiles: Record<string, unknown> = {
      ' /vault::p ': { version: 1, updatedAt: 42, tabs: [{ draft: 'new' }] },
      '/vault::p': { version: 1, updatedAt: 41, tabs: [{ draft: 'old' }] },
      ' ': { version: 1, key: '/vault::p', updatedAt: 43, tabs: [{ draft: 'wrong profile' }] },
    };
    for (let i = 0; i < MAX_SNAPSHOT_PROFILES - 1; i++) {
      profiles[`other-${i}`] = { version: 1, updatedAt: i, tabs: [{ draft: 'other' }] };
    }

    const map = sanitizeSnapshotMap(profiles);
    expect(map['/vault::p']?.tabs[0]?.draft).toBe('new');
    expect(Object.keys(map)).toHaveLength(MAX_SNAPSHOT_PROFILES);
    expect(map['other-0']).toBeDefined();
  });

  it('restores a missing current-note switch from the saved context mode', () => {
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: 'k',
      tabs: [
        { contextMode: 'explicit' },
        { contextMode: 'agentic' },
        { contextMode: 'related' },
        { contextMode: 'active' },
        { contextMode: 'related', includeCurrentNote: false, excludedContextPaths: ['Excluded.md'] },
        { draft: 'legacy' },
      ],
    })!;

    expect(snapshot.tabs.map(tab => tab.includeCurrentNote)).toEqual([false, false, true, true, false, undefined]);
    expect(snapshot.tabs[4]).toMatchObject({ contextMode: 'related', excludedContextPaths: ['Excluded.md'] });
    expect(snapshot.tabs[5]).toEqual({ draft: 'legacy', notePaths: [] });
  });

  it('keeps a Unicode heading at the anchor character limit without clipping longer locators', () => {
    const anchor = '标'.repeat(239) + '🧭';
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: 'k',
      tabs: [{
        anchoredRefs: [
          { path: 'A.md', kind: 'section', anchor },
          { path: 'B.md', kind: 'section', anchor: anchor + 'x' },
          { path: 'A.md', kind: 'block', anchor: 'claim' },
        ],
      }],
    });

    expect(snapshot?.tabs[0]?.anchoredRefs).toEqual([
      { path: 'A.md', kind: 'section', anchor },
      { path: 'A.md', kind: 'block', anchor: 'claim' },
    ]);
  });

  it('restores exact project identities without creating partial or forged bindings', () => {
    const projectId = '研'.repeat(199) + '🔬';
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: 'k',
      tabs: [projectId, projectId + 'x', 'project\nother', '  paper  '].map(value => ({
        knowledgeBinding: { mode: 'pinned', notePath: 'A.md', projectId: value },
      })),
    })!;

    expect(snapshot.tabs.map(tab => tab.knowledgeBinding?.projectId))
      .toEqual([projectId, undefined, undefined, 'paper']);
    expect(snapshot.tabs.every(tab => tab.knowledgeBinding?.notePath === 'A.md')).toBe(true);
  });

  it('keeps the newest parked drafts when snapshot stash storage reaches its limit', () => {
    const stashedDrafts = Object.fromEntries(Array.from({ length: MAX_SNAPSHOT_TABS + 1 }, (_, index) => [
      `th-${index}`,
      { draft: `draft-${index}`, notes: [] },
    ]));
    const snapshot = sanitizeSessionSnapshot({
      version: 1,
      key: 'k',
      tabs: [{ draft: '', notePaths: [], stashedDrafts }],
    });

    expect(Object.keys(snapshot?.tabs[0]?.stashedDrafts ?? {})).toEqual(
      Array.from({ length: MAX_SNAPSHOT_TABS }, (_, index) => `th-${index + 1}`),
    );
  });
});
