import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { Component, FileSystemAdapter, ItemView, MarkdownView, Notice, setIcon } from 'obsidian';
import type { Editor, TFile, WorkspaceLeaf } from 'obsidian';
import type ObsidianT3CodePlugin from '../main';
import { composePrompt } from '../context';
import { configuredModels } from '../settings';
import { redactSensitiveText } from '../t3/auth';
import {
  CLI_BACKEND_CAPABILITIES,
  type BackendModelSelection,
  type ContextUsageSnapshot,
  type OlderSettledPage,
  type RuntimeRequestItem,
  type ThreadDetail,
  type TurnItemSummary,
} from '../t3/backend';
import { T3BackendManager } from '../t3/backend-manager';
import type { CliThread, ModelSelection } from '../t3/cli';
import { UncertainWriteError } from '../t3/rpc-backend';
import type { T3StoreState } from '../t3/store';
import type { Message } from '../t3/transcript';
import { resolveWorkspacePath, workspacesOverlap } from '../t3/workspace';
import { collectHistoryReplies, filterHistoryReplies, type HistoryReplyItem } from './history-replies';
import { renderSafeMarkdown } from './markdown';
import { composeAttachments } from './note-attachments';
import { buildProjectStorageKey, sanitizeSessionSnapshot, type PersistedTabSnapshot } from './session-snapshot';
import {
  ACTIVE_THREAD_STATUSES,
  buildModelCatalog,
  buildModelCatalogFromProviders,
  filterThreads,
  formatContextUsage,
  formatElapsedMs,
  formatModelTrigger,
  formatQuotaSummary,
  formatRelativeTime,
  groupThreads,
  resolveLayoutMode,
  resolveStatusBanner,
  resolveTabBadgeStatus,
  starterPrompts,
  type ModelCatalogItem,
  type SessionGroupMode,
} from './sidebar-model';

export const VIEW_TYPE_OBSIDIAN_T3_CODE = 'obsidian-t3-code-chat-view';

const SVG_NS = 'http://www.w3.org/2000/svg';
const GAUGE_ARC_LENGTH = 23.88;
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

interface StashedDraft {
  draft: string;
  notes: TFile[];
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
  notes: TFile[];
  messages: Message[];
  turnItems: TurnItemSummary[];
  runtimeRequests: RuntimeRequestItem[];
  contextUsage?: ContextUsageSnapshot;
  pendingRuntimeMode?: string;
  activeRunId?: string;
  uncertainCommandId?: string;
  uncertainDraft?: string;
  uncertainNotes?: TFile[];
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
  private openPopover: 'history' | 'model' | 'usage' | 'perm' | null = null;
  private wideSearchVisible = false;
  private lastTabBadgesSig?: string;
  private lastSessionListSig?: string;
  private olderLoading = false;
  private olderError?: string;
  private expandedTurnItems = new Set<string>();
  private mentionOpen = false;
  private pendingMentionAt?: number;
  private mentionStart = 0;
  private mentionQuery = '';
  private mentionItems: TFile[] = [];
  private mentionSelectedIndex = 0;

