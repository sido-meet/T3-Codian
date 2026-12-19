import { describe, expect, it } from 'vitest';
import { FileSystemAdapter } from 'obsidian';
import type { App } from 'obsidian';
import { applyPreparedEdit, prepareEditProposal, wikilinkTarget } from '../src/editing/apply';
import {
  applySectionEdit,
  blockBounds,
  contentHash,
  lineDiff,
  parseEditProposals,
  sectionBounds,
} from '../src/editing/proposals';

describe('structured edit proposals', () => {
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

  it('rolls back the new note when the link source changes after create', async () => {
    const vaultPath = process.cwd();
    let source = '# Index\r\n';
    let created: { path: string } | undefined;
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
        getAbstractFileByPath: (path: string) => path === sourceFile.path ? sourceFile : undefined,
        cachedRead: async (file: { path: string }) => file.path === sourceFile.path ? source : '',
        createFolder: async () => undefined,
        create: async (path: string) => {
          created = { path };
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
});
