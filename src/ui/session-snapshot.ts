import type { ModelSelection } from '../t3/cli';
import { isContextMode, normalizeVaultPath, type ContextMode } from '../context/context-pack';

export const NEW_SESSION_KEY = '__new__';
export const SESSION_SNAPSHOT_VERSION = 1 as const;
export const MAX_SNAPSHOT_TABS = 8;
export const MAX_SNAPSHOT_DRAFT_CHARS = 200_000;
export const MAX_SNAPSHOT_NOTE_PATHS = 20;
export const MAX_SNAPSHOT_PROFILES = 5;

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:/@-]*$/;
const OPTION_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]*=[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const EXTRA_VALUE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const MAX_ID_CHARS = 200;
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
  excludedContextPaths?: string[];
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
  draftHint?: PersistedDraftHint;
  stashedDrafts?: Record<string, PersistedStashedDraft>;
}

export interface PersistedDraftHint {
  key: string;
  title: string;
}

export interface PersistedStashedDraft {
  draft: string;
  notes: Array<{ path: string }>;
  anchoredRefs?: Array<{ path: string; kind: 'section' | 'block'; anchor: string }>;
  includeCurrentNote?: boolean;
  contextMode?: ContextMode;
  relationDepth?: 1 | 2;
  excludedContextPaths?: string[];
  knowledgeBinding?: PersistedTabSnapshot['knowledgeBinding'];
  contextOrigin?: 'global-default' | 'restored' | 'manual';
}

export interface SessionSnapshot {
  version: typeof SESSION_SNAPSHOT_VERSION;
  key: string;
  updatedAt: number;
  activeIndex: number;
  tabs: PersistedTabSnapshot[];
}

/** Stable storage key isolating snapshots per Vault. */
export function buildProjectStorageKey(input: { vaultPath: string; projectPath?: string; projectId?: string }): string {
  const vault = input.vaultPath.trim();
  const project = input.projectId?.trim() || input.projectPath?.trim() || '__vault__';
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
    const path = normalizeVaultPath(entry);
    if (!path || paths.includes(path)) continue;
    paths.push(path);
  }
  return paths;
}

function sanitizeBoundedIdentity(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim();
  if (!value || Array.from(value).length > MAX_ID_CHARS
    || [...value].some(ch => ch.charCodeAt(0) < 0x20)) return undefined;
  return value;
}

function sanitizeAnchoredRefs(raw: unknown): PersistedTabSnapshot['anchoredRefs'] {
  if (!Array.isArray(raw)) return undefined;
  const rows: NonNullable<PersistedTabSnapshot['anchoredRefs']> = [];
  for (const entry of raw) {
    if (rows.length >= MAX_SNAPSHOT_NOTE_PATHS) break;
    if (!isRecord(entry) || typeof entry.path !== 'string' || typeof entry.anchor !== 'string') continue;
    const path = normalizeVaultPath(entry.path);
    const anchor = entry.anchor.trim();
    const hasControlChar = [...entry.anchor].some(ch => ch.charCodeAt(0) < 0x20);
    if (!path || !anchor || Array.from(anchor).length > 240 || hasControlChar) continue;
    if (entry.kind !== 'section' && entry.kind !== 'block') continue;
    if (rows.some(row => row.path === path && row.kind === entry.kind && row.anchor === anchor)) continue;
    rows.push({ path, kind: entry.kind, anchor });
  }
  return rows.length > 0 ? rows : undefined;
}

function sanitizeDraft(value: unknown, limit: number): string {
  if (typeof value !== 'string') return '';
  if (!Number.isFinite(limit) || value.length <= limit) return value;
  return Array.from(value).slice(0, Math.max(0, limit)).join('');
}

function sanitizeHintTitle(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const title = raw.trim();
  if (!title || Array.from(title).length > 240) return undefined;
  if ([...title].some(ch => {
    const code = ch.charCodeAt(0);
    return code < 0x20 || (code >= 0x7f && code <= 0x9f);
  })) return undefined;
  return title;
}

