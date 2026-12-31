import { normalizeVaultPath } from '../context/context-pack';

export type KnowledgeSessionStatus = 'active' | 'blocked' | 'done';
export type KnowledgeBindingMode = 'pinned' | 'follow' | 'none';

export interface KnowledgeSessionOutput {
  path: string;
  kind: 'note' | 'canvas' | 'base';
  approvedAt: string;
}

export interface KnowledgeSessionLink {
  threadId: string;
  notePath?: string;
  projectId?: string;
  projectEntryPath?: string;
  bindingMode?: KnowledgeBindingMode;
  taskTitle: string;
  status: KnowledgeSessionStatus;
  decisions: string[];
  openQuestions: string[];
  outputs: KnowledgeSessionOutput[];
  lastVisitedAt: string;
}

const MAX_SESSIONS = 200;
const MAX_TEXT = 240;
const MAX_LIST = 12;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function shortKnowledgeTag(kind: 'note' | 'project', value: string): string {
  return `t3c:${kind}:${fnv1a(value).toString(36)}`;
}

export function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function cleanText(value: unknown, max = MAX_TEXT): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return Array.from(trimmed).slice(0, max).join('');
}

function cleanIdentity(value: unknown, max = MAX_TEXT): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || Array.from(trimmed).length > max
    || [...trimmed].some(char => char.charCodeAt(0) < 0x20)) return undefined;
  return trimmed;
}

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(item => cleanText(item)).filter((item): item is string => Boolean(item)))]
    .slice(0, MAX_LIST);
}

function sanitizeStatus(value: unknown): KnowledgeSessionStatus {
  return value === 'blocked' || value === 'done' ? value : 'active';
}

function sanitizeOutputs(value: unknown): KnowledgeSessionOutput[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap(raw => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
    const row = raw as Record<string, unknown>;
    const path = normalizeVaultPath(row.path);
    const kind = row.kind === 'canvas' || row.kind === 'base' ? row.kind : 'note';
    const approvedAt = cleanText(row.approvedAt, 40);
    if (!path || seen.has(path)) return [];
    seen.add(path);
    return [{
      path,
      kind,
      approvedAt: approvedAt ?? new Date(0).toISOString(),
    } satisfies KnowledgeSessionOutput];
  }).slice(0, MAX_LIST);
}

export function sanitizeKnowledgeSessionLink(raw: unknown): KnowledgeSessionLink | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const row = raw as Record<string, unknown>;
  const threadId = cleanIdentity(row.threadId, 200);
  if (!threadId || FORBIDDEN_KEYS.has(threadId)) return undefined;
  const notePath = normalizeVaultPath(row.notePath);
  const projectId = cleanIdentity(row.projectId, 200);
  const projectEntryPath = normalizeVaultPath(row.projectEntryPath);
  const bindingMode = row.bindingMode === 'follow' || row.bindingMode === 'pinned' || row.bindingMode === 'none'
    ? row.bindingMode
    : undefined;
  const taskTitle = cleanText(row.taskTitle) ?? '知识工作会话';
  const lastVisitedAt = cleanText(row.lastVisitedAt, 40) ?? new Date(0).toISOString();
  return {
    threadId,
    ...(notePath ? { notePath } : {}),
    ...(projectId ? { projectId } : {}),
    ...(projectEntryPath ? { projectEntryPath } : {}),
    ...(bindingMode ? { bindingMode } : {}),
    taskTitle,
    status: sanitizeStatus(row.status),
    decisions: cleanList(row.decisions),
    openQuestions: cleanList(row.openQuestions),
    outputs: sanitizeOutputs(row.outputs),
    lastVisitedAt,
  };
}

export function sanitizeKnowledgeSessions(raw: unknown): KnowledgeSessionLink[] {
  if (!Array.isArray(raw)) return [];
  const byThreadId = new Map<string, KnowledgeSessionLink>();
  for (const item of raw) {
    const link = sanitizeKnowledgeSessionLink(item);
    if (!link) continue;
    const existing = byThreadId.get(link.threadId);
    if (!existing || visitedTimestamp(link.lastVisitedAt) > visitedTimestamp(existing.lastVisitedAt)) {
      byThreadId.set(link.threadId, link);
    }
  }
  return [...byThreadId.values()]
    .sort((a, b) => visitedTimestamp(b.lastVisitedAt) - visitedTimestamp(a.lastVisitedAt))
    .slice(0, MAX_SESSIONS);
}

