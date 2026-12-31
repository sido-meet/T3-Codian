import type { App, TAbstractFile, TFile } from 'obsidian';
import type { ContextSource } from './context-pack';
import {
  collectBacklinkPaths,
  findRelatedCandidates,
  normalizeSearchTerm,
  searchMentionIndex,
  type MentionMatch,
  type NoteMetadataIndex,
  type RelatedCandidate,
} from './retrieval';

export type { MentionMatch } from './retrieval';

const MAX_BODY_SCAN_FILES = 120;
const MAX_RESULTS = 16;

export function isMarkdownFile(file: TAbstractFile | null | undefined): file is TFile {
  if (!file || 'children' in file) return false;
  return 'extension' in file
    ? typeof file.extension === 'string' && file.extension.toLowerCase() === 'md'
    : /\.md$/i.test(file.path);
}

function aliasesOf(frontmatter: Record<string, unknown> | undefined): string[] {
  if (!frontmatter) return [];
  const values = Object.entries(frontmatter)
    .filter(([key]) => normalizeSearchTerm(key) === 'aliases' || normalizeSearchTerm(key) === 'alias')
    .map(([, raw]) => raw)
    .flatMap(raw => typeof raw === 'string'
      ? [raw]
      : Array.isArray(raw)
        ? raw.filter((item): item is string => typeof item === 'string')
        : []);
  const unique = new Map<string, string>();
  for (const value of values.map(item => item.trim()).filter(Boolean)) {
    const key = normalizeSearchTerm(value);
    if (!unique.has(key)) unique.set(key, value);
  }
  return [...unique.values()];
}

function propertyStrings(frontmatter: Record<string, unknown> | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!frontmatter) return result;
  for (const [key, value] of Object.entries(frontmatter)) {
    const normalizedKey = normalizeSearchTerm(key);
    if (normalizedKey === 'aliases' || normalizedKey === 'alias' || normalizedKey === 'tags') continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      result[key] = String(value);
    } else if (Array.isArray(value)) {
      result[key] = value
        .filter(item => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')
        .map(String)
        .join(', ');
    }
  }
  return result;
}

function splitLinkTarget(link: string): { target: string; anchor?: string } {
  const withoutAlias = link.split('|')[0] ?? '';
  const hash = withoutAlias.indexOf('#');
  return hash < 0
    ? { target: withoutAlias.trim() }
    : {
      target: withoutAlias.slice(0, hash).trim(),
      anchor: withoutAlias.slice(hash + 1).trim(),
    };
}

function linkReference(app: App, sourcePath: string, link: string): {
  path: string;
  anchor?: string;
  kind: 'link' | 'heading' | 'block';
} | undefined {
  const { target: linkpath, anchor: rawAnchor } = splitLinkTarget(link);
  if (!linkpath) return undefined;
  const resolved = app.metadataCache?.getFirstLinkpathDest?.(linkpath, sourcePath);
  const target = resolved?.path;
  if (!target) return undefined;
  const anchor = rawAnchor?.trim();
  return {
    path: target,
    ...(anchor ? { anchor } : {}),
    kind: anchor?.startsWith('^') ? 'block' : anchor ? 'heading' : 'link',
  };
}