function sanitizeKnowledgeBinding(raw: unknown): PersistedTabSnapshot['knowledgeBinding'] {
  if (!isRecord(raw)) return undefined;
  const bindingMode = raw.mode;
  const bindingNotePath = normalizeVaultPath(raw.notePath);
  const bindingProjectEntryPath = normalizeVaultPath(raw.projectEntryPath);
  if (bindingMode !== 'pinned' && bindingMode !== 'follow' && bindingMode !== 'none') return undefined;
  const projectId = sanitizeBoundedIdentity(raw.projectId);
  return {
    mode: bindingMode,
    ...(bindingNotePath ? { notePath: bindingNotePath } : {}),
    ...(projectId ? { projectId } : {}),
    ...(bindingProjectEntryPath ? { projectEntryPath: bindingProjectEntryPath } : {}),
  };
}

function sanitizeStashedDrafts(
  rawStashes: unknown,
  maxDraftChars: number,
): Record<string, PersistedStashedDraft> {
  if (!isRecord(rawStashes)) return {};
  const entries: Array<[string, PersistedStashedDraft]> = [];
  for (const [key, value] of Object.entries(rawStashes)) {
    if (!isRecord(value) || FORBIDDEN_KEYS.has(key) || (key !== NEW_SESSION_KEY && !ID_PATTERN.test(key))) continue;
    const rawNotes: unknown = value.notes;
    const notes = sanitizeNotePaths(Array.isArray(rawNotes)
      ? (rawNotes as unknown[]).map(note => isRecord(note) && typeof note.path === 'string' ? note.path : note)
      : rawNotes);
    const refs = sanitizeAnchoredRefs(value.anchoredRefs);
    const includeCurrentNote = typeof value.includeCurrentNote === 'boolean'
      ? value.includeCurrentNote
      : undefined;
    const contextMode = isContextMode(value.contextMode) ? value.contextMode : undefined;
    const relationDepth = value.relationDepth === 1 || value.relationDepth === 2 ? value.relationDepth : undefined;
    const excludedContextPaths = sanitizeNotePaths(value.excludedContextPaths);
    const knowledgeBinding = sanitizeKnowledgeBinding(value.knowledgeBinding);
    const contextOrigin = value.contextOrigin === 'global-default'
      || value.contextOrigin === 'restored'
      || value.contextOrigin === 'manual'
      ? value.contextOrigin
      : undefined;
    entries.push([key, {
      draft: sanitizeDraft(value.draft, maxDraftChars),
      notes: notes.map(path => ({ path })),
      ...(refs ? { anchoredRefs: refs } : {}),
      ...(includeCurrentNote !== undefined ? { includeCurrentNote } : {}),
      ...(contextMode ? { contextMode } : {}),
      ...(relationDepth ? { relationDepth } : {}),
      ...(excludedContextPaths.length > 0 ? { excludedContextPaths } : {}),
      ...(knowledgeBinding ? { knowledgeBinding } : {}),
      ...(contextOrigin ? { contextOrigin } : {}),
    }]);
  }
  // Object and Map insertion order both track recency when a parked draft is re-stashed.
  const stashedDrafts: Record<string, PersistedStashedDraft> = {};
  for (const [key, draft] of entries.slice(-MAX_SNAPSHOT_TABS)) stashedDrafts[key] = draft;
  return stashedDrafts;
}

function sanitizeDraftHint(
  raw: unknown,
  stashedDrafts: Record<string, PersistedStashedDraft>,
): PersistedDraftHint | undefined {
  if (!isRecord(raw)) return undefined;
  const key = typeof raw.key === 'string' ? raw.key : '';
  const title = sanitizeHintTitle(raw.title);
  if (!title || !key || (key !== NEW_SESSION_KEY && !ID_PATTERN.test(key))
    || !Object.hasOwn(stashedDrafts, key)) return undefined;
  return { key, title };
}

