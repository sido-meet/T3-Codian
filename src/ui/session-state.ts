import { createContextController, type ContextController } from './context-controller';
import type { ContextMode } from '../context/context-pack';
import type { KnowledgeBindingMode } from '../sessions/knowledge-sessions';
import type { ContextUsageSnapshot, RuntimeRequestItem, TurnItemSummary } from '../t3/backend';
import type { CliThread, ModelSelection } from '../t3/cli';
import type { Message } from '../t3/transcript';
import { NEW_SESSION_KEY, sanitizeSessionSnapshot, type SessionSnapshot } from './session-snapshot';

export type NoteReference = { path: string };

interface StashedDraft {
  draft: string;
  notes: NoteReference[];
  anchoredRefs?: AnchoredContextRef[];
  thread?: CliThread;
}

export interface SessionTabState extends ContextController {
  id: string;
  badgeNumber: number;
  threadId?: string;
  thread?: CliThread;
  selection?: ModelSelection;
  extraOptions: Record<string, string | boolean>;
  draft: string;
  notes: NoteReference[];
  anchoredRefs: AnchoredContextRef[];
  includeCurrentNote: boolean;
  contextMode: ContextMode;
  contextOrigin: 'global-default' | 'restored' | 'manual';
  sessionOrigin: 'new' | 'restored' | 'existing';
  relationDepth: 1 | 2;
  excludedContextPaths: Set<string>;
  knowledgeBinding: {
    mode: KnowledgeBindingMode;
    notePath?: string;
    projectId?: string;
    projectEntryPath?: string;
  };
  messages: Message[];
  turnItems: TurnItemSummary[];
  runtimeRequests: RuntimeRequestItem[];
  contextUsage?: ContextUsageSnapshot;
  pendingRuntimeMode?: string;
  activeRunId?: string;
  uncertainCommandId?: string;
  uncertainDraft?: string;
  uncertainNotes?: NoteReference[];
  uncertainAnchoredRefs?: AnchoredContextRef[];
  threadError?: string;
  unread: boolean;
  checking: boolean;
  busy: boolean;
  interrupting?: boolean;
  interruptTimeout?: number;
  submitting: boolean;
  runStartedAt?: number;
  lastElapsedMs?: number;
  threadSub?: { unsubscribe: () => void };
  selectionExplicit: boolean;
  lastServerModelKey?: string;
  pendingFeedback: Map<string, string>;
  selectionRevision: number;
  stashedDrafts: Map<string, StashedDraft>;
  draftHint?: { key: string; title: string };
  restoredThreadId?: string;
  restoreNotice?: string;
}

export interface AnchoredContextRef {
  path: string;
  kind: 'section' | 'block';
  anchor: string;
}

export interface SessionState {
  tabs: SessionTabState[];
  activeTabId: string;
}

export interface SessionDefaults {
  includeNote?: boolean;
  selection?: ModelSelection;
}

type TabSeed = Pick<SessionTabState, 'id' | 'badgeNumber'> & Partial<Pick<SessionTabState,
  'threadId' | 'draft' | 'notes' | 'selection' | 'includeCurrentNote' | 'contextMode' | 'knowledgeBinding'
>>;

export function createSessionTab(input: TabSeed, defaults: SessionDefaults = {}): SessionTabState {
  const include = defaults.includeNote ?? false;
  return {
    ...input,
    selection: input.selection ?? defaults.selection,
    extraOptions: {},
    draft: input.draft ?? '',
    notes: input.notes?.slice() ?? [],
    anchoredRefs: [],
    includeCurrentNote: input.includeCurrentNote ?? (input.knowledgeBinding?.mode === 'pinned' || include),
    contextMode: input.contextMode ?? (include ? 'active' : 'explicit'),
    relationDepth: 1,
    excludedContextPaths: new Set(),
    knowledgeBinding: input.knowledgeBinding ?? { mode: 'none' },
    contextOrigin: 'global-default',
    sessionOrigin: input.threadId ? 'existing' : 'new',
    ...createContextController(),
    messages: [],
    turnItems: [],
    runtimeRequests: [],
    unread: false,
    checking: false,
    busy: false,
    submitting: false,
    selectionExplicit: false,
    pendingFeedback: new Map(),
    selectionRevision: 0,
    stashedDrafts: new Map(),
  };
}

export function activateSessionTab(state: SessionState, tabId: string, activeDraft: string): SessionState {
  if (tabId === state.activeTabId || !state.tabs.some(tab => tab.id === tabId)) return state;
  const previous = state.tabs.find(tab => tab.id === state.activeTabId);
  if (previous) previous.draft = activeDraft;
  return { tabs: state.tabs, activeTabId: tabId };
}

export function closeSessionTab(state: SessionState, tabId: string): SessionState {
  const index = state.tabs.findIndex(tab => tab.id === tabId);
  if (index < 0 || state.tabs.length <= 1) return state;
  const tabs = state.tabs.filter(tab => tab.id !== tabId);
  const activeTabId = state.activeTabId === tabId
    ? tabs[Math.min(index, tabs.length - 1)].id
    : state.activeTabId;
  return { tabs, activeTabId };
}

export function stashDraft(tab: SessionTabState, draft: StashedDraft, key = tab.threadId ?? NEW_SESSION_KEY): SessionTabState {
  tab.stashedDrafts.set(key, {
    draft: draft.draft,
    notes: draft.notes.slice(),
    anchoredRefs: draft.anchoredRefs?.slice(),
    thread: draft.thread,
  });
  return tab;
}

