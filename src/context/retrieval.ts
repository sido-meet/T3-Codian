import type { ContextRelation } from './context-pack';

export interface NoteMetadataIndex {
  path: string;
  basename: string;
  aliases: string[];
  tags: string[];
  headings: string[];
  blocks?: string[];
  properties: Record<string, string>;
  propertyLinks?: Record<string, string[]>;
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
  return value.trim().normalize('NFC').toLowerCase();
}

function normalizeSearchValue(value: string): string {
  return value.normalize('NFC').toLowerCase();
}

function searchEvidenceValue(value: string): string {
  const compact = value.replace(/\s+/g, ' ').trim();
  return compact.length > 120 ? `${compact.slice(0, 119)}…` : compact;
}

function sharedPropertyValue(record: NoteMetadataIndex, key: string): string | undefined {
  const linked = record.propertyLinks?.[key];
  if (linked?.length) return [...new Set(linked)].sort().join(', ');
  const entry = Object.entries(record.properties)
    .find(([property]) => normalizeSearchTerm(property) === key);
  const value = entry?.[1].trim();
  return value || undefined;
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
  const seenAliases = new Set<string>();
  for (const alias of record.aliases) {
    const normalized = normalizeSearchTerm(alias);
    if (seenAliases.has(normalized)) continue;
    seenAliases.add(normalized);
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
  const seenHeadings = new Set<string>();
  for (const heading of record.headings) {
    const normalizedHeading = normalizeSearchTerm(heading);
    if (seenHeadings.has(normalizedHeading)) continue;
    seenHeadings.add(normalizedHeading);
    if (normalizedHeading === query) {
      score += 45;
      reasons.push(`heading:${heading}`);
    } else if (normalizedHeading.includes(query)) {
      score += 30;
      reasons.push(`heading:${heading}`);
    }
  }
  let propertyScore = 0;
  let propertyReason = '';
  for (const [key, value] of Object.entries(record.properties)) {
    const normalizedKey = normalizeSearchTerm(key);
    const normalizedValue = normalizeSearchTerm(value);
    const normalizedPair = normalizeSearchTerm(`${key}:${value}`);
    const exact = normalizedKey === query || normalizedValue === query || normalizedPair === query;
    if (!exact
      && !normalizedKey.includes(query)
      && !normalizedValue.includes(query)
      && !normalizedPair.includes(query)) continue;
    const candidateScore = exact ? 45 : 20;
    if (candidateScore > propertyScore) {
      propertyScore = candidateScore;
      propertyReason = `property:${key}:${searchEvidenceValue(value)}`;
    }
  }
  if (propertyScore > 0) {
    score += propertyScore;
    reasons.push(propertyReason);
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
  const normalized = normalizeSearchValue(body);
  const index = normalized.indexOf(query);
  if (index < 0) return undefined;
  const normalizedEnd = index + query.length;
  let normalizedOffset = 0;
  let originalStart: number | undefined;
  let originalEnd: number | undefined;
  for (const part of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(body)) {
    const nextNormalizedOffset = normalizedOffset + normalizeSearchValue(part.segment).length;
    if (originalStart === undefined && index < nextNormalizedOffset) {
      originalStart = part.index;
    }
    if (originalStart !== undefined && normalizedEnd <= nextNormalizedOffset) {
      originalEnd = part.index + part.segment.length;
      break;
    }
    normalizedOffset = nextNormalizedOffset;
  }
  if (originalStart === undefined) return undefined;
  const start = Math.max(0, originalStart - 40);
  const end = Math.min(body.length, (originalEnd ?? body.length) + 80);
  return (start > 0 ? '…' : '') + body.slice(start, end).replace(/\s+/g, ' ') + (end < body.length ? '…' : '');
}

export function searchMentionIndex(
  records: NoteMetadataIndex[],
  query: string,
  limit = 12,
  bodyByPath?: Map<string, string>,
): MentionMatch[] {
  const normalized = normalizeSearchTerm(query);
  if (!normalized) {
    return [...records]
      .sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0) || a.path.localeCompare(b.path))
      .slice(0, Math.max(0, limit))
      .map(record => ({
        path: record.path,
        basename: record.basename,
        score: 1,
        reasons: ['recent'],
      }));
  }
  const anchorMode = normalized.startsWith('#') || normalized.startsWith('section:')
    ? 'section'
    : normalized.startsWith('^') || normalized.startsWith('block:')
      ? 'block'
      : undefined;
  if (anchorMode) {
    const anchorQuery = normalized.replace(/^(#|section:|block:|\^)/, '').replace(/^\^+/, '').trim();
    if (!anchorQuery) return [];
    return records.flatMap((record): MentionMatch[] => {
      const values = anchorMode === 'section' ? record.headings : (record.blocks ?? []);
      const seen = new Set<string>();
      return values.flatMap((value): MentionMatch[] => {
        const normalizedValue = normalizeSearchTerm(value);
        if (!normalizedValue.includes(anchorQuery)) return [];
        const key = anchorMode === 'section' ? normalizedValue : value;
        if (seen.has(key)) return [];
        seen.add(key);
        return [{
          path: record.path,
          basename: record.basename,
          score: normalizedValue === anchorQuery ? 130 : 95,
          reasons: [`${anchorMode}:${value}`],
          kind: anchorMode,
          anchor: value,
          snippet: `${record.basename} › ${value}`,
        }];
      });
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
    const tags = new Set(record.tags.map(tag => normalizeSearchTerm(tag.replace(/^#/, ''))));
    for (const tag of tags) {
      const list = tagIndex.get(tag);
      if (list) list.push(record);
      else tagIndex.set(tag, [record]);
    }
    for (const key of ['project', 't3_project', 'area']) {
      const value = sharedPropertyValue(record, key);
      if (!value) continue;
      const normalizedIndexKey = `${key}\0${normalizeSearchTerm(value)}`;
      const list = propertyIndex.get(normalizedIndexKey);
      if (list) list.push(record);
      else propertyIndex.set(normalizedIndexKey, [record]);
    }
  }

  for (let hop = 1; hop <= maxDepth; hop++) {
    const next = new Map<string, string[]>();
    for (const [path, relationPath] of frontier) {
      const current = byPath.get(path);
      if (!current) continue;
      for (const link of new Set(current.links)) {
        const target = byPath.get(link);
        if (!target || target.path === startPath || target.path === path) continue;
        const reasons = ['outgoing-link'];
        const relation: ContextRelation = {
          kind: 'linked',
          source: 'metadata',
          target: target.path,
          path: [...relationPath, target.path],
        };
        mergeCandidate(result, target.path, hop === 1 ? 80 : 30, reasons, [...relationPath, target.path], relation);
        if (hop < maxDepth) setPreferredPath(next, target.path, [...relationPath, target.path]);
      }
      for (const link of new Set(current.backlinks ?? [])) {
        const target = byPath.get(link);
        if (!target || target.path === startPath || target.path === path) continue;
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
        if (hop < maxDepth) setPreferredPath(next, target.path, [...relationPath, target.path]);
      }
      const references = new Map((current.references ?? []).map(reference => [
        `${reference.path}\0${reference.kind}\0${reference.anchor ?? ''}`,
        reference,
      ] as const));
      for (const reference of references.values()) {
        const target = byPath.get(reference.path);
        if (!target || target.path === startPath || target.path === path || reference.kind === 'link') continue;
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
        if (hop < maxDepth) setPreferredPath(next, target.path, [...relationPath, target.path]);
      }
      const tags = new Map(current.tags.map(tag => [
        normalizeSearchTerm(tag.replace(/^#/, '')),
        tag.replace(/^#/, ''),
      ] as const));
      for (const [tag, displayTag] of tags) {
        for (const candidate of tagIndex.get(tag) ?? []) {
          if (candidate.path === startPath || candidate.path === path) continue;
          mergeCandidate(
            result,
            candidate.path,
            (hop === 1 ? 40 : 18) + 3,
            [`same-tag:#${displayTag}`],
            [...relationPath, candidate.path],
            {
              kind: 'tagged',
              source: 'metadata',
              target: candidate.path,
              path: [...relationPath, candidate.path],
            },
          );
          if (hop < maxDepth) setPreferredPath(next, candidate.path, [...relationPath, candidate.path]);
        }
      }
      for (const key of ['project', 't3_project', 'area']) {
        const value = sharedPropertyValue(current, key);
        if (!value) continue;
        for (const candidate of propertyIndex.get(`${key}\0${normalizeSearchTerm(value)}`) ?? []) {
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
          if (hop < maxDepth) setPreferredPath(next, candidate.path, [...relationPath, candidate.path]);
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
  const previousReasons = existing.retrievalReason;
  existing.retrievalReason = [...new Set([...previousReasons, ...reasons])];
  const sameRelation = existing.relations.some(item => item.kind === relation.kind
    && item.target === relation.target
    && item.path?.join('\0') === relation.path?.join('\0'));
  const duplicateEvidence = sameRelation && (
    reasons.some(reason => previousReasons.includes(reason))
    || (reasons.includes('outgoing-link') && previousReasons.some(isAnchoredReferenceReason))
    || (reasons.some(isAnchoredReferenceReason) && previousReasons.includes('outgoing-link'))
  );
  if (!duplicateEvidence) {
    existing.score += score;
  }
  if (!sameRelation) {
    existing.relations.push(relation);
  }
  const existingPath = existing.relationPath.join('\0');
  const candidatePath = relationPath.join('\0');
  if (relationPath.length < existing.relationPath.length
    || (relationPath.length === existing.relationPath.length && candidatePath < existingPath)) {
    existing.relationPath = relationPath;
  }
}

function isAnchoredReferenceReason(reason: string): boolean {
  return reason.startsWith('heading-ref:') || reason.startsWith('block-ref:');
}

function setPreferredPath(
  paths: Map<string, string[]>,
  target: string,
  relationPath: string[],
): void {
  const current = paths.get(target);
  if (!current || relationPath.join('\0') < current.join('\0')) paths.set(target, relationPath);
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