function indexRecord(app: App, file: TFile): NoteMetadataIndex {
  const metadata = app.metadataCache?.getFileCache(file);
  const frontmatterTags = Object.entries<unknown>(metadata?.frontmatter ?? {})
    .filter(([key]) => normalizeSearchTerm(key) === 'tags')
    .map(([, value]) => value);
  const tags = (metadata?.tags ?? [])
    .map(tag => tag.tag.replace(/^#/, ''))
    .concat(frontmatterTags.flatMap(value => Array.isArray(value)
      ? value.filter((tag: unknown): tag is string => typeof tag === 'string')
      : typeof value === 'string'
        ? value.split(/[,\s]+/).filter(Boolean)
        : []));
  const uniqueTags = [...new Map(tags
    .map(tag => tag.replace(/^#/, '').trim())
    .filter(Boolean)
    .map(tag => [normalizeSearchTerm(tag), tag] as const)).values()];
  const metadataLinks = [
    ...(metadata?.links ?? []),
    ...(metadata?.embeds ?? []),
    ...(metadata?.frontmatterLinks ?? []),
  ];
  const references: NonNullable<NoteMetadataIndex['references']> = [];
  const propertyLinks: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
  for (const link of metadataLinks) {
    const reference = linkReference(app, file.path, link.link);
    if (!reference) continue;
    references.push(reference);
    if ('key' in link && typeof link.key === 'string') {
      const key = normalizeSearchTerm(link.key);
      if (!key) continue;
      const target = reference.path.replace(/\.md$/i, '');
      const targets = propertyLinks[key] ?? [];
      if (!targets.includes(target)) targets.push(target);
      propertyLinks[key] = targets;
    }
  }
  const uniqueReferences = [...new Map(references.map(reference => [
    `${reference.path}\0${reference.kind}\0${reference.anchor ?? ''}`,
    reference,
  ] as const)).values()];
  return {
    path: file.path,
    basename: file.basename,
    aliases: aliasesOf(metadata?.frontmatter),
    tags: uniqueTags,
    headings: (metadata?.headings ?? []).map(heading => heading.heading),
    blocks: Object.keys(metadata?.blocks ?? {}),
    properties: propertyStrings(metadata?.frontmatter),
    ...(Object.keys(propertyLinks).length > 0 ? { propertyLinks } : {}),
    links: [...new Set(uniqueReferences.map(reference => reference.path))],
    references: uniqueReferences,
    mtime: file.stat?.mtime ?? 0,
  };
}

function withBacklinks(app: App, records: NoteMetadataIndex[]): NoteMetadataIndex[] {
  const resolved = app.metadataCache?.resolvedLinks ?? {};
  const byTarget = new Map<string, string[]>();
  for (const [source, targets] of Object.entries(resolved)) {
    for (const target of Object.keys(targets)) {
      const list = byTarget.get(target);
      if (list) list.push(source);
      else byTarget.set(target, [source]);
    }
  }
  return records.map(record => ({
    ...record,
    backlinks: [...new Set(byTarget.get(record.path) ?? [])],
  }));
}

interface VaultIndexCache {
  signature: string;
  records: NoteMetadataIndex[];
}

const vaultIndexCache = new WeakMap<App, VaultIndexCache>();
const metadataRevisions = new WeakMap<App, number>();
const metadataListeners = new WeakSet<App>();

function metadataRevision(app: App): number {
  if (!metadataListeners.has(app)) {
    metadataListeners.add(app);
    try {
      const invalidate = () => {
        metadataRevisions.set(app, (metadataRevisions.get(app) ?? 0) + 1);
      };
      app.metadataCache?.on?.('changed', invalidate);
      app.metadataCache?.on?.('resolved', invalidate);
    } catch {
      // Some hosts may not expose metadataCache events; mtime/link signatures remain in use.
    }
  }
  return metadataRevisions.get(app) ?? 0;
}

function indexSignature(app: App, files: TFile[]): string {
  const resolved = app.metadataCache?.resolvedLinks ?? {};
  const fileSignature = files
    .map(file => `${file.path}\0${file.stat?.mtime ?? 0}\0${file.stat?.size ?? 0}`)
    .join('|');
  const linkSignature = Object.entries(resolved)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([source, targets]) => `${source}\0${Object.keys(targets).sort().join(',')}`)
    .join('|');
  return `${fileSignature}:${linkSignature}:${metadataRevision(app)}`;
}

function loadVaultIndex(app: App): NoteMetadataIndex[] {
  const files = app.vault.getMarkdownFiles();
  const signature = indexSignature(app, files);
  const cached = vaultIndexCache.get(app);
  if (cached?.signature === signature) return cached.records;
  const records = withBacklinks(app, files.map(file => indexRecord(app, file)));
  vaultIndexCache.set(app, { signature, records });
  return records;
}

function bodyScanCandidates(records: NoteMetadataIndex[], query: string): NoteMetadataIndex[] {
  if (query.trim().length < 2) return [];
  return [...records]
    .sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0) || a.path.localeCompare(b.path))
    .slice(0, MAX_BODY_SCAN_FILES);
}

async function scanBodies(app: App, records: NoteMetadataIndex[], query: string): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const q = normalizeSearchTerm(query);
  if (!q) return result;
  await Promise.all(bodyScanCandidates(records, query).map(async record => {
    const file = app.vault.getAbstractFileByPath(record.path);
    if (!isMarkdownFile(file)) return;
    try {
      const body = await app.vault.cachedRead(file);
      if (normalizeSearchTerm(body).includes(q)) result.set(record.path, body);
    } catch {
      // Unreadable files are omitted from search rather than failing the whole picker.
    }
  }));
  return result;
}

