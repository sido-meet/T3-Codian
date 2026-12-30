import { updateUsageGauge } from './usage-gauge';
import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { Component, FileSystemAdapter, ItemView, MarkdownView, Menu, Notice, setIcon } from 'obsidian';
import type { Editor, TFile, WorkspaceLeaf } from 'obsidian';
import type ObsidianT3CodePlugin from '../main';
import {
  CONTEXT_BUDGET_CHARS,
  buildContextPack,
  estimateTokens,
  parseContextEnvelope,
  serializeContextPack,
  type ContextItem,
  type ContextMode,
  type ContextPack,
  type ContextSource,
} from '../context/context-pack';
import {
  getRelatedNotes,
  relatedContextSources,
  searchVaultMentions,
  searchVaultMentionsSync,
  type MentionMatch,
} from '../context/obsidian-index';
import { applyPreparedEdit, prepareEditProposal } from '../editing/apply';
import { parseEditProposals, type NoteEditProposal, type PreparedEditProposal } from '../editing/proposals';
import { EditReviewModal } from './edit-review-modal';
import { confirmWithModal } from './confirm-modal';
import { KNOWLEDGE_WORK_SKILLS, knowledgeSkill } from '../skills/knowledge-work';
import { installBundledKnowledgeSkills, installedBundledKnowledgeSkillIds } from '../skills/install';
import {
  projectEntryProjectId,
  restorableKnowledgeBinding,
  sessionsForKnowledgePath,
  shortKnowledgeTag,
  type KnowledgeBindingMode,
} from '../sessions/knowledge-sessions';
import { configuredModels } from '../settings';
import { redactSensitiveText } from '../t3/auth';
import {
  DISCONNECTED_RPC_CAPABILITIES,
  type BackendModelSelection,
  type ContextUsageSnapshot,
  type RuntimeRequestItem,
  type ThreadDetail,
  type TurnItemSummary,
} from '../t3/backend';
import { T3BackendManager } from '../t3/backend-manager';
import { LifecycleSupersededError } from '../t3/lifecycle';
import { resolveAccessibleWorkspacePath } from '../t3/workspace';
import type { CliThread, ModelSelection } from '../t3/cli';
import { isLoopbackOrigin, isRemoteServerUrl } from '../t3/remote';
import { UncertainWriteError } from '../t3/rpc-backend';
import type { T3StoreState } from '../t3/store';
import type { Message } from '../t3/transcript';
import { collectHistoryReplies, filterHistoryReplies, type HistoryReplyItem } from './history-replies';
import { PLUGIN_ICON_ID, registerPluginIcon, renderAgentIcon } from './icons';
import { renderSafeMarkdown, sanitizeMarkdownForInsertion } from './markdown';
import { buildProjectStorageKey, sanitizeSessionSnapshot, type PersistedTabSnapshot } from './session-snapshot';
import {
  ACTIVE_THREAD_STATUSES,
  buildModelCatalog,
  buildModelCatalogFromProviders,
  filterThreads,
  formatAgentLabel,
  formatContextUsage,
  formatElapsedMs,
  formatModelTrigger,
  formatQuotaSummary,
  formatRelativeTime,
  groupThreads,
  resolveLayoutMode,
  resolveStatusBanner,
  resolveTabBadgeStatus,
  shortenWorkspacePath,
  starterPrompts,
  truncateMiddleText,
  type ModelCatalogItem,
  type ComposerActivity,
  type SessionGroupMode,
} from './sidebar-model';

export const VIEW_TYPE_OBSIDIAN_T3_CODE = 'obsidian-t3-code-chat-view';

const MIN_WIDE_SIDEBAR_WIDTH = 180;
const MIN_CHAT_COL_WIDTH = 320;
const RESIZER_WIDTH = 5;
const RESIZE_KEY_STEP = 16;
const NEW_SESSION_KEY = '__new__';
const SNAPSHOT_DEBOUNCE_MS = 350;
const HISTORY_REPLY_THREAD_LIMIT = 8;
const HISTORY_REPLY_READ_TIMEOUT_MS = 2500;
const STARTUP_READY_TIMEOUT_MS = 4000;
const TEXTAREA_MIN_HEIGHT = 44;
const TEXTAREA_MAX_HEIGHT = 180;
const CONTEXT_MODES: ReadonlyArray<{ id: ContextMode; label: string; description: string }> = [
  { id: 'explicit', label: '显式', description: '只发送明确挂载的笔记与选区，不自动扩展。' },
  { id: 'active', label: '当前', description: '引用当前文件路径，有选区时附带选中文字。' },
  { id: 'related', label: '关系 1 跳', description: '从当前笔记按链接、标签和 Properties 扩展 1 跳。' },
  { id: 'agentic', label: '按需', description: '不自动注入关系候选；原生工具桥尚未接入，Agent 只使用本轮 Context Pack。' },
];
const MAX_RELATED_CONTEXT = 8;

const mentionReasons = new Map(Object.entries({
  recent: '最近访问', 'exact-name': '名称完全匹配', name: '名称', path: '路径', alias: '别名',
  tag: '标签', heading: '标题', property: '属性', body: '正文', section: '标题', block: '块',
  backlink: '反向链接', link: '出链',
}));

const APPROVAL_RISK_LABELS: Record<NonNullable<RuntimeRequestItem['risk']>, string> = {
  low: '低风险',
  medium: '中风险',
  high: '高风险',
};

const APPROVAL_OPERATION_NOTES: Record<NonNullable<RuntimeRequestItem['operation']>, string> = {
  read: '读取工作区内容',
  write: '修改或删除工作区文件',
  network: '访问网络或传输数据',
  execute: '执行命令或脚本',
  other: '执行运行时操作',
};

function approvalRiskLabel(risk: RuntimeRequestItem['risk']): string {
  return risk ? APPROVAL_RISK_LABELS[risk] : '待评估风险';
}

function approvalRiskNote(operation: RuntimeRequestItem['operation']): string {
  return operation ? APPROVAL_OPERATION_NOTES[operation] : '执行运行时操作';
}

function approvalRiskDescriptionId(requestId: string): string {
  const safeId = requestId.replace(/[^a-zA-Z0-9_-]/g, '-');
  return `t3c-approval-risk-${safeId || 'request'}`;
}

function mentionReason(reason: string): string {
  const [key, ...values] = reason.split(':');
  const label = mentionReasons.get(key);
  return label ? label + (values.length ? '：' + values.join(':') : '') : reason;
}
function promptTitle(prompt: string): string {
  const firstLine = prompt.split(/\r?\n/).find(line => line.trim())?.trim() ?? '';
  return Array.from(firstLine.replace(/\s+/g, ' ')).slice(0, 80).join('') || '新会话';
}

function isPlainNavigationKey(event: KeyboardEvent): boolean {
  return !event.defaultPrevented && !event.isComposing && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
}

function tabNavigationIndex(event: KeyboardEvent, index: number, count: number, axis: 'horizontal' | 'vertical'): number | undefined {
  if (!isPlainNavigationKey(event)) return;
  if (index < 0 || index >= count) return;
  let target: number;
  if (event.key === 'Home') target = 0;
  else if (event.key === 'End') target = count - 1;
  else if (event.key === (axis === 'horizontal' ? 'ArrowRight' : 'ArrowDown')) target = (index + 1) % count;
  else if (event.key === (axis === 'horizontal' ? 'ArrowLeft' : 'ArrowUp')) target = (index + count - 1) % count;
  else return;
  event.preventDefault();
  event.stopPropagation();
  return target;
}

function isMarkdownFile(file: unknown): file is TFile {
  if (!file || typeof file !== 'object') return false;
  const candidate = file as { extension?: unknown; path?: unknown };
  return candidate.extension === 'md'
    || (typeof candidate.path === 'string' && /\.md$/i.test(candidate.path));
}

// Missing files keep a path for removal and recovery. Only Vault lookups yield readable files.
type NoteReference = Pick<TFile, 'path'>;

interface StashedDraft {
  draft: string;
  notes: NoteReference[];
  anchoredRefs?: AnchoredContextRef[];
  thread?: CliThread;
}

interface ReplyTarget {
  view: MarkdownView;
  editor: Editor;
  path: string;
}

interface RuntimeModeMeta {
  id: string;
  label: string;
  shortLabel: string;
  icon: string;
  description: string;
}

const RUNTIME_MODES: readonly RuntimeModeMeta[] = [
  { id: 'approval-required', label: '需要审批', shortLabel: '需审批', icon: 'lock', description: '执行命令与改动笔记前逐项确认（Vault 推荐）。' },
  { id: 'auto-accept-edits', label: '自动接受编辑', shortLabel: '自动编辑', icon: 'pen-line', description: '自动接受文件编辑，其他操作仍需审批。' },
  { id: 'auto', label: '自动', shortLabel: '自动', icon: 'shield-check', description: '由 Provider 按策略自动批准常规操作。' },
  { id: 'full-access', label: '完全访问', shortLabel: '完全访问', icon: 'shield-alert', description: '无需确认直接运行命令与写入文件。' },
];

interface SidebarTab {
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
  ignoredSelection?: string;
  contextMode: ContextMode;
  contextOrigin: 'global-default' | 'restored' | 'manual';
  sessionOrigin: 'new' | 'restored' | 'existing';
  relationDepth: 1 | 2;
  excludedContextPaths: Set<string>;
  contextPack?: ContextPack;
  contextBuildSeq: number;
  contextDirty: boolean;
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

interface AnchoredContextRef {
  path: string;
  kind: 'section' | 'block';
  anchor: string;
}

interface RowEntry {
  message: Message;
  element: HTMLElement;
  bodyEl?: HTMLElement;
  renderComponent?: Component;
  renderSeq: number;
  throttleTimer?: number;
  lastRenderAt: number;
  lastRenderedText?: string;
}

export type BackendManagerFactory = (plugin: ObsidianT3CodePlugin) => T3BackendManager;

export default class ObsidianT3CodeView extends ItemView {
  private readonly rows = new Map<string, RowEntry>();
  private tabs: SidebarTab[] = [];
  private activeTabId = '';
  private nextTabNumber = 1;
  private visible = false;
  private ready = false;
  private workspaceValidated = false;
  private actionError?: string;
  private backendRevision = 0;
  private cachedThreads: CliThread[] = [];
  private threadsLoaded = false;
  private historyQuery = '';
  private groupMode: SessionGroupMode = 'time';
  private wideSidebarWidth = 220;
  private browseProvider = '';
  private modelFilterQuery = '';
  private openPopover: 'history' | 'model' | 'usage' | 'perm' | 'capabilities' | 'skills' | 'tabs' | null = null;
  private contextModeMenuOpen = false;
  private installedSkillIds = new Set<string>();
  private skillInstallChecked = false;
  private capabilitiesSnapshotQuery = '';
  private wideSearchVisible = false;
  private lastTabBadgesSig?: string;
  private lastSessionListSig?: string;
  private lastModelIconSig?: string;
  private olderRequest?: symbol;
  private olderError?: string;
  private expandedTurnItems = new Set<string>();
  private mentionOpen = false;
  private pendingMentionAt?: number;
  private mentionStart = 0;
  private mentionQuery = '';
  private mentionItems: MentionMatch[] = [];
  private mentionSelectedIndex = 0;
  private mentionSearchSeq = 0;
  private contextRefreshTimer?: number;
  private contextRequestSeq = 0;

  private backendManager?: T3BackendManager;
  private storeUnsub?: () => void;
  private storeState: T3StoreState = {
    connectionPhase: 'idle',
    capabilities: { ...DISCONNECTED_RPC_CAPABILITIES },
    providers: [],
    remoteProjects: [],
    threads: [],
    activeThreadDetails: new Map(),
    pendingDispatches: new Map(),
  };

  private resizeObserver?: ResizeObserver;
  private elapsedTimer?: number;
  private snapshotTimer?: number;
  private lastSavedSnapshotSig?: string;
  private lastProjectStorageKey?: string;
  private resizeCleanup?: () => void;

  private rootEl!: HTMLElement;
  private resizerEl!: HTMLElement;
  private wideSidebarEl!: HTMLElement;
  private wideSearchWrapEl!: HTMLElement;
  private wideSearchInput!: HTMLInputElement;
  private wideProjectEl!: HTMLElement;
  private wideGroupBtn!: HTMLButtonElement;
  private wideListEl!: HTMLElement;
  private wideNewThreadBtn!: HTMLButtonElement;
  private newThreadBtn!: HTMLButtonElement;

  private welcomeEl!: HTMLElement;
  private startersEl!: HTMLElement;
  private messagesEl!: HTMLElement;
  private turnItemsEl!: HTMLElement;
  private approvalAreaEl!: HTMLElement;
  private runIndicatorEl!: HTMLElement;
  private navRailEl!: HTMLElement;
  private tabBadgesEl!: HTMLElement;
  private tabOverflowBtn!: HTMLButtonElement;
  private tabOverflowPopover!: HTMLElement;
  private historyBtn!: HTMLButtonElement;
  private historyPopover!: HTMLElement;
  private mentionPopoverEl!: HTMLElement;
  private historySearchInput!: HTMLInputElement;
  private historyGroupBtn!: HTMLButtonElement;
  private historyListEl!: HTMLElement;

  private bannerEl!: HTMLElement;
  private restoreNoticeEl!: HTMLElement;
  private draftHintEl!: HTMLElement;
  private draftHintTextEl!: HTMLElement;
  private draftHintReturnBtn!: HTMLButtonElement;
  private bannerTextEl!: HTMLElement;
  private bannerRetryBtn!: HTMLButtonElement;
  private bannerSettingsBtn!: HTMLButtonElement;
  private bannerLinkEl!: HTMLAnchorElement;
  private remoteProjectEl!: HTMLSelectElement;
  private remoteProjectErrorEl!: HTMLElement;
  private remoteProjectErrorTextEl!: HTMLElement;
  private remoteProjectRetryBtn!: HTMLButtonElement;
  private remoteProjectErrorId?: string;
  private remoteProjectErrorMessage?: string;
  private remoteProjectSelectionSeq = 0;
  private remoteProjectSwitching = false;
  private remoteProjectSwitchingId?: string;

  private replyPaletteEl!: HTMLElement;
  private replySearchEl!: HTMLInputElement;
  private replyListEl!: HTMLElement;
  private replyCountEl!: HTMLElement;
  private replyPreviewMetaEl!: HTMLElement;
  private replyPreviewBodyEl!: HTMLElement;
  private replyInsertBtn!: HTMLButtonElement;
  private replyCopyBtn!: HTMLButtonElement;
  private replyPaletteOpen = false;
  private replyItems: HistoryReplyItem[] = [];
  private replyFiltered: HistoryReplyItem[] = [];
  private replySelectedIndex = 0;
  private replyTarget?: ReplyTarget;
  private replyLoadSeq = 0;
  private replyPreviewSeq = 0;
  private pendingApprovalResponses = new Set<string>();
  private replyPreviewComp?: Component;

  private contextTrayEl!: HTMLElement;
  private contextInspectorEl!: HTMLElement;
  private contextWarning!: HTMLButtonElement;
  private draftEl!: HTMLTextAreaElement;
  private sendBtn!: HTMLButtonElement;
  private stopBtn!: HTMLButtonElement;
  private modelChipBtn!: HTMLButtonElement;
  private modelIconEl!: HTMLElement;
  private modelPrimaryEl!: HTMLElement;
  private modelSecondaryEl!: HTMLElement;
  private modelPopover!: HTMLElement;
  private usageChipBtn!: HTMLButtonElement;
  private usageArcEl!: HTMLCanvasElement;
  private noteIcon!: HTMLElement;
  private noteRow!: HTMLElement;
  private selectionRange!: HTMLButtonElement;
  private usagePopover!: HTMLElement;
  private usageSummary!: HTMLElement;
  private contextDetails!: HTMLDetailsElement;
  private usageOpener?: HTMLButtonElement;
  private permChipBtn!: HTMLButtonElement;
  private permIconEl!: HTMLElement;
  private permLabelEl!: HTMLElement;
  private permPopover!: HTMLElement;
  private capabilitiesBtn!: HTMLButtonElement;
  private capabilitiesPopover!: HTMLElement;
  private skillsBtn!: HTMLButtonElement;
  private skillsPopover!: HTMLElement;
  private noteFooterBtn!: HTMLButtonElement;
  private noteFooterLabelEl!: HTMLElement;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: ObsidianT3CodePlugin,
    private readonly createBackendManager?: BackendManagerFactory,
  ) {
    super(leaf);
  }

  getViewType(): string { return VIEW_TYPE_OBSIDIAN_T3_CODE; }
  getDisplayText(): string { return 'T3-Codian'; }
  getIcon(): string { return PLUGIN_ICON_ID; }

  private ensureManager(): T3BackendManager {
    if (!this.backendManager) {
      this.backendManager = this.createBackendManager?.(this.plugin) ?? new T3BackendManager({
        getSettings: () => this.plugin.settings,
      });
    }
    return this.backendManager;
  }

  private get activeTab(): SidebarTab {
    return this.tabs.find(tab => tab.id === this.activeTabId) ?? this.tabs[0];
  }

  private getModelGroups() {
    if (this.storeState.capabilities.supportsLiveCatalog && this.storeState.providers.length > 0) {
      return buildModelCatalogFromProviders(this.storeState.providers);
    }
    return buildModelCatalog(configuredModels(this.plugin.settings));
  }

