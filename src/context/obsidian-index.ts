import type { App, TAbstractFile, TFile } from 'obsidian';
import type { ContextSource } from './context-pack';
import {
  collectBacklinkPaths,
  findRelatedCandidates,
  searchMentionIndex,
  type MentionMatch,
  type NoteMetadataIndex,
  type RelatedCandidate,
} from './retrieval';

export type { MentionMatch } from './retrieval';

const MAX_BODY_SCAN_FILES = 120;
const MAX_RESULTS = 16;

function isMarkdownFile(file: TAbstractFile | null | undefined): file is TFile {
  return Boolean(file && 'extension' in file && file.extension === 'md');
}

function aliasesOf(frontmatter: Record<string, unknown> | undefined): string[] {
  const raw = frontmatter?.aliases ?? frontmatter?.alias;
  if (typeof raw === 'string') return [raw];
  if (Array.isArray(raw)) return raw.filter((item): item is string => typeof item === 'string');
  return [];
}

function propertyStrings(frontmatter: Record<string, unknown> | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!frontmatter) return result;
  for (const [key, value] of Object.entries(frontmatter)) {
    if (key === 'aliases' || key === 'alias') continue;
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

function resolveLinkTarget(app: App, sourcePath: string, link: string): string | undefined {
  const linkpath = link.split('|')[0]?.split('#')[0]?.trim();
  if (!linkpath) return undefined;
  const resolved = app.metadataCache?.getFirstLinkpathDest?.(linkpath, sourcePath);
  return resolved?.path;
}

function linkReference(app: App, sourcePath: string, link: string): {
  path: string;
  anchor?: string;
  kind: 'link' | 'heading' | 'block';
} | undefined {
  const [targetPart, anchorPart] = link.split('|')[0]?.split('#', 2) ?? [];
  const target = resolveLinkTarget(app, sourcePath, targetPart ?? '');
  if (!target) return undefined;
  const anchor = anchorPart?.trim();
  return {
    path: target,
    ...(anchor ? { anchor } : {}),
    kind: anchor?.startsWith('^') ? 'block' : anchor ? 'heading' : 'link',
  };
}

function indexRecord(app: App, file: TFile): NoteMetadataIndex {
  const metadata = app.metadataCache?.getFileCache(file);
  const frontmatterTags: unknown = metadata?.frontmatter?.tags;
  const tags = (metadata?.tags ?? [])
    .map(tag => tag.tag.replace(/^#/, ''))
    .concat(
      Array.isArray(frontmatterTags)
        ? frontmatterTags.filter((tag: unknown): tag is string => typeof tag === 'string')
        : typeof frontmatterTags === 'string'
          ? frontmatterTags.split(/[,\s]+/).filter(Boolean)
          : [],
    );
  return {
    path: file.path,
    basename: file.basename,
    aliases: aliasesOf(metadata?.frontmatter),
    tags: [...new Set(tags.map(tag => tag.replace(/^#/, '')))],
    headings: (metadata?.headings ?? []).map(heading => heading.heading),
    blocks: Object.keys(metadata?.blocks ?? {}),
    properties: propertyStrings(metadata?.frontmatter),
    links: (metadata?.links ?? []).flatMap(link => {
      const target = resolveLinkTarget(app, file.path, link.link);
      return target ? [target] : [];
    }),
    references: (metadata?.links ?? []).flatMap(link => {
      const reference = linkReference(app, file.path, link.link);
      return reference ? [reference] : [];
    }),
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
      app.metadataCache?.on?.('changed', () => {
        metadataRevisions.set(app, (metadataRevisions.get(app) ?? 0) + 1);
      });
    } catch {
      // Some hosts may not expose metadataCache events; mtime/link signatures remain in use.
    }
  }
  return metadataRevisions.get(app) ?? 0;
}

function indexSignature(app: App, files: TFile[]): string {
  const resolved = app.metadataCache?.resolvedLinks ?? {};
  let linkCount = 0;
  for (const targets of Object.values(resolved)) linkCount += Object.keys(targets).length;
  let mtimeSum = 0;
  for (const file of files) mtimeSum += file.stat?.mtime ?? 0;
  return `${files.length}:${linkCount}:${mtimeSum}:${metadataRevision(app)}`;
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
  const q = query.trim().toLocaleLowerCase();
  if (q.length < 2) return [];
  return [...records]
    .sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0))
    .slice(0, MAX_BODY_SCAN_FILES);
}

async function scanBodies(app: App, records: NoteMetadataIndex[], query: string): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const q = query.trim().toLocaleLowerCase();
  if (!q) return result;
  await Promise.all(bodyScanCandidates(records, query).map(async record => {
    const file = app.vault.getAbstractFileByPath(record.path);
    if (!isMarkdownFile(file)) return;
    try {
      const body = await app.vault.cachedRead(file);
      if (body.toLocaleLowerCase().includes(q)) result.set(record.path, body);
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
  const records = loadVaultIndex(app).filter(record => !excludePaths.has(record.path));
  const bodyByPath = await scanBodies(app, records, query);
  return searchRecords(records, query, bodyByPath, limit);
}

export function searchVaultMentionsSync(
  app: App,
  query: string,
  excludePaths: Set<string> = new Set(),
  limit = MAX_RESULTS,
): MentionMatch[] {
  const records = loadVaultIndex(app).filter(record => !excludePaths.has(record.path));
  return searchRecords(records, query, undefined, limit);
}

function searchRecords(
  records: NoteMetadataIndex[],
  query: string,
  bodyByPath: Map<string, string> | undefined,
  limit: number,
): MentionMatch[] {
  const normalized = query.trim().toLocaleLowerCase();
  const backlinkTarget = normalized.startsWith('backlink:')
    ? normalized.slice('backlink:'.length).trim()
    : normalized.startsWith('backlinks:')
      ? normalized.slice('backlinks:'.length).trim()
      : '';
  if (backlinkTarget) {
    const sourcePaths = new Set(records.flatMap(record => (
      record.path.toLocaleLowerCase().includes(backlinkTarget)
        ? record.backlinks ?? []
        : []
    )));
    return records
      .filter(record => sourcePaths.has(record.path))
      .map(record => ({
        path: record.path,
        basename: record.basename,
        score: 100,
        reasons: [`backlink:${backlinkTarget}`],
        snippet: [...sourcePaths].filter(path => path === record.path).join(', '),
      }))
      .slice(0, Math.max(0, limit));
  }
  const outgoingTarget = normalized.startsWith('link:') || normalized.startsWith('outgoing:')
    ? normalized.slice(normalized.indexOf(':') + 1).trim()
    : '';
  if (outgoingTarget) {
    return records.flatMap(record => {
      if (!record.links.some(path => path.toLocaleLowerCase().includes(outgoingTarget))) return [];
      return [{
        path: record.path,
        basename: record.basename,
        score: 100,
        reasons: [`link:${outgoingTarget}`],
        snippet: record.links.filter(path => path.toLocaleLowerCase().includes(outgoingTarget)).join(', '),
      }];
    }).slice(0, Math.max(0, limit));
  }
  return searchMentionIndex(records, query, limit, bodyByPath);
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
    const block = metadata?.blocks?.[anchor];
    if (!block) throw new Error(`未找到块引用：${path}#^${anchor}`);
    return content.slice(block.position.start.offset, block.position.end.offset);
  }
  const wanted = anchor.trim().replace(/^#+\s*/, '').toLocaleLowerCase();
  const headings = metadata?.headings ?? [];
  const index = headings.findIndex(heading => heading.heading.toLocaleLowerCase() === wanted);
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
  return Promise.all(paths.map(async sourcePath => {
    const file = app.vault.getAbstractFileByPath(sourcePath);
    let snippet: string | undefined;
    if (isMarkdownFile(file)) {
      try {
        const body = await app.vault.cachedRead(file);
        snippet = body
          .split(/\r?\n/)
          .find(line => line.toLocaleLowerCase().includes(path.toLocaleLowerCase()) || line.includes(`[[${path}`))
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
): RelatedCandidate[] {
  return findRelatedCandidates(loadVaultIndex(app), path, depth, limit);
}

export async function relatedContextSources(
  app: App,
  path: string,
  depth: number,
  excludedPaths: Set<string>,
): Promise<ContextSource[]> {
  const candidates = getRelatedNotes(app, path, depth, 8)
    .filter(candidate => !excludedPaths.has(candidate.path));
  const sources: ContextSource[] = [];
  for (const candidate of candidates) {
    const file = app.vault.getAbstractFileByPath(candidate.path);
    if (!isMarkdownFile(file)) continue;
    try {
      const content = await app.vault.cachedRead(file);
      sources.push({
        ref: { kind: 'note', path: candidate.path },
        content,
        retrievalReason: candidate.retrievalReason,
        relations: candidate.relations.map(relation => ({
          ...relation,
          path: candidate.relationPath,
        })),
        trust: 'vault',
      });
    } catch {
      sources.push({
        ref: { kind: 'note', path: candidate.path },
        content: '',
        retrievalReason: [...candidate.retrievalReason, 'read-error'],
        relations: candidate.relations.map(relation => ({
          ...relation,
          path: candidate.relationPath,
        })),
        trust: 'vault',
        unavailable: true,
      });
    }
  }
  return sources;
}
