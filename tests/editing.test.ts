import { describe, expect, it, vi } from 'vitest';
import { FileSystemAdapter, MarkdownView } from 'obsidian';
import type { App, Editor, WorkspaceLeaf } from 'obsidian';
import { applyPreparedEdit, prepareEditProposal, wikilinkTarget } from '../src/editing/apply';
import {
  applySectionEdit,
  blockBounds,
  contentHash,
  lineDiff,
  parseEditProposals,
  sectionBounds,
} from '../src/editing/proposals';

function editFence(value: unknown): string {
  return ['```t3c-edit', JSON.stringify(value), '```'].join('\n');
}

function activeWorkspace(file: { path: string }, editor: Editor) {
  const view = Object.assign(new MarkdownView({} as WorkspaceLeaf), { file, editor });
  return { getMostRecentLeaf: () => ({ view }) };
}

async function prepareSelectionReview() {
  const file = { path: 'Draft.md', extension: 'md', stat: { mtime: 1 } };
  const text = 'Original\nsame\n';
  const read = vi.fn(async () => text);
  const replaceRange = vi.fn();
  const editor = {
    getValue: () => text,
    getSelection: () => 'same',
    getCursor: (side: string) => ({ line: 1, ch: side === 'to' ? 4 : 0 }),
    replaceRange,
  } as unknown as Editor;
  const workspace = activeWorkspace(file, editor);
  const app = {
    workspace,
    vault: {
      adapter: Object.assign(new FileSystemAdapter(), { getBasePath: () => process.cwd() }),
      getAbstractFileByPath: (path: string) => path === file.path ? file : undefined,
      cachedRead: async () => text,
      read,
    },
  } as unknown as App;
  const deps = { activePath: file.path, activeEditor: editor };
  const prepared = await prepareEditProposal(app, {
    id: 'selection', kind: 'replace-selection', path: file.path, before: 'same',
    after: 'revision', reason: 'test', risk: 'low',
  }, deps);
  return { app, deps, prepared, read, replaceRange, view: workspace.getMostRecentLeaf().view };
}

async function prepareLinkedCreation(content: string) {
  const source = { path: 'Index.md', extension: 'md', stat: { mtime: 1 }, content };
  const files = new Map([[source.path, source]]);
  const beforeLink = vi.fn<() => void>();
  const read = async (file: typeof source) => file.content;
  const app = {
    vault: {
      adapter: Object.assign(new FileSystemAdapter(), { getBasePath: () => process.cwd() }),
      getAbstractFileByPath: (path: string) => files.get(path),
      cachedRead: read,
      read,
      create: async (path: string, body: string) => {
        const file = { path, extension: 'md', stat: { mtime: 2 }, content: body };
        files.set(path, file);
        return file;
      },
      process: async (file: typeof source, fn: (body: string) => string) => {
        beforeLink();
        file.content = fn(file.content);
      },
    },
    fileManager: {
      trashFile: async (file: typeof source) => { files.delete(file.path); },
    },
  } as unknown as App;
  const [proposal] = parseEditProposals(editFence({
    kind: 'create-note', path: 'Draft.md', after: '# Draft', linkFrom: source.path,
  }));
  const prepared = await prepareEditProposal(app, proposal);
  return { app, prepared, files, source, beforeLink };
}