  private createTab(seed?: {
    draft?: string;
    notes?: NoteReference[];
    selection?: ModelSelection;
    includeCurrentNote?: boolean;
    contextMode?: ContextMode;
    contextOrigin?: SidebarTab['contextOrigin'];
    sessionOrigin?: SidebarTab['sessionOrigin'];
    relationDepth?: 1 | 2;
    excludedContextPaths?: string[];
    knowledgeBinding?: SidebarTab['knowledgeBinding'];
  }): SidebarTab {
    const num = this.nextTabNumber++;
    const defaultSel = seed?.selection ?? configuredModels(this.plugin.settings)[0];
    return {
      id: `tab-${num}`,
      badgeNumber: num,
      selection: defaultSel,
      extraOptions: {},
      draft: seed?.draft ?? '',
      notes: seed?.notes ? [...seed.notes] : [],
      anchoredRefs: [],
      includeCurrentNote: seed?.includeCurrentNote ?? (seed?.knowledgeBinding?.mode === 'pinned' || this.plugin.settings.includeNote),
      contextMode: seed?.contextMode ?? (this.plugin.settings.includeNote ? 'active' : 'explicit'),
      contextOrigin: seed?.contextOrigin
        ?? (seed?.contextMode !== undefined || seed?.includeCurrentNote !== undefined ? 'restored' : 'global-default'),
      sessionOrigin: seed?.sessionOrigin ?? 'new',
      relationDepth: seed?.relationDepth ?? 1,
      excludedContextPaths: new Set(seed?.excludedContextPaths ?? []),
      contextBuildSeq: 0,
      contextDirty: true,
      knowledgeBinding: seed?.knowledgeBinding ?? { mode: 'none' },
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

  private abortTab(tab: SidebarTab): void {
    tab.threadSub?.unsubscribe();
    tab.threadSub = undefined;
  }

  private isStaleTab(tab: SidebarTab, rev: number, selectionRevision: number): boolean {
    return rev !== this.backendRevision
      || !this.visible
      || !this.tabs.includes(tab)
      || tab.selectionRevision !== selectionRevision;
  }

  async onOpen(): Promise<void> {
    this.visible = true;
    this.lastTabBadgesSig = undefined;
    this.lastSessionListSig = undefined;
    this.lastModelIconSig = undefined;
    const manager = this.ensureManager();
    this.storeState = manager.store.getSnapshot();
    this.storeUnsub?.();
    this.storeUnsub = manager.store.subscribe(state => this.handleStoreUpdate(state));

    const root = this.contentEl;
    this.rootEl = root;
    root.empty();
    root.addClass('obsidian-t3-code');
    let restored = false;
    if (this.tabs.length === 0) {
      restored = this.restoreTabsFromSnapshot();
      if (!restored) {
        const initial = this.createTab();
        this.tabs = [initial];
        this.activeTabId = initial.id;
      }
    }

    const chatCol = root.createDiv({ cls: 't3c-chat-col' });
    this.buildMessageArea(chatCol);
    this.buildComposerArea(chatCol);

    this.resizerEl = root.createDiv({
      cls: 't3c-resizer',
      attr: { role: 'separator', 'aria-orientation': 'vertical', 'aria-label': '调整会话栏宽度', tabindex: '0' },
    });
    this.buildWideSidebar(root);
    this.buildReplyPalette(root);
    this.bindGlobalEvents(root);
    this.setupResizeObserver(root);
    if (restored) this.resetForBackend(false);
    else this.backendChanged();
  }

  async onClose(): Promise<void> {
    this.closeMention(false);
    this.closeReplyPalette();
    const saving = this.flushSessionSnapshot();
    this.visible = false;
    this.backendRevision++;
    this.openPopover = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    this.stopResize();
    window.clearInterval(this.elapsedTimer);
    this.elapsedTimer = undefined;
    window.clearTimeout(this.contextRefreshTimer);
    this.contextRequestSeq++;
    this.storeUnsub?.();
    this.storeUnsub = undefined;
    for (const tab of this.tabs) this.abortTab(tab);
    for (const entry of this.rows.values()) this.disposeRow(entry);
    this.rows.clear();
    const disposing = this.backendManager?.dispose();
    await Promise.all([saving, disposing]);
  }

  /** Command entry point for session search (registered as an Obsidian command; users can bind a hotkey). */
  openSessionSearch(): void {
    if (!this.visible) return;
    if (this.rootEl.hasClass('is-wide')) {
      this.openWideSearch();
      return;
    }
    if (this.openPopover === 'history') {
      this.historySearchInput.focus();
      return;
    }
    this.togglePopover('history');
  }

  async pairWithCode(code: string, pairingOrigin?: string): Promise<{ mode: 'rpc' }> {
    const remotePairing = pairingOrigin
      ? !isLoopbackOrigin(pairingOrigin)
      : isRemoteServerUrl(this.plugin.settings.serverUrl);
    const manager = this.ensureManager();
    if (pairingOrigin && pairingOrigin !== this.plugin.settings.serverUrl) {
      const adopt = (this.plugin as { adoptPairedServer?: (origin: string) => Promise<void> }).adoptPairedServer;
      if (typeof adopt === 'function') {
        await adopt.call(this.plugin, pairingOrigin);
      } else {
        this.plugin.settings.serverUrl = pairingOrigin;
      }
    }
    await manager.pairWithCode(code, pairingOrigin);
    if (pairingOrigin || remotePairing) {
      // Never report success based on a previous local connection.
      await this.flushSessionSnapshot();
      this.resetForBackend(true, true, false);
      for (const tab of this.tabs) {
        tab.threadId = undefined;
        tab.thread = undefined;
        tab.sessionOrigin = 'new';
        tab.messages = [];
        tab.turnItems = [];
        tab.runtimeRequests = [];
        tab.activeRunId = undefined;
        tab.contextUsage = undefined;
        tab.threadError = undefined;
      }
      this.syncActiveTabUI();
      this.approvalAreaEl.empty();
      this.approvalAreaEl.hidden = true;
      this.workspaceValidated = false;
      this.ready = false;
    }
    this.actionError = undefined;
    if (pairingOrigin || manager.store.getSnapshot().connectionPhase !== 'connected-rpc') {
      await this.check(true);
    }
    const snap = manager.store.getSnapshot();
    if (pairingOrigin) {
      this.approvalAreaEl.empty();
      this.approvalAreaEl.hidden = true;
    }
    const fallbackReason = this.actionError ?? snap.connectionError;
    if (!(this.ready && manager.activeMode === 'rpc' && snap.connectionPhase === 'connected-rpc')) {
      throw new Error(fallbackReason ?? (remotePairing
        ? '无法连接远程 T3 Code 服务，请检查地址、同 tailnet 连通与配对状态。'
        : '配对成功但未能建立 T3 Code RPC 连接，请稍后重试。'));
    }
    return { mode: 'rpc' };
  }

  private handleStoreUpdate(state: T3StoreState): void {
    const providersChanged = this.storeState.providers !== state.providers
      || this.storeState.capabilities !== state.capabilities;
    if (this.storeState.olderSettled !== state.olderSettled || this.storeState.connectionPhase !== state.connectionPhase) {
      this.olderRequest = undefined;
      this.olderError = undefined;
    }
    this.storeState = state;
    this.cachedThreads = state.threads;
    if (state.connectionPhase === 'connected-rpc') {
      this.threadsLoaded = true;
      if (this.workspaceValidated) this.ready = true;
    } else {
      this.ready = false;
      if (state.connectionPhase === 'disconnected') {
        this.threadsLoaded = false;
        for (const tab of this.tabs) {
          this.abortTab(tab);
          tab.runtimeRequests = [];
          tab.activeRunId = undefined;
          tab.contextUsage = undefined;
          if (!tab.submitting) {
            tab.busy = false;
            tab.runStartedAt = undefined;
          }
          if (tab === this.activeTab && this.visible) this.renderApprovalCards(tab);
        }
      } else if (state.connectionPhase === 'reconnecting' && this.activeTab && this.visible) {
        this.renderApprovalCards(this.activeTab);
      }
    }

    for (const tab of this.tabs) {
      if (!tab.threadId) continue;
      const summary = state.threads.find(t => t.threadId === tab.threadId);
      const detail = state.activeThreadDetails.get(tab.threadId);
      if (detail) {
        this.syncTabFromDetail(tab, detail);
      } else if (summary) {
        this.syncTabThreadMetadata(tab, summary);
      }
    }

    if (!this.visible) return;
    this.renderSessionLists();
    if (this.openPopover === 'model' && providersChanged) {
      const doc = this.rootEl.ownerDocument;
      const filterEl = this.modelPopover.querySelector<HTMLInputElement>('.t3c-mp-filter');
      const filterFocused = Boolean(filterEl && doc.activeElement === filterEl);
      const caretStart = filterFocused ? (filterEl?.selectionStart ?? filterEl?.value.length ?? 0) : 0;
      const caretEnd = filterFocused ? ((filterEl as unknown as { selectionEnd?: number | null })?.selectionEnd ?? caretStart) : 0;
      this.renderModelPopover(filterFocused ? 'filter' : undefined);
      if (filterFocused) {
        const nextFilter = this.modelPopover.querySelector<HTMLInputElement>('.t3c-mp-filter');
        if (nextFilter) {
          nextFilter.focus();
          nextFilter.setSelectionRange?.(caretStart, caretEnd);
        }
      }
    }
    if (this.openPopover === 'usage') this.renderUsagePopover();
    if (this.openPopover === 'perm') this.renderPermPopover();
    if (this.openPopover === 'capabilities') this.renderCapabilitiesPopover();
    this.updateRunTimer();
    this.refreshControls();
  }

  private serverModelKey(thread?: CliThread): string | undefined {
    return thread?.providerInstanceId && thread?.model
      ? `${thread.providerInstanceId}::${thread.model}`
      : undefined;
  }

  private syncTabThreadMetadata(tab: SidebarTab, serverThread: CliThread): void {
    const nextServerKey = this.serverModelKey(serverThread);
    const serverChangedModel = Boolean(nextServerKey && nextServerKey !== tab.lastServerModelKey);
    if (serverChangedModel) {
      tab.lastServerModelKey = nextServerKey;
      if (tab.selection?.provider !== serverThread.providerInstanceId || tab.selection?.model !== serverThread.model) {
        tab.selection = { provider: serverThread.providerInstanceId!, model: serverThread.model! };
        tab.extraOptions = {};
        tab.selectionExplicit = false;
      }
    }
    if (!serverChangedModel && tab.selectionExplicit && tab.selection) {
      tab.thread = {
        ...serverThread,
        providerInstanceId: tab.selection.provider,
        model: tab.selection.model,
      };
    } else {
      tab.thread = serverThread;
    }
    if (tab.knowledgeBinding.mode === 'none') this.restoreKnowledgeBindingForThread(tab, serverThread);
  }

  private syncTabFromDetail(tab: SidebarTab, detail: ThreadDetail): void {
    const wasBusy = tab.busy;
    this.syncTabThreadMetadata(tab, detail.thread);
    tab.messages = detail.messages;
    tab.turnItems = detail.turnItems;
    tab.runtimeRequests = detail.runtimeRequests;
    tab.contextUsage = detail.contextUsage;
    tab.activeRunId = detail.activeRunId;
    const activeByServer = ACTIVE_THREAD_STATUSES.has(detail.thread.status) || Boolean(detail.activeRunId);
    tab.busy = tab.submitting || (!tab.uncertainCommandId && activeByServer);
    if (tab.busy && !tab.runStartedAt) tab.runStartedAt = Date.now();
    if (!tab.busy && wasBusy && tab.runStartedAt) {
      tab.lastElapsedMs = Date.now() - tab.runStartedAt;
      tab.runStartedAt = undefined;
      if (tab !== this.activeTab) tab.unread = true;
    }
    if (tab === this.activeTab && this.visible) {
      this.renderMessages(tab.messages);
      this.renderTurnItems(tab.turnItems);
      this.renderApprovalCards(tab);
    }
  }

  private disposeRow(entry: RowEntry): void {
    window.clearTimeout(entry.throttleTimer);
    entry.throttleTimer = undefined;
    entry.renderSeq++;
    if (entry.renderComponent) {
      this.removeChild(entry.renderComponent);
      entry.renderComponent.unload();
      entry.renderComponent = undefined;
    }
  }

  private buildMessageArea(parent: HTMLElement): void {
    const wrap = parent.createDiv({ cls: 't3c-messages-wrap' });
    this.welcomeEl = wrap.createDiv({ cls: 't3c-welcome' });
    registerPluginIcon();
    setIcon(this.welcomeEl.createDiv({ cls: 't3c-welcome-icon' }), PLUGIN_ICON_ID);
    this.welcomeEl.createEl('strong', { text: '开始新对话' });
    this.welcomeEl.createEl('p', { text: '提出问题，或通过 @ 提及知识库中的笔记。' });
    this.startersEl = this.welcomeEl.createDiv({ cls: 't3c-starters', attr: { 'aria-label': '快捷提问' } });

    this.messagesEl = wrap.createDiv({ cls: 't3c-messages', attr: { role: 'log', 'aria-live': 'off' } });
    this.messagesEl.hidden = true;
    this.turnItemsEl = wrap.createDiv({ cls: 't3c-turn-items' });
    this.turnItemsEl.hidden = true;
    this.approvalAreaEl = wrap.createDiv({ cls: 't3c-approval-area' });
    this.approvalAreaEl.hidden = true;
    this.runIndicatorEl = wrap.createDiv({
      cls: 't3c-run-indicator',
      attr: { role: 'status', 'aria-live': 'polite' },
    });
    this.runIndicatorEl.hidden = true;

    this.navRailEl = wrap.createDiv({ cls: 't3c-nav-rail' });
    this.navRailEl.hidden = true;
    const topBtn = this.iconButton(this.navRailEl, 'chevrons-up', '回到顶部', () => { this.messagesEl.scrollTop = 0; });
    topBtn.addClass('t3c-nav-btn');
    const bottomBtn = this.iconButton(this.navRailEl, 'chevrons-down', '回到底部', () => {
      this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
    });
    bottomBtn.addClass('t3c-nav-btn');
  }

  private buildPopovers(parent: HTMLElement): void {
    this.historyPopover = parent.createDiv({ cls: 't3c-popover t3c-history-popover', attr: { role: 'dialog', 'aria-label': '会话历史', tabindex: '-1' } });
    this.historyPopover.hidden = true;
    const hHead = this.historyPopover.createDiv({ cls: 't3c-popover-head' });
    this.historySearchInput = hHead.createEl('input', { attr: { type: 'search', placeholder: '搜索会话…', 'aria-label': '搜索会话' } });
    this.historySearchInput.value = this.historyQuery;
    this.historySearchInput.oninput = () => this.setHistoryQuery(this.historySearchInput.value);
    this.historyGroupBtn = this.button(hHead, '时间', () => this.toggleGroupMode());
    this.historyGroupBtn.addClass('t3c-mini-btn');
    this.iconButton(hHead, 'refresh-cw', '刷新会话列表', () => this.refreshThreadList(true));
    this.historyListEl = this.historyPopover.createDiv({ cls: 't3c-history-list' });

    this.modelPopover = parent.createDiv({ cls: 't3c-popover t3c-model-popover', attr: { role: 'dialog', 'aria-label': 'Agent · 模型 · 思考度', tabindex: '-1' } });
    this.modelPopover.hidden = true;

    this.usagePopover = parent.createDiv({ cls: 't3c-popover t3c-usage-popover', attr: { role: 'dialog', 'aria-label': '上下文与账号额度', tabindex: '-1' } });
    this.usagePopover.hidden = true;

    const usageHead = this.usagePopover.createDiv({ cls: 't3c-popover-head' });
    usageHead.createEl('strong', { text: '上下文与账号额度' });
    this.createPopoverCloseButton(usageHead, '上下文与账号额度');
    this.usageSummary = this.usagePopover.createDiv({ cls: 't3c-usage-summary' });
    this.contextDetails = this.usagePopover.createEl('details');
    this.contextDetails.createEl('summary', { text: '管理本轮引用' });

    this.permPopover = parent.createDiv({ cls: 't3c-popover t3c-perm-popover', attr: { role: 'dialog', 'aria-label': '运行权限说明', tabindex: '-1' } });
    this.permPopover.hidden = true;

    this.capabilitiesPopover = parent.createDiv({ cls: 't3c-popover t3c-capabilities-popover', attr: { role: 'dialog', 'aria-label': 'T3 能力边界', tabindex: '-1' } });
    this.capabilitiesPopover.hidden = true;

    this.skillsPopover = parent.createDiv({ cls: 't3c-popover t3c-skills-popover', attr: { role: 'dialog', 'aria-label': '知识工作 Skills', tabindex: '-1' } });
    this.skillsPopover.hidden = true;

    this.mentionPopoverEl = parent.createDiv({ cls: 't3c-popover t3c-mention-popover', attr: { id: 't3c-mention-list', role: 'listbox', 'aria-label': '引用笔记' } });
    this.mentionPopoverEl.hidden = true;

    this.tabOverflowPopover = parent.createDiv({ cls: 't3c-popover t3c-tab-overflow-popover', attr: { role: 'dialog', 'aria-label': '全部标签', tabindex: '-1' } });
    this.tabOverflowPopover.hidden = true;
  }

  private buildComposerArea(parent: HTMLElement): void {
    const area = parent.createDiv({ cls: 't3c-composer-area' });

    const navRow = area.createDiv({ cls: 't3c-input-nav-row' });
    this.tabBadgesEl = navRow.createDiv({ cls: 't3c-tab-badges' });
    this.tabOverflowBtn = this.iconButton(navRow, 'chevron-down', '全部标签', () => this.togglePopover('tabs'));
    this.tabOverflowBtn.addClass('t3c-tab-overflow-btn');
    this.tabOverflowBtn.setAttribute('aria-haspopup', 'dialog');
    this.tabOverflowBtn.setAttribute('aria-expanded', 'false');
    this.tabOverflowBtn.hidden = true;
    const navActions = navRow.createDiv({ cls: 't3c-nav-actions' });
    this.iconButton(navActions, 'plus', '新开标签页', () => this.openNewTab());
    this.newThreadBtn = this.iconButton(navActions, 'square-pen', '当前标签新建会话', () => this.switchThread(undefined));
    this.newThreadBtn.addClass('t3c-new-session-btn');
    this.skillsBtn = this.iconButton(navActions, 'book-open', '知识工作 Skills', () => this.togglePopover('skills'));
    this.skillsBtn.setAttribute('aria-haspopup', 'dialog');
    this.skillsBtn.setAttribute('aria-expanded', 'false');
    this.capabilitiesBtn = this.iconButton(navActions, 'sparkles', 'T3 能力边界', () => this.togglePopover('capabilities'));
    this.capabilitiesBtn.setAttribute('aria-haspopup', 'dialog');
    this.capabilitiesBtn.setAttribute('aria-expanded', 'false');
    this.historyBtn = this.iconButton(navActions, 'history', '会话历史', () => this.togglePopover('history'));
    this.historyBtn.setAttribute('aria-haspopup', 'dialog');
    this.historyBtn.setAttribute('aria-expanded', 'false');

    this.restoreNoticeEl = area.createDiv({ cls: 't3c-restore-notice', attr: { role: 'status' } });
    this.restoreNoticeEl.hidden = true;

    this.bannerEl = area.createDiv({ cls: 't3c-banner', attr: { role: 'status' } });
    this.bannerEl.hidden = true;
    this.bannerTextEl = this.bannerEl.createSpan({ cls: 't3c-banner-text' });
    const bannerActions = this.bannerEl.createDiv({ cls: 't3c-banner-actions' });
    this.bannerRetryBtn = this.button(bannerActions, '重试', () => this.retryFromBanner());
    this.bannerSettingsBtn = this.button(bannerActions, '打开设置', () => this.openPluginSettings());
    this.bannerSettingsBtn.addClass('t3c-banner-settings');
    this.bannerSettingsBtn.addClass('mod-cta');
    this.bannerSettingsBtn.setAttribute('aria-label', '打开设置：T3-Codian 插件设置');
    this.bannerSettingsBtn.setAttribute('title', '打开 T3-Codian 插件设置');
    this.bannerSettingsBtn.hidden = true;
    this.bannerLinkEl = bannerActions.createEl('a', { text: '在 T3 Code 中打开 ↗', attr: { target: '_blank', rel: 'noopener noreferrer' } });
    this.remoteProjectEl = area.createEl('select', { cls: 't3c-remote-project', attr: { 'aria-label': '选择远程 T3 项目' } });
    this.remoteProjectEl.hidden = true;
    this.remoteProjectEl.onchange = () => {
      const id = this.remoteProjectEl.value;
      if (!id) return;
      this.startRemoteProjectSelection(id);
    };
    this.remoteProjectErrorEl = area.createDiv({ cls: 't3c-remote-project-status', attr: { role: 'alert' } });
    this.remoteProjectErrorEl.hidden = true;
    this.remoteProjectErrorTextEl = this.remoteProjectErrorEl.createSpan({ cls: 't3c-remote-project-status-text' });
    this.remoteProjectRetryBtn = this.button(this.remoteProjectErrorEl, '重试', () => this.retryRemoteProjectSelection());
    this.remoteProjectRetryBtn.addClass('t3c-remote-project-retry');

    this.draftHintEl = area.createDiv({ cls: 't3c-draft-hint', attr: { role: 'status' } });
    this.draftHintEl.hidden = true;
    setIcon(this.draftHintEl.createSpan({ cls: 't3c-draft-hint-ico' }), 'archive-restore');
    this.draftHintTextEl = this.draftHintEl.createSpan({ cls: 't3c-draft-hint-text' });
    this.draftHintReturnBtn = this.button(this.draftHintEl, '返回', () => this.returnToStashedDraft());
    this.draftHintReturnBtn.addClass('t3c-draft-return');
    const draftHintDismiss = this.iconButton(this.draftHintEl, 'x', '忽略暂存草稿', () => this.dismissStashedDraft());
    draftHintDismiss.addClass('t3c-draft-dismiss');

    const dock = area.createDiv({ cls: 't3c-composer-dock' });
    this.buildPopovers(dock);
    const wrapper = dock.createDiv({ cls: 't3c-input-wrapper' });
    this.contextTrayEl = wrapper.createDiv({ cls: 't3c-context-tray' });
    this.contextTrayEl.hidden = true;
    this.contextInspectorEl = this.contextDetails.createDiv({ cls: 't3c-context-inspector' });
    this.contextWarning = wrapper.createEl('button', {
      cls: 't3c-context-alert',
      attr: { type: 'button', 'aria-haspopup': 'dialog', 'aria-label': '上下文状态' },
    });
    this.contextWarning.hidden = true;
    this.contextWarning.onclick = () => {
      if (this.openPopover !== 'usage') this.togglePopover('usage');
      this.usageOpener = this.contextWarning;
      this.contextDetails.open = true;
      this.contextDetails.querySelector('summary')?.focus();
    };

    const taRow = wrapper.createDiv({
      cls: 't3c-textarea-row',
      attr: {
        role: 'combobox',
        'aria-label': '消息',
        'aria-autocomplete': 'list',
        'aria-controls': 't3c-mention-list',
        'aria-expanded': 'false',
      },
    });
    this.draftEl = taRow.createEl('textarea', {
      cls: 't3c-textarea',
      placeholder: '输入消息，@ 引用笔记',
      attr: {
        'aria-label': '消息',
        rows: '2',
        title: 'Enter 发送 · Shift+Enter 换行 · 输入 @ 引用笔记',
      },
    });
    this.stopBtn = this.iconButton(taRow, 'square', '停止运行', () => this.stopCurrentRun());
    this.stopBtn.addClass('t3c-stop-btn');
    this.stopBtn.hidden = true;
    this.sendBtn = this.iconButton(taRow, 'arrow-up', '发送消息', () => this.send());
    this.sendBtn.addClass('t3c-send-btn');

    const toolbar = wrapper.createDiv({ cls: 't3c-toolbar' });
    this.modelChipBtn = toolbar.createEl('button', { cls: 't3c-chip t3c-model-chip', attr: { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' } });
    this.modelIconEl = this.modelChipBtn.createSpan({ cls: 't3c-chip-ico' });
    this.modelPrimaryEl = this.modelChipBtn.createSpan({ cls: 't3c-chip-primary' });
    this.modelSecondaryEl = this.modelChipBtn.createSpan({ cls: 't3c-chip-secondary' });
    setIcon(this.modelChipBtn.createSpan({ cls: 't3c-chip-chev' }), 'chevron-down');
    this.modelChipBtn.onclick = () => this.togglePopover('model');

    this.usageChipBtn = toolbar.createEl('button', { cls: 't3c-chip t3c-usage-chip', attr: { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': '上下文与账号额度' } });
    this.buildUsageGauge(this.usageChipBtn);
    this.usageChipBtn.onclick = () => this.togglePopover('usage');

    this.permChipBtn = toolbar.createEl('button', { cls: 't3c-chip t3c-perm-chip', attr: { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' } });
    this.permIconEl = this.permChipBtn.createSpan({ cls: 't3c-chip-ico' });
    this.permLabelEl = this.permChipBtn.createSpan({ cls: 't3c-perm-label' });
    setIcon(this.permChipBtn.createSpan({ cls: 't3c-chip-chev' }), 'chevron-down');
    this.permChipBtn.onclick = () => this.togglePopover('perm');

    this.noteRow = area.createDiv({ cls: 't3c-note-row' });
    this.noteFooterBtn = this.noteRow.createEl('button', { cls: 't3c-note-footer', attr: { type: 'button' } });
    this.noteIcon = this.noteFooterBtn.createSpan({ cls: 't3c-note-footer-ico' });
    this.noteFooterLabelEl = this.noteFooterBtn.createSpan({ cls: 't3c-note-footer-label' });
    this.selectionRange = this.noteRow.createEl('button', { cls: 't3c-selection-range', attr: { type: 'button' } });
    this.selectionRange.onclick = () => {
      const tab = this.activeTab;
      tab.ignoredSelection = this.noteReference(tab).selection?.key;
      tab.contextBuildSeq += 1;
      tab.contextDirty = true;
      this.refreshNoteFooter();
      this.scheduleContextRefresh();
    };
    this.noteFooterBtn.oncontextmenu = event => {
      event.preventDefault();
      const pinned = this.activeTab.knowledgeBinding.mode === 'pinned';
      const menu = new Menu();
      menu.addItem(item => item.setTitle(pinned ? '取消固定' : '固定到此对话')
        .setIcon(pinned ? 'pin-off' : 'pin').onClick(() => this.bindCurrentNote()));
      menu.showAtMouseEvent(event);
    };
    this.noteFooterBtn.onclick = () => {
      const tab = this.activeTab;
      tab.includeCurrentNote = !tab.includeCurrentNote;
      if (tab.includeCurrentNote && (tab.contextMode === 'explicit' || tab.contextMode === 'agentic')) {
        tab.contextMode = 'active';
      } else if (!tab.includeCurrentNote && (tab.contextMode === 'active' || tab.contextMode === 'related')) {
        tab.contextMode = 'explicit';
      }
      tab.contextOrigin = 'manual';
      tab.contextBuildSeq += 1;
      tab.contextDirty = true;
      this.actionError = undefined;
      this.refreshControls();
      this.scheduleContextRefresh();
      this.scheduleSessionSnapshot();
    };

    this.draftEl.oninput = event => {
      this.activeTab.draft = this.draftEl.value;
      this.activeTab.contextDirty = true;
      if (this.ready && this.actionError) {
        this.actionError = undefined;
        this.refreshBanner();
      }
      this.activeTab.restoreNotice = undefined;
      this.restoreNoticeEl.hidden = true;
      this.autoResizeDraft();
      this.refreshSendButton();
      this.scheduleSessionSnapshot();
      const input = event as InputEvent;
      if (!input.isComposing) {
        const start = this.draftEl.selectionStart - 1;
        if (input.data === '@' && (start === 0 || /\s/.test(this.draftEl.value[start - 1]))) {
          this.pendingMentionAt = start;
        }
        this.syncMentionFromInput();
      }
      this.scheduleContextRefresh();
    };
    this.draftEl.onkeydown = event => {
      const cursor = this.draftEl.selectionStart;
      if (this.mentionOpen && !event.isComposing) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          this.moveMentionSelection(event.key === 'ArrowDown' ? 1 : -1);
          return;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          if (event.shiftKey) {
            this.closeMention(false);
            return;
          }
          if (this.mentionItems.length > 0) {
            event.preventDefault();
            this.chooseMention(this.mentionItems[this.mentionSelectedIndex] ?? this.mentionItems[0]);
          } else if (event.key === 'Enter') {
            // No matching note: dismiss the popover instead of sending an unresolved @query.
            event.preventDefault();
            this.closeMention(false);
          } else {
            this.closeMention(false);
          }
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          this.closeMention(true);
          return;
        }
      }
      if (event.key === '@' && !event.isComposing && (cursor === 0 || /\s/.test(this.draftEl.value[cursor - 1]))) {
        this.pendingMentionAt = cursor;
        return;
      }
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (!this.sendBtn.disabled) this.sendBtn.click();
      }
    };
    this.draftEl.onkeyup = () => this.syncMentionFromInput();
    this.draftEl.onclick = () => this.syncMentionFromInput();
  }

  private setHistoryQuery(query: string): void {
    this.historyQuery = query;
    if (this.historySearchInput.value !== query) this.historySearchInput.value = query;
    if (this.wideSearchInput.value !== query) this.wideSearchInput.value = query;
    this.renderSessionLists();
  }

  private openWideSearch(): void {
    this.wideSearchVisible = true;
    this.wideSearchWrapEl.hidden = false;
    this.wideSearchInput.focus();
  }

  private buildWideSidebar(root: HTMLElement): void {
    this.wideSidebarEl = root.createDiv({ cls: 't3c-wide-sidebar' });
    const nav = this.wideSidebarEl.createDiv({ cls: 't3c-wide-nav' });
    const addNavAction = (label: string, icon: string, onClick: () => void) => {
      const btn = nav.createEl('button', { cls: 't3c-wide-nav-btn', attr: { type: 'button' } });
      setIcon(btn.createSpan({ cls: 't3c-wide-nav-ico' }), icon);
      btn.createSpan({ text: label });
      btn.onclick = onClick;
      return btn;
    };
    addNavAction('新会话', 'square-pen', () => { void this.switchThread(undefined); });
    this.wideNewThreadBtn = this.wideSidebarEl.querySelector('.t3c-wide-nav-btn') as HTMLButtonElement;
    this.wideNewThreadBtn.addClass('t3c-wide-new-session-btn');
    const closeSearch = () => {
      this.wideSearchVisible = false;
      this.wideSearchWrapEl.hidden = true;
      this.setHistoryQuery('');
      searchButton.focus();
    };
    const searchButton = addNavAction('搜索', 'search', () => {
      if (this.wideSearchVisible) closeSearch();
      else this.openWideSearch();
    });

    this.wideSearchWrapEl = this.wideSidebarEl.createDiv({ cls: 't3c-wide-search' });
    this.wideSearchWrapEl.hidden = true;
    this.wideSearchInput = this.wideSearchWrapEl.createEl('input', { attr: { type: 'search', placeholder: '过滤会话…', 'aria-label': '过滤会话' } });
    this.wideSearchInput.value = this.historyQuery;
    this.wideSearchVisible = false;
    this.wideSearchInput.oninput = () => this.setHistoryQuery(this.wideSearchInput.value);
    this.wideSearchInput.onkeydown = event => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      closeSearch();
    };

    const projHead = this.wideSidebarEl.createDiv({ cls: 't3c-wide-sec-head' });
    projHead.createSpan({ text: '项目' });
    this.iconButton(projHead, 'refresh-cw', '刷新项目会话', () => this.refreshThreadList(true));
    this.wideProjectEl = this.wideSidebarEl.createDiv({ cls: 't3c-wide-project' });

    const sessHead = this.wideSidebarEl.createDiv({ cls: 't3c-wide-sec-head' });
    sessHead.createSpan({ text: 'SESSIONS' });
    this.wideGroupBtn = this.button(sessHead, '时间 ▾', () => this.toggleGroupMode());
    this.wideGroupBtn.addClass('t3c-mini-btn');
    this.wideListEl = this.wideSidebarEl.createDiv({ cls: 't3c-wide-list' });
  }

  private buildReplyPalette(root: HTMLElement): void {
    this.replyPaletteEl = root.createDiv({
      cls: 't3c-reply-palette',
      attr: { role: 'dialog', 'aria-modal': 'true', 'aria-label': '搜索并插入历史回复' },
    });
    this.replyPaletteEl.hidden = true;
    const head = this.replyPaletteEl.createDiv({ cls: 't3c-rp-head' });
    setIcon(head.createSpan({ cls: 't3c-rp-head-ico' }), 'search');
    this.replySearchEl = head.createEl('input', {
      cls: 't3c-rp-search',
      attr: {
        type: 'search',
        role: 'combobox',
        placeholder: '搜索历史回复…',
        'aria-label': '搜索历史回复（正文、会话标题或模型）',
        'aria-controls': 't3c-rp-list',
        'aria-autocomplete': 'list',
        'aria-expanded': 'true',
      },
    });
    this.replySearchEl.oninput = () => this.applyReplyFilter();
    this.replySearchEl.onkeydown = event => this.handleReplySearchKey(event);
    const closeBtn = this.iconButton(head, 'x', '关闭历史回复选择器', () => this.closeReplyPalette(true));
    closeBtn.addClass('t3c-rp-close');

    const body = this.replyPaletteEl.createDiv({ cls: 't3c-rp-body' });
    this.replyListEl = body.createDiv({ cls: 't3c-rp-list', attr: { id: 't3c-rp-list', role: 'listbox', 'aria-label': '历史回复列表' } });
    this.replyCountEl = body.createDiv({ cls: 't3c-rp-count', attr: { 'aria-live': 'polite' } });
    const preview = body.createDiv({ cls: 't3c-rp-preview' });
    this.replyPreviewMetaEl = preview.createDiv({ cls: 't3c-rp-preview-meta' });
    this.replyPreviewBodyEl = preview.createDiv({ cls: 't3c-markdown t3c-rp-markdown', attr: { 'aria-live': 'polite' } });

    const actions = this.replyPaletteEl.createDiv({ cls: 't3c-rp-actions' });
    this.replyInsertBtn = this.button(actions, '插入当前光标处', () => this.insertReplyFromPalette());
    this.replyInsertBtn.addClass('t3c-solid-btn', 't3c-rp-insert');
    this.replyCopyBtn = this.button(actions, '复制回复', () => { void this.copyReplyFromPalette(); });
    this.replyCopyBtn.addClass('t3c-rp-copy');
    const cancelBtn = this.button(actions, '取消', () => this.closeReplyPalette(true));
    cancelBtn.addClass('t3c-rp-cancel');
    actions.createSpan({ cls: 't3c-rp-foot', text: '↑↓ 选择 · Enter 插入 · Esc 取消' });
  }

  async openHistoryReplyPicker(): Promise<void> {
    const noteView = this.note();
    if (!noteView || !noteView.file) throw new Error('请先在编辑器中打开一篇笔记并定位光标。');
    if (!this.visible) throw new Error('T3-Codian 侧栏尚未打开。');
    if (!this.ready) await this.waitForReady(STARTUP_READY_TIMEOUT_MS);
    if (!this.ready) throw new Error('T3-Codian 尚未连接 T3 Code，请稍候重试。');
    const target: ReplyTarget = { view: noteView, editor: noteView.editor, path: noteView.file.path };
    const loadSeq = ++this.replyLoadSeq;
    const rev = this.backendRevision;
    const projectKey = this.currentSessionKey();
    const isCurrentLoad = () => this.visible
      && loadSeq === this.replyLoadSeq
      && rev === this.backendRevision
      && projectKey === this.currentSessionKey();
    this.closePopovers(false);
    await this.refreshThreadList(true).catch(() => undefined);
    if (!isCurrentLoad()) return;
    const threads = filterThreads(this.cachedThreads, '')
      .slice()
      .sort((a, b) => {
        const ta = Date.parse(b.updatedAt ?? b.createdAt ?? '');
        const tb = Date.parse(a.updatedAt ?? a.createdAt ?? '');
        return (Number.isNaN(ta) ? -Infinity : ta) - (Number.isNaN(tb) ? -Infinity : tb);
      })
      .slice(0, HISTORY_REPLY_THREAD_LIMIT);
    const messagesByThread = new Map<string, Message[]>();
    const pendingReads: Array<Promise<void>> = [];
    for (const thread of threads) {
      const cached = this.storeState.activeThreadDetails.get(thread.threadId);
      if (cached) {
        messagesByThread.set(thread.threadId, cached.messages);
        continue;
      }
      pendingReads.push(this.readThreadMessagesForPicker(thread.threadId).then(messages => {
        if (messages.length > 0) messagesByThread.set(thread.threadId, messages);
      }));
    }
    await Promise.all(pendingReads);
    if (!isCurrentLoad()) return;
    const items = collectHistoryReplies(threads, messagesByThread);
    if (items.length === 0) throw new Error('当前项目还没有可插入的历史回复。');
    this.replyTarget = target;
    this.replyItems = items;
    this.replySelectedIndex = 0;
    this.replyPaletteOpen = true;
    this.replyPaletteEl.hidden = false;
    this.replySearchEl.value = '';
    this.applyReplyFilter();
    this.replySearchEl.focus();
  }

  private waitForReady(timeoutMs: number): Promise<void> {
    return new Promise(resolve => {
      const startedAt = Date.now();
      const poll = () => {
        if (this.ready || !this.visible || Date.now() - startedAt >= timeoutMs) {
          resolve();
          return;
        }
        window.setTimeout(poll, 80);
      };
      window.setTimeout(poll, 80);
    });
  }

  private readThreadMessagesForPicker(threadId: string): Promise<Message[]> {
    return new Promise(resolve => {
      let settled = false;
      let sub: { unsubscribe: () => void } | undefined;
      const finish = (messages: Message[]) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        sub?.unsubscribe();
        resolve(messages);
      };
      const timer = window.setTimeout(() => finish([]), HISTORY_REPLY_READ_TIMEOUT_MS);
      try {
        void this.ensureManager().openThread(threadId, event => {
          if (event.type === 'thread.detail') finish(event.detail.messages);
          else if (event.type === 'error') finish([]);
        }).then(opened => {
          if (settled) opened.unsubscribe();
          else sub = opened;
        }).catch(() => finish([]));
      } catch {
        finish([]);
      }
    });
  }

  private applyReplyFilter(): void {
    this.replyFiltered = filterHistoryReplies(this.replyItems, this.replySearchEl.value);
    if (this.replySelectedIndex >= this.replyFiltered.length) {
      this.replySelectedIndex = Math.max(0, this.replyFiltered.length - 1);
    }
    this.renderReplyList();
    this.updateReplySelection();
  }

  private renderReplyList(): void {
    this.replyListEl.empty();
    this.replyCountEl.setText(`${this.replyFiltered.length} / ${this.replyItems.length} 条回复`);
    if (this.replyFiltered.length === 0) {
      this.replyListEl.createEl('p', { cls: 't3c-empty-msg', text: '无匹配回复，试试其他关键词。' });
      if (this.replySearchEl.value.trim()) {
        const clearBtn = this.replyListEl.createEl('button', { text: '清除筛选', type: 'button' });
        clearBtn.onclick = () => {
          this.replySearchEl.value = '';
          this.applyReplyFilter();
          this.replySearchEl.focus();
        };
        clearBtn.addClass('t3c-rp-clear-filter');
      }
      return;
    }
    this.replyFiltered.forEach((item, index) => {
      const row = this.button(this.replyListEl, '', () => {
        this.replySelectedIndex = index;
        this.updateReplySelection();
      });
      row.addClass('t3c-rp-item');
      row.setAttribute('id', `t3c-rp-opt-${index}`);
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(index === this.replySelectedIndex));
      if (index === this.replySelectedIndex) row.addClass('is-selected');
      const top = row.createDiv({ cls: 't3c-rp-item-top' });
      top.createSpan({ cls: 't3c-rp-item-title', text: item.threadTitle });
      const time = formatRelativeTime(item.updatedAt);
      if (time) top.createSpan({ cls: 't3c-rp-item-time', text: time });
      row.createDiv({ cls: 't3c-rp-item-excerpt', text: item.excerpt });
    });
  }

  private updateReplySelection(): void {
    const rows = this.replyListEl.querySelectorAll('.t3c-rp-item');
    rows.forEach((row, index) => {
      const selected = index === this.replySelectedIndex;
      row.toggleClass('is-selected', selected);
      row.setAttribute('aria-selected', String(selected));
      if (selected) (row as unknown as HTMLElement).scrollIntoView?.({ block: 'nearest' });
    });
    if (rows[this.replySelectedIndex]) {
      this.replySearchEl.setAttribute('aria-activedescendant', `t3c-rp-opt-${this.replySelectedIndex}`);
    } else {
      this.replySearchEl.removeAttribute('aria-activedescendant');
    }
    const item = this.replyFiltered[this.replySelectedIndex];
    this.replyInsertBtn.disabled = !item;
    this.replyCopyBtn.disabled = !item;
    const meta = item
      ? [`来自「${item.threadTitle}」`, `${item.charCount} 字`, [item.provider, item.model].filter(Boolean).join(' · ')].filter(Boolean).join(' · ')
      : '未选择回复';
    this.replyPreviewMetaEl.setText(meta);
    this.renderReplyPreview(item);
  }

  private async copyReplyFromPalette(): Promise<void> {
    const item = this.replyFiltered[this.replySelectedIndex];
    if (!item) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('剪贴板不可用');
      await navigator.clipboard.writeText(item.text);
      new Notice('已复制历史回复。');
    } catch {
      new Notice('复制失败，请检查剪贴板权限。');
    }
  }

  private renderReplyPreview(item?: HistoryReplyItem): void {
    const seq = ++this.replyPreviewSeq;
    if (this.replyPreviewComp) {
      this.removeChild(this.replyPreviewComp);
      this.replyPreviewComp.unload();
      this.replyPreviewComp = undefined;
    }
    this.replyPreviewBodyEl.empty();
    if (!item) return;
    const comp = new Component();
    comp.load();
    void renderSafeMarkdown(
      this.app,
      item.text,
      this.replyPreviewBodyEl,
      comp,
      () => this.replyPaletteOpen && seq === this.replyPreviewSeq,
    ).then(committed => {
      if (!committed || seq !== this.replyPreviewSeq || !this.replyPaletteOpen) {
        comp.unload();
        return;
      }
      this.replyPreviewComp = this.addChild(comp);
    });
  }

  private handleReplySearchKey(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (this.replyFiltered.length === 0) return;
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      this.replySelectedIndex = (this.replySelectedIndex + delta + this.replyFiltered.length) % this.replyFiltered.length;
      this.updateReplySelection();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      this.insertReplyFromPalette();
    }
  }

  private insertReplyFromPalette(): void {
    const item = this.replyFiltered[this.replySelectedIndex];
    const target = this.replyTarget;
    if (!item || !target) return;
    const current = this.note();
    if (!current || current !== target.view || current.file?.path !== target.path || current.editor !== target.editor) {
      new Notice('目标笔记已切换，已取消插入。');
      this.closeReplyPalette(true);
      return;
    }
    const safe = sanitizeMarkdownForInsertion(item.text);
    if (safe.inertFallback) {
      new Notice('回复超过 40,000 字符，未插入；请复制后分段插入。');
      return;
    }
    target.editor.replaceRange(safe.text, target.editor.getCursor());
    new Notice(safe.neutralizedCount > 0
      ? `已插入历史回复到当前光标处（已中性化 ${safe.neutralizedCount} 处不安全内容，Ctrl+Z 可撤销）。`
      : '已插入历史回复到当前光标处（Ctrl+Z 可撤销）。');
    this.closeReplyPalette(false);
    (target.editor as unknown as { focus?: () => void }).focus?.();
  }

  private closeReplyPalette(restoreFocus = false): void {
    const wasOpen = this.replyPaletteOpen;
    this.replyPaletteOpen = false;
    this.replyLoadSeq++;
    this.replyPreviewSeq++;
    if (this.replyPreviewComp) {
      this.removeChild(this.replyPreviewComp);
      this.replyPreviewComp.unload();
      this.replyPreviewComp = undefined;
    }
    if (this.replyPaletteEl) this.replyPaletteEl.hidden = true;
    if (this.replyListEl) this.replyListEl.empty();
    if (this.replyPreviewBodyEl) this.replyPreviewBodyEl.empty();
    this.replyItems = [];
    this.replyFiltered = [];
    this.replySelectedIndex = 0;
    this.replyTarget = undefined;
    if (restoreFocus && wasOpen && this.draftEl) this.draftEl.focus();
  }

  private bindGlobalEvents(root: HTMLElement): void {
    const doc = root.ownerDocument;
    this.registerDomEvent(doc, 'pointerdown', event => {
      const pointerTarget = event.target as Node | null;
      if (this.mentionOpen && pointerTarget && !this.mentionPopoverEl.contains(pointerTarget) && !this.draftEl.contains(pointerTarget)) {
        this.closeMention(false);
      }
      if (this.contextModeMenuOpen) {
        const pointerEl = pointerTarget && typeof (pointerTarget as { closest?: unknown }).closest === 'function'
          ? pointerTarget as Element : null;
        const inModeShell = pointerEl?.closest('.t3c-context-mode-shell') != null;
        if (!inModeShell) {
          this.contextModeMenuOpen = false;
          this.renderContextInspector();
        }
      }
      if (!this.openPopover) return;
      const target = event.target as Node | null;
      const insidePopover = [
        this.historyPopover, this.modelPopover, this.usagePopover, this.permPopover,
        this.capabilitiesPopover, this.skillsPopover, this.tabOverflowPopover,
      ].some(p => p.contains(target));
      const insideTrigger = [
        this.historyBtn, this.modelChipBtn, this.usageChipBtn, this.contextWarning, this.permChipBtn,
        this.capabilitiesBtn, this.skillsBtn, this.tabOverflowBtn,
      ].some(b => b.contains(target));
      if (!insidePopover && !insideTrigger) this.closePopovers(false);
    });
    this.registerDomEvent(doc, 'keydown', event => {
      if (!this.visible) return;
      if (event.key === 'Escape') {
        if (this.replyPaletteOpen) {
          event.preventDefault();
          event.stopPropagation();
          this.closeReplyPalette(true);
          return;
        }
        if (this.contextModeMenuOpen) {
          event.preventDefault();
          event.stopPropagation();
          this.contextModeMenuOpen = false;
          this.renderContextInspector();
          this.contextInspectorEl.querySelector<HTMLElement>('.t3c-context-mode-btn')?.focus();
          return;
        }
        if (!this.openPopover || (this.openPopover === 'tabs' && !isPlainNavigationKey(event))) return;
        event.preventDefault();
        event.stopPropagation();
        this.closePopovers(true);
        return;
      }
    });
    this.resizerEl.onpointerdown = event => this.startResize(event);
    this.resizerEl.onkeydown = event => this.handleResizeKey(event);
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => {
      this.refreshNoteFooter();
      this.syncFollowBinding();
      this.scheduleContextRefresh();
    }));
    this.registerEvent(this.app.workspace.on('file-open', () => {
      this.refreshNoteFooter();
      this.syncFollowBinding();
      this.scheduleContextRefresh();
    }));
    if (this.app.metadataCache?.on) {
      this.registerEvent(this.app.metadataCache.on('changed', file => {
        const activePath = this.note()?.file?.path;
        const tab = this.activeTab;
        const contextPath = tab.includeCurrentNote ? this.noteReference(tab).path : undefined;
        const affectsExplicitContext = tab.notes.some(note => note.path === file.path)
          || tab.anchoredRefs.some(ref => ref.path === file.path);
        const affectsRelatedContext = tab.contextMode === 'related' && Boolean(contextPath);
        if (file.path !== activePath && !affectsExplicitContext && !affectsRelatedContext) return;
        if (file.path === activePath) this.syncFollowBinding();
        tab.contextBuildSeq += 1;
        tab.contextDirty = true;
        this.scheduleContextRefresh();
      }));
    }
    this.registerDomEvent(doc, 'selectionchange', () => {
      if (this.activeTab?.includeCurrentNote) {
        this.activeTab.contextDirty = true;
        this.scheduleContextRefresh();
      }
    });
    this.registerEvent(this.app.workspace.on('editor-change', () => {
      this.activeTab.ignoredSelection = undefined;
      this.scheduleContextRefresh();
    }));
    const refreshForVaultChange = (file: unknown, oldPath?: string): void => {
      const path = file && typeof file === 'object' && 'path' in file && typeof file.path === 'string'
        ? file.path : undefined;
      const extension = file && typeof file === 'object' && 'extension' in file && typeof file.extension === 'string'
        ? file.extension : undefined;
      const isMarkdownPath = (value: string | undefined) => Boolean(
        value && (value.toLocaleLowerCase().endsWith('.md') || value === path && extension === 'md'),
      );
      if (!this.visible || (!isMarkdownPath(path) && !isMarkdownPath(oldPath))) return;
      const tab = this.activeTab;
      const activePath = tab.includeCurrentNote ? this.noteReference(tab).path : undefined;
      if (activePath !== path && (!oldPath || activePath !== oldPath)
        && !tab.notes.some(note => note.path === path || note.path === oldPath)
        && !tab.anchoredRefs.some(ref => ref.path === path || ref.path === oldPath)
        && !(tab.contextMode === 'related' && activePath)) return;
      tab.contextBuildSeq += 1;
      tab.contextDirty = true;
      this.scheduleContextRefresh();
    };
    this.registerEvent(this.app.vault.on('create', file => refreshForVaultChange(file)));
    this.registerEvent(this.app.vault.on('modify', file => refreshForVaultChange(file)));
    this.registerEvent(this.app.vault.on('delete', file => refreshForVaultChange(file)));
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => refreshForVaultChange(file, oldPath)));
  }

  private setupResizeObserver(root: HTMLElement): void {
    const win = root.ownerDocument.defaultView;
    const RO = win?.ResizeObserver ?? (typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined);
    const applyWidth = (width: number) => {
      if (width <= 0) return;
      const mode = resolveLayoutMode(width);
      root.toggleClass('is-wide', mode === 'wide');
      root.toggleClass('is-narrow', mode === 'narrow');

      if (mode === 'wide') {
        if (this.openPopover === 'history') this.closePopovers(false);
        if (this.historyQuery) {
          this.wideSearchVisible = true;
          this.wideSearchWrapEl.hidden = false;
        }
        this.clampWideSidebarWidth(this.wideSidebarWidth, width);
        if (!this.threadsLoaded && this.ready) void this.refreshThreadList(false);
      }
      this.updateOverflowButton();
    };
    if (RO) {
      this.resizeObserver = new RO(entries => {
        const pane = entries.find(entry => entry.target === root);
        if (pane) applyWidth(pane.contentRect.width);
        else this.updateOverflowButton();
      });
      this.resizeObserver.observe(root);
      // Obsidian can load plugin styles after the pane has reached its final size.
      this.resizeObserver.observe(this.tabBadgesEl);
    }
    applyWidth(root.getBoundingClientRect().width);
  }

  private clampWideSidebarWidth(requested: number, totalWidth = this.rootEl.getBoundingClientRect().width): void {
    const maxW = Math.max(MIN_WIDE_SIDEBAR_WIDTH, totalWidth - MIN_CHAT_COL_WIDTH - RESIZER_WIDTH);
    const clamped = Math.round(Math.min(Math.max(requested, MIN_WIDE_SIDEBAR_WIDTH), maxW));
    this.wideSidebarWidth = clamped;
    this.rootEl.setCssProps({ '--t3c-wide-sidebar-width': `${clamped}px` });
    this.resizerEl.setAttribute('aria-valuenow', String(clamped));
    this.resizerEl.setAttribute('aria-valuemin', String(MIN_WIDE_SIDEBAR_WIDTH));
    this.resizerEl.setAttribute('aria-valuemax', String(Math.round(maxW)));
  }

  private startResize(event: PointerEvent): void {
    if (!this.rootEl.hasClass('is-wide') || event.button !== 0) return;
    event.preventDefault();
    this.stopResize();
    const doc = this.rootEl.ownerDocument;
    const startX = event.clientX;
    const startW = this.wideSidebarWidth;
    const onMove = (e: PointerEvent) => this.clampWideSidebarWidth(startW - (e.clientX - startX));
    const onEnd = () => this.stopResize();
    doc.addEventListener('pointermove', onMove);
    doc.addEventListener('pointerup', onEnd);
    doc.addEventListener('pointercancel', onEnd);
    this.resizeCleanup = () => {
      doc.removeEventListener('pointermove', onMove);
      doc.removeEventListener('pointerup', onEnd);
      doc.removeEventListener('pointercancel', onEnd);
    };
  }

  private stopResize(): void {
    this.resizeCleanup?.();
    this.resizeCleanup = undefined;
  }

  private handleResizeKey(event: KeyboardEvent): void {
    if (!this.rootEl.hasClass('is-wide')) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    this.clampWideSidebarWidth(this.wideSidebarWidth + (event.key === 'ArrowLeft' ? RESIZE_KEY_STEP : -RESIZE_KEY_STEP));
  }

  private buildUsageGauge(parent: HTMLElement): void {
    this.usageArcEl = parent.createEl('canvas', {
      cls: 't3c-usage-arc', attr: { width: '104', height: '64', 'aria-hidden': 'true' },
    });
  }

  private button(parent: HTMLElement, text: string, action: () => void | Promise<void>): HTMLButtonElement {
    const button = parent.createEl('button', { text, type: 'button' });
    button.onclick = () => {
      void Promise.resolve().then(action).catch(error => {
        this.setActionError(redactSensitiveText(error instanceof Error ? error.message : '操作失败。'));
      });
    };
    return button;
  }

  private iconButton(parent: HTMLElement, icon: string, label: string, action: () => void | Promise<void>): HTMLButtonElement {
    const button = parent.createEl('button', { cls: 't3c-icon-btn', attr: { type: 'button', 'aria-label': label, title: label } });
    setIcon(button, icon);
    button.onclick = () => {
      void Promise.resolve().then(action).catch(error => {
        this.setActionError(redactSensitiveText(error instanceof Error ? error.message : '操作失败。'));
      });
    };
    return button;
  }

  private setActionError(message?: string): void {
    this.actionError = message;
    this.refreshControls();
  }

  private startRemoteProjectSelection(id: string): void {
    const selectionSeq = ++this.remoteProjectSelectionSeq;
    this.remoteProjectErrorId = undefined;
    this.remoteProjectErrorMessage = undefined;
    this.remoteProjectSwitching = true;
    this.remoteProjectSwitchingId = id;
    this.actionError = undefined;
    this.resetForRemoteProjectSelection();
    this.refreshControls();
    void this.ensureManager().selectRemoteProject(id).then(() => {
      if (selectionSeq !== this.remoteProjectSelectionSeq) return;
      this.remoteProjectSwitching = false;
      this.remoteProjectSwitchingId = undefined;
      this.remoteProjectErrorId = undefined;
      this.remoteProjectErrorMessage = undefined;
      this.actionError = undefined;
      this.ready = true;
      this.workspaceValidated = true;
      this.refreshControls();
    }).catch(error => {
      if (selectionSeq !== this.remoteProjectSelectionSeq) return;
      this.remoteProjectSwitching = false;
      this.remoteProjectSwitchingId = undefined;
      this.remoteProjectErrorId = id;
      this.remoteProjectErrorMessage = redactSensitiveText(error instanceof Error ? error.message : '远程项目选择失败。');
      this.actionError = undefined;
      this.refreshControls();
    });
  }

  private retryRemoteProjectSelection(): void {
    const id = this.remoteProjectErrorId;
    if (!id || this.remoteProjectSwitching) return;
    this.startRemoteProjectSelection(id);
  }

  backendChanged(): void {
    if (!this.visible) return;
    const nextKey = this.currentSessionKey();
    const projectChanged = Boolean(nextKey && this.lastProjectStorageKey && nextKey !== this.lastProjectStorageKey);
    this.resetForBackend(true, projectChanged);
  }

  private remoteProjectSelectionRequired(): boolean {
    return isRemoteServerUrl(this.plugin.settings.serverUrl)
      && !this.storeState.selectedRemoteProjectId;
  }

  private resetForRemoteProjectSelection(): void {
    this.backendRevision++;
    this.cachedThreads = [];
    this.threadsLoaded = true;
    this.olderRequest = undefined;
    this.olderError = undefined;
    this.lastSessionListSig = undefined;
    this.expandedTurnItems.clear();
    for (const tab of this.tabs) {
      this.abortTab(tab);
      tab.threadId = undefined;
      tab.thread = undefined;
      tab.sessionOrigin = 'new';
      tab.messages = [];
      tab.turnItems = [];
      tab.runtimeRequests = [];
      tab.contextUsage = undefined;
      tab.activeRunId = undefined;
      tab.threadError = undefined;
      tab.restoreNotice = undefined;
      tab.restoredThreadId = undefined;
      tab.busy = false;
      tab.checking = false;
      tab.submitting = false;
      tab.unread = false;
      tab.runStartedAt = undefined;
      tab.lastElapsedMs = undefined;
      tab.pendingFeedback.clear();
      tab.selectionRevision++;
    }
    this.syncActiveTabUI();
  }

  private resetForBackend(resetTabs: boolean, replaceWithSnapshot = false, startCheck = true): void {
    this.remoteProjectSelectionSeq++;
    this.remoteProjectErrorId = undefined;
    this.remoteProjectErrorMessage = undefined;
    this.remoteProjectSwitching = false;
    this.remoteProjectSwitchingId = undefined;
    this.backendRevision++;
    this.ready = false;
    this.workspaceValidated = false;
    this.actionError = undefined;
    this.cachedThreads = [];
    this.threadsLoaded = false;
    this.lastTabBadgesSig = undefined;
    this.lastSessionListSig = undefined;
    this.lastModelIconSig = undefined;
    this.lastSavedSnapshotSig = undefined;
    this.olderRequest = undefined;
    this.olderError = undefined;
    this.expandedTurnItems.clear();
    this.closeMention(false);
    this.closeReplyPalette();
    this.closePopovers(false);
    const defaultSel = configuredModels(this.plugin.settings)[0];
    for (const tab of this.tabs) this.abortTab(tab);
    if (resetTabs && replaceWithSnapshot) {
      this.nextTabNumber = 1;
      this.tabs = [];
      this.activeTabId = '';
      if (!this.restoreTabsFromSnapshot()) {
        const initial = this.createTab();
        this.tabs = [initial];
        this.activeTabId = initial.id;
      }
    } else if (resetTabs) {
      for (const tab of this.tabs) {
        tab.checking = false;
        tab.busy = false;
        tab.submitting = false;
        tab.threadId = undefined;
        tab.thread = undefined;
        tab.sessionOrigin = 'new';
        tab.messages = [];
        tab.turnItems = [];
        tab.runtimeRequests = [];
        tab.contextUsage = undefined;
        tab.pendingRuntimeMode = undefined;
        tab.activeRunId = undefined;
        tab.uncertainCommandId = undefined;
        tab.uncertainDraft = undefined;
        tab.uncertainNotes = undefined;
        tab.uncertainAnchoredRefs = undefined;
        tab.threadError = undefined;
        tab.restoreNotice = undefined;
        tab.restoredThreadId = undefined;
        tab.extraOptions = {};
        tab.selectionExplicit = false;
        tab.lastServerModelKey = undefined;
        tab.pendingFeedback.clear();
        tab.unread = false;
        tab.runStartedAt = undefined;
        tab.lastElapsedMs = undefined;
        tab.selection = defaultSel;
        tab.selectionRevision++;
      }
    } else {
      for (const tab of this.tabs) {
        tab.checking = false;
        tab.busy = false;
        tab.submitting = false;
      }
    }
    if (this.tabs.length === 0) {
      const initial = this.createTab();
      this.tabs = [initial];
      this.activeTabId = initial.id;
    }
    this.lastProjectStorageKey = this.currentSessionKey();
    this.syncActiveTabUI();
    if (startCheck) void this.check();
  }

  modelsChanged(): void {
    if (this.storeState.capabilities.supportsLiveCatalog && this.storeState.providers.length > 0) return;
    const entries = configuredModels(this.plugin.settings);
    for (const tab of this.tabs) {
      if (!tab.threadId) {
        tab.selection = entries[0];
        tab.selectionExplicit = false;
      }
    }
    if (this.openPopover === 'model') this.renderModelPopover();
    this.refreshControls();
  }

  private openNewTab(seed?: { draft?: string; notes?: NoteReference[]; selection?: ModelSelection }): void {
    const tab = this.createTab(seed);
    this.tabs.push(tab);
    this.activateTab(tab.id);
    this.scheduleSessionSnapshot();
  }

  private releaseTabThreadDetail(threadId?: string): void {
    if (!threadId) return;
    if (this.tabs.some(t => t.threadId === threadId)) return;
    this.backendManager?.store.removeThreadDetail(threadId);
  }

  private async closeTab(tabId: string): Promise<void> {
    if (this.tabs.length <= 1) return;
    const pendingTab = this.tabs.find(t => t.id === tabId);
    if (!pendingTab) return;
    const pendingDraft = pendingTab === this.activeTab ? this.draftEl.value : pendingTab.draft;
    if (pendingDraft.trim() || pendingTab.notes.length > 0 || pendingTab.anchoredRefs.length > 0) {
      const accepted = await this.requestConfirmation(
        '关闭未发送标签',
        '此标签有未发送的消息或笔记引用。关闭后这些内容将丢失。继续关闭？',
      );
      if (!accepted) return;
    }
    const index = this.tabs.findIndex(t => t.id === tabId);
    if (index < 0) return;
    const [removed] = this.tabs.splice(index, 1);
    removed.selectionRevision++;
    this.abortTab(removed);
    this.releaseTabThreadDetail(removed.threadId);
    if (removed.uncertainCommandId && !this.tabs.some(t => t.uncertainCommandId === removed.uncertainCommandId)) {
      this.backendManager?.store.clearPendingDispatch(removed.uncertainCommandId);
    }
    if (this.activeTabId === tabId) {
      const next = this.tabs[Math.min(index, this.tabs.length - 1)];
      this.activateTab(next.id);
    } else {
      this.renderTabBadges();
    }
    this.scheduleSessionSnapshot();
  }

  private activateTab(tabId: string, focusComposer = true): void {
    const target = this.tabs.find(t => t.id === tabId);
    if (!target) return;
    const current = this.tabs.find(t => t.id === this.activeTabId);
    if (current && current !== target) current.draft = this.draftEl.value;
    this.activeTabId = tabId;
    this.expandedTurnItems.clear();
    target.unread = false;
    this.closeMention(false);
    this.closePopovers(false);
    this.syncActiveTabUI();
    if (focusComposer) this.draftEl.focus();
    this.scheduleSessionSnapshot();
  }

  private selectTabFromNavigation(tabId: string): void {
    if (tabId !== this.activeTabId) this.activateTab(tabId, false);
    else if (this.openPopover === 'tabs') this.closePopovers(false);
    this.focusCurrentTab();
    this.revealTabBadge();
  }

  private focusCurrentTab(): void {
    this.tabBadgesEl.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus({ preventScroll: true });
  }

  private syncActiveTabUI(): void {
    const tab = this.activeTab;
    this.draftEl.value = tab.draft;
    this.autoResizeDraft();
    this.renderAttachments();
    this.renderDraftHint();
    this.renderMessages(tab.messages);
    this.renderTurnItems(tab.turnItems);
    this.renderApprovalCards(tab);
    this.updateRunTimer();
    this.refreshControls();
    this.scheduleContextRefresh();
  }

  private fitPopoverToViewport(panel: HTMLElement): void {
    panel.setCssProps({ '--t3c-popover-max-height': 'none' });
    if (typeof panel.getBoundingClientRect !== 'function') return;
    const rect = panel.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    const rootRect = typeof this.rootEl?.getBoundingClientRect === 'function'
      ? this.rootEl.getBoundingClientRect()
      : undefined;
    const minTop = Math.max(8, Math.ceil(rootRect?.top ?? 8) + 8);
    const available = Math.floor(rect.bottom - minTop);
    if (available > 0) {
      panel.setCssProps({ '--t3c-popover-max-height': `${Math.max(160, available)}px` });
    }
  }

  private createPopoverCloseButton(parent: HTMLElement, label: string): HTMLButtonElement {
    const close = this.iconButton(parent, 'x', `关闭${label}`, () => this.closePopovers(true));
    close.addClass('t3c-popover-close');
    return close;
  }

  private openPluginSettings(): void {
    this.closePopovers(false);
    const setting = (this.app as unknown as {
      setting?: { open(): void; openTabById?(id: string): void };
    }).setting;
    setting?.open();
    setting?.openTabById?.(this.plugin.manifest.id);
  }

  private togglePopover(target: 'history' | 'model' | 'usage' | 'perm' | 'capabilities' | 'skills' | 'tabs'): void {
    if (this.openPopover === target) {
      this.closePopovers(false);
      return;
    }
    this.closePopovers(false);
    this.openPopover = target;
    if (target === 'history') {
      this.historyPopover.hidden = false;
      this.historyBtn.addClass('is-active');
      this.historyBtn.setAttribute('aria-expanded', 'true');
      this.renderSessionLists();
      void this.refreshThreadList(true);
      this.historySearchInput.focus();
      this.fitPopoverToViewport(this.historyPopover);
    } else if (target === 'model') {
      this.modelFilterQuery = '';
      const activeThreadSel = this.activeTab.threadId ? this.activeTab.thread?.providerInstanceId : undefined;
      this.browseProvider = activeThreadSel ?? this.activeTab.selection?.provider ?? this.getModelGroups()[0]?.provider ?? '';
      this.modelPopover.hidden = false;
      this.modelChipBtn.addClass('is-open');
      this.modelChipBtn.setAttribute('aria-expanded', 'true');
      this.renderModelPopover('initial');
      this.fitPopoverToViewport(this.modelPopover);
    } else if (target === 'usage') {
      this.usagePopover.hidden = false;
      this.usageOpener = this.usageChipBtn;
      this.contextDetails.open = !this.contextWarning.hidden;
      this.usageChipBtn.addClass('is-open');
      this.usageChipBtn.setAttribute('aria-expanded', 'true');
      this.renderUsagePopover();
      this.fitPopoverToViewport(this.usagePopover);
      (this.usagePopover.querySelector<HTMLElement>('a, button') ?? this.usagePopover).focus();
    } else if (target === 'perm') {
      this.permPopover.hidden = false;
      this.permChipBtn.addClass('is-open');
      this.permChipBtn.setAttribute('aria-expanded', 'true');
      this.renderPermPopover();
      this.fitPopoverToViewport(this.permPopover);
      (this.permPopover.querySelector('button')
        ?? this.permPopover.querySelector('a')
        ?? this.permPopover).focus();
    } else if (target === 'capabilities') {
      this.capabilitiesPopover.hidden = false;
      this.capabilitiesBtn.addClass('is-open');
      this.capabilitiesBtn.setAttribute('aria-expanded', 'true');
      this.capabilitiesSnapshotQuery = '';
      this.renderCapabilitiesPopover();
      this.fitPopoverToViewport(this.capabilitiesPopover);
      (this.capabilitiesPopover.querySelector('input')
        ?? this.capabilitiesPopover.querySelector('button')
        ?? this.capabilitiesPopover).focus?.();
    } else if (target === 'tabs') {
      this.tabOverflowPopover.hidden = false;
      this.tabOverflowBtn.addClass('is-open');
      this.tabOverflowBtn.setAttribute('aria-expanded', 'true');
      this.renderTabOverflowPopover(true);
    } else {
      this.skillsPopover.hidden = false;
      this.skillsBtn.addClass('is-open');
      this.skillsBtn.setAttribute('aria-expanded', 'true');
      this.renderSkillsPopover();
      this.fitPopoverToViewport(this.skillsPopover);
      (this.skillsPopover.querySelector('button') ?? this.skillsPopover).focus();
    }
  }

  private closePopovers(restoreFocus: boolean): void {
    const prev = this.openPopover;
    this.openPopover = null;
    if (this.contextModeMenuOpen) {
      this.contextModeMenuOpen = false;
      this.renderContextInspector();
    }
    this.historyPopover.hidden = true;
    this.modelPopover.hidden = true;
    this.usagePopover.hidden = true;
    this.permPopover.hidden = true;
    this.capabilitiesPopover.hidden = true;
    this.skillsPopover.hidden = true;
    this.tabOverflowPopover.hidden = true;
    this.historyBtn.removeClass('is-active');
    this.modelChipBtn.removeClass('is-open');
    this.usageChipBtn.removeClass('is-open');
    this.permChipBtn.removeClass('is-open');
    this.capabilitiesBtn.removeClass('is-open');
    this.skillsBtn.removeClass('is-open');
    this.tabOverflowBtn.removeClass('is-open');
    this.historyBtn.setAttribute('aria-expanded', 'false');
    this.modelChipBtn.setAttribute('aria-expanded', 'false');
    this.usageChipBtn.setAttribute('aria-expanded', 'false');
    this.permChipBtn.setAttribute('aria-expanded', 'false');
    this.capabilitiesBtn.setAttribute('aria-expanded', 'false');
    this.skillsBtn.setAttribute('aria-expanded', 'false');
    this.tabOverflowBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus && prev) {
      const focusTarget = prev === 'history' ? this.historyBtn
        : prev === 'model' ? this.modelChipBtn
          : prev === 'usage' ? (this.usageOpener === this.contextWarning && !this.contextWarning.hidden
            ? this.contextWarning : this.usageChipBtn)
            : prev === 'perm' ? this.permChipBtn
              : prev === 'capabilities' ? this.capabilitiesBtn
                : prev === 'tabs' ? this.tabOverflowBtn
                  : this.skillsBtn;
      focusTarget.focus();
    }
  }

  private renderTabOverflowPopover(opening = false): void {
    const panel = this.tabOverflowPopover;
    const focused = panel.ownerDocument.activeElement;
    const restore = !opening && panel.contains(focused);
    const focusedId = restore ? focused?.getAttribute('data-tab-id') : null;
    const cursorId = focusedId && this.tabs.some(tab => tab.id === focusedId) ? focusedId : this.activeTabId;
    panel.empty();
    const head = panel.createDiv({ cls: 't3c-popover-head' });
    head.createEl('strong', { text: '全部标签' });
    const close = this.createPopoverCloseButton(head, '全部标签');
    const list = panel.createDiv({ cls: 't3c-tab-overflow-list' });
    const rows: HTMLButtonElement[] = [];
    let cursor: HTMLButtonElement | undefined;
    for (const [index, tab] of this.tabs.entries()) {
      const title = this.tabDisplayTitle(tab);
      const status = resolveTabBadgeStatus({
        status: tab.thread?.status, pendingRequestCount: tab.thread?.pendingRequestCount, unread: tab.unread,
      });
      const label = { idle: '', running: '运行中', action: '待处理', error: '失败', done: '未读' }[status];
      const row = this.button(list, label ? `${label} · ${title}` : title, () => this.selectTabFromNavigation(tab.id));
      rows.push(row);
      row.addClass('t3c-tab-overflow-row');
      row.setAttribute('data-tab-id', tab.id);
      row.setAttribute('tabindex', tab.id === cursorId ? '0' : '-1');
      if (tab.id === cursorId) cursor = row;
      if (tab.id === this.activeTabId) {
        row.addClass('is-current');
        row.setAttribute('aria-current', 'true');
      }
      row.onkeydown = event => {
        const next = tabNavigationIndex(event, index, rows.length, 'vertical');
        if (next === undefined) return;
        cursor?.setAttribute('tabindex', '-1');
        cursor = rows[next];
        cursor.setAttribute('tabindex', '0');
        cursor.focus();
      };
    }
    this.fitPopoverToViewport(panel);
    if (restore && focused?.classList.contains('t3c-popover-close')) close.focus();
    else if (opening || restore) (cursor ?? panel).focus();
  }

  private renderCapabilitiesPopover(): void {
    const panel = this.capabilitiesPopover;
    panel.empty();
    const head = panel.createDiv({ cls: 't3c-cap-head' });
    const headTitle = head.createEl('strong', { text: 'T3 能力边界' });
    headTitle.addClass('t3c-popover-title');
    head.createSpan({ cls: 't3c-cap-muted', text: '只读 · 不在此安装或修改 MCP' });
    this.createPopoverCloseButton(head, 'T3 能力边界');
    const diagnostics = panel.createDiv({
      cls: 't3c-connection-diagnostics',
      attr: { 'aria-label': this.connectionDiagnosticsLabel() },
    });
    diagnostics.setText(this.connectionDiagnosticsLabel());
    const tab = this.activeTab;
    const providerId = tab.thread?.providerInstanceId ?? tab.selection?.provider;
    const provider = this.storeState.providers.find(item => item.instanceId === providerId);
    if (!provider) {
      panel.createEl('p', { cls: 't3c-empty-msg', text: '当前 provider 能力未知：T3 server 未暴露或尚未连接。' });
    } else {
      panel.createEl('p', {
        cls: 't3c-cap-provider',
        text: `${provider.displayName} · ${provider.instanceId} · ${provider.status}`,
      });
      const section = (title: string, count: number, rows: Array<[string, string]>, empty: string) => {
        const group = panel.createDiv({ cls: 't3c-cap-group' });
        const titleEl = group.createDiv({ cls: 't3c-cap-title' });
        titleEl.createSpan({ text: title });
        titleEl.createSpan({ cls: 't3c-cap-count', text: String(count) });
        if (rows.length === 0) group.createEl('p', { cls: 't3c-cap-muted', text: empty });
        for (const [name, description] of rows.slice(0, 40)) {
          const row = group.createDiv({ cls: 't3c-cap-row' });
          row.createSpan({ cls: 't3c-cap-name', text: name });
          if (description) row.createSpan({ cls: 't3c-cap-desc', text: description });
        }
      };
      section(
        'Skills',
        provider.skills?.length ?? 0,
        (provider.skills ?? []).map(skill => [
          `/${skill.name}`,
          [skill.description, skill.scope, skill.enabled === false ? '已禁用' : ''].filter(Boolean).join(' · '),
        ]),
        '服务端未暴露 Skills；插件不会猜测或伪造。',
      );
      section(
        'Slash commands',
        provider.slashCommands?.length ?? 0,
        (provider.slashCommands ?? []).map(command => [
          `/${command.name}`,
          [command.description, command.hint].filter(Boolean).join(' · '),
        ]),
        '服务端未暴露 Slash commands。',
      );
      section(
        'MCP servers',
        provider.mcpExposed ? 1 : 0,
        provider.mcpExposed ? [['T3 MCP', '由 T3 管理；插件只读展示']] : [],
        '当前 RPC 契约未暴露 MCP server 列表；请以 T3 Code 为准。',
      );
      section(
        'Tools',
        provider.toolsExposed ? 1 : 0,
        provider.toolsExposed ? [['T3 tools', '由 T3 管理']] : [],
        '当前 RPC 契约未暴露完整 tools 列表；Obsidian 原生工具桥仍在可行性验证中（Issue #60）。',
      );
      const snapshots = provider.workspaceSnapshots ?? [];
      if (snapshots.length > 0) {
        const group = panel.createDiv({ cls: 't3c-cap-group' });
        const titleEl = group.createDiv({ cls: 't3c-cap-title' });
        titleEl.createSpan({ text: 'Workspace snapshots' });
        titleEl.createSpan({ cls: 't3c-cap-count', text: String(snapshots.length) });
        const adapter = this.app.vault.adapter;
        const vaultPath = adapter instanceof FileSystemAdapter ? adapter.getBasePath() : '';
        const currentWorkspace = vaultPath;
        const normalize = (value: string) => value.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
        const currentKey = normalize(currentWorkspace);
        const query = this.capabilitiesSnapshotQuery.trim().toLowerCase();
        const matches = (cwd: string) => !query || cwd.toLowerCase().includes(query);
        const renderSnapshotRow = (snapshot: (typeof snapshots)[number], isCurrent: boolean) => {
          const row = group.createDiv({ cls: isCurrent ? 't3c-cap-row t3c-cap-snapshot is-current' : 't3c-cap-row t3c-cap-snapshot', attr: { title: snapshot.cwd } });
          const top = row.createDiv({ cls: 't3c-cap-snapshot-top' });
          top.createEl('code', { cls: 't3c-cap-snapshot-path', text: shortenWorkspacePath(snapshot.cwd) });
          if (isCurrent) top.createSpan({ cls: 't3c-cap-badge', text: '当前' });
          row.createSpan({ cls: 't3c-cap-desc', text: `${snapshot.skillCount} skills · ${snapshot.slashCommandCount} commands` });
        };
        const search = group.createEl('input', {
          cls: 't3c-cap-search',
          attr: { type: 'search', placeholder: '搜索工作区…', 'aria-label': '搜索工作区' },
        });
        search.value = this.capabilitiesSnapshotQuery;
        search.oninput = () => {
          this.capabilitiesSnapshotQuery = search.value;
          this.renderCapabilitiesPopover();
          const next = this.capabilitiesPopover.querySelector<HTMLInputElement>('.t3c-cap-search');
          next?.focus();
          next?.setSelectionRange(next.value.length, next.value.length);
          this.fitPopoverToViewport(this.capabilitiesPopover);
        };
        const visible = snapshots.filter(snapshot => matches(snapshot.cwd));
        if (query) {
          for (const snapshot of visible) renderSnapshotRow(snapshot, normalize(snapshot.cwd) === currentKey);
          if (visible.length === 0) group.createEl('p', { cls: 't3c-cap-muted', text: '没有匹配的工作区' });
        } else {
          const current = snapshots.find(snapshot => normalize(snapshot.cwd) === currentKey);
          const others = snapshots.filter(snapshot => snapshot !== current);
          if (current) {
            renderSnapshotRow(current, true);
          } else if (currentWorkspace) {
            const row = group.createDiv({ cls: 't3c-cap-row t3c-cap-snapshot is-current', attr: { title: currentWorkspace } });
            const top = row.createDiv({ cls: 't3c-cap-snapshot-top' });
            top.createEl('code', { cls: 't3c-cap-snapshot-path', text: shortenWorkspacePath(currentWorkspace) });
            top.createSpan({ cls: 't3c-cap-badge', text: '当前' });
            row.createSpan({ cls: 't3c-cap-desc', text: '当前工作区尚未生成 T3 快照' });
          }
          if (others.length > 0) {
            const details = group.createEl('details', { cls: 't3c-cap-others' });
            details.createEl('summary', { text: `显示其他 ${others.length} 个工作区` });
            for (const snapshot of others) renderSnapshotRow(snapshot, false);
          }
        }
      }
    }
    const foot = panel.createDiv({ cls: 't3c-cap-foot' });
    foot.createSpan({ text: 'Skills/MCP 生命周期由 T3 Code 管理；本面板不含 token 或认证 secret。' });
    const open = foot.createEl('a', {
      text: '在 T3 Code 中配置 ↗',
      attr: { href: 'https://app.t3.codes', target: '_blank', rel: 'noopener noreferrer' },
    });
    open.onclick = event => {
      event.preventDefault();
      window.open('https://app.t3.codes', '_blank', 'noopener,noreferrer');
    };
  }

  private connectionDiagnosticsLabel(): string {
    const serverVersion = this.storeState.connectionServerVersion;
    const protocolVersion = this.storeState.connectionProtocolVersion;
    const runtime = serverVersion ? `T3 Code ${serverVersion}` : 'T3 Code 未连接';
    const protocol = protocolVersion ? `协议 v${protocolVersion}` : '协议未知';
    return `${runtime} · ${protocol} · 插件 ${this.plugin.manifest.version}`;
  }

  private renderSkillsPopover(): void {
    const panel = this.skillsPopover;
    panel.empty();
    const head = panel.createDiv({ cls: 't3c-cap-head' });
    const headTitle = head.createEl('strong', { text: '知识工作 Skills' });
    headTitle.addClass('t3c-popover-title');
    head.createSpan({ cls: 't3c-cap-muted', text: '复用 T3 Skills，不另造 DSL' });
    this.createPopoverCloseButton(head, '知识工作 Skills');
    panel.createEl('p', {
      cls: 't3c-cap-muted',
      text: '选择后会把工作流 prompt 放入输入框，并显示本轮 Context Pack；产出写入仍需 Diff 审批。',
    });
    const installedCount = KNOWLEDGE_WORK_SKILLS.filter(skill => this.installedSkillIds.has(skill.id)).length;
    for (const skill of KNOWLEDGE_WORK_SKILLS) {
      const installed = this.installedSkillIds.has(skill.id);
      const card = panel.createDiv({ cls: installed ? 't3c-skill-card is-installed' : 't3c-skill-card' });
      const row = card.createEl('button', {
        cls: 't3c-skill-row',
        attr: { type: 'button', 'aria-label': `使用工作流 ${skill.displayName}` },
      });
      const top = row.createDiv({ cls: 't3c-skill-top' });
      top.createSpan({ cls: 't3c-skill-name', text: `/${skill.name}` });
      top.createSpan({ cls: 't3c-skill-label', text: skill.displayName });
      top.createSpan({
        cls: installed ? 't3c-skill-status is-installed' : 't3c-skill-status',
        text: installed ? '已安装' : '未安装',
      });
      row.createSpan({ cls: 't3c-skill-desc', text: skill.description });
      row.onclick = () => this.useKnowledgeSkill(skill.id);
      const details = card.createEl('details', { cls: 't3c-skill-details' });
      details.createEl('summary', { text: '输入、依赖与输出' });
      const contract = details.createDiv({ cls: 't3c-skill-contract' });
      contract.createDiv({ text: `输入：${skill.inputs.join(' / ')}` });
      contract.createDiv({ text: '依赖本轮 Context Pack；计划工具（上游未接入）：' + skill.tools.join(', ') });
      contract.createDiv({ text: `输出：${skill.output}` });
    }
    const foot = panel.createDiv({ cls: 't3c-skill-install-row' });
    foot.createSpan({
      cls: 't3c-skill-install-status',
      text: this.skillInstallChecked ? `已安装 ${installedCount}/${KNOWLEDGE_WORK_SKILLS.length} 个 SKILL.md` : '正在检查安装状态…',
    });
    const install = foot.createEl('button', {
      cls: 't3c-skill-install',
      text: installedCount === KNOWLEDGE_WORK_SKILLS.length
        ? '重新安装 3 个 SKILL.md'
        : `安装 ${KNOWLEDGE_WORK_SKILLS.length - installedCount} 个 SKILL.md 到 T3 工作区`,
      attr: { type: 'button' },
    });
    install.onclick = () => { void this.installKnowledgeSkills(); };
    if (!this.skillInstallChecked) void this.refreshInstalledSkills();
  }

  private async refreshInstalledSkills(): Promise<void> {
    if (this.skillInstallChecked) return;
    this.skillInstallChecked = true;
    const rerender = () => {
      if (this.openPopover === 'skills') {
        this.renderSkillsPopover();
        this.fitPopoverToViewport(this.skillsPopover);
      }
    };
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) {
      rerender();
      return;
    }
    const workspace = this.backendManager?.getResolvedWorkspaceRoot() ?? adapter.getBasePath();
    try {
      const ids = await installedBundledKnowledgeSkillIds(workspace);
      this.installedSkillIds = new Set(ids);
    } catch {
      // Detection is best-effort; installation still reports its own result.
    } finally {
      rerender();
    }
  }

  private async installKnowledgeSkills(): Promise<void> {
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) {
      this.setActionError('当前 Vault 不是本地文件系统，无法安装 Skills。');
      return;
    }
    const workspace = this.backendManager?.getResolvedWorkspaceRoot() ?? adapter.getBasePath();
    const accepted = await this.requestConfirmation(
      '安装知识工作 Skills',
      `将把 3 个 SKILL.md 写入：\n${workspace}\\.agents\\skills\\<skill>\\SKILL.md\n\n`
      + '只覆盖 T3-Codian 内置的同名文件；不会修改笔记。是否继续？',
    );
    if (!accepted) return;
    try {
      const written = await installBundledKnowledgeSkills(workspace);
      this.installedSkillIds = new Set(KNOWLEDGE_WORK_SKILLS.map(skill => skill.id));
      this.skillInstallChecked = true;
      new Notice(`已安装 ${written.length} 个知识工作 Skills。新会话会重新扫描工作区。`);
      this.renderSkillsPopover();
      this.fitPopoverToViewport(this.skillsPopover);
    } catch (error) {
      this.setActionError(error instanceof Error ? error.message : 'Skills 安装失败。');
    }
  }

  private useKnowledgeSkill(id: string): void {
    const skill = knowledgeSkill(id);
    if (!skill) return;
    const tab = this.activeTab;
    if (tab.submitting) return;
    if (this.draftEl.value.trim() && !this.draftEl.value.includes(skill.prompt)) {
      this.draftEl.value = `${this.draftEl.value.trim()}\n\n${skill.prompt}`;
    } else {
      this.draftEl.value = skill.prompt;
    }
    tab.draft = this.draftEl.value;
    tab.contextMode = skill.contextMode;
    tab.contextOrigin = 'manual';
    if (skill.contextMode === 'active' || skill.contextMode === 'related') tab.includeCurrentNote = true;
    this.closePopovers(false);
    this.autoResizeDraft();
    this.refreshSendButton();
    this.scheduleSessionSnapshot();
    this.scheduleContextRefresh();
    this.draftEl.focus();
  }

  private toggleGroupMode(): void {
    this.groupMode = this.groupMode === 'time' ? 'inbox' : 'time';
    const text = this.groupMode === 'time' ? '时间' : 'Inbox';
    this.historyGroupBtn.setText(text);
    this.wideGroupBtn.setText(`${text} ▾`);
    this.renderSessionLists();
  }

  private async refreshThreadList(force = false): Promise<void> {
    if (!this.visible) return;
    const rev = this.backendRevision;
    const tab = this.activeTab;
    const selectionRevision = tab.selectionRevision;
    const isCurrent = () => this.visible && rev === this.backendRevision;
    if (!force && this.threadsLoaded) {
      this.renderSessionLists();
      return;
    }
    try {
      await this.resolveVaultPath();
      if (!isCurrent()) return;
      const list = await this.ensureManager().refreshThreads(isCurrent);
      if (!isCurrent() || !this.ready) return;
      this.cachedThreads = list;
      this.threadsLoaded = true;
      this.renderSessionLists();
    } catch {
      if (this.isStaleTab(tab, rev, selectionRevision)) return;
      if (this.openPopover === 'history') {
        this.lastSessionListSig = undefined;
        this.historyListEl.empty();
        this.historyListEl.createEl('p', { cls: 't3c-empty-msg', text: '读取会话失败。请检查本地 T3 Code 连接。' });
      }
    }
  }

  private renderSessionLists(): void {
    const activeTab = this.activeTab;
    const older = this.storeState.olderSettled;
    const olderLoading = Boolean(this.olderRequest);
    const sig = [
      this.openPopover === 'history' ? '1' : '0',
      this.threadsLoaded ? '1' : '0',
      this.historyQuery,
      this.groupMode,
      activeTab.threadId ?? '',
      activeTab.submitting ? '1' : '0',
      activeTab.checking ? '1' : '0',
      older ? `${older.before}:${older.asOfSequence}:${older.count}` : '',
      olderLoading ? '1' : '0',
      this.olderError ?? '',
      ...this.cachedThreads.map(t => `${t.threadId}:${t.title}:${t.status}:${t.pendingRequestCount ?? 0}:${t.updatedAt ?? ''}:${t.settled ? 1 : 0}:${t.pinned ? 1 : 0}:${t.snoozed ? 1 : 0}:${t.archived ? 1 : 0}:${t.providerInstanceId ?? ''}:${t.model ?? ''}:${(t.tags ?? []).join(',')}`),
    ].join('\u0000');
    if (this.lastSessionListSig === sig) return;
    this.lastSessionListSig = sig;

    const filtered = filterThreads(this.cachedThreads, this.historyQuery);
    const groups = groupThreads(filtered, this.groupMode);
    const remainingOlder = older ? Math.max(0, older.count) : 0;
    const showOlderLoader = this.storeState.capabilities.supportsOlderSettled === true
      && this.groupMode === 'time'
      && !this.historyQuery.trim()
      && older !== undefined
      && (remainingOlder > 0 || olderLoading || Boolean(this.olderError));
    const renderInto = (container: HTMLElement) => {
      container.empty();
      if (!this.threadsLoaded) {
        container.createEl('p', { cls: 't3c-empty-msg', text: '正在读取会话…' });
        return;
      }
      if (this.historyQuery.trim() && remainingOlder > 0) {
        container.createEl('p', { cls: 't3c-empty-msg', text: `仅搜索已加载会话，还有 ${remainingOlder} 条未加载。` });
      }
      if (!groups.length) {
        container.createEl('p', { cls: 't3c-empty-msg', text: this.historyQuery.trim() ? '无匹配会话。' : '此项目还没有会话。' });
        if (this.historyQuery.trim()) {
          this.button(container, '清除筛选', () => {
            this.setHistoryQuery('');
            (container === this.wideListEl ? this.wideSearchInput : this.historySearchInput).focus();
          }).addClass('t3c-clear-filter');
        } else if (container === this.historyListEl) {
          this.button(container, '开始新会话', () => {
            this.closePopovers(false);
            void this.switchThread(undefined);
          }).addClass('t3c-history-new-btn');
        }
      }
      for (const group of groups) {
        container.createDiv({ cls: 't3c-group-label', text: group.label });
        for (const thread of group.threads) {
          const btn = this.button(container, '', () => this.switchThread(thread));
          btn.addClass('t3c-session-row');
          btn.disabled = activeTab.submitting || activeTab.checking;
          btn.title = [thread.title, thread.providerInstanceId, thread.model].filter(Boolean).join(' · ');
          const top = btn.createDiv({ cls: 't3c-session-row-top' });
          top.createSpan({ cls: 't3c-session-title', text: thread.title });
          const status = resolveTabBadgeStatus({ status: thread.status, pendingRequestCount: thread.pendingRequestCount });
          if (status !== 'idle') {
            top.createSpan({
              cls: 't3c-session-dot',
              attr: { 'data-status': status, 'aria-label': `状态：${status}` },
            });
          }
          const metaParts = [
            this.groupMode === 'inbox' && thread.pinned ? '置顶' : '',
            thread.snoozed ? '稍后提醒' : '',
            [thread.providerInstanceId, thread.model].filter(Boolean).join(' · '),
            formatRelativeTime(thread.updatedAt ?? thread.createdAt),
          ].filter(Boolean);
          if (metaParts.length > 0) {
            btn.createDiv({ cls: 't3c-session-meta', text: metaParts.join(' · ') });
          }
          const tags = (thread.tags ?? []).filter(tag => tag.trim());
          if (tags.length > 0) {
            const visibleTags = tags.slice(0, 2);
            const tagText = visibleTags.map(tag => `#${tag.replace(/^#/, '')}`).join(' ')
              + (tags.length > visibleTags.length ? ` +${tags.length - visibleTags.length}` : '');
            btn.createDiv({
              cls: 't3c-session-tags',
              text: tagText,
              attr: { title: tags.map(tag => `#${tag.replace(/^#/, '')}`).join(' ') },
            });
          }
          if (thread.threadId === activeTab.threadId) btn.setAttribute('aria-current', 'true');
        }
      }
      if (showOlderLoader) {
        const olderArea = container.createDiv({ cls: 't3c-older-area' });
        if (this.olderError) {
          olderArea.createEl('p', { cls: 't3c-older-error', text: `加载更早会话失败：${this.olderError}` });
        }
        const loadBtn = this.button(
          olderArea,
          olderLoading
            ? '正在加载更早会话…'
            : this.olderError
              ? '重试加载更早会话'
              : `加载更早会话（还有 ${remainingOlder} 条）`,
          () => this.loadOlderThreads(),
        );
        loadBtn.addClass('t3c-load-older-btn');
        loadBtn.disabled = olderLoading;
      }
    };
    if (this.openPopover === 'history') renderInto(this.historyListEl);
    renderInto(this.wideListEl);
  }

  private async loadOlderThreads(): Promise<void> {
    const info = this.storeState.olderSettled;
    if (!info || this.olderRequest) return;
    const request = Symbol();
    this.olderRequest = request;
    this.olderError = undefined;
    this.renderSessionLists();
    try {
      await this.ensureManager().loadOlderThreads({
        before: info.before,
        limit: 20,
        ...(info.threadId ? { threadId: info.threadId } : {}),
      });
    } catch (error) {
      if (!this.visible || this.olderRequest !== request || error instanceof LifecycleSupersededError) return;
      this.olderError = redactSensitiveText(error instanceof Error ? error.message : '加载更早会话失败。');
    } finally {
      if (this.olderRequest === request) {
        this.olderRequest = undefined;
        if (this.visible) this.renderSessionLists();
      }
    }
  }

  private async attachThreadStream(
    tab: SidebarTab,
    threadId: string,
    rev: number,
    selectionRevision: number,
    waitForSync = false,
  ): Promise<void> {
    this.abortTab(tab);
    let initialError: string | undefined;
    let resolvedSync = false;
    let resolveSync: (() => void) | undefined;
    const syncPromise = waitForSync && this.storeState.capabilities.supportsStreaming
      ? new Promise<void>(resolve => {
        const timer = window.setTimeout(() => {
          if (!resolvedSync) {
            resolvedSync = true;
            resolve();
          }
        }, 2500);
        resolveSync = () => {
          if (resolvedSync) return;
          resolvedSync = true;
          window.clearTimeout(timer);
          resolve();
        };
      })
      : undefined;

    const sub = await this.ensureManager().openThread(threadId, event => {
      if (this.isStaleTab(tab, rev, selectionRevision)) {
        resolveSync?.();
        return;
      }
      if (event.type === 'thread.detail') {
        tab.threadError = undefined;
        this.syncTabFromDetail(tab, event.detail);
        this.updateRunTimer();
        this.refreshControls();
        if (event.detail.synchronized) resolveSync?.();
      } else if (event.type === 'error') {
        initialError = event.message;
        tab.busy = false;
        tab.runStartedAt = undefined;
        tab.threadError = redactSensitiveText(event.message);
        this.updateRunTimer();
        this.refreshControls();
        resolveSync?.();
      }
    });
    if (this.isStaleTab(tab, rev, selectionRevision)) {
      resolveSync?.();
      sub.unsubscribe();
      return;
    }
    if (initialError) {
      resolveSync?.();
      sub.unsubscribe();
      throw new Error(initialError);
    }
    tab.threadSub = sub;
    if (syncPromise) await syncPromise;
  }

  private async switchThread(thread?: CliThread, keepDraft = false): Promise<void> {
    const tab = this.activeTab;
    if (!this.ready || this.remoteProjectSelectionRequired() || tab.submitting || tab.checking || (thread && thread.threadId === tab.threadId)) return;
    const rev = this.backendRevision;
    const currentDraft = this.draftEl.value;
    const currentNotes = [...tab.notes];
    const currentAnchored = [...tab.anchoredRefs];
    this.abortTab(tab);
    tab.selectionRevision++;
    const selectionRevision = tab.selectionRevision;
    tab.busy = false;
    tab.unread = false;
    tab.runStartedAt = undefined;
    tab.lastElapsedMs = undefined;
    const prevThreadId = tab.threadId;
    const prevKey = prevThreadId ?? NEW_SESSION_KEY;
    const nextKey = thread?.threadId ?? NEW_SESSION_KEY;
    let nextDraft = keepDraft ? currentDraft : '';
    let nextNotes: NoteReference[] = keepDraft ? currentNotes : [];
    let nextAnchored: AnchoredContextRef[] = keepDraft ? currentAnchored : [];
    if (keepDraft) {
      // Carry the draft into the new session while keeping a recoverable copy under the previous key.
      if (prevKey !== nextKey && (currentDraft.trim() || currentNotes.length > 0 || currentAnchored.length > 0)) {
        tab.stashedDrafts.set(prevKey, {
          draft: currentDraft,
          notes: currentNotes,
          anchoredRefs: currentAnchored,
          ...(tab.thread ? { thread: tab.thread } : {}),
        });
        if (!tab.stashedDrafts.has(nextKey)) {
          tab.draftHint = { key: prevKey, title: prevKey === NEW_SESSION_KEY ? '新会话' : (tab.thread?.title ?? '上一个会话') };
        }
      }
    } else if (prevKey !== nextKey) {
      if (currentDraft.trim() || currentNotes.length > 0 || currentAnchored.length > 0) {
        tab.stashedDrafts.set(prevKey, {
          draft: currentDraft,
          notes: currentNotes,
          anchoredRefs: currentAnchored,
          ...(tab.thread ? { thread: tab.thread } : {}),
        });
        tab.draftHint = { key: prevKey, title: prevKey === NEW_SESSION_KEY ? '新会话' : (tab.thread?.title ?? '上一个会话') };
      }
      const parked = tab.stashedDrafts.get(nextKey);
      if (parked) {
        nextDraft = parked.draft;
        nextNotes = parked.notes;
        nextAnchored = parked.anchoredRefs ?? [];
        tab.stashedDrafts.delete(nextKey);
        if (tab.draftHint?.key === nextKey) tab.draftHint = undefined;
      }
    } else {
      nextDraft = currentDraft;
      nextNotes = currentNotes;
      nextAnchored = currentAnchored;
    }
    tab.restoredThreadId = undefined;
    tab.restoreNotice = undefined;
    tab.thread = thread;
    tab.threadId = thread?.threadId;
    tab.sessionOrigin = thread ? 'existing' : 'new';
    tab.knowledgeBinding = { mode: 'none' };
    tab.contextDirty = true;
    tab.contextBuildSeq += 1;
    tab.contextPack = undefined;
    if (thread) {
      tab.selection = thread.providerInstanceId && thread.model
        ? { provider: thread.providerInstanceId, model: thread.model }
        : undefined;
      tab.extraOptions = {};
      tab.selectionExplicit = false;
      tab.lastServerModelKey = this.serverModelKey(thread);
      this.restoreKnowledgeBindingForThread(tab, thread);
    } else {
      tab.selection = configuredModels(this.plugin.settings)[0];
      tab.extraOptions = {};
      tab.selectionExplicit = false;
      tab.lastServerModelKey = undefined;
    }
    this.releaseTabThreadDetail(prevThreadId);
    this.expandedTurnItems.clear();
    tab.draft = nextDraft;
    tab.notes = nextNotes;
    tab.anchoredRefs = nextAnchored;
    tab.messages = [];
    tab.turnItems = [];
    tab.runtimeRequests = [];
    tab.contextUsage = undefined;
    tab.pendingRuntimeMode = undefined;
    tab.activeRunId = undefined;
    tab.uncertainCommandId = undefined;
    tab.uncertainDraft = undefined;
    tab.uncertainNotes = undefined;
    tab.uncertainAnchoredRefs = undefined;
    tab.threadError = undefined;
    this.closeMention(false);
    this.closePopovers(false);
    this.syncActiveTabUI();
    this.draftEl.focus();
    if (!thread) {
      if (this.ready) this.setActionError(undefined);
      this.renderSessionLists();
      return;
    }
    tab.checking = true;
    this.refreshControls();
    try {
      await this.attachThreadStream(tab, thread.threadId, rev, selectionRevision);
      if (!this.isStaleTab(tab, rev, selectionRevision)) {
        this.renderSessionLists();
      }
    } catch (error) {
      if (this.isStaleTab(tab, rev, selectionRevision)) return;
      tab.threadError = redactSensitiveText(error instanceof Error ? error.message : '无法恢复会话。');
      this.refreshControls();
    } finally {
      if (rev === this.backendRevision) {
        tab.checking = false;
        if (this.visible && this.tabs.includes(tab)) this.refreshControls();
      }
    }
  }

  private toBackendModelSelection(sel: ModelSelection, extra: Record<string, string | boolean>): BackendModelSelection {
    const options: Array<{ id: string; value: string | boolean }> = [];
    if (sel.option) {
      const sep = sel.option.indexOf('=');
      if (sep > 0) {
        options.push({ id: sel.option.slice(0, sep), value: sel.option.slice(sep + 1) });
      }
    }
    for (const [id, value] of Object.entries(extra)) {
      if (!options.some(o => o.id === id)) {
        options.push({ id, value });
      }
    }
    return {
      instanceId: sel.provider,
      model: sel.model,
      ...(options.length > 0 ? { options } : {}),
    };
  }

  private async applyModelSelection(tab: SidebarTab, nextSel: ModelSelection, nextExtra: Record<string, string | boolean>, focusKey: string): Promise<void> {
    const rev = this.backendRevision;
    const selectionRevision = tab.selectionRevision;
    if (tab.threadId) {
      await this.ensureManager().setModelSelection(tab.threadId, this.toBackendModelSelection(nextSel, nextExtra));
      if (this.isStaleTab(tab, rev, selectionRevision)) return;
      if (tab.thread) {
        tab.thread = { ...tab.thread, providerInstanceId: nextSel.provider, model: nextSel.model };
      }
    }
    tab.selection = nextSel;
    tab.extraOptions = nextExtra;
    tab.selectionExplicit = true;
    this.renderModelPopover(focusKey);
    this.refreshControls();
  }

  private getEffectiveTabSelection(tab: SidebarTab): ModelSelection | undefined {
    if (tab.threadId && tab.thread?.providerInstanceId && tab.thread.model) {
      const opt = tab.selection?.provider === tab.thread.providerInstanceId && tab.selection.model === tab.thread.model
        ? tab.selection.option
        : undefined;
      return { provider: tab.thread.providerInstanceId, model: tab.thread.model, ...(opt ? { option: opt } : {}) };
    }
    return tab.selection;
  }

  private renderModelPopover(focusTarget?: string): void {
    const panel = this.modelPopover;
    panel.empty();
    const tab = this.activeTab;
    const caps = this.storeState.capabilities;

    if (tab.threadId && !caps.supportsMidThreadModelSwitch) {
      const locked = panel.createDiv({ cls: 't3c-mp-locked' });
      locked.createEl('strong', { text: '当前会话模型已固定' });
      locked.createEl('p', { text: '当前 T3 Code RPC 会话不支持在已有会话中切换模型；可以保留草稿并新开会话。' });
      const btn = this.button(locked, '带着草稿新开会话', async () => {
        await this.switchThread(undefined, true);
        if (!this.activeTab.threadId) {
          this.togglePopover('model');
        }
      });
      btn.addClass('t3c-solid-btn');
      btn.disabled = !this.ready || tab.submitting || tab.checking;
      if (focusTarget === 'initial') (btn.disabled ? panel : btn).focus();
      return;
    }

    const groups = this.getModelGroups();
    const activeSel = this.getEffectiveTabSelection(tab);
    if (!groups.some(g => g.provider === this.browseProvider)) {
      this.browseProvider = activeSel?.provider ?? groups[0]?.provider ?? '';
    }

    let focusElement: HTMLElement | null = null;
    const agentsCol = panel.createDiv({ cls: 't3c-mp-agents', attr: { role: 'toolbar', 'aria-label': 'Agent 实例' } });
    for (const group of groups) {
      const label = formatAgentLabel(group.provider, group.displayName);
      const btn = agentsCol.createEl('button', {
        cls: 't3c-mp-agent-btn',
        attr: {
          type: 'button',
          'aria-label': label,
          'data-provider': group.provider,
          'aria-pressed': String(group.provider === this.browseProvider),
          title: label,
        },
      });
      renderAgentIcon(btn, {
        provider: group.provider,
        driver: group.driver,
        displayName: group.displayName,
      });
      btn.onclick = () => {
        this.browseProvider = group.provider;
        this.renderModelPopover(`agent:${group.provider}`);
      };
      if (focusTarget === `agent:${group.provider}`) focusElement = btn;
    }

    const modelsCol = panel.createDiv({ cls: 't3c-mp-models' });
    const head = modelsCol.createDiv({ cls: 't3c-mp-col-head' });
    head.createSpan({ text: '模型' });
    const filterInput = head.createEl('input', {
      cls: 't3c-mp-filter',
      attr: { type: 'search', placeholder: '过滤模型…', 'aria-label': '过滤模型', title: '↑↓ 选择 · Enter 确认 · Esc 关闭' },
    });
    filterInput.value = this.modelFilterQuery;
    if (caps.supportsProviderRefresh) {
      const refreshBtn = this.iconButton(head, 'refresh-cw', '刷新模型目录', async () => {
        await this.ensureManager().refreshProviders();
        this.renderModelPopover('refresh');
      });
      refreshBtn.addClass('t3c-mp-refresh');
    }
    if (focusTarget === 'initial' || focusTarget === 'filter') focusElement = filterInput;
    const modelList = modelsCol.createDiv({ cls: 't3c-mp-list' });

    const effortsCol = panel.createDiv({ cls: 't3c-mp-efforts' });
    const isBrowsingOtherAgent = Boolean(activeSel && this.browseProvider !== activeSel.provider);
    effortsCol.toggleClass('is-inert', isBrowsingOtherAgent);
    effortsCol.setAttribute('aria-disabled', String(isBrowsingOtherAgent));
    effortsCol.createDiv({ cls: 't3c-mp-col-head', text: '思考' });
    const effortList = effortsCol.createDiv({ cls: 't3c-mp-list' });

    const configuredEntries = configuredModels(this.plugin.settings);
    const selectModelItem = async (item: ModelCatalogItem) => {
      const hasBare = caps.supportsLiveCatalog
        ? Boolean(item.defaultSelection)
        : configuredEntries.some(e => e.provider === item.provider && e.model === item.model && !e.option);
      const nextSel = hasBare ? item.defaultSelection : (item.efforts[0]?.selection ?? item.defaultSelection);
      await this.applyModelSelection(tab, nextSel, {}, `model:${item.provider}:${item.model}`);
    };
    const renderModelsList = () => {
      modelList.empty();
      const group = groups.find(g => g.provider === this.browseProvider) ?? groups[0];
      const q = this.modelFilterQuery.trim().toLowerCase();
      const models = (group?.models ?? []).filter(m => !q || `${m.model} ${m.name ?? ''} ${m.subtitle}`.toLowerCase().includes(q));
      const missingCurrent = !q && group && activeSel && group.provider === activeSel.provider
        && !(group.models ?? []).some(m => m.model === activeSel.model);
      if (missingCurrent) {
        const warning = modelList.createDiv({ cls: 't3c-mp-missing-card', attr: { role: 'status' } });
        warning.createEl('p', {
          cls: 't3c-mp-missing',
          text: `当前模型 ${activeSel.model} 未在目录中找到，请重新选择。`,
        });
        const actions = warning.createDiv({ cls: 't3c-mp-missing-actions' });
        const recommended = (group.models ?? []).find(item => item.isDefault) ?? models[0];
        if (recommended) {
          const recommendBtn = this.button(actions, `使用推荐模型 ${recommended.model}`, async () => {
            await selectModelItem(recommended);
          });
          recommendBtn.addClass('t3c-mp-recommend-btn');
          recommendBtn.disabled = !this.ready || tab.submitting || tab.checking;
        }
        const settingsBtn = this.button(actions, '打开设置', () => this.openPluginSettings());
        settingsBtn.addClass('t3c-mp-settings-btn');
        if (!recommended && focusTarget === 'initial') focusElement = settingsBtn;
      }
      for (const item of models) {
        const isSelected = activeSel?.provider === item.provider && activeSel?.model === item.model;
        const row = this.button(modelList, '', async () => {
          await selectModelItem(item);
        });
        row.addClass('t3c-mp-model-row');
        row.setAttribute('aria-pressed', String(isSelected));
        row.setAttribute('data-model', item.model);
        if (isSelected) row.addClass('is-selected');
        const top = row.createDiv({ cls: 't3c-mp-model-top' });
        if (isSelected) top.createSpan({ cls: 't3c-mp-check', text: '✓', attr: { 'aria-hidden': 'true' } });
        top.createSpan({ cls: 't3c-mp-model-name', text: item.model });
        row.createSpan({ cls: 't3c-mp-model-sub', text: item.subtitle });
        if (focusTarget === `model:${item.provider}:${item.model}`) focusElement = row;
      }
      if (!models.length) {
        modelList.createEl('p', { cls: 't3c-empty-msg', text: '无匹配模型' });
        if (q) {
          const clearBtn = modelList.createEl('button', { text: '清除筛选', type: 'button' });
          clearBtn.onclick = () => {
            this.modelFilterQuery = '';
            filterInput.value = '';
            renderModelsList();
            filterInput.focus();
          };
          clearBtn.addClass('t3c-mp-clear-filter');
        }
      }
    };

    filterInput.oninput = () => {
      this.modelFilterQuery = filterInput.value;
      renderModelsList();
    };
    filterInput.onkeydown = event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const rows = Array.from(modelList.querySelectorAll<HTMLButtonElement>('.t3c-mp-model-row:not(:disabled)'));
      if (rows.length === 0) return;
      event.preventDefault();
      const active = rows.indexOf(filterInput.ownerDocument.activeElement as HTMLButtonElement);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = active < 0
        ? (delta > 0 ? 0 : rows.length - 1)
        : (active + delta + rows.length) % rows.length;
      rows[next]?.focus();
    };
    renderModelsList();

    const activeGroup = groups.find(g => g.provider === activeSel?.provider);
    const activeItem: ModelCatalogItem | undefined = activeGroup?.models.find(m => m.model === activeSel?.model);
    if (activeItem && (activeItem.efforts.length > 0 || (activeItem.extraOptions?.length ?? 0) > 0)) {
      const hasBare = !caps.supportsLiveCatalog && configuredEntries.some(
        e => e.provider === activeItem.provider && e.model === activeItem.model && !e.option,
      );
      if (hasBare) {
        const defBtn = this.button(effortList, '默认', async () => {
          if (isBrowsingOtherAgent) return;
          await this.applyModelSelection(tab, activeItem.defaultSelection, tab.extraOptions, 'effort:default');
        });
        defBtn.addClass('t3c-mp-effort-row');
        defBtn.disabled = isBrowsingOtherAgent;
        defBtn.setAttribute('aria-pressed', String(!activeSel?.option));
        if (!activeSel?.option) defBtn.addClass('is-selected');
        if (focusTarget === 'effort:default' && !defBtn.disabled) focusElement = defBtn;
      }
      for (const eff of activeItem.efforts) {
        const row = effortList.createEl('button', { cls: 't3c-mp-effort-row', attr: { type: 'button', 'aria-pressed': String(activeSel?.option === eff.option) } });
        row.disabled = isBrowsingOtherAgent;
        if (activeSel?.option === eff.option) row.addClass('is-selected');
        const bars = row.createSpan({ cls: 't3c-bars', attr: { 'aria-hidden': 'true' } });
        for (let i = 1; i <= 4; i++) {
          const bar = bars.createSpan();
          if (i <= eff.bars) bar.addClass('is-on');
        }
        row.createSpan({ text: eff.label });
        row.onclick = () => {
          if (isBrowsingOtherAgent) return;
          void this.applyModelSelection(tab, eff.selection, tab.extraOptions, `effort:${eff.option}`)
            .catch(err => this.setActionError(redactSensitiveText(err instanceof Error ? err.message : '切换思考度失败。')));
        };
        if (focusTarget === `effort:${eff.option}` && !row.disabled) focusElement = row;
      }

      if (activeItem.extraOptions?.length) {
        const extraWrap = effortList.createDiv({ cls: 't3c-mp-extra' });
        for (const opt of activeItem.extraOptions) {
          if (opt.type === 'boolean') {
            const currentVal = typeof tab.extraOptions[opt.id] === 'boolean'
              ? Boolean(tab.extraOptions[opt.id])
              : Boolean(opt.currentValue);
            const optBtn = this.button(extraWrap, `${opt.label}: ${currentVal ? '开' : '关'}`, async () => {
              if (isBrowsingOtherAgent || !activeSel) return;
              const nextExtra = { ...tab.extraOptions, [opt.id]: !currentVal };
              await this.applyModelSelection(tab, activeSel, nextExtra, `extra:${opt.id}`);
            });
            optBtn.addClass('t3c-mp-extra-btn');
            optBtn.disabled = isBrowsingOtherAgent;
            optBtn.setAttribute('aria-pressed', String(currentVal));
            if (currentVal) optBtn.addClass('is-selected');
          }
        }
      }
    } else {
      effortList.createEl('p', {
        cls: 't3c-empty-msg',
        text: caps.supportsLiveCatalog ? '当前模型无思考选项' : '可在设置添加模型与思考预设',
      });
    }
    if (focusTarget) (focusElement ?? panel).focus();
  }

  private renderUsagePopover(): void {
    // Provider events can arrive while the user is inspecting or removing a source.
    const panel = this.usageSummary;
    panel.empty();
    const tab = this.activeTab;
    const caps = this.storeState.capabilities;
    const addActions = (block: HTMLElement, onStartThread?: () => void, includeThreadLink = true) => {
      const actions = block.createDiv({ cls: 't3c-usage-actions' });
      if (onStartThread) {
        const start = this.button(actions, '开始新对话', onStartThread);
        start.addClass('t3c-usage-action');
      }
      const settings = this.button(actions, '打开设置', () => this.openPluginSettings());
      settings.addClass('t3c-usage-action');
      const link = includeThreadLink ? this.safeThreadLink(tab.thread) : undefined;
      if (link) {
        const anchor = actions.createEl('a', {
          text: '在 T3 Code 中查看用量 ↗',
          href: link,
          attr: { target: '_blank', rel: 'noopener noreferrer' },
        });
        anchor.addClass('t3c-usage-action');
      }
    };

    const ctxBlock = panel.createDiv({ cls: 't3c-usage-block' });
    const ctxHead = ctxBlock.createDiv({ cls: 't3c-usage-section' });
    ctxHead.createSpan({ text: '上下文窗口（当前会话）' });
    if (!caps.supportsContextUsage) {
      ctxHead.createSpan({ cls: 't3c-muted-inline', text: '当前 RPC 服务暂未提供数据' });
      ctxBlock.createDiv({
        cls: 't3c-muted-note',
        text: '当前 RPC 服务未返回上下文窗口用量；收到服务端的下一条回复后可能自动出现。',
      });
      addActions(ctxBlock);
    } else {
      const ctxInfo = formatContextUsage(tab.contextUsage);
      ctxHead.createSpan({ cls: 't3c-usage-val', text: ctxInfo.shortLabel });
      for (const line of ctxInfo.detailLines) {
        ctxBlock.createDiv({ cls: 't3c-muted-note', text: line });
      }
      if (ctxInfo.shortLabel === '—') {
        if (!tab.threadId) {
          ctxBlock.createDiv({ cls: 't3c-muted-note', text: '尚未开始会话：发送第一条消息后，这里会显示真实的上下文窗口用量。' });
          addActions(ctxBlock, () => { this.closePopovers(false); this.draftEl.focus(); });
        } else {
          ctxBlock.createDiv({ cls: 't3c-muted-note', text: 'Provider 尚未上报本轮用量；收到下一条回复后可能自动出现。' });
          addActions(ctxBlock);
        }
      }
    }

    const activeProviderId = this.getEffectiveTabSelection(tab)?.provider;
    const provider = this.storeState.providers.find(p => p.instanceId === activeProviderId)
      ?? this.storeState.providers.find(p => p.enabled && p.status === 'ready');
    const quota = provider?.quota;
    if (caps.supportsQuotaUsage && quota && quota.status !== 'unsupported' && quota.status !== 'unknown') {
      const block = panel.createDiv({ cls: 't3c-usage-block' });
      block.createEl('strong', { text: '账号额度' });
      for (const entry of formatQuotaSummary(quota)) {
        const row = block.createDiv({ cls: 't3c-usage-section' });
        row.createSpan({ text: entry.label });
        row.createSpan({ text: entry.value });
      }
    }
  }

  private renderPermPopover(): void {
    const panel = this.permPopover;
    panel.empty();
    const tab = this.activeTab;
    const caps = this.storeState.capabilities;
    const currentMode = tab.thread?.runtimeMode ?? this.newSessionRuntimeMode(tab);
    const activeProvider = this.storeState.providers.find(
      p => p.instanceId === (tab.thread?.providerInstanceId ?? tab.selection?.provider),
    );
    const allowedModes = activeProvider?.supportedRuntimeModes.length
      ? new Set(activeProvider.supportedRuntimeModes)
      : undefined;

    const head = panel.createDiv({ cls: 't3c-popover-head' });
    head.createEl('strong', { text: '运行权限' });
    this.createPopoverCloseButton(head, '运行权限');
    const canSwitchExisting = caps.supportsRuntimeModeSwitch && Boolean(tab.threadId);
    const canPreselectNew = caps.supportsRuntimeModeSwitch && !tab.threadId;

    for (const mode of RUNTIME_MODES) {
      if (allowedModes && !allowedModes.has(mode.id)) continue;
      const isCurrent = mode.id === currentMode;

      if (canSwitchExisting || canPreselectNew) {
        const rev = this.backendRevision;
        const selectionRevision = tab.selectionRevision;
        const btn = this.button(panel, '', async () => {
          if (tab.threadId) {
            await this.ensureManager().setRuntimeMode(tab.threadId, mode.id);
            if (this.isStaleTab(tab, rev, selectionRevision)) return;
            if (tab.thread) tab.thread = { ...tab.thread, runtimeMode: mode.id };
          } else {
            tab.pendingRuntimeMode = mode.id;
          }
          this.renderPermPopover();
          this.refreshControls();
        });
        btn.addClass('t3c-perm-row', 'is-interactive');
        btn.setAttribute('aria-pressed', String(isCurrent));
        if (isCurrent) btn.addClass('is-current');
        setIcon(btn.createSpan({ cls: 't3c-perm-row-ico' }), mode.icon);
        const copy = btn.createDiv({ cls: 't3c-perm-row-copy' });
        const head = copy.createDiv({ cls: 't3c-perm-row-title', text: mode.label });
        if (isCurrent) head.createSpan({ cls: 't3c-perm-badge', text: tab.threadId ? '当前生效' : '新会话使用' });
        copy.createDiv({ cls: 't3c-perm-row-desc', text: mode.description });
      } else {
        const row = panel.createDiv({ cls: 't3c-perm-row' });
        if (isCurrent) row.addClass('is-current');
        setIcon(row.createSpan({ cls: 't3c-perm-row-ico' }), mode.icon);
        const copy = row.createDiv({ cls: 't3c-perm-row-copy' });
        const head = copy.createDiv({ cls: 't3c-perm-row-title', text: mode.label });
        if (isCurrent) head.createSpan({ cls: 't3c-perm-badge', text: tab.threadId ? '当前生效' : '默认' });
        copy.createDiv({ cls: 't3c-perm-row-desc', text: mode.description });
      }
    }

    let note: string;
    if (canPreselectNew) {
      note = '默认「需要审批」，可按需切换用于即将创建的新会话。';
    } else if (canSwitchExisting) {
      note = '点击可即时切换当前会话运行权限。';
    } else if (!tab.threadId) {
      note = '当前为新会话：当前连接不支持预设运行权限，创建会话后在此显示实测状态。';
    } else {
      note = '权限由 T3 Code 项目设置控制，侧栏仅显示实测状态。';
    }
    panel.createEl('p', { cls: 't3c-muted-note', text: note });
    const link = this.safeThreadLink(tab.thread);
    if (link) {
      panel.createEl('a', { text: '在 T3 Code 中调整权限 ↗', href: link, attr: { target: '_blank', rel: 'noopener noreferrer' } });
    }
  }

  private safeThreadLink(thread?: CliThread): string | undefined {
    const link = thread?.link;
    return link && /^https:\/\/app\.t3\.codes\/threads\//i.test(link) ? link : undefined;
  }

  private async resolveVaultPath(): Promise<string> {
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) throw new Error('无法取得当前知识库的本地目录。');
    const vaultPath = adapter.getBasePath();
    try {
      return await resolveAccessibleWorkspacePath(vaultPath);
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
        ? `（${error.code}）` : '';
      throw new Error(`无法访问当前知识库目录${code}。`, { cause: error });
    }
  }

  private currentSessionKey(): string | undefined {
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) return undefined;
    return buildProjectStorageKey({ vaultPath: adapter.getBasePath() });
  }

  private restoreTabsFromSnapshot(): boolean {
    const key = this.currentSessionKey();
    if (!key) return false;
    const loader = (this.plugin as unknown as { getSessionSnapshot?: (storageKey: string) => unknown }).getSessionSnapshot;
    if (typeof loader !== 'function') return false;
    let raw: unknown;
    try {
      raw = loader.call(this.plugin, key);
    } catch {
      return false;
    }
    const snapshot = sanitizeSessionSnapshot(raw, key);
    if (!snapshot) return false;
    const liveNotes = new Map<string, TFile>();
    try {
      for (const file of this.app.vault.getMarkdownFiles()) liveNotes.set(file.path, file);
    } catch {
      // Keep placeholders until the Vault can resolve each path again.
    }
    const tabs: SidebarTab[] = [];
    for (const saved of snapshot.tabs) {
      const tab = this.createTab({
        draft: saved.draft,
        selection: saved.selection,
        contextOrigin: 'restored',
        sessionOrigin: saved.threadId ? 'restored' : 'new',
        ...(saved.includeCurrentNote !== undefined ? { includeCurrentNote: saved.includeCurrentNote } : {}),
        ...(saved.contextMode ? { contextMode: saved.contextMode } : {}),
        ...(saved.relationDepth ? { relationDepth: saved.relationDepth } : {}),
        ...(saved.excludedContextPaths ? { excludedContextPaths: saved.excludedContextPaths } : {}),
        ...(saved.knowledgeBinding ? { knowledgeBinding: saved.knowledgeBinding } : {}),
      });
      if (saved.threadId) {
        tab.threadId = saved.threadId;
        tab.restoredThreadId = saved.threadId;
      }
      tab.notes = saved.notePaths.map(path => liveNotes.get(path) ?? { path });
      tab.anchoredRefs = (saved.anchoredRefs ?? [])
        .map(ref => ({ path: ref.path, kind: ref.kind, anchor: ref.anchor }));
      if (saved.selection) {
        tab.selection = saved.selection;
        tab.selectionExplicit = Boolean(saved.selectionExplicit);
        tab.extraOptions = saved.extraOptions ? { ...saved.extraOptions } : {};
      }
      tabs.push(tab);
    }
    if (tabs.length === 0) return false;
    this.tabs = tabs;
    this.nextTabNumber = tabs.length + 1;
    const active = Math.min(Math.max(0, snapshot.activeIndex), tabs.length - 1);
    this.activeTabId = tabs[active].id;
    this.lastProjectStorageKey = snapshot.key;
    return true;
  }

  private buildSessionSnapshot() {
    const key = this.currentSessionKey();
    if (!key) return undefined;
    const activeIndex = Math.max(0, this.tabs.findIndex(tab => tab.id === this.activeTabId));
    const tabs: PersistedTabSnapshot[] = this.tabs.map(tab => {
      const draft = tab === this.activeTab && this.visible ? this.draftEl.value : tab.draft;
      return {
        ...(tab.threadId ? { threadId: tab.threadId } : {}),
        draft,
        notePaths: tab.notes.map(file => file.path),
        ...(tab.excludedContextPaths.size > 0
          ? { excludedContextPaths: [...tab.excludedContextPaths] } : {}),
        ...(tab.anchoredRefs.length > 0 ? { anchoredRefs: tab.anchoredRefs.map(ref => ({ ...ref })) } : {}),
        includeCurrentNote: tab.includeCurrentNote,
        contextMode: tab.contextMode,
        relationDepth: tab.relationDepth,
        ...(tab.knowledgeBinding.mode !== 'none' ? { knowledgeBinding: { ...tab.knowledgeBinding } } : {}),
        ...(tab.selection ? { selection: tab.selection } : {}),
        ...(Object.keys(tab.extraOptions).length > 0 ? { extraOptions: { ...tab.extraOptions } } : {}),
        ...(tab.selectionExplicit ? { selectionExplicit: true } : {}),
      };
    });
    return sanitizeSessionSnapshot({
      version: 1,
      key,
      updatedAt: Date.now(),
      activeIndex,
      tabs,
    }, key, { maxDraftChars: Number.POSITIVE_INFINITY });
  }

  /** Synchronously captures and returns the current snapshot for callers that persist it themselves. */
  captureSessionSnapshot() {
    window.clearTimeout(this.snapshotTimer);
    this.snapshotTimer = undefined;
    return this.buildSessionSnapshot();
  }

  /** Immediately persists the current tab/draft snapshot (used on close). */
  async flushSessionSnapshot(): Promise<void> {
    window.clearTimeout(this.snapshotTimer);
    this.snapshotTimer = undefined;
    await this.saveSessionSnapshot().catch(() => undefined);
  }

  private scheduleSessionSnapshot(): void {
    if (!this.visible) return;
    window.clearTimeout(this.snapshotTimer);
    this.snapshotTimer = window.setTimeout(() => {
      this.snapshotTimer = undefined;
      void this.saveSessionSnapshot().catch(() => undefined);
    }, SNAPSHOT_DEBOUNCE_MS);
  }

  private async saveSessionSnapshot(): Promise<void> {
    if (this.tabs.length === 0) return;
    const snapshot = this.buildSessionSnapshot();
    if (!snapshot) return;
    const signature = `${snapshot.key}\u0000${snapshot.activeIndex}\u0000${JSON.stringify(snapshot.tabs)}`;
    if (signature === this.lastSavedSnapshotSig) return;
    const saver = (this.plugin as unknown as {
      saveSessionSnapshot?: (storageKey: string, value: unknown) => Promise<void>;
    }).saveSessionSnapshot;
    if (typeof saver !== 'function') return;
    this.lastSavedSnapshotSig = signature;
    try {
      await saver.call(this.plugin, snapshot.key, snapshot);
    } catch {
      this.lastSavedSnapshotSig = undefined;
    }
  }

  private pruneMissingRestoredThreads(): void {
    if (!this.threadsLoaded) return;
    for (const tab of this.tabs) {
      const restoredId = tab.restoredThreadId;
      if (!restoredId) continue;
      tab.restoredThreadId = undefined;
      if (tab.threadId !== restoredId) continue;
      if (this.cachedThreads.some(thread => thread.threadId === restoredId)) continue;
      tab.threadId = undefined;
      tab.thread = undefined;
      tab.sessionOrigin = 'new';
      tab.restoreNotice = '上次恢复的会话已不存在，已保留草稿；发送消息将创建新会话。';
    }
  }

  private async check(force = false, keepChecking = false): Promise<void> {
    const tab = this.activeTab;
    if (!force && (tab.checking || tab.submitting || (this.ready && tab.busy))) return;
    const rev = this.backendRevision;
    const tabRevisions = new Map(this.tabs.map(t => [t, t.selectionRevision]));
    const manager = this.ensureManager();
    tab.checking = true;
    this.workspaceValidated = false;
    this.actionError = undefined;
    this.refreshControls();

    try {
      const vaultPath = await this.resolveVaultPath();
      if (!this.visible || rev !== this.backendRevision) return;
      await manager.connect(vaultPath);
      if (!this.visible || rev !== this.backendRevision) return;
      this.workspaceValidated = true;
      this.ready = true;
      this.actionError = undefined;
      this.cachedThreads = manager.store.getSnapshot().threads;
      this.threadsLoaded = true;
      const projectSelected = !this.remoteProjectSelectionRequired();
      if (projectSelected) this.pruneMissingRestoredThreads();
      this.scheduleSessionSnapshot();
      this.renderSessionLists();
      if (projectSelected) {
        for (const candidate of this.tabs) {
          if (!candidate.threadId && !candidate.submitting) {
            candidate.busy = false;
            candidate.runStartedAt = undefined;
          }
        }
        for (const [target, expectedSelRev] of tabRevisions) {
          if (!target.threadId || this.isStaleTab(target, rev, expectedSelRev)) continue;
          try {
            await this.attachThreadStream(target, target.threadId, rev, expectedSelRev);
          } catch (error) {
            if (!this.isStaleTab(target, rev, expectedSelRev)) {
              target.threadError = redactSensitiveText(error instanceof Error ? error.message : '无法恢复会话。');
            }
          }
        }
      }
    } catch (error) {
      if (!this.visible || rev !== this.backendRevision) return;
      this.workspaceValidated = false;
      this.ready = false;
      for (const candidate of this.tabs) {
        if (!candidate.submitting) {
          candidate.busy = false;
          candidate.runStartedAt = undefined;
        }
      }
      this.actionError = redactSensitiveText(error instanceof Error ? error.message : '无法检查 T3 连接。');
    } finally {
      if (!keepChecking && rev === this.backendRevision) {
        tab.checking = false;
        if (this.visible) this.refreshControls();
      }
    }
  }

  private async retryFromBanner(): Promise<void> {
    const tab = this.activeTab;
    if (tab.checking) return;
    const rev = this.backendRevision;
    const selectionRevision = tab.selectionRevision;
    const isCurrent = () => !this.isStaleTab(tab, rev, selectionRevision);
    if (tab.uncertainCommandId) {
      const cmdId = tab.uncertainCommandId;
      const manager = this.ensureManager();
      tab.checking = true;
      this.refreshControls();
      try {
        if (!this.ready || manager.store.getSnapshot().connectionPhase !== 'connected-rpc') {
          await this.check(true, true);
        }
        if (!isCurrent()) return;
        if (!this.ready || manager.store.getSnapshot().connectionPhase !== 'connected-rpc') return;
        const res = await manager.retryPendingDispatch(cmdId, isCurrent);
        if (!isCurrent()) return;
        const originalDraft = tab.uncertainDraft;
        const originalNotes = tab.uncertainNotes ?? [];
        const originalAnchoredRefs = tab.uncertainAnchoredRefs ?? [];
        tab.uncertainCommandId = undefined;
        tab.uncertainDraft = undefined;
        tab.uncertainNotes = undefined;
        tab.uncertainAnchoredRefs = undefined;
        tab.threadId = res.threadId;
        const liveDraft = tab === this.activeTab ? this.draftEl.value : tab.draft;
        tab.draft = liveDraft;
        if (originalDraft !== undefined && tab.draft === originalDraft) {
          tab.draft = '';
          if (tab === this.activeTab) this.draftEl.value = '';
        }
        tab.notes = tab.notes.filter(note => !originalNotes.includes(note));
        tab.anchoredRefs = tab.anchoredRefs.filter(ref => !originalAnchoredRefs.includes(ref));
        if (tab === this.activeTab) this.renderAttachments();
        tab.contextDirty = true;
        this.scheduleSessionSnapshot();
        this.scheduleContextRefresh();
        this.actionError = undefined;
        await this.attachThreadStream(tab, res.threadId, rev, selectionRevision);
        void manager.refreshThreads(isCurrent).catch(() => undefined);
      } catch (error) {
        if (!isCurrent()) return;
        if (!manager.store.getSnapshot().pendingDispatches.has(cmdId)) {
          tab.uncertainCommandId = undefined;
          tab.uncertainDraft = undefined;
          tab.uncertainNotes = undefined;
          tab.uncertainAnchoredRefs = undefined;
        }
        throw error;
      } finally {
        if (rev === this.backendRevision) {
          tab.checking = false;
          if (this.visible && this.tabs.includes(tab)) this.refreshControls();
        }
      }
      return;
    }
    if (tab.threadError && tab.threadId && this.ready) {
      tab.checking = true;
      tab.threadError = undefined;
      this.refreshControls();
      try {
        await this.attachThreadStream(tab, tab.threadId, rev, selectionRevision);
        if (isCurrent()) {
          this.renderSessionLists();
        }
      } catch (error) {
        if (!isCurrent()) return;
        tab.threadError = redactSensitiveText(error instanceof Error ? error.message : '无法恢复会话。');
      } finally {
        if (rev === this.backendRevision) {
          tab.checking = false;
          if (this.visible && this.tabs.includes(tab)) this.refreshControls();
        }
      }
      return;
    }
    await this.check();
  }

  private async stopCurrentRun(): Promise<void> {
    const tab = this.activeTab;
    if (!tab.threadId || !tab.busy) return;
    await this.ensureManager().stopThread(tab.threadId, tab.activeRunId);
  }

  private note(): MarkdownView | undefined {
    const view = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)?.view;
    return view instanceof MarkdownView && view.file ? view : undefined;
  }

  private openMention(start: number): void {
    const tab = this.activeTab;
    if (tab.submitting) return;
    this.mentionStart = start;
    this.mentionOpen = true;
    this.filterMention('');
  }

  private syncMentionFromInput(): void {
    const value = this.draftEl.value;
    if (this.pendingMentionAt !== undefined) {
      const start = this.pendingMentionAt;
      this.pendingMentionAt = undefined;
      if (value[start] === '@') {
        this.openMention(start);
        return;
      }
    }
    if (!this.mentionOpen) return;
    const cursor = this.draftEl.selectionStart;
    if (cursor <= this.mentionStart || value[this.mentionStart] !== '@') {
      this.closeMention(false);
      return;
    }
    const query = value.slice(this.mentionStart + 1, cursor);
    const anchoredQuery = /^(#|\^|section:|block:|backlink:|backlinks:|link:|outgoing:)/i.test(query);
    if (/[\n]/.test(query) || (!anchoredQuery && /\s/.test(query))) {
      this.closeMention(false);
      return;
    }
    if (query !== this.mentionQuery) this.filterMention(query);
  }

  private filterMention(query: string): void {
    const tab = this.activeTab;
    const attached = new Set(tab.notes.map(note => note.path));
    const activePath = this.note()?.file?.path;
    this.mentionQuery = query;
    this.mentionItems = searchVaultMentionsSync(this.app, query, attached);
    if (activePath) {
      this.mentionItems = [...this.mentionItems].sort((a, b) => {
        return Number(b.path === activePath) - Number(a.path === activePath) || b.score - a.score;
      });
    }
    this.mentionSelectedIndex = 0;
    this.renderMentionPopover();
    const seq = ++this.mentionSearchSeq;
    if (query.trim().length >= 2) {
      void searchVaultMentions(this.app, query, attached).then(items => {
        if (seq !== this.mentionSearchSeq || !this.mentionOpen) return;
        const ordered = activePath
          ? [...items].sort((a, b) => Number(b.path === activePath) - Number(a.path === activePath) || b.score - a.score)
          : items;
        this.mentionItems = ordered;
        this.mentionSelectedIndex = Math.min(this.mentionSelectedIndex, Math.max(0, ordered.length - 1));
        this.renderMentionPopover();
      }).catch(() => undefined);
    }
  }

  private setMentionAria(): void {
    const active = this.mentionOpen && this.mentionItems.length > 0
      ? `t3c-mention-opt-${this.mentionSelectedIndex}`
      : undefined;
    const combobox = this.draftEl.parentElement;
    if (!combobox) return;
    combobox.setAttribute('aria-expanded', String(this.mentionOpen));
    if (active) combobox.setAttribute('aria-activedescendant', active);
    else combobox.removeAttribute('aria-activedescendant');
  }

  private activeNoteFullyIncluded(tab: SidebarTab): string | undefined {
    const { path, selection } = this.noteReference(tab);
    if (!path || !tab.includeCurrentNote || selection || tab.excludedContextPaths.has(path)) return undefined;
    return path;
  }

  private renderMentionPopover(): void {
    const panel = this.mentionPopoverEl;
    if (!panel) return;
    panel.empty();
    panel.hidden = !this.mentionOpen;
    this.setMentionAria();
    if (!this.mentionOpen) return;
    const activePath = this.note()?.file?.path;
    const implicitlyIncluded = this.activeNoteFullyIncluded(this.activeTab);
    if (this.mentionItems.length === 0) {
      panel.createEl('p', { cls: 't3c-empty-msg', text: '没有匹配的笔记' });
    } else {
      this.mentionItems.forEach((item, index) => {
        const selected = index === this.mentionSelectedIndex;
        const row = panel.createEl('button', {
          cls: selected ? 't3c-mention-item is-selected' : 't3c-mention-item',
          attr: {
            type: 'button',
            id: `t3c-mention-opt-${index}`,
            role: 'option',
            'aria-selected': String(selected),
            'data-path': item.path,
          },
        });
        row.createSpan({ cls: 't3c-mention-title', text: item.basename });
        if (item.kind === 'section' || item.kind === 'block') {
          row.createSpan({ cls: 't3c-mention-kind', text: item.kind === 'section' ? '标题' : '块' });
        } else if (implicitlyIncluded && item.path === implicitlyIncluded) {
          row.createSpan({ cls: 't3c-mention-included', text: '已包含' });
        }
        const meta = [
          item.path,
          item.kind === 'section' || item.kind === 'block' ? item.anchor : '',
          activePath && item.path === activePath ? '当前笔记' : '',
          item.reasons.map(mentionReason).join(' · '),
        ].filter(Boolean).join(' · ');
        row.createSpan({ cls: 't3c-mention-path', text: meta });
        if (item.snippet) row.createSpan({ cls: 't3c-mention-snippet', text: item.snippet });
        row.onclick = () => this.chooseMention(item);
      });
    }
    const anchoredQuery = /^(#|\^|section:|block:|backlink:|backlinks:|link:|outgoing:)/i.test(this.mentionQuery);
    const bodyRangeHint = this.mentionQuery.trim().length >= 2 && !anchoredQuery
      ? '正文匹配会检查最近 120 篇笔记 · ' : '';
    panel.createDiv({
      cls: 't3c-mention-foot',
      text: `${bodyRangeHint}${this.mentionItems.length > 0 ? '↑↓ 选择 · Enter/Tab 挂载 · @#标题 · @^块 · Esc 关闭' : '@#标题 或 @^块 可精确引用 · Esc 关闭'}`,
    });
  }

  private moveMentionSelection(delta: number): void {
    if (this.mentionItems.length === 0) return;
    this.mentionSelectedIndex = (this.mentionSelectedIndex + delta + this.mentionItems.length) % this.mentionItems.length;
    this.renderMentionPopover();
  }

  private closeMention(restoreFocus: boolean): void {
    const wasOpen = this.mentionOpen;
    this.mentionOpen = false;
    this.pendingMentionAt = undefined;
    this.mentionQuery = '';
    this.mentionItems = [];
    this.mentionSelectedIndex = 0;
    if (this.mentionPopoverEl) {
      this.mentionPopoverEl.hidden = true;
      this.mentionPopoverEl.empty();
    }
    if (this.draftEl) this.setMentionAria();
    if (restoreFocus && wasOpen) this.draftEl.focus();
  }

  private chooseMention(match: MentionMatch): void {
    const tab = this.activeTab;
    if (tab.submitting) return;
    const file = this.app.vault.getAbstractFileByPath(match.path);
    if (!isMarkdownFile(file)) return;
    const value = this.draftEl.value;
    const cursor = this.draftEl.selectionStart;
    const start = this.mentionStart;
    if (value[start] === '@') {
      const nextValue = value.slice(0, start) + value.slice(Math.max(cursor, start + 1));
      this.draftEl.value = nextValue;
      this.draftEl.selectionStart = start;
      this.draftEl.selectionEnd = start;
      tab.draft = nextValue;
    }
    if ((match.kind === 'section' || match.kind === 'block') && match.anchor) {
      const exists = tab.anchoredRefs.some(ref => ref.path === file.path
        && ref.kind === match.kind
        && ref.anchor === match.anchor);
      if (!exists) {
        tab.anchoredRefs = [...tab.anchoredRefs, {
          path: file.path,
          kind: match.kind,
          anchor: match.anchor,
        }];
      }
    } else if (this.activeNoteFullyIncluded(tab) === file.path) {
      new Notice('当前笔记已包含在本轮上下文中。');
    } else if (!tab.notes.some(note => note.path === file.path)) {
      tab.notes = [...tab.notes, file];
    }
    tab.contextBuildSeq += 1;
    tab.contextOrigin = 'manual';
    this.closeMention(false);
    this.autoResizeDraft();
    this.refreshSendButton();
    this.renderAttachments();
    this.scheduleSessionSnapshot();
    this.scheduleContextRefresh();
    this.draftEl.focus();
  }

  private renderAttachments(): void {
    const tab = this.activeTab;
    this.contextTrayEl.empty();
    this.contextTrayEl.hidden = tab.notes.length === 0 && tab.anchoredRefs.length === 0;
    for (const ref of tab.anchoredRefs) {
      const item = tab.contextPack?.items.find(entry => entry.ref.path === ref.path
        && entry.ref.kind === ref.kind
        && entry.ref.anchor === ref.anchor);
      const status = item?.unavailable
        ? '不可用'
        : item?.omitted
          ? '排除'
          : item?.truncated
            ? '截断'
            : item?.status === 'included' && item.chars > 0
              ? `${item.chars.toLocaleString()} 字`
              : '';
      const label = `${ref.path}#${ref.kind === 'block' ? '^' : ''}${ref.anchor}${status ? ` · ${status}` : ''} ×`;
      const chip = this.button(this.contextTrayEl, label, () => {
        if (tab.submitting) return;
        tab.anchoredRefs = tab.anchoredRefs.filter(candidate => candidate !== ref);
        tab.contextBuildSeq += 1;
        tab.contextOrigin = 'manual';
        tab.contextDirty = true;
        this.renderAttachments();
        this.scheduleSessionSnapshot();
        this.scheduleContextRefresh();
      });
      chip.addClass('t3c-context-chip');
      chip.title = item?.unavailable
        ? `${ref.path}#${ref.anchor} · 无法读取（可能已删除、重命名或读取失败），发送会被阻止`
        : item?.omitted
          ? `${label} · 超出上下文预算，发送会被阻止`
          : item?.truncated
            ? `${label} · 内容已按 Context Pack 预算截断`
            : `${ref.path}#${ref.anchor}`;
      chip.setAttribute('aria-label', `移除 ${ref.kind} ${ref.path}#${ref.anchor}`);
    }
    const implicitlyIncluded = this.activeNoteFullyIncluded(tab);
    for (const file of tab.notes) {
      if (file.path === implicitlyIncluded) continue;
      const item = tab.contextPack?.items.find(entry => entry.ref.path === file.path);
      const status = item?.unavailable
        ? '不可用'
        : item?.omitted
          ? '排除'
          : item?.truncated
            ? '截断'
            : item?.status === 'included' && item.chars > 0
              ? `${item.chars.toLocaleString()} 字`
              : '';
      const label = `${file.path}${status ? ` · ${status}` : ''} ×`;
      const chip = this.button(this.contextTrayEl, label, () => {
        if (tab.submitting) return;
        tab.notes = tab.notes.filter(item => item !== file);
        tab.contextBuildSeq += 1;
        tab.contextOrigin = 'manual';
        tab.contextDirty = true;
        this.renderAttachments();
        this.scheduleSessionSnapshot();
        this.scheduleContextRefresh();
      });
      chip.addClass('t3c-context-chip');
      chip.title = item?.unavailable
        ? `${file.path} · 无法读取（可能已删除、重命名或读取失败），发送会被阻止`
        : item?.omitted
          ? `${file.path} · 超出上下文预算，发送会被阻止`
          : item?.truncated
            ? `${file.path} · 内容已按 Context Pack 预算截断`
            : file.path;
      chip.setAttribute('aria-label', '移除引用 ' + file.path);
    }
  }

  private renderDraftHint(): void {
    const tab = this.activeTab;
    const hint = tab.draftHint && tab.stashedDrafts.has(tab.draftHint.key) ? tab.draftHint : undefined;
    if (!hint) tab.draftHint = undefined;
    this.draftHintEl.hidden = !hint;
    if (hint) {
      const parked = tab.stashedDrafts.get(hint.key);
      const chars = parked?.draft.trim().length ?? 0;
      const notes = parked?.notes.length ?? 0;
      const summary = [
        chars > 0 ? `${chars} 字` : '',
        notes > 0 ? `${notes} 个引用` : '',
      ].filter(Boolean).join(' · ') || '无内容';
      const hintText = `已暂存来自「${hint.title}」的草稿（${summary}）`;
      this.draftHintTextEl.setText(hintText);
      this.draftHintTextEl.title = hintText;
    }
  }

  private returnToStashedDraft(): void {
    const tab = this.activeTab;
    const hint = tab.draftHint;
    if (!hint) return;
    const parked = tab.stashedDrafts.get(hint.key);
    const currentKey = tab.threadId ?? NEW_SESSION_KEY;
    if (hint.key === currentKey) {
      if (!parked) {
        tab.draftHint = undefined;
        this.renderDraftHint();
        return;
      }
      const liveDraft = tab === this.activeTab ? this.draftEl.value : tab.draft;
      const liveNotes = [...tab.notes];
      const liveAnchored = [...tab.anchoredRefs];
      tab.stashedDrafts.set(currentKey, {
        draft: liveDraft,
        notes: liveNotes,
        anchoredRefs: liveAnchored,
        ...(tab.thread ? { thread: tab.thread } : {}),
      });
      tab.draft = parked.draft;
      tab.notes = parked.notes;
      tab.anchoredRefs = parked.anchoredRefs ?? [];
      tab.contextBuildSeq += 1;
      if (tab === this.activeTab) {
        this.draftEl.value = tab.draft;
        this.autoResizeDraft();
        this.renderAttachments();
        this.refreshSendButton();
        this.scheduleContextRefresh();
      }
      this.renderDraftHint();
      this.scheduleSessionSnapshot();
      return;
    }
    const target = parked?.thread;
    if (hint.key === NEW_SESSION_KEY) {
      void this.switchThread(undefined);
    } else if (target) {
      void this.switchThread(target);
    } else if (tab.threadId !== hint.key) {
      const summary = this.cachedThreads.find(t => t.threadId === hint.key);
      if (summary) {
        void this.switchThread(summary);
      } else {
        tab.stashedDrafts.delete(hint.key);
        tab.draftHint = undefined;
        this.renderDraftHint();
      }
    }
  }

  private dismissStashedDraft(): void {
    const tab = this.activeTab;
    if (tab.draftHint) tab.stashedDrafts.delete(tab.draftHint.key);
    tab.draftHint = undefined;
    this.renderDraftHint();
  }

  private autoResizeDraft(): void {
    const el = this.draftEl as HTMLTextAreaElement & { scrollHeight?: number };
    if (!el) return;
    // Collapse via a CSS class before measuring so the textarea can shrink between multiple lines.
    el.addClass('is-measuring');
    const contentHeight = typeof el.scrollHeight === 'number' && el.scrollHeight > 0 ? el.scrollHeight : TEXTAREA_MIN_HEIGHT;
    const next = Math.max(TEXTAREA_MIN_HEIGHT, Math.min(TEXTAREA_MAX_HEIGHT, contentHeight));
    el.removeClass('is-measuring');
    el.toggleClass('is-scrolling', contentHeight > TEXTAREA_MAX_HEIGHT);
    el.setCssProps({ '--t3c-textarea-height': `${next}px` });
  }

  private scheduleContextRefresh(): void {
    if (!this.visible) return;
    this.refreshNoteFooter();
    window.clearTimeout(this.contextRefreshTimer);
    this.contextRefreshTimer = window.setTimeout(() => {
      this.contextRefreshTimer = undefined;
      void this.rebuildContextPack(this.activeTab).catch(error => {
        this.setActionError(redactSensitiveText(error instanceof Error ? error.message : '无法组装上下文。'));
      });
    }, 80);
  }

  private contextModeMeta(mode: ContextMode): { label: string; description: string } {
    return CONTEXT_MODES.find(item => item.id === mode) ?? CONTEXT_MODES[0];
  }

  private setContextMode(next: ContextMode): void {
    const tab = this.activeTab;
    if (tab.contextMode === next) {
      this.contextModeMenuOpen = false;
      this.renderContextInspector();
      return;
    }
    tab.contextMode = next;
    tab.contextOrigin = 'manual';
    if (next === 'active' || next === 'related') tab.includeCurrentNote = true;
    else tab.includeCurrentNote = false;
    tab.contextBuildSeq += 1;
    tab.contextDirty = true;
    this.contextModeMenuOpen = false;
    this.renderContextInspector();
    this.renderAttachments();
    this.scheduleSessionSnapshot();
    this.scheduleContextRefresh();
  }

  private async toggleRelationDepth(): Promise<void> {
    const tab = this.activeTab;
    if (tab.relationDepth === 2) {
      tab.relationDepth = 1;
      tab.contextBuildSeq += 1;
      tab.contextDirty = true;
      this.scheduleContextRefresh();
      return;
    }
    const activePath = this.note()?.file?.path;
    if (!activePath) {
      tab.relationDepth = 2;
      tab.contextBuildSeq += 1;
      tab.contextDirty = true;
      this.scheduleContextRefresh();
      return;
    }
    let extraCount = 0;
    let estimatedTokens = 0;
    try {
      const oneHop = new Set(getRelatedNotes(this.app, activePath, 1, 8).map(candidate => candidate.path));
      const extra = getRelatedNotes(this.app, activePath, 2, 8)
        .filter(candidate => !oneHop.has(candidate.path) && !tab.excludedContextPaths.has(candidate.path));
      extraCount = extra.length;
      let bytes = 0;
      for (const candidate of extra) {
        const file = this.app.vault.getAbstractFileByPath(candidate.path);
        const size = (file as { stat?: { size?: unknown } } | null)?.stat?.size;
        if (typeof size === 'number' && Number.isFinite(size)) bytes += size;
      }
      // UTF-8 bytes are an upper bound for character count, so this never understates the token cost.
      estimatedTokens = estimateTokens(bytes);
    } catch {
      // Metadata index unavailable: fall through without a cost estimate.
    }
    const message = extraCount > 0
      ? `切换到 2 跳关系扩展会额外加入 ${extraCount} 篇关联笔记，最多约 ${estimatedTokens.toLocaleString()} tokens（按文件字节数上限估算，仍受 ${CONTEXT_BUDGET_CHARS.toLocaleString()} 字预算约束）。继续？`
      : `2 跳当前没有新增候选，仍会按 2 跳重新检索。继续？`;
    if (!(await this.requestConfirmation('切换到 2 跳关系扩展', message))) return;
    tab.relationDepth = 2;
    tab.contextBuildSeq += 1;
    tab.contextDirty = true;
    this.scheduleContextRefresh();
  }

  private async clearContext(): Promise<void> {
    const tab = this.activeTab;
    tab.contextBuildSeq += 1;
    const unbind = this.unbindKnowledgeSession(tab);
    tab.knowledgeBinding = { mode: 'none' };
    tab.includeCurrentNote = false;
    tab.notes = [];
    tab.anchoredRefs = [];
    tab.contextMode = 'explicit';
    tab.contextOrigin = 'manual';
    tab.excludedContextPaths.clear();
    tab.contextDirty = true;
    this.renderAttachments();
    this.scheduleContextRefresh();
    await unbind;
    // Persist the cleared tab state only after the binding tombstone is durable,
    // so a crash cannot leave a snapshot that re-enables the old context.
    this.scheduleSessionSnapshot();
  }

  private noteReference(tab: SidebarTab) {
    const view = this.note();
    const path = tab.knowledgeBinding.mode === 'pinned' ? tab.knowledgeBinding.notePath : view?.file?.path;
    const editor = path && view?.file?.path === path ? view.editor : undefined;
    const text = editor?.getSelection() ?? '';
    if (!editor || !text.trim()) {
      tab.ignoredSelection = undefined;
      return { path };
    }
    const from = editor.getCursor('from');
    const to = editor.getCursor('to');
    const first = from.line + 1;
    const last = Math.max(first, to.line + (to.ch === 0 ? 0 : 1));
    const anchor = first === last ? `L${first}` : `L${first}–${last}`;
    const key = JSON.stringify([path, from, to]);
    if (key !== tab.ignoredSelection) tab.ignoredSelection = undefined;
    return { path, selection: key === tab.ignoredSelection ? undefined : { text, anchor, key } };
  }

  private async collectContextSources(tab: SidebarTab): Promise<ContextSource[]> {
    const sources: ContextSource[] = [];
    const { path: activePath, selection } = this.noteReference(tab);
    const seen = new Set<string>();
    const push = (source: ContextSource) => {
      const key = `${source.ref.kind}:${source.ref.path}:${source.ref.anchor ?? ''}`;
      if (!source.ref.path || seen.has(key)) return;
      seen.add(key);
      sources.push(source);
    };

    if (tab.includeCurrentNote && activePath) {
      const missingPin = tab.knowledgeBinding.mode === 'pinned'
        && !isMarkdownFile(this.app.vault.getAbstractFileByPath(activePath));
      push({
        unavailable: missingPin,
        ref: selection ? { kind: 'selection', path: activePath, anchor: selection.anchor }
          : { kind: 'note', path: activePath },
        content: selection?.text ?? '',
        retrievalReason: missingPin ? ['pinned-note', 'read-error'] : selection ? ['active-selection'] : ['active-note', 'path-only'],
        trust: 'vault',
      });
    }

    for (const ref of tab.anchoredRefs) {
      const file = this.app.vault.getAbstractFileByPath(ref.path);
      push({
        ref: { kind: ref.kind, path: ref.path, anchor: ref.anchor },
        content: '',
        retrievalReason: [`explicit-${ref.kind}`, 'path-only'],
        trust: 'vault',
        unavailable: !isMarkdownFile(file),
      });
    }

    for (const file of tab.notes) {
      if (sources.some(source => source.ref.kind === 'note' && source.ref.path === file.path)) continue;
      push({
        ref: { kind: file.path === activePath ? 'note' : 'attachment', path: file.path },
        content: '',
        retrievalReason: ['explicit-attachment', 'path-only'],
        trust: 'vault',
        unavailable: !this.app.vault.getAbstractFileByPath(file.path),
      });
    }

    if (tab.contextMode === 'related' && activePath) {
      const explicitPaths = new Set(sources.map(source => source.ref.path));
      const related = await relatedContextSources(
        this.app,
        activePath,
        tab.relationDepth,
        new Set([...tab.excludedContextPaths, ...explicitPaths]),
      );
      for (const source of related.slice(0, MAX_RELATED_CONTEXT)) push(source);
    }

    return sources;
  }

  private async rebuildContextPack(tab = this.activeTab): Promise<ContextPack | undefined> {
    if (!this.visible || tab !== this.activeTab) return tab.contextPack;
    // A newer preview supersedes a pending preview, but an identical refresh
    // must not invalidate the sources of a send waiting for thread setup.
    window.clearTimeout(this.contextRefreshTimer);
    const request = ++this.contextRequestSeq;
    const seq = tab.contextBuildSeq;
    const notePath = tab.includeCurrentNote ? this.noteReference(tab).path : undefined;
    const sources = await this.collectContextSources(tab);
    if (!this.visible || request !== this.contextRequestSeq || seq !== tab.contextBuildSeq || tab !== this.activeTab) return undefined;
    const pack = buildContextPack({
      prompt: this.draftEl.value,
      sources,
      mode: tab.contextMode,
      scope: notePath ? { notePath } : {},
      budget: CONTEXT_BUDGET_CHARS,
    });
    tab.contextPack = pack;
    this.refreshNoteFooter();
    tab.contextDirty = false;
    this.renderAttachments();
    this.renderContextInspector();
    this.refreshSendButton();
    return pack;
  }

  private removeContextItem(item: ContextItem): void {
    const tab = this.activeTab;
    // Invalidate an in-flight pack build before changing its source set. Without
    // this, a stale async build could finish after a manual removal and briefly
    // restore the removed item until the debounced rebuild runs.
    tab.contextBuildSeq += 1;
    tab.contextOrigin = 'manual';
    if (item.ref.kind === 'section' || item.ref.kind === 'block') {
      tab.anchoredRefs = tab.anchoredRefs.filter(ref => !(ref.path === item.ref.path
        && ref.kind === item.ref.kind && ref.anchor === item.ref.anchor));
    } else if (item.retrievalReason.includes('explicit-attachment')) {
      tab.notes = tab.notes.filter(file => file.path !== item.ref.path);
    } else if (item.ref.kind === 'selection') {
      tab.ignoredSelection = this.noteReference(tab).selection?.key;
    } else if (item.retrievalReason.includes('active-note') || item.retrievalReason.includes('pinned-note')) {
      tab.includeCurrentNote = false;
      tab.contextMode = 'explicit';
      if (tab.knowledgeBinding.mode === 'pinned') {
        void this.unbindKnowledgeSession(tab);
        tab.knowledgeBinding = { mode: 'none' };
      }
    } else {
      tab.excludedContextPaths.add(item.ref.path);
    }
    tab.contextDirty = true;
    this.renderAttachments();
    this.scheduleContextRefresh();
    this.scheduleSessionSnapshot();
  }

  private removeOmittedContextItems(): void {
    const tab = this.activeTab;
    const pack = tab.contextPack;
    if (!pack || pack.omittedCount === 0) return;
    const omitted = pack.items.filter(item => item.omitted);
    if (omitted.length === 0) return;
    for (const item of omitted) this.removeContextItem(item);
    tab.contextPack = {
      ...pack,
      items: pack.items.filter(item => !item.omitted),
      omittedCount: 0,
    };
    this.renderAttachments();
    this.renderContextInspector();
    this.refreshSendButton();
  }

  private bindCurrentNote(): void {
    const file = this.note()?.file;
    const tab = this.activeTab;
    if (tab.knowledgeBinding.mode === 'pinned') {
      void this.unbindKnowledgeSession(tab);
      tab.knowledgeBinding = { mode: 'none' };
    } else {
      if (!file) return;
      tab.includeCurrentNote = true;
      tab.contextMode = 'active';
      if (tab.knowledgeBinding.mode !== 'none') void this.removeStaleKnowledgeTags(tab);
      const metadata = this.app.metadataCache?.getFileCache(file)?.frontmatter;
      const projectId = projectEntryProjectId(metadata);
      tab.knowledgeBinding = {
        mode: 'pinned',
        notePath: file.path,
        ...(projectId ? { projectId, projectEntryPath: file.path } : {}),
      };
    }
    tab.contextBuildSeq += 1;
    tab.contextDirty = true;
    this.refreshNoteFooter();
    this.scheduleContextRefresh();
    this.scheduleSessionSnapshot();
  }

  private syncFollowBinding(): void {
    const tab = this.activeTab;
    if (!this.visible || tab.knowledgeBinding.mode !== 'follow') return;
    const file = this.note()?.file;
    if (!file) return;
    const frontmatter = this.app.metadataCache?.getFileCache(file)?.frontmatter;
    const projectId = projectEntryProjectId(frontmatter);
    const projectEntryPath = projectId ? file.path : undefined;
    if (file.path === tab.knowledgeBinding.notePath
      && tab.knowledgeBinding.projectId === projectId
      && tab.knowledgeBinding.projectEntryPath === projectEntryPath) return;
    const previous = { ...tab.knowledgeBinding };
    tab.knowledgeBinding = {
      mode: 'follow',
      notePath: file.path,
      ...(projectId ? { projectId, projectEntryPath } : {}),
    };
    tab.contextBuildSeq += 1;
    void this.persistFollowBinding(tab, previous);
    tab.restoreNotice = `跟随工作区：上下文已切换到「${file.path}」。Pinned 会话不会受此切换影响。`;
    tab.contextDirty = true;
    this.renderContextInspector();
    this.scheduleSessionSnapshot();
  }

  private async persistFollowBinding(
    tab: SidebarTab,
    previous: SidebarTab['knowledgeBinding'],
  ): Promise<void> {
    const threadId = tab.threadId;
    const notePath = tab.knowledgeBinding.notePath;
    if (!threadId || !notePath) return;
    try {
      await this.plugin.linkKnowledgeSession({
        threadId,
        notePath,
        ...(tab.knowledgeBinding.projectId ? { projectId: tab.knowledgeBinding.projectId } : {}),
        ...(tab.knowledgeBinding.projectEntryPath ? { projectEntryPath: tab.knowledgeBinding.projectEntryPath } : {}),
        bindingMode: 'follow',
        lastVisitedAt: new Date().toISOString(),
      });
      const manager = this.ensureManager();
      if (previous.notePath && previous.notePath !== notePath) {
        await manager.setThreadTag(threadId, shortKnowledgeTag('note', previous.notePath), false);
      }
      if (previous.projectId && previous.projectId !== tab.knowledgeBinding.projectId) {
        await manager.setThreadTag(threadId, shortKnowledgeTag('project', previous.projectId), false);
      }
      await manager.setThreadTag(threadId, shortKnowledgeTag('note', notePath), true);
      if (tab.knowledgeBinding.projectId) {
        await manager.setThreadTag(threadId, shortKnowledgeTag('project', tab.knowledgeBinding.projectId), true);
      }
    } catch {
      // Local binding remains authoritative; tag sync is a best-effort cross-client hint.
    }
  }

  private async linkKnowledgeSessionForTab(tab: SidebarTab, threadId: string, draft: string): Promise<void> {
    if (tab.knowledgeBinding.mode === 'none') return;
    const activePath = this.note()?.file?.path;
    const notePath = tab.knowledgeBinding.notePath ?? (tab.knowledgeBinding.mode === 'follow' ? activePath : undefined);
    if (!notePath) return;
    if (tab.knowledgeBinding.mode === 'follow' && activePath && tab.knowledgeBinding.notePath !== activePath) {
      const metadata = this.note()?.file
        ? this.app.metadataCache?.getFileCache(this.note()!.file!)?.frontmatter
        : undefined;
      const projectId = projectEntryProjectId(metadata);
      tab.knowledgeBinding = {
        mode: 'follow',
        notePath: activePath,
        ...(projectId ? { projectId, projectEntryPath: activePath } : {}),
      };
    }
    const taskTitle = Array.from(draft.trim().split(/\r?\n/)[0] ?? '').slice(0, 80).join('') || '知识工作会话';
    const previous = typeof this.plugin.getKnowledgeSessions === 'function'
      ? this.plugin.getKnowledgeSessions().find(item => item.threadId === threadId)
      : undefined;
    await this.plugin.linkKnowledgeSession({
      threadId,
      notePath,
      ...(tab.knowledgeBinding.projectId ? { projectId: tab.knowledgeBinding.projectId } : {}),
      ...(tab.knowledgeBinding.projectEntryPath ? { projectEntryPath: tab.knowledgeBinding.projectEntryPath } : {}),
      bindingMode: tab.knowledgeBinding.mode,
      taskTitle,
      status: 'active',
      lastVisitedAt: new Date().toISOString(),
    });
    const manager = this.ensureManager();
    try {
      const staleTags: string[] = [];
      if (previous?.notePath && previous.notePath !== notePath) {
        staleTags.push(shortKnowledgeTag('note', previous.notePath));
      }
      if (previous?.projectId && previous.projectId !== tab.knowledgeBinding.projectId) {
        staleTags.push(shortKnowledgeTag('project', previous.projectId));
      }
      for (const tag of [...new Set(staleTags)]) {
        await manager.setThreadTag(threadId, tag, false);
      }
      await manager.setThreadTag(threadId, shortKnowledgeTag('note', notePath), true);
      if (tab.knowledgeBinding.projectId) {
        await manager.setThreadTag(threadId, shortKnowledgeTag('project', tab.knowledgeBinding.projectId), true);
      }
    } catch {
      // Local binding is the source of truth; T3 tags are a best-effort cross-client hint.
    }
    this.renderContextInspector();
  }

  private async removeStaleKnowledgeTags(tab: SidebarTab): Promise<void> {
    const threadId = tab.threadId;
    if (!threadId) return;
    const tags = [
      tab.knowledgeBinding.notePath ? shortKnowledgeTag('note', tab.knowledgeBinding.notePath) : undefined,
      tab.knowledgeBinding.projectId ? shortKnowledgeTag('project', tab.knowledgeBinding.projectId) : undefined,
    ].filter((tag): tag is string => Boolean(tag));
    if (tags.length === 0) return;
    const manager = this.ensureManager();
    for (const tag of [...new Set(tags)]) {
      try {
        await manager.setThreadTag(threadId, tag, false);
      } catch {
        // Best-effort cross-client hint; local binding remains authoritative.
      }
    }
  }

  private async unbindKnowledgeSession(tab: SidebarTab): Promise<void> {
    // Update the in-memory session synchronously before the first await. A store
    // update can arrive immediately after an unpin/clear and must not restore the
    // old binding from a still-stale persisted record.
    const persist = tab.threadId
      ? this.plugin.linkKnowledgeSession({
          threadId: tab.threadId,
          bindingMode: 'none',
          lastVisitedAt: new Date().toISOString(),
        }).catch(() => undefined)
      : Promise.resolve();
    try {
      await this.removeStaleKnowledgeTags(tab);
    } catch {
      // Best-effort tag cleanup; local binding remains authoritative.
    }
    await persist;
  }

  private restoreKnowledgeBindingForThread(tab: SidebarTab, thread: CliThread): void {
    const saved = typeof this.plugin.getKnowledgeSessions === 'function'
      ? this.plugin.getKnowledgeSessions().find(item => item.threadId === thread.threadId)
      : undefined;
    const binding = restorableKnowledgeBinding(saved);
    if (!binding) return;
    tab.knowledgeBinding = binding;
    tab.contextBuildSeq += 1;
    tab.contextDirty = true;
    this.scheduleContextRefresh();
    this.scheduleSessionSnapshot();
  }

  private renderContextInspector(): void {
    if (!this.contextInspectorEl) return;
    const tab = this.activeTab;
    const pack = tab.contextPack;
    const hasContextSources = tab.notes.length > 0
      || tab.anchoredRefs.length > 0
      || tab.includeCurrentNote
      || tab.knowledgeBinding.mode !== 'none';
    this.contextWarning.hidden = !pack || !(pack.truncatedCount || pack.unavailableCount || pack.omittedCount);
    if (!this.contextWarning.hidden) {
      const warning = pack?.unavailableCount
        ? '引用已失效，点击检查'
        : pack?.omittedCount
          ? '引用超出上限，点击检查'
          : '部分内容已截断，点击查看';
      this.contextWarning.setText(warning);
      this.contextWarning.setAttribute('aria-label', `${warning}，打开上下文管理`);
      this.contextWarning.title = `${warning}，点击打开上下文管理`;
      this.contextWarning.setAttribute('title', this.contextWarning.title);
    }
    this.contextInspectorEl.empty();
    if (!pack && !tab.contextDirty && !hasContextSources) {
      this.contextInspectorEl.hidden = true;
      return;
    }
    this.contextInspectorEl.hidden = false;
    const sentChars = pack?.items.reduce((sum, item) => sum + item.chars, 0) ?? 0;
    const budget = pack?.budget ?? CONTEXT_BUDGET_CHARS;
    const tokens = pack?.estimatedTokens ?? estimateTokens(sentChars);
    const head = this.contextInspectorEl.createDiv({ cls: 't3c-context-head' });
    const modeShell = head.createDiv({ cls: 't3c-context-mode-shell' });
    const modeMeta = this.contextModeMeta(tab.contextMode);
    const modeBtn = modeShell.createEl('button', {
      cls: 't3c-context-mode-btn',
      attr: {
        type: 'button',
        'aria-label': `上下文模式：${modeMeta.label}`,
        'aria-haspopup': 'menu',
        'aria-expanded': String(this.contextModeMenuOpen),
        title: modeMeta.description,
      },
    });
    modeBtn.createSpan({ text: modeMeta.label });
    setIcon(modeBtn.createSpan({ cls: 't3c-context-mode-chev' }), 'chevron-down');
    modeBtn.onclick = () => {
      this.contextModeMenuOpen = !this.contextModeMenuOpen;
      this.renderContextInspector();
      const target = this.contextModeMenuOpen ? '.is-selected' : '.t3c-context-mode-btn';
      this.contextInspectorEl.querySelector<HTMLElement>(target)?.focus();
    };
    if (this.contextModeMenuOpen) {
      const menu = modeShell.createDiv({ cls: 't3c-context-mode-menu', attr: { role: 'menu', 'aria-label': '选择上下文模式' } });
      for (const [index, mode] of CONTEXT_MODES.entries()) {
        const isCurrent = mode.id === tab.contextMode;
        const item = menu.createEl('button', {
          cls: isCurrent ? 't3c-context-mode-item is-selected' : 't3c-context-mode-item',
          attr: { type: 'button', role: 'menuitemradio', 'aria-checked': String(isCurrent), 'data-mode': mode.id },
        });
        const labelRow = item.createSpan({ cls: 't3c-context-mode-item-title' });
        labelRow.createSpan({ text: mode.label });
        if (isCurrent) labelRow.createSpan({ cls: 't3c-context-mode-check', text: '✓', attr: { 'aria-hidden': 'true' } });
        item.createSpan({ cls: 't3c-context-mode-desc', text: mode.description });
        item.onkeydown = event => {
          const next = tabNavigationIndex(event, index, CONTEXT_MODES.length, 'vertical');
          if (next !== undefined) menu.querySelectorAll('button')[next]?.focus();
        };
        item.onclick = () => {
          this.setContextMode(mode.id);
          this.draftEl.focus();
        };
      }
    }
    if (hasContextSources || (pack?.items.length ?? 0) > 0) {
      const clear = head.createEl('button', {
        cls: 't3c-context-clear',
        text: '清空',
        attr: { type: 'button', 'aria-label': '清空本轮上下文' },
      });
      clear.onclick = () => { void this.clearContext(); };
    }
    const metaRow = this.contextInspectorEl.createDiv({ cls: 't3c-context-meta' });
    metaRow.createSpan({
      cls: 't3c-context-origin',
      text: tab.contextOrigin === 'global-default'
        ? '全局默认'
        : tab.contextOrigin === 'restored' ? '已恢复' : '本轮覆盖',
      attr: {
        title: tab.contextOrigin === 'global-default'
          ? '新会话继承设置中的「默认附带当前笔记」'
          : tab.contextOrigin === 'restored'
            ? '从上次会话快照恢复的上下文设置'
            : '本轮已手动调整上下文，不写回全局默认',
      },
    });
    if (sentChars > 0) {
      const budgetEl = metaRow.createSpan({ cls: 't3c-context-budget', attr: { title: `本轮上下文预算 ${budget.toLocaleString()} 字，约 ${tokens.toLocaleString()} tokens` } });
      budgetEl.createSpan({ text: `${sentChars.toLocaleString()} / ${budget.toLocaleString()} 字` });
      budgetEl.createSpan({ cls: 't3c-context-tokens', text: ` · ~${tokens.toLocaleString()} tokens` });
      const percent = budget > 0 ? sentChars / budget * 100 : 0;
      const warning = percent >= 90;
      const bar = this.contextInspectorEl.createDiv({
        cls: warning ? 't3c-context-budget-bar t3c-context-budget-warning' : 't3c-context-budget-bar',
        attr: {
          role: 'progressbar',
          'aria-valuemin': '0',
          'aria-valuemax': String(budget),
          'aria-valuenow': String(sentChars),
          'aria-valuetext': `${Math.round(percent)}%（${sentChars.toLocaleString()} / ${budget.toLocaleString()} 字）`,
        },
      });
      if (warning) {
        this.contextInspectorEl.createDiv({
          cls: 't3c-context-budget-warning',
          text: percent > 100 ? '已超过上下文预算，发送前请移除部分引用。' : '上下文预算即将用尽。',
        });
      }
      bar.createDiv({
        cls: 't3c-context-budget-fill',
        attr: { style: `width:${Math.min(100, budget ? sentChars / budget * 100 : 0)}%` },
      });
    }
    if (tab.contextMode === 'related') {
      const relationBtn = this.contextInspectorEl.createEl('button', {
        cls: 't3c-context-depth',
        text: `关系扩展：${tab.relationDepth} 跳${tab.relationDepth === 1 ? '（切换前预检成本）' : '（点击回到 1 跳）'}`,
        attr: { type: 'button' },
      });
      relationBtn.onclick = () => { void this.toggleRelationDepth(); };
    }
    if (!pack) {
      this.contextInspectorEl.createEl('p', { cls: 't3c-context-dirty', text: '正在更新本轮上下文…' });
    } else if (pack.items.length === 0) {
      this.contextInspectorEl.createEl('p', { cls: 't3c-context-dirty', text: '本轮只发送 prompt，不附带笔记数据。' });
    } else {
      const visibleItems = pack.items;
      if (visibleItems.length > 0) {
        const list = this.contextInspectorEl.createDiv({ cls: 't3c-context-items' });
        for (const item of visibleItems) {
          const row = list.createDiv({ cls: 't3c-context-item', attr: { 'data-status': item.status } });
          const main = row.createDiv({ cls: 't3c-context-item-main' });
          main.createSpan({ cls: 't3c-context-item-path', text: item.ref.path });
          main.createSpan({
            cls: 't3c-context-item-meta',
            text: item.retrievalReason.includes('path-only')
              ? (item.ref.anchor ? `定位到 ${item.ref.anchor}` : '仅引用路径')
              : `${item.ref.anchor ?? '正文'} · ${item.chars.toLocaleString()} 字`,
          });
          const reasons = item.relations.map(relation => relation.path?.join(' → ') || relation.source).join(' · ');
          if (reasons) main.createSpan({ cls: 't3c-context-item-reason', text: reasons });
          const status = item.status === 'included'
            ? '已包含'
            : item.status === 'truncated'
              ? '已截断'
              : item.status === 'unavailable'
                ? '无法读取'
                : '已排除';
          row.createSpan({ cls: 't3c-context-item-status', text: status });
          const remove = row.createEl('button', {
            cls: 't3c-context-item-remove',
            text: '×',
            attr: { type: 'button', 'aria-label': `移除 ${item.ref.path}` },
          });
          remove.onclick = () => this.removeContextItem(item);
        }
      }
    }
    if (pack && pack.unavailableCount > 0) {
      this.contextInspectorEl.createEl('p', {
        cls: 't3c-context-warning',
        text: `有 ${pack.unavailableCount} 条上下文无法读取（可能已删除、重命名或读取失败），发送已阻止。请移除条目后重试。`,
      });
    }
    if (pack && pack.omittedCount > 0) {
      const warning = this.contextInspectorEl.createDiv({ cls: 't3c-context-warning' });
      warning.createSpan({ text: `有 ${pack.omittedCount} 条上下文因预算被排除，发送已阻止。请移除条目或清空后重试。` });
      const cleanup = warning.createEl('button', {
        cls: 't3c-context-remove-omitted',
        text: '移除超限引用',
        attr: {
          type: 'button',
          'aria-label': `移除 ${pack.omittedCount} 条超限引用`,
          title: '只移除因预算超限而排除的引用，保留已包含内容',
        },
      });
      cleanup.onclick = () => this.removeOmittedContextItems();
    } else if (pack && pack.truncatedCount > 0) {
      this.contextInspectorEl.createEl('p', {
        cls: 't3c-context-warning',
        text: `有 ${pack.truncatedCount} 条上下文被截断；预览与实际 payload 使用同一份 Context Pack。`,
      });
    }

    const notePath = tab.knowledgeBinding.notePath ?? this.note()?.file?.path;
    if (notePath) {
      const sessions = typeof this.plugin.getKnowledgeSessions === 'function'
        ? this.plugin.getKnowledgeSessions()
        : [];
      const relatedSessions = sessionsForKnowledgePath(sessions, notePath);
      if (relatedSessions.length > 0) {
        const section = this.contextInspectorEl.createDiv({ cls: 't3c-note-sessions' });
        section.createSpan({ cls: 't3c-note-sessions-title', text: '围绕这篇笔记的会话' });
        for (const session of relatedSessions) {
          const btn = section.createEl('button', {
            cls: 't3c-note-session',
            attr: { type: 'button', title: session.threadId },
          });
          btn.createSpan({ text: session.taskTitle });
          btn.createSpan({
            cls: 't3c-note-session-status',
            text: `${session.status}${session.outputs.length ? ` · ${session.outputs.length} 产出` : ''}`,
          });
          btn.title = `${session.threadId} · ${session.lastVisitedAt}${session.outputs.length
            ? ` · 产出：${session.outputs.map(output => output.path).join(', ')}`
            : ''}`;
          btn.onclick = () => {
            const thread = this.cachedThreads.find(item => item.threadId === session.threadId);
            if (thread) void this.switchThread(thread);
          };
        }
      }
    }
  }

  private async send(): Promise<void> {
    const tab = this.activeTab;
    const draft = this.draftEl.value;
    const notes = tab.notes;
    const anchoredRefs = [...tab.anchoredRefs];
    if (!this.ready || this.remoteProjectSelectionRequired() || tab.busy || tab.checking || tab.uncertainCommandId || !draft.trim()) return;
    const rev = this.backendRevision;
    const selectionRevision = tab.selectionRevision;
    const isCurrent = () => !this.isStaleTab(tab, rev, selectionRevision);
    const contextRevision = tab.contextBuildSeq;
    const editorSource = () => tab.includeCurrentNote ? this.noteReference(tab) : undefined;
    const original = editorSource();
    const isDispatchCurrent = () => {
      if (!isCurrent() || tab !== this.activeTab || tab.contextBuildSeq !== contextRevision
        || this.draftEl.value !== draft) return false;
      const current = editorSource();
      return current?.path === original?.path && current?.selection?.key === original?.selection?.key
        && current?.selection?.text === original?.selection?.text;
    };
    const assertDispatchCurrent = () => {
      if (!isDispatchCurrent()) throw new LifecycleSupersededError('草稿或上下文已变化，请核对后重新发送。');
    };
    const pack = await this.rebuildContextPack(tab);
    if (!pack || !isDispatchCurrent() || !this.ready
      || tab.busy || tab.checking || tab.uncertainCommandId) return;
    if (pack.unavailableCount > 0) {
      this.setActionError(`本轮有 ${pack.unavailableCount} 条上下文无法读取（可能已删除、重命名或读取失败）。请移除条目后再发送。`);
      return;
    }
    if (pack.omittedCount > 0) {
      this.setActionError(`本轮有 ${pack.omittedCount} 条上下文超出 ${pack.budget.toLocaleString()} 字预算。请移除条目或清空上下文后再发送。`);
      return;
    }
    const wireText = serializeContextPack(pack);
    this.actionError = undefined;
    tab.restoreNotice = undefined;
    tab.busy = true;
    tab.submitting = true;
    tab.runStartedAt = Date.now();
    tab.lastElapsedMs = undefined;
    this.updateRunTimer();
    this.refreshControls();

    const manager = this.ensureManager();
    const commandId = randomUUID();
    try {
      await this.resolveVaultPath();
      assertDispatchCurrent();

      if (tab.threadId && !tab.threadSub && this.storeState.capabilities.supportsStreaming) {
        await this.attachThreadStream(tab, tab.threadId, rev, selectionRevision, true);
        assertDispatchCurrent();
      }

      const wasNewThread = !tab.threadId;
      const effectiveSel = wasNewThread
        ? tab.selection
        : (tab.selectionExplicit ? this.getEffectiveTabSelection(tab) : undefined);
      const modelSelection = effectiveSel
        ? this.toBackendModelSelection(effectiveSel, tab.extraOptions)
        : undefined;
      const runtimeMode = tab.threadId
        ? tab.thread?.runtimeMode
        : this.newSessionRuntimeMode(tab);
      const result = await manager.sendMessage({
        commandId,
        projectId: '',
        threadId: tab.threadId,
        text: wireText,
        title: promptTitle(draft),
        ...(modelSelection ? { modelSelection } : {}),
        ...(runtimeMode ? { runtimeMode } : {}),
        ...(tab.thread?.runtimeMode ? { knownRuntimeMode: tab.thread.runtimeMode } : {}),
        onThreadReady: async createdThreadId => {
          if (!isCurrent()) throw new LifecycleSupersededError();
          tab.threadId = createdThreadId;
          tab.sessionOrigin = 'existing';
          assertDispatchCurrent();
          this.refreshControls();
          void this.linkKnowledgeSessionForTab(tab, createdThreadId, draft).catch(error => {
            this.setActionError(error instanceof Error ? error.message : '知识会话绑定保存失败。');
          });
          if (this.storeState.capabilities.supportsStreaming) {
            await this.attachThreadStream(tab, createdThreadId, rev, selectionRevision, true)
              .catch(error => {
                assertDispatchCurrent();
                throw error;
              });
          }
          assertDispatchCurrent();
        },
      });
      if (!isCurrent()) return;
      if (!wasNewThread && tab.knowledgeBinding.mode !== 'none') {
        void this.linkKnowledgeSessionForTab(tab, result.threadId, draft).catch(error => {
          this.setActionError(error instanceof Error ? error.message : '知识会话绑定保存失败。');
        });
      }

      tab.uncertainCommandId = undefined;
      tab.uncertainDraft = undefined;
      tab.uncertainNotes = undefined;
      tab.uncertainAnchoredRefs = undefined;
      const threadChanged = tab.threadId !== result.threadId;
      tab.threadId = result.threadId;
      tab.sessionOrigin = 'existing';
      if (tab.draft === draft) {
        tab.draft = '';
        if (tab === this.activeTab) this.draftEl.value = '';
      }
      tab.notes = tab.notes.filter(note => !notes.includes(note));
      tab.anchoredRefs = tab.anchoredRefs.filter(ref => !anchoredRefs.includes(ref));
      if (tab === this.activeTab) this.renderAttachments();
      tab.contextDirty = true;
      tab.submitting = false;
      this.scheduleSessionSnapshot();
      this.scheduleContextRefresh();

      if (threadChanged || wasNewThread || !tab.threadSub || !this.storeState.capabilities.supportsStreaming) {
        if (!tab.threadSub || threadChanged || !this.storeState.capabilities.supportsStreaming) {
          await this.attachThreadStream(tab, result.threadId, rev, selectionRevision);
        }
      }
      void manager.refreshThreads(isCurrent).catch(() => undefined);
    } catch (error) {
      if (!isCurrent()) return;
      tab.busy = false;
      tab.runStartedAt = undefined;
      if (error instanceof UncertainWriteError) {
        tab.uncertainCommandId = commandId;
        tab.uncertainDraft = draft;
        tab.uncertainNotes = [...notes];
        tab.uncertainAnchoredRefs = anchoredRefs;
        this.actionError = undefined;
      } else {
        this.actionError = redactSensitiveText(error instanceof Error ? error.message : 'T3 请求失败。');
      }
      this.refreshControls();
    } finally {
      if (rev === this.backendRevision) {
        tab.submitting = false;
        if (this.visible && this.tabs.includes(tab)) {
          this.updateRunTimer();
          this.refreshControls();
        }
      }
    }
  }

  private async requestConfirmation(title: string, message: string): Promise<boolean> {
    try {
      return await confirmWithModal(this.app, { title, message });
    } catch {
      this.setActionError('无法显示确认对话框，已阻止该操作。');
      return false;
    }
  }

  private renderTurnItems(items: TurnItemSummary[]): void {
    this.turnItemsEl.empty();
    const visible = items.filter(i => i.type !== 'compaction' && i.type !== 'user_message' && i.type !== 'assistant_message').slice(-8);
    this.turnItemsEl.hidden = visible.length === 0;
    for (const item of visible) {
      const title = item.title ?? item.type;
      const label = item.status ? `${title} · ${item.status}` : title;
      const expanded = this.expandedTurnItems.has(item.id);
      const wrap = this.turnItemsEl.createDiv({ cls: 't3c-turn-item' });
      const pill = wrap.createEl('button', {
        cls: 't3c-turn-pill',
        attr: {
          type: 'button',
          'data-item-id': item.id,
          'aria-expanded': String(expanded),
          'aria-label': `${label}，${expanded ? '收起' : '展开'}详情`,
          title: item.detail ?? label,
        },
      });
      pill.createSpan({ cls: 't3c-turn-pill-label', text: label });
      setIcon(pill.createSpan({ cls: 't3c-turn-pill-chev' }), 'chevron-down');
      const detail = wrap.createDiv({ cls: 't3c-turn-detail' });
      detail.hidden = !expanded;
      if (expanded) {
        if (item.detail) detail.createEl('code', { cls: 't3c-turn-detail-cmd', text: item.detail });
        if (item.body) detail.createEl('pre', { cls: 't3c-turn-detail-body', text: item.body });
        if (!item.detail && !item.body) {
          detail.createEl('p', { cls: 't3c-muted-note', text: '该步骤没有更多详情。' });
        }
      }
      pill.onclick = () => {
        const hadFocus = this.rootEl.ownerDocument.activeElement === pill;
        if (this.expandedTurnItems.has(item.id)) this.expandedTurnItems.delete(item.id);
        else this.expandedTurnItems.add(item.id);
        this.renderTurnItems(items);
        if (hadFocus) {
          const next = Array.from(this.turnItemsEl.querySelectorAll<HTMLElement>('.t3c-turn-pill')).find(button => button.getAttribute('data-item-id') === item.id);
          next?.focus();
        }
      };
    }
  }

  private renderApprovalCards(tab: SidebarTab): void {
    const caps = this.storeState.capabilities;
    const synchronized = tab.threadId
      ? this.storeState.activeThreadDetails.get(tab.threadId)?.synchronized === true
      : false;
    const pending = caps.supportsApprovals && this.storeState.connectionPhase === 'connected-rpc'
      && synchronized && tab.threadId
      ? tab.runtimeRequests.filter(req => req.status === 'pending')
      : [];
    const sig = pending.map(r => [
      r.id, r.status, r.command ?? '', r.title ?? '', r.toolName ?? '',
      r.cwd ?? '', r.operation ?? '', r.risk ?? '', String(r.supportsFeedback),
    ].join('\u0000')).join('|');
    if (pending.length === 0) {
      this.approvalAreaEl.removeAttribute('data-sig');
      this.approvalAreaEl.empty();
      this.approvalAreaEl.hidden = true;
      return;
    }
    this.approvalAreaEl.hidden = false;
    if (this.approvalAreaEl.getAttribute('data-sig') === sig) return;
    this.approvalAreaEl.empty();
    this.approvalAreaEl.setAttribute('data-sig', sig);

    const rev = this.backendRevision;
    const selectionRevision = tab.selectionRevision;
    for (const req of pending) {
      const riskLabel = approvalRiskLabel(req.risk);
      const riskDescriptionId = approvalRiskDescriptionId(req.id);
      const title = req.title ?? '需要运行审批';
      const card = this.approvalAreaEl.createDiv({
        cls: 't3c-approval-card',
        attr: {
          role: 'region',
          tabindex: '0',
          'aria-label': `待确认审批：${title}，${riskLabel}`,
          'aria-describedby': riskDescriptionId,
          'aria-keyshortcuts': 'Enter Escape',
        },
      });
      card.createEl('strong', { cls: 't3c-approval-title', text: title });
      const meta = card.createDiv({ cls: 't3c-approval-meta' });
      if (req.toolName) meta.createSpan({ text: `工具：${redactSensitiveText(req.toolName)}` });
      if (req.operation) meta.createSpan({ text: `操作：${req.operation}` });
      if (req.risk) meta.createSpan({ cls: `is-risk-${req.risk} t3c-approval-risk-label`, text: riskLabel });
      if (req.cwd) meta.createSpan({ text: `工作区：${redactSensitiveText(req.cwd)}` });
      card.createEl('p', {
        cls: 't3c-approval-risk-note',
        attr: { id: riskDescriptionId },
        text: `${riskLabel}：${approvalRiskNote(req.operation)}`,
      });
      if (req.command) {
        card.createEl('code', { cls: 't3c-approval-cmd', text: redactSensitiveText(req.command) });
      } else if (req.detail) {
        card.createEl('code', { cls: 't3c-approval-cmd', text: redactSensitiveText(req.detail) });
      } else {
        card.createEl('p', { cls: 't3c-muted-note', text: '运行时未提供命令或结构化参数；请在 T3 Code 中核对后再批准。' });
      }
      if (req.detail) {
        card.createEl('p', { cls: 't3c-muted-note', text: redactSensitiveText(req.detail) });
      }

      let feedbackInput: HTMLInputElement | undefined;
      if (req.supportsFeedback) {
        feedbackInput = card.createEl('input', {
          cls: 't3c-approval-feedback',
          attr: { type: 'text', placeholder: '可选：填写拒绝原因（仅拒绝时发送）…', 'aria-label': '审批拒绝原因' },
        });
        feedbackInput.value = tab.pendingFeedback.get(req.id) ?? '';
        feedbackInput.oninput = () => {
          if (feedbackInput) tab.pendingFeedback.set(req.id, feedbackInput.value);
        };
      }

      const actions = card.createDiv({ cls: 't3c-approval-actions' });
      const respond = async (decision: 'accept' | 'acceptForSession' | 'decline') => {
        const responseKey = `${req.threadId}:${req.id}`;
        if (this.pendingApprovalResponses.has(responseKey)) return;
        const liveDetail = this.storeState.activeThreadDetails.get(tab.threadId ?? '');
        const liveRequest = liveDetail?.runtimeRequests.find(item => item.id === req.id && item.threadId === req.threadId);
        if (
          this.storeState.connectionPhase !== 'connected-rpc'
          || !liveDetail?.synchronized
          || liveDetail.thread.threadId !== req.threadId
          || !liveRequest
          || liveRequest.status !== 'pending'
          || this.isStaleTab(tab, rev, selectionRevision)
        ) {
          this.approvalAreaEl.empty();
          this.approvalAreaEl.hidden = true;
          return;
        }
        this.pendingApprovalResponses.add(responseKey);
        actions.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input').forEach(element => { element.disabled = true; });
        const feedback = decision === 'decline' && req.supportsFeedback
          ? (tab.pendingFeedback.get(req.id) ?? feedbackInput?.value ?? '').trim()
          : undefined;
        try {
          await this.ensureManager().respondRuntimeRequest({
            threadId: req.threadId,
            requestId: req.id,
            decision,
            ...(feedback ? { feedback } : {}),
          });
          if (this.isStaleTab(tab, rev, selectionRevision)) return;
          tab.pendingFeedback.delete(req.id);
        } catch (error) {
          if (!this.isStaleTab(tab, rev, selectionRevision)) {
            this.setActionError(redactSensitiveText(error instanceof Error ? error.message : '审批响应失败。'));
          }
        } finally {
          this.pendingApprovalResponses.delete(responseKey);
          if (!this.isStaleTab(tab, rev, selectionRevision) && this.visible) {
            this.approvalAreaEl.removeAttribute('data-sig');
            this.renderApprovalCards(tab);
          }
        }
      };
      card.onkeydown = event => {
        if (!isPlainNavigationKey(event)) return;
        if (event.target !== card) return;
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        void respond(event.key === 'Enter' ? 'accept' : 'decline');
      };
      const acceptBtn = actions.createEl('button', {
        text: '允许一次',
        type: 'button',
        attr: {
          'aria-keyshortcuts': 'Enter',
          'aria-label': '允许一次（Enter）',
          title: '允许这次操作（Enter）',
        },
      });
      acceptBtn.onclick = () => { acceptBtn.disabled = true; void respond('accept'); };
      acceptBtn.addClass('t3c-solid-btn');
      const acceptSessionBtn = actions.createEl('button', {
        text: '本会话允许',
        type: 'button',
        attr: { 'aria-label': '本会话允许' },
      });
      acceptSessionBtn.onclick = () => { acceptSessionBtn.disabled = true; void respond('acceptForSession'); };
      const declineBtn = actions.createEl('button', {
        text: '拒绝',
        type: 'button',
        attr: {
          'aria-keyshortcuts': 'Escape',
          'aria-label': '拒绝（Escape）',
          title: '拒绝这次操作（Escape）',
        },
      });
      declineBtn.onclick = () => { declineBtn.disabled = true; void respond('decline'); };
    }
  }

  private updateRunTimer(): void {
    const anyBusy = this.tabs.some(t => t.busy);
    if (anyBusy && !this.elapsedTimer) {
      this.elapsedTimer = window.setInterval(() => this.renderRunIndicator(), 1000);
    } else if (!anyBusy && this.elapsedTimer) {
      window.clearInterval(this.elapsedTimer);
      this.elapsedTimer = undefined;
    }
    this.renderRunIndicator();
  }

  private renderRunIndicator(): void {
    if (!this.visible) return;
    const tab = this.activeTab;
    const elapsed = tab.runStartedAt !== undefined
      ? Date.now() - tab.runStartedAt
      : tab.lastElapsedMs;
    if (elapsed === undefined) {
      this.runIndicatorEl.hidden = true;
      return;
    }
    if (!tab.busy && tab.runStartedAt !== undefined) {
      tab.lastElapsedMs = elapsed;
      tab.runStartedAt = undefined;
    }
    this.runIndicatorEl.hidden = false;
    this.runIndicatorEl.toggleClass('is-shining', tab.busy);
    const elapsedText = formatElapsedMs(elapsed);
    this.runIndicatorEl.setText(tab.busy ? `运行中，已用时 ${elapsedText}` : `已完成，${elapsedText}`);
    this.runIndicatorEl.setAttribute('aria-label', tab.busy ? `运行中，已用时 ${elapsedText}` : `已完成，${elapsedText}`);
  }

  private newSessionRuntimeMode(tab = this.activeTab): string | undefined {
    if (tab.threadId) return tab.thread?.runtimeMode;
    return tab.pendingRuntimeMode ?? 'approval-required';
  }

  private tabDisplayTitle(tab: SidebarTab): string {
    const raw = tab.thread?.title?.trim();
    if (!raw || raw === '新会话') return `新会话 ${tab.badgeNumber}`;
    return raw;
  }

  private tabSessionOrigin(tab: SidebarTab): { kind: SidebarTab['sessionOrigin']; label: string } {
    switch (tab.sessionOrigin) {
      case 'restored': return { kind: 'restored', label: '已恢复' };
      case 'existing': return { kind: 'existing', label: '会话' };
      default: return { kind: 'new', label: '新会话' };
    }
  }

  private renderTabBadges(): void {
    const sig = [
      this.activeTabId,
      String(this.tabs.length),
      ...this.tabs.map(t => `${t.id}:${t.badgeNumber}:${t.threadId ?? ''}:${t.thread?.title ?? ''}:${t.sessionOrigin}:${resolveTabBadgeStatus({ status: t.thread?.status, pendingRequestCount: t.thread?.pendingRequestCount, unread: t.unread })}`),
    ].join('\u0000');
    if (this.lastTabBadgesSig === sig) return;
    this.lastTabBadgesSig = sig;

    const focused = this.tabBadgesEl.ownerDocument.activeElement;
    const focusedId = this.tabBadgesEl.contains(focused) ? focused?.getAttribute('data-tab-id') : null;
    const wasClose = focused?.classList.contains('t3c-tab-badge-close');
    let restore: HTMLButtonElement | undefined;
    this.tabBadgesEl.empty();
    for (const [index, tab] of this.tabs.entries()) {
      const isCurrent = tab.id === this.activeTabId;
      const title = this.tabDisplayTitle(tab);
      const origin = this.tabSessionOrigin(tab);
      const originSuffix = origin.kind === 'new' ? '' : ` · ${origin.label}`;
      const badge = this.tabBadgesEl.createDiv({
        cls: 't3c-tab-badge',
        attr: {
          'data-tab-status': resolveTabBadgeStatus({
            status: tab.thread?.status,
            pendingRequestCount: tab.thread?.pendingRequestCount,
            unread: tab.unread,
          }),
          'data-tab-origin': origin.kind,
        },
      });
      const selectBtn = badge.createEl('button', {
        cls: 't3c-tab-badge-select',
        attr: {
          type: 'button',
          'data-tab-id': tab.id,
          tabindex: isCurrent ? '0' : '-1',
          'aria-current': String(isCurrent),
          'aria-label': isCurrent ? `当前标签：${title}${originSuffix}` : `切换到：${title}${originSuffix}`,
          title: isCurrent ? `${title}${originSuffix}` : `切换到：${title}${originSuffix}`,
        },
      });
      if (isCurrent) {
        badge.addClass('is-expanded');
        selectBtn.createSpan({ cls: 't3c-tab-badge-title', text: truncateMiddleText(title, 18) });
      } else {
        selectBtn.createSpan({ cls: 't3c-tab-badge-short', text: truncateMiddleText(title, 5) });
      }
      if (origin.kind !== 'new') {
        selectBtn.createSpan({ cls: 't3c-tab-origin', text: origin.label });
      }
      if (this.tabs.length > 1) {
        const closeBtn = badge.createEl('button', {
          cls: 't3c-tab-badge-close',
          text: '×',
          attr: { type: 'button', 'data-tab-id': tab.id, 'aria-label': `关闭标签：${title}`, title: `关闭标签：${title}` },
        });
        if (tab.id === focusedId && wasClose) restore = closeBtn;
        closeBtn.onclick = (event) => {
          event?.stopPropagation?.();
          void this.closeTab(tab.id);
        };
      }
      if (tab.id === focusedId && !wasClose && focused?.getAttribute('aria-current') !== 'true') restore = selectBtn;
      selectBtn.onclick = event => {
        if (event.detail === 0) this.selectTabFromNavigation(tab.id);
        else this.activateTab(tab.id);
      };
      selectBtn.onkeydown = event => {
        const next = tabNavigationIndex(event, index, this.tabs.length, 'horizontal');
        if (next !== undefined) this.selectTabFromNavigation(this.tabs[next].id);
      };
      badge.addEventListener('auxclick', event => {
        if (event.button === 1) {
          event.preventDefault();
          void this.closeTab(tab.id);
        }
      });
    }
    if (restore) restore.focus({ preventScroll: true });
    else if (focusedId) this.focusCurrentTab();
    this.updateOverflowButton();
    if (this.openPopover === 'tabs') this.renderTabOverflowPopover();
  }

  private updateOverflowButton(): void {
    const focused = this.tabBadgesEl.ownerDocument.activeElement;
    const overflowFocused = focused === this.tabOverflowBtn || this.tabOverflowPopover.contains(focused);
    if (this.rootEl.hasClass('is-wide')) {
      if (this.openPopover === 'tabs') this.closePopovers(false);
      if (overflowFocused || this.tabBadgesEl.contains(focused)) this.draftEl.focus({ preventScroll: true });
      return;
    }
    // Measure the space available without the button and its flex gap.
    if (this.tabs.length <= 2) this.tabOverflowBtn.hidden = true;
    const overflowed = this.tabs.length > 2
      || Number(this.tabBadgesEl.scrollWidth ?? 0) > Number(this.tabBadgesEl.clientWidth ?? 0) + 1;
    this.tabOverflowBtn.hidden = !overflowed;
    if (!overflowed) {
      if (this.openPopover === 'tabs') this.closePopovers(false);
      if (overflowFocused) this.focusCurrentTab();
    }
    this.revealTabBadge();
  }

  private revealTabBadge(): void {
    // Only scroll the strip, never the surrounding note or conversation.
    const strip = this.tabBadgesEl;
    if (!strip.clientWidth || strip.scrollWidth <= strip.clientWidth) return;
    const focused = strip.ownerDocument.activeElement;
    const badge = strip.contains(focused) ? focused?.parentElement : strip.querySelector('.is-expanded');
    if (!badge) return;
    const bounds = strip.getBoundingClientRect();
    const rect = badge.getBoundingClientRect();
    if (rect.left < bounds.left) strip.scrollLeft += rect.left - bounds.left;
    else if (rect.right > bounds.right) strip.scrollLeft += rect.right - bounds.right;
  }

  private refreshNoteFooter(): void {
    if (!this.visible) return;
    const tab = this.activeTab;
    const { path, selection } = this.noteReference(tab);
    this.noteRow.hidden = !path;
    const pinned = tab.knowledgeBinding.mode === 'pinned';
    const included = tab.includeCurrentNote;
    const name = path?.split('/').pop() ?? '';
    if (this.noteIcon.getAttribute('data-icon') !== (pinned ? 'pin' : 'file-text')) {
      const icon = pinned ? 'pin' : 'file-text';
      this.noteIcon.setAttribute('data-icon', icon);
      setIcon(this.noteIcon, icon);
    }
    if (this.noteFooterLabelEl.textContent !== name) this.noteFooterLabelEl.setText(name);
    this.noteFooterBtn.toggleClass('is-excluded', !included);
    this.noteFooterBtn.setAttribute('aria-pressed', String(included));
    this.noteFooterBtn.setAttribute('aria-label', `${pinned ? '固定笔记' : '当前笔记'} ${name}，点击${included ? '暂停' : '恢复'}自动引用`);
    this.noteFooterBtn.title = `${path ?? ''} · ${included ? '点击暂停自动引用' : '点击恢复自动引用'} · 右键${pinned ? '取消固定' : '固定'}`;
    this.selectionRange.hidden = !included || !selection;
    if (selection && included) {
      this.selectionRange.setText(`${selection.anchor} ×`);
      this.selectionRange.setAttribute('aria-label', `移除选区 ${selection.anchor}，保留路径`);
      this.selectionRange.title = `点击移除选区，保留路径\n${selection.text.slice(0, 180)}`;
    }
  }

  private composerActivity(tab = this.activeTab): ComposerActivity {
    if (tab.submitting) return 'submitting';
    if (tab.uncertainCommandId && tab.checking) return 'verifying';
    if (tab.uncertainCommandId) return 'uncertain';
    if (tab.checking) return 'checking';
    if (tab.busy) return 'busy';
    return 'ready';
  }

  private refreshBanner(): void {
    if (!this.visible) return;
    const tab = this.activeTab;
    const activity = this.composerActivity(tab);
    const safeLink = this.safeThreadLink(tab.thread);
    const displayError = this.storeState.connectionPhase === 'reconnecting'
      ? (this.storeState.connectionError ?? this.actionError)
      : (this.actionError ?? (this.storeState.connectionPhase === 'disconnected' ? this.storeState.connectionError : undefined));
    const banner = resolveStatusBanner({
      ready: this.ready,
      checking: tab.checking || this.storeState.connectionPhase === 'connecting',
      activity,
      error: displayError,
      threadError: tab.threadError,
      connectionPhase: this.storeState.connectionPhase,
      supportsApprovals: this.storeState.capabilities.supportsApprovals,
      hasUncertainDispatch: Boolean(tab.uncertainCommandId),
      thread: tab.thread,
      safeLink,
    });
    this.bannerEl.hidden = banner === null;
    this.bannerSettingsBtn.hidden = !banner?.showSettings;
    this.bannerRetryBtn.hidden = !banner?.showRetry;
    this.bannerRetryBtn.disabled = true;
    if (banner) {
      this.bannerEl.setAttribute('data-tone', banner.tone);
      this.bannerTextEl.setText(banner.message);
      this.bannerRetryBtn.disabled = tab.checking || (tab.busy && this.ready && !tab.threadError);
      this.bannerLinkEl.hidden = !banner.link;
      if (banner.link) this.bannerLinkEl.href = banner.link;
      else this.bannerLinkEl.removeAttribute('href');
    }
  }

  private refreshSendButton(): void {
    if (!this.visible) return;
    const tab = this.activeTab;
    const hasDraft = Boolean(this.draftEl.value.trim());
    const canStop = tab.busy && this.storeState.capabilities.supportsStop && Boolean(tab.threadId);
    const contextOverflow = (tab.contextPack?.omittedCount ?? 0) > 0;
    const contextUnavailable = (tab.contextPack?.unavailableCount ?? 0) > 0;
    const contextBlocked = contextOverflow || contextUnavailable;
    const projectBlocked = this.remoteProjectSelectionRequired();
    const connectionBlocked = this.connectionBlockedReason();
    const activity = this.composerActivity(tab);
    const activityCopy: Record<ComposerActivity, { label: string; title: string; busy: boolean }> = {
      ready: { label: '发送消息', title: '发送', busy: false },
      submitting: { label: '正在发送消息', title: '正在发送消息，请稍候', busy: true },
      uncertain: { label: '上一条消息待核对', title: '上一条消息待核对，请先核对', busy: false },
      verifying: { label: '正在核对上一条消息', title: '正在核对上一条消息，请稍候', busy: true },
      checking: { label: '正在读取会话', title: '正在读取会话，请稍候', busy: true },
      busy: { label: 'Agent 正在运行', title: 'Agent 正在运行，可点击停止运行', busy: true },
    };
    const copy = activityCopy[activity];
    this.stopBtn.hidden = !canStop;
    this.stopBtn.disabled = !canStop;
    this.stopBtn.setAttribute('aria-label', activity === 'busy' ? '停止运行：Agent 正在运行' : '停止运行');
    this.stopBtn.title = activity === 'busy' ? '停止运行：Agent 正在运行' : '停止运行';
    if (activity === 'busy') this.stopBtn.setAttribute('aria-busy', 'true');
    else this.stopBtn.removeAttribute('aria-busy');
    this.sendBtn.hidden = !hasDraft || canStop;
    this.sendBtn.disabled = !this.ready || projectBlocked || tab.busy || tab.checking || Boolean(tab.uncertainCommandId) || !hasDraft || contextBlocked;
    const sendTitle = contextUnavailable
      ? '本轮上下文有无法读取的条目，请先移除后再发送。'
      : contextOverflow
        ? '本轮上下文超出预算，请点击用量半圆管理引用。'
        : connectionBlocked
          ? connectionBlocked
          : projectBlocked
            ? '请先选择远程 T3 项目。'
            : copy.title;
    this.sendBtn.title = sendTitle;
    this.sendBtn.setAttribute('aria-label', sendTitle === copy.title ? copy.label : `${copy.label}：${sendTitle}`);
    if (copy.busy) this.sendBtn.setAttribute('aria-busy', 'true');
    else this.sendBtn.removeAttribute('aria-busy');
    this.draftEl.readOnly = tab.submitting;
    this.draftEl.setAttribute('aria-readonly', String(tab.submitting));
    this.contextTrayEl.querySelectorAll('button').forEach(chip => { chip.disabled = tab.submitting; });
  }

  private refreshUsageGauge(): void {
    const info = formatContextUsage(this.activeTab.contextUsage);
    const supported = this.storeState.capabilities.supportsContextUsage;
    const hasPercent = supported && info.percent !== undefined;
    const title = hasPercent
      ? `会话上下文 ${info.shortLabel} · ${info.detailLines[0]}`
      : (supported ? '暂无上下文用量数据' : '当前连接模式不返回用量');
    this.usageChipBtn.setAttribute('title', title);
    this.usageChipBtn.setAttribute('aria-label', `上下文与账号额度 · ${title}`);
    updateUsageGauge(this.usageArcEl, hasPercent ? info.percent : undefined);
  }

  private newSessionBlockedReason(tab = this.activeTab): string | undefined {
    if (this.storeState.connectionPhase === 'connecting' || (!this.ready && tab.checking)) return '正在连接 T3 Code…';
    if (!this.ready) return '本地 T3 Code 未连接，暂时无法新建会话';
    if (this.remoteProjectSelectionRequired()) return '请先选择远程 T3 项目';
    if (tab.submitting) return '正在发送消息，请稍候';
    if (tab.checking) return '正在读取会话，请稍候';
    return undefined;
  }

  private connectionBlockedReason(): string | undefined {
    switch (this.storeState.connectionPhase) {
      case 'connecting':
        return '正在连接 T3 Code…';
      case 'reconnecting':
        return '连接中断，正在重连…';
      case 'disconnected':
        return 'T3 Code 连接已断开，请点击重试。';
      default:
        return this.ready ? undefined : 'T3 Code 尚未连接，请先重试连接。';
    }
  }

  private refreshNewSessionActions(tab = this.activeTab): void {
    const reason = this.newSessionBlockedReason(tab);
    const buttons: Array<HTMLButtonElement | undefined> = [this.newThreadBtn, this.wideNewThreadBtn];
    for (const btn of buttons) {
      if (!btn) continue;
      btn.disabled = Boolean(reason);
      btn.title = reason ? `新建会话：${reason}` : '当前标签新建会话';
      btn.setAttribute('aria-label', reason ? `当前标签新建会话：${reason}` : '当前标签新建会话');
    }
  }

  private renderStarters(): void {
    if (!this.startersEl) return;
    const hasNote = Boolean(this.note()?.file);
    const prompts = starterPrompts(hasNote);
    const sig = prompts.join('\u0000');
    if (this.startersEl.getAttribute('data-sig') === sig) return;
    this.startersEl.setAttribute('data-sig', sig);
    this.startersEl.empty();
    for (const prompt of prompts) {
      const chip = this.button(this.startersEl, prompt, () => {
        const tab = this.activeTab;
        if (tab.submitting) return;
        if (this.draftEl.value.trim()) {
          this.draftEl.focus();
          return;
        }
        this.draftEl.value = prompt;
        tab.draft = prompt;
        tab.restoreNotice = undefined;
        this.autoResizeDraft();
        this.refreshSendButton();
        this.draftEl.focus();
        this.scheduleSessionSnapshot();
      });
      chip.addClass('t3c-starter-chip');
    }
  }

  private refreshControls(): void {
    if (!this.visible) return;
    const tab = this.activeTab;
    if (!tab.threadId) {
      this.approvalAreaEl.empty();
      this.approvalAreaEl.hidden = true;
    }
    const adapter = this.app.vault.adapter;
    const vaultPath = adapter instanceof FileSystemAdapter ? adapter.getBasePath() : '';
    const path = vaultPath;
    this.wideProjectEl.setText(path ? (basename(path) || path) : '未打开知识库');
    this.wideProjectEl.title = path;

    this.renderTabBadges();
    this.refreshBanner();
    this.refreshSendButton();
    this.refreshNewSessionActions(tab);
    this.restoreNoticeEl.hidden = !tab.restoreNotice;
    if (tab.restoreNotice) this.restoreNoticeEl.setText(tab.restoreNotice);
    this.renderDraftHint();
    this.renderStarters();

    const trigger = formatModelTrigger(tab.selection, tab.thread);
    this.modelPrimaryEl.setText(tab.thread ? tab.thread.model || '模型' : tab.selection?.model || '模型');
    this.modelSecondaryEl.setText(trigger.secondary ? `· ${trigger.secondary}` : '');
    this.modelSecondaryEl.hidden = !trigger.secondary;
    this.modelChipBtn.title = trigger.full;
    this.modelChipBtn.setAttribute('aria-label', trigger.full);
    const activeProviderId = tab.thread?.providerInstanceId ?? tab.selection?.provider ?? '';
    const activeProviderDesc = activeProviderId
      ? this.storeState.providers.find(p => p.instanceId === activeProviderId)
      : undefined;
    const modelIconSig = `${activeProviderId}|${activeProviderDesc?.driver ?? ''}|${activeProviderDesc?.displayName ?? ''}`;
    if (modelIconSig !== this.lastModelIconSig) {
      this.lastModelIconSig = modelIconSig;
      if (!activeProviderId) {
        this.modelIconEl.empty();
        this.modelIconEl.removeAttribute('data-agent-brand');
        setIcon(this.modelIconEl, 'cpu');
      } else {
        renderAgentIcon(this.modelIconEl, {
          provider: activeProviderId,
          driver: activeProviderDesc?.driver,
          displayName: activeProviderDesc?.displayName,
        });
      }
    }

    const previewMode = tab.thread?.runtimeMode ?? this.newSessionRuntimeMode(tab);
    const modeMeta = RUNTIME_MODES.find(m => m.id === previewMode);
    setIcon(this.permIconEl, modeMeta?.icon ?? 'lock');
    this.permLabelEl.setText(modeMeta?.shortLabel ?? (previewMode ? '权限未知' : '权限'));
    this.permChipBtn.toggleClass('is-alert', previewMode === 'full-access');
    const permAccessibleName = modeMeta
      ? `运行权限：${modeMeta.label}`
      : (previewMode ? '运行权限：未知' : '运行权限：新会话默认需要审批');
    this.permChipBtn.setAttribute('aria-label', permAccessibleName);
    this.permChipBtn.title = permAccessibleName;

    this.refreshNoteFooter();
    this.refreshUsageGauge();
    this.renderSessionLists();
    this.renderRemoteProjectSelector();
  }

  private renderRemoteProjectSelector(): void {
    if (!this.remoteProjectEl) return;
    const remote = isRemoteServerUrl(this.plugin.settings.serverUrl);
    this.remoteProjectEl.hidden = !remote;
    if (!remote) {
      if (this.remoteProjectErrorEl) this.remoteProjectErrorEl.hidden = true;
      return;
    }
    const projects = this.storeState.remoteProjects;
    const selected = this.remoteProjectSwitchingId ?? this.storeState.selectedRemoteProjectId ?? '';
    this.remoteProjectEl.empty();
    this.remoteProjectEl.createEl('option', {
      text: projects.length ? '选择远程项目…' : '未发现可用远程项目',
      value: '',
    });
    for (const project of projects) {
      this.remoteProjectEl.createEl('option', {
        text: project.title + ' · ' + project.workspaceRoot,
        value: project.id,
      });
    }
    this.remoteProjectEl.value = selected;
    this.remoteProjectEl.disabled = this.remoteProjectSwitching
      || projects.length === 0
      || this.storeState.connectionPhase !== 'connected-rpc';
    this.remoteProjectEl.setAttribute('aria-busy', String(this.remoteProjectSwitching));
    this.remoteProjectEl.title = this.remoteProjectSwitching
      ? '正在切换远程项目…'
      : (this.connectionBlockedReason() ?? '选择远程 T3 项目');
    if (this.remoteProjectErrorEl) {
      const errorId = this.remoteProjectErrorId;
      this.remoteProjectErrorEl.hidden = !errorId || !this.remoteProjectErrorMessage;
      if (errorId && this.remoteProjectErrorMessage) {
        const project = projects.find(candidate => candidate.id === errorId);
        const target = project?.title ?? errorId;
        this.remoteProjectErrorTextEl.setText(`切换远程项目“${target}”失败：${this.remoteProjectErrorMessage}`);
        this.remoteProjectRetryBtn.disabled = this.remoteProjectSwitching;
      }
    }
  }

  private renderMessages(messages: Message[]): void {
    const nearBottom = this.messagesEl.scrollHeight - this.messagesEl.scrollTop - this.messagesEl.clientHeight < 60;
    this.welcomeEl.hidden = messages.length > 0;
    this.messagesEl.hidden = messages.length === 0;
    this.navRailEl.hidden = messages.length < 2;
    const remaining = new Set(this.rows.keys());
    let cursor = this.messagesEl.firstElementChild;
    for (const message of messages) {
      remaining.delete(message.id);
      const previous = this.rows.get(message.id);
      const entry = previous && previous.message.role === message.role
        ? this.updateExistingRow(previous, message)
        : this.createRow(message, previous);
      if (entry.element !== cursor) this.messagesEl.insertBefore(entry.element, cursor);
      cursor = entry.element.nextElementSibling;
      this.rows.set(message.id, entry);
    }
    for (const id of remaining) {
      const stale = this.rows.get(id);
      if (stale) {
        this.disposeRow(stale);
        stale.element.remove();
      }
      this.rows.delete(id);
    }
    this.syncRowActions(messages);
    if (nearBottom) this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  }

  /** Consecutive assistant paragraphs form one reply; only its last paragraph carries whole-reply actions. */
  private syncRowActions(messages: Message[]): void {
    let index = 0;
    while (index < messages.length) {
      const current = messages[index];
      if (current.role !== 'assistant') {
        const entry = this.rows.get(current.id);
        if (entry) this.removeRowActions(entry);
        index++;
        continue;
      }
      let end = index;
      while (end + 1 < messages.length && messages[end + 1].role === 'assistant') end++;
      const block = messages.slice(index, end + 1);
      for (let i = index; i < end; i++) {
        const entry = this.rows.get(messages[i].id);
        if (entry) this.removeRowActions(entry);
      }
      const lastEntry = this.rows.get(messages[end].id);
      if (lastEntry) {
        if (block.some(message => message.streaming)) this.removeRowActions(lastEntry);
        else this.ensureRowActions(lastEntry);
      }
      index = end + 1;
    }
  }

  private removeRowActions(entry: RowEntry): void {
    entry.element.querySelector('.t3c-msg-actions')?.remove();
  }

  private assistantBlockText(entry: RowEntry): string {
    const messages = this.activeTab.messages;
    const index = messages.findIndex(message => message.id === entry.message.id);
    if (index < 0) return entry.message.text;
    let start = index;
    while (start > 0 && messages[start - 1].role === 'assistant') start--;
    let end = index;
    while (end + 1 < messages.length && messages[end + 1].role === 'assistant') end++;
    return messages.slice(start, end + 1).map(message => message.text).join('\n\n');
  }

  private ensureRowActions(entry: RowEntry): void {
    if (entry.element.querySelector('.t3c-msg-actions')) return;
    const actions = entry.element.createDiv({ cls: 't3c-msg-actions' });
    const proposals = parseEditProposals(this.assistantBlockText(entry));
    if (proposals.length > 0) {
      this.iconButton(actions, 'square-pen', `审阅 ${proposals.length} 个编辑提案`, () => this.openEditReview(proposals));
    }
    this.iconButton(actions, 'copy', '复制整条回复 Markdown', async () => {
      await navigator.clipboard.writeText(this.assistantBlockText(entry));
      if (this.ready && this.actionError) this.setActionError(undefined);
      new Notice('已复制 Markdown。');
    });
    this.iconButton(actions, 'corner-down-left', '插入整条回复到当前光标处', () => {
      const editor = this.note()?.editor;
      if (!editor) throw new Error('请先打开要插入内容的 Markdown 笔记。');
      const safe = sanitizeMarkdownForInsertion(this.assistantBlockText(entry));
      if (safe.inertFallback) {
        new Notice('回复超过 40,000 字符，未插入；请复制后分段插入。');
        return;
      }
      editor.replaceRange(safe.text, editor.getCursor());
      if (this.ready && this.actionError) this.setActionError(undefined);
      new Notice(safe.neutralizedCount > 0
        ? `已插入当前光标处（已中性化 ${safe.neutralizedCount} 处不安全内容，Ctrl+Z 可撤销）。`
        : '已插入当前光标处（Ctrl+Z 可撤销）。');
    });
  }

  private async openEditReview(proposals: NoteEditProposal[]): Promise<void> {
    const noteView = this.note();
    const deps = {
      ...(noteView?.file?.path ? { activePath: noteView.file.path } : {}),
      ...(noteView?.editor ? { activeEditor: noteView.editor } : {}),
    };
    const prepared: PreparedEditProposal[] = [];
    const errors: string[] = [];
    for (const proposal of proposals) {
      try {
        prepared.push(await prepareEditProposal(this.app, proposal, deps));
      } catch (error) {
        errors.push(error instanceof Error ? error.message : `无法准备 ${proposal.path}`);
      }
    }
    if (prepared.length === 0) {
      this.setActionError(errors.join('；') || '没有可应用的编辑提案。');
      return;
    }
    if (errors.length > 0) new Notice(errors.join('；'));
    const tab = this.activeTab;
    new EditReviewModal(this.app, prepared, {
      apply: async proposal => {
        await applyPreparedEdit(this.app, proposal, deps);
        const [audit, output] = await Promise.allSettled([
          this.plugin.appendEditAudit({
            proposalId: proposal.id,
            path: proposal.path,
            kind: proposal.kind,
            approvedAt: new Date().toISOString(),
            result: 'applied',
            undoable: proposal.kind === 'replace-selection',
          }),
          tab.threadId
            ? this.plugin.recordKnowledgeOutput(tab.threadId, proposal.path, 'note')
            : Promise.resolve(),
        ]);
        if (audit.status === 'rejected' || output.status === 'rejected') {
          new Notice('编辑已写入，但审计或会话产出记录未能保存；文件本身不受影响。');
        }
      },
      reject: proposal => {
        void this.plugin.appendEditAudit({
          proposalId: proposal.id,
          path: proposal.path,
          kind: proposal.kind,
          approvedAt: new Date().toISOString(),
          result: 'rejected',
          undoable: false,
        });
      },
      fail: (proposal, error) => {
        void this.plugin.appendEditAudit({
          proposalId: proposal.id,
          path: proposal.path,
          kind: proposal.kind,
          approvedAt: new Date().toISOString(),
          result: 'failed',
          undoable: false,
        });
        this.setActionError(error instanceof Error ? error.message : '编辑写入失败。');
      },
    }, {
      getBlockedReason: () => this.editWriteBlockedReason(),
    }).open();
  }

  private editWriteBlockedReason(): string | undefined {
    if (this.storeState.connectionPhase === 'disconnected' || this.storeState.connectionPhase === 'reconnecting') {
      return 'T3 Code 连接已断开，写入已锁定。请重新连接后再次批准编辑。';
    }
    if (!this.ready) {
      return 'T3 Code 尚未就绪，写入已锁定。请等待连接恢复后再次批准编辑。';
    }
    return undefined;
  }

  private updateExistingRow(entry: RowEntry, message: Message): RowEntry {
    if (entry.message.text === message.text && entry.message.streaming === message.streaming) {
      return entry;
    }
    if (message.role === 'user') {
      entry.message = message;
      const parsed = parseContextEnvelope(message.text);
      entry.bodyEl?.setText(parsed.prompt);
      entry.element.querySelector('.t3c-user-context')?.remove();
      this.renderUserContextSummary(entry.element, parsed);
      return entry;
    }
    if (!entry.bodyEl) {
      return this.createRow(message, entry);
    }
    entry.element.toggleClass('is-streaming', message.streaming);
    entry.message = message;
    this.scheduleAssistantRender(entry, message.text, !message.streaming);
    return entry;
  }

  private createRow(message: Message, previous?: RowEntry): RowEntry {
    if (previous) this.disposeRow(previous);
    const row = previous?.element ?? this.messagesEl.createDiv({ cls: 't3c-msg' });
    row.empty();
    row.toggleClass('is-user', message.role === 'user');
    row.toggleClass('is-assistant', message.role === 'assistant');
    row.toggleClass('is-streaming', message.role === 'assistant' && message.streaming);
    if (message.role === 'user') {
      row.setAttribute('aria-label', '你的消息');
      const parsed = parseContextEnvelope(message.text);
      const bodyEl = row.createDiv({ cls: 't3c-msg-user-body', text: parsed.prompt });
      this.renderUserContextSummary(row, parsed);
      return { message, element: row, bodyEl, renderSeq: (previous?.renderSeq ?? 0) + 1, lastRenderAt: 0 };
    }
    row.removeAttribute('aria-label');
    const bodyEl = row.createDiv({ cls: 't3c-markdown' });
    const entry: RowEntry = {
      message,
      element: row,
      bodyEl,
      renderSeq: (previous?.renderSeq ?? 0) + 1,
      lastRenderAt: 0,
    };
    this.scheduleAssistantRender(entry, message.text, !message.streaming);
    return entry;
  }

  private renderUserContextSummary(
    row: HTMLElement,
    parsed: ReturnType<typeof parseContextEnvelope>,
  ): void {
    if (parsed.items.length === 0) return;
    const details = row.createEl('details', { cls: 't3c-user-context' });
    details.createEl('summary', {
      text: `本轮上下文 · ${parsed.items.length} 个来源${parsed.estimatedTokens ? ` · ~${parsed.estimatedTokens.toLocaleString()} tokens` : ''}`,
    });
    const list = details.createDiv({ cls: 't3c-user-context-list' });
    for (const item of parsed.items) {
      const entry = list.createDiv({ cls: 't3c-user-context-item' });
      entry.createSpan({ cls: 't3c-user-context-path', text: item.path });
      entry.createSpan({
        cls: 't3c-user-context-meta',
        text: [
          item.kind ?? 'note',
          item.status === 'truncated'
            ? '已截断'
            : item.status === 'omitted'
              ? '已排除'
              : item.status === 'unavailable'
                ? '无法读取'
                : '已包含',
          item.chars !== undefined ? `${item.chars.toLocaleString()} 字` : '',
          item.retrievalReason?.length ? item.retrievalReason.join(' · ') : '',
        ].filter(Boolean).join(' · '),
      });
    }
  }

  private scheduleAssistantRender(entry: RowEntry, text: string, immediate: boolean): void {
    if (immediate && entry.throttleTimer !== undefined) {
      window.clearTimeout(entry.throttleTimer);
      entry.throttleTimer = undefined;
    }
    if (entry.lastRenderedText === text) return;
    if (immediate) {
      void this.flushAssistantRender(entry, text);
      return;
    }
    const elapsed = Date.now() - entry.lastRenderAt;
    if (elapsed >= 120) {
      window.clearTimeout(entry.throttleTimer);
      entry.throttleTimer = undefined;
      void this.flushAssistantRender(entry, text);
      return;
    }
    if (entry.throttleTimer !== undefined) return;
    entry.throttleTimer = window.setTimeout(() => {
      entry.throttleTimer = undefined;
      void this.flushAssistantRender(entry, entry.message.text);
    }, Math.max(16, 120 - elapsed));
  }

  private async flushAssistantRender(entry: RowEntry, text: string): Promise<void> {
    if (!this.visible || !entry.bodyEl) return;
    const seq = ++entry.renderSeq;
    entry.lastRenderAt = Date.now();
    entry.lastRenderedText = text;
    const comp = new Component();
    comp.load();
    let wasNearBottom = false;
    const committed = await renderSafeMarkdown(
      this.app,
      text,
      entry.bodyEl,
      comp,
      () => {
        const ok = this.visible && Boolean(entry.element.parentElement) && entry.renderSeq === seq;
        if (ok) {
          wasNearBottom = this.messagesEl.scrollHeight - this.messagesEl.scrollTop - this.messagesEl.clientHeight < 60;
        }
        return ok;
      },
    );
    if (!committed) {
      comp.unload();
      return;
    }
    const prev = entry.renderComponent;
    entry.renderComponent = this.addChild(comp);
    if (prev && prev !== comp) {
      this.removeChild(prev);
      prev.unload();
    }
    if (wasNearBottom) this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  }
}
