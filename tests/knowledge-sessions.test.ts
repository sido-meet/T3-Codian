import { describe, expect, it } from 'vitest';
import {
  recordApprovedOutput,
  restorableKnowledgeBinding,
  sanitizeKnowledgeSessions,
  sanitizeKnowledgeSessionLink,
  sessionsForKnowledgePath,
  projectEntryProjectId,
  shortKnowledgeTag,
  upsertKnowledgeSession,
} from '../src/sessions/knowledge-sessions';

describe('knowledge session metadata', () => {
  it('rejects drive-relative knowledge paths including approved outputs', () => {
    const row = sanitizeKnowledgeSessionLink({
      threadId: 't', notePath: 'D:note.md',
      outputs: [{ path: 'C:out.md', kind: 'note', approvedAt: '2026-12-30T00:00:00Z' }],
    });
    expect(row?.notePath).toBeUndefined();
    expect(row?.outputs).toEqual([]);
  });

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

  it('keeps restored knowledge paths relative and free of control characters', () => {
    const links = sanitizeKnowledgeSessions([{
      threadId: 'safe',
      notePath: ' Notes/A.md\n',
      projectEntryPath: 'Projects/entry.md\r',
      outputs: [{ path: 'Notes/Output.md\t', kind: 'note' }],
    }]);

    expect(links[0]).toMatchObject({
      threadId: 'safe',
      taskTitle: '知识工作会话',
      decisions: [],
      openQuestions: [],
      outputs: [],
      lastVisitedAt: new Date(0).toISOString(),
    });
    expect(links[0]).not.toHaveProperty('notePath');
    expect(links[0]).not.toHaveProperty('projectEntryPath');
  });

  it('rejects Windows, drive-qualified, and empty-segment Vault paths', () => {
    const links = sanitizeKnowledgeSessions([
      { threadId: 'windows', notePath: 'Notes\\Nested.md' },
      { threadId: 'drive-slash', notePath: 'C:/Vault/Note.md' },
      { threadId: 'empty-segment', notePath: 'Notes//Note.md' },
      { threadId: 'alternate-stream', notePath: 'Notes/Note.md:stream' },
      { threadId: 'delete-control', notePath: `Notes/Note${String.fromCharCode(0x7f)}.md` },
      { threadId: 'safe', notePath: 'Notes/Safe.md' },
    ]);

    expect(links.find(link => link.threadId === 'windows')).not.toHaveProperty('notePath');
    expect(links.find(link => link.threadId === 'drive-slash')).not.toHaveProperty('notePath');
    expect(links.find(link => link.threadId === 'empty-segment')).not.toHaveProperty('notePath');
    expect(links.find(link => link.threadId === 'alternate-stream')).not.toHaveProperty('notePath');
    expect(links.find(link => link.threadId === 'delete-control')).not.toHaveProperty('notePath');
    expect(links.find(link => link.threadId === 'safe')?.notePath).toBe('Notes/Safe.md');
  });

  it('orders sessions by valid last-visited timestamps when persisted data is malformed', () => {
    const links = sanitizeKnowledgeSessions([
      { threadId: 'invalid', notePath: 'Notes/A.md', lastVisitedAt: 'not-a-date' },
      { threadId: 'old', notePath: 'Notes/A.md', lastVisitedAt: '2026-12-20T00:00:00.000Z' },
      { threadId: 'new', notePath: 'Notes/A.md', lastVisitedAt: '2026-12-28T00:00:00.000Z' },
    ]);

    expect(sessionsForKnowledgePath(links, 'Notes/A.md').map(link => link.threadId))
      .toEqual(['new', 'old', 'invalid']);
  });

  it('deduplicates restored and newly approved outputs by normalized path', () => {
    let links = sanitizeKnowledgeSessions([{
      threadId: 'th-1',
      notePath: 'Notes/A.md',
      outputs: [
        { path: 'Notes/Output.md', kind: 'note', approvedAt: '2026-12-27T00:00:00.000Z' },
        { path: 'Notes/Output.md', kind: 'canvas', approvedAt: '2026-12-26T00:00:00.000Z' },
        { path: 'Notes/Other.md', kind: 'note', approvedAt: '2026-12-25T00:00:00.000Z' },
      ],
    }]);

    expect(links[0]!.outputs.map(output => output.path)).toEqual(['Notes/Output.md', 'Notes/Other.md']);
    links = recordApprovedOutput(links, 'th-1', ' Notes/Output.md ');
    expect(links[0]!.outputs.map(output => output.path)).toEqual(['Notes/Output.md', 'Notes/Other.md']);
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

  it('updates one knowledge session when the same thread identity is padded differently', () => {
    let links = upsertKnowledgeSession([], {
      threadId: ' th-1 ',
      notePath: 'Notes/A.md',
      taskTitle: 'Read A',
    });

    links = upsertKnowledgeSession(links, {
      threadId: '\tth-1\n',
      status: 'done',
    });

    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ threadId: 'th-1', status: 'done' });
  });

  it('drops control characters from persisted project identity metadata', () => {
    const link = sanitizeKnowledgeSessionLink({
      threadId: 'th-1',
      notePath: 'Notes/A.md',
      projectId: 'project-1\nforged',
    });

    expect(link).toMatchObject({ threadId: 'th-1', notePath: 'Notes/A.md' });
    expect(link).not.toHaveProperty('projectId');
    expect(projectEntryProjectId({ project: 'project-1\nforged' })).toBeUndefined();
  });

  it('rejects overlong thread and project IDs instead of updating a matching prefix', () => {
    const threadId = 't'.repeat(200);
    const projectId = '研'.repeat(199) + '🔬';
    const links = upsertKnowledgeSession([], { threadId, notePath: 'Original.md', projectId });
    const changed = upsertKnowledgeSession(links, { threadId: threadId + 'x', notePath: 'Other.md' });

    expect(changed).toEqual(links);
    expect(changed[0]).toMatchObject({ threadId, notePath: 'Original.md', projectId });
    expect(sanitizeKnowledgeSessionLink({ threadId: threadId + 'x' })).toBeUndefined();
    expect(projectEntryProjectId({ t3_project: projectId + 'x' })).toBeUndefined();
    expect(sanitizeKnowledgeSessionLink({ threadId, projectId: projectId + 'x' })).not.toHaveProperty('projectId');
  });

  it('never redirects an overlong note or output path to a different file at the length limit', () => {
    const path = 'a/'.repeat(248) + 'A.md';
    const otherPath = path + '.md';
    const links = sanitizeKnowledgeSessions([{
      threadId: 'th-1',
      bindingMode: 'pinned',
      notePath: otherPath,
      projectEntryPath: otherPath,
      outputs: [{ path: otherPath }],
    }]);

    expect(sessionsForKnowledgePath(links, path)).toEqual([]);
    expect(restorableKnowledgeBinding(links[0])).toBeUndefined();
    expect(links[0]?.outputs).toEqual([]);
    const valid = upsertKnowledgeSession([], { threadId: 'th-2', notePath: path, bindingMode: 'pinned' });
    expect(sessionsForKnowledgePath(valid, path)).toHaveLength(1);
    expect(recordApprovedOutput(valid, 'th-2', otherPath)).toEqual(valid);
  });

  it('clears stale project metadata when a follow binding moves to a note without a project', () => {
    const linked = upsertKnowledgeSession([], {
      threadId: 'th-1', bindingMode: 'follow', notePath: 'Project.md',
      projectId: 'old', projectEntryPath: 'Project.md', taskTitle: 'Research',
    });
    const updated = upsertKnowledgeSession(linked, { threadId: 'th-1', status: 'blocked' });
    expect(updated[0]).toMatchObject({ projectId: 'old', projectEntryPath: 'Project.md' });

    const moved = upsertKnowledgeSession(updated, {
      threadId: 'th-1', bindingMode: 'follow', notePath: 'Inbox.md',
    });
    expect(sessionsForKnowledgePath(moved, 'Project.md')).toEqual([]);
    expect(restorableKnowledgeBinding(moved[0])).toEqual({ mode: 'follow', notePath: 'Inbox.md' });
    expect(moved[0]).toMatchObject({ taskTitle: 'Research', status: 'blocked' });

    const removed = upsertKnowledgeSession(linked, {
      threadId: 'th-1', bindingMode: 'follow', notePath: 'Project.md',
    });
    expect(restorableKnowledgeBinding(removed[0])).toEqual({ mode: 'follow', notePath: 'Project.md' });
  });

  it('keeps the newest duplicate session so an older pin cannot resurrect a later unbind', () => {
    const links = sanitizeKnowledgeSessions([
      { threadId: 'th-1', bindingMode: 'pinned', notePath: 'A.md', lastVisitedAt: '2026-12-29T09:00:00+09:00' },
      { threadId: ' th-1 ', bindingMode: 'none', lastVisitedAt: '2026-12-29T01:00:00Z' },
      { threadId: 'th-1', bindingMode: 'follow', notePath: 'B.md', lastVisitedAt: '2026-12-28T23:00:00Z' },
    ]);

    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ threadId: 'th-1', bindingMode: 'none' });
    expect(restorableKnowledgeBinding(links[0])).toBeUndefined();
  });

  it('retains the most recent sessions before applying the storage limit', () => {
    const older = Array.from({ length: 200 }, (_, i) => ({
      threadId: `old-${i}`, notePath: 'A.md', lastVisitedAt: '2026-12-28T00:00:00Z',
    }));
    const links = sanitizeKnowledgeSessions([
      ...older,
      { threadId: 'latest', notePath: 'A.md', lastVisitedAt: '2026-12-29T00:00:00Z' },
    ]);

    expect(links).toHaveLength(200);
    expect(sessionsForKnowledgePath(links, 'A.md', 2).map(link => link.threadId))
      .toEqual(['latest', 'old-0']);
  });

  it('excludes explicitly unbound sessions before limiting matches while retaining legacy links', () => {
    const links = sanitizeKnowledgeSessions([
      { threadId: 'old', bindingMode: 'none', notePath: 'A.md', projectEntryPath: 'P.md', lastVisitedAt: '2026-12-29T00:00:00Z' },
      { threadId: 'legacy', notePath: 'A.md', projectEntryPath: 'P.md', lastVisitedAt: '2026-12-28T00:00:00Z' },
    ]);

    expect(sessionsForKnowledgePath(links, 'A.md', 1).map(link => link.threadId)).toEqual(['legacy']);
    expect(sessionsForKnowledgePath(links, 'P.md', 1).map(link => link.threadId)).toEqual(['legacy']);
    expect(links.find(link => link.threadId === 'old')?.notePath).toBe('A.md');
  });

  it('stops recording new approved outputs after unbinding and preserves previous approvals', () => {
    const linked = upsertKnowledgeSession([], { threadId: 'th-1', bindingMode: 'pinned', notePath: 'A.md' });
    const first = recordApprovedOutput(linked, 'th-1', 'First.md');
    const unbound = upsertKnowledgeSession(first, { threadId: 'th-1', bindingMode: 'none' });
    const result = recordApprovedOutput(unbound, 'th-1', 'Unrelated.md');

    expect(result[0]?.outputs.map(output => output.path)).toEqual(['First.md']);
    expect(result).toEqual(unbound);
  });

  it('looks up the same normalized thread identity when recording an approved output', () => {
    const links = upsertKnowledgeSession([], { threadId: ' th-1 ', notePath: 'A.md', bindingMode: 'pinned' });
    const result = recordApprovedOutput(links, ' th-1 ', 'Output.md');

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ threadId: 'th-1', outputs: [{ path: 'Output.md' }] });
  });

  it('recognizes project frontmatter keys regardless of casing', () => {
    expect(projectEntryProjectId({ Project: 'project-1' })).toBe('project-1');
    expect(projectEntryProjectId({ T3_Project: 'top', PROJECT_ID: 'fallback' })).toBe('top');
    expect(projectEntryProjectId({
      T3_Project: 'bad\nvalue',
      Project_Id: 'project-2',
      project: 'project-3',
    })).toBe('project-2');
  });

  it('keeps the original task title when a follow-up re-links the same knowledge session', () => {
    let links = upsertKnowledgeSession([], {
      threadId: 'th-1',
      notePath: 'Notes/A.md',
      bindingMode: 'pinned',
      taskTitle: 'Review chapter',
    });
    links = upsertKnowledgeSession(links, {
      threadId: 'th-1',
      notePath: 'Notes/A.md',
      bindingMode: 'pinned',
      taskTitle: 'Shorten section two',
      lastVisitedAt: '2026-12-31T01:00:00.000Z',
    });

    expect(links[0]).toMatchObject({
      taskTitle: 'Review chapter',
      lastVisitedAt: '2026-12-31T01:00:00.000Z',
    });

    links = upsertKnowledgeSession(links, { threadId: 'th-1', taskTitle: 'Renamed explicitly' });
    expect(links[0]?.taskTitle).toBe('Renamed explicitly');
  });
});
