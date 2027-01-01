import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import {
  getBacklinks,
  getRelatedNotes,
  readAnchoredExcerpt,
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

function appFromMetadata(
  metadataByPath: Record<string, Record<string, unknown>>,
  bodies: Record<string, string> = {},
  resolvedLinks: Record<string, Record<string, number>> = {},
  readCount?: { value: number },
): App {
  const files = Object.keys(metadataByPath).map(path => ({
    path,
    basename: path.split('/').pop()?.replace(/\.md$/i, '') ?? path,
    name: path.split('/').pop() ?? path,
    extension: 'md',
    stat: { mtime: 1, size: bodies[path]?.length ?? 0 },
  }));
  return {
    vault: {
      getMarkdownFiles: () => files,
      getAbstractFileByPath: (path: string) => files.find(file => file.path === path),
      cachedRead: async (file: { path: string }) => {
        if (readCount) readCount.value += 1;
        return bodies[file.path] ?? '';
      },
    },
    metadataCache: {
      getFileCache: (file: { path: string }) => metadataByPath[file.path],
      resolvedLinks,
      getFirstLinkpathDest: (link: string) => files.find(file => (
        file.path === link || file.basename === link || file.path.replace(/\.md$/i, '') === link
      )),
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

  it('does not reuse a stale index when file mtimes collide by having exchanged values', () => {
    const files = [
      { path: 'A.md', basename: 'A', name: 'A.md', extension: 'md', stat: { mtime: 1, size: 10 } },
      { path: 'B.md', basename: 'B', name: 'B.md', extension: 'md', stat: { mtime: 2, size: 10 } },
    ];
    const headings: Record<string, string> = { 'A.md': 'Old A', 'B.md': 'Old B' };
    const app = {
      vault: {
        getMarkdownFiles: () => files,
        getAbstractFileByPath: (path: string) => files.find(file => file.path === path),
        cachedRead: async () => '',
      },
      metadataCache: {
        getFileCache: (file: { path: string }) => ({
          tags: [],
          headings: [{ heading: headings[file.path] }],
          links: [],
          frontmatter: {},
        }),
        resolvedLinks: {},
        getFirstLinkpathDest: () => undefined,
      },
    } as unknown as App;

    expect(searchVaultMentionsSync(app, 'Old A')[0]?.path).toBe('A.md');
    headings['A.md'] = 'New A';
    files[0]!.stat.mtime = 2;
    files[1]!.stat.mtime = 1;

    expect(searchVaultMentionsSync(app, 'New A')[0]?.path).toBe('A.md');
  });

  it('invalidates the cached index when link resolution completes after metadata indexing', () => {
    const file = { path: 'Source.md', basename: 'Source', name: 'Source.md', extension: 'md', stat: { mtime: 1, size: 10 } };
    const target = { path: 'Target.md', basename: 'Target', name: 'Target.md', extension: 'md', stat: { mtime: 1, size: 10 } };
    const destination = vi.fn<() => typeof target | undefined>(() => undefined);
    const listeners = new Map<string, () => void>();
    const app = {
      vault: {
        getMarkdownFiles: () => [file, target],
        getAbstractFileByPath: (path: string) => [file, target].find(item => item.path === path),
        cachedRead: async () => '',
      },
      metadataCache: {
        getFileCache: (current: { path: string }) => current.path === 'Source.md'
          ? { links: [{ link: 'Target' }], headings: [], blocks: {}, frontmatter: {} }
          : { links: [], headings: [], blocks: {}, frontmatter: {} },
        resolvedLinks: {},
        getFirstLinkpathDest: destination,
        on: (name: string, callback: () => void) => listeners.set(name, callback),
      },
    } as unknown as App;

    expect(searchVaultMentionsSync(app, 'link:Target')).toEqual([]);
    destination.mockReturnValue(target);
    listeners.get('resolved')?.();

    expect(searchVaultMentionsSync(app, 'link:Target').map(item => item.path)).toEqual(['Source.md']);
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

  it('does not read note bodies for metadata-only mention queries', async () => {
    const queries = ['#method', '^claim', 'link:B', 'backlink:A'];
    for (const query of queries) {
      const readCount = { value: 0 };
      const app = appFromMetadata({
        'A.md': {
          headings: [{ heading: 'Method' }],
          blocks: { claim: { position: { start: { offset: 0 }, end: { offset: 1 } } } },
          links: [{ link: 'B' }],
          frontmatter: {},
        },
        'B.md': { headings: [], blocks: {}, links: [], frontmatter: {} },
      }, { 'A.md': 'body', 'B.md': 'body' }, { 'B.md': { 'A.md': 1 } }, readCount);

      await searchVaultMentions(app, query);

      expect(readCount.value, query).toBe(0);
    }
  });

  it('keeps outgoing and backlink mention results in deterministic path order', () => {
    const app = appFromMetadata({
      'Z.md': { headings: [], blocks: {}, links: [{ link: 'B' }], frontmatter: {} },
      'A.md': { headings: [], blocks: {}, links: [{ link: 'B' }], frontmatter: {} },
      'B.md': { headings: [], blocks: {}, links: [], frontmatter: {} },
    }, {}, {
      'Z.md': { 'B.md': 1 },
      'A.md': { 'B.md': 1 },
    });

    expect(searchVaultMentionsSync(app, 'link:B').map(match => match.path)).toEqual(['A.md', 'Z.md']);
    expect(searchVaultMentionsSync(app, 'backlink:B').map(match => match.path)).toEqual(['A.md', 'Z.md']);
  });

  it('keeps attached backlink targets searchable while excluding attached sources', async () => {
    const reads = { value: 0 };
    const app = appFromMetadata({
      'Target.md': {}, 'Attached.md': {}, 'Source.md': {},
    }, {}, {
      'Attached.md': { 'Target.md': 1 },
      'Source.md': { 'Target.md': 1 },
    }, reads);
    const attached = new Set(['Attached.md']);

    const sync = searchVaultMentionsSync(app, 'backlink:Target', attached, 1);
    const asyncResults = await searchVaultMentions(app, 'backlinks:Target', attached, 1);

    expect(sync.map(item => item.path)).toEqual(['Source.md']);
    expect(asyncResults).toEqual(sync);
    expect(reads.value).toBe(0);
  });

  it('shows only the matching destinations in each backlink snippet', () => {
    const app = appFromMetadata({
      'Source.md': {}, 'Work/Plan.md': {}, 'Home/Plan.md': {}, 'Home/Log.md': {}, 'Other.md': {},
    }, {}, {
      'Source.md': { 'Work/Plan.md': 1, 'Home/Plan.md': 2, 'Home/Log.md': 1 },
      'Other.md': { 'Home/Plan.md': 1 },
    });

    expect(searchVaultMentionsSync(app, 'backlink:plan')).toMatchObject([
      { path: 'Other.md', snippet: 'Home/Plan.md' },
      { path: 'Source.md', snippet: 'Home/Plan.md, Work/Plan.md' },
    ]);
  });

  it('breaks equal-mtime ties before limiting body search to 120 eligible notes', async () => {
    const pages = Array.from({ length: 120 }, (_, index) => [`Page-${String(index).padStart(3, '0')}.md`, {}] as const);
    const reads = { value: 0 };
    const app = appFromMetadata({
      'A.md': {}, '0-Visible.md': {}, ...Object.fromEntries(pages),
    }, { 'A.md': 'needle excluded', '0-Visible.md': 'needle visible' }, {}, reads);

    const matches = await searchVaultMentions(app, 'needle', new Set(['A.md']));

    expect(matches).toMatchObject([{ path: '0-Visible.md', reasons: ['body'], snippet: 'needle visible' }]);
    expect(reads.value).toBe(120);
  });

  it('retains an indexed Related source as unavailable if it disappears before materialization', async () => {
    const files = [
      { path: 'A.md', basename: 'A', name: 'A.md', extension: 'md', stat: { mtime: 1, size: 10 } },
      { path: 'B.md', basename: 'B', name: 'B.md', extension: 'md', stat: { mtime: 1, size: 10 } },
    ];
    const app = {
      vault: {
        getMarkdownFiles: () => files,
        getAbstractFileByPath: (path: string) => path === 'A.md' ? files[0] : undefined,
        cachedRead: async () => '',
      },
      metadataCache: {
        getFileCache: (file: { path: string }) => file.path === 'A.md'
          ? { links: [{ link: 'B' }], headings: [], blocks: {}, frontmatter: {} }
          : { links: [], headings: [], blocks: {}, frontmatter: {} },
        resolvedLinks: {},
        getFirstLinkpathDest: (link: string) => link === 'B' ? files[1] : undefined,
      },
    } as unknown as App;

    const sources = await relatedContextSources(app, 'A.md', 1, new Set());

    expect(sources).toEqual([
      expect.objectContaining({
        ref: { kind: 'note', path: 'B.md' },
        content: '',
        unavailable: true,
        retrievalReason: ['outgoing-link', 'read-error'],
      }),
    ]);
  });

  it('uses the singular alias when an empty aliases property is also present', () => {
    const app = appFromMetadata({
      'A.md': { headings: [], blocks: {}, links: [], frontmatter: { aliases: [], alias: 'Legacy Name' } },
    });

    expect(searchVaultMentionsSync(app, 'Legacy Name')[0]).toMatchObject({
      path: 'A.md',
      reasons: ['alias:Legacy Name'],
    });
  });

  it('normalizes a leading caret when reading a block anchor', async () => {
    const app = appFromMetadata({
      'Paper.md': {
        headings: [],
        blocks: { claim: { position: { start: { offset: 0 }, end: { offset: 18 } } } },
        links: [],
        frontmatter: {},
      },
    }, { 'Paper.md': 'A supported claim ^claim' });

    await expect(readAnchoredExcerpt(app, 'Paper.md', 'block', '^claim'))
      .resolves.toBe('A supported claim ');
  });

  it('indexes wikilinks stored in frontmatter properties as real outgoing relations', async () => {
    const app = appFromMetadata({
      'A.md': {
        headings: [],
        blocks: {},
        links: [],
        frontmatterLinks: [{ link: 'B' }],
        frontmatter: { related: '[[B]]' },
      },
      'B.md': { headings: [], blocks: {}, links: [], frontmatter: {} },
    });

    expect(searchVaultMentionsSync(app, 'link:B')[0]).toMatchObject({
      path: 'A.md',
      reasons: ['link:b'],
    });
    expect(await relatedContextSources(app, 'A.md', 1, new Set())).toEqual([
      expect.objectContaining({
        ref: { kind: 'note', path: 'B.md' },
        retrievalReason: ['outgoing-link'],
      }),
    ]);
  });

  it('fills the Related result limit after excluding a high-ranked candidate', async () => {
    const metadata: Record<string, Record<string, unknown>> = {
      'A.md': { headings: [], blocks: {}, links: Array.from({ length: 9 }, (_, index) => ({ link: `B${index + 1}` })), frontmatter: {} },
    };
    for (let index = 1; index <= 9; index++) {
      metadata[`B${index}.md`] = { headings: [], blocks: {}, links: [], frontmatter: {} };
    }
    const app = appFromMetadata(metadata);

    const sources = await relatedContextSources(app, 'A.md', 1, new Set(['B1.md']));

    expect(sources).toHaveLength(8);
    expect(sources.map(source => source.ref.path)).toContain('B9.md');
    expect(sources.map(source => source.ref.path)).not.toContain('B1.md');
  });

  it('preserves the path for each distinct relationship when building Related sources', async () => {
    const app = appFromMetadata({
      'A.md': { headings: [], blocks: {}, links: [{ link: 'B' }, { link: 'C' }], frontmatter: {} },
      'B.md': { headings: [], blocks: {}, links: [], tags: [{ tag: '#topic' }], frontmatter: {} },
      'C.md': { headings: [], blocks: {}, links: [], tags: [{ tag: '#topic' }], frontmatter: {} },
    });

    const source = (await relatedContextSources(app, 'A.md', 2, new Set()))
      .find(candidate => candidate.ref.path === 'B.md');

    expect(source?.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'linked', path: ['A.md', 'B.md'] }),
      expect.objectContaining({ kind: 'tagged', path: ['A.md', 'C.md', 'B.md'] }),
    ]));
  });

  it('does not double-count frontmatter tags as generic properties', () => {
    const app = appFromMetadata({
      'A.md': {
        headings: [],
        blocks: {},
        links: [],
        frontmatter: { tags: ['project/dca'] },
        tags: [{ tag: '#project/dca' }],
      },
    });

    expect(searchVaultMentionsSync(app, 'project/dca')[0]).toMatchObject({
      score: 90,
      reasons: ['tag:#project/dca'],
    });
  });

  it('does not double-count case-variant metadata and frontmatter tags', () => {
    const app = appFromMetadata({
      'A.md': {
        headings: [],
        blocks: {},
        links: [],
        frontmatter: { tags: ['Project/DCA'] },
        tags: [{ tag: '#project/dca' }],
      },
    });

    expect(searchVaultMentionsSync(app, 'project/dca')[0]).toMatchObject({
      score: 90,
      reasons: ['tag:#Project/DCA'],
    });
  });

  it('treats case-variant reserved frontmatter keys as metadata fields', () => {
    const app = appFromMetadata({
      'A.md': {
        headings: [],
        blocks: {},
        links: [],
        frontmatter: { Tags: ['project/dca'], Aliases: ['Evidence Ledger'] },
        tags: [{ tag: '#project/dca' }],
      },
    });

    expect(searchVaultMentionsSync(app, 'project/dca')[0]).toMatchObject({
      score: 90,
      reasons: ['tag:#project/dca'],
    });
    expect(searchVaultMentionsSync(app, 'Evidence Ledger')[0]).toMatchObject({
      reasons: ['alias:Evidence Ledger'],
    });
  });

  it('does not score case-variant aliases more than once', () => {
    const app = appFromMetadata({
      'A.md': {
        headings: [],
        blocks: {},
        links: [],
        frontmatter: { aliases: ['Evidence', 'evidence'] },
      },
    });

    expect(searchVaultMentionsSync(app, 'evidence')[0]).toMatchObject({
      score: 110,
      reasons: ['alias:Evidence'],
    });
  });

  it('does not create Related edges from empty frontmatter tags', () => {
    const app = appFromMetadata({
      'A.md': { headings: [], blocks: {}, links: [], frontmatter: { tags: ['#'] } },
      'B.md': { headings: [], blocks: {}, links: [], frontmatter: { tags: ['##', '  '] } },
    });

    expect(getRelatedNotes(app, 'A.md', 1, 10)).toEqual([]);
  });

  it('indexes embedded notes and anchored embeds for outgoing mentions and Related evidence', () => {
    const app = appFromMetadata({
      'A.md': {
        headings: [], blocks: {}, links: [], embeds: [{ link: 'B#^claim' }], frontmatter: {},
      },
      'B.md': {
        headings: [],
        blocks: { claim: { position: { start: { offset: 0 }, end: { offset: 1 } } } },
        links: [],
        frontmatter: {},
      },
    });

    expect(searchVaultMentionsSync(app, 'link:B')).toMatchObject([
      { path: 'A.md', reasons: ['link:b'] },
    ]);
    expect(getRelatedNotes(app, 'A.md', 1, 10)).toEqual([
      expect.objectContaining({
        path: 'B.md',
        retrievalReason: expect.arrayContaining(['outgoing-link', 'block-ref:^claim']),
      }),
    ]);
  });

  it('does not use an excluded Related note as a two-hop bridge', async () => {
    const app = appFromMetadata({
      'A.md': { headings: [], blocks: {}, links: [{ link: 'C' }], frontmatter: {} },
      'C.md': { headings: [], blocks: {}, links: [{ link: 'B' }], frontmatter: {} },
      'B.md': { headings: [], blocks: {}, links: [], frontmatter: {} },
    });

    const sources = await relatedContextSources(app, 'A.md', 2, new Set(['C.md']));

    expect(sources).toEqual([]);
  });

  it('filters link and backlink mentions to a requested heading or block anchor', () => {
    const app = appFromMetadata({
      'A.md': { headings: [], blocks: {}, links: [{ link: 'Target#Method' }], frontmatter: {} },
      'B.md': { headings: [], blocks: {}, links: [{ link: 'Target#Other' }], frontmatter: {} },
      'C.md': { headings: [], blocks: {}, links: [{ link: 'Target#^claim' }], frontmatter: {} },
      'Target.md': {
        headings: [{ heading: 'Method' }],
        blocks: { claim: { position: { start: { offset: 0 }, end: { offset: 1 } } } },
        links: [],
        frontmatter: {},
      },
    }, {}, {
      'A.md': { 'Target.md': 1 },
      'B.md': { 'Target.md': 1 },
      'C.md': { 'Target.md': 1 },
    });

    expect(searchVaultMentionsSync(app, 'link:Target#Method').map(item => item.path)).toEqual(['A.md']);
    expect(searchVaultMentionsSync(app, 'backlink:Target#Method').map(item => item.path)).toEqual(['A.md']);
    expect(searchVaultMentionsSync(app, 'backlink:Target#^claim').map(item => item.path)).toEqual(['C.md']);
    expect(searchVaultMentionsSync(app, 'link:Target').map(item => item.path)).toEqual(['A.md', 'B.md', 'C.md']);
  });

  it('preserves hash characters inside a heading anchor used by Related evidence', () => {
    const app = appFromMetadata({
      'A.md': { headings: [], blocks: {}, links: [{ link: 'B#Issue #42' }], frontmatter: {} },
      'B.md': { headings: [{ heading: 'Issue #42' }], blocks: {}, links: [], frontmatter: {} },
    });

    expect(getRelatedNotes(app, 'A.md', 1, 10)[0]?.retrievalReason)
      .toContain('heading-ref:Issue #42');
  });

  it('matches canonically equivalent Unicode in indexed aliases, headings, Properties, tags, and bodies', async () => {
    const composed = 'Café';
    const decomposed = 'Cafe\u0301';
    const app = appFromMetadata({
      'Alias.md': { headings: [], blocks: {}, links: [], frontmatter: { aliases: [decomposed] } },
      'Heading.md': { headings: [{ heading: decomposed }], blocks: {}, links: [], frontmatter: {} },
      'Property.md': { headings: [], blocks: {}, links: [], frontmatter: { project: decomposed } },
      'Related Start.md': { headings: [], blocks: {}, links: [], frontmatter: { project: composed } },
      'Tag.md': {
        headings: [], blocks: {}, links: [], tags: [{ tag: `#${decomposed}` }], frontmatter: {},
      },
      'Body.md': { headings: [], blocks: {}, links: [], frontmatter: {} },
    }, { 'Body.md': `Context ${decomposed}` });

    const syncPaths = searchVaultMentionsSync(app, composed, new Set(), 20).map(item => item.path);
    expect(syncPaths).toEqual(expect.arrayContaining(['Alias.md', 'Heading.md', 'Property.md', 'Tag.md']));
    const body = (await searchVaultMentions(app, composed, new Set(), 20)).find(item => item.path === 'Body.md');
    expect(body?.snippet?.normalize('NFC')).toContain(composed);
    expect(getRelatedNotes(app, 'Related Start.md', 1, 10).map(candidate => candidate.path))
      .toContain('Property.md');
  });

  it('relates linked project Properties by resolved target instead of display alias', () => {
    const app = appFromMetadata({
      'A.md': {
        headings: [],
        blocks: {},
        links: [],
        frontmatter: { project: '[[Projects/Alpha|Alpha]]' },
        frontmatterLinks: [{ key: 'project', link: 'Projects/Alpha|Alpha' }],
      },
      'B.md': {
        headings: [],
        blocks: {},
        links: [],
        frontmatter: { project: '[[Alpha]]' },
        frontmatterLinks: [{ key: 'project', link: 'Alpha' }],
      },
      'C.md': {
        headings: [],
        blocks: {},
        links: [],
        frontmatter: { project: '[[Archive/Beta|Alpha]]' },
        frontmatterLinks: [{ key: 'project', link: 'Archive/Beta|Alpha' }],
      },
      'Projects/Alpha.md': { headings: [], blocks: {}, links: [], frontmatter: {} },
      'Archive/Beta.md': { headings: [], blocks: {}, links: [], frontmatter: {} },
    });

    const related = getRelatedNotes(app, 'A.md', 1, 10);

    expect(related).toEqual(expect.arrayContaining([
      expect.objectContaining({
        path: 'B.md',
        retrievalReason: ['shared-property:project'],
      }),
    ]));
    expect(related.map(candidate => candidate.path)).not.toContain('C.md');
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