function sanitizeTab(raw: unknown, maxDraftChars: number): PersistedTabSnapshot | undefined {
  if (!isRecord(raw)) return undefined;
  const threadId = cleanString(raw.threadId, ID_PATTERN);
  const draft = sanitizeDraft(raw.draft, maxDraftChars);
  const selection = sanitizeSelection(raw.selection);
  const extraOptions = sanitizeExtraOptions(raw.extraOptions);
  const excludedContextPaths = sanitizeNotePaths(raw.excludedContextPaths);
  const contextMode = isContextMode(raw.contextMode) ? raw.contextMode : undefined;
  const includeCurrentNote = typeof raw.includeCurrentNote === 'boolean'
    ? raw.includeCurrentNote
    : contextMode ? contextMode === 'active' || contextMode === 'related' : undefined;
  const anchoredRefs = sanitizeAnchoredRefs(raw.anchoredRefs);
  const stashedDrafts = sanitizeStashedDrafts(raw.stashedDrafts, maxDraftChars);
  const draftHint = sanitizeDraftHint(raw.draftHint, stashedDrafts);
  const knowledgeBinding = sanitizeKnowledgeBinding(raw.knowledgeBinding);
  const tab: PersistedTabSnapshot = {
    ...(threadId ? { threadId } : {}),
    draft,
    notePaths: sanitizeNotePaths(raw.notePaths),
    ...(excludedContextPaths.length > 0 ? { excludedContextPaths } : {}),
    ...(anchoredRefs ? { anchoredRefs } : {}),
    ...(Object.keys(stashedDrafts).length > 0 ? { stashedDrafts } : {}),
    ...(draftHint ? { draftHint } : {}),
    ...(includeCurrentNote !== undefined ? { includeCurrentNote } : {}),
    ...(contextMode ? { contextMode } : {}),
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
  const requestedIndex = typeof raw.activeIndex === 'number' && Number.isFinite(raw.activeIndex)
    ? Math.floor(raw.activeIndex)
    : 0;
  const activeEntry = requestedIndex >= 0 && requestedIndex < raw.tabs.length
    ? sanitizeTab(raw.tabs[requestedIndex], maxDraftChars)
    : undefined;
  let activeFound = false;
  let activeIndex = 0;
  for (let rawIndex = 0; rawIndex < raw.tabs.length; rawIndex++) {
    if (tabs.length >= MAX_SNAPSHOT_TABS) break;
    const tab = sanitizeTab(raw.tabs[rawIndex], maxDraftChars);
    if (!tab) continue;
    if (rawIndex === requestedIndex) {
      activeFound = true;
      activeIndex = tabs.length;
    }
    tabs.push(tab);
  }
  if (!activeFound && activeEntry && tabs.length > 0) {
    tabs[tabs.length - 1] = activeEntry;
    activeIndex = tabs.length - 1;
  }
  if (tabs.length === 0) return undefined;
  if (!activeFound && !activeEntry) {
    activeIndex = Math.min(tabs.length - 1, Math.max(0, requestedIndex));
  }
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
export function sanitizeSnapshotMap(raw: unknown, limits?: SnapshotLimits): Record<string, SessionSnapshot> {
  if (!isRecord(raw)) return {};
  const byKey = new Map<string, SessionSnapshot>();
  for (const [key, value] of Object.entries(raw)) {
    const normalizedKey = key.trim();
    if (!normalizedKey || FORBIDDEN_KEYS.has(normalizedKey)) continue;
    const snapshot = sanitizeSessionSnapshot(value, normalizedKey, limits);
    if (!snapshot) continue;
    const existing = byKey.get(snapshot.key);
    if (!existing || snapshot.updatedAt >= existing.updatedAt) byKey.set(snapshot.key, snapshot);
  }
  const entries = [...byKey.values()];
  entries.sort((a, b) => b.updatedAt - a.updatedAt);
  const result: Record<string, SessionSnapshot> = {};
  for (const snapshot of entries.slice(0, MAX_SNAPSHOT_PROFILES)) {
    result[snapshot.key] = snapshot;
  }
  return result;
}
