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
    expect(scoreMention(item, 'reviewing')).toMatchObject({ reasons: ['property'] });
    expect(scoreMention(item, 'canary', 'body CANARY text')).toMatchObject({ reasons: ['body'], snippet: expect.stringContaining('CANARY') });
    expect(searchMentionIndex([item], 'audit')).toHaveLength(1);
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
});