describe('structured edit proposals', () => {
  it('keeps examples inside ordinary fences out of the edit review', () => {
    const example = editFence({ kind: 'create-note', path: 'Example.md', after: 'example' });
    const real = editFence({ kind: 'create-note', path: 'Real.md', after: 'real' });
    const markdown = [
      '````markdown', example, '````',
      '~~~md', example, '~~~',
      example.replace('t3c-edit', 't3c-edit-example'),
      real,
    ].join('\r\n');

    expect(parseEditProposals(markdown).map(proposal => proposal.path)).toEqual(['Real.md']);
  });

  it('assigns independent approval IDs across fences and generated or truncated ID collisions', () => {
    const note = { kind: 'create-note', after: 'body' };
    const prefix = 'x'.repeat(120);
    const markdown = [
      editFence([{ ...note, id: 'edit-2', path: 'A.md' }, { ...note, path: 'B.md' }]),
      editFence([
        { ...note, id: 'edit-2', path: 'C.md' },
        { ...note, id: prefix + 'a', path: 'D.md' },
        { ...note, id: prefix + 'b', path: 'E.md' },
      ]),
    ].join('\n');

    const ids = parseEditProposals(markdown).map(proposal => proposal.id);
    expect(ids).toHaveLength(5);
    expect(ids[0]).toBe('edit-2');
    expect(new Set(ids).size).toBe(5);
    expect(ids.every(id => id.length <= 120)).toBe(true);
    expect(parseEditProposals(markdown).map(proposal => proposal.id)).toEqual(ids);
  });

  it('rejects an invalid explicit linkFrom instead of offering an unlinked creation', () => {
    const note = { kind: 'create-note', after: 'body' };
    const proposals = parseEditProposals(editFence([
      { ...note, path: 'Bad.md', linkFrom: '../Index.md' },
      { ...note, path: 'Empty.md', linkFrom: '  ' },
      { ...note, path: 'Malformed.md', linkFrom: ['Index.md'] },
      { ...note, path: 'Standalone.md' },
      { ...note, path: 'Linked.md', linkFrom: './Index.md' },
    ]));

    expect(proposals.map(proposal => [proposal.path, proposal.linkFrom])).toEqual([
      ['Standalone.md', undefined], ['Linked.md', 'Index.md'],
    ]);
  });

  it('parses multiple proposals and rejects unsafe or malformed paths', () => {
    const proposals = parseEditProposals([
      '```t3c-edit',
      JSON.stringify([
        { id: 'one', kind: 'insert-section', path: 'Notes/A.md', anchor: { type: 'heading', value: 'Method' }, after: 'New method', reason: 'test' },
        { id: 'bad', kind: 'create-note', path: '../Outside.md', after: 'nope' },
      ]),
      '```',
    ].join('\n'));
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ id: 'one', kind: 'insert-section', path: 'Notes/A.md' });
  });

  it('rejects Windows separators, drive-qualified paths, and empty path segments', () => {
    const proposals = parseEditProposals([
      '```t3c-edit',
      JSON.stringify([
        { id: 'windows', kind: 'create-note', path: 'Notes\\Nested.md', after: 'x' },
        { id: 'drive', kind: 'create-note', path: 'C:/Vault/Note.md', after: 'x' },
        { id: 'empty', kind: 'create-note', path: 'Notes//Note.md', after: 'x' },
        { id: 'safe', kind: 'create-note', path: 'Notes/Safe.md', after: 'x' },
      ]),
      '```',
    ].join('\n'));

    expect(proposals.map(proposal => proposal.id)).toEqual(['safe']);
  });

  it('rejects controls and drive-relative note edits before path normalization', () => {
    const paths = ['C:note.md', '\tWrong.md', 'Bad\rName.md', 'Good.md'];
    const proposals = parseEditProposals(editFence(paths.map(path => ({
      kind: 'create-note', after: 'body', path,
    }))));
    expect(proposals.map(proposal => proposal.path)).toEqual(['Good.md']);
  });

  it('rejects an overlong path instead of truncating it to another target', () => {
    const proposals = parseEditProposals([
      '```t3c-edit',
      JSON.stringify([
        { id: 'long', kind: 'create-note', path: `Notes/${'a'.repeat(495)}.md`, after: 'x' },
        { id: 'safe', kind: 'create-note', path: 'Notes/Safe.md', after: 'x' },
      ]),
      '```',
    ].join('\n'));

    expect(proposals.map(proposal => proposal.id)).toEqual(['safe']);
  });

  it('rejects proposals instead of silently truncating content-bearing fields', () => {
    const proposals = parseEditProposals([
      '```t3c-edit',
      JSON.stringify([
        { id: 'long-after', kind: 'create-note', path: 'Notes/After.md', after: 'x'.repeat(200_001) },
        { id: 'long-property', kind: 'update-properties', path: 'Notes/Property.md', properties: { title: 'x'.repeat(10_001) } },
        { id: 'long-list', kind: 'update-properties', path: 'Notes/List.md', properties: { tags: ['x'.repeat(501)] } },
        { id: 'long-anchor', kind: 'insert-section', path: 'Notes/Anchor.md', anchor: { type: 'heading', value: 'x'.repeat(241) }, after: 'x' },
        { id: 'safe', kind: 'create-note', path: 'Notes/Safe.md', after: 'x' },
      ]),
      '```',
    ].join('\n'));

    expect(proposals.map(proposal => proposal.id)).toEqual(['safe']);
  });

  it('keeps frontmatter and surrounding sections when inserting or completing a section', () => {
    const before = ['---', 'title: A', '---', '', '# Method', '', 'Old', '', '# Results', '', 'done'].join('\n');
    const insert = applySectionEdit(before, {
      id: 'i', kind: 'insert-section', path: 'A.md', after: 'New text', reason: 'test', risk: 'low',
      anchor: { type: 'heading', value: 'Method' }, before: '',
    });
    expect(insert).toContain('title: A');
    expect(insert).toContain('New text');
    expect(insert).toContain('# Results');
    expect(sectionBounds(before, 'Method')).toBeDefined();
  });

  it('preserves CRLF line endings and exact section offsets', () => {
    const before = '# Method\r\n\r\nOld\r\n\r\n# Results\r\n\r\nDone\r\n';
    const bounds = sectionBounds(before, 'Method')!;
    expect(before.slice(bounds.start, bounds.end)).toBe('# Method\r\n\r\nOld\r\n\r\n');
    const updated = applySectionEdit(before, {
      id: 'crlf', kind: 'insert-section', path: 'A.md', after: 'New text', reason: 'test', risk: 'low',
      anchor: { type: 'heading', value: 'Method' }, before: '',
    });
    expect(updated).toContain('# Method\r\n\r\nOld\r\n\r\nNew text\r\n\r\n# Results');
    expect(updated).not.toMatch(/(^|[^\r])\n/);
  });

  it('resolves block anchors and inserts after the referenced block without mixing line endings', () => {
    const before = 'Intro\r\n\r\nClaim text ^claim-1\r\n\r\n# Next\r\n';
    const bounds = blockBounds(before, '^claim-1')!;
    expect(before.slice(bounds.start, bounds.end)).toBe('Claim text ^claim-1\r\n');
    const updated = applySectionEdit(before, {
      id: 'block', kind: 'insert-section', path: 'A.md', after: 'Evidence', reason: 'test', risk: 'low',
      anchor: { type: 'block', value: 'claim-1' }, before: '',
    });
    expect(updated).toBe('Intro\r\n\r\nClaim text ^claim-1\r\n\r\nEvidence\r\n\r\n# Next\r\n');
  });

  it('ignores headings and block markers inside fenced code blocks', () => {
    const markdown = [
      '# Method',
      '',
      'Old',
      '',
      '```md',
      '# Fake heading',
      '^fake-block',
      '```',
      '',
      '# Results',
      '',
      'Done',
      '',
    ].join('\n');
    const bounds = sectionBounds(markdown, 'Method')!;
    expect(markdown.slice(bounds.start, bounds.end)).toContain('# Fake heading');
    expect(bounds.end).toBe(markdown.indexOf('# Results'));
    expect(blockBounds(markdown, 'fake-block')).toBeUndefined();
    const updated = applySectionEdit(markdown, {
      id: 'fenced', kind: 'insert-section', path: 'A.md', after: 'New text', reason: 'test', risk: 'low',
      anchor: { type: 'heading', value: 'Method' }, before: '',
    });
    const inserted = updated.indexOf('New text');
    expect(inserted).toBeGreaterThan(updated.indexOf('```md'));
    expect(inserted).toBeLessThan(updated.indexOf('# Results'));
  });

  it.each([['%%', '%%'], ['<!--', '-->']])('skips hidden heading and block anchors inside %s comments', (open, close) => {
    const markdown = [
      '# Method', 'Visible', open, '# Example', 'Hidden ^sample', close,
      'Still visible', '', '# Results', 'Done',
    ].join('\r\n');
    const updated = applySectionEdit(markdown, {
      id: 'visible', kind: 'complete-section', path: 'A.md', before: '', after: 'Added',
      reason: 'test', risk: 'low', anchor: { type: 'heading', value: 'Method' },
    });

    expect.soft(updated).toBe(markdown.replace('# Results', 'Added\r\n\r\n# Results'));
    expect.soft(sectionBounds(markdown, 'Example')).toBeUndefined();
    expect(blockBounds(markdown, 'sample')).toBeUndefined();
  });

  it('retains the original blank lines after a block and at the end of a completed section', () => {
    const proposal = {
      id: 'blank-lines', kind: 'complete-section' as const, path: 'A.md', before: '',
      after: 'New\nline', reason: 'test', risk: 'low' as const,
    };
    const block = applySectionEdit('Claim ^one\r\n\r\n\r\nNext\r\n', {
      ...proposal, anchor: { type: 'block', value: 'one' },
    });
    const section = applySectionEdit('# Method\rOld\r\r\r', {
      ...proposal, anchor: { type: 'heading', value: 'Method' },
    });

    expect.soft(block).toBe('Claim ^one\r\n\r\nNew\r\nline\r\n\r\n\r\nNext\r\n');
    expect(section).toBe('# Method\rOld\r\rNew\rline\r\r\r');
  });

  it('does not close a fenced code block on a four-space-indented fence line', () => {
    const markdown = [
      '```md',
      'content',
      '    ```',
      '# Fake heading',
      '```',
      '',
      '# Real heading',
    ].join('\n');

    expect(sectionBounds(markdown, 'Fake heading')).toBeUndefined();
    expect(sectionBounds(markdown, 'Real heading')).toBeDefined();
  });

  it('does not treat an indented horizontal rule as frontmatter', () => {
    const markdown = ['  ---', '', '# Method', '', 'Old'].join('\n');

    expect(sectionBounds(markdown, 'Method')).toBeDefined();
  });

  it('rejects duplicate heading and block anchors instead of choosing the first match', () => {
    const duplicateHeading = '# Method\nFirst\n# Method\nSecond\n';
    const duplicateBlock = 'First ^claim\n\nSecond ^claim\n';

    expect(() => sectionBounds(duplicateHeading, 'Method')).toThrow('锚点不唯一');
    expect(() => blockBounds(duplicateBlock, 'claim')).toThrow('锚点不唯一');
    expect(() => applySectionEdit(duplicateHeading, {
      id: 'duplicate-heading', kind: 'insert-section', path: 'A.md', before: '', after: 'Added',
      reason: 'test', risk: 'low', anchor: { type: 'heading', value: 'Method' },
    })).toThrow('锚点不唯一');
    expect(() => applySectionEdit(duplicateBlock, {
      id: 'duplicate-block', kind: 'insert-section', path: 'A.md', before: '', after: 'Added',
      reason: 'test', risk: 'low', anchor: { type: 'block', value: 'claim' },
    })).toThrow('锚点不唯一');
  });

  it('rejects an explicitly unknown anchor type instead of defaulting to heading', () => {
    const proposals = parseEditProposals([
      '```t3c-edit',
      JSON.stringify([
        { id: 'unknown', kind: 'insert-section', path: 'Notes/A.md', anchor: { type: 'paragraph', value: 'Method' }, after: 'x' },
        { id: 'safe', kind: 'insert-section', path: 'Notes/B.md', anchor: { type: 'heading', value: 'Method' }, after: 'x' },
      ]),
      '```',
    ].join('\n'));

    expect(proposals.map(proposal => proposal.id)).toEqual(['safe']);
  });

  it('parses an edit proposal whose body contains a fenced Markdown code block', () => {
    const markdown = [
      '```t3c-edit',
      JSON.stringify({
        id: 'code',
        kind: 'create-note',
        path: 'Notes/Code.md',
        after: '# Code\n\n```ts\nconst value = 1;\n```\n',
        reason: 'test',
        risk: 'low',
      }),
      '```',
    ].join('\n');
    expect(parseEditProposals(markdown)).toHaveLength(1);
  });

  it('produces deterministic line diffs and hashes', () => {
    const diff = lineDiff('a\nb', 'a\nc');
    expect(diff.map(row => row.type)).toEqual(['same', 'remove', 'add']);
    expect(contentHash('same')).toBe(contentHash('same'));
    expect(contentHash('same')).not.toBe(contentHash('other'));
  });

  it('creates a note and appends the optional wikilink only when the source revision is unchanged', async () => {
    const vaultPath = process.cwd();
    let source = '# Index\r\n\r\n- existing\r\n';
    let created: { path: string; content: string } | undefined;
    const sourceFile = {
      path: 'Notes/Index.md',
      name: 'Index.md',
      basename: 'Index',
      extension: 'md',
      stat: { mtime: 1, size: source.length },
    };
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === sourceFile.path ? sourceFile : undefined,
        cachedRead: async (file: { path: string }) => file.path === sourceFile.path ? source : '',
        createFolder: async () => undefined,
        create: async (path: string, content: string) => { created = { path, content }; },
        process: async (file: { path: string }, fn: (content: string) => string) => {
          if (file.path === sourceFile.path) source = fn(source);
        },
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;
    const proposal = {
      id: 'new',
      kind: 'create-note' as const,
      path: 'Notes/New Note.md',
      before: '',
      after: '# New Note\n',
      linkFrom: 'Notes/Index.md',
      reason: 'test',
      risk: 'low' as const,
    };
    const prepared = await prepareEditProposal(app, proposal);
    await applyPreparedEdit(app, prepared);
    expect(wikilinkTarget('Notes/New Note.md')).toBe('Notes/New Note');
    expect(created).toEqual({ path: 'Notes/New Note.md', content: '# New Note\n' });
    expect(source).toBe('# Index\r\n\r\n- existing\r\n\r\n[[Notes/New Note]]\r\n');

    created = undefined;
    const second = await prepareEditProposal(app, { ...proposal, id: 'new-2', path: 'Notes/Second.md' });
    source = '# Index changed\r\n';
    await expect(applyPreparedEdit(app, second)).rejects.toThrow('已被外部修改');
    expect(created).toBeUndefined();
  });

  it('does not append a duplicate wikilink when the source already contains it', async () => {
    const vaultPath = process.cwd();
    let source = '# Index\n\n[[Notes/New]]\n';
    let created: { path: string } | undefined;
    const sourceFile = {
      path: 'Notes/Index.md',
      name: 'Index.md',
      basename: 'Index',
      extension: 'md',
      stat: { mtime: 1, size: source.length },
    };
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === sourceFile.path ? sourceFile : undefined,
        cachedRead: async (file: { path: string }) => file.path === sourceFile.path ? source : '',
        createFolder: async () => undefined,
        create: async (path: string) => {
          created = { path };
          return created;
        },
        process: async (file: { path: string }, fn: (content: string) => string) => {
          if (file.path === sourceFile.path) source = fn(source);
        },
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;

    const prepared = await prepareEditProposal(app, {
      id: 'duplicate-link',
      kind: 'create-note',
      path: 'Notes/New.md',
      before: '',
      after: '# New\n',
      linkFrom: sourceFile.path,
      reason: 'test',
      risk: 'low',
    });

    await applyPreparedEdit(app, prepared);
    expect(created).toEqual({ path: 'Notes/New.md' });
    expect(source).toBe('# Index\n\n[[Notes/New]]\n');
  });

  it('appends a wikilink when the same literal only appears in frontmatter, comments, or a code fence', async () => {
    const vaultPath = process.cwd();
    let source = [
      '---',
      'example: "[[Notes/New]]"',
      '---',
      '```md',
      '[[Notes/New]]',
      '```',
      '%% [[Notes/New]] %%',
      '# Index',
    ].join('\n');
    const sourceFile = {
      path: 'Notes/Index.md',
      name: 'Index.md',
      basename: 'Index',
      extension: 'md',
      stat: { mtime: 1, size: source.length },
    };
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === sourceFile.path ? sourceFile : undefined,
        cachedRead: async (file: { path: string }) => file.path === sourceFile.path ? source : '',
        createFolder: async () => undefined,
        create: async () => ({ path: 'Notes/New.md' }),
        process: async (file: { path: string }, fn: (content: string) => string) => {
          if (file.path === sourceFile.path) source = fn(source);
        },
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;

    const prepared = await prepareEditProposal(app, {
      id: 'semantic-link',
      kind: 'create-note',
      path: 'Notes/New.md',
      before: '',
      after: '# New\n',
      linkFrom: sourceFile.path,
      reason: 'test',
      risk: 'low',
    });

    await applyPreparedEdit(app, prepared);
    expect(source.endsWith('# Index\n\n[[Notes/New]]')).toBe(true);
  });

  it.each([
    ['# Index\rBody', '# Index\rBody\r\r[[Draft]]'],
    ['# Index\r\n\r\n\r\n', '# Index\r\n\r\n[[Draft]]\r\n\r\n\r\n'],
  ])('preserves the final line breaks of a link source %j', async (before, expected) => {
    const { app, prepared, source } = await prepareLinkedCreation(before);
    await applyPreparedEdit(app, prepared);
    expect(source.content).toBe(expected);
  });

  it('preserves a concurrent user edit to a newly created note when linking fails', async () => {
    const { app, prepared, source, files, beforeLink } = await prepareLinkedCreation('# Index');
    beforeLink.mockImplementation(() => {
      files.get('Draft.md')!.content += '\nUser edit';
      source.content += '\nSource changed';
    });

    await expect.soft(applyPreparedEdit(app, prepared)).rejects.toThrow('已保留');
    expect(files.get('Draft.md')?.content).toBe('# Draft\nUser edit');
    expect(source.content).toBe('# Index\nSource changed');
  });

  it('never trashes a replacement occupying the new note path when linking fails', async () => {
    const { app, prepared, source, files, beforeLink } = await prepareLinkedCreation('# Index');
    const replacement = { path: 'Draft.md', extension: 'md', stat: { mtime: 3 }, content: '# Draft' };
    beforeLink.mockImplementation(() => {
      files.set(replacement.path, replacement);
      source.content = '# Changed';
    });

    await expect.soft(applyPreparedEdit(app, prepared)).rejects.toThrow('已保留');
    expect(files.get('Draft.md')).toBe(replacement);
  });

  it('rolls back the new note when the link source changes after create', async () => {
    const vaultPath = process.cwd();
    let source = '# Index\r\n';
    let created: { path: string; content: string } | undefined;
    let deleted: string | undefined;
    const sourceFile = {
      path: 'Notes/Index.md',
      name: 'Index.md',
      basename: 'Index',
      extension: 'md',
      stat: { mtime: 1, size: source.length },
    };
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === sourceFile.path ? sourceFile : created?.path === path ? created : undefined,
        cachedRead: async (file: { path: string }) => file.path === sourceFile.path ? source : '',
        read: async (file: { content: string }) => file.content,
        createFolder: async () => undefined,
        create: async (path: string, content: string) => {
          created = { path, content };
          return created;
        },
        process: async (file: { path: string }, fn: (content: string) => string) => {
          if (file.path === sourceFile.path) {
            source = '# Index changed\r\n';
            source = fn(source);
          }
        },
      },
      metadataCache: { getFileCache: () => undefined },
      fileManager: {
        trashFile: async (file: { path: string }) => {
          deleted = file.path;
          created = undefined;
        },
      },
    } as unknown as App;
    const prepared = await prepareEditProposal(app, {
      id: 'rollback',
      kind: 'create-note',
      path: 'Notes/Rollback.md',
      before: '',
      after: '# Rollback\n',
      linkFrom: 'Notes/Index.md',
      reason: 'test',
      risk: 'low',
    });
    await expect(applyPreparedEdit(app, prepared)).rejects.toThrow('已回滚新笔记');
    expect(deleted).toBe('Notes/Rollback.md');
    expect(created).toBeUndefined();
    expect(source).toBe('# Index changed\r\n');
  });

  it('creates missing parent folders before creating a note', async () => {
    const vaultPath = process.cwd();
    const folders = new Set<string>();
    let created: { path: string; content: string } | undefined;
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => folders.has(path) ? { path, children: [] } : undefined,
        createFolder: async (path: string) => {
          folders.add(path);
          return { path, children: [] };
        },
        create: async (path: string, content: string) => {
          created = { path, content };
          return { path };
        },
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;

    const prepared = await prepareEditProposal(app, {
      id: 'nested',
      kind: 'create-note',
      path: 'Projects/New/Note.md',
      before: '',
      after: '# Note\n',
      reason: 'test',
      risk: 'low',
    });
    await applyPreparedEdit(app, prepared);
    expect([...folders]).toEqual(['Projects', 'Projects/New']);
    expect(created).toEqual({ path: 'Projects/New/Note.md', content: '# Note\n' });
  });

  it('refuses to create a note when a parent segment is occupied by a file', async () => {
    const vaultPath = process.cwd();
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === 'Projects'
          ? { path, name: 'Projects', extension: 'md' }
          : undefined,
        createFolder: async () => undefined,
        create: async () => {
          throw new Error('create must not be called');
        },
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;

    const prepared = await prepareEditProposal(app, {
      id: 'blocked-parent',
      kind: 'create-note',
      path: 'Projects/New/Note.md',
      before: '',
      after: '# Note\n',
      reason: 'test',
      risk: 'low',
    });
    await expect(applyPreparedEdit(app, prepared)).rejects.toThrow('路径已被文件占用');
  });

  it('tolerates a parent folder created concurrently', async () => {
    const vaultPath = process.cwd();
    const folders = new Set<string>();
    let created = '';
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => folders.has(path) ? { path, children: [] } : undefined,
        createFolder: async (path: string) => {
          folders.add(path);
          if (path === 'Projects') throw new Error('Folder already exists');
        },
        create: async (path: string) => {
          created = path;
          return { path };
        },
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;

    const prepared = await prepareEditProposal(app, {
      id: 'concurrent-parent',
      kind: 'create-note',
      path: 'Projects/New/Note.md',
      before: '',
      after: '# Note\n',
      reason: 'test',
      risk: 'low',
    });
    await applyPreparedEdit(app, prepared);
    expect(created).toBe('Projects/New/Note.md');
  });

  it('does not duplicate the note when preparing and applying a section edit', async () => {
    const vaultPath = process.cwd();
    let content = '# Paper\n\n## Method\n\nOld\n\n## Results\n\nDone\n';
    const file = {
      path: 'Notes/Paper.md',
      name: 'Paper.md',
      basename: 'Paper',
      extension: 'md',
      stat: { mtime: 1, size: content.length },
    };
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === file.path ? file : undefined,
        cachedRead: async () => content,
        process: async (_file: { path: string }, fn: (value: string) => string) => {
          content = fn(content);
        },
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;
    const proposal = {
      id: 'section',
      kind: 'insert-section' as const,
      path: 'Notes/Paper.md',
      anchor: { type: 'heading' as const, value: 'Method' },
      before: '',
      after: 'Added',
      reason: 'test',
      risk: 'low' as const,
    };
    const prepared = await prepareEditProposal(app, proposal);
    expect(prepared.diff.filter(row => row.type === 'add').map(row => row.text)).toContain('Added');
    await applyPreparedEdit(app, prepared);
    expect(content).toBe('# Paper\n\n## Method\n\nOld\n\nAdded\n\n## Results\n\nDone\n');
  });

  it('uses one target snapshot for both the edit diff and its approval revision', async () => {
    const vaultPath = process.cwd();
    const first = '# Paper\n\n## Method\n\nOld\n';
    const second = '# Paper\n\n## Method\n\nChanged between reads\n';
    const file = {
      path: 'Notes/Race.md',
      name: 'Race.md',
      basename: 'Race',
      extension: 'md',
      stat: { mtime: 1, size: first.length },
    };
    let reads = 0;
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === file.path ? file : undefined,
        cachedRead: async () => (reads++ === 0 ? first : second),
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;

    const prepared = await prepareEditProposal(app, {
      id: 'race',
      kind: 'insert-section',
      path: file.path,
      anchor: { type: 'heading', value: 'Method' },
      before: '',
      after: 'Agent edit',
      reason: 'test',
      risk: 'low',
    });

    expect(prepared.before).toBe(first);
    expect(prepared.baseRevision.hash).toBe(contentHash(first));
    expect(prepared.diff.some(row => row.text === 'Changed between reads')).toBe(false);
  });

  it('rejects a section write when the file changes between prepare and apply', async () => {
    const vaultPath = process.cwd();
    let content = '# Paper\n\n## Method\n\nOld\n';
    const file = {
      path: 'Notes/Changed.md',
      name: 'Changed.md',
      basename: 'Changed',
      extension: 'md',
      stat: { mtime: 1, size: content.length },
    };
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === file.path ? file : undefined,
        cachedRead: async () => content,
        process: async (_file: { path: string }, fn: (value: string) => string) => {
          content = '# Paper\n\n## Method\n\nUser edit\n';
          content = fn(content);
        },
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;
    const prepared = await prepareEditProposal(app, {
      id: 'changed',
      kind: 'insert-section',
      path: 'Notes/Changed.md',
      anchor: { type: 'heading', value: 'Method' },
      before: '',
      after: 'Agent edit',
      reason: 'test',
      risk: 'low',
    });
    await expect(applyPreparedEdit(app, prepared)).rejects.toThrow('已被外部修改');
    expect(content).toContain('User edit');
    expect(content).not.toContain('Agent edit');
  });

  it('checks Properties revision inside processFrontMatter and updates only after approval', async () => {
    const vaultPath = process.cwd();
    let frontmatter: Record<string, unknown> = { tags: ['topic/retrieval'], status: 'reading' };
    const file = {
      path: 'Notes/Props.md',
      name: 'Props.md',
      basename: 'Props',
      extension: 'md',
      stat: { mtime: 1, size: 10 },
    };
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === file.path ? file : undefined,
        cachedRead: async () => '# Props\n',
      },
      metadataCache: { getFileCache: () => ({ frontmatter }) },
      fileManager: {
        processFrontMatter: async (_file: unknown, fn: (value: Record<string, unknown>) => void) => {
          const next = { ...frontmatter };
          fn(next);
          frontmatter = next;
        },
      },
    } as unknown as App;
    const proposal = {
      id: 'props',
      kind: 'update-properties' as const,
      path: 'Notes/Props.md',
      before: '',
      after: '',
      properties: { status: 'reviewed', agent_verified: true },
      reason: 'test',
      risk: 'low' as const,
    };
    const prepared = await prepareEditProposal(app, proposal);
    await applyPreparedEdit(app, prepared);
    expect(frontmatter).toMatchObject({ status: 'reviewed', agent_verified: true });

    const second = await prepareEditProposal(app, { ...proposal, id: 'props-2' });
    frontmatter = { ...frontmatter, status: 'user-edit' };
    await expect(applyPreparedEdit(app, second)).rejects.toThrow('Properties 已被外部修改');
    expect(frontmatter.status).toBe('user-edit');
  });

  it('parses edit fences and line diffs in CR-only documents', () => {
    const markdown = [
      '```t3c-edit',
      JSON.stringify({
        id: 'cr-only',
        kind: 'create-note',
        path: 'Notes/CrOnly.md',
        after: 'body',
        reason: 'test',
        risk: 'low',
      }),
      '```',
    ].join('\r');

    expect(parseEditProposals(markdown)).toHaveLength(1);
    expect(lineDiff('a\rb', 'a\rc').map(row => row.type)).toEqual(['same', 'remove', 'add']);
  });

  it('matches indented headings and optional closing hashes for section anchors', () => {
    const before = '  ## Method ##\n\nOld\n\n## Results\n';
    const bounds = sectionBounds(before, 'Method');

    expect(bounds).toBeDefined();
    expect(before.slice(bounds!.start, bounds!.end)).toBe('  ## Method ##\n\nOld\n\n');
  });

  it('preserves significant indentation in inserted section content', () => {
    const before = '# Method\n\nOld\n';
    const updated = applySectionEdit(before, {
      id: 'indent', kind: 'insert-section', path: 'A.md', before: '', after: '    code\n    next', reason: 'test', risk: 'low',
      anchor: { type: 'heading', value: 'Method' },
    });

    expect(updated).toContain('\n\n    code\n    next\n');
  });

  it('refuses to replace text after the reviewed editor switches to an identical note', async () => {
    const { app, prepared, deps, view, replaceRange } = await prepareSelectionReview();
    Object.assign(view, { file: { path: 'Other.md' } });

    await expect.soft(applyPreparedEdit(app, prepared, deps)).rejects.toThrow('目标笔记');
    expect(replaceRange).not.toHaveBeenCalled();
  });

  it('checks the current editor after the asynchronous note read', async () => {
    const { app, prepared, deps, read, view, replaceRange } = await prepareSelectionReview();
    read.mockImplementationOnce(async () => {
      view.editor = new MarkdownView({} as WorkspaceLeaf).editor;
      return 'Original\nsame\n';
    });

    await expect.soft(applyPreparedEdit(app, prepared, deps)).rejects.toThrow('目标笔记');
    expect(replaceRange).not.toHaveBeenCalled();
  });

  it('refuses to replace text when disk changed but the editor still shows the reviewed text', async () => {
    const { app, prepared, deps, read, replaceRange } = await prepareSelectionReview();
    read.mockResolvedValue('Synced by another device\nsame\n');

    await expect.soft(applyPreparedEdit(app, prepared, deps)).rejects.toThrow('已被外部修改');
    expect(replaceRange).not.toHaveBeenCalled();
  });

  it('refuses a selection write when the selected text moved to another identical occurrence', async () => {
    const vaultPath = process.cwd();
    const file = {
      path: 'Notes/SelectionMove.md',
      name: 'SelectionMove.md',
      basename: 'SelectionMove',
      extension: 'md',
      stat: { mtime: 1, size: 20 },
    };
    const selection = 'same';
    let from = { line: 1, ch: 0 };
    let to = { line: 1, ch: 4 };
    const replaceRange = vi.fn();
    const editor = {
      getValue: () => 'one\nsame\nsame\n',
      getSelection: () => selection,
      getCursor: (side?: 'from' | 'to') => side === 'to' ? to : from,
      replaceRange,
    } as unknown as Editor;
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      workspace: activeWorkspace(file, editor),
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === file.path ? file : undefined,
        cachedRead: async () => 'one\nsame\nsame\n',
        read: async () => 'one\nsame\nsame\n',
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;
    const prepared = await prepareEditProposal(app, {
      id: 'selection-move',
      kind: 'replace-selection',
      path: file.path,
      before: '',
      after: 'changed',
      reason: 'test',
      risk: 'low',
    }, { activePath: file.path, activeEditor: editor });

    from = { line: 2, ch: 0 };
    to = { line: 2, ch: 4 };
    await expect(applyPreparedEdit(app, prepared, { activePath: file.path, activeEditor: editor }))
      .rejects.toThrow('当前选区位置已变化');
    expect(replaceRange).not.toHaveBeenCalled();
  });

  it('refuses a selection write when the editor content changed after preparation', async () => {
    const vaultPath = process.cwd();
    const file = {
      path: 'Notes/SelectionRevision.md',
      name: 'SelectionRevision.md',
      basename: 'SelectionRevision',
      extension: 'md',
      stat: { mtime: 1, size: 20 },
    };
    let editorValue = 'before\nsame\n';
    const replaceRange = vi.fn();
    const editor = {
      getValue: () => editorValue,
      getSelection: () => 'same',
      getCursor: (side?: 'from' | 'to') => side === 'to' ? { line: 1, ch: 4 } : { line: 1, ch: 0 },
      replaceRange,
    } as unknown as Editor;
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      workspace: activeWorkspace(file, editor),
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === file.path ? file : undefined,
        cachedRead: async () => 'before\nsame\n',
        read: async () => 'before\nsame\n',
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;
    const prepared = await prepareEditProposal(app, {
      id: 'selection-revision',
      kind: 'replace-selection',
      path: file.path,
      before: '',
      after: 'changed',
      reason: 'test',
      risk: 'low',
    }, { activePath: file.path, activeEditor: editor });

    editorValue = 'user edit\nsame\n';
    await expect(applyPreparedEdit(app, prepared, { activePath: file.path, activeEditor: editor }))
      .rejects.toThrow('已被外部修改');
    expect(replaceRange).not.toHaveBeenCalled();
  });

  it('normalizes selection replacement newlines to the active note', async () => {
    const vaultPath = process.cwd();
    const file = {
      path: 'Notes/SelectionCrlf.md',
      name: 'SelectionCrlf.md',
      basename: 'SelectionCrlf',
      extension: 'md',
      stat: { mtime: 1, size: 20 },
    };
    const editorValue = 'before\r\nold\r\nafter\r\n';
    const replaceRange = vi.fn();
    const editor = {
      getValue: () => editorValue,
      getSelection: () => 'old',
      getCursor: (side?: 'from' | 'to') => side === 'to' ? { line: 1, ch: 3 } : { line: 1, ch: 0 },
      replaceRange,
    } as unknown as Editor;
    const adapter = new FileSystemAdapter();
    (adapter as unknown as { getBasePath: () => string }).getBasePath = () => vaultPath;
    const app = {
      workspace: activeWorkspace(file, editor),
      vault: {
        adapter,
        getAbstractFileByPath: (path: string) => path === file.path ? file : undefined,
        cachedRead: async () => editorValue,
        read: async () => editorValue,
      },
      metadataCache: { getFileCache: () => undefined },
    } as unknown as App;
    const prepared = await prepareEditProposal(app, {
      id: 'selection-crlf',
      kind: 'replace-selection',
      path: file.path,
      before: '',
      after: 'new\nline',
      reason: 'test',
      risk: 'low',
    }, { activePath: file.path, activeEditor: editor });

    await applyPreparedEdit(app, prepared, { activePath: file.path, activeEditor: editor });
    expect(replaceRange).toHaveBeenCalledWith('new\r\nline', { line: 1, ch: 0 }, { line: 1, ch: 3 });
  });

  it('keeps list-valued Properties in an approved edit proposal', async () => {
    const markdown = [
      '```t3c-edit',
      JSON.stringify({
        id: 'list-property',
        kind: 'update-properties',
        path: 'Notes/PropsList.md',
        properties: { tags: ['topic/a', 'topic/b'] },
        reason: 'test',
        risk: 'low',
      }),
      '```',
    ].join('\n');
    const [proposal] = parseEditProposals(markdown);

    expect(proposal?.properties).toEqual({ tags: ['topic/a', 'topic/b'] });
  });
});