export async function searchVaultMentions(
  app: App,
  query: string,
  excludePaths: Set<string> = new Set(),
  limit = MAX_RESULTS,
): Promise<MentionMatch[]> {
  const allRecords = loadVaultIndex(app);
  const records = allRecords.filter(record => !excludePaths.has(record.path));
  const metadataQuery = /^(#|\^|section:|block:|backlink:|backlinks:|link:|outgoing:)/i.test(query.trim());
  const bodyByPath = metadataQuery ? new Map<string, string>() : await scanBodies(app, records, query);
  return searchRecords(records, query, bodyByPath, limit, allRecords);
}

export function searchVaultMentionsSync(
  app: App,
  query: string,
  excludePaths: Set<string> = new Set(),
  limit = MAX_RESULTS,
): MentionMatch[] {
  const allRecords = loadVaultIndex(app);
  const records = allRecords.filter(record => !excludePaths.has(record.path));
  return searchRecords(records, query, undefined, limit, allRecords);
}

function searchRecords(
  records: NoteMetadataIndex[],
  query: string,
  bodyByPath: Map<string, string> | undefined,
  limit: number,
  relationRecords: NoteMetadataIndex[] = records,
): MentionMatch[] {
  const normalized = normalizeSearchTerm(query);
  const backlinkQuery = normalized.startsWith('backlink:')
    ? parseLinkSearch(normalized.slice('backlink:'.length))
    : normalized.startsWith('backlinks:')
      ? parseLinkSearch(normalized.slice('backlinks:'.length))
      : undefined;
  if (backlinkQuery) {
    const targetsBySource = new Map<string, string[]>();
    if (backlinkQuery.anchor) {
      for (const source of relationRecords) {
        for (const reference of source.references ?? []) {
          if (!matchesLinkSearch(reference, backlinkQuery)) continue;
          const label = referenceLabel(reference);
          const targets = targetsBySource.get(source.path);
          if (!targets) targetsBySource.set(source.path, [label]);
          else if (!targets.includes(label)) targets.push(label);
        }
      }
    } else {
      for (const target of relationRecords) {
        if (!normalizeSearchTerm(target.path).includes(backlinkQuery.target)) continue;
        for (const sourcePath of target.backlinks ?? []) {
          const targets = targetsBySource.get(sourcePath);
          if (targets) targets.push(target.path);
          else targetsBySource.set(sourcePath, [target.path]);
        }
      }
    }
    return records
      .filter(record => targetsBySource.has(record.path))
      .map(record => ({
        path: record.path,
        basename: record.basename,
        score: 100,
        reasons: [linkSearchReason('backlink', backlinkQuery)],
        snippet: [...new Set(targetsBySource.get(record.path) ?? [])].sort().join(', '),
      }))
      .sort((a, b) => a.path.localeCompare(b.path))
      .slice(0, Math.max(0, limit));
  }
  const outgoingQuery = normalized.startsWith('link:') || normalized.startsWith('outgoing:')
    ? parseLinkSearch(normalized.slice(normalized.indexOf(':') + 1))
    : undefined;
  if (outgoingQuery) {
    return records.flatMap(record => {
      const matched = outgoingQuery.anchor
        ? (record.references ?? [])
          .filter(reference => matchesLinkSearch(reference, outgoingQuery))
          .map(referenceLabel)
        : record.links.filter(path => normalizeSearchTerm(path).includes(outgoingQuery.target));
      if (matched.length === 0) return [];
      return [{
        path: record.path,
        basename: record.basename,
        score: 100,
        reasons: [linkSearchReason('link', outgoingQuery)],
        snippet: [...new Set(matched)].join(', '),
      }];
    }).sort((a, b) => a.path.localeCompare(b.path)).slice(0, Math.max(0, limit));
  }
  return searchMentionIndex(records, query, limit, bodyByPath);
}

interface LinkSearch {
  target: string;
  anchor?: string;
  block: boolean;
}

type NoteReference = NonNullable<NoteMetadataIndex['references']>[number];

function parseLinkSearch(value: string): LinkSearch | undefined {
  const hash = value.indexOf('#');
  const target = (hash < 0 ? value : value.slice(0, hash)).trim();
  if (!target) return undefined;
  const rawAnchor = (hash < 0 ? '' : value.slice(hash + 1)).trim();
  const block = rawAnchor.startsWith('^');
  const anchor = normalizeSearchTerm(block ? rawAnchor.slice(1) : rawAnchor);
  return anchor ? { target, anchor, block } : { target, block };
}

function matchesLinkSearch(reference: NoteReference, query: LinkSearch): boolean {
  if (!normalizeSearchTerm(reference.path).includes(query.target)) return false;
  if (!query.anchor) return true;
  if (reference.kind === 'link' || !reference.anchor) return false;
  if (query.block !== (reference.kind === 'block')) return false;
  return normalizeSearchTerm(reference.anchor.replace(/^\^/, '')).includes(query.anchor);
}

function referenceLabel(reference: NoteReference): string {
  return reference.path + (reference.anchor
    ? `#${reference.kind === 'block' ? '^' : ''}${reference.anchor.replace(/^\^/, '')}`
    : '');
}

function linkSearchReason(prefix: 'link' | 'backlink', query: LinkSearch): string {
  return `${prefix}:${query.target}${query.anchor
    ? `#${query.block ? '^' : ''}${query.anchor}`
    : ''}`;
}

export async function readAnchoredExcerpt(
  app: App,
  path: string,
  kind: 'section' | 'block',
  anchor: string,
): Promise<string> {
  const file = app.vault.getAbstractFileByPath(path);
  if (!isMarkdownFile(file)) throw new Error(`未找到笔记：${path}`);
  const metadata = app.metadataCache.getFileCache(file);
  const content = await app.vault.cachedRead(file);
  if (kind === 'block') {
    const blockId = anchor.trim().replace(/^\^+/, '');
    const block = metadata?.blocks?.[blockId];
    if (!block) throw new Error(`未找到块引用：${path}#^${anchor}`);
    return content.slice(block.position.start.offset, block.position.end.offset);
  }
  const wanted = normalizeSearchTerm(anchor.trim().replace(/^#+\s*/, ''));
  const headings = metadata?.headings ?? [];
  const index = headings.findIndex(heading => normalizeSearchTerm(heading.heading) === wanted);
  if (index < 0) throw new Error(`未找到 heading：${path}#${anchor}`);
  const heading = headings[index];
  const next = headings.slice(index + 1).find(candidate => candidate.level <= heading.level);
  return content.slice(heading.position.start.offset, next?.position.start.offset ?? content.length).trimEnd();
}

export interface NoteMetadataSummary {
  path: string;
  aliases: string[];
  tags: string[];
  headings: string[];
  properties: Record<string, string>;
  links: string[];
}

export function readNoteMetadata(app: App, path: string): NoteMetadataSummary | undefined {
  const file = app.vault.getAbstractFileByPath(path);
  if (!isMarkdownFile(file)) return undefined;
  const record = indexRecord(app, file);
  return {
    path: record.path,
    aliases: record.aliases,
    tags: record.tags,
    headings: record.headings,
    properties: record.properties,
    links: record.links,
  };
}

export async function getBacklinks(app: App, path: string, limit = 20): Promise<MentionMatch[]> {
  const resolvedLinks = app.metadataCache?.resolvedLinks ?? {};
  const paths = collectBacklinkPaths(resolvedLinks, path).slice(0, Math.max(0, limit));
  const normalizedPath = normalizeSearchTerm(path);
  return Promise.all(paths.map(async sourcePath => {
    const file = app.vault.getAbstractFileByPath(sourcePath);
    let snippet: string | undefined;
    if (isMarkdownFile(file)) {
      try {
        const body = await app.vault.cachedRead(file);
        snippet = body
          .split(/\r?\n/)
          .find(line => normalizeSearchTerm(line).includes(normalizedPath) || line.includes(`[[${path}`))
          ?.trim()
          .slice(0, 160);
      } catch {
        snippet = undefined;
      }
    }
    return {
      path: sourcePath,
      basename: sourcePath.split('/').pop()?.replace(/\.md$/i, '') ?? sourcePath,
      score: 100,
      reasons: ['backlink'],
      ...(snippet ? { snippet } : {}),
    };
  }));
}

export function getRelatedNotes(
  app: App,
  path: string,
  depth = 1,
  limit = 8,
  { excluded, attached }: { excluded?: ReadonlySet<string>; attached?: ReadonlySet<string> } = {},
): RelatedCandidate[] {
  const records = loadVaultIndex(app);
  const eligible = excluded?.size
    ? records.filter(record => record.path === path || !excluded.has(record.path))
    : records;
  // Attached notes can lead to more sources, but their bodies stay out of Related.
  const candidates = findRelatedCandidates(eligible, path, depth, limit + (attached?.size ?? 0));
  return attached?.size
    ? candidates.filter(candidate => !attached.has(candidate.path)).slice(0, Math.max(0, limit))
    : candidates;
}

export async function relatedContextSources(
  app: App,
  path: string,
  depth: number,
  excluded: ReadonlySet<string>,
  attached?: ReadonlySet<string>,
): Promise<ContextSource[]> {
  const candidates = getRelatedNotes(app, path, depth, 8, { excluded, attached });
  const sources: ContextSource[] = [];
  for (const candidate of candidates) {
    const file = app.vault.getAbstractFileByPath(candidate.path);
    const relations = candidate.relations.map(relation => ({
      ...relation,
      ...(relation.path ? { path: relation.path } : { path: candidate.relationPath }),
    }));
    if (!isMarkdownFile(file)) {
      sources.push({
        ref: { kind: 'note', path: candidate.path },
        content: '',
        retrievalReason: [...candidate.retrievalReason, 'read-error'],
        relations,
        trust: 'vault',
        unavailable: true,
      });
      continue;
    }
    try {
      const content = await app.vault.cachedRead(file);
      sources.push({
        ref: { kind: 'note', path: candidate.path },
        content,
        retrievalReason: candidate.retrievalReason,
        relations,
        trust: 'vault',
      });
    } catch {
      sources.push({
        ref: { kind: 'note', path: candidate.path },
        content: '',
        retrievalReason: [...candidate.retrievalReason, 'read-error'],
        relations,
        trust: 'vault',
        unavailable: true,
      });
    }
  }
  return sources;
}
