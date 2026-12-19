import type { ContextRelation } from './context-pack';

export interface NoteMetadataIndex {
  path: string;
  basename: string;
  aliases: string[];
  tags: string[];
  headings: string[];
  blocks?: string[];
  properties: Record<string, string>;
  links: string[];
  backlinks?: string[];
  references?: Array<{
    path: string;
    anchor?: string;
    kind: 'link' | 'heading' | 'block';
  }>;
  mtime?: number;
}

export interface MentionMatch {
  path: string;
  basename: string;
  score: number;
  reasons: string[];
  snippet?: string;
  kind?: 'note' | 'section' | 'block';
  anchor?: string;
}

export interface RelatedCandidate {
  path: string;
  score: number;
  retrievalReason: string[];
  relationPath: string[];
  relations: ContextRelation[];
}

export function normalizeSearchTerm(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function searchablePropertyValues(properties: Record<string, string>): string[] {
  return Object.entries(properties).flatMap(([key, value]) => [`${key}:${value}`, value]);
}

export function scoreMention(
  record: NoteMetadataIndex,
  rawQuery: string,
  body?: string,
): MentionMatch | undefined {
  const query = normalizeSearchTerm(rawQuery);
  if (!query) {
    return {
      path: record.path,
      basename: record.basename,
      score: 1,
      reasons: ['recent'],
    };
  }
  const reasons: string[] = [];
  let score = 0;
  const path = normalizeSearchTerm(record.path);
  const basename = normalizeSearchTerm(record.basename);
  if (basename === query) {
    score += 120;
    reasons.push('exact-name');
  } else if (basename.includes(query)) {
    score += 70;
    reasons.push('name');
  }
  if (path.includes(query)) {
    score += 45;
    reasons.push('path');
  }
  for (const alias of record.aliases) {
    const normalized = normalizeSearchTerm(alias);
    if (normalized === query) {
      score += 110;
      reasons.push(`alias:${alias}`);
    } else if (normalized.includes(query)) {
      score += 55;
      reasons.push(`alias:${alias}`);
    }
  }
  for (const tag of record.tags) {
    const normalized = normalizeSearchTerm(tag.replace(/^#/, ''));
    if (normalized === query || normalized.includes(query)) {
      score += normalized === query ? 90 : 40;
      reasons.push(`tag:#${tag.replace(/^#/, '')}`);
    }
  }
  for (const heading of record.headings) {
    if (normalizeSearchTerm(heading).includes(query)) {
      score += 30;
      reasons.push(`heading:${heading}`);
    }
  }
  for (const value of searchablePropertyValues(record.properties)) {
    if (normalizeSearchTerm(value).includes(query)) {
      score += 20;
      reasons.push('property');
      break;
    }
  }
  if (body) {
    const normalizedBody = normalizeSearchTerm(body);
    const index = normalizedBody.indexOf(query);
    if (index >= 0) {
      score += 18;
      reasons.push('body');
    }
  }
  if (score <= 0) return undefined;
  return {
    path: record.path,
    basename: record.basename,
    score,
    reasons: [...new Set(reasons)].slice(0, 8),
    ...(body ? { snippet: bodySnippet(body, query) } : {}),
  };
}

function bodySnippet(body: string, query: string): string | undefined {
  const normalized = body.toLocaleLowerCase();
  const index = normalized.indexOf(query);
  if (index < 0) return undefined;
  const start = Math.max(0, index - 40);
  const end = Math.min(body.length, index + query.length + 80);
  return (start > 0 ? '…' : '') + body.slice(start, end).replace(/\s+/g, ' ') + (end < body.length ? '…' : '');
}

export function searchMentionIndex(
  records: NoteMetadataIndex[],
  query: string,
  limit = 12,
  bodyByPath?: Map<string, string>,
): MentionMatch[] {
  const normalized = normalizeSearchTerm(query);
  const anchorMode = normalized.startsWith('#') || normalized.startsWith('section:')
    ? 'section'
    : normalized.startsWith('^') || normalized.startsWith('block:')
      ? 'block'
      : undefined;
  if (anchorMode) {
    const anchorQuery = normalized.replace(/^(#|section:|block:|\^)/, '').trim();
    if (!anchorQuery) return [];
    return records.flatMap((record): MentionMatch[] => {
      const values = anchorMode === 'section' ? record.headings : (record.blocks ?? []);
      return values
        .filter(value => normalizeSearchTerm(value).includes(anchorQuery))
        .map(value => ({
          path: record.path,
          basename: record.basename,
          score: normalizeSearchTerm(value) === anchorQuery ? 130 : 95,
          reasons: [`${anchorMode}:${value}`],
          kind: anchorMode,
          anchor: value,
          snippet: `${record.basename} › ${value}`,
        }));
    })
      .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
      .slice(0, Math.max(0, limit));
  }
  return records
    .map(record => scoreMention(record, query, bodyByPath?.get(record.path)))
    .filter((match): match is MentionMatch => Boolean(match))
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, Math.max(0, limit));
}

export function findRelatedCandidates(
  records: NoteMetadataIndex[],
  startPath: string,
  depth = 1,
  limit = 8,
): RelatedCandidate[] {
  const byPath = new Map(records.map(record => [record.path, record] as const));
  const start = byPath.get(startPath);
  if (!start) return [];
  const result = new Map<string, RelatedCandidate>();
  let frontier = new Map<string, string[]>([[startPath, [startPath]]]);
  const maxDepth = Math.max(1, Math.min(2, Math.floor(depth)));
  const tagIndex = new Map<string, NoteMetadataIndex[]>();
  const propertyIndex = new Map<string, NoteMetadataIndex[]>();
  for (const record of records) {
    for (const tag of record.tags) {
      const list = tagIndex.get(tag);
      if (list) list.push(record);
      else tagIndex.set(tag, [record]);
    }
    for (const key of ['project', 't3_project', 'area']) {
      const value = record.properties[key];
      if (!value) continue;
      const indexKey = `${key}\0${value}`;
      const list = propertyIndex.get(indexKey);
      if (list) list.push(record);
      else propertyIndex.set(indexKey, [record]);
    }
  }

  for (let hop = 1; hop <= maxDepth; hop++) {
    const next = new Map<string, string[]>();
    for (const [path, relationPath] of frontier) {
      const current = byPath.get(path);
      if (!current) continue;
      for (const link of current.links) {
        const target = byPath.get(link);
        if (!target || target.path === startPath) continue;
        const reasons = ['outgoing-link'];
        const relation: ContextRelation = {
          kind: 'linked',
          source: 'metadata',
          target: target.path,
          path: [...relationPath, target.path],
        };
        mergeCandidate(result, target.path, hop === 1 ? 80 : 30, reasons, [...relationPath, target.path], relation);
        if (hop < maxDepth) next.set(target.path, [...relationPath, target.path]);
      }
      for (const link of current.backlinks ?? []) {
        const target = byPath.get(link);
        if (!target || target.path === startPath) continue;
        mergeCandidate(
          result,
          target.path,
          hop === 1 ? 85 : 32,
          ['backlink'],
          [...relationPath, target.path],
          {
            kind: 'linked',
            source: 'metadata',
            target: target.path,
            path: [...relationPath, target.path],
          },
        );
        if (hop < maxDepth) next.set(target.path, [...relationPath, target.path]);
      }
      for (const reference of current.references ?? []) {
        const target = byPath.get(reference.path);
        if (!target || target.path === startPath || reference.kind === 'link') continue;
        mergeCandidate(
          result,
          target.path,
          hop === 1 ? 88 : 30,
          [`${reference.kind}-ref${reference.anchor ? `:${reference.anchor}` : ''}`],
          [...relationPath, target.path],
          {
            kind: 'linked',
            source: 'metadata',
            target: target.path,
            path: [...relationPath, target.path],
          },
        );
        if (hop < maxDepth) next.set(target.path, [...relationPath, target.path]);
      }
      for (const tag of current.tags) {
        for (const candidate of tagIndex.get(tag) ?? []) {
          if (candidate.path === startPath || candidate.path === path) continue;
          mergeCandidate(
            result,
            candidate.path,
            (hop === 1 ? 40 : 18) + 3,
            [`same-tag:#${tag.replace(/^#/, '')}`],
            [...relationPath, candidate.path],
            {
              kind: 'tagged',
              source: 'metadata',
              target: candidate.path,
              path: [...relationPath, candidate.path],
            },
          );
          if (hop < maxDepth) next.set(candidate.path, [...relationPath, candidate.path]);
        }
      }
      for (const key of ['project', 't3_project', 'area']) {
        const value = current.properties[key];
        if (!value) continue;
        for (const candidate of propertyIndex.get(`${key}\0${value}`) ?? []) {
          if (candidate.path === startPath || candidate.path === path) continue;
          mergeCandidate(
            result,
            candidate.path,
            hop === 1 ? 35 : 15,
            [`shared-property:${key}`],
            [...relationPath, candidate.path],
            {
              kind: 'property',
              source: 'metadata',
              target: candidate.path,
              path: [...relationPath, candidate.path],
            },
          );
          if (hop < maxDepth) next.set(candidate.path, [...relationPath, candidate.path]);
        }
      }
    }
    frontier = next;
    if (frontier.size === 0) break;
  }

  return [...result.values()]
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, Math.max(0, limit));
}

function mergeCandidate(
  result: Map<string, RelatedCandidate>,
  path: string,
  score: number,
  reasons: string[],
  relationPath: string[],
  relation: ContextRelation,
): void {
  const existing = result.get(path);
  if (!existing) {
    result.set(path, {
      path,
      score,
      retrievalReason: [...new Set(reasons)],
      relationPath,
      relations: [relation],
    });
    return;
  }
  existing.score += score;
  existing.retrievalReason = [...new Set([...existing.retrievalReason, ...reasons])];
  if (!existing.relations.some(item => item.kind === relation.kind && item.target === relation.target)) {
    existing.relations.push(relation);
  }
  if (relationPath.length < existing.relationPath.length) existing.relationPath = relationPath;
}

export function collectBacklinkPaths(
  resolvedLinks: Record<string, Record<string, number>>,
  targetPath: string,
): string[] {
  return Object.entries(resolvedLinks)
    .filter(([, links]) => Object.prototype.hasOwnProperty.call(links, targetPath))
    .map(([source]) => source)
    .sort();
}
