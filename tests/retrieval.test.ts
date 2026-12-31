import { describe, expect, it } from 'vitest';
import {
  collectBacklinkPaths,
  findRelatedCandidates,
  scoreMention,
  searchMentionIndex,
  type NoteMetadataIndex,
} from '../src/context/retrieval';

function record(path: string, patch: Partial<NoteMetadataIndex> = {}): NoteMetadataIndex {
  return {
    path,
    basename: path.split('/').pop()?.replace(/\.md$/, '') ?? path,
    aliases: [],
    tags: [],
    headings: [],
    properties: {},
    links: [],
    backlinks: [],
    mtime: 0,
    ...patch,
  };
}

describe('Obsidian metadata retrieval', () => {
  it('ranks recent mentions by modification time before applying the result limit', () => {
    const notes = [
      record('A.md', { mtime: 1 }),
      record('Z.md', { mtime: 3 }),
      record('D.md', { mtime: 2 }),
      record('C.md', { mtime: 2 }),
    ];

    expect(searchMentionIndex(notes, '  ', 2)).toMatchObject([
      { path: 'Z.md', reasons: ['recent'] },
      { path: 'C.md', reasons: ['recent'] },
    ]);
  });

  it('matches shared project properties case-insensitively', () => {
    const records = [
      record('A.md', { properties: { project: 'DCA' } }),
      record('B.md', { properties: { project: 'dca' } }),
    ];

    expect(findRelatedCandidates(records, 'A.md', 1, 10)).toEqual([
      expect.objectContaining({
        path: 'B.md',
        retrievalReason: ['shared-property:project'],
      }),
    ]);
  });

  it('recognizes project properties when their frontmatter key uses different casing', () => {
    const records = [
      record('A.md', { properties: { Project: 'dca' } }),
      record('B.md', { properties: { project: 'dca' } }),
    ];

    expect(findRelatedCandidates(records, 'A.md', 1, 10)).toEqual([
      expect.objectContaining({
        path: 'B.md',
        retrievalReason: ['shared-property:project'],
      }),
    ]);
  });

  it('does not relate notes through blank shared project properties', () => {
    const records = [
      record('A.md', { properties: { project: '  ' } }),
      record('B.md', { properties: { project: '\t' } }),
    ];

    expect(findRelatedCandidates(records, 'A.md', 1, 10)).toEqual([]);
  });

  it('searches aliases, tags, headings, properties, and body snippets with reasons', () => {
    const item = record('Research/Audit Current.md', {
      aliases: ['Evidence Ledger'],
      tags: ['project/dca'],
      headings: ['Limitations'],
      properties: { status: 'reviewing' },
    });
    expect(scoreMention(item, 'Evidence')).toMatchObject({ reasons: ['alias:Evidence Ledger'] });
    expect(scoreMention(item, 'project/dca')).toMatchObject({ reasons: ['tag:#project/dca'] });
    expect(scoreMention(item, 'Limitations')).toMatchObject({ reasons: ['heading:Limitations'] });
    expect(scoreMention(item, 'reviewing')).toMatchObject({ reasons: ['property:status:reviewing'] });
    expect(scoreMention(item, 'canary', 'body CANARY text')).toMatchObject({ reasons: ['body'], snippet: expect.stringContaining('CANARY') });
    expect(searchMentionIndex([item], 'audit')).toHaveLength(1);
  });

  it('ranks exact heading and Property matches above substring matches', () => {
    const records = [
      record('A.md', { headings: ['Methodology'], properties: { project: 'DCA-old' } }),
      record('Z.md', { headings: ['Method'], properties: { project: 'DCA' } }),
    ];

    expect(searchMentionIndex(records, 'Method').map(item => item.path)).toEqual(['Z.md', 'A.md']);
    expect(searchMentionIndex(records, 'DCA').map(item => item.path)).toEqual(['Z.md', 'A.md']);
  });

  it('counts repeated headings once and returns one section option', () => {
    const repeated = record('A.md', { headings: ['Method', 'Method', 'METHOD'] });
    const single = record('Z.md', { headings: ['Method'] });

    expect(scoreMention(repeated, 'Method')?.score).toBe(scoreMention(single, 'Method')?.score);
    expect(searchMentionIndex([repeated], '#method')).toHaveLength(1);
  });

  it('identifies the matching Property locally and keeps its value out of Related evidence', () => {
    const records = [
      record('A.md', { properties: { project: 'DCA' } }),
      record('B.md', { properties: { project: 'dca' } }),
    ];

    expect(scoreMention(records[0]!, 'DCA')?.reasons).toContain('property:project:DCA');
    expect(findRelatedCandidates(records, 'A.md', 1, 10)[0]?.retrievalReason)
      .toEqual(['shared-property:project']);
  });

  it('keeps body snippets aligned when Unicode lowercasing expands a character', () => {
    const prefix = '0123456789'.repeat(5);
    const body = `${prefix}İneedle suffix`;
    const match = scoreMention(record('Unicode.md'), 'needle', body);

    expect(match?.snippet?.startsWith(`…${prefix.slice(11)}`)).toBe(true);
  });

  it('expands outgoing links, backlinks, shared tags, and properties with a bounded hop', () => {
    const records = [
      record('A.md', { links: ['B.md'], tags: ['topic'], properties: { project: 'dca' } }),
      record('B.md', { links: ['C.md'], backlinks: ['A.md'], tags: ['topic', 'method'] }),
      record('C.md', { links: ['A.md'], backlinks: ['B.md'], tags: ['other'] }),
      record('D.md', { properties: { project: 'dca' } }),
    ];
    const one = findRelatedCandidates(records, 'A.md', 1, 10);
    expect(one.map(item => item.path)).toEqual(expect.arrayContaining(['B.md', 'D.md']));
    expect(one.find(item => item.path === 'B.md')?.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'linked', source: 'metadata' }),
    ]));
    expect(one.some(item => item.path === 'C.md')).toBe(false);
    const two = findRelatedCandidates(records, 'A.md', 2, 10);
    expect(two.some(item => item.path === 'C.md')).toBe(true);
  });

  it('finds backlinks from resolvedLinks, not raw link syntax', () => {
    expect(collectBacklinkPaths({
      'A.md': { 'B.md': 1 },
      'C.md': { 'B.md': 1, 'D.md': 1 },
    }, 'B.md')).toEqual(['A.md', 'C.md']);
  });

  it('does not expand related notes through a shared status property', () => {
    const records = [
      record('A.md', { properties: { status: 'active' } }),
      record('B.md', { properties: { status: 'active' } }),
    ];
    expect(findRelatedCandidates(records, 'A.md', 1, 10)).toEqual([]);
  });

  it('keeps block references explainable as linked metadata without inventing support semantics', () => {
    const records = [
      record('A.md', { references: [{ path: 'B.md', anchor: '^claim', kind: 'block' }] }),
      record('B.md', { blocks: ['claim'] }),
    ];
    const related = findRelatedCandidates(records, 'A.md', 1, 10);
    expect(related[0]).toMatchObject({
      path: 'B.md',
      relations: [expect.objectContaining({ kind: 'linked', source: 'metadata' })],
    });
    expect(related[0]?.retrievalReason).toContain('block-ref:^claim');
  });

  it('finds section and block candidates for anchored mentions', () => {
    const records = [
      record('Research/Paper.md', { headings: ['Method Design'], blocks: ['claim-1'] }),
    ];
    expect(searchMentionIndex(records, '#method')).toEqual([
      expect.objectContaining({ path: 'Research/Paper.md', kind: 'section', anchor: 'Method Design' }),
    ]);
    expect(searchMentionIndex(records, '^claim')).toEqual([
      expect.objectContaining({ path: 'Research/Paper.md', kind: 'block', anchor: 'claim-1' }),
    ]);
    expect(searchMentionIndex(records, 'block:^claim')).toEqual([
      expect.objectContaining({ path: 'Research/Paper.md', kind: 'block', anchor: 'claim-1' }),
    ]);
  });

  it('expands one hop across 5,000 metadata records with a p95 below 200ms', () => {
    const records = Array.from({ length: 5000 }, (_, index) => {
      const path = `Notes/${index}.md`;
      return record(path, {
        tags: [`topic/${index % 50}`],
        properties: { project: `p${index % 25}` },
        links: index > 0 ? [`Notes/${index - 1}.md`] : [],
        backlinks: index < 4999 ? [`Notes/${index + 1}.md`] : [],
      });
    });
    const durations: number[] = [];
    for (let run = 0; run < 20; run++) {
      const start = performance.now();
      findRelatedCandidates(records, 'Notes/2500.md', 1, 12);
      durations.push(performance.now() - start);
    }
    durations.sort((a, b) => a - b);
    const p95 = durations[Math.ceil(durations.length * 0.95) - 1]!;
    expect(p95).toBeLessThan(200);
  });

  it('deduplicates repeated metadata edges before scoring related candidates', () => {
    const clean = [
      record('A.md', { links: ['B.md'], tags: ['topic'], properties: { project: 'dca' } }),
      record('B.md', { tags: ['topic'] }),
    ];
    const duplicate = [
      record('A.md', { links: ['B.md', 'B.md'], tags: ['topic', 'topic'], properties: { project: 'dca' } }),
      record('B.md', { tags: ['topic', 'topic'] }),
    ];

    expect(findRelatedCandidates(duplicate, 'A.md', 1, 10)).toEqual(
      findRelatedCandidates(clean, 'A.md', 1, 10),
    );
  });

  it('does not score an anchored wikilink twice when links and references describe the same edge', () => {
    const plain = [
      record('A.md', { links: ['B.md'] }),
      record('B.md'),
    ];
    const anchored = [
      record('A.md', {
        links: ['B.md'],
        references: [{ path: 'B.md', anchor: 'Intro', kind: 'heading' }],
      }),
      record('B.md'),
    ];

    const plainCandidate = findRelatedCandidates(plain, 'A.md', 1, 10)[0];
    const anchoredCandidate = findRelatedCandidates(anchored, 'A.md', 1, 10)[0];

    expect(anchoredCandidate?.score).toBe(plainCandidate?.score);
    expect(anchoredCandidate?.retrievalReason).toContain('heading-ref:Intro');
  });

  it('keeps an equal-length multi-hop relation path stable when link order changes', () => {
    const firstOrder = [
      record('A.md', { links: ['C.md', 'B.md'] }),
      record('B.md', { links: ['X.md'] }),
      record('C.md', { links: ['X.md'] }),
      record('X.md'),
    ];
    const secondOrder = [
      record('A.md', { links: ['B.md', 'C.md'] }),
      record('B.md', { links: ['X.md'] }),
      record('C.md', { links: ['X.md'] }),
      record('X.md'),
    ];

    const firstPath = findRelatedCandidates(firstOrder, 'A.md', 2, 10)
      .find(candidate => candidate.path === 'X.md')?.relationPath;
    const secondPath = findRelatedCandidates(secondOrder, 'A.md', 2, 10)
      .find(candidate => candidate.path === 'X.md')?.relationPath;

    expect(firstPath).toEqual(['A.md', 'B.md', 'X.md']);
    expect(secondPath).toEqual(firstPath);
  });

  it('keeps outgoing and backlink evidence as separate relationships for a reciprocal link', () => {
    const records = [
      record('A.md', { links: ['B.md'], backlinks: ['B.md'] }),
      record('B.md'),
    ];

    const candidate = findRelatedCandidates(records, 'A.md', 1, 10)[0];

    expect(candidate?.score).toBe(165);
    expect(candidate?.retrievalReason).toEqual(['outgoing-link', 'backlink']);
  });

  it('does not expand a self-link into a repeated Related candidate', () => {
    const records = [
      record('A.md', { links: ['B.md'] }),
      record('B.md', { links: ['B.md'] }),
    ];

    expect(findRelatedCandidates(records, 'A.md', 2, 10)).toEqual([
      expect.objectContaining({
        path: 'B.md',
        score: 80,
        relationPath: ['A.md', 'B.md'],
      }),
    ]);
  });

  it('matches shared tags without treating case variants as different relationships', () => {
    const records = [
      record('A.md', { tags: ['Project/Alpha'] }),
      record('B.md', { tags: ['project/alpha'] }),
    ];

    expect(findRelatedCandidates(records, 'A.md', 1, 10)).toEqual([
      expect.objectContaining({
        path: 'B.md',
        retrievalReason: ['same-tag:#Project/Alpha'],
      }),
    ]);
  });
});