export function restoreDraft(tab: SessionTabState, key: string, swap = false): SessionTabState {
  const parked = tab.stashedDrafts.get(key);
  if (!parked) return tab;
  if (swap) stashDraft(tab, tab, key);
  else tab.stashedDrafts.delete(key);
  tab.draft = parked.draft;
  tab.notes = parked.notes;
  tab.anchoredRefs = parked.anchoredRefs ?? [];
  if (!swap && tab.draftHint?.key === key) tab.draftHint = undefined;
  return tab;
}

/** The view releases the live subscription before changing a tab's thread identity. */
export function resetSessionThread(tab: SessionTabState, keepStashes = false): void {
  tab.selectionRevision++;
  tab.thread = undefined;
  tab.threadId = undefined;
  tab.restoredThreadId = undefined;
  tab.restoreNotice = undefined;
  tab.sessionOrigin = 'new';
  tab.messages = [];
  tab.turnItems = [];
  tab.runtimeRequests = [];
  tab.contextUsage = undefined;
  tab.pendingRuntimeMode = undefined;
  tab.activeRunId = undefined;
  tab.interrupting = false;
  tab.uncertainCommandId = undefined;
  tab.uncertainDraft = undefined;
  tab.uncertainNotes = undefined;
  tab.uncertainAnchoredRefs = undefined;
  tab.threadError = undefined;
  tab.extraOptions = {};
  tab.selectionExplicit = false;
  tab.lastServerModelKey = undefined;
  tab.pendingFeedback.clear();
  tab.unread = false;
  tab.checking = false;
  tab.busy = false;
  tab.submitting = false;
  tab.runStartedAt = undefined;
  tab.lastElapsedMs = undefined;
  if (!keepStashes) {
    tab.draftHint = undefined;
    tab.stashedDrafts.clear();
  }
}

export function changeSessionThread(tab: SessionTabState, thread?: CliThread, keepDraft = false): void {
  const previousKey = tab.threadId ?? NEW_SESSION_KEY;
  const nextKey = thread?.threadId ?? NEW_SESSION_KEY;
  if (previousKey !== nextKey) {
    if (tab.draft.trim() || tab.notes.length || tab.anchoredRefs.length) {
      stashDraft(tab, tab, previousKey);
      if (!keepDraft || !tab.stashedDrafts.has(nextKey)) {
        const title = tab.threadId ? tab.thread?.title ?? '上一个会话' : '新会话';
        tab.draftHint = { key: previousKey, title };
      }
    }
    if (!keepDraft) {
      tab.draft = '';
      tab.notes = [];
      tab.anchoredRefs = [];
      restoreDraft(tab, nextKey);
    }
  }
  resetSessionThread(tab, true);
  tab.thread = thread;
  tab.threadId = thread?.threadId;
  tab.sessionOrigin = thread ? 'existing' : 'new';
  tab.knowledgeBinding = { mode: 'none' };
  tab.ignoredSelection = undefined;
  tab.contextPack = undefined;
}

export function buildSessionSnapshot(input: SessionState & {
  key: string;
  updatedAt: number;
  activeDraft?: string;
}): SessionSnapshot | undefined {
  const activeIndex = input.tabs.findIndex(tab => tab.id === input.activeTabId);
  // One allowlist handles both saved data and live references, including nested parked drafts.
  const tabs = input.tabs.map(tab => ({
    threadId: tab.threadId,
    draft: tab.id === input.activeTabId ? input.activeDraft ?? tab.draft : tab.draft,
    notePaths: tab.notes.map(note => note.path),
    stashedDrafts: Object.fromEntries(tab.stashedDrafts),
    excludedContextPaths: [...tab.excludedContextPaths],
    anchoredRefs: tab.anchoredRefs,
    includeCurrentNote: tab.includeCurrentNote,
    contextMode: tab.contextMode,
    relationDepth: tab.relationDepth,
    knowledgeBinding: tab.knowledgeBinding.mode === 'none' ? undefined : tab.knowledgeBinding,
    selection: tab.selection,
    extraOptions: tab.extraOptions,
    selectionExplicit: tab.selectionExplicit,
  }));
  return sanitizeSessionSnapshot({ version: 1, activeIndex, tabs, updatedAt: input.updatedAt }, input.key, {
    maxDraftChars: Infinity,
  });
}

export function restoreSession(
  snapshot: SessionSnapshot,
  resolveNote: (path: string) => NoteReference,
  defaults?: SessionDefaults,
): SessionState {
  const tabs = snapshot.tabs.map((saved, index) => {
    const tab = createSessionTab({
      id: 'tab-' + (index + 1),
      badgeNumber: index + 1,
      threadId: saved.threadId,
      draft: saved.draft,
      notes: saved.notePaths.map(resolveNote),
      includeCurrentNote: saved.includeCurrentNote,
      contextMode: saved.contextMode,
      knowledgeBinding: saved.knowledgeBinding,
      selection: saved.selection,
    }, defaults);
    tab.contextOrigin = 'restored';
    tab.sessionOrigin = saved.threadId ? 'restored' : 'new';
    tab.restoredThreadId = saved.threadId;
    tab.relationDepth = saved.relationDepth ?? 1;
    tab.excludedContextPaths = new Set(saved.excludedContextPaths);
    tab.anchoredRefs = saved.anchoredRefs ?? [];
    for (const [key, parked] of Object.entries(saved.stashedDrafts ?? {})) {
      stashDraft(tab, { ...parked, notes: parked.notes.map(note => resolveNote(note.path)) }, key);
    }
    if (saved.selection) {
      tab.extraOptions = { ...saved.extraOptions };
      tab.selectionExplicit = Boolean(saved.selectionExplicit);
    }
    return tab;
  });
  return { tabs, activeTabId: tabs[snapshot.activeIndex].id };
}
