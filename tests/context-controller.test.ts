import { describe, expect, it } from 'vitest';
import { buildContextPack, serializeContextPack, type ContextSource } from '../src/context/context-pack';
import { buildContext, createContextController, invalidateContext, invalidateFile } from '../src/ui/context-controller';
import { createSessionTab } from '../src/ui/session-state';

describe('context-controller', () => {
  it('increments its revision and records the reason when the selection changes', () => {
    const state = createContextController();
    const revision = state.contextBuildSeq;
    invalidateContext(state, 'selection-changed');
    expect(state.contextBuildSeq).toBe(revision + 1);
    expect(state.contextDirty).toBe(true);
    expect(state.contextInvalidation).toBe('selection-changed');
  });

  it('returns the same pack for the inspector and wire payload', async () => {
    const state = createContextController();
    const pack = await buildContext(state, {
      prompt: '回答',
      mode: 'active',
      scope: { notePath: 'Notes/current.md' },
      sources: [{
        ref: { kind: 'selection', path: 'Notes/current.md', anchor: '1-2' },
        content: '选中的内容',
        retrievalReason: ['selection'],
      }],
    });
    expect(pack?.scope.notePath).toBe('Notes/current.md');
    expect(state.contextPack).toBe(pack);
    expect(serializeContextPack(pack!)).toContain('选中的内容');
    expect(state.contextDirty).toBe(false);
  });

  it('rejects a build when the source changes while reading', async () => {
    const state = createContextController();
    let release!: () => void;
    const sources = new Promise<ContextSource[]>(resolve => { release = () => resolve([]); });
    const pending = buildContext(state, { prompt: '回答', sources });
    invalidateContext(state, 'current-file-changed');
    release();
    expect(await pending).toBeUndefined();
    expect(state.contextInvalidation).toBe('current-file-changed');
    expect(state.contextPack).toBeUndefined();
  });

  it('does not let an older same-revision build replace the newest preview', async () => {
    const state = createContextController();
    let release!: () => void;
    const first = buildContext(state, { prompt: '旧', sources: [] }, async input => {
      await new Promise<void>(resolve => { release = resolve; });
      return buildContextPack(input);
    });
    await Promise.resolve();
    const latest = await buildContext(state, { prompt: '新', sources: [] });
    release();
    expect(await first).toBeUndefined();
    expect(state.contextPack).toBe(latest);
    expect(latest?.prompt).toBe('新');
  });

  it('tracks attachment renames and new Related candidates only when in scope', () => {
    const tab = createSessionTab({ id: 'a', badgeNumber: 1, notes: [{ path: 'before.md' }] });
    expect(invalidateFile(tab, 'root.md', 'outside.md')).toBe(false);
    expect(invalidateFile(tab, 'root.md', 'after.md', 'before.md')).toBe(true);
    expect(tab.contextInvalidation).toBe('attachment-changed');
    tab.contextMode = 'related';
    tab.includeCurrentNote = true;
    expect(invalidateFile(tab, 'root.md', 'new-backlink.md')).toBe(true);
    expect(tab.contextInvalidation).toBe('related-changed');
  });

  it('suppresses late failures from an obsolete build while surfacing current ones', async () => {
    const state = createContextController();
    const build = () => buildContext(state, { prompt: 'old', sources: Promise.reject(new Error('stale read')) });
    const pending = build();
    invalidateContext(state, 'draft-changed');
    await expect(pending).resolves.toBeUndefined();
    await expect(build()).rejects.toThrow('stale read');
  });
});
