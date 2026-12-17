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
});
