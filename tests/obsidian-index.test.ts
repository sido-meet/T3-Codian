import { describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import {
  getBacklinks,
  readNoteMetadata,
  relatedContextSources,
  searchVaultMentions,
  searchVaultMentionsSync,
} from '../src/context/obsidian-index';

function fakeApp(): App {
  const files = [
    {
      path: 'Research/A.md',
      basename: 'A',
      name: 'A.md',
      extension: 'md',
      stat: { mtime: 1 },
    },
    {
      path: 'Archive/B.md',
      basename: 'B',
      name: 'B.md',
      extension: 'md',
      stat: { mtime: 2 },
    },
    {
      path: 'Notes/C.md',
      basename: 'C',
      name: 'C.md',
      extension: 'md',
      stat: { mtime: 3 },
    },
  ];
  const metadata = {
    'Research/A.md': {
      tags: [{ tag: '#project/dca' }],
      headings: [{ heading: 'Method' }],
      links: [{ link: 'B' }],
      frontmatter: { aliases: ['Evidence Ledger'], status: 'reviewing' },
    },
    'Archive/B.md': {
      aliases: [],
      tags: [],
      headings: [],
      links: [],
      frontmatter: {},
    },
    'Notes/C.md': {
      aliases: [],
      tags: [],
      headings: [],
      links: [],
      frontmatter: {},
    },
  };
  return {
    vault: {
      getMarkdownFiles: () => files,
      getAbstractFileByPath: (path: string) => files.find(file => file.path === path),
      cachedRead: async () => '',
    },
    metadataCache: {
      getFileCache: (file: { path: string }) => metadata[file.path as keyof typeof metadata],
      resolvedLinks: { 'Notes/C.md': { 'Research/A.md': 1 } },
      getFirstLinkpathDest: (link: string) => files.find(file => file.basename === link),
    },
  } as unknown as App;
}

describe('Obsidian mention index', () => {
  it('reuses the metadata index while the vault signature is unchanged', () => {
    const app = fakeApp();
    let calls = 0;
    const readCache = app.metadataCache.getFileCache;
    app.metadataCache.getFileCache = (file) => {
      calls++;
      return readCache(file);
    };
    searchVaultMentionsSync(app, 'Evidence');
    const firstBuildCalls = calls;
    expect(firstBuildCalls).toBeGreaterThan(0);
    searchVaultMentionsSync(app, 'project/dca');
    expect(calls).toBe(firstBuildCalls);
  });

  it('rebuilds the index when metadataCache reports a change without an mtime change', () => {
    const file = {
      path: 'A.md',
      basename: 'A',
      name: 'A.md',
      extension: 'md',
      stat: { mtime: 1 },
    };
    let headings: string[] = [];
    const listeners = new Set<() => void>();
    const app = {
      vault: {
        getMarkdownFiles: () => [file],
        getAbstractFileByPath: () => file,
        cachedRead: async () => '',
      },
      metadataCache: {
        getFileCache: () => ({
          tags: [],
          headings: headings.map(heading => ({ heading })),
          links: [],
          frontmatter: {},
        }),
        resolvedLinks: {},
        getFirstLinkpathDest: () => undefined,
        on: (name: string, callback: () => void) => {
          if (name === 'changed') listeners.add(callback);
        },
      },
    } as unknown as App;

    expect(searchVaultMentionsSync(app, 'Method')).toHaveLength(0);
    headings = ['Method'];
    for (const listener of listeners) listener();
    expect(searchVaultMentionsSync(app, 'Method')[0]).toMatchObject({
      path: 'A.md',
      reasons: ['heading:Method'],
    });
  });

  it('exposes metadata, backlinks, and related context sources for native tools', async () => {
    const app = fakeApp();
    expect(readNoteMetadata(app, 'Research/A.md')).toEqual({
      path: 'Research/A.md',
      aliases: ['Evidence Ledger'],
      tags: ['project/dca'],
      headings: ['Method'],
      properties: { status: 'reviewing' },
      links: ['Archive/B.md'],
    });
    expect(readNoteMetadata(app, 'Missing.md')).toBeUndefined();

    expect(await getBacklinks(app, 'Research/A.md')).toEqual([
      { path: 'Notes/C.md', basename: 'C', score: 100, reasons: ['backlink'] },
    ]);

    const related = await relatedContextSources(app, 'Research/A.md', 1, new Set());
    expect(related.map(source => source.ref.path)).toEqual(expect.arrayContaining([
      'Archive/B.md',
      'Notes/C.md',
    ]));
    expect(related.every(source => source.trust === 'vault')).toBe(true);
    expect(related.find(source => source.ref.path === 'Archive/B.md')?.retrievalReason)
      .toContain('outgoing-link');

    const excluded = await relatedContextSources(app, 'Research/A.md', 1, new Set(['Archive/B.md']));
    expect(excluded.map(source => source.ref.path)).not.toContain('Archive/B.md');
  });

  it('finds aliases, tags, headings, outgoing links and backlinks with distinct reasons', () => {
    const app = fakeApp();
    expect(searchVaultMentionsSync(app, 'Evidence')[0]).toMatchObject({
      path: 'Research/A.md',
      reasons: expect.arrayContaining(['alias:Evidence Ledger']),
    });
    expect(searchVaultMentionsSync(app, 'project/dca')[0]).toMatchObject({
      path: 'Research/A.md',
      reasons: expect.arrayContaining(['tag:#project/dca']),
    });
    expect(searchVaultMentionsSync(app, 'link:B')[0]).toMatchObject({
      path: 'Research/A.md',
      reasons: ['link:b'],
    });
    expect(searchVaultMentionsSync(app, 'backlink:A')[0]).toMatchObject({
      path: 'Notes/C.md',
      reasons: ['backlink:a'],
    });
  });

  it('keeps @ mention search p95 bounded on a 5,000-note vault', async () => {
    const count = 5000;
    const files = Array.from({ length: count }, (_, index) => ({
      path: `Notes/${index}.md`,
      basename: `Note ${index}`,
      name: `${index}.md`,
      extension: 'md',
      stat: { mtime: index, size: 40 },
    }));
    const app = {
      vault: {
        getMarkdownFiles: () => files,
        getAbstractFileByPath: (path: string) => files.find(file => file.path === path),
        cachedRead: async () => 'Body text with searchable content',
      },
      metadataCache: {
        getFileCache: (file: { path: string }) => ({
          tags: [{ tag: `#topic/${file.path.length % 20}` }],
          headings: [{ heading: 'Method' }],
          links: [],
          frontmatter: { status: 'ready' },
        }),
        resolvedLinks: {},
        getFirstLinkpathDest: () => undefined,
      },
    } as unknown as App;

    const syncDurations: number[] = [];
    const asyncDurations: number[] = [];
    for (let run = 0; run < 12; run++) {
      const syncStart = performance.now();
      searchVaultMentionsSync(app, 'Note 4999', new Set(), 16);
      syncDurations.push(performance.now() - syncStart);
      const asyncStart = performance.now();
      await searchVaultMentions(app, 'Body text', new Set(), 16);
      asyncDurations.push(performance.now() - asyncStart);
    }
    const p95 = (values: number[]) => {
      const sorted = [...values].sort((a, b) => a - b);
      return sorted[Math.ceil(sorted.length * 0.95) - 1]!;
    };
    expect(p95(syncDurations)).toBeLessThan(500);
    expect(p95(asyncDurations)).toBeLessThan(1000);
  });
});