  private backendManager?: T3BackendManager;
  private storeUnsub?: () => void;
  private storeState: T3StoreState = {
    connectionPhase: 'idle',
    capabilities: { ...CLI_BACKEND_CAPABILITIES },
    providers: [],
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
  private vaultOverlapCache?: { vaultPath: string; projectPath: string; overlaps: boolean };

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
  private bannerLinkEl!: HTMLAnchorElement;

  private replyPaletteEl!: HTMLElement;
  private replySearchEl!: HTMLInputElement;
  private replyListEl!: HTMLElement;
  private replyPreviewMetaEl!: HTMLElement;
  private replyPreviewBodyEl!: HTMLElement;
  private replyInsertBtn!: HTMLButtonElement;
  private replyPaletteOpen = false;
  private replyItems: HistoryReplyItem[] = [];
  private replyFiltered: HistoryReplyItem[] = [];
  private replySelectedIndex = 0;
  private replyTarget?: ReplyTarget;
  private replyLoadSeq = 0;
  private replyPreviewSeq = 0;
  private replyPreviewComp?: Component;

  private contextTrayEl!: HTMLElement;
  private draftEl!: HTMLTextAreaElement;
  private sendBtn!: HTMLButtonElement;
  private stopBtn!: HTMLButtonElement;
  private modelChipBtn!: HTMLButtonElement;
  private modelIconEl!: HTMLElement;
  private modelPrimaryEl!: HTMLElement;
  private modelSecondaryEl!: HTMLElement;
  private modelPopover!: HTMLElement;
  private usageChipBtn!: HTMLButtonElement;
  private usageArcEl!: SVGPathElement;
  private usageLabelEl!: HTMLElement;
  private usagePopover!: HTMLElement;
  private permChipBtn!: HTMLButtonElement;
  private permIconEl!: HTMLElement;
  private permLabelEl!: HTMLElement;
  private permPopover!: HTMLElement;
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

  private createTab(seed?: { draft?: string; notes?: TFile[]; selection?: ModelSelection }): SidebarTab {
    const num = this.nextTabNumber++;
    const defaultSel = seed?.selection ?? configuredModels(this.plugin.settings)[0];
    return {
      id: `tab-${num}`,
      badgeNumber: num,
      selection: defaultSel,
      extraOptions: {},
      draft: seed?.draft ?? '',
      notes: seed?.notes ? [...seed.notes] : [],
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
    await this.flushSessionSnapshot();
    this.visible = false;
    this.openPopover = null;
    this.vaultOverlapCache = undefined;
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    this.stopResize();
    window.clearInterval(this.elapsedTimer);
    this.elapsedTimer = undefined;
    this.storeUnsub?.();
    this.storeUnsub = undefined;
    for (const tab of this.tabs) this.abortTab(tab);
    for (const entry of this.rows.values()) this.disposeRow(entry);
    this.rows.clear();
    await this.backendManager?.dispose();
  }

  /** Refresh permission affordances after the Vault safety opt-in changes. */
  permissionsChanged(): void {
    if (!this.visible) return;
    if (this.plugin.settings.allowVaultNonApproval !== true) {
      for (const tab of this.tabs) {
        if (!tab.threadId) tab.pendingRuntimeMode = undefined;
      }
    }
    this.refreshControls();
    if (this.openPopover === 'perm') this.renderPermPopover();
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

  async pairWithCode(code: string): Promise<{ mode: 'rpc' | 'cli'; fallbackReason?: string }> {
    if (this.plugin.settings.backendPreference === 'cli') {
      throw new Error('当前为「仅使用 CLI 模式」，无法通过配对切换至 RPC 实时模式；请先切换为「RPC 优先 + CLI 降级」并保存后再配对。');
    }
    const manager = this.ensureManager();
    const paired = await manager.pairWithCode(code);
    this.actionError = undefined;
    await this.check(true);
    const snap = manager.store.getSnapshot();
    const fallbackReason = this.actionError ?? paired.fallbackReason ?? (manager.activeMode === 'cli' ? snap.connectionError : undefined);
    const mode = this.ready && manager.activeMode === 'rpc' ? 'rpc' : 'cli';
    return {
      mode,
      ...(mode === 'cli' && fallbackReason ? { fallbackReason } : {}),
    };
  }

  private handleStoreUpdate(state: T3StoreState): void {
    const providersChanged = this.storeState.providers !== state.providers
      || this.storeState.capabilities !== state.capabilities;
    this.storeState = state;
    this.cachedThreads = state.threads;
    if (state.connectionPhase === 'connected-rpc' || state.connectionPhase === 'fallback-cli') {
      this.threadsLoaded = true;
      if (this.workspaceValidated) this.ready = true;
    } else if (state.connectionPhase === 'disconnected' || state.connectionPhase === 'reconnecting') {
      this.ready = false;
      if (state.connectionPhase === 'disconnected') {
        for (const tab of this.tabs) {
          if (!tab.submitting) {
            tab.busy = false;
            tab.runStartedAt = undefined;
          }
        }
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
    setIcon(this.welcomeEl.createDiv({ cls: 't3c-welcome-icon' }), 'message-square');
    this.welcomeEl.createEl('strong', { text: '开始新对话' });
    this.welcomeEl.createEl('p', { text: '提出问题，或通过 @ 提及知识库中的笔记。' });
    this.startersEl = this.welcomeEl.createDiv({ cls: 't3c-starters', attr: { 'aria-label': '快捷提问' } });

    this.messagesEl = wrap.createDiv({ cls: 't3c-messages', attr: { role: 'log', 'aria-live': 'off' } });
    this.messagesEl.hidden = true;
    this.turnItemsEl = wrap.createDiv({ cls: 't3c-turn-items' });
    this.turnItemsEl.hidden = true;
    this.approvalAreaEl = wrap.createDiv({ cls: 't3c-approval-area' });
    this.approvalAreaEl.hidden = true;
    this.runIndicatorEl = wrap.createDiv({ cls: 't3c-run-indicator' });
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
    this.historySearchInput.oninput = () => {
      this.historyQuery = this.historySearchInput.value;
      this.renderSessionLists();
    };
    this.historyGroupBtn = this.button(hHead, '时间', () => this.toggleGroupMode());
    this.historyGroupBtn.addClass('t3c-mini-btn');
    this.iconButton(hHead, 'refresh-cw', '刷新会话列表', () => this.refreshThreadList(true));
    this.historyListEl = this.historyPopover.createDiv({ cls: 't3c-history-list' });

    this.modelPopover = parent.createDiv({ cls: 't3c-popover t3c-model-popover', attr: { role: 'dialog', 'aria-label': 'Agent · 模型 · 思考度', tabindex: '-1' } });
    this.modelPopover.hidden = true;

    this.usagePopover = parent.createDiv({ cls: 't3c-popover t3c-usage-popover', attr: { role: 'dialog', 'aria-label': '上下文与账号额度', tabindex: '-1' } });
    this.usagePopover.hidden = true;

    this.permPopover = parent.createDiv({ cls: 't3c-popover t3c-perm-popover', attr: { role: 'dialog', 'aria-label': '运行权限说明', tabindex: '-1' } });
    this.permPopover.hidden = true;

    this.mentionPopoverEl = parent.createDiv({ cls: 't3c-popover t3c-mention-popover', attr: { id: 't3c-mention-list', role: 'listbox', 'aria-label': '引用笔记' } });
    this.mentionPopoverEl.hidden = true;
  }

  private buildComposerArea(parent: HTMLElement): void {
    const area = parent.createDiv({ cls: 't3c-composer-area' });

    const navRow = area.createDiv({ cls: 't3c-input-nav-row' });
    this.tabBadgesEl = navRow.createDiv({ cls: 't3c-tab-badges' });
    const navActions = navRow.createDiv({ cls: 't3c-nav-actions' });
    this.iconButton(navActions, 'plus', '新开标签页', () => this.openNewTab());
    this.newThreadBtn = this.iconButton(navActions, 'square-pen', '当前标签新建会话', () => this.switchThread(undefined));
    this.newThreadBtn.addClass('t3c-new-session-btn');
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
    this.bannerLinkEl = bannerActions.createEl('a', { text: '在 T3 Code 中打开 ↗', attr: { target: '_blank', rel: 'noopener noreferrer' } });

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

    const taRow = wrapper.createDiv({ cls: 't3c-textarea-row' });
    this.draftEl = taRow.createEl('textarea', {
      cls: 't3c-textarea',
      placeholder: '输入消息… Enter 发送 · Shift+Enter 换行 · @ 引用笔记',
      attr: {
        'aria-label': '消息',
        'aria-autocomplete': 'list',
        'aria-controls': 't3c-mention-list',
        'aria-expanded': 'false',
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
    this.usageLabelEl = this.usageChipBtn.createSpan({ cls: 't3c-usage-pct', text: '—' });
    this.usageChipBtn.onclick = () => this.togglePopover('usage');

    this.permChipBtn = toolbar.createEl('button', { cls: 't3c-chip t3c-perm-chip', attr: { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' } });
    this.permIconEl = this.permChipBtn.createSpan({ cls: 't3c-chip-ico' });
    this.permLabelEl = this.permChipBtn.createSpan({ cls: 't3c-perm-label' });
    setIcon(this.permChipBtn.createSpan({ cls: 't3c-chip-chev' }), 'chevron-down');
    this.permChipBtn.onclick = () => this.togglePopover('perm');

    this.noteFooterBtn = area.createEl('button', { cls: 't3c-note-footer', attr: { type: 'button' } });
    setIcon(this.noteFooterBtn.createSpan({ cls: 't3c-note-footer-ico' }), 'file-text');
    this.noteFooterLabelEl = this.noteFooterBtn.createSpan({ cls: 't3c-note-footer-label' });
    this.noteFooterBtn.onclick = () => {
      const next = !this.plugin.settings.includeNote;
      void this.plugin.updateSettings({ includeNote: next })
        .then(() => {
          if (this.ready) this.actionError = undefined;
          this.refreshControls();
        })
        .catch(() => this.setActionError('无法保存笔记上下文选项。'));
    };

    this.draftEl.oninput = () => {
      this.activeTab.draft = this.draftEl.value;
      if (this.ready && this.actionError) {
        this.actionError = undefined;
        this.refreshBanner();
      }
      this.activeTab.restoreNotice = undefined;
      this.restoreNoticeEl.hidden = true;
      this.autoResizeDraft();
      this.refreshSendButton();
      this.scheduleSessionSnapshot();
      this.syncMentionFromInput();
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
    addNavAction('搜索', 'search', () => {
      if (this.wideSearchVisible) {
        this.wideSearchVisible = false;
        this.wideSearchWrapEl.hidden = true;
        if (this.historyQuery) {
          this.historyQuery = '';
          this.wideSearchInput.value = '';
          this.renderSessionLists();
        }
      } else {
        this.openWideSearch();
      }
    });

    this.wideSearchWrapEl = this.wideSidebarEl.createDiv({ cls: 't3c-wide-search' });
    this.wideSearchWrapEl.hidden = true;
    this.wideSearchInput = this.wideSearchWrapEl.createEl('input', { attr: { type: 'search', placeholder: '过滤会话…', 'aria-label': '过滤会话' } });
    this.wideSearchInput.oninput = () => {
      this.historyQuery = this.wideSearchInput.value;
      this.renderSessionLists();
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
    const preview = body.createDiv({ cls: 't3c-rp-preview' });
    this.replyPreviewMetaEl = preview.createDiv({ cls: 't3c-rp-preview-meta' });
    this.replyPreviewBodyEl = preview.createDiv({ cls: 't3c-markdown t3c-rp-markdown', attr: { 'aria-live': 'polite' } });

    const actions = this.replyPaletteEl.createDiv({ cls: 't3c-rp-actions' });
    this.replyInsertBtn = this.button(actions, '插入当前光标处', () => this.insertReplyFromPalette());
    this.replyInsertBtn.addClass('t3c-solid-btn', 't3c-rp-insert');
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
    if (this.replyFiltered.length === 0) {
      this.replyListEl.createEl('p', { cls: 't3c-empty-msg', text: '无匹配回复，试试其他关键词。' });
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
    const meta = item
      ? [`来自「${item.threadTitle}」`, `${item.charCount} 字`, [item.provider, item.model].filter(Boolean).join(' · ')].filter(Boolean).join(' · ')
      : '未选择回复';
    this.replyPreviewMetaEl.setText(meta);
    this.renderReplyPreview(item);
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
    target.editor.replaceRange(item.text, target.editor.getCursor());
    new Notice('已插入历史回复到当前光标处（Ctrl+Z 可撤销）。');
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
      if (!this.openPopover) return;
      const target = event.target as Node | null;
      const insidePopover = [this.historyPopover, this.modelPopover, this.usagePopover, this.permPopover].some(p => p.contains(target));
      const insideTrigger = [this.historyBtn, this.modelChipBtn, this.usageChipBtn, this.permChipBtn].some(b => b.contains(target));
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
        if (!this.openPopover) return;
        event.preventDefault();
        event.stopPropagation();
        this.closePopovers(true);
        return;
      }
    });
    this.resizerEl.onpointerdown = event => this.startResize(event);
    this.resizerEl.onkeydown = event => this.handleResizeKey(event);
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.refreshNoteFooter()));
    this.registerEvent(this.app.workspace.on('file-open', () => this.refreshNoteFooter()));
    this.registerDomEvent(doc, 'selectionchange', () => this.refreshNoteFooter());
  }

  private setupResizeObserver(root: HTMLElement): void {
    const win = root.ownerDocument.defaultView;
    const RO = win?.ResizeObserver ?? (typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined);
    const applyWidth = (width: number) => {
      if (width <= 0) return;
      const mode = resolveLayoutMode(width);
      root.toggleClass('is-wide', mode === 'wide');
      root.toggleClass('is-narrow', mode === 'narrow');
      this.updateDraftPlaceholder(mode);
      if (mode === 'wide') {
        if (this.openPopover === 'history') this.closePopovers(false);
        this.clampWideSidebarWidth(this.wideSidebarWidth, width);
        if (!this.threadsLoaded && this.ready) void this.refreshThreadList(false);
      }
    };
    if (RO) {
      this.resizeObserver = new RO(entries => {
        const w = entries.at(-1)?.contentRect.width ?? root.getBoundingClientRect().width;
        applyWidth(w);
      });
      this.resizeObserver.observe(root);
    }
    applyWidth(root.getBoundingClientRect().width);
  }

  private clampWideSidebarWidth(requested: number, totalWidth = this.rootEl.getBoundingClientRect().width): void {
    const maxW = Math.max(MIN_WIDE_SIDEBAR_WIDTH, totalWidth - MIN_CHAT_COL_WIDTH - RESIZER_WIDTH);
    const clamped = Math.round(Math.min(Math.max(requested, MIN_WIDE_SIDEBAR_WIDTH), maxW));
    this.wideSidebarWidth = clamped;
    this.rootEl.style.setProperty('--t3c-wide-sidebar-width', `${clamped}px`);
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
    const svg = parent.ownerDocument.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    const track = parent.ownerDocument.createElementNS(SVG_NS, 'path');
    track.setAttribute('d', 'M 3.05 11 A 5.7 5.7 0 1 1 12.95 11');
    track.setAttribute('fill', 'none');
    track.setAttribute('stroke', 'currentColor');
    track.setAttribute('stroke-opacity', '0.28');
    track.setAttribute('stroke-width', '2');
    track.setAttribute('stroke-linecap', 'round');
    svg.appendChild(track);

    const arc = parent.ownerDocument.createElementNS(SVG_NS, 'path');
    arc.setAttribute('d', 'M 3.05 11 A 5.7 5.7 0 1 1 12.95 11');
    arc.setAttribute('fill', 'none');
    arc.setAttribute('stroke', 'currentColor');
    arc.setAttribute('stroke-width', '2');
    arc.setAttribute('stroke-linecap', 'round');
    arc.setAttribute('stroke-dasharray', String(GAUGE_ARC_LENGTH));
    arc.setAttribute('stroke-dashoffset', String(GAUGE_ARC_LENGTH));
    (arc as unknown as { classList?: { add(...c: string[]): void }; addClass?: (...c: string[]) => void }).addClass?.('t3c-usage-arc');
    if (typeof (arc as unknown as HTMLElement).setAttribute === 'function') {
      arc.setAttribute('class', 't3c-usage-arc');
    }
    (arc as unknown as { hidden: boolean }).hidden = true;
    svg.appendChild(arc);
    this.usageArcEl = arc;
    parent.appendChild(svg);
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

  backendChanged(): void {
    if (!this.visible) return;
    const nextKey = this.currentSessionKey();
    const projectChanged = Boolean(nextKey && this.lastProjectStorageKey && nextKey !== this.lastProjectStorageKey);
    this.resetForBackend(true, projectChanged);
  }

  private resetForBackend(resetTabs: boolean, replaceWithSnapshot = false): void {
    this.backendRevision++;
    this.ready = false;
    this.workspaceValidated = false;
    this.actionError = undefined;
    this.vaultOverlapCache = undefined;
    this.cachedThreads = [];
    this.threadsLoaded = false;
    this.lastTabBadgesSig = undefined;
    this.lastSessionListSig = undefined;
    this.lastSavedSnapshotSig = undefined;
    this.olderLoading = false;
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
        tab.messages = [];
        tab.turnItems = [];
        tab.runtimeRequests = [];
        tab.contextUsage = undefined;
        tab.pendingRuntimeMode = undefined;
        tab.activeRunId = undefined;
        tab.uncertainCommandId = undefined;
        tab.uncertainDraft = undefined;
        tab.uncertainNotes = undefined;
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
    void this.check();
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

  private openNewTab(seed?: { draft?: string; notes?: TFile[]; selection?: ModelSelection }): void {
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

  private closeTab(tabId: string): void {
    if (this.tabs.length <= 1) return;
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

  private activateTab(tabId: string): void {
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
    this.draftEl.focus();
    this.scheduleSessionSnapshot();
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
  }

  private togglePopover(target: 'history' | 'model' | 'usage' | 'perm'): void {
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
    } else if (target === 'model') {
      this.modelFilterQuery = '';
      const activeThreadSel = this.activeTab.threadId ? this.activeTab.thread?.providerInstanceId : undefined;
      this.browseProvider = activeThreadSel ?? this.activeTab.selection?.provider ?? this.getModelGroups()[0]?.provider ?? '';
      this.modelPopover.hidden = false;
      this.modelChipBtn.addClass('is-open');
      this.modelChipBtn.setAttribute('aria-expanded', 'true');
      this.renderModelPopover('initial');
    } else if (target === 'usage') {
      this.usagePopover.hidden = false;
      this.usageChipBtn.addClass('is-open');
      this.usageChipBtn.setAttribute('aria-expanded', 'true');
      this.renderUsagePopover();
      (this.usagePopover.querySelector('a') as HTMLElement | null ?? this.usagePopover).focus();
    } else {
      this.permPopover.hidden = false;
      this.permChipBtn.addClass('is-open');
      this.permChipBtn.setAttribute('aria-expanded', 'true');
      this.renderPermPopover();
      (this.permPopover.querySelector('button')
        ?? this.permPopover.querySelector('a')
        ?? this.permPopover).focus();
    }
  }

  private closePopovers(restoreFocus: boolean): void {
    const prev = this.openPopover;
    this.openPopover = null;
    this.historyPopover.hidden = true;
    this.modelPopover.hidden = true;
    this.usagePopover.hidden = true;
    this.permPopover.hidden = true;
    this.historyBtn.removeClass('is-active');
    this.modelChipBtn.removeClass('is-open');
    this.usageChipBtn.removeClass('is-open');
    this.permChipBtn.removeClass('is-open');
    this.historyBtn.setAttribute('aria-expanded', 'false');
    this.modelChipBtn.setAttribute('aria-expanded', 'false');
    this.usageChipBtn.setAttribute('aria-expanded', 'false');
    this.permChipBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus && prev) {
      const focusTarget = prev === 'history' ? this.historyBtn
        : prev === 'model' ? this.modelChipBtn
          : prev === 'usage' ? this.usageChipBtn
            : this.permChipBtn;
      focusTarget.focus();
    }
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
    if (!force && this.threadsLoaded) {
      this.renderSessionLists();
      return;
    }
    try {
      await this.resolveWorkspacePaths();
      const list = await this.ensureManager().refreshThreads();
      if (!this.visible || rev !== this.backendRevision) return;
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
    const sig = [
      this.openPopover === 'history' ? '1' : '0',
      this.threadsLoaded ? '1' : '0',
      this.historyQuery,
      this.groupMode,
      activeTab.threadId ?? '',
      activeTab.submitting ? '1' : '0',
      activeTab.checking ? '1' : '0',
      older ? `${older.before}:${older.asOfSequence}:${older.count}` : '',
      this.olderLoading ? '1' : '0',
      this.olderError ?? '',
      ...this.cachedThreads.map(t => `${t.threadId}:${t.title}:${t.status}:${t.updatedAt ?? ''}:${t.settled ? 1 : 0}:${t.pinned ? 1 : 0}:${t.snoozed ? 1 : 0}:${t.archived ? 1 : 0}:${t.providerInstanceId ?? ''}:${t.model ?? ''}`),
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
      && (remainingOlder > 0 || this.olderLoading || Boolean(this.olderError));
    const renderInto = (container: HTMLElement) => {
      container.empty();
      if (!this.threadsLoaded) {
        container.createEl('p', { cls: 't3c-empty-msg', text: '正在读取会话…' });
        return;
      }
      if (!groups.length) {
        container.createEl('p', { cls: 't3c-empty-msg', text: this.historyQuery.trim() ? '无匹配会话。' : '此项目还没有会话。' });
      }
      for (const group of groups) {
        container.createDiv({ cls: 't3c-group-label', text: group.label });
        for (const thread of group.threads) {
          const btn = this.button(container, '', () => this.switchThread(thread));
          btn.addClass('t3c-session-row');
          btn.disabled = activeTab.submitting || activeTab.checking;
          btn.title = [thread.providerInstanceId, thread.model].filter(Boolean).join(' · ');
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
            [thread.providerInstanceId, thread.model].filter(Boolean).join(' · '),
            formatRelativeTime(thread.updatedAt ?? thread.createdAt),
          ].filter(Boolean);
          if (metaParts.length > 0) {
            btn.createDiv({ cls: 't3c-session-meta', text: metaParts.join(' · ') });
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
          this.olderLoading
            ? '正在加载更早会话…'
            : this.olderError
              ? '重试加载更早会话'
              : `加载更早会话（还有 ${remainingOlder} 条）`,
          () => this.loadOlderThreads(),
        );
        loadBtn.addClass('t3c-load-older-btn');
        loadBtn.disabled = this.olderLoading;
      }
    };
    if (this.openPopover === 'history') renderInto(this.historyListEl);
    renderInto(this.wideListEl);
  }

  private async loadOlderThreads(): Promise<void> {
    const info = this.storeState.olderSettled;
    if (!info || this.olderLoading) return;
    const rev = this.backendRevision;
    this.olderLoading = true;
    this.olderError = undefined;
    this.renderSessionLists();
    try {
      const page: OlderSettledPage = await this.ensureManager().loadOlderThreads({
        before: info.before,
        limit: 20,
        ...(info.threadId ? { threadId: info.threadId } : {}),
      });
      if (!this.visible || rev !== this.backendRevision) return;
      void page;
      this.cachedThreads = this.ensureManager().store.getSnapshot().threads;
    } catch (error) {
      if (!this.visible || rev !== this.backendRevision) return;
      this.olderError = redactSensitiveText(error instanceof Error ? error.message : '加载更早会话失败。');
    } finally {
      if (rev === this.backendRevision) {
        this.olderLoading = false;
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
    if (!this.ready || tab.submitting || tab.checking || (thread && thread.threadId === tab.threadId)) return;
    const rev = this.backendRevision;
    const currentDraft = this.draftEl.value;
    const currentNotes = [...tab.notes];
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
    let nextNotes: TFile[] = keepDraft ? currentNotes : [];
    if (keepDraft) {
      // Carry the draft into the new session while keeping a recoverable copy under the previous key.
      if (prevKey !== nextKey && (currentDraft.trim() || currentNotes.length > 0)) {
        tab.stashedDrafts.set(prevKey, {
          draft: currentDraft,
          notes: currentNotes,
          ...(tab.thread ? { thread: tab.thread } : {}),
        });
        if (!tab.stashedDrafts.has(nextKey)) {
          tab.draftHint = { key: prevKey, title: prevKey === NEW_SESSION_KEY ? '新会话' : (tab.thread?.title ?? '上一个会话') };
        }
      }
    } else if (prevKey !== nextKey) {
      if (currentDraft.trim() || currentNotes.length > 0) {
        tab.stashedDrafts.set(prevKey, {
          draft: currentDraft,
          notes: currentNotes,
          ...(tab.thread ? { thread: tab.thread } : {}),
        });
        tab.draftHint = { key: prevKey, title: prevKey === NEW_SESSION_KEY ? '新会话' : (tab.thread?.title ?? '上一个会话') };
      }
      const parked = tab.stashedDrafts.get(nextKey);
      if (parked) {
        nextDraft = parked.draft;
        nextNotes = parked.notes;
        tab.stashedDrafts.delete(nextKey);
        if (tab.draftHint?.key === nextKey) tab.draftHint = undefined;
      }
    } else {
      nextDraft = currentDraft;
      nextNotes = currentNotes;
    }
    tab.restoredThreadId = undefined;
    tab.restoreNotice = undefined;
    tab.thread = thread;
    tab.threadId = thread?.threadId;
    if (thread) {
      tab.selection = thread.providerInstanceId && thread.model
        ? { provider: thread.providerInstanceId, model: thread.model }
        : undefined;
      tab.extraOptions = {};
      tab.selectionExplicit = false;
      tab.lastServerModelKey = this.serverModelKey(thread);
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
    tab.messages = [];
    tab.turnItems = [];
    tab.runtimeRequests = [];
    tab.contextUsage = undefined;
    tab.pendingRuntimeMode = undefined;
    tab.activeRunId = undefined;
    tab.uncertainCommandId = undefined;
    tab.uncertainDraft = undefined;
    tab.uncertainNotes = undefined;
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
      locked.createEl('p', { text: '本机 CLI 在创建会话时设置 Agent 与模型，暂不支持在已有会话中切换。' });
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
      const label = group.displayName ?? group.provider;
      const btn = agentsCol.createEl('button', {
        cls: 't3c-mp-agent-btn',
        attr: { type: 'button', 'aria-label': group.provider, 'aria-pressed': String(group.provider === this.browseProvider), title: label },
      });
      setIcon(btn, group.provider.toLowerCase().includes('claude') ? 'sparkles' : 'cpu');
      btn.onclick = () => {
        this.browseProvider = group.provider;
        this.renderModelPopover(`agent:${group.provider}`);
      };
      if (focusTarget === `agent:${group.provider}`) focusElement = btn;
    }

    const modelsCol = panel.createDiv({ cls: 't3c-mp-models' });
    const head = modelsCol.createDiv({ cls: 't3c-mp-col-head' });
    head.createSpan({ text: '模型' });
    const filterInput = head.createEl('input', { cls: 't3c-mp-filter', attr: { type: 'search', placeholder: '过滤…', 'aria-label': '过滤模型' } });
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
    const renderModelsList = () => {
      modelList.empty();
      const group = groups.find(g => g.provider === this.browseProvider) ?? groups[0];
      const q = this.modelFilterQuery.trim().toLowerCase();
      const models = (group?.models ?? []).filter(m => !q || `${m.model} ${m.name ?? ''} ${m.subtitle}`.toLowerCase().includes(q));
      if (!q && group && activeSel && group.provider === activeSel.provider && !(group.models ?? []).some(m => m.model === activeSel.model)) {
        modelList.createEl('p', { cls: 't3c-mp-missing', text: `当前模型 ${activeSel.model} 未在目录中找到，请重新选择。` });
      }
      for (const item of models) {
        const isSelected = activeSel?.provider === item.provider && activeSel?.model === item.model;
        const row = this.button(modelList, '', async () => {
          const hasBare = caps.supportsLiveCatalog
            ? Boolean(item.defaultSelection)
            : configuredEntries.some(e => e.provider === item.provider && e.model === item.model && !e.option);
          const nextSel = hasBare ? item.defaultSelection : (item.efforts[0]?.selection ?? item.defaultSelection);
          await this.applyModelSelection(tab, nextSel, {}, `model:${item.provider}:${item.model}`);
        });
        row.addClass('t3c-mp-model-row');
        row.setAttribute('aria-pressed', String(isSelected));
        if (isSelected) row.addClass('is-selected');
        const top = row.createDiv({ cls: 't3c-mp-model-top' });
        if (isSelected) top.createSpan({ cls: 't3c-mp-check', text: '✓', attr: { 'aria-hidden': 'true' } });
        top.createSpan({ cls: 't3c-mp-model-name', text: item.model });
        row.createSpan({ cls: 't3c-mp-model-sub', text: item.subtitle });
        if (focusTarget === `model:${item.provider}:${item.model}`) focusElement = row;
      }
      if (!models.length) modelList.createEl('p', { cls: 't3c-empty-msg', text: '无匹配模型' });
    };

    filterInput.oninput = () => {
      this.modelFilterQuery = filterInput.value;
      renderModelsList();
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
    const panel = this.usagePopover;
    panel.empty();
    const tab = this.activeTab;
    const caps = this.storeState.capabilities;
    panel.createEl('strong', { text: '上下文与账号额度' });

    const ctxBlock = panel.createDiv({ cls: 't3c-usage-block' });
    const ctxHead = ctxBlock.createDiv({ cls: 't3c-usage-section' });
    ctxHead.createSpan({ text: '上下文窗口（当前会话）' });
    if (!caps.supportsContextUsage) {
      ctxHead.createSpan({ cls: 't3c-muted-inline', text: 'CLI 暂未提供数据' });
    } else {
      const ctxInfo = formatContextUsage(tab.contextUsage);
      ctxHead.createSpan({ cls: 't3c-usage-val', text: ctxInfo.shortLabel });
      for (const line of ctxInfo.detailLines) {
        ctxBlock.createDiv({ cls: 't3c-muted-note', text: line });
      }
    }

    const quotaBlock = panel.createDiv({ cls: 't3c-usage-block' });
    const quotaHead = quotaBlock.createDiv({ cls: 't3c-usage-section' });
    quotaHead.createSpan({ text: '账号额度（Provider 实例）' });
    if (!caps.supportsQuotaUsage) {
      quotaHead.createSpan({ cls: 't3c-muted-inline', text: 'CLI 暂未提供数据' });
    } else {
      const activeProviderId = this.getEffectiveTabSelection(tab)?.provider;
      const provider = this.storeState.providers.find(p => p.instanceId === activeProviderId)
        ?? this.storeState.providers.find(p => p.enabled && p.status === 'ready');
      const entries = formatQuotaSummary(provider?.quota);
      for (const entry of entries) {
        const row = quotaBlock.createDiv({ cls: 't3c-usage-section' });
        row.createSpan({ cls: 't3c-muted-inline', text: entry.label });
        row.createSpan({ cls: 't3c-muted-inline', text: entry.value });
      }
    }

    const link = this.safeThreadLink(tab.thread);
    if (link) {
      panel.createEl('a', { text: '在 T3 Code 中查看用量 ↗', href: link, attr: { target: '_blank', rel: 'noopener noreferrer' } });
    }
  }

  private renderPermPopover(): void {
    const panel = this.permPopover;
    panel.empty();
    const tab = this.activeTab;
    const caps = this.storeState.capabilities;
    const isOverlapping = this.vaultOverlapCache?.overlaps === true;
    const allowVaultNonApproval = this.plugin.settings.allowVaultNonApproval === true;
    const currentMode = tab.thread?.runtimeMode ?? this.newSessionRuntimeMode(tab);
    const activeProvider = this.storeState.providers.find(
      p => p.instanceId === (tab.thread?.providerInstanceId ?? tab.selection?.provider),
    );
    const allowedModes = activeProvider?.supportedRuntimeModes.length
      ? new Set(activeProvider.supportedRuntimeModes)
      : undefined;

    panel.createEl('strong', { text: '运行权限' });
    const canSwitchExisting = caps.supportsRuntimeModeSwitch && Boolean(tab.threadId);
    const canPreselectNew = caps.supportsRuntimeModeSwitch && !tab.threadId;

    for (const mode of RUNTIME_MODES) {
      if (allowedModes && !allowedModes.has(mode.id)) continue;
      const lockedByVault = isOverlapping && mode.id !== 'approval-required' && !allowVaultNonApproval;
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
        btn.disabled = lockedByVault;
        setIcon(btn.createSpan({ cls: 't3c-perm-row-ico' }), mode.icon);
        const copy = btn.createDiv({ cls: 't3c-perm-row-copy' });
        const head = copy.createDiv({ cls: 't3c-perm-row-title', text: mode.label });
        if (isCurrent) head.createSpan({ cls: 't3c-perm-badge', text: tab.threadId ? '当前生效' : '新会话使用' });
        if (lockedByVault) head.createSpan({ cls: 't3c-perm-badge', text: '知识库锁定' });
        copy.createDiv({ cls: 't3c-perm-row-desc', text: mode.description });
      } else {
        const row = panel.createDiv({ cls: 't3c-perm-row' });
        if (isCurrent) row.addClass('is-current');
        setIcon(row.createSpan({ cls: 't3c-perm-row-ico' }), mode.icon);
        const copy = row.createDiv({ cls: 't3c-perm-row-copy' });
        const head = copy.createDiv({ cls: 't3c-perm-row-title', text: mode.label });
        if (isCurrent) head.createSpan({ cls: 't3c-perm-badge', text: '当前生效' });
        copy.createDiv({ cls: 't3c-perm-row-desc', text: mode.description });
      }
    }

    let note: string;
    if (isOverlapping && allowVaultNonApproval) {
      note = '已解锁知识库目录权限：Agent 可能未经逐项确认直接修改笔记（高风险）。建议仅在独立代码目录使用非审批权限。';
    } else if (isOverlapping) {
      note = canPreselectNew
        ? '当前绑定知识库目录，新会话将锁定「需要审批」；可在设置中显式开启高风险权限选择。'
        : '当前绑定知识库目录，已锁定仅允许「需要审批」。';
    } else if (canPreselectNew) {
      note = '选择将用于即将创建的新会话；未选择时继承 T3 Code 项目默认设置。';
    } else if (canSwitchExisting) {
      note = '点击可即时切换当前会话运行权限。';
    } else if (!tab.threadId) {
      note = '当前为新会话：项目默认权限由 T3 Code 项目设置控制，当前连接未提供项目默认值，创建会话后在此显示实测状态。';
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

  private async resolveWorkspacePaths(): Promise<{ vaultPath: string; projectPath: string }> {
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) throw new Error('无法取得当前知识库的本地目录。');
    const vaultPath = adapter.getBasePath();
    const projectPath = resolveWorkspacePath(this.plugin.settings.projectPath, vaultPath);
    if (!isAbsolute(projectPath)) throw new Error('请输入 T3 项目绝对路径。');
    const [vault, workspace] = await Promise.all([realpath(vaultPath), realpath(projectPath)])
      .catch(() => { throw new Error('无法访问 T3 项目目录。'); });
    this.vaultOverlapCache = {
      vaultPath,
      projectPath: this.plugin.settings.projectPath,
      overlaps: vault === workspace || workspacesOverlap(vault, workspace),
    };
    if (vault !== workspace && workspacesOverlap(vault, workspace)) {
      throw new Error('请使用当前知识库目录，或选择与知识库分离的项目。');
    }
    return { vaultPath, projectPath: workspace };
  }

  private currentSessionKey(): string | undefined {
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) return undefined;
    const vaultPath = adapter.getBasePath();
    const projectPath = resolveWorkspacePath(this.plugin.settings.projectPath, vaultPath);
    return buildProjectStorageKey({ vaultPath, projectPath, projectId: this.plugin.settings.projectId });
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
      // Vault listing unavailable: restore drafts/threads without note attachments.
    }
    const tabs: SidebarTab[] = [];
    for (const saved of snapshot.tabs) {
      const tab = this.createTab({ draft: saved.draft, selection: saved.selection });
      if (saved.threadId) {
        tab.threadId = saved.threadId;
        tab.restoredThreadId = saved.threadId;
      }
      tab.notes = saved.notePaths.map(path => liveNotes.get(path)).filter((file): file is TFile => Boolean(file));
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
      tab.restoreNotice = '上次恢复的会话已不存在，已保留草稿；发送消息将创建新会话。';
    }
  }

  private validateCliProjectBinding(id: string): void {
    if (!/^[a-z0-9][a-z0-9._:-]*$/i.test(id)) {
      throw new Error('请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。');
    }
    const threads = this.ensureManager().store.getSnapshot().threads;
    if (threads.some(thread => thread.projectId !== id)) {
      throw new Error('当前目录解析到了其他项目。请核对已登记的项目根目录和项目 ID。');
    }
  }

  private async check(force = false): Promise<void> {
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
      const { vaultPath } = await this.resolveWorkspacePaths();
      if (!this.visible || rev !== this.backendRevision) return;
      if (this.plugin.settings.backendPreference === 'cli' && !/^[a-z0-9][a-z0-9._:-]*$/i.test(this.plugin.settings.projectId)) {
        throw new Error('请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。');
      }
      await manager.connect(vaultPath, this.plugin.settings.projectPath, this.plugin.settings.projectId);
      if (!this.visible || rev !== this.backendRevision) return;
      if (manager.activeMode === 'cli') {
        this.validateCliProjectBinding(this.plugin.settings.projectId);
      }
      this.workspaceValidated = true;
      this.ready = true;
      this.actionError = undefined;
      this.cachedThreads = manager.store.getSnapshot().threads;
      this.threadsLoaded = true;
      this.pruneMissingRestoredThreads();
      this.scheduleSessionSnapshot();
      this.renderSessionLists();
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
      if (rev === this.backendRevision) {
        tab.checking = false;
        if (this.visible) this.refreshControls();
      }
    }
  }

  private async retryFromBanner(): Promise<void> {
    const tab = this.activeTab;
    const rev = this.backendRevision;
    const selectionRevision = tab.selectionRevision;
    if (tab.uncertainCommandId) {
      const cmdId = tab.uncertainCommandId;
      const manager = this.ensureManager();
      tab.checking = true;
      this.refreshControls();
      try {
        if (manager.activeMode !== 'rpc' && this.plugin.settings.backendPreference !== 'cli') {
          await manager.retryRpc();
        }
        if (this.isStaleTab(tab, rev, selectionRevision)) return;
        if (manager.activeMode !== 'rpc') {
          this.actionError = undefined;
          return;
        }
        const res = await manager.retryPendingDispatch(cmdId);
        if (this.isStaleTab(tab, rev, selectionRevision)) return;
        const originalDraft = tab.uncertainDraft;
        const originalNotes = tab.uncertainNotes ?? [];
        tab.uncertainCommandId = undefined;
        tab.uncertainDraft = undefined;
        tab.uncertainNotes = undefined;
        tab.threadId = res.threadId;
        const liveDraft = tab === this.activeTab ? this.draftEl.value : tab.draft;
        tab.draft = liveDraft;
        if (originalDraft !== undefined && tab.draft === originalDraft) {
          tab.draft = '';
          if (tab === this.activeTab) this.draftEl.value = '';
        }
        tab.notes = tab.notes.filter(note => !originalNotes.includes(note));
        if (tab === this.activeTab) this.renderAttachments();
        this.actionError = undefined;
        await this.attachThreadStream(tab, res.threadId, rev, selectionRevision);
        void manager.refreshThreads().catch(() => undefined);
      } catch (error) {
        if (!this.isStaleTab(tab, rev, selectionRevision) && !manager.store.getSnapshot().pendingDispatches.has(cmdId)) {
          tab.uncertainCommandId = undefined;
          tab.uncertainDraft = undefined;
          tab.uncertainNotes = undefined;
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
        if (!this.isStaleTab(tab, rev, selectionRevision)) {
          this.renderSessionLists();
        }
      } catch (error) {
        if (this.isStaleTab(tab, rev, selectionRevision)) return;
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

  private updateDraftPlaceholder(mode: ReturnType<typeof resolveLayoutMode>): void {
    if (!this.draftEl) return;
    this.draftEl.placeholder = mode === 'narrow'
      ? '输入消息（Enter 发送）'
      : '输入消息… Enter 发送 · Shift+Enter 换行 · @ 引用笔记';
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
    if (/[\s\n]/.test(query)) {
      this.closeMention(false);
      return;
    }
    if (query !== this.mentionQuery) this.filterMention(query);
  }

  private filterMention(query: string): void {
    const tab = this.activeTab;
    const attached = new Set(tab.notes.map(note => note.path));
    const q = query.trim().toLowerCase();
    const activePath = this.note()?.file?.path;
    this.mentionQuery = query;
    this.mentionItems = this.app.vault.getMarkdownFiles()
      .filter(file => !attached.has(file.path))
      .filter(file => !q || `${file.path} ${file.name} ${file.basename}`.toLowerCase().includes(q))
      .map(file => ({ file, isCurrent: Boolean(activePath && file.path === activePath) }))
      .sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent))
      .map(entry => entry.file);
    this.mentionSelectedIndex = 0;
    this.renderMentionPopover();
  }

  private setMentionAria(): void {
    const active = this.mentionOpen && this.mentionItems.length > 0
      ? `t3c-mention-opt-${this.mentionSelectedIndex}`
      : undefined;
    this.draftEl.setAttribute('aria-expanded', String(this.mentionOpen));
    if (active) this.draftEl.setAttribute('aria-activedescendant', active);
    else this.draftEl.removeAttribute('aria-activedescendant');
  }

  private renderMentionPopover(): void {
    const panel = this.mentionPopoverEl;
    if (!panel) return;
    panel.empty();
    panel.hidden = !this.mentionOpen;
    this.setMentionAria();
    if (!this.mentionOpen) return;
    const activePath = this.note()?.file?.path;
    if (this.mentionItems.length === 0) {
      panel.createEl('p', { cls: 't3c-empty-msg', text: '没有匹配的笔记' });
    } else {
      this.mentionItems.forEach((file, index) => {
        const selected = index === this.mentionSelectedIndex;
        const item = panel.createEl('button', {
          cls: selected ? 't3c-mention-item is-selected' : 't3c-mention-item',
          attr: {
            type: 'button',
            id: `t3c-mention-opt-${index}`,
            role: 'option',
            'aria-selected': String(selected),
            'data-path': file.path,
          },
        });
        item.createSpan({ cls: 't3c-mention-title', text: file.basename });
        const meta = activePath && file.path === activePath ? `${file.path} · 当前笔记` : file.path;
        item.createSpan({ cls: 't3c-mention-path', text: meta });
        item.onclick = () => this.chooseMention(file);
      });
    }
    panel.createDiv({
      cls: 't3c-mention-foot',
      text: this.mentionItems.length > 0 ? '↑↓ 选择 · Enter/Tab 挂载 · Esc 关闭' : 'Esc 关闭',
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

  private chooseMention(file: TFile): void {
    const tab = this.activeTab;
    if (tab.submitting) return;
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
    if (!tab.notes.some(note => note.path === file.path)) {
      tab.notes = [...tab.notes, file];
    }
    this.closeMention(false);
    this.autoResizeDraft();
    this.refreshSendButton();
    this.renderAttachments();
    this.scheduleSessionSnapshot();
    this.draftEl.focus();
  }

  private renderAttachments(): void {
    const tab = this.activeTab;
    this.contextTrayEl.empty();
    this.contextTrayEl.hidden = tab.notes.length === 0;
    for (const file of tab.notes) {
      const chip = this.button(this.contextTrayEl, file.basename + ' ×', () => {
        if (tab.submitting) return;
        tab.notes = tab.notes.filter(item => item !== file);
        this.renderAttachments();
        this.scheduleSessionSnapshot();
      });
      chip.addClass('t3c-context-chip');
      chip.title = file.path;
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
      tab.stashedDrafts.set(currentKey, {
        draft: liveDraft,
        notes: liveNotes,
        ...(tab.thread ? { thread: tab.thread } : {}),
      });
      tab.draft = parked.draft;
      tab.notes = parked.notes;
      if (tab === this.activeTab) {
        this.draftEl.value = tab.draft;
        this.autoResizeDraft();
        this.renderAttachments();
        this.refreshSendButton();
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
    el.setCssProps({
      height: `${next}px`,
      'overflow-y': contentHeight > TEXTAREA_MAX_HEIGHT ? 'auto' : 'hidden',
    });
  }

  private async send(): Promise<void> {
    const tab = this.activeTab;
    const draft = this.draftEl.value;
    const notes = tab.notes;
    if (!this.ready || tab.busy || tab.checking || !draft.trim() || this.threadBlocksSending(tab)) return;
    const rev = this.backendRevision;
    const selectionRevision = tab.selectionRevision;
    this.actionError = undefined;
    tab.restoreNotice = undefined;
    tab.busy = true;
    tab.submitting = true;
    tab.runStartedAt = Date.now();
    tab.lastElapsedMs = undefined;
    this.updateRunTimer();
    this.refreshControls();

    const view = this.plugin.settings.includeNote ? this.note() : undefined;
    const selection = view?.editor.getSelection() ?? '';
    const hasSelection = Boolean(selection.trim());
    const prompt = composePrompt(draft.trim(), view?.file ? {
      path: view.file.path, selection, body: hasSelection ? '' : view.editor.getValue(),
    } : undefined);

    const manager = this.ensureManager();
    const commandId = randomUUID();
    try {
      await this.resolveWorkspacePaths();
      if (this.isStaleTab(tab, rev, selectionRevision)) return;
      const activeNote = this.note();
      const isSameFile = (a?: { path: string } | null, b?: { path: string } | null) => Boolean(a && b && (a === b || a.path === b.path));
      const attachmentText = await Promise.all(
        notes
          .filter(file => hasSelection || !isSameFile(file, view?.file))
          .map(async file => {
            const read = isSameFile(file, activeNote?.file)
              ? Promise.resolve(activeNote!.editor.getValue())
              : this.app.vault.cachedRead(file);
            const text = await read.catch(() => { throw new Error('无法读取引用笔记 ' + file.path); });
            return { path: file.path, text };
          }),
      );
      if (this.isStaleTab(tab, rev, selectionRevision)) return;

      if (tab.threadId && !tab.threadSub && this.storeState.capabilities.supportsStreaming) {
        await this.attachThreadStream(tab, tab.threadId, rev, selectionRevision, true);
        if (this.isStaleTab(tab, rev, selectionRevision)) return;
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
        projectId: this.plugin.settings.projectId,
        threadId: tab.threadId,
        text: composeAttachments(prompt, attachmentText),
        ...(modelSelection ? { modelSelection } : {}),
        ...(runtimeMode ? { runtimeMode } : {}),
        ...(tab.thread?.runtimeMode ? { knownRuntimeMode: tab.thread.runtimeMode } : {}),
        onThreadReady: async createdThreadId => {
          if (this.isStaleTab(tab, rev, selectionRevision)) return;
          tab.threadId = createdThreadId;
          this.refreshControls();
          if (this.storeState.capabilities.supportsStreaming) {
            await this.attachThreadStream(tab, createdThreadId, rev, selectionRevision, true);
          }
        },
      });
      if (this.isStaleTab(tab, rev, selectionRevision)) return;

      tab.uncertainCommandId = undefined;
      tab.uncertainDraft = undefined;
      tab.uncertainNotes = undefined;
      const threadChanged = tab.threadId !== result.threadId;
      tab.threadId = result.threadId;
      if (tab.draft === draft) {
        tab.draft = '';
        if (tab === this.activeTab) this.draftEl.value = '';
      }
      tab.notes = tab.notes.filter(note => !notes.includes(note));
      if (tab === this.activeTab) this.renderAttachments();
      tab.submitting = false;
      this.scheduleSessionSnapshot();

      if (threadChanged || wasNewThread || !tab.threadSub || !this.storeState.capabilities.supportsStreaming) {
        if (!tab.threadSub || threadChanged || !this.storeState.capabilities.supportsStreaming) {
          await this.attachThreadStream(tab, result.threadId, rev, selectionRevision);
        }
      }
      void manager.refreshThreads().catch(() => undefined);
    } catch (error) {
      if (this.isStaleTab(tab, rev, selectionRevision)) return;
      tab.busy = false;
      tab.runStartedAt = undefined;
      if (error instanceof UncertainWriteError) {
        tab.uncertainCommandId = commandId;
        tab.uncertainDraft = draft;
        tab.uncertainNotes = [...notes];
        this.actionError = undefined;
      } else {
        if (manager.activeMode === 'cli') this.ready = false;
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
    const pending = caps.supportsApprovals
      ? tab.runtimeRequests.filter(req => req.status === 'pending')
      : [];
    const sig = pending.map(r => `${r.id}:${r.status}:${r.command ?? ''}:${r.title ?? ''}:${r.supportsFeedback}`).join('|');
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
      const card = this.approvalAreaEl.createDiv({ cls: 't3c-approval-card', attr: { role: 'region', 'aria-label': '待确认审批' } });
      card.createEl('strong', { cls: 't3c-approval-title', text: req.title ?? '需要运行审批' });
      if (req.command) {
        card.createEl('code', { cls: 't3c-approval-cmd', text: req.command });
      }
      if (req.detail) {
        card.createEl('p', { cls: 't3c-muted-note', text: req.detail });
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
        const feedback = decision === 'decline' && req.supportsFeedback
          ? (tab.pendingFeedback.get(req.id) ?? feedbackInput?.value ?? '').trim()
          : undefined;
        await this.ensureManager().respondRuntimeRequest({
          threadId: req.threadId,
          requestId: req.id,
          decision,
          ...(feedback ? { feedback } : {}),
        });
        if (this.isStaleTab(tab, rev, selectionRevision)) return;
        tab.pendingFeedback.delete(req.id);
      };
      const acceptBtn = this.button(actions, '允许一次', () => respond('accept'));
      acceptBtn.addClass('t3c-solid-btn');
      this.button(actions, '本会话允许', () => respond('acceptForSession'));
      this.button(actions, '拒绝', () => respond('decline'));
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
    const elapsed = tab.busy && tab.runStartedAt !== undefined
      ? Date.now() - tab.runStartedAt
      : tab.lastElapsedMs;
    if (elapsed === undefined) {
      this.runIndicatorEl.hidden = true;
      return;
    }
    this.runIndicatorEl.hidden = false;
    this.runIndicatorEl.toggleClass('is-shining', tab.busy);
    this.runIndicatorEl.setText(formatElapsedMs(elapsed));
  }

  private newSessionRuntimeMode(tab = this.activeTab): string | undefined {
    if (tab.threadId) return tab.thread?.runtimeMode;
    const overlap = this.vaultOverlapCache?.overlaps === true;
    const allow = this.plugin.settings.allowVaultNonApproval === true;
    if (overlap) return allow ? (tab.pendingRuntimeMode ?? 'approval-required') : 'approval-required';
    return tab.pendingRuntimeMode;
  }

  private threadBlocksSending(tab = this.activeTab): boolean {
    if (!tab.thread) return false;
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) return true;
    const path = this.plugin.settings.projectPath;
    const vaultPath = adapter.getBasePath();
    if (!path) return tab.thread.runtimeMode !== 'approval-required';
    const isVault = this.vaultOverlapCache?.vaultPath === vaultPath && this.vaultOverlapCache?.projectPath === path
      ? this.vaultOverlapCache.overlaps
      : workspacesOverlap(resolveWorkspacePath(path, vaultPath), vaultPath);
    return isVault && tab.thread.runtimeMode !== 'approval-required' && this.plugin.settings.allowVaultNonApproval !== true;
  }

  private renderTabBadges(): void {
    const sig = [
      this.activeTabId,
      String(this.tabs.length),
      ...this.tabs.map(t => `${t.id}:${t.badgeNumber}:${t.threadId ?? ''}:${t.thread?.title ?? ''}:${resolveTabBadgeStatus({ status: t.thread?.status, pendingRequestCount: t.thread?.pendingRequestCount, unread: t.unread })}`),
    ].join('\u0000');
    if (this.lastTabBadgesSig === sig) return;
    this.lastTabBadgesSig = sig;

    this.tabBadgesEl.empty();
    for (const tab of this.tabs) {
      const isCurrent = tab.id === this.activeTabId;
      const title = tab.thread?.title ?? '新会话';
      const badge = this.tabBadgesEl.createDiv({
        cls: 't3c-tab-badge',
        attr: {
          'data-tab-status': resolveTabBadgeStatus({
            status: tab.thread?.status,
            pendingRequestCount: tab.thread?.pendingRequestCount,
            unread: tab.unread,
          }),
        },
      });
      const selectBtn = badge.createEl('button', {
        cls: 't3c-tab-badge-select',
        attr: {
          type: 'button',
          'aria-current': String(isCurrent),
          'aria-label': isCurrent ? `当前标签：${title}` : `切换到：${title}`,
          title: isCurrent ? title : `切换到：${title}`,
        },
      });
      if (isCurrent) {
        badge.addClass('is-expanded');
        selectBtn.createSpan({ cls: 't3c-tab-badge-title', text: title });
      } else {
        selectBtn.createSpan({ cls: 't3c-tab-badge-short', text: Array.from(title.trim()).slice(0, 2).join('') || '会话' });
      }
      if (this.tabs.length > 1) {
        const closeBtn = badge.createEl('button', {
          cls: 't3c-tab-badge-close',
          text: '×',
          attr: { type: 'button', 'aria-label': `关闭标签：${title}`, title: `关闭标签：${title}` },
        });
        closeBtn.onclick = () => this.closeTab(tab.id);
      }
      selectBtn.onclick = () => this.activateTab(tab.id);
    }
  }

  private refreshNoteFooter(): void {
    if (!this.visible) return;
    const noteView = this.note();
    const hasSelection = Boolean(noteView?.editor.getSelection().trim());
    const noteName = noteView?.file ? (hasSelection ? '选区 · ' : '') + noteView.file.name : '未打开笔记';
    const included = this.plugin.settings.includeNote;
    this.noteFooterLabelEl.setText(noteName);
    this.noteFooterBtn.toggleClass('is-excluded', !included);
    this.noteFooterBtn.setAttribute('aria-pressed', String(included));
    this.noteFooterBtn.setAttribute('aria-label', `附带当前笔记（${included ? '开' : '关'}）：${noteName}`);
    this.noteFooterBtn.title = included ? '已附带当前笔记 · 点击排除' : '已排除当前笔记 · 点击恢复附带';
  }

  private refreshBanner(): void {
    if (!this.visible) return;
    const tab = this.activeTab;
    const blocksVault = this.threadBlocksSending(tab);
    const safeLink = this.safeThreadLink(tab.thread);
    const fallbackReason = this.storeState.connectionPhase === 'fallback-cli'
      ? this.storeState.connectionError
      : undefined;
    const displayError = this.storeState.connectionPhase === 'reconnecting'
      ? (this.storeState.connectionError ?? this.actionError)
      : (this.actionError ?? (this.storeState.connectionPhase === 'disconnected' ? this.storeState.connectionError : undefined));
    const banner = resolveStatusBanner({
      ready: this.ready,
      checking: tab.checking || this.storeState.connectionPhase === 'connecting',
      error: displayError,
      threadError: tab.threadError,
      fallbackReason,
      connectionPhase: this.storeState.connectionPhase,
      supportsApprovals: this.storeState.capabilities.supportsApprovals,
      hasUncertainDispatch: Boolean(tab.uncertainCommandId),
      blocksVaultSend: blocksVault,
      thread: tab.thread,
      safeLink,
    });
    this.bannerEl.hidden = banner === null;
    if (banner) {
      this.bannerEl.setAttribute('data-tone', banner.tone);
      this.bannerTextEl.setText(banner.message);
      this.bannerRetryBtn.hidden = !banner.showRetry;
      this.bannerRetryBtn.disabled = tab.checking || (tab.busy && this.ready && !tab.threadError);
      this.bannerLinkEl.hidden = !banner.link;
      if (banner.link) this.bannerLinkEl.href = banner.link;
      else this.bannerLinkEl.removeAttribute('href');
    }
  }

  private refreshSendButton(): void {
    if (!this.visible) return;
    const tab = this.activeTab;
    const blocksVault = this.threadBlocksSending(tab);
    const hasDraft = Boolean(this.draftEl.value.trim());
    const canStop = tab.busy && this.storeState.capabilities.supportsStop && Boolean(tab.threadId);
    this.stopBtn.hidden = !canStop;
    this.stopBtn.disabled = !canStop;
    this.sendBtn.hidden = !hasDraft || canStop;
    this.sendBtn.disabled = !this.ready || tab.busy || tab.checking || !hasDraft || blocksVault;
    this.sendBtn.title = blocksVault ? '使用知识库目录时请在 T3 Code 中确认会话权限为需要审批。' : '发送';
    this.draftEl.readOnly = tab.submitting;
    this.contextTrayEl.querySelectorAll('button').forEach(chip => { chip.disabled = tab.submitting; });
  }

  private refreshUsageGauge(): void {
    const info = formatContextUsage(this.activeTab.contextUsage);
    this.usageLabelEl.setText(info.shortLabel);
    const arcEl = this.usageArcEl as unknown as {
      hidden: boolean;
      setAttribute(k: string, v: string): void;
      toggleClass?: (cls: string, force: boolean) => void;
    };
    if (info.percent === undefined || !this.storeState.capabilities.supportsContextUsage) {
      arcEl.hidden = true;
      return;
    }
    const clamped = Math.max(0, Math.min(100, info.percent));
    arcEl.hidden = false;
    arcEl.setAttribute('stroke-dashoffset', (GAUGE_ARC_LENGTH * (1 - clamped / 100)).toFixed(2));
    arcEl.toggleClass?.('is-warn', clamped >= 75 && clamped < 90);
    arcEl.toggleClass?.('is-danger', clamped >= 90);
  }

  private newSessionBlockedReason(tab = this.activeTab): string | undefined {
    if (this.storeState.connectionPhase === 'connecting' || (!this.ready && tab.checking)) return '正在连接 T3 Code…';
    if (!this.ready) return '本地 T3 Code 未连接，暂时无法新建会话';
    if (tab.submitting) return '正在发送消息，请稍候';
    if (tab.checking) return '正在读取会话，请稍候';
    return undefined;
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
    const adapter = this.app.vault.adapter;
    const vaultPath = adapter instanceof FileSystemAdapter ? adapter.getBasePath() : '';
    const path = resolveWorkspacePath(this.plugin.settings.projectPath, vaultPath);
    this.wideProjectEl.setText(path ? (basename(path) || path) : '未配置项目');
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
    this.modelPrimaryEl.setText(trigger.primary);
    this.modelSecondaryEl.setText(trigger.secondary ? `· ${trigger.secondary}` : '');
    this.modelSecondaryEl.hidden = !trigger.secondary;
    this.modelChipBtn.title = trigger.full;
    const activeProvider = (tab.thread?.providerInstanceId ?? tab.selection?.provider ?? '').toLowerCase();
    setIcon(this.modelIconEl, activeProvider.includes('claude') ? 'sparkles' : 'cpu');

    const previewMode = tab.thread?.runtimeMode ?? this.newSessionRuntimeMode(tab);
    const modeMeta = RUNTIME_MODES.find(m => m.id === previewMode);
    setIcon(this.permIconEl, modeMeta?.icon ?? 'lock');
    this.permLabelEl.setText(modeMeta?.shortLabel ?? (previewMode ? '权限未知' : '权限'));
    this.permChipBtn.toggleClass('is-alert', previewMode === 'full-access');
    const permAccessibleName = modeMeta
      ? `运行权限：${modeMeta.label}`
      : (previewMode ? '运行权限：未知' : '运行权限：新会话将继承 T3 Code 项目默认权限');
    this.permChipBtn.setAttribute('aria-label', permAccessibleName);
    this.permChipBtn.title = permAccessibleName;

    this.refreshNoteFooter();
    this.refreshUsageGauge();
    this.renderSessionLists();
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
    this.iconButton(actions, 'copy', '复制整条回复 Markdown', async () => {
      await navigator.clipboard.writeText(this.assistantBlockText(entry));
      if (this.ready && this.actionError) this.setActionError(undefined);
      new Notice('已复制 Markdown。');
    });
    this.iconButton(actions, 'corner-down-left', '插入整条回复到当前光标处', () => {
      const editor = this.note()?.editor;
      if (!editor) throw new Error('请先打开要插入内容的 Markdown 笔记。');
      editor.replaceRange(this.assistantBlockText(entry), editor.getCursor());
      if (this.ready && this.actionError) this.setActionError(undefined);
      new Notice('已插入当前光标处（Ctrl+Z 可撤销）。');
    });
  }

  private updateExistingRow(entry: RowEntry, message: Message): RowEntry {
    if (entry.message.text === message.text && entry.message.streaming === message.streaming) {
      return entry;
    }
    if (message.role === 'user') {
      entry.message = message;
      entry.bodyEl?.setText(message.text);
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
      const bodyEl = row.createDiv({ cls: 't3c-msg-user-body', text: message.text });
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