export function upsertKnowledgeSession(
  links: KnowledgeSessionLink[],
  patch: Partial<KnowledgeSessionLink> & { threadId: string },
): KnowledgeSessionLink[] {
  const threadId = cleanIdentity(patch.threadId, 200);
  if (!threadId) return links;
  const existing = links.find(link => link.threadId === threadId);
  const routineTitleRelink = Boolean(existing
    && existing.taskTitle !== '知识工作会话'
    && existing.bindingMode !== 'none'
    && patch.taskTitle !== undefined
    && patch.notePath !== undefined
    && (patch.bindingMode === 'follow' || patch.bindingMode === 'pinned'));
  const mergedInput: Record<string, unknown> = {
    ...(existing ?? {
      taskTitle: '知识工作会话',
      status: 'active',
      decisions: [],
      openQuestions: [],
      outputs: [],
      lastVisitedAt: new Date().toISOString(),
    }),
    ...patch,
    threadId,
  };
  if (routineTitleRelink && existing) mergedInput.taskTitle = existing.taskTitle;
  if ((patch.bindingMode === 'follow' || patch.bindingMode === 'pinned')
    && patch.notePath !== undefined
    && patch.projectId === undefined
    && patch.projectEntryPath === undefined) {
    mergedInput.projectId = undefined;
    mergedInput.projectEntryPath = undefined;
  }
  const merged = sanitizeKnowledgeSessionLink(mergedInput);
  if (!merged) return links;
  return [merged, ...links.filter(link => link.threadId !== threadId)].slice(0, MAX_SESSIONS);
}

export function sessionsForKnowledgePath(
  links: KnowledgeSessionLink[],
  path: string,
  limit = 8,
): KnowledgeSessionLink[] {
  const cleanQuery = normalizeVaultPath(path);
  if (!cleanQuery) return [];
  return links
    .filter(link => link.bindingMode !== 'none'
      && (link.notePath === cleanQuery || link.projectEntryPath === cleanQuery))
    .sort((a, b) => visitedTimestamp(b.lastVisitedAt) - visitedTimestamp(a.lastVisitedAt))
    .slice(0, Math.max(0, limit));
}

function visitedTimestamp(value: string): number {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : Number.NEGATIVE_INFINITY;
}

export function restorableKnowledgeBinding(
  saved: KnowledgeSessionLink | undefined,
): {
  mode: 'pinned' | 'follow';
  notePath: string;
  projectId?: string;
  projectEntryPath?: string;
} | undefined {
  if (!saved?.notePath || (saved.bindingMode !== 'pinned' && saved.bindingMode !== 'follow')) {
    return undefined;
  }
  return {
    mode: saved.bindingMode,
    notePath: saved.notePath,
    ...(saved.projectId ? { projectId: saved.projectId } : {}),
    ...(saved.projectEntryPath ? { projectEntryPath: saved.projectEntryPath } : {}),
  };
}

export function recordApprovedOutput(
  links: KnowledgeSessionLink[],
  threadId: string,
  path: string,
  kind: KnowledgeSessionOutput['kind'] = 'note',
): KnowledgeSessionLink[] {
  const cleanThreadId = cleanIdentity(threadId, 200);
  const link = cleanThreadId ? links.find(item => item.threadId === cleanThreadId) : undefined;
  if (!link || link.bindingMode === 'none') return links;
  const cleanOutputPath = normalizeVaultPath(path);
  if (!cleanOutputPath) return links;
  const approvedAt = new Date().toISOString();
  return upsertKnowledgeSession(links, {
    ...link,
    outputs: [
      { path: cleanOutputPath, kind, approvedAt },
      ...link.outputs.filter(output => output.path !== cleanOutputPath),
    ].slice(0, MAX_LIST),
    lastVisitedAt: approvedAt,
  });
}

export function projectEntryProjectId(frontmatter: Record<string, unknown> | undefined): string | undefined {
  if (!frontmatter) return undefined;
  const entries = Object.entries(frontmatter);
  for (const key of ['t3_project', 'project_id', 'project']) {
    for (const [name, value] of entries) {
      if (name.trim().toLowerCase() !== key) continue;
      const projectId = cleanIdentity(value, 200);
      if (projectId) return projectId;
    }
  }
  return undefined;
}
