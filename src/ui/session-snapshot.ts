import type { ModelSelection } from '../t3/cli';
import type { ContextMode } from '../context/context-pack';

export const SESSION_SNAPSHOT_VERSION = 1 as const;
export const MAX_SNAPSHOT_TABS = 8;
export const MAX_SNAPSHOT_DRAFT_CHARS = 200_000;
export const MAX_SNAPSHOT_NOTE_PATHS = 20;
export const MAX_SNAPSHOT_PROFILES = 5;

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/;
const OPTION_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]*=[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const EXTRA_VALUE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const MAX_NOTE_PATH_CHARS = 500;
const MAX_EXTRA_OPTIONS = 10;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface SnapshotLimits {
  /** Maximum draft length retained when sanitizing; pass `Infinity` on the save path to avoid truncating user drafts. */
  maxDraftChars?: number;
}

export interface PersistedTabSnapshot {
  threadId?: string;
  draft: string;
  notePaths: string[];
  anchoredRefs?: Array<{
    path: string;
    kind: 'section' | 'block';
    anchor: string;
  }>;
  includeCurrentNote?: boolean;
  contextMode?: ContextMode;
  relationDepth?: 1 | 2;
  knowledgeBinding?: {
    mode: 'pinned' | 'follow' | 'none';
    notePath?: string;
    projectId?: string;
    projectEntryPath?: string;
  };
  selection?: ModelSelection;
  extraOptions?: Record<string, string | boolean>;
  selectionExplicit?: boolean;
}

export interface SessionSnapshot {
  version: typeof SESSION_SNAPSHOT_VERSION;
  key: string;
  updatedAt: number;
  activeIndex: number;
  tabs: PersistedTabSnapshot[];
}

/** Stable storage key isolating snapshots per Vault and T3 project. */
export function buildProjectStorageKey(input: { vaultPath: string; projectPath: string; projectId: string }): string {
  const vault = input.vaultPath.trim();
  const project = input.projectId.trim() || input.projectPath.trim() || '__vault__';
  return `${vault}::${project}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanString(value: unknown, pattern: RegExp): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return pattern.test(trimmed) ? trimmed : undefined;
}

function sanitizeSelection(raw: unknown): ModelSelection | undefined {
  if (!isRecord(raw)) return undefined;
  const provider = cleanString(raw.provider, NAME_PATTERN);
  const model = cleanString(raw.model, NAME_PATTERN);
  if (!provider || !model) return undefined;
  const option = cleanString(raw.option, OPTION_PATTERN);
  return { provider, model, ...(option ? { option } : {}) };
}

function sanitizeExtraOptions(raw: unknown): Record<string, string | boolean> | undefined {
  if (!isRecord(raw)) return undefined;
  const result: Record<string, string | boolean> = {};
  let count = 0;
  for (const [id, value] of Object.entries(raw)) {
    if (count >= MAX_EXTRA_OPTIONS) break;
    if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id)) continue;
    if (typeof value === 'boolean' || (typeof value === 'string' && EXTRA_VALUE_PATTERN.test(value))) {
      result[id] = value;
      count++;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function sanitizeNotePaths(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const paths: string[] = [];
  for (const entry of raw) {
    if (paths.length >= MAX_SNAPSHOT_NOTE_PATHS) break;
    if (typeof entry !== 'string') continue;
    const path = entry.trim();
    const hasControlChar = [...path].some(ch => ch.charCodeAt(0) < 0x20);
    if (!path || path.length > MAX_NOTE_PATH_CHARS || hasControlChar || paths.includes(path)) continue;
    paths.push(path);
  }
  return paths;
}

function sanitizeAnchoredRefs(raw: unknown): PersistedTabSnapshot['anchoredRefs'] {
  if (!Array.isArray(raw)) return undefined;
  const rows: NonNullable<PersistedTabSnapshot['anchoredRefs']> = [];
  for (const entry of raw) {
    if (rows.length >= MAX_SNAPSHOT_NOTE_PATHS) break;
    if (!isRecord(entry) || typeof entry.path !== 'string' || typeof entry.anchor !== 'string') continue;
    const path = entry.path.trim();
    const anchor = entry.anchor.trim();
    if (!path || !anchor || path.length > MAX_NOTE_PATH_CHARS || anchor.length > 240) continue;
    if (entry.kind !== 'section' && entry.kind !== 'block') continue;
    if (rows.some(row => row.path === path && row.kind === entry.kind && row.anchor === anchor)) continue;
    rows.push({ path, kind: entry.kind, anchor });
  }
  return rows.length > 0 ? rows : undefined;
}

function sanitizeTab(raw: unknown, maxDraftChars: number): PersistedTabSnapshot | undefined {
  if (!isRecord(raw)) return undefined;
  const threadId = cleanString(raw.threadId, ID_PATTERN);
  const draft = typeof raw.draft === 'string'
    ? (Number.isFinite(maxDraftChars) ? raw.draft.slice(0, Math.max(0, maxDraftChars)) : raw.draft)
    : '';
  const selection = sanitizeSelection(raw.selection);
  const extraOptions = sanitizeExtraOptions(raw.extraOptions);
  const bindingRaw = isRecord(raw.knowledgeBinding) ? raw.knowledgeBinding : undefined;
  const bindingMode = bindingRaw?.mode;
  const anchoredRefs = sanitizeAnchoredRefs(raw.anchoredRefs);
  const knowledgeBinding: PersistedTabSnapshot['knowledgeBinding'] = bindingRaw
    && (bindingMode === 'pinned' || bindingMode === 'follow' || bindingMode === 'none')
    ? {
        mode: bindingMode,
        ...(typeof bindingRaw.notePath === 'string' && bindingRaw.notePath.length <= MAX_NOTE_PATH_CHARS
          ? { notePath: bindingRaw.notePath } : {}),
        ...(typeof bindingRaw.projectId === 'string' ? { projectId: bindingRaw.projectId.slice(0, 200) } : {}),
        ...(typeof bindingRaw.projectEntryPath === 'string' && bindingRaw.projectEntryPath.length <= MAX_NOTE_PATH_CHARS
          ? { projectEntryPath: bindingRaw.projectEntryPath } : {}),
      }
    : undefined;
  const tab: PersistedTabSnapshot = {
    ...(threadId ? { threadId } : {}),
    draft,
    notePaths: sanitizeNotePaths(raw.notePaths),
    ...(anchoredRefs ? { anchoredRefs } : {}),
    ...(typeof raw.includeCurrentNote === 'boolean' ? { includeCurrentNote: raw.includeCurrentNote } : {}),
    ...(raw.contextMode === 'explicit' || raw.contextMode === 'active' || raw.contextMode === 'related' || raw.contextMode === 'agentic'
      ? { contextMode: raw.contextMode } : {}),
    ...(raw.relationDepth === 1 || raw.relationDepth === 2 ? { relationDepth: raw.relationDepth } : {}),
    ...(knowledgeBinding ? { knowledgeBinding } : {}),
    ...(selection ? { selection } : {}),
    ...(extraOptions ? { extraOptions } : {}),
    ...(raw.selectionExplicit === true ? { selectionExplicit: true } : {}),
  };
  return tab;
}

/** Validates untrusted persisted data and copies only whitelisted, size-capped fields. */
export function sanitizeSessionSnapshot(
  raw: unknown,
  keyOverride?: string,
  limits?: SnapshotLimits,
): SessionSnapshot | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw.version !== SESSION_SNAPSHOT_VERSION) return undefined;
  if (!Array.isArray(raw.tabs)) return undefined;
  const key = typeof keyOverride === 'string' && keyOverride.trim()
    ? keyOverride.trim()
    : typeof raw.key === 'string' ? raw.key.trim() : '';
  if (!key || FORBIDDEN_KEYS.has(key)) return undefined;
  const maxDraftChars = limits?.maxDraftChars ?? MAX_SNAPSHOT_DRAFT_CHARS;
  const tabs: PersistedTabSnapshot[] = [];
  for (const entry of raw.tabs) {
    if (tabs.length >= MAX_SNAPSHOT_TABS) break;
    const tab = sanitizeTab(entry, maxDraftChars);
    if (tab) tabs.push(tab);
  }
  if (tabs.length === 0) return undefined;
  const requestedIndex = typeof raw.activeIndex === 'number' && Number.isFinite(raw.activeIndex)
    ? Math.floor(raw.activeIndex)
    : 0;
  const activeIndex = Math.min(tabs.length - 1, Math.max(0, requestedIndex));
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0
    ? raw.updatedAt
    : 0;
  return {
    version: SESSION_SNAPSHOT_VERSION,
    key,
    updatedAt,
    activeIndex,
    tabs,
  };
}

/** Sanitizes the persisted per-project snapshot map, retaining the most recently updated profiles. */
export function sanitizeSnapshotMap(raw: unknown): Record<string, SessionSnapshot> {
  if (!isRecord(raw)) return {};
  const entries: SessionSnapshot[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const snapshot = sanitizeSessionSnapshot(value, key);
    if (snapshot) entries.push(snapshot);
  }
  entries.sort((a, b) => b.updatedAt - a.updatedAt);
  const result: Record<string, SessionSnapshot> = {};
  for (const snapshot of entries.slice(0, MAX_SNAPSHOT_PROFILES)) {
    result[snapshot.key] = snapshot;
  }
  return result;
}
