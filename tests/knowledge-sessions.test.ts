import { describe, expect, it } from 'vitest';
import {
  recordApprovedOutput,
  restorableKnowledgeBinding,
  sanitizeKnowledgeSessions,
  sessionsForKnowledgePath,
  shortKnowledgeTag,
  upsertKnowledgeSession,
} from '../src/sessions/knowledge-sessions';

describe('knowledge session metadata', () => {
  it('uses a short, stable tag without leaking the full path', () => {
    const tag = shortKnowledgeTag('note', 'Projects/Secret Customer/Research.md');
    expect(tag.length).toBeLessThanOrEqual(64);
    expect(tag).not.toContain('Secret Customer');
    expect(shortKnowledgeTag('note', 'Projects/Secret Customer/Research.md')).toBe(tag);
  });

  it('persists links and only adds outputs through the approved-output path', () => {
    let links = upsertKnowledgeSession([], {
      threadId: 'th-1',
      notePath: 'Notes/A.md',
      bindingMode: 'pinned',
      taskTitle: 'Read A',
    });
    expect(sessionsForKnowledgePath(links, 'Notes/A.md')).toHaveLength(1);
    expect(links[0]).toMatchObject({ bindingMode: 'pinned', status: 'active' });
    expect(links[0]!.outputs).toEqual([]);
    links = recordApprovedOutput(links, 'th-1', 'Notes/Output.md');
    expect(links[0]!.outputs[0]).toMatchObject({ path: 'Notes/Output.md', kind: 'note' });
  });

  it('rejects traversal paths, duplicates, and prototype keys', () => {
    const links = sanitizeKnowledgeSessions([
      { threadId: 'ok', notePath: '../secret.md' },
      { threadId: 'ok', notePath: 'Notes/A.md' },
      { threadId: '__proto__', notePath: 'Notes/A.md' },
      { threadId: 'b', notePath: 'Notes/B.md', outputs: [{ path: 'C.md', kind: 'canvas', approvedAt: 'now' }] },
    ]);
    expect(links.map(link => link.threadId)).toEqual(['ok', 'b']);
    expect(links[0]!.notePath).toBeUndefined();
    expect(links[1]!.outputs[0]!.kind).toBe('canvas');
  });

  it('never restores a session after an explicit unbind', () => {
    const pinned = upsertKnowledgeSession([], {
      threadId: 'th-1',
      notePath: 'Notes/A.md',
      bindingMode: 'pinned',
      taskTitle: 'Read A',
    })[0]!;
    expect(restorableKnowledgeBinding(pinned)).toMatchObject({ mode: 'pinned', notePath: 'Notes/A.md' });
    const unbound = upsertKnowledgeSession([pinned], {
      threadId: 'th-1',
      bindingMode: 'none',
      lastVisitedAt: new Date().toISOString(),
    })[0]!;
    expect(unbound.notePath).toBe('Notes/A.md');
    expect(restorableKnowledgeBinding(unbound)).toBeUndefined();
    expect(restorableKnowledgeBinding({ ...pinned, bindingMode: undefined })).toBeUndefined();
  });
});
