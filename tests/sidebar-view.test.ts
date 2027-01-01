import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../src/settings';
import type ObsidianT3CodePlugin from '../src/main';
import type { CliThread } from '../src/t3/cli';
import { App, FileSystemAdapter, MarkdownRenderer, MarkdownView, Menu, Notice, type WorkspaceLeaf } from 'obsidian';
import { buildProjectStorageKey, sanitizeSessionSnapshot } from '../src/ui/session-snapshot';
import type { SessionTabState } from '../src/ui/session-state';
import type { ContextPack } from '../src/context/context-pack';
import { EditReviewModal, type EditReviewCallbacks } from '../src/ui/edit-review-modal';

const rpcMocks = vi.hoisted(() => ({
  listThreads: vi.fn<(args: string[]) => Promise<unknown[]>>(async () => []),
  readThread: vi.fn<(args: string[]) => Promise<unknown>>(async () => null),
}));

const confirmMocks = vi.hoisted(() => ({
  confirmWithModal: vi.fn(async () => true),
}));

vi.mock('../src/ui/confirm-modal', () => ({
  confirmWithModal: confirmMocks.confirmWithModal,
}));

import type { BackendCapabilities, BackendEvent, ProviderDescriptor, ThreadDetail } from '../src/t3/backend';
import { T3BackendManager } from '../src/t3/backend-manager';
import { parseThreadSnapshot } from '../src/t3/protocol-v2';
import type { T3AuthManager } from '../src/t3/auth';
import { UncertainWriteError, type RpcBackend } from '../src/t3/rpc-backend';
import { T3Store } from '../src/t3/store';
import { composeContextMessage, parseContextEnvelope } from '../src/context/context-pack';
import ObsidianT3CodeView, { type BackendManagerFactory } from '../src/ui/ObsidianT3CodeView';

type Listener = (event: FakeEvent) => void;

class FakeEvent {
  defaultPrevented = false;
  propagationStopped = false;
  key = '';
  shiftKey = false;
  ctrlKey = false;
  metaKey = false;
  altKey = false;
  isComposing = false;
  data: string | null = null;
  button = 0;
  detail = 0;
  target: unknown;
  clientX = 0;

  constructor(public readonly type: string, init: Partial<FakeEvent> = {}) {
    Object.assign(this, init);
  }

  preventDefault(): void {
    this.defaultPrevented = true;
  }

  stopPropagation(): void {
    this.propagationStopped = true;
  }
}

interface ElementCreateOpts {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string>;
  type?: string;
  href?: string;
  title?: string;
  value?: string;
  placeholder?: string;
  rows?: number;
  prepend?: boolean;
}

class FakeElement {
  children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  readonly classes = new Set<string>();
  private readonly attrMap = new Map<string, string>();
  readonly style: Record<string, unknown> & { setProperty(k: string, v: string): void };
  readonly listeners = new Map<string, Set<Listener>>();
  hidden = false;
  disabled = false;
  readOnly = false;
  type = '';
  href = '';
  title = '';
  value = '';
  selectionStart = 0;
  selectionEnd = 0;
  placeholder = '';
  rows = 1;
  scrollHeight = 120;
  lastScrollOptions?: ScrollIntoViewOptions;
  scrollIntoView(options: ScrollIntoViewOptions): void {
    this.lastScrollOptions = options;
  }
  scrollTop = 0;
  clientHeight = 120;
  onclick: Listener | null = null;
  oninput: Listener | null = null;
  onkeydown: Listener | null = null;
  onpointerdown: Listener | null = null;
  private _text = '';
  private _html = '';
  private rectWidth = 420;
  private rectHeight = 700;

  constructor(
    public readonly tagName: string,
    public readonly ownerDocument: FakeDocument,
  ) {
    const styleProps: Record<string, string> = {};
    this.style = Object.assign(styleProps, {
      setProperty(k: string, v: string): void {
        styleProps[k] = v;
      },
    });
  }

  setCssProps(props: Record<string, string>): void {
    // Real CSSStyleDeclaration exposes both kebab-case and camelCase names (style.overflowY).
    for (const [key, value] of Object.entries(props)) {
      const camel = key.startsWith('--') ? key : key.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
      (this.style as Record<string, unknown>)[camel] = value;
    }
  }

  setBoundingRect(width: number, height = 700): void {
    this.rectWidth = width;
    this.rectHeight = height;
  }

  getBoundingClientRect() {
    return {
      width: this.rectWidth,
      height: this.rectHeight,
      top: 0,
      left: 0,
      right: this.rectWidth,
      bottom: this.rectHeight,
      x: 0,
      y: 0,
    };
  }

  get textContent(): string {
    if (this.children.length === 0) return this._text;
    return this._text + this.children.map(c => c.textContent).join('');
  }

  set textContent(val: string) {
    this.children = [];
    this._html = '';
    this._text = val ?? '';
  }

  get innerHTML(): string {
    return this._html || this.textContent;
  }

  set innerHTML(val: string) {
    this.children = [];
    this._text = '';
    this._html = val ?? '';
  }

  get attributes() {
    return [...this.attrMap.entries()].map(([name, value]) => ({ name, value }));
  }

  get classList() {
    return {
      contains: (c: string) => this.classes.has(c),
      add: (c: string) => { this.addClass(c); },
      remove: (c: string) => { this.removeClass(c); },
    };
  }

  get className(): string {
    return [...this.classes].join(' ');
  }

  set className(val: string) {
    this.classes.clear();
    if (val) this.addClass(val);
  }

  get firstChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  get lastElementChild(): FakeElement | null {
    return this.children[this.children.length - 1] ?? null;
  }

  get nextElementSibling(): FakeElement | null {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return idx >= 0 ? (this.parentElement.children[idx + 1] ?? null) : null;
  }

  setText(text: string): this {
    this.textContent = text;
    return this;
  }

  empty(): void {
    for (const child of this.children) child.parentElement = null;
    this.children = [];
    this._text = '';
    this._html = '';
  }

  addClass(...names: string[]): this {
    for (const entry of names) {
      for (const token of entry.split(/\s+/)) {
        if (token) this.classes.add(token);
      }
    }
    return this;
  }

  removeClass(...names: string[]): this {
    for (const entry of names) {
      for (const token of entry.split(/\s+/)) {
        if (token) this.classes.delete(token);
      }
    }
    return this;
  }

  toggleClass(name: string, force?: boolean): boolean {
    const next = force === undefined ? !this.classes.has(name) : force;
    if (next) this.classes.add(name);
    else this.classes.delete(name);
    return next;
  }

  hasClass(name: string): boolean {
    return this.classes.has(name);
  }

  setAttribute(key: string, val: string): void {
    this.attrMap.set(key, String(val));
    if (key === 'href') this.href = String(val);
    if (key === 'title') this.title = String(val);
  }

  getAttribute(key: string): string | null {
    if (key === 'href' && this.href) return this.href;
    return this.attrMap.get(key) ?? null;
  }

  removeAttribute(key: string): void {
    this.attrMap.delete(key);
    if (key === 'href') this.href = '';
  }

  createDiv(opts?: ElementCreateOpts | string): FakeElement {
    return this.createEl('div', opts);
  }

  createSpan(opts?: ElementCreateOpts | string): FakeElement {
    return this.createEl('span', opts);
  }

  createEl(tag: string, opts?: ElementCreateOpts | string): FakeElement {
    const el = this.ownerDocument.createElement(tag);
    if (typeof opts === 'string') {
      el.addClass(opts);
    } else if (opts) {
      if (opts.cls) {
        if (Array.isArray(opts.cls)) el.addClass(...opts.cls);
        else el.addClass(opts.cls);
      }
      if (opts.text !== undefined) el.setText(opts.text);
      if (opts.type !== undefined) el.type = opts.type;
      if (opts.href !== undefined) el.href = opts.href;
      if (opts.title !== undefined) el.title = opts.title;
      if (opts.value !== undefined) el.value = opts.value;
      if (opts.placeholder !== undefined) el.placeholder = opts.placeholder;
      if (opts.rows !== undefined) el.rows = opts.rows;
      if (opts.attr) {
        for (const [k, v] of Object.entries(opts.attr)) el.setAttribute(k, v);
      }
    }
    if (typeof opts === 'object' && opts?.prepend) this.prepend(el);
    else this.append(el);
    return el;
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) {
      node.remove();
      node.parentElement = this;
      this.children.push(node);
    }
  }

  appendChild<T extends FakeElement>(node: T): T {
    this.append(node);
    return node;
  }

  prepend(...nodes: FakeElement[]): void {
    for (const node of [...nodes].reverse()) {
      node.remove();
      node.parentElement = this;
      this.children.unshift(node);
    }
  }

  insertBefore(node: FakeElement, ref: FakeElement | null): void {
    node.remove();
    node.parentElement = this;
    if (!ref) {
      this.children.push(node);
      return;
    }
    const idx = this.children.indexOf(ref);
    if (idx === -1) this.children.push(node);
    else this.children.splice(idx, 0, node);
  }

  remove(): void {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter(c => c !== this);
    this.parentElement = null;
  }

  contains(other: unknown): boolean {
    if (other === this) return true;
    return this.children.some(c => c.contains(other));
  }

  addEventListener(type: string, fn: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(ev: FakeEvent): boolean {
    if (ev.target === undefined) ev.target = this;
    const handler = (this as unknown as Record<string, Listener | null>)[`on${ev.type}`];
    if (typeof handler === 'function') handler(ev);
    for (const fn of [...(this.listeners.get(ev.type) ?? [])]) {
      fn(ev);
    }
    return !ev.defaultPrevented;
  }

  click(): void {
    if (this.disabled) return;
    this.dispatchEvent(new FakeEvent('click', { target: this, detail: 1 }));
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }

  setSelectionRange(start: number, end: number): void {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  blur(): void {
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null;
  }

  private matchesSimple(selector: string): boolean {
    const trimmed = selector.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('.')) return this.classes.has(trimmed.slice(1));
    const attrMatch = trimmed.match(/^([a-z0-9-]+)?\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i);
    if (attrMatch) {
      const [, tag, attr, val] = attrMatch;
      if (tag && this.tagName !== tag.toUpperCase()) return false;
      const got = this.getAttribute(attr);
      if (got === null) return false;
      return val === undefined ? true : got === val;
    }
    return this.tagName === trimmed.toUpperCase();
  }

  querySelectorAll(selector: string): FakeElement[] {
    const results: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const child of node.children) {
        if (child.matchesSimple(selector)) results.push(child);
        visit(child);
      }
    };
    visit(this);
    return results;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  disconnected = false;
  observed: FakeElement[] = [];

  constructor(private readonly callback: (entries: Array<{ target: FakeElement; contentRect: { width: number; height: number } }>) => void) {
    FakeResizeObserver.instances.push(this);
  }

  observe(target: FakeElement): void {
    this.observed.push(target);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  trigger(width: number, height = 700, target = this.observed[0]!): void {
    if (!this.observed.includes(target)) return;
    target.setBoundingRect(width, height);
    this.callback([{ target, contentRect: { width, height } }]);
  }
}

class FakeDocument {
  activeElement: FakeElement | null = null;
  readonly body: FakeElement;
  readonly listeners = new Map<string, Set<Listener>>();
  readonly defaultView = {
    ResizeObserver: FakeResizeObserver,
    addEventListener: (type: string, fn: Listener) => this.addEventListener(type, fn),
    removeEventListener: (type: string, fn: Listener) => this.removeEventListener(type, fn),
  };

  constructor() {
    this.body = new FakeElement('BODY', this);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag.toUpperCase(), this);
  }

  createElementNS(_ns: string, tag: string): FakeElement {
    return new FakeElement(tag.toUpperCase(), this);
  }

  addEventListener(type: string, fn: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(ev: FakeEvent): void {
    for (const fn of [...(this.listeners.get(ev.type) ?? [])]) fn(ev);
  }
}

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

async function waitUntil(pred: () => boolean): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (pred()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Timed out waiting for async sidebar condition');
}

async function waitReady(view: ObsidianT3CodeView): Promise<void> {
  const state = view as unknown as { ready: boolean; activeTab: { checking: boolean } };
  await waitUntil(() => state.ready && !state.activeTab.checking);
}

function getConnectionIdentity() {
  return { origin: 'http://127.0.0.1:3773', environmentId: 'env-1', projectId: 'proj-1' };
}

function makeThread(overrides: Partial<CliThread> = {}): CliThread {
  return {
    threadId: 'th-1',
    projectId: 'proj-1',
    title: '知识库治理',
    model: 'gpt-5.4',
    runtimeMode: 'approval-required',
    interactionMode: 'default',
    status: 'ready',
    providerInstanceId: 'codex',
    link: 'https://app.t3.codes/threads/th-1',
    settled: false,
    pinned: false,
    snoozed: false,
    archived: false,
    pendingRequestCount: 0,
    updatedAt: '2026-11-27T10:00:00Z',
    ...overrides,
  };
}

describe('ObsidianT3CodeView V2 UI', () => {
  type TestMenu = { hide: () => void; shownAt: unknown; items: Array<{ title: string; disabled?: boolean; click: () => void }> };
  const testMenus = (): TestMenu[] => (Menu as unknown as { instances: TestMenu[] }).instances;
  let tempRoot: string;
  let vaultDir: string;
  let projectDir: string;

  beforeEach(() => {
    FakeResizeObserver.instances = [];
    (Menu as unknown as { instances: TestMenu[] }).instances = [];
    (Notice as unknown as { messages: string[] }).messages = [];
    vi.clearAllMocks();
    tempRoot = mkdtempSync(join(tmpdir(), 't3c-view-test-'));
    vaultDir = join(tempRoot, 'vault');
    projectDir = join(tempRoot, 'workspace');
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-27T12:00:00Z'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(tempRoot, { recursive: true, force: true });
  });

  function setupView(
    settingsPatch: Partial<Settings> = {},
    factory?: BackendManagerFactory,
    sessionSnapshots: Map<string, unknown> = new Map(),
  ) {
    mkdirSync(vaultDir, { recursive: true });
    mkdirSync(projectDir, { recursive: true });

    const doc = new FakeDocument();
    const contentEl = doc.createElement('div');
    const rawApp = new App() as unknown as Record<string, unknown>;
    const AdapterCtor = FileSystemAdapter as unknown as new (basePath: string) => FileSystemAdapter;
    const MarkdownViewCtor = MarkdownView as unknown as new () => MarkdownView;
    const mdView = new MarkdownViewCtor();
    mdView.file = { path: '00-Inbox/note.md', name: 'note.md', basename: 'note' } as never;
    mdView.editor.getValue = () => '# Hello\nBody';
    const vault = {
      adapter: new AdapterCtor(vaultDir),
      on: () => ({}),
      getMarkdownFiles: () => [],
      cachedRead: async () => '',
      getAbstractFileByPath: (path: string): unknown =>
        (vault.getMarkdownFiles() as Array<{ path: string }>).find(file => file.path === path),
    };
    rawApp.vault = vault;
    rawApp.workspace = {
      ...(rawApp.workspace as Record<string, unknown>),
      rootSplit: {},
      getMostRecentLeaf: () => ({ view: mdView }),
      on: () => ({}),
    };
    const app = rawApp as unknown as App;

    const settings: Settings = {
      cliPath: 't3',
      provider: 'codex',
      model: 'gpt-5.4',
      modelPresets: [
        'codex | gpt-5.4 | reasoningEffort=high',
        'codex | gpt-5.3-codex | reasoningEffort=medium',
        'claudeAgent | claude-sonnet-4-6 | reasoningEffort=medium',
      ].join('\n'),
      includeNote: false,
      serverUrl: '',
      ...settingsPatch,
    };
    const updateSettings = vi.fn(async (patch: Partial<Settings>) => {
      Object.assign(settings, patch);
    });
    const getSessionSnapshot = vi.fn((key: string) => sanitizeSessionSnapshot(sessionSnapshots.get(key), key));
    const saveSessionSnapshot = vi.fn(async (key: string, raw: unknown) => {
      const snapshot = sanitizeSessionSnapshot(raw, key);
      if (snapshot) sessionSnapshots.set(key, snapshot);
    });
    const plugin = { settings, updateSettings, app, getSessionSnapshot, saveSessionSnapshot, manifest: { id: 't-three-codian', version: '0.4.1' } } as unknown as ObsidianT3CodePlugin;
    const defaultRpc = {
      mode: 'rpc' as const,
      connect: vi.fn(async () => ({
        mode: 'rpc' as const,
        supportsLiveCatalog: false,
        supportsProviderRefresh: false,
        supportsStreaming: true,
        supportsStop: true,
        supportsMidThreadModelSwitch: true,
        supportsRuntimeModeSwitch: true,
        supportsInteractionModeSwitch: true,
        supportsApprovals: true,
        supportsContextUsage: true,
        supportsQuotaUsage: true,
        threadPinning: true,
        threadSnooze: true,
        threadSettlement: true,
        threadVisitedTracking: true,
      })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => rpcMocks.listThreads([]) as unknown as CliThread[]),
      selectRemoteProject: vi.fn(async () => undefined),
      openThread: vi.fn(async (threadId: string, onEvent: (event: BackendEvent) => void) => {
        const raw = await rpcMocks.readThread([threadId]);
        if (raw && typeof raw === 'object') {
          const row = raw as { thread?: CliThread; messages?: Array<{ role: 'user' | 'assistant'; text: string }> };
          if (row.thread) {
            onEvent({ type: 'thread.detail', detail: {
              thread: row.thread,
              messages: (row.messages ?? []).map((message, index) => ({ id: String(index), ...message, streaming: false })),
              turnItems: [], runtimeRequests: [], contextUsage: { status: 'unknown' },
              runIds: [], lastSequence: 0, synchronized: true,
            } });
          }
        }
        return { unsubscribe: () => undefined };
      }),
      sendMessage: vi.fn(async () => ({ threadId: 'th-new' })),
      stopThread: vi.fn(async () => undefined),
      setModelSelection: vi.fn(async () => undefined),
      setRuntimeMode: vi.fn(async () => undefined),
      setInteractionMode: vi.fn(async () => undefined),
      manageThread: vi.fn(async () => undefined),
      setThreadTag: vi.fn(async () => undefined),
      respondRuntimeRequest: vi.fn(async () => undefined),
    } as unknown as RpcBackend;
    const view = new ObsidianT3CodeView({} as WorkspaceLeaf, plugin, factory ?? (() => new T3BackendManager({
      getSettings: () => plugin.settings,
      rpcBackend: defaultRpc,
    })));
    const viewStub = view as unknown as {
      app: unknown;
      contentEl: FakeElement;
      registerDomEvent: (
        el: { addEventListener: (t: string, c: Listener, o?: unknown) => void; removeEventListener: (t: string, c: Listener, o?: unknown) => void },
        type: string,
        cb: Listener,
        opts?: unknown,
      ) => void;
      registerEvent: (_ref: unknown) => void;
      registerInterval: (id: number) => number;
    };
    const domCleanups: Array<() => void> = [];
    viewStub.app = app;
    viewStub.contentEl = contentEl;
    viewStub.registerDomEvent = (el, type, cb, opts) => {
      el.addEventListener(type, cb, opts);
      domCleanups.push(() => el.removeEventListener(type, cb, opts));
    };
    viewStub.registerEvent = () => undefined;
    viewStub.registerInterval = id => id;
    const origClose = view.onClose.bind(view);
    view.onClose = async () => {
      for (const cleanup of domCleanups.splice(0)) cleanup();
      await origClose();
    };
    return { view, root: contentEl, doc, app, settings, updateSettings, getSessionSnapshot, saveSessionSnapshot, sessionSnapshots, defaultRpc };
  }

  it('uses zero internal header, stays silent when healthy, and aborts/cleans up on close', async () => {
    rpcMocks.listThreads.mockResolvedValue([makeThread()]);
    const { view, root } = setupView();

    await view.onOpen();
    await waitReady(view);

    expect(root.querySelector('.t3c-header')).toBeNull();
    const banner = root.querySelector('.t3c-banner');
    expect(banner?.hidden).toBe(true);
    expect(root.querySelector('.t3c-note-footer-label')?.textContent).toBe('note.md');
    expect(root.querySelector('.t3c-usage-chip')?.textContent).toBe('');

    expect(FakeResizeObserver.instances).toHaveLength(1);
    const ro = FakeResizeObserver.instances[0]!;
    expect(ro.disconnected).toBe(false);

    await view.onClose();
    expect(ro.disconnected).toBe(true);
  });

  it('keeps remote RPC chat disabled until a service project is selected', async () => {
    const { view, root } = setupView({ serverUrl: 'https://remote.example.test' });
    await view.onOpen();
    await waitReady(view);
    const draft = root.querySelector('.t3c-textarea') as unknown as HTMLTextAreaElement;
    draft.value = 'hello';
    draft.dispatchEvent(new FakeEvent('input') as unknown as Event);
    const send = root.querySelector('.t3c-send-btn') as unknown as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(send.title).toContain('选择远程 T3 项目');
    expect(send.getAttribute('aria-label')).toContain('选择远程 T3 项目');
    const selector = root.querySelector('.t3c-remote-project') as unknown as HTMLSelectElement;
    expect(selector.hidden).toBe(false);
    await view.onClose();
  });

  it('prioritizes connection recovery feedback over remote project selection while offline', async () => {
    const { view, root } = setupView({ serverUrl: 'https://remote.example.test' });
    await view.onOpen();
    await waitReady(view);

    const manager = (view as unknown as { ensureManager: () => T3BackendManager }).ensureManager();
    const draft = root.querySelector('.t3c-textarea') as unknown as HTMLTextAreaElement;
    draft.value = 'offline draft';
    draft.dispatchEvent(new FakeEvent('input') as unknown as Event);

    const send = root.querySelector('.t3c-send-btn') as unknown as HTMLButtonElement;
    const selector = root.querySelector('.t3c-remote-project') as unknown as HTMLSelectElement;

    manager.store.setConnection('connecting');
    expect(send.title).toContain('正在连接 T3 Code');
    expect(send.getAttribute('aria-label')).toContain('正在连接 T3 Code');
    expect(selector.title).toContain('正在连接 T3 Code');

    manager.store.setConnection('reconnecting', undefined, '连接中断，正在重连...');
    expect(send.title).toContain('连接中断，正在重连');
    expect(send.getAttribute('aria-label')).toContain('连接中断，正在重连');
    expect(selector.title).toContain('连接中断，正在重连');

    manager.store.setConnection('disconnected', undefined, 'RPC 连接已断开');
    expect(send.disabled).toBe(true);
    expect(send.title).toContain('连接已断开');
    expect(send.getAttribute('aria-label')).toContain('连接已断开');
    expect(send.title).not.toContain('选择远程 T3 项目');
    expect(selector.disabled).toBe(true);
    expect(selector.title).toContain('连接已断开');

    await view.onClose();
  });

  it('shows a busy state and disables repeated remote project changes while switching', async () => {
    let resolveSelection!: () => void;
    const selection = new Promise<void>(resolve => { resolveSelection = resolve; });
    const { view, root, defaultRpc } = setupView({ serverUrl: 'https://remote.example.test' });
    (defaultRpc.selectRemoteProject as unknown as ReturnType<typeof vi.fn>).mockReturnValue(selection);
    await view.onOpen();
    await waitReady(view);

    const manager = (view as unknown as { ensureManager: () => T3BackendManager }).ensureManager();
    manager.store.setRemoteProjects([
      { id: 'remote-a', title: '项目 A', workspaceRoot: '/srv/a' },
      { id: 'remote-b', title: '项目 B', workspaceRoot: '/srv/b' },
    ]);
    (view as unknown as { refreshControls: () => void }).refreshControls();

    const selector = root.querySelector('.t3c-remote-project') as unknown as FakeElement;
    selector.value = 'remote-b';
    selector.dispatchEvent(new FakeEvent('change'));
    await flush();

    expect(selector.disabled).toBe(true);
    expect(selector.value).toBe('remote-b');
    expect(selector.getAttribute('aria-busy')).toBe('true');
    expect(selector.title).toContain('正在切换');
    expect((defaultRpc.selectRemoteProject as unknown as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith('remote-b');

    resolveSelection();
    await flush();
    expect(selector.disabled).toBe(false);
    expect(selector.getAttribute('aria-busy')).toBe('false');
    await view.onClose();
  });

  it('surfaces remote project switch failures with a local retry action', async () => {
    const { view, root, defaultRpc } = setupView({ serverUrl: 'https://remote.example.test' });
    (defaultRpc.selectRemoteProject as unknown as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error('远程项目选择失败：服务暂时不可用'))
      .mockResolvedValue(undefined);
    await view.onOpen();
    await waitReady(view);

    const manager = (view as unknown as { ensureManager: () => T3BackendManager }).ensureManager();
    manager.store.setRemoteProjects([
      { id: 'remote-a', title: '项目 A', workspaceRoot: '/srv/a' },
      { id: 'remote-b', title: '项目 B', workspaceRoot: '/srv/b' },
    ]);
    (view as unknown as { refreshControls: () => void }).refreshControls();

    const selector = root.querySelector('.t3c-remote-project') as unknown as FakeElement;
    selector.value = 'remote-b';
    selector.dispatchEvent(new FakeEvent('change'));
    await flush();

    const status = root.querySelector('.t3c-remote-project-status') as unknown as FakeElement;
    expect(status.hidden).toBe(false);
    expect(status.textContent).toContain('切换远程项目“项目 B”失败');
    const retry = status.querySelector('button') as unknown as FakeElement;
    expect(retry.hidden).toBe(false);
    expect(selector.disabled).toBe(false);

    retry.click();
    await flush();
    expect((defaultRpc.selectRemoteProject as unknown as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(2);
    expect(status.hidden).toBe(true);
    await view.onClose();
  });

  it('hides remote project recovery state after switching back to a local connection', async () => {
    const { view, root, defaultRpc, settings } = setupView({ serverUrl: 'https://remote.example.test' });
    (defaultRpc.selectRemoteProject as unknown as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error('远程项目选择失败'));
    await view.onOpen();
    await waitReady(view);

    const manager = (view as unknown as { ensureManager: () => T3BackendManager }).ensureManager();
    manager.store.setRemoteProjects([
      { id: 'remote-a', title: '项目 A', workspaceRoot: '/srv/a' },
      { id: 'remote-b', title: '项目 B', workspaceRoot: '/srv/b' },
    ]);
    (view as unknown as { refreshControls: () => void }).refreshControls();

    const selector = root.querySelector('.t3c-remote-project') as unknown as FakeElement;
    selector.value = 'remote-b';
    selector.dispatchEvent(new FakeEvent('change'));
    await flush();

    const status = root.querySelector('.t3c-remote-project-status') as unknown as FakeElement;
    expect(status.hidden).toBe(false);

    settings.serverUrl = '';
    view.backendChanged();
    await waitReady(view);

    expect(selector.hidden).toBe(true);
    expect(status.hidden).toBe(true);
    await view.onClose();
  });

  it('surfaces anomaly banner on waiting/pending approval, failed run, unsafe link suppression, and Vault block', async () => {
    const waitingThread = makeThread({
      threadId: 'th-wait',
      status: 'waiting',
      pendingRequestCount: 2,
      link: 'javascript:alert(1)',
    });
    const failedThread = makeThread({
      threadId: 'th-fail',
      status: 'failed',
      pendingRequestCount: 0,
      link: 'https://app.t3.codes/threads/th-fail',
    });
    rpcMocks.listThreads.mockResolvedValue([waitingThread, failedThread]);
    rpcMocks.readThread.mockImplementation(async args => {
      const id = args.at(-1);
      if (id === 'th-fail') return { thread: failedThread, messages: [] };
      return { thread: waitingThread, messages: [] };
    });

    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);

    await (view as unknown as { switchThread: (thread?: CliThread) => Promise<void> }).switchThread(waitingThread);
    await flush();

    const banner = root.querySelector('.t3c-banner')!;
    expect(banner.hidden).toBe(true);

    // Failed run surfaces data-tone="error" and allows safe https://app.t3.codes/threads/ link
    await (view as unknown as { switchThread: (thread?: CliThread) => Promise<void> }).switchThread(failedThread);
    await flush();
    const failedBanner = root.querySelector('.t3c-banner')!;
    expect(failedBanner.hidden).toBe(false);
    expect(failedBanner.getAttribute('data-tone')).toBe('error');
    const failedBannerLink = failedBanner.querySelector('a')!;
    expect(failedBannerLink.hidden).toBe(false);
    expect(failedBannerLink.getAttribute('href')).toBe('https://app.t3.codes/threads/th-fail');

    // Full-access thread in the bound Vault is allowed without Vault-overlap warning banner
    const fullAccessVaultThread = makeThread({
      threadId: 'th-vault',
      runtimeMode: 'full-access',
      link: 'https://app.t3.codes/threads/th-vault',
    });
    rpcMocks.listThreads.mockResolvedValue([fullAccessVaultThread]);
    rpcMocks.readThread.mockResolvedValue({ thread: fullAccessVaultThread, messages: [] });
    const vaultView = setupView();
    await vaultView.view.onOpen();
    await waitReady(vaultView.view);
    await (vaultView.view as unknown as { switchThread: (thread?: CliThread) => Promise<void> }).switchThread(fullAccessVaultThread);
    await flush();

    const vBanner = vaultView.root.querySelector('.t3c-banner')!;
    expect(vBanner.hidden).toBe(true);
    const vDraft = vaultView.root.querySelector('.t3c-textarea')!;
    vDraft.value = '继续';
    vDraft.dispatchEvent(new FakeEvent('input'));
    expect(vaultView.root.querySelector('.t3c-send-btn')!.disabled).toBe(false);

    await vaultView.view.onClose();
    await view.onClose();
  });

  it('switches narrow / single / wide modes on ResizeObserver and supports wide sidebar filtering & Inbox mode', async () => {
    rpcMocks.listThreads.mockResolvedValue([
      makeThread({ threadId: 't-1', title: 'Normal Thread', settled: false, pinned: true, updatedAt: '2026-11-27T11:50:00Z' }),
      makeThread({ threadId: 't-2', title: 'Waiting Thread', status: 'waiting', pendingRequestCount: 1, updatedAt: '2026-11-27T11:55:00Z' }),
      makeThread({ threadId: 't-3', title: 'Old Archived', archived: true, updatedAt: '2026-11-20T10:00:00Z' }),
    ]);

    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);

    const ro = FakeResizeObserver.instances[0]!;
    expect(root.hasClass('obsidian-t3-code')).toBe(true);
    ro.trigger(280);
    expect(root.hasClass('is-narrow')).toBe(true);
    expect(root.hasClass('is-wide')).toBe(false);

    ro.trigger(420);
    expect(root.hasClass('is-narrow')).toBe(false);
    expect(root.hasClass('is-wide')).toBe(false);

    // Open history popover in single mode, then widen >= 600px -> auto-closes history popover
    const historyBtn = root.querySelector('[aria-label="会话历史"]')!;
    historyBtn.click();
    await flush();
    expect(root.querySelector('.t3c-history-popover')?.hidden).toBe(false);

    ro.trigger(680);
    expect(root.hasClass('is-wide')).toBe(true);
    expect(root.querySelector('.t3c-history-popover')?.hidden).toBe(true);
    expect(root.querySelector('.t3c-wide-project')?.textContent).toBe('vault');

    // Keyboard ArrowLeft/ArrowRight & pointer drag on resizer adjusts wide sidebar width within clamp
    const resizer = root.querySelector('.t3c-resizer')!;
    resizer.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowLeft' }));
    expect(root.style['--t3c-wide-sidebar-width']).toBe('236px');
    resizer.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowRight' }));
    expect(root.style['--t3c-wide-sidebar-width']).toBe('220px');

    const wideList = root.querySelector('.t3c-wide-list')!;
    const rowsDefault = wideList.querySelectorAll('.t3c-session-row');
    expect(rowsDefault.some(r => r.textContent.includes('Old Archived'))).toBe(false);
    expect(rowsDefault.some(r => r.textContent.includes('Normal Thread'))).toBe(true);

    const modeBtn = root.querySelector('.t3c-wide-sidebar')!.querySelector('.t3c-mini-btn')!;
    modeBtn.click();
    await flush();
    expect(modeBtn.textContent).toContain('Inbox');
    const rowsInbox = wideList.querySelectorAll('.t3c-session-row');
    expect(rowsInbox.some(r => r.textContent.includes('Waiting Thread'))).toBe(true);

    await view.onClose();
  });

  it('opens the same actions in history and wide lists without selecting the row or replacing the draft', async () => {
    const thread = makeThread({ threadId: 'th-menu', title: '可管理会话', latestRunCompletedAt: '2026-11-27T11:00:00Z' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    const { view, root, defaultRpc } = setupView();
    await view.onOpen();
    await waitReady(view);
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = '保留当前草稿';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('[aria-label="会话历史"]')!.click();
    await flush();
    for (const selector of ['.t3c-history-list', '.t3c-wide-list']) {
      if (selector === '.t3c-wide-list') FakeResizeObserver.instances[0].trigger(680);
      const list = root.querySelector(selector)!;
      const row = list.querySelector('.t3c-session-row')!;
      const context = new FakeEvent('contextmenu');
      row.dispatchEvent(context);
      expect(context.defaultPrevented).toBe(true);
      const keyboard = new FakeEvent('keydown', { key: 'F10', shiftKey: true });
      row.dispatchEvent(keyboard);
      expect(keyboard.defaultPrevented).toBe(true);
      const more = list.querySelector('[aria-label="管理会话：可管理会话"]')!;
      expect(more.getAttribute('aria-haspopup')).toBe('menu');
      more.click();
      await flush();
    }
    expect(testMenus()).toHaveLength(6);
    for (const menu of testMenus()) {
      expect(menu.shownAt).toBeDefined();
      const labels = menu.items.map(item => item.title).filter(Boolean);
      expect(labels).toEqual(['置顶', '稍后处理（24 小时）', '标记为已完成', '标记未读']);
    }
    expect(defaultRpc.openThread).not.toHaveBeenCalled();
    expect(defaultRpc.sendMessage).not.toHaveBeenCalled();
    expect(draft.value).toBe('保留当前草稿');
    await view.onClose();
  });

  it('keeps history open while interacting with its portalled menu, then dismisses on Escape or an outside click', async () => {
    rpcMocks.listThreads.mockResolvedValue([makeThread()]);
    const { view, root, doc } = setupView();
    await view.onOpen();
    await waitReady(view);
    const history = root.querySelector('.t3c-history-popover')!;
    const trigger = root.querySelector('[aria-label="会话历史"]')!;
    trigger.click();
    await flush();
    history.querySelector('.t3c-session-row')!.dispatchEvent(new FakeEvent('contextmenu'));
    const menuTarget = { closest: (selector: string) => selector.includes('.menu') ? {} : null };
    doc.dispatchEvent(new FakeEvent('pointerdown', { target: menuTarget }));
    doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(history.hidden).toBe(false);
    testMenus()[0].hide();
    await flush();
    doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(history.hidden).toBe(true);
    trigger.click();
    await flush();
    doc.dispatchEvent(new FakeEvent('pointerdown', { target: doc.body }));
    expect(history.hidden).toBe(true);
    await view.onClose();
  });

  it.each(['row', 'portal', 'prevented portal'])('returns to the history row when Obsidian hides its menu before Escape reaches the sidebar (%s)', async source => {
    rpcMocks.listThreads.mockResolvedValue([makeThread()]);
    const { view, root, doc } = setupView();
    await view.onOpen();
    try {
      await waitReady(view);
      const history = root.querySelector('.t3c-history-popover')!;
      const trigger = root.querySelector('[aria-label="会话历史"]')!;
      trigger.click();
      await flush();
      const row = history.querySelector('.t3c-session-row')!;
      row.focus();
      row.dispatchEvent(new FakeEvent('keydown', { key: 'F10', shiftKey: true }));
      const menuItem = doc.body.createDiv({ cls: 'menu-item' });
      if (source !== 'row') menuItem.focus();
      const escape = new FakeEvent('keydown', { key: 'Escape', target: doc.activeElement });
      if (source === 'prevented portal') escape.preventDefault();
      testMenus()[0].hide();
      menuItem.remove();
      row.focus();
      await Promise.resolve();
      doc.dispatchEvent(escape);
      // Obsidian otherwise handles Escape again at window and focuses the editor.
      if (!escape.propagationStopped) doc.body.focus();
      expect(history.hidden).toBe(false);
      expect(escape.defaultPrevented).toBe(true);
      expect(doc.activeElement === row).toBe(true);
      await flush();
      doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
      expect(history.hidden).toBe(true);
      expect(doc.activeElement).toBe(trigger);
    } finally {
      await view.onClose();
    }
  });

  it.each(['row', 'more'])('keeps the history %s focused while another thread changes under the open menu', async source => {
    const thread = makeThread();
    const other = makeThread({ threadId: 'other', title: '周会记录' });
    const h = createRpcHarness({ threads: [thread, other], capabilities: { threadPinning: true } });
    await h.view.onOpen();
    try {
      await waitReady(h.view);
      const history = h.root.querySelector('.t3c-history-popover')!;
      const trigger = h.root.querySelector('[aria-label="会话历史"]')!;
      trigger.click();
      await flush();
      const target = () => source === 'row'
        ? history.querySelectorAll('.t3c-session-row').find(el => el.textContent.includes(thread.title))!
        : history.querySelector(`[aria-label="管理会话：${thread.title}"]`)!;
      const first = target();
      first.focus();
      if (source === 'row') first.dispatchEvent(new FakeEvent('keydown', { key: 'F10', shiftKey: true }));
      else first.click();
      expect(testMenus()).toHaveLength(1);
      h.store.setThreads([{ ...other, title: '已更新的周会记录' }, thread]);
      expect(history.textContent).toContain('已更新的周会记录');
      expect(h.doc.activeElement === target()).toBe(true);
      testMenus()[0].hide();
      const escape = new FakeEvent('keydown', { key: 'Escape', target: h.doc.activeElement });
      h.doc.dispatchEvent(escape);
      expect(escape.propagationStopped).toBe(true);
      expect(history.hidden).toBe(false);
      await flush();
      h.doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape', target: h.doc.activeElement }));
      expect(history.hidden).toBe(true);
      expect(h.doc.activeElement === trigger).toBe(true);
    } finally {
      await h.view.onClose();
    }
  });

  it('marks a visible reply read once on open and on new completion, respecting a manual rewind and hidden panes', async () => {
    const first = makeThread({ latestRunId: 'r1', latestRunCompletedAt: '2026-11-27T10:00:00Z', unread: true });
    rpcMocks.listThreads.mockResolvedValue([first]);
    rpcMocks.readThread.mockResolvedValue({ thread: first, messages: [] });
    const { view, root, defaultRpc } = setupView();
    await view.onOpen();
    await waitReady(view);
    FakeResizeObserver.instances[0].trigger(680);
    const { store } = (view as unknown as { ensureManager: () => T3BackendManager }).ensureManager();
    root.querySelector('.t3c-session-row')!.click();
    await flush();
    expect(defaultRpc.manageThread).toHaveBeenCalledWith(first, expect.any(String), { type: 'visit' });
    store.setThreads([{ ...first, unread: false }]);
    store.setThreads([{ ...first, unread: true }]);
    expect(defaultRpc.manageThread).toHaveBeenCalledTimes(1);
    const next = { ...first, latestRunId: 'r2', latestRunCompletedAt: '2026-11-27T10:15:00Z' };
    store.setThreads([next]);
    await flush();
    expect(defaultRpc.manageThread).toHaveBeenLastCalledWith(next, expect.any(String), { type: 'visit' });
    expect(defaultRpc.manageThread).toHaveBeenCalledTimes(2);
    root.setBoundingRect(0, 0);
    store.setThreads([{ ...next, latestRunId: 'r3', latestRunCompletedAt: '2026-11-27T11:00:00Z' }]);
    expect(defaultRpc.manageThread).toHaveBeenCalledTimes(2);
    await view.onClose();
  });

  it('keeps the management button enabled while the active conversation is sending and dispatches pin through the backend', async () => {
    const thread = makeThread({ threadId: 'th-busy-menu', title: '发送中的会话', pinned: false });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    const { view, root, defaultRpc } = setupView();
    await view.onOpen();
    await waitReady(view);

    const state = view as unknown as { activeTab: { submitting: boolean; checking: boolean } };
    state.activeTab.submitting = true;
    state.activeTab.checking = false;
    (view as unknown as { renderSessionLists: () => void }).renderSessionLists();

    const row = root.querySelector('.t3c-session-row')!;
    row.dispatchEvent(new FakeEvent('contextmenu'));
    const pinItem = testMenus().at(-1)!.items.find(item => item.title === '置顶')!;
    pinItem.click();
    await waitUntil(() => (defaultRpc.manageThread as ReturnType<typeof vi.fn>).mock.calls.length === 1);
    expect(defaultRpc.manageThread).toHaveBeenCalledWith(thread, expect.any(String), { type: 'pin' });
    expect(defaultRpc.openThread).not.toHaveBeenCalled();
    await view.onClose();
  });

  it.each([
    ['取消置顶', { pinned: true }, { type: 'unpin' }],
    ['稍后处理（24 小时）', {}, { type: 'snooze', snoozedUntil: '2026-11-28T12:00:00.000Z' }],
    ['立即唤醒', { snoozed: true }, { type: 'unsnooze' }],
    ['标记为已完成', { latestRunId: 'finished' }, { type: 'settle' }],
    ['重新打开', { settled: true }, { type: 'unsettle' }],
    ['标记未读', { unread: false }, { type: 'mark-unread' }],
    ['标记已读', { unread: true }, { type: 'visit' }],
  ] as const)('dispatches %s against the unopened target only', async (label, projection, action) => {
    const thread = makeThread({ latestRunCompletedAt: '2026-11-27T11:00:00Z', ...projection });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    const { view, root, defaultRpc } = setupView();
    await view.onOpen();
    await waitReady(view);
    const row = root.querySelector('.t3c-session-row')!;
    row.dispatchEvent(new FakeEvent('contextmenu'));
    const item = testMenus()[0].items.find(item => item.title === label);
    expect(item).toBeDefined();
    item!.click();
    await flush();
    expect(defaultRpc.manageThread).toHaveBeenCalledWith(thread, expect.any(String), action);
    expect(defaultRpc.openThread).not.toHaveBeenCalled();
    await view.onClose();
  });

  it('keeps pending and failed edits out of the projection, suppresses repeats and clears the error on retry', async () => {
    const thread = makeThread({ latestRunCompletedAt: '2026-11-27T11:00:00Z' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    const { view, root, defaultRpc } = setupView();
    let fail!: (reason: Error) => void;
    vi.mocked(defaultRpc.manageThread).mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    await view.onOpen();
    await waitReady(view);
    const open = () => {
      root.querySelector('.t3c-session-row')!.dispatchEvent(new FakeEvent('contextmenu'));
      return testMenus().at(-1)!.items.find(i => i.title === '置顶')!;
    };
    const first = open();
    first.click();
    first.click();
    await flush();
    expect(defaultRpc.manageThread).toHaveBeenCalledTimes(1);
    expect(open().disabled).toBe(true);
    expect(root.querySelector('.t3c-session-row')!.getAttribute('aria-busy')).toBe('true');
    fail(new Error('无法置顶'));
    await flush();
    expect(thread.pinned).toBe(false);
    expect(root.querySelector('.t3c-banner')!.textContent).toContain('无法置顶');
    rpcMocks.listThreads.mockResolvedValue([{ ...thread, pinned: true }]);
    open().click();
    await flush();
    expect(defaultRpc.manageThread).toHaveBeenCalledTimes(2);
    expect(root.querySelector('.t3c-banner')!.hidden).toBe(true);
    expect(thread.pinned).toBe(false);
    await view.onClose();
  });

  it('surfaces an unconfirmed thread action when the refreshed server projection is unchanged', async () => {
    const thread = makeThread({ latestRunCompletedAt: '2026-11-27T11:00:00Z' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    const { view, root, defaultRpc } = setupView();
    await view.onOpen();
    await waitReady(view);
    root.querySelector('.t3c-session-row')!.dispatchEvent(new FakeEvent('contextmenu'));
    testMenus()[0].items.find(item => item.title === '置顶')!.click();
    await flush();

    expect(defaultRpc.manageThread).toHaveBeenCalledTimes(1);
    expect(root.querySelector('.t3c-banner')!.textContent).toContain('服务端投影尚未确认');
    await view.onClose();
  });

  it('redraws unread without updatedAt changes and refuses a menu opened on an earlier run', async () => {
    const thread = makeThread({ latestRunId: 'before', latestRunCompletedAt: '2026-11-27T11:00:00Z' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    const { view, root, defaultRpc } = setupView();
    await view.onOpen();
    await waitReady(view);
    root.querySelector('.t3c-session-row')!.dispatchEvent(new FakeEvent('contextmenu'));
    const settle = testMenus()[0].items.find(item => item.title === '标记为已完成')!;
    const { store } = (view as unknown as { ensureManager: () => T3BackendManager }).ensureManager();
    store.setThreads([{ ...thread, latestRunId: 'after', unread: true }]);
    expect(root.querySelector('.t3c-session-row')!.textContent).toContain('未读');
    settle.click();
    await flush();
    expect(defaultRpc.manageThread).not.toHaveBeenCalled();
    store.setThreads([{ ...thread, unread: false, settled: true }]);
    expect(root.querySelector('.t3c-session-row')!.textContent).toContain('已完成');
    expect(root.querySelector('.t3c-session-row')!.textContent).not.toContain('未读');
    await view.onClose();
  });

  it('does not register an empty management menu that captures Escape on older servers', async () => {
    const thread = makeThread();
    rpcMocks.listThreads.mockResolvedValue([thread]);
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const { store } = (view as unknown as { ensureManager: () => T3BackendManager }).ensureManager();
    store.setConnection('connected-rpc', {
      ...store.getSnapshot().capabilities,
      threadPinning: false, threadSnooze: false, threadSettlement: false, threadVisitedTracking: false,
    });
    const before = testMenus().length;
    root.querySelector('.t3c-session-row')!.dispatchEvent(new FakeEvent('contextmenu'));
    expect(testMenus()).toHaveLength(before);
    expect((view as unknown as { threadMenu?: unknown }).threadMenu).toBeUndefined();
    await view.onClose();
  });

  it('does not replay a menu after reconnect even if the same cached thread is resumed', async () => {
    rpcMocks.listThreads.mockResolvedValue([makeThread()]);
    const { view, root, defaultRpc } = setupView();
    await view.onOpen();
    await waitReady(view);
    root.querySelector('.t3c-session-row')!.dispatchEvent(new FakeEvent('contextmenu'));
    const { store } = (view as unknown as { ensureManager: () => T3BackendManager }).ensureManager();
    store.setConnection('reconnecting');
    store.setConnection('connected-rpc', { ...store.getSnapshot().capabilities });
    testMenus()[0].items.find(i => i.title === '置顶')!.click();
    await flush();
    expect(defaultRpc.manageThread).not.toHaveBeenCalled();
    await view.onClose();
  });

  it('keeps the expanded context inspector and its focused summary across live usage refreshes', async () => {
    const { view, root, doc } = setupView({ includeNote: true });
    await view.onOpen();
    await waitReady(view);
    root.querySelector('.t3c-usage-chip')!.click();
    const panel = root.querySelector('.t3c-usage-popover')!;
    const details = panel.querySelector('details')! as FakeElement & { open: boolean };
    details.open = true;
    details.querySelector('summary')!.focus();
    (view as unknown as { renderUsagePopover(): void }).renderUsagePopover();
    expect((panel.querySelector('details') as FakeElement & { open: boolean }).open).toBe(true);
    expect(doc.activeElement === panel.querySelector('summary')).toBe(true);
    await view.onClose();
  });

  it('allows keyboard mode selection and returns focus to the mode trigger on Escape', async () => {
    const { view, root, doc } = setupView({ includeNote: true });
    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { rebuildContextPack(): Promise<unknown> }).rebuildContextPack();
    root.querySelector('.t3c-usage-chip')!.click();
    root.querySelector('.t3c-context-mode-btn')!.click();
    const items = root.querySelectorAll('.t3c-context-mode-item');
    const current = items.findIndex(el => el.getAttribute('aria-checked') === 'true');
    expect(doc.activeElement === items[current]).toBe(true);
    items[current].dispatchEvent(new FakeEvent('keydown', { key: 'ArrowDown' }));
    expect(doc.activeElement === items[(current + 1) % items.length]).toBe(true);
    doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(doc.activeElement === root.querySelector('.t3c-context-mode-btn')).toBe(true);
    expect(root.querySelector('.t3c-usage-popover')?.hidden).toBe(false);
    await view.onClose();
  });

  it('does not reopen a nested context menu or intercept Escape after its dialog closes', async () => {
    const { view, root, doc } = setupView();
    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { rebuildContextPack(): Promise<unknown> }).rebuildContextPack();
    const chip = root.querySelector('.t3c-usage-chip')!;
    chip.click();
    root.querySelector('.t3c-context-mode-btn')!.click();
    chip.click();
    const escape = new FakeEvent('keydown', { key: 'Escape' });
    doc.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
    chip.click();
    expect(root.querySelector('.t3c-context-mode-menu')).toBeNull();
    await view.onClose();
  });

  it('closes the context mode menu on an outside pointer event without a DOM type error', async () => {
    const { view, root, doc } = setupView({ includeNote: true });
    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { rebuildContextPack(): Promise<unknown> }).rebuildContextPack();
    root.querySelector('.t3c-usage-chip')!.click();
    root.querySelector('.t3c-context-mode-btn')!.click();
    expect(root.querySelector('.t3c-context-mode-menu')).not.toBeNull();

    const outsideTarget = { closest: () => null } as unknown as Node;
    expect(() => doc.dispatchEvent(new FakeEvent('pointerdown', { target: outsideTarget }))).not.toThrow();
    expect(root.querySelector('.t3c-context-mode-menu')).toBeNull();
    await view.onClose();
  });

  it('opens the warning target even if the usage dialog was already open', async () => {
    const { view, root, doc } = setupView();
    await view.onOpen();
    await waitReady(view);
    root.querySelector('.t3c-usage-chip')!.click();
    const alert = root.querySelector('.t3c-context-alert')!;
    alert.hidden = false;
    alert.click();
    const panel = root.querySelector('.t3c-usage-popover')!;
    expect(panel.hidden).toBe(false);
    expect((panel.querySelector('details') as FakeElement & { open: boolean }).open).toBe(true);
    doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(doc.activeElement === alert).toBe(true);
    await view.onClose();
  });

  it('references paths, removes selection independently and pauses pinned references', async () => {
    const { view, root, app, doc } = setupView({ includeNote: true });
    const editorView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    const state = view as unknown as {
      rebuildContextPack(): Promise<{items: {content: string; ref: {path: string; anchor?: string}}[]; scope: {notePath?: string}}>;
      bindCurrentNote(): void;
    };
    const read = vi.fn(() => 'private full text');
    editorView.editor.getValue = read;
    await view.onOpen();
    await waitReady(view);
    expect(root.querySelector('.t3c-workspace-scope')).toBeNull();
    expect(root.querySelector('.t3c-perm-chip')).not.toBeNull();
    expect(root.querySelector('.t3c-usage-popover')?.querySelector('.t3c-context-inspector')).not.toBeNull();
    expect((await state.rebuildContextPack()).items).toMatchObject([{ content: '', ref: { path: '00-Inbox/note.md' } }]);
    expect(read).not.toHaveBeenCalled();
    editorView.editor.getSelection = () => 'only selection';
    editorView.editor.getCursor = (side) => ({ line: side === 'from' ? 11 : 12, ch: 2 });
    doc.dispatchEvent(new FakeEvent('selectionchange'));
    expect((await state.rebuildContextPack()).items).toMatchObject([{content: 'only selection', ref: {anchor: 'L12–13'}}]);
    const range = root.querySelector('.t3c-selection-range')!;
    expect(range.textContent).toContain('L12–13');
    range.click();
    expect((await state.rebuildContextPack()).items[0]?.content).toBe('');
    editorView.editor.getSelection = () => '';
    doc.dispatchEvent(new FakeEvent('selectionchange'));
    editorView.editor.getSelection = () => 'only selection';
    doc.dispatchEvent(new FakeEvent('selectionchange'));
    expect((await state.rebuildContextPack()).items[0]?.content).toBe('only selection');
    const pinnedFile = editorView.file!;
    app.vault.getAbstractFileByPath = path => path === pinnedFile.path ? pinnedFile : null;
    state.bindCurrentNote();
    editorView.file = { ...editorView.file!, path: 'other.md', name: 'other.md' } as typeof editorView.file;
    expect((await state.rebuildContextPack()).items).toMatchObject([{content: '', ref: {path: '00-Inbox/note.md'}}]);
    root.querySelector('.t3c-note-footer')!.click();
    const cleared = await state.rebuildContextPack();
    expect(cleared.items).toEqual([]);
    expect(cleared.scope.notePath).toBeUndefined();
    root.querySelector('.t3c-note-footer')!.click();
    await state.rebuildContextPack();
    root.querySelector('.t3c-context-item-remove')!.click();
    expect((await state.rebuildContextPack()).items).toEqual([]);
    expect(root.querySelector('.t3c-note-footer')?.getAttribute('aria-pressed')).toBe('false');
    await view.onClose();
  });

  it('keeps the active note path-only when no selection is present', async () => {
    const { view, app } = setupView({ includeNote: true });
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    const file = activeView.file!;
    (app.vault as unknown as {
      getMarkdownFiles: () => unknown[];
    }).getMarkdownFiles = () => [file];

    await view.onOpen();
    await waitReady(view);
    const pack = await (view as unknown as { rebuildContextPack: () => Promise<{ items: Array<{ content: string }> }> }).rebuildContextPack();

    expect(pack.items[0]).toMatchObject({
      ref: { kind: 'note', path: file.path },
      content: '',
      retrievalReason: ['active-note', 'path-only'],
    });
    await view.onClose();
  });

  async function projectWorkspace() {
    const h = setupView({ includeNote: true });
    const files = ['周会', '春季计划', '发货日期', '其他项目'].map(basename =>
      ({ path: basename + '.md', basename, name: basename + '.md', extension: 'md', stat: { size: 140 } }));
    const md = h.app.workspace.getMostRecentLeaf()!.view as MarkdownView;
    md.file = files[0] as never;
    Object.assign(h.app.vault, {
      getMarkdownFiles: () => files,
      cachedRead: async (file: { basename: string }) => file.basename + '的内部正文',
    });
    Object.assign(h.app, { metadataCache: {
      getFirstLinkpathDest: (path: string) => files.find(f => f.basename === path),
      getFileCache: (file: { basename: string }) => ({
        links: file.basename === '周会' ? [{ link: '春季计划' }] : file.basename === '春季计划' ? [{ link: '发货日期' }] : [],
        headings: [{ heading: '进度' }, { heading: '预算' }],
      }),
    } });
    await h.view.onOpen();
    await waitReady(h.view);
    const state = h.view as unknown as {
      activeTab: SessionTabState;
      plugin: ObsidianT3CodePlugin;
      rebuildContextPack(): Promise<ContextPack>;
      setContextMode(mode: string): void;
      toggleRelationDepth(): Promise<void>;
      requestConfirmation(title: string, message: string): Promise<boolean>;
      bindCurrentNote(): void;
      clearContext(): Promise<void>;
      useKnowledgeSkill(id: string): void;
      scheduleSessionSnapshot(): void;
    };
    state.setContextMode('related');
    const tab = state.activeTab;
    const draft = h.root.querySelector('.t3c-textarea')!;
    const setDraft = (text: string) => {
      draft.value = text;
      draft.dispatchEvent(new FakeEvent('input'));
    };
    const build = () => state.rebuildContextPack();
    await build();
    return { ...h, files, md, tab, draft, state, setDraft, build };
  }

  it('R2 never expands a removed explicit reference into a Related body on send', async () => {
    const h = await projectWorkspace();
    h.tab.notes = [h.files[1]!];
    h.setDraft('总结会议');
    expect((await h.build()).items[1]!.content).toBe('');
    h.root.querySelectorAll('.t3c-context-item-remove')[1]!.click();
    expect((await h.build()).items.map(item => item.ref.path)).toEqual(['周会.md']);
    h.root.querySelector('.t3c-send-btn')!.click();
    const send = vi.mocked(h.defaultRpc.sendMessage);
    await waitUntil(() => send.mock.calls.length > 0);
    const request = send.mock.calls[0]![0];
    expect(request.text).not.toContain('春季计划的内部正文');
    await h.view.onClose();
  });

  it('R2 keeps the current source and Related mode together when pinning', async () => {
    const h = await projectWorkspace();
    const footer = h.root.querySelector('.t3c-note-footer')!;
    footer.dispatchEvent(new FakeEvent('contextmenu'));
    testMenus().at(-1)!.items[0]!.click();
    h.md.file = h.files[3] as never;
    expect((await h.build()).items.map(item => item.ref.path)).toEqual(['周会.md', '春季计划.md']);
    await h.view.onClose();
  });

  it('R2 uses the pinned graph for the two-hop cost while another note is open', async () => {
    const h = await projectWorkspace();
    h.tab.knowledgeBinding = { mode: 'pinned', notePath: '周会.md' };
    h.md.file = h.files[3] as never;
    const confirm = vi.spyOn(h.state, 'requestConfirmation').mockResolvedValue(false);
    await h.state.toggleRelationDepth();
    expect(confirm.mock.calls[0]?.[1]).toContain('额外加入 1 篇');
    await h.view.onClose();
  });

  it('R2 leaves explicitly attached notes out of the two-hop extra body estimate', async () => {
    const h = await projectWorkspace();
    h.tab.notes = [h.files[2]!];
    const confirm = vi.spyOn(h.state, 'requestConfirmation').mockResolvedValue(false);
    await h.state.toggleRelationDepth();
    expect(confirm.mock.calls[0]?.[1]).toContain('没有新增候选');
    await h.view.onClose();
  });

  it('R2 excludes a dismissed bridge from both the graph preview and the outgoing pack', async () => {
    const h = await projectWorkspace();
    h.root.querySelectorAll('.t3c-context-item-remove')[1]!.click();
    const confirm = vi.spyOn(h.state, 'requestConfirmation').mockResolvedValue(true);
    await h.state.toggleRelationDepth();
    expect(confirm.mock.calls[0]?.[1]).toContain('没有新增候选');
    expect((await h.build()).items.map(item => item.ref.path)).toEqual(['周会.md']);
    await h.view.onClose();
  });

  it('R2 permits graph navigation through a path-only attachment without reading its body', async () => {
    const h = await projectWorkspace();
    h.tab.notes = [h.files[1]!];
    const confirm = vi.spyOn(h.state, 'requestConfirmation').mockResolvedValue(true);
    const read = vi.spyOn(h.app.vault, 'cachedRead');
    await h.state.toggleRelationDepth();
    expect(confirm.mock.calls[0]?.[1]).toContain('额外加入 1 篇');
    const pack = await h.build();
    expect(pack.items.map(item => item.content)).toEqual(['', '', '发货日期的内部正文']);
    expect(read.mock.calls.every(([file]) => file.path !== '春季计划.md')).toBe(true);
    await h.view.onClose();
  });

  it('R2 treats a folder replacing an attached note as an unavailable source', async () => {
    const h = await projectWorkspace();
    h.tab.notes = [h.files[1]!];
    const original = h.app.vault.getAbstractFileByPath;
    h.app.vault.getAbstractFileByPath = path => path === '春季计划.md'
      ? { path, children: [] } as never : original(path);
    const pack = await h.build();
    expect(pack.items.find(item => item.ref.path === '春季计划.md')?.unavailable).toBe(true);
    h.setDraft('与上周对比');
    expect(h.root.querySelector('.t3c-send-btn')!.disabled).toBe(true);
    await h.view.onClose();
  });

  it('R2 prevents enabling two-hop reads before opening a source note', async () => {
    const h = await projectWorkspace();
    h.md.file = null;
    await h.state.toggleRelationDepth();
    expect(h.tab.relationDepth).toBe(1);
    expect((Notice as unknown as { messages: string[] }).messages.at(-1)).toContain('笔记');
    await h.view.onClose();
  });

  it('R2 discards the two-hop confirmation when the source note has changed', async () => {
    const h = await projectWorkspace();
    vi.spyOn(h.state, 'requestConfirmation').mockImplementation(async () => {
      h.md.file = h.files[3] as never;
      return true;
    });
    await h.state.toggleRelationDepth();
    expect(h.tab.relationDepth).toBe(1);
    await h.view.onClose();
  });

  it('R2 displays the approved depth on the current mode and persists the change', async () => {
    const h = await projectWorkspace();
    const snapshot = vi.spyOn(h.state, 'scheduleSessionSnapshot');
    await h.state.toggleRelationDepth();
    const pack = await h.build();
    expect(pack.items.some(item => item.ref.path === '发货日期.md')).toBe(true);
    expect(h.root.querySelector('.t3c-context-mode-btn')!.textContent).toContain('2 跳');
    expect(snapshot).toHaveBeenCalled();
    await h.view.onClose();
  });

  it('R2 starts with one hop after clearing an expanded research context', async () => {
    const h = await projectWorkspace();
    await h.state.toggleRelationDepth();
    await h.state.clearContext();
    h.state.setContextMode('related');
    expect((await h.build()).items.some(item => item.ref.path === '发货日期.md')).toBe(false);
    await h.view.onClose();
  });

  it('R2 distinguishes two sections of the same note in accessible removal controls', async () => {
    const h = await projectWorkspace();
    h.tab.anchoredRefs = ['进度', '预算'].map(anchor => ({ path: '春季计划.md', kind: 'section', anchor }));
    await h.build();
    const buttons = h.root.querySelectorAll('.t3c-context-item-remove');
    expect(buttons.slice(1).map(el => el.getAttribute('aria-label'))).toEqual(['移除 春季计划.md#进度', '移除 春季计划.md#预算']);
    buttons[1]!.click();
    expect(h.tab.anchoredRefs.map(ref => ref.anchor)).toEqual(['预算']);
    await h.view.onClose();
  });

  it('R2 keeps the writer’s additions when choosing the same skill a second time', async () => {
    const h = await projectWorkspace();
    h.state.useKnowledgeSkill('literature-review');
    const instructions = '只看华东。\n' + h.draft.value + '\n保留交付日期。';
    h.setDraft(instructions);
    h.state.useKnowledgeSkill('literature-review');
    expect(h.draft.value).toBe(instructions);
    expect(h.tab.draft).toBe(instructions);
    await h.view.onClose();
  });

  it('R2 preserves the indentation of pasted code when adding skill instructions', async () => {
    const h = await projectWorkspace();
    const before = '    console.log(1)  \n';
    h.setDraft(before);
    h.state.useKnowledgeSkill('project-resume');
    expect(h.draft.value.startsWith(before)).toBe(true);
    await h.view.onClose();
  });

  it('R2 saves a pin on an existing conversation immediately without another send', async () => {
    const h = await projectWorkspace();
    h.tab.threadId = 'old-thread';
    h.tab.thread = makeThread({ threadId: 'old-thread', title: '确认发货时间' });
    const save = vi.fn(async () => undefined);
    h.state.plugin.linkKnowledgeSession = save;
    h.state.bindCurrentNote();
    await flush();
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      threadId: 'old-thread', bindingMode: 'pinned', notePath: '周会.md', taskTitle: '确认发货时间',
    }));
    await h.view.onClose();
  });

  it('R2 rejects a stale note menu if the active file changes before choosing Pin', async () => {
    const h = await projectWorkspace();
    h.root.querySelector('.t3c-note-footer')!.dispatchEvent(new FakeEvent('contextmenu'));
    h.md.file = h.files[3] as never;
    testMenus().at(-1)!.items[0]!.click();
    expect(h.tab.knowledgeBinding.mode).toBe('none');
    await h.view.onClose();
  });

  it('keeps context modes aligned with the active-note toggle and marks selection changes dirty (#56)', async () => {
    const { view, root, doc, sessionSnapshots } = setupView({ includeNote: true });
    await view.onOpen();
    await waitReady(view);
    await flush();
    const state = view as unknown as {
      activeTab: { contextMode: string; contextOrigin: string; includeCurrentNote: boolean; contextDirty: boolean; relationDepth: number };
    };
    await (view as unknown as { rebuildContextPack: () => Promise<unknown> }).rebuildContextPack();
    await flush();
    expect(root.querySelector('.t3c-context-mode-btn')?.textContent).toBe('当前');
    expect(state.activeTab.contextOrigin).toBe('global-default');
    expect(root.querySelector('.t3c-context-origin')?.textContent).toBe('全局默认');
    const modeBtn = root.querySelector('.t3c-context-mode-btn') as unknown as HTMLButtonElement;
    expect(modeBtn.getAttribute('aria-haspopup')).toBe('menu');
    expect(modeBtn.getAttribute('aria-expanded')).toBe('false');
    modeBtn.click();
    expect(root.querySelector('.t3c-context-mode-btn')?.getAttribute('aria-expanded')).toBe('true');
    const modeItems = root.querySelectorAll('.t3c-context-mode-item');
    expect(modeItems).toHaveLength(4);
    expect(modeItems.find(item => item.getAttribute('data-mode') === 'active')?.getAttribute('aria-checked')).toBe('true');
    modeItems.find(item => item.getAttribute('data-mode') === 'related')!.click();
    await (view as unknown as { rebuildContextPack: () => Promise<unknown> }).rebuildContextPack();
    expect(state.activeTab.contextMode).toBe('related');
    expect(state.activeTab.includeCurrentNote).toBe(true);
    expect(state.activeTab.contextOrigin).toBe('manual');
    expect(root.querySelector('.t3c-context-origin')?.textContent).toBe('本轮覆盖');
    expect(root.querySelector('.t3c-context-depth')).not.toBeNull();
    root.querySelector('.t3c-context-depth')!.click();
    await flush();
    expect(state.activeTab.relationDepth).toBe(2);
    (root.querySelector('.t3c-context-mode-btn') as unknown as HTMLButtonElement).click();
    root.querySelectorAll('.t3c-context-mode-item').find(item => item.getAttribute('data-mode') === 'agentic')!.click();
    await flush();
    expect(state.activeTab.contextMode).toBe('agentic');
    expect(root.querySelector('.t3c-note-footer')?.getAttribute('aria-pressed')).toBe('false');
    expect(state.activeTab.includeCurrentNote).toBe(false);
    (root.querySelector('.t3c-context-mode-btn') as unknown as HTMLButtonElement).click();
    root.querySelectorAll('.t3c-context-mode-item').find(item => item.getAttribute('data-mode') === 'explicit')!.click();
    await flush();
    expect(state.activeTab.contextMode).toBe('explicit');
    expect(state.activeTab.includeCurrentNote).toBe(false);
    const captured = (view as unknown as {
      captureSessionSnapshot: () => { tabs: Array<{ contextMode?: string; includeCurrentNote?: boolean }> };
    }).captureSessionSnapshot();
    expect(captured.tabs[0]).toMatchObject({ contextMode: 'explicit', includeCurrentNote: false });

    state.activeTab.includeCurrentNote = true;
    state.activeTab.contextDirty = false;
    doc.dispatchEvent(new FakeEvent('selectionchange'));
    expect(state.activeTab.contextDirty).toBe(true);
    state.activeTab.includeCurrentNote = false;
    await view.onClose();
    const persisted = [...sessionSnapshots.values()][0] as {
      tabs: Array<{ contextMode?: string; includeCurrentNote?: boolean }>;
    };
    expect(persisted.tabs[0]).toMatchObject({ contextMode: 'explicit', includeCurrentNote: false });
  });

  it('isolates multi-tab drafts/badges, avoids nested buttons & selection thrash, and handles in-flight abort safely', async () => {
    rpcMocks.listThreads.mockResolvedValue([makeThread()]);
    const { view, root, doc } = setupView();
    await view.onOpen();
    await waitReady(view);

    const initialBadge = root.querySelector('.t3c-tab-badge')!;
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'Tab 1 draft';
    draft.dispatchEvent(new FakeEvent('input'));
    doc.dispatchEvent(new FakeEvent('selectionchange'));
    // Typing and selectionchange must NOT rebuild tab badges
    expect(root.querySelector('.t3c-tab-badge')).toBe(initialBadge);

    const addBtn = root.querySelector('[aria-label="新开标签页"]')!;
    addBtn.click();
    await flush();

    expect(draft.value).toBe('');
    const badges = root.querySelectorAll('.t3c-tab-badge');
    expect(badges).toHaveLength(2);
    expect(badges[0]!.tagName).toBe('DIV');
    expect(badges[0]!.hasClass('is-expanded')).toBe(false);
    const inactiveSelect = badges[0]!.querySelector('.t3c-tab-badge-select')!;
    expect(inactiveSelect.textContent).toBe('新会话 1');
    expect(inactiveSelect.getAttribute('aria-label')).toContain('切换到：');
    expect(inactiveSelect.textContent).not.toBe('1');
    expect(badges[0]!.querySelector('.t3c-tab-badge-close')).not.toBeNull();
    expect(badges[1]!.hasClass('is-expanded')).toBe(true);
    // Select & close are sibling buttons, never nested inside one another
    const closeBtn = badges[1]!.querySelector('.t3c-tab-badge-close')!;
    expect(closeBtn.tagName).toBe('BUTTON');
    expect(badges[1]!.querySelector('.t3c-tab-badge-select')!.contains(closeBtn)).toBe(false);

    draft.value = 'Tab 2 draft';
    draft.dispatchEvent(new FakeEvent('input'));

    closeBtn.click();
    await flush();
    expect(root.querySelectorAll('.t3c-tab-badge')).toHaveLength(1);
    expect(draft.value).toBe('Tab 1 draft');
    expect(root.querySelector('.t3c-banner')?.hidden).toBe(true);

    // Re-add Tab 2, test switching back preserves Tab 1 draft then closing Tab 2 leaves Tab 1 intact
    addBtn.click();
    await flush();
    draft.value = 'Tab 2 new';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelectorAll('.t3c-tab-badge')[0]!.querySelector('.t3c-tab-badge-select')!.click();
    expect(draft.value).toBe('Tab 1 draft');
    root.querySelectorAll('.t3c-tab-badge')[1]!.querySelector('.t3c-tab-badge-select')!.click();
    root.querySelectorAll('.t3c-tab-badge').find(b => b.hasClass('is-expanded'))!.querySelector('.t3c-tab-badge-close')!.click();
    await flush();
    expect(root.querySelectorAll('.t3c-tab-badge')).toHaveLength(1);
    expect(draft.value).toBe('Tab 1 draft');

    await view.onClose();
  });

  it('keeps one usable tab when concurrent close confirmations both succeed', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'first';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('[aria-label="新开标签页"]')!.click();
    await flush();
    draft.value = 'second';
    draft.dispatchEvent(new FakeEvent('input'));
    confirmMocks.confirmWithModal.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
    const state = view as unknown as { tabs: { id: string }[]; closeTab: (id: string) => Promise<void> };
    await Promise.all(state.tabs.map(tab => state.closeTab(tab.id)));
    expect(state.tabs).toHaveLength(1);
    expect(root.querySelectorAll('.t3c-tab-badge')).toHaveLength(1);
    expect(draft.value).toBe('second');
    await view.onClose();
  });

  it('does not silently discard an unsent draft when closing a tab', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);

    const addBtn = root.querySelector('[aria-label="新开标签页"]')!;
    addBtn.click();
    await flush();

    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = '需要保留的草稿';
    draft.dispatchEvent(new FakeEvent('input'));
    confirmMocks.confirmWithModal.mockResolvedValueOnce(false);

    root.querySelectorAll('.t3c-tab-badge')[1]!.querySelector('.t3c-tab-badge-close')!.click();
    await flush();

    expect(confirmMocks.confirmWithModal).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      title: '关闭未发送标签',
    }));
    expect(root.querySelectorAll('.t3c-tab-badge')).toHaveLength(2);
    expect(draft.value).toBe('需要保留的草稿');

    await view.onClose();
  });

  it('renders 3-column Agent · Model · Effort popover with inert disabled buttons, Escape on document, thread lock + clone draft, usage, permissions, and connected action errors', async () => {
    const activeThread = makeThread({
      threadId: 'th-active',
      title: 'Existing',
      providerInstanceId: 'codex',
      model: 'gpt-5.4',
      runtimeMode: 'approval-required',
    });
    rpcMocks.listThreads.mockResolvedValue([activeThread]);
    rpcMocks.readThread.mockResolvedValue({
      thread: activeThread,
      messages: [{ role: 'user', text: 'Hi' }, { role: 'assistant', text: 'Hello' }],
    });

    const { view, root, doc, app } = setupView();
    await view.onOpen();
    await waitReady(view);

    // DEFAULT_SETTINGS.includeNote is false, so clicking footer toggles it to true
    const noteFooter = root.querySelector('.t3c-note-footer')!;
    noteFooter.click();
    await flush();
    expect(noteFooter.getAttribute('aria-pressed')).toBe('true');

    // Open 3-column model popover on new tab
    const modelChip = root.querySelector('.t3c-model-chip')!;
    expect(modelChip.getAttribute('aria-expanded')).toBe('false');
    modelChip.click();
    expect(modelChip.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('.t3c-mp-agents')).not.toBeNull();

    // Browse Claude agent without selecting a Claude model -> effort col is inert AND buttons disabled
    const agentButtons = root.querySelectorAll('.t3c-mp-agent-btn');
    const claudeAgent = agentButtons.find(b => b.getAttribute('data-provider') === 'claudeAgent')!;
    expect(claudeAgent.getAttribute('aria-label')).toBe('Claude Agent');
    claudeAgent.click();
    const effortCol = root.querySelector('.t3c-mp-efforts')!;
    expect(effortCol.hasClass('is-inert')).toBe(true);
    expect(root.querySelectorAll('.t3c-mp-effort-row').every(b => b.disabled)).toBe(true);

    // Pick Claude model -> updates trigger chip, preserves focus inside popover (not body), clears inert
    root.querySelector('.t3c-mp-model-row')!.click();
    await flush();
    expect(modelChip.title).toContain('claudeAgent · claude-sonnet-4-6');
    expect(modelChip.textContent).not.toContain('claudeAgent ·');
    expect(root.querySelector('.t3c-mp-efforts')!.hasClass('is-inert')).toBe(false);
    expect(doc.activeElement).not.toBeNull();

    // Press Escape on document even if focus is outside root -> closes popover & restores focus to modelChip
    doc.activeElement = doc.body;
    doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(root.querySelector('.t3c-model-popover')?.hidden).toBe(true);
    expect(modelChip.getAttribute('aria-expanded')).toBe('false');
    expect(doc.activeElement).toBe(modelChip);

    // Open usage popover -> RPC-only empty-state message
    root.querySelector('.t3c-usage-chip')!.click();
    expect(root.querySelector('.t3c-usage-popover')?.textContent).toContain('尚未开始会话');

    // Open existing CLI thread -> permissions popover shows T3 Code link, connected action error surfaces on missing note
    await (view as unknown as { switchThread: (thread?: CliThread) => Promise<void> }).switchThread(activeThread);
    await flush();
    const mountedChildren = [...((view as unknown as { children: Array<{ unloaded: boolean }> }).children ?? [])];
    expect(mountedChildren.length).toBeGreaterThan(0);
    const msgRows = root.querySelectorAll('.t3c-msg');
    expect(msgRows[0]!.getAttribute('aria-label')).toBe('你的消息');
    expect(msgRows[1]!.getAttribute('aria-label')).toBeNull();

    (app.workspace as unknown as { getMostRecentLeaf: () => null }).getMostRecentLeaf = () => null;
    root.querySelector('[aria-label="插入整条回复到当前光标处"]')!.click();
    await flush();
    const banner = root.querySelector('.t3c-banner')!;
    expect(banner.hidden).toBe(false);
    expect(banner.getAttribute('data-tone')).toBe('error');
    expect(root.querySelector('.t3c-banner-text')?.textContent).toContain('请先打开要插入内容的 Markdown 笔记');

    const permChip = root.querySelector('.t3c-perm-chip')!;
    permChip.click();
    expect(root.querySelector('.t3c-perm-popover')?.textContent).toContain('T3 Code');

    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'Carry this draft over';
    draft.dispatchEvent(new FakeEvent('input'));

    modelChip.click();
    expect(root.querySelector('.t3c-mp-locked')).toBeNull();
    await (view as unknown as { switchThread: (thread?: CliThread, cloneDraft?: boolean) => Promise<void> }).switchThread(undefined, true);
    await flush();

    // Clones draft in same tab, clearing threadId and opening the 3-column selector (and disposing old row Component)
    expect(root.querySelectorAll('.t3c-tab-badge')).toHaveLength(1);
    expect(draft.value).toBe('Carry this draft over');
    expect(root.querySelector('.t3c-mp-agents')).not.toBeNull();
    expect(mountedChildren.every(c => c.unloaded)).toBe(true);

    // Switch back to thread then close view -> verifies onClose unloads active row Component too
    await (view as unknown as { switchThread: (thread?: CliThread) => Promise<void> }).switchThread(activeThread);
    await flush();
    const activeChildren = [...((view as unknown as { children: Array<{ unloaded: boolean }> }).children ?? [])];
    expect(activeChildren.length).toBeGreaterThan(0);
    await view.onClose();
    expect(activeChildren.every(c => c.unloaded)).toBe(true);
  });

  it('drives live RPC multi-Agent catalog, 240° gauge arc, streaming + Stop, inline approval card, Vault lock, and idempotent retry', async () => {
    const store = new T3Store();
    const providers: ProviderDescriptor[] = [
      {
        instanceId: 'codex',
        driver: 'codex',
        displayName: 'Codex',
        enabled: true,
        installed: true,
        status: 'ready',
        reportsContextWindow: true,
        supportedRuntimeModes: ['approval-required', 'full-access'],
        showInteractionModeToggle: true,
        quota: { status: 'unsupported', reason: 'unsupported', windows: [] },
        models: [{
          providerId: 'codex',
          slug: 'gpt-6-astra',
          name: 'GPT-6 Astra',
          isDefault: true,
          reasoningOption: {
            id: 'reasoningEffort',
            type: 'select',
            label: 'Reasoning',
            options: [{ id: 'high', label: 'High', isDefault: true }],
          },
          extraOptions: [],
        }],
      },
      {
        instanceId: 'claudeAgent',
        driver: 'claudeAgent',
        displayName: 'Claude',
        enabled: true,
        installed: true,
        status: 'ready',
        reportsContextWindow: true,
        supportedRuntimeModes: ['approval-required'],
        showInteractionModeToggle: true,
        quota: { status: 'unknown', windows: [] },
        models: [{
          providerId: 'claudeAgent',
          slug: 'claude-sonnet-4-6',
          name: 'Claude Sonnet',
          reasoningOption: {
            id: 'effort',
            type: 'select',
            label: 'Reasoning',
            options: [{ id: 'ultrathink', label: 'Max' }],
          },
          extraOptions: [{ id: 'fastMode', type: 'boolean', label: 'Fast Mode', currentValue: false }],
        }],
      },
    ];
    const rpcCaps: BackendCapabilities = {
      mode: 'rpc',
      supportsLiveCatalog: true,
      supportsProviderRefresh: true,
      supportsStreaming: true,
      supportsStop: true,
      supportsMidThreadModelSwitch: true,
      supportsRuntimeModeSwitch: true,
      supportsInteractionModeSwitch: true,
      supportsApprovals: true,
      supportsContextUsage: true,
      supportsQuotaUsage: true,
    };

    const thread = makeThread({ threadId: 'th-rpc', title: 'Live RPC Session', runtimeMode: 'approval-required', status: 'idle' });
    let threadListener: ((ev: BackendEvent) => void) | undefined;
    let dropFirstSend = true;
    const respondMock = vi.fn(async () => undefined);
    const stopMock = vi.fn(async () => undefined);
    const setModelMock = vi.fn(async () => undefined);
    const refreshProvidersMock = vi.fn(async () => providers);
    const hasMessageOnServerMock = vi.fn(async () => false);

    const fakeRpc = {
      mode: 'rpc',
      connect: vi.fn(async () => rpcCaps),
      disconnect: vi.fn(async () => undefined),
      getProviders: refreshProvidersMock,
      listThreads: vi.fn(async () => [thread]),
      openThread: vi.fn(async (_id: string, cb: (ev: BackendEvent) => void) => {
        threadListener = cb;
        const initial: ThreadDetail = {
          thread,
          messages: [{ id: 'm1', role: 'user', text: 'hi', streaming: false }],
          turnItems: [{ id: 'ti-1', type: 'command', title: 'rg', status: 'running' }],
          runtimeRequests: [],
          contextUsage: { status: 'available', usedTokens: 40_000, maxTokens: 100_000, percent: 40 },
          runIds: ['run-1'],
          lastSequence: 10,
          synchronized: true,
        };
        store.setThreadDetail('th-rpc', initial);
        cb({ type: 'thread.detail', detail: initial });
        return { unsubscribe: () => undefined };
      }),
      sendMessage: vi.fn(async () => {
        if (dropFirstSend) {
          dropFirstSend = false;
          throw new UncertainWriteError('发送过程中连接断开。');
        }
        return { threadId: 'th-rpc' };
      }),
      stopThread: stopMock,
      setModelSelection: setModelMock,
      setRuntimeMode: vi.fn(async () => undefined),
      setInteractionMode: vi.fn(async () => undefined),
      respondRuntimeRequest: respondMock,
      hasMessageOnServer: hasMessageOnServerMock,
      getConnectionIdentity,
      getPendingThreadIdForCommand: vi.fn(() => 'th-rpc'),
    } as unknown as RpcBackend;

    let seq = 0;
    const { view, root } = setupView(
      { },
      p => new T3BackendManager({
        getSettings: () => p.settings,
        store,
        rpcBackend: fakeRpc,
        randomId: () => `id-${++seq}`,
      }),
    );

    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
    await flush();

    // 240° SVG gauge displays 40% & popover honestly displays unsupported quota
    expect(root.querySelector('.t3c-usage-pct')).toBeNull();
    expect(root.querySelector('.t3c-usage-chip')?.getAttribute('title')).toContain('40%');
    expect(root.querySelector('.t3c-usage-arc')?.getAttribute('data-percent')).toBe('40');
    root.querySelector('.t3c-usage-chip')!.click();
    expect(root.querySelector('.t3c-usage-popover')?.textContent).not.toContain('暂不支持额度查询');

    // Runtime mode switches remain enabled in the bound Vault
    root.querySelector('.t3c-perm-chip')!.click();
    const permButtons = root.querySelector('.t3c-perm-popover')!.querySelectorAll('button');
    expect(permButtons.find(b => b.textContent.includes('完全访问'))?.disabled).toBe(false);

    // Mid-thread model switching & provider refresh works live
    root.querySelector('.t3c-model-chip')!.click();
    root.querySelector('.t3c-mp-refresh')!.click();
    await flush();
    expect(refreshProvidersMock).toHaveBeenCalledWith(true);

    const claudeBtn = root.querySelectorAll('.t3c-mp-agent-btn').find(b => b.getAttribute('data-provider') === 'claudeAgent')!;
    claudeBtn.click();
    root.querySelector('.t3c-mp-model-row')!.click();
    await flush();
    expect(setModelMock).toHaveBeenCalledWith('th-rpc', expect.any(String), expect.objectContaining({
      instanceId: 'claudeAgent',
      model: 'claude-sonnet-4-6',
    }));

    // Streaming + Stop button + inline approval card (without feedback box when supportsFeedback is false)
    const streamingDetail: ThreadDetail = {
      thread: { ...thread, status: 'waiting', pendingRequestCount: 1 },
      messages: [
        { id: 'm1', role: 'user', text: 'hi', streaming: false },
        { id: 'm2', role: 'assistant', text: 'Streaming reply…', streaming: true },
      ],
      turnItems: [{ id: 'ti-1', type: 'command', title: 'npm test', status: 'running' }],
      runtimeRequests: [{ id: 'req-1', threadId: 'th-rpc', kind: 'command', status: 'pending', command: 'echo ok', supportsFeedback: false }],
      contextUsage: { status: 'available', usedTokens: 40_000, maxTokens: 100_000, percent: 40 },
      activeRunId: 'run-live',
      runIds: ['run-live'],
      lastSequence: 11,
      synchronized: true,
    };
    store.setThreadDetail('th-rpc', streamingDetail);
    threadListener?.({ type: 'thread.detail', detail: streamingDetail });
    await flush();

    const stopBtn = root.querySelector('.t3c-stop-btn')!;
    expect(stopBtn.hidden).toBe(false);
    stopBtn.click();
    await flush();
    expect(stopMock).toHaveBeenCalledWith('th-rpc', expect.any(String), 'run-live');

    expect(root.querySelector('.t3c-turn-pill')?.textContent).toContain('npm test');
    expect(root.querySelector('.t3c-approval-card')).not.toBeNull();
    expect(root.querySelector('.t3c-approval-feedback')).toBeNull();
    const declineBtn = root.querySelector('.t3c-approval-actions')!.querySelectorAll('button').find(b => b.textContent === '拒绝')!;
    declineBtn.click();
    await flush();
    expect(respondMock).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'req-1', decision: 'decline' }));

    // Clear active run so send is enabled, then trigger UncertainWriteError -> keeps draft & retries idempotently
    const idleDetail: ThreadDetail = { ...streamingDetail, thread: { ...thread, status: 'idle', pendingRequestCount: 0 }, runtimeRequests: [], activeRunId: undefined };
    store.setThreadDetail('th-rpc', idleDetail);
    threadListener?.({ type: 'thread.detail', detail: idleDetail });
    await flush();

    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'Critical prompt';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => root.querySelector('.t3c-banner')?.hidden === false);
    expect(draft.value).toBe('Critical prompt');

    root.querySelector('.t3c-banner-actions')!.querySelector('button')!.click();
    await waitUntil(() => draft.value === '');
    expect(hasMessageOnServerMock).toHaveBeenCalled();

    await view.onClose();
  });

  it('subscribes & awaits sync before new-thread dispatch, keeps bodyEl & scrollTop across streaming completion, preserves filter focus, and isolates two leaves', async () => {
    const store = new T3Store();
    const order: string[] = [];
    let activeListener: ((ev: BackendEvent) => void) | undefined;
    const rpcCaps: BackendCapabilities = {
      mode: 'rpc',
      supportsLiveCatalog: true,
      supportsProviderRefresh: true,
      supportsStreaming: true,
      supportsStop: true,
      supportsMidThreadModelSwitch: true,
      supportsRuntimeModeSwitch: true,
      supportsInteractionModeSwitch: true,
      supportsApprovals: true,
      supportsContextUsage: true,
      supportsQuotaUsage: true,
    };
    const providerOne: ProviderDescriptor[] = [{
      instanceId: 'codex',
      driver: 'codex',
      displayName: 'Codex',
      enabled: true,
      installed: true,
      status: 'ready',
      reportsContextWindow: true,
      supportedRuntimeModes: ['approval-required'],
      showInteractionModeToggle: true,
      quota: { status: 'unsupported', windows: [] },
      models: [{ providerId: 'codex', slug: 'gpt-6-astra', name: 'GPT-6 Astra', extraOptions: [] }],
    }];

    const fakeRpc = {
      mode: 'rpc',
      connect: vi.fn(async () => rpcCaps),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => providerOne),
      listThreads: vi.fn(async () => []),
      openThread: vi.fn(async (tid: string, cb: (ev: BackendEvent) => void) => {
        activeListener = cb;
        order.push(`openThread:${tid}`);
        const snap: ThreadDetail = {
          thread: makeThread({ threadId: tid, status: 'idle', runtimeMode: 'approval-required' }),
          messages: [],
          turnItems: [],
          runtimeRequests: [],
          contextUsage: { status: 'unknown' },
          runIds: [],
          lastSequence: 1,
          synchronized: false,
        };
        store.setThreadDetail(tid, snap);
        cb({ type: 'thread.detail', detail: snap });
        queueMicrotask(() => {
          order.push(`synchronized:${tid}`);
          const synced: ThreadDetail = { ...snap, synchronized: true, lastSequence: 2 };
          store.setThreadDetail(tid, synced);
          cb({ type: 'thread.detail', detail: synced });
        });
        return { unsubscribe: () => undefined };
      }),
      sendMessage: vi.fn(async input => {
        order.push('thread.create:th-stream-new');
        await input.onThreadReady?.('th-stream-new');
        order.push('message.dispatch:th-stream-new');
        return { threadId: 'th-stream-new', sequence: 3 };
      }),
      getPendingThreadIdForCommand: vi.fn(() => undefined),
    } as unknown as RpcBackend;

    const { view, root, doc } = setupView(
      { },
      p => new T3BackendManager({ getSettings: () => p.settings, store, rpcBackend: fakeRpc }),
    );
    await view.onOpen();
    await waitReady(view);

    // Filter focus & caret survive provider catalog updates from store
    root.querySelector('.t3c-model-chip')!.click();
    const filterInput = root.querySelector('.t3c-mp-filter')!;
    filterInput.focus();
    filterInput.value = 'astra';
    filterInput.setSelectionRange(2, 5);
    filterInput.dispatchEvent(new FakeEvent('input'));
    store.setProviders([{ ...providerOne[0]! }]);
    const rebuiltFilter = root.querySelector('.t3c-mp-filter')!;
    expect(doc.activeElement).toBe(rebuiltFilter);
    expect(rebuiltFilter.selectionStart).toBe(2);
    expect(rebuiltFilter.selectionEnd).toBe(5);
    doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));

    // New-thread send awaits onThreadReady -> openThread -> synchronized BEFORE message.dispatch
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'Stream before dispatch';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => order.includes('message.dispatch:th-stream-new'));
    expect(order).toEqual([
      'thread.create:th-stream-new',
      'openThread:th-stream-new',
      'synchronized:th-stream-new',
      'message.dispatch:th-stream-new',
    ]);

    // Streaming delta builds markdown row; scrolled-up position stays anchored; completion keeps same bodyEl & adds actions
    const msgsEl = root.querySelector('.t3c-messages')!;
    msgsEl.scrollHeight = 800;
    msgsEl.clientHeight = 200;
    msgsEl.scrollTop = 100; // Scrolled up (800 - 100 - 200 = 500 >= 60)

    const deltaDetail: ThreadDetail = {
      thread: makeThread({ threadId: 'th-stream-new', status: 'running', runtimeMode: 'approval-required' }),
      messages: [
        { id: 'u1', role: 'user', text: 'Stream before dispatch', streaming: false },
        { id: 'a1', role: 'assistant', text: 'First chunk...', streaming: true },
      ],
      turnItems: [],
      runtimeRequests: [],
      contextUsage: { status: 'unknown' },
      activeRunId: 'run-1',
      runIds: ['run-1'],
      lastSequence: 4,
      synchronized: true,
    };
    store.setThreadDetail('th-stream-new', deltaDetail);
    activeListener?.({ type: 'thread.detail', detail: deltaDetail });
    await flush();

    const bodyBeforeDone = root.querySelectorAll('.t3c-msg')[1]!.querySelector('.t3c-markdown')!;
    expect(bodyBeforeDone).not.toBeNull();
    expect(msgsEl.scrollTop).toBe(100);

    const doneDetail: ThreadDetail = {
      ...deltaDetail,
      thread: makeThread({ threadId: 'th-stream-new', status: 'completed', runtimeMode: 'approval-required' }),
      messages: [
        { id: 'u1', role: 'user', text: 'Stream before dispatch', streaming: false },
        { id: 'a1', role: 'assistant', text: 'First chunk... final text.', streaming: false },
      ],
      activeRunId: undefined,
      lastSequence: 5,
    };
    store.setThreadDetail('th-stream-new', doneDetail);
    activeListener?.({ type: 'thread.detail', detail: doneDetail });
    await flush();

    const bodyAfterDone = root.querySelectorAll('.t3c-msg')[1]!.querySelector('.t3c-markdown')!;
    expect(bodyAfterDone).toBe(bodyBeforeDone);
    expect(root.querySelectorAll('.t3c-msg')[1]!.querySelector('.t3c-msg-actions')).not.toBeNull();
    expect(msgsEl.scrollTop).toBe(100);

    // M5: uncertain dispatch banner is scoped only to originating tab and clears pendingDispatches when closed
    const mgrInternal = (view as unknown as {
      tabs: Array<{ id: string; uncertainCommandId?: string }>;
      activeTab: { id: string; uncertainCommandId?: string };
      activateTab: (id: string) => void;
      closeTab: (id: string) => void;
    });
    const addTabBtn = root.querySelector('[aria-label="新开标签页"]')!;
    addTabBtn.click();
    await flush();
    expect(mgrInternal.tabs).toHaveLength(2);
    const tab1 = mgrInternal.tabs[0]!;
    const tab2 = mgrInternal.tabs[1]!;
    tab1.uncertainCommandId = 'cmd-uncertain-tab1';
    store.upsertPendingDispatch({
      commandId: 'cmd-uncertain-tab1',
      messageId: 'msg-uncertain-tab1',
      threadId: 'th-stream-new',
      createdNewThread: false,
      projectId: 'proj-1',
      text: 'retry me',
      status: 'uncertain',
      createdAt: 1,
    });
    await flush();
    // Tab 2 is active and has no uncertain dispatch -> banner must stay hidden
    expect(mgrInternal.activeTab.id).toBe(tab2.id);
    expect(root.querySelector('.t3c-banner')!.hidden).toBe(true);
    // Closing Tab 1 cleans pendingDispatches from store
    mgrInternal.closeTab(tab1.id);
    await flush();
    expect(store.getSnapshot().pendingDispatches.has('cmd-uncertain-tab1')).toBe(false);

    // Open a second isolated view instance sharing same plugin -> closing both disposes both cleanly
    const second = setupView({ });
    rpcMocks.listThreads.mockResolvedValue([]);
    await second.view.onOpen();
    await waitReady(second.view);
    await Promise.all([view.onClose(), second.view.onClose()]);
  });

  it('does not leak default model A when sending on restored or server-updated historical threads (#18)', async () => {
    const store = new T3Store();
    const sentInputs: Array<Record<string, unknown>> = [];
    const setModelMock = vi.fn(async () => undefined);
    let threadListener: ((ev: BackendEvent) => void) | undefined;
    const rpcCaps: BackendCapabilities = {
      mode: 'rpc',
      supportsLiveCatalog: true,
      supportsProviderRefresh: false,
      supportsStreaming: true,
      supportsStop: true,
      supportsMidThreadModelSwitch: true,
      supportsRuntimeModeSwitch: true,
      supportsInteractionModeSwitch: true,
      supportsApprovals: true,
      supportsContextUsage: true,
      supportsQuotaUsage: true,
    };
    const providers: ProviderDescriptor[] = [
      {
        instanceId: 'codex',
        driver: 'codex',
        displayName: 'Codex',
        enabled: true,
        installed: true,
        status: 'ready',
        reportsContextWindow: true,
        supportedRuntimeModes: ['approval-required'],
        showInteractionModeToggle: true,
        quota: { status: 'unsupported', windows: [] },
        models: [{ providerId: 'codex', slug: 'gpt-default-a', name: 'Model A', extraOptions: [] }],
      },
      {
        instanceId: 'claudeAgent',
        driver: 'claudeAgent',
        displayName: 'Claude',
        enabled: true,
        installed: true,
        status: 'ready',
        reportsContextWindow: true,
        supportedRuntimeModes: ['approval-required'],
        showInteractionModeToggle: true,
        quota: { status: 'unsupported', windows: [] },
        models: [{ providerId: 'claudeAgent', slug: 'claude-sonnet-b', name: 'Model B', extraOptions: [] }],
      },
      {
        instanceId: 'antigravity',
        driver: 'antigravity',
        displayName: 'Antigravity',
        enabled: true,
        installed: true,
        status: 'ready',
        reportsContextWindow: true,
        supportedRuntimeModes: ['approval-required'],
        showInteractionModeToggle: true,
        quota: { status: 'unsupported', windows: [] },
        models: [
          { providerId: 'antigravity', slug: 'gemini-c', name: 'Model C', extraOptions: [] },
          { providerId: 'antigravity', slug: 'gemini-d', name: 'Model D', extraOptions: [] },
        ],
      },
    ];
    const histThread = makeThread({
      threadId: 'th-hist-b',
      title: 'Historical B',
      providerInstanceId: 'claudeAgent',
      model: 'claude-sonnet-b',
      runtimeMode: 'approval-required',
      status: 'idle',
    });

    const fakeRpc = {
      mode: 'rpc',
      connect: vi.fn(async () => rpcCaps),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => providers),
      listThreads: vi.fn(async () => [histThread]),
      openThread: vi.fn(async (id: string, cb: (ev: BackendEvent) => void) => {
        threadListener = cb;
        const det: ThreadDetail = {
          thread: histThread,
          messages: [{ id: 'm0', role: 'user', text: 'earlier', streaming: false }],
          turnItems: [],
          runtimeRequests: [],
          contextUsage: { status: 'unknown' },
          runIds: [],
          lastSequence: 1,
          synchronized: true,
        };
        store.setThreadDetail(id, det);
        cb({ type: 'thread.detail', detail: det });
        return { unsubscribe: () => undefined };
      }),
      sendMessage: vi.fn(async (input: Record<string, unknown>) => {
        sentInputs.push(input);
        return { threadId: String(input.threadId ?? 'th-hist-b'), sequence: 2 };
      }),
      setModelSelection: setModelMock,
      getPendingThreadIdForCommand: vi.fn(() => undefined),
    } as unknown as RpcBackend;

    const { view, root } = setupView(
      {
        provider: 'codex',
        model: 'gpt-default-a',
        modelPresets: 'codex | gpt-default-a | reasoningEffort=high',
      },
      p => new T3BackendManager({ getSettings: () => p.settings, store, rpcBackend: fakeRpc }),
    );
    await view.onOpen();
    await waitReady(view);

    // Open new tab (initialized to default model A) and restore historical thread B from history
    root.querySelector('[aria-label="新开标签页"]')!.click();
    await flush();
    expect(root.querySelector('.t3c-model-chip')?.querySelector('.t3c-chip-primary')?.textContent).toBe('gpt-default-a');
    expect(root.querySelector('.t3c-model-chip')?.title).toContain('codex · gpt-default-a');

    root.querySelector('[aria-label="会话历史"]')!.click();
    await flush();
    const histRow = root.querySelector('.t3c-history-list')!.querySelector('.t3c-session-row')!;
    histRow.click();
    await flush();
    expect(root.querySelector('.t3c-model-chip')?.querySelector('.t3c-chip-primary')?.textContent).toBe('claude-sonnet-b');
    expect(root.querySelector('.t3c-model-chip')?.title).toContain('claudeAgent · claude-sonnet-b');

    // Follow-up without touching model menu must NOT carry default model A
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'Follow up on B';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => sentInputs.length === 1);
    expect(sentInputs[0]?.modelSelection).toBeUndefined();

    // Server updates thread model to C -> UI shows C and follow-up does NOT carry A or B
    const threadC = makeThread({
      ...histThread,
      providerInstanceId: 'antigravity',
      model: 'gemini-c',
    });
    store.setThreads([threadC]);
    threadListener?.({
      type: 'thread.detail',
      detail: {
        ...store.getSnapshot().activeThreadDetails.get('th-hist-b')!,
        thread: threadC,
        lastSequence: 3,
      },
    });
    await flush();
    expect(root.querySelector('.t3c-model-chip')?.querySelector('.t3c-chip-primary')?.textContent).toBe('gemini-c');
    expect(root.querySelector('.t3c-model-chip')?.title).toContain('antigravity · gemini-c');

    draft.value = 'Follow up on C';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => sentInputs.length === 2);
    expect(sentInputs[1]?.modelSelection).toBeUndefined();

    // Explicitly switch model in sidebar to D -> setModelSelection & UI & subsequent send match D
    root.querySelector('.t3c-model-chip')!.click();
    const agBtn = root.querySelectorAll('.t3c-mp-agent-btn').find(b => b.getAttribute('data-provider') === 'antigravity')!;
    agBtn.click();
    const modelDBtn = root.querySelectorAll('.t3c-mp-model-row').find(r => r.textContent.includes('gemini-d'))!;
    modelDBtn.click();
    await flush();
    expect(setModelMock).toHaveBeenCalledWith('th-hist-b', expect.any(String), {
      instanceId: 'antigravity',
      model: 'gemini-d',
    });
    expect(root.querySelector('.t3c-model-chip')?.querySelector('.t3c-chip-primary')?.textContent).toBe('gemini-d');
    expect(root.querySelector('.t3c-model-chip')?.title).toContain('antigravity · gemini-d');

    draft.value = 'Follow up on D';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => sentInputs.length === 3);
    expect(sentInputs[2]?.modelSelection).toEqual({ instanceId: 'antigravity', model: 'gemini-d' });
    // M1: store commit before server thread.detail confirmation must NOT revert explicit switch D back to C
    expect(root.querySelector('.t3c-model-chip')?.querySelector('.t3c-chip-primary')?.textContent).toBe('gemini-d');
    expect(root.querySelector('.t3c-model-chip')?.title).toContain('antigravity · gemini-d');
    store.setProviders([...providers]);
    await flush();
    expect(root.querySelector('.t3c-model-chip')?.querySelector('.t3c-chip-primary')?.textContent).toBe('gemini-d');
    expect(root.querySelector('.t3c-model-chip')?.title).toContain('antigravity · gemini-d');

    await view.onClose();
  });

  it('preserves newly edited draft across both deduplicated and replayed uncertain dispatch retries (#17)', async () => {
    const store = new T3Store();
    const rpcCaps: BackendCapabilities = {
      mode: 'rpc',
      supportsLiveCatalog: true,
      supportsProviderRefresh: false,
      supportsStreaming: true,
      supportsStop: true,
      supportsMidThreadModelSwitch: true,
      supportsRuntimeModeSwitch: true,
      supportsInteractionModeSwitch: true,
      supportsApprovals: true,
      supportsContextUsage: true,
      supportsQuotaUsage: true,
    };
    const thread = makeThread({ threadId: 'th-draft', title: 'Draft Safe', runtimeMode: 'approval-required', status: 'idle' });
    const dispatched: Array<{ commandId: string; messageId: string; text: string }> = [];
    let dropNextSend = true;
    let inspectResult: 'committed' | 'thread-only' = 'committed';

    const fakeRpc = {
      mode: 'rpc',
      connect: vi.fn(async () => rpcCaps),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => [thread]),
      openThread: vi.fn(async (id: string, cb: (ev: BackendEvent) => void) => {
        const det: ThreadDetail = {
          thread,
          messages: [],
          turnItems: [],
          runtimeRequests: [],
          contextUsage: { status: 'unknown' },
          runIds: [],
          lastSequence: 1,
          synchronized: true,
        };
        store.setThreadDetail(id, det);
        cb({ type: 'thread.detail', detail: det });
        return { unsubscribe: () => undefined };
      }),
      sendMessage: vi.fn(async (input: { commandId: string; messageId: string; text: string; threadId?: string }) => {
        dispatched.push({ commandId: input.commandId, messageId: input.messageId, text: input.text });
        if (dropNextSend) {
          dropNextSend = false;
          throw new UncertainWriteError('dropped mid-flight');
        }
        return { threadId: input.threadId ?? 'th-draft', sequence: 2 };
      }),
      inspectPendingWrite: vi.fn(async () => inspectResult),
      getConnectionIdentity,
      hasMessageOnServer: vi.fn(async () => inspectResult === 'committed'),
      getPendingThreadIdForCommand: vi.fn(() => 'th-draft'),
    } as unknown as RpcBackend;

    let idSeq = 0;
    const { view, root } = setupView(
      { },
      p => new T3BackendManager({
        getSettings: () => p.settings,
        store,
        rpcBackend: fakeRpc,
        randomId: () => `id-${++idSeq}`,
      }),
    );

    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
    await flush();

    // Path 1: server already committed -> deduplicated, newer draft B must survive
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = '消息 A';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => root.querySelector('.t3c-banner')?.hidden === false);
    expect(dispatched).toHaveLength(1);
    const firstCmd = dispatched[0]!;

    draft.value = '待发送草稿 B';
    draft.dispatchEvent(new FakeEvent('input'));
    expect(root.querySelector('.t3c-send-btn')!.disabled).toBe(true);
    await (view as unknown as { send(): Promise<void> }).send();
    expect(dispatched).toHaveLength(1);
    store.setConnection('disconnected', undefined, 'offline');
    root.querySelector('.t3c-banner-actions')!.querySelector('button')!.click();
    await waitUntil(() => root.querySelector('.t3c-banner')?.hidden === true);
    expect(fakeRpc.connect).toHaveBeenCalledTimes(2);
    expect(fakeRpc.inspectPendingWrite).toHaveBeenCalledOnce();
    expect(dispatched).toHaveLength(1); // deduplicated, not resent
    expect(draft.value).toBe('待发送草稿 B');

    // Path 2: not committed on server -> replayed with exact commandId/messageId, newer draft C must survive
    dropNextSend = true;
    inspectResult = 'thread-only';
    draft.value = '消息 B';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => root.querySelector('.t3c-banner')?.hidden === false);
    expect(dispatched).toHaveLength(2);
    const secondCmd = dispatched[1]!;
    expect(secondCmd.commandId).not.toBe(firstCmd.commandId);

    draft.value = '待发送草稿 C';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-banner-actions')!.querySelector('button')!.click();
    await waitUntil(() => root.querySelector('.t3c-banner')?.hidden === true);
    expect(dispatched).toHaveLength(3);
    expect(dispatched[2]).toEqual(secondCmd);
    expect(draft.value).toBe('待发送草稿 C');

    // Path 3: when draft is NOT edited after uncertain error, retry success clears original draft
    dropNextSend = true;
    inspectResult = 'committed';
    draft.value = '未改动原稿';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => root.querySelector('.t3c-banner')?.hidden === false);
    root.querySelector('.t3c-banner-actions')!.querySelector('button')!.click();
    await waitUntil(() => root.querySelector('.t3c-banner')?.hidden === true);
    expect(draft.value).toBe('');
    expect((view as unknown as { activeTab: { uncertainAnchoredRefs?: unknown } }).activeTab.uncertainAnchoredRefs).toBeUndefined();

    await view.onClose();
  });

  it('retains explicit @ attachment of active note when includeNote only injects a selection (#26)', async () => {
    const capturedTexts: string[] = [];
    rpcMocks.listThreads.mockResolvedValue([]);
    const { view, root, app, defaultRpc } = setupView({ includeNote: true });
    (defaultRpc.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(async (input: { text: string }) => {
      capturedTexts.push(input.text);
      return { threadId: 'th-ctx', runId: 'run-ctx' };
    });
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    const noteFile = activeView.file! as unknown as { path: string; name: string; basename: string };
    let currentSelection = '第一段：选中上下文';
    activeView.editor.getValue = () => '第一段：选中上下文\n\n第二段：完整正文补充';
    activeView.editor.getSelection = () => currentSelection;
    (app.vault as unknown as { getMarkdownFiles: () => unknown[] }).getMarkdownFiles = () => [noteFile];
    const cachedReadSpy = vi.fn(async () => '第一段：选中上下文\n\n第二段：完整正文补充');
    (app.vault as unknown as { cachedRead: typeof cachedReadSpy }).cachedRead = cachedReadSpy;

    await view.onOpen();
    await waitReady(view);

    // Trigger @ note attachment picker for the same active note (inline popover, Enter to attach)
    const draft = root.querySelector('.t3c-textarea')!;
    const attachActiveNote = () => {
      draft.value = '';
      draft.selectionStart = 0;
      draft.selectionEnd = 0;
      draft.dispatchEvent(new FakeEvent('keydown', { key: '@' }));
      draft.value = '@';
      draft.selectionStart = 1;
      draft.selectionEnd = 1;
      draft.dispatchEvent(new FakeEvent('input'));
      expect(root.querySelector('.t3c-mention-popover')?.hidden).toBe(false);
      draft.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    };
    attachActiveNote();
    expect(root.querySelector('.t3c-context-tray')?.hidden).toBe(false);
    expect(root.querySelectorAll('.t3c-context-chip')).toHaveLength(1);
    expect(draft.value).toBe('');

    // Case 1: with selection -> selection plus an explicit path without full text
    rpcMocks.readThread.mockResolvedValue({
      thread: makeThread({ threadId: 'th-ctx', status: 'completed', runtimeMode: 'approval-required' }),
      messages: [{ role: 'user', text: '结合上下文回答' }, { role: 'assistant', text: 'done' }],
    });
    draft.value = '结合上下文回答';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => capturedTexts.length === 1);
    expect(capturedTexts[0]).not.toContain('完整正文补充');
    const firstPayload = parseContextEnvelope(capturedTexts[0]!);
    expect(firstPayload.prompt).toBe('结合上下文回答');
    expect(firstPayload.items).toEqual([
      expect.objectContaining({ kind: 'selection', path: '00-Inbox/note.md', chars: 9 }),
      expect.objectContaining({ kind: 'note', path: '00-Inbox/note.md' }),
    ]);

    // Case 2: without selection -> avoids duplicate <attached-note> when content is identical
    await waitUntil(() => !(view as unknown as { activeTab: { busy: boolean } }).activeTab.busy);

    currentSelection = '';
    attachActiveNote();
    // Active note is already included by path: no duplicate explicit chip is created.
    expect(root.querySelectorAll('.t3c-context-chip')).toHaveLength(0);
    draft.value = '整篇提问';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => capturedTexts.length === 2);
    const secondPayload = parseContextEnvelope(capturedTexts[1]!);
    expect(secondPayload.prompt).toBe('整篇提问');
    expect(secondPayload.items).toHaveLength(1);
    expect(secondPayload.items[0]).toEqual(expect.objectContaining({ kind: 'note', path: '00-Inbox/note.md' }));

    await view.onClose();
  });

  it('clears explicit heading and block references after the turn is dispatched', async () => {
    rpcMocks.listThreads.mockResolvedValue([]);
    const { view, root, app, defaultRpc } = setupView();
    const capturedTexts: string[] = [];
    const file = { path: 'Notes/Reference.md', name: 'Reference.md', basename: 'Reference', extension: 'md', stat: { mtime: 1, size: 10 } };
    (app.vault as unknown as { getMarkdownFiles: () => unknown[] }).getMarkdownFiles = () => [file];
    (app.vault as unknown as { getAbstractFileByPath: (path: string) => unknown }).getAbstractFileByPath = path =>
      path === file.path ? file : null;
    (app as unknown as { metadataCache: { getFileCache: (target: unknown) => unknown } }).metadataCache = {
      getFileCache: () => ({
        headings: [{ heading: 'Method', level: 1, position: { start: { offset: 0 }, end: { offset: 8 } } }],
      }),
    };
    (defaultRpc.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(async (input: { text: string }) => {
      capturedTexts.push(input.text);
      return { threadId: 'th-ref' };
    });

    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as {
      activeTab: { anchoredRefs: Array<{ path: string; kind: 'section' | 'block'; anchor: string }> };
      send: () => Promise<void>;
    };
    state.activeTab.anchoredRefs = [{ path: file.path, kind: 'section', anchor: 'Method' }];
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = '解释这个章节';
    draft.dispatchEvent(new FakeEvent('input'));
    await state.send();

    const payload = parseContextEnvelope(capturedTexts[0]!);
    expect(payload.items[0]).toMatchObject({
      kind: 'section',
      path: file.path,
      chars: 0,
    });
    expect(state.activeTab.anchoredRefs).toEqual([]);
    await view.onClose();
  });


  it('does not dispatch a stale draft when the composer changes during Context Pack construction', async () => {
    const { view, root, defaultRpc } = setupView();
    await view.onOpen();
    await waitReady(view);

    let release!: () => void;
    vi.spyOn(view as unknown as { rebuildContextPack: () => Promise<unknown> }, 'rebuildContextPack')
      .mockImplementation(() => new Promise(resolve => {
        release = () => resolve({
          prompt: 'first prompt',
          mode: 'explicit',
          scope: {},
          budget: 8000,
          estimatedTokens: 0,
          items: [],
          truncatedCount: 0,
          omittedCount: 0,
          unavailableCount: 0,
        });
      }));

    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'first prompt';
    draft.dispatchEvent(new FakeEvent('input'));
    const sending = (view as unknown as { send: () => Promise<void> }).send();
    draft.value = 'second prompt';
    draft.dispatchEvent(new FakeEvent('input'));
    release();
    await sending;

    expect(defaultRpc.sendMessage).not.toHaveBeenCalled();
    expect(draft.value).toBe('second prompt');
    await view.onClose();
  });

  it('does not dispatch a Context Pack after a source is removed during vault path resolution', async () => {
    const { view, root, defaultRpc } = setupView();
    await view.onOpen();
    await waitReady(view);

    const file = { path: 'Notes/Removed-after-build.md', name: 'Removed-after-build.md', basename: 'Removed-after-build', extension: 'md' };
    const state = view as unknown as {
      activeTab: {
        notes: unknown[];
        contextPack?: unknown;
        busy: boolean;
        runStartedAt?: number;
      };
      send: () => Promise<void>;
      rebuildContextPack: () => Promise<unknown>;
      removeContextItem: (item: unknown) => void;
      resolveVaultPath: () => Promise<string>;
    };
    state.activeTab.notes = [file];
    const item = {
      ref: { kind: 'attachment', path: file.path },
      content: '',
      retrievalReason: ['explicit-attachment', 'path-only'],
      relations: [],
      trust: 'vault',
      chars: 0,
      originalChars: 0,
      estimatedTokens: 0,
      truncated: false,
      omitted: false,
      unavailable: false,
      status: 'included',
    };
    const pack = {
      prompt: '发送前移除引用',
      mode: 'explicit',
      scope: {},
      budget: 8000,
      estimatedTokens: 0,
      items: [item],
      truncatedCount: 0,
      omittedCount: 0,
      unavailableCount: 0,
    };
    state.activeTab.contextPack = pack;
    vi.spyOn(state, 'rebuildContextPack').mockResolvedValue(pack);

    let release!: () => void;
    vi.spyOn(state, 'resolveVaultPath').mockImplementation(() => new Promise(resolve => {
      release = () => resolve('E:\\Vault');
    }));
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = '发送前移除引用';
    draft.dispatchEvent(new FakeEvent('input'));

    const sending = state.send();
    await waitUntil(() => Boolean(release));
    state.removeContextItem(item);
    release();
    await sending;

    expect(defaultRpc.sendMessage).not.toHaveBeenCalled();
    expect(state.activeTab.notes).toEqual([]);
    expect(state.activeTab.busy).toBe(false);
    expect(state.activeTab.runStartedAt).toBeUndefined();
    expect(root.querySelector('.t3c-send-btn')!.disabled).toBe(false);
    expect(draft.value).toBe('发送前移除引用');
    await view.onClose();
  });

  it('keeps a valid send alive during an identical scheduled inspector rebuild', async () => {
    const { view, root, defaultRpc } = setupView({ includeNote: true });
    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as {
      send(): Promise<void>;
      rebuildContextPack(): Promise<unknown>;
      resolveVaultPath(): Promise<string>;
    };
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'same context';
    draft.dispatchEvent(new FakeEvent('input'));
    vi.spyOn(state, 'resolveVaultPath').mockImplementationOnce(async () => {
      await state.rebuildContextPack();
      return vaultDir;
    });
    await state.send();
    expect(defaultRpc.sendMessage).toHaveBeenCalledTimes(1);
    await view.onClose();
  });

  it('ignores composer and chat selection events while sending an unchanged editor selection', async () => {
    const { view, app, doc, root, defaultRpc } = setupView({ includeNote: true });
    const editor = (app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView).editor;
    editor.getSelection = () => 'same selection';
    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as { send(): Promise<void>; resolveVaultPath(): Promise<string> };
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'send once';
    draft.dispatchEvent(new FakeEvent('input'));
    vi.spyOn(state, 'resolveVaultPath').mockImplementationOnce(async () => {
      doc.dispatchEvent(new FakeEvent('selectionchange'));
      doc.dispatchEvent(new FakeEvent('selectionchange'));
      return vaultDir;
    });
    await state.send();
    expect(defaultRpc.sendMessage).toHaveBeenCalledOnce();
    expect(vi.mocked(defaultRpc.sendMessage).mock.calls[0]![0].text).toContain('same selection');
    await view.onClose();
  });

  it('ignores unrelated metadata in explicit mode and detects missing pinned metadata', async () => {
    const { view, app } = setupView();
    let changed!: (file: { path: string }) => void;
    Object.assign(app, { metadataCache: { on: (event: string, fn: typeof changed) => {
      if (event === 'changed') changed = fn;
      return {};
    } } });
    await view.onOpen();
    await waitReady(view);
    const tab = (view as unknown as { activeTab: {
      knowledgeBinding: { mode: string; notePath?: string };
      contextBuildSeq: number;
      includeCurrentNote: boolean;
    } }).activeTab;
    const rev = tab.contextBuildSeq;
    changed({ path: '00-Inbox/note.md' });
    expect(tab.contextBuildSeq).toBe(rev);
    tab.knowledgeBinding = { mode: 'pinned', notePath: 'Missing.md' };
    tab.includeCurrentNote = true;
    changed({ path: 'Missing.md' });
    expect(tab.contextBuildSeq).toBe(rev + 1);
    await view.onClose();
  });

  it('blocks a changed editor selection before the debounced refresh runs', async () => {
    const { view, app, doc, root, defaultRpc } = setupView({ includeNote: true });
    const editor = (app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView).editor;
    let selected = 'previous selection';
    editor.getSelection = () => selected;
    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as { send(): Promise<void>; resolveVaultPath(): Promise<string> };
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'explain selection';
    draft.dispatchEvent(new FakeEvent('input'));
    vi.spyOn(state, 'resolveVaultPath').mockImplementationOnce(async () => {
      selected = 'current selection';
      doc.dispatchEvent(new FakeEvent('selectionchange'));
      return vaultDir;
    });
    await state.send();
    expect(defaultRpc.sendMessage).not.toHaveBeenCalled();
    expect(draft.value).toBe('explain selection');
    await state.send();
    expect(vi.mocked(defaultRpc.sendMessage).mock.calls[0]?.[0].text).toContain('current selection');
    await view.onClose();
  });

  it('cancels an obsolete Context Pack while the created thread is subscribing', async () => {
    const { view, root, defaultRpc } = setupView({ includeNote: true });
    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as {
      send(): Promise<void>;
      attachThreadStream(): Promise<void>;
      activeTab: { threadId?: string; busy: boolean };
    };
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'explain this note';
    draft.dispatchEvent(new FakeEvent('input'));
    vi.spyOn(state, 'attachThreadStream').mockImplementationOnce(async () => {
      root.querySelector('.t3c-note-footer')!.click();
    });
    const dispatched: string[] = [];
    vi.mocked(defaultRpc.sendMessage).mockImplementationOnce(async input => {
      await input.onThreadReady?.('newly-created');
      dispatched.push(input.text);
      return { threadId: 'newly-created' };
    });
    await state.send();
    expect(dispatched).toEqual([]);
    expect(state.activeTab.threadId).toBe('newly-created');
    expect(state.activeTab.busy).toBe(false);
    expect(draft.value).toBe('explain this note');
    await view.onClose();
  });

  it('invalidates an in-flight build immediately when a referenced file is deleted', async () => {
    const { view, root, app, defaultRpc } = setupView();
    const file = { path: 'Before.md', name: 'Before.md', extension: 'md' };
    let onDelete!: (file: { path: string }) => void;
    (app.vault as unknown as { on: (name: string, cb: typeof onDelete) => unknown }).on = (name, cb) => {
      if (name === 'delete') onDelete = cb;
      return {};
    };
    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as {
      activeTab: { notes: unknown[] };
      collectContextSources(): Promise<unknown[]>;
      send(): Promise<void>;
    };
    state.activeTab.notes = [file];
    root.querySelector('.t3c-textarea')!.value = 'before delete';
    vi.spyOn(state, 'collectContextSources').mockImplementationOnce(async () => {
      onDelete(file);
      return [{ ref: { kind: 'attachment', path: file.path }, content: '', retrievalReason: ['path-only'] }];
    });
    await state.send();
    expect(defaultRpc.sendMessage).not.toHaveBeenCalled();
    await view.onClose();
  });

  it('invalidates an in-flight Context Pack when an attachment chip is removed', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);

    const file = { path: 'Notes/Stale.md', name: 'Stale.md', basename: 'Stale', extension: 'md', stat: { mtime: 1, size: 10 } };
    const state = view as unknown as {
      activeTab: { notes: unknown[]; contextPack?: unknown };
      collectContextSources: () => Promise<unknown[]>;
      rebuildContextPack: () => Promise<unknown>;
      renderAttachments: () => void;
    };
    state.activeTab.notes = [file];
    state.activeTab.contextPack = {
      prompt: '', mode: 'explicit', scope: {}, budget: 8000, estimatedTokens: 0,
      items: [{ ref: { kind: 'attachment', path: file.path }, content: '', retrievalReason: ['explicit-attachment'], relations: [], trust: 'vault', chars: 0, originalChars: 0, estimatedTokens: 0, truncated: false, omitted: false, unavailable: false, status: 'included' }],
      truncatedCount: 0, omittedCount: 0, unavailableCount: 0,
    };
    state.renderAttachments();

    let release!: () => void;
    vi.spyOn(state, 'collectContextSources').mockImplementation(() => new Promise(resolve => {
      release = () => resolve([{
        ref: { kind: 'attachment', path: file.path },
        content: 'stale content',
        retrievalReason: ['explicit-attachment'],
        relations: [],
        trust: 'vault',
      }]);
    }));

    const building = state.rebuildContextPack();
    root.querySelector('.t3c-context-chip')!.click();
    release();

    expect(await building).toBeUndefined();
    expect(state.activeTab.notes).toEqual([]);
    await view.onClose();
  });

  it('refreshes visible Related context after a Vault note is modified', async () => {
    rpcMocks.listThreads.mockResolvedValue([]);
    const { view, app } = setupView({ includeNote: true });
    const modifyListeners = new Set<(file: { path: string; extension: string }) => void>();
    (app.vault as unknown as {
      on: (event: string, callback: (file: { path: string; extension: string }) => void) => unknown;
    }).on = vi.fn((event, callback) => {
      if (event === 'modify') modifyListeners.add(callback);
      return {};
    });

    await view.onOpen();
    await waitReady(view);

    const state = view as unknown as {
      activeTab: { contextMode: string; includeCurrentNote: boolean; contextDirty: boolean };
    };
    state.activeTab.contextMode = 'related';
    state.activeTab.includeCurrentNote = true;
    const refresh = vi.spyOn(view as unknown as { scheduleContextRefresh: () => void }, 'scheduleContextRefresh');

    for (const listener of modifyListeners) listener({ path: 'Related/changed.md', extension: 'md' });

    expect(refresh).toHaveBeenCalledOnce();
    expect(state.activeTab.contextDirty).toBe(true);
    await view.onClose();
  });

  it('refreshes Related context when a related note metadata cache entry changes', async () => {
    const { view, app } = setupView({ includeNote: true });
    const changedListeners = new Set<(file: { path: string }) => void>();
    (app as unknown as {
      metadataCache: {
        on: (event: string, callback: (file: { path: string }) => void) => unknown;
      };
    }).metadataCache = {
      on: vi.fn((event, callback) => {
        if (event === 'changed') changedListeners.add(callback);
        return {};
      }),
    };

    await view.onOpen();
    await waitReady(view);

    const state = view as unknown as {
      activeTab: { contextMode: string; includeCurrentNote: boolean; contextDirty: boolean };
    };
    state.activeTab.contextMode = 'related';
    state.activeTab.includeCurrentNote = true;
    state.activeTab.contextDirty = false;
    const refresh = vi.spyOn(view as unknown as { scheduleContextRefresh: () => void }, 'scheduleContextRefresh');

    for (const listener of changedListeners) listener({ path: 'Related/metadata-only.md' });

    expect(refresh).toHaveBeenCalledOnce();
    expect(state.activeTab.contextDirty).toBe(true);
    await view.onClose();
  });

  it('refreshes explicit context after a Vault note is deleted or renamed', async () => {
    rpcMocks.listThreads.mockResolvedValue([]);
    const { view, app } = setupView({ includeNote: false });
    const listeners = new Map<string, Set<(...args: Array<{ path: string; extension?: string } | string>) => void>>();
    (app.vault as unknown as {
      on: (event: string, callback: (...args: Array<{ path: string; extension?: string } | string>) => void) => unknown;
    }).on = vi.fn((event, callback) => {
      const set = listeners.get(event) ?? new Set();
      set.add(callback);
      listeners.set(event, set);
      return {};
    });

    await view.onOpen();
    await waitReady(view);

    const state = view as unknown as {
      activeTab: {
        notes: Array<{ path: string }>;
        contextDirty: boolean;
      };
    };
    state.activeTab.notes = [{ path: 'Notes/removed.md' }];
    state.activeTab.contextDirty = false;
    const refresh = vi.spyOn(view as unknown as { scheduleContextRefresh: () => void }, 'scheduleContextRefresh');

    for (const callback of listeners.get('delete') ?? []) callback({ path: 'Notes/removed.md', extension: 'md' });
    for (const callback of listeners.get('rename') ?? []) callback(
      { path: 'Notes/new.md', extension: 'md' },
      'Notes/removed.md',
    );

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(state.activeTab.contextDirty).toBe(true);
    await view.onClose();
  });

  it('refreshes a follow binding when the current note project metadata changes', async () => {
    const { view, app } = setupView();
    const file = (app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView).file!;
    let projectId = 'project-old';
    let metadataChanged!: (changedFile: { path: string }) => void;
    (app as unknown as { metadataCache: {
      getFileCache: () => { frontmatter: { project: string } };
      on: (event: string, callback: (changedFile: { path: string }) => void) => unknown;
    } }).metadataCache = {
      getFileCache: () => ({ frontmatter: { project: projectId } }),
      on: (event, callback) => {
        if (event === 'changed') metadataChanged = callback;
        return {};
      },
    };
    await view.onOpen();
    await waitReady(view);

    const state = view as unknown as {
      activeTab: {
        knowledgeBinding: { mode: string; notePath?: string; projectId?: string; projectEntryPath?: string };
        contextDirty: boolean;
      };
    };
    state.activeTab.knowledgeBinding = {
      mode: 'follow',
      notePath: file.path,
      projectId: 'project-old',
      projectEntryPath: file.path,
    };
    state.activeTab.contextDirty = false;
    const refresh = vi.spyOn(view as unknown as { scheduleContextRefresh: () => void }, 'scheduleContextRefresh');
    refresh.mockClear();

    projectId = 'project-new';
    metadataChanged(file);

    expect(state.activeTab.knowledgeBinding).toMatchObject({
      mode: 'follow',
      notePath: file.path,
      projectId: 'project-new',
      projectEntryPath: file.path,
    });
    expect(state.activeTab.contextDirty).toBe(true);
    expect(refresh).toHaveBeenCalledOnce();
    await view.onClose();
  });

  it('bumps the context build sequence when restoring a saved knowledge binding', async () => {
    const { view } = setupView();
    await view.onOpen();
    await waitReady(view);

    const state = view as unknown as {
      plugin: { getKnowledgeSessions: () => unknown[] };
      activeTab: {
        knowledgeBinding: { mode: string };
        contextDirty: boolean;
        contextBuildSeq: number;
      };
      restoreKnowledgeBindingForThread: (tab: unknown, thread: CliThread) => void;
      scheduleContextRefresh: () => void;
    };
    state.plugin.getKnowledgeSessions = () => [{
      threadId: 'th-restore-binding',
      bindingMode: 'pinned',
      notePath: 'Notes/Research.md',
      taskTitle: '恢复研究会话',
    }];
    state.activeTab.knowledgeBinding = { mode: 'none' };
    state.activeTab.contextDirty = false;
    const refresh = vi.spyOn(state, 'scheduleContextRefresh');
    const before = state.activeTab.contextBuildSeq;

    state.restoreKnowledgeBindingForThread(state.activeTab, makeThread({ threadId: 'th-restore-binding' }));

    expect(state.activeTab.knowledgeBinding).toMatchObject({ mode: 'pinned', notePath: 'Notes/Research.md' });
    expect(state.activeTab.contextDirty).toBe(true);
    expect(state.activeTab.contextBuildSeq).toBe(before + 1);
    expect(refresh).toHaveBeenCalledOnce();
    await view.onClose();
  });

  it('does not send the local Vault absolute path inside the Context Pack envelope', async () => {
    const capturedTexts: string[] = [];
    rpcMocks.listThreads.mockResolvedValue([]);
    const { view, root, app, defaultRpc } = setupView({ includeNote: true });
    const activeFile = (app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView).file!;
    (app.vault as unknown as { getMarkdownFiles: () => unknown[] }).getMarkdownFiles = () => [activeFile];
    (app.vault as unknown as { cachedRead: (target: unknown) => Promise<string> }).cachedRead = async () => '# Hello\nBody';
    const vaultDir = (app.vault.adapter as unknown as { getBasePath: () => string }).getBasePath();
    (defaultRpc.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(async (input: { text: string }) => {
      capturedTexts.push(input.text);
      return { threadId: 'th-scope' };
    });

    await view.onOpen();
    await waitReady(view);
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = '检查上下文范围';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => capturedTexts.length === 1);

    expect(capturedTexts[0]).not.toContain(vaultDir);
    await view.onClose();
  });

  it('preserves leading, trailing, and newline whitespace in the dispatched prompt', async () => {
    const capturedTexts: string[] = [];
    rpcMocks.listThreads.mockResolvedValue([]);
    const { view, root, app, defaultRpc } = setupView({ includeNote: true });
    const activeFile = (app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView).file!;
    (app.vault as unknown as { getMarkdownFiles: () => unknown[] }).getMarkdownFiles = () => [activeFile];
    (app.vault as unknown as { cachedRead: (target: unknown) => Promise<string> }).cachedRead = async () => '# Hello\nBody';
    (defaultRpc.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(async (input: { text: string }) => {
      capturedTexts.push(input.text);
      return { threadId: 'th-whitespace' };
    });

    await view.onOpen();
    await waitReady(view);
    const prompt = '  保留精确空白  \n';
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = prompt;
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => capturedTexts.length === 1);

    expect(parseContextEnvelope(capturedTexts[0]!).prompt).toBe(prompt);
    await view.onClose();
  });

  it('displays recoverable banner and retries single thread subscription without breaking WS connection (#24)', async () => {
    const store = new T3Store();
    const rpcCaps: BackendCapabilities = {
      mode: 'rpc',
      supportsLiveCatalog: true,
      supportsProviderRefresh: false,
      supportsStreaming: true,
      supportsStop: true,
      supportsMidThreadModelSwitch: true,
      supportsRuntimeModeSwitch: true,
      supportsInteractionModeSwitch: true,
      supportsApprovals: true,
      supportsContextUsage: true,
      supportsQuotaUsage: true,
    };
    const thread = makeThread({ threadId: 'th-sub-err', title: 'Sub Rejected', status: 'idle' });
    let shouldRejectSub = true;
    const connectSpy = vi.fn(async () => rpcCaps);
    const openThreadSpy = vi.fn(async (id: string, cb: (ev: BackendEvent) => void) => {
      if (shouldRejectSub) {
        queueMicrotask(() => cb({ type: 'error', message: '会话订阅被服务端拒绝。' }));
        return { unsubscribe: () => undefined };
      }
      const det: ThreadDetail = {
        thread,
        messages: [{ id: 'm-ok', role: 'assistant', text: '订阅恢复成功', streaming: false }],
        turnItems: [],
        runtimeRequests: [],
        contextUsage: { status: 'unknown' },
        runIds: [],
        lastSequence: 10,
        synchronized: true,
      };
      store.setThreadDetail(id, det);
      cb({ type: 'thread.detail', detail: det });
      return { unsubscribe: () => undefined };
    });

    const fakeRpc = {
      mode: 'rpc',
      connect: connectSpy,
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => [thread]),
      openThread: openThreadSpy,
      getPendingThreadIdForCommand: vi.fn(() => undefined),
    } as unknown as RpcBackend;

    const { view, root } = setupView(
      { },
      p => new T3BackendManager({ getSettings: () => p.settings, store, rpcBackend: fakeRpc }),
    );
    await view.onOpen();
    await waitReady(view);
    expect(connectSpy).toHaveBeenCalledTimes(1);

    await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
    await waitUntil(() => root.querySelector('.t3c-banner')?.hidden === false);

    const banner = root.querySelector('.t3c-banner')!;
    expect(banner.getAttribute('data-tone')).toBe('error');
    expect(root.querySelector('.t3c-banner-text')?.textContent).toContain('会话订阅被服务端拒绝');
    const retryBtn = root.querySelector('.t3c-banner-actions')!.querySelector('button')!;
    expect(retryBtn.hidden).toBe(false);

    // Switching to another tab stays healthy without leaking thread error across tabs
    root.querySelector('[aria-label="新开标签页"]')!.click();
    await flush();
    expect(root.querySelector('.t3c-banner')?.hidden).toBe(true);

    // Switch back and click Retry -> re-subscribes thread without full reconnect and loads messages
    root.querySelector('.t3c-tab-badge-select')!.click();
    await flush();
    shouldRejectSub = false;
    retryBtn.click();
    await waitUntil(() => root.querySelector('.t3c-banner')?.hidden === true);
    expect(openThreadSpy).toHaveBeenCalledTimes(2);
    expect(connectSpy).toHaveBeenCalledTimes(1);
    expect(root.querySelectorAll('.t3c-msg')).toHaveLength(1);

    await view.onClose();
  });

  it('surfaces reconnecting banner immediately on WS drop and clears it when reconnected (#9)', async () => {
    const store = new T3Store();
    const rpcCaps: BackendCapabilities = {
      mode: 'rpc',
      supportsLiveCatalog: true,
      supportsProviderRefresh: false,
      supportsStreaming: true,
      supportsStop: true,
      supportsMidThreadModelSwitch: true,
      supportsRuntimeModeSwitch: true,
      supportsInteractionModeSwitch: true,
      supportsApprovals: true,
      supportsContextUsage: true,
      supportsQuotaUsage: true,
    };
    const fakeRpc = {
      mode: 'rpc',
      connect: vi.fn(async () => rpcCaps),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      openThread: vi.fn(async () => ({ unsubscribe: () => undefined })),
      getPendingThreadIdForCommand: vi.fn(() => undefined),
    } as unknown as RpcBackend;

    const { view, root } = setupView(
      { },
      p => new T3BackendManager({ getSettings: () => p.settings, store, rpcBackend: fakeRpc }),
    );
    await view.onOpen();
    await waitReady(view);

    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'Ready draft';
    draft.dispatchEvent(new FakeEvent('input'));
    const sendBtn = root.querySelector('.t3c-send-btn')!;
    expect(sendBtn.disabled).toBe(false);

    // Simulate WS unexpected close -> store moves to reconnecting
    store.setConnection('reconnecting', rpcCaps, '连接中断，正在重连...');
    await flush();

    const banner = root.querySelector('.t3c-banner')!;
    expect(banner.hidden).toBe(false);
    expect(banner.getAttribute('data-tone')).toBe('warning');
    expect(root.querySelector('.t3c-banner-text')?.textContent).toContain('连接中断，正在重连');
    expect(sendBtn.disabled).toBe(true);

    // Simulate successful WS reconnect -> store returns to connected-rpc
    store.setConnection('connected-rpc', rpcCaps);
    await flush();

    expect(banner.hidden).toBe(true);
    expect(sendBtn.disabled).toBe(false);

    await view.onClose();
  });

  it('clears uncertainCommandId when retryFromBanner fails deterministically and store removes dispatch (L3)', async () => {
    const store = new T3Store();
    const rpcCaps: BackendCapabilities = {
      mode: 'rpc',
      supportsLiveCatalog: true,
      supportsProviderRefresh: false,
      supportsStreaming: true,
      supportsStop: true,
      supportsMidThreadModelSwitch: true,
      supportsRuntimeModeSwitch: true,
      supportsInteractionModeSwitch: true,
      supportsApprovals: true,
      supportsContextUsage: true,
      supportsQuotaUsage: true,
    };
    const thread = makeThread({ threadId: 'th-l3', title: 'L3', runtimeMode: 'approval-required', status: 'idle' });
    let failMode: 'uncertain' | 'deterministic' = 'uncertain';
    const fakeRpc = {
      mode: 'rpc',
      connect: vi.fn(async () => rpcCaps),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => [thread]),
      openThread: vi.fn(async (id: string, cb: (ev: BackendEvent) => void) => {
        const det: ThreadDetail = {
          thread,
          messages: [],
          turnItems: [],
          runtimeRequests: [],
          contextUsage: { status: 'unknown' },
          runIds: [],
          lastSequence: 1,
          synchronized: true,
        };
        store.setThreadDetail(id, det);
        cb({ type: 'thread.detail', detail: det });
        return { unsubscribe: () => undefined };
      }),
      sendMessage: vi.fn(async () => {
        if (failMode === 'uncertain') {
          failMode = 'deterministic';
          throw new UncertainWriteError('dropped');
        }
        throw new Error('Invalid workspace root');
      }),
      inspectPendingWrite: vi.fn(async () => 'thread-only' as const),
      getConnectionIdentity,
      getPendingThreadIdForCommand: vi.fn(() => 'th-l3'),
    } as unknown as RpcBackend;

    const { view, root } = setupView(
      { },
      p => new T3BackendManager({ getSettings: () => p.settings, store, rpcBackend: fakeRpc }),
    );
    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
    await flush();

    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = 'Trigger L3';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => root.querySelector('.t3c-banner')?.hidden === false);

    // Retry fails deterministically -> banner shows error without uncertain retry loop
    root.querySelector('.t3c-banner-actions')!.querySelector('button')!.click();
    await waitUntil(() => root.querySelector('.t3c-banner-text')?.textContent?.includes('Invalid workspace root') ?? false);
    expect((view as unknown as { activeTab: { uncertainCommandId?: string } }).activeTab.uncertainCommandId).toBeUndefined();

    await view.onClose();
  });

  it('keeps Composer controls and status banner aligned across sending, uncertain, verifying, and busy states', async () => {
    const thread = makeThread({ threadId: 'ux006-thread', title: 'UX-006' });
    const h = createRpcHarness({ threads: [thread], detail: {
      thread,
      messages: [],
      turnItems: [],
      runtimeRequests: [],
      contextUsage: { status: 'unknown' },
      runIds: [],
      lastSequence: 1,
      synchronized: true,
    } });
    await h.view.onOpen();
    await waitReady(h.view);
    await (h.view as unknown as { switchThread: (thread?: CliThread) => Promise<void> }).switchThread(thread);
    await flush();
    const state = h.view as unknown as {
      activeTab: { submitting: boolean; busy: boolean; checking: boolean; uncertainCommandId?: string };
      refreshControls: () => void;
    };
    const draft = h.root.querySelector('.t3c-textarea')!;
    draft.value = 'pending draft';
    draft.dispatchEvent(new FakeEvent('input'));
    const send = h.root.querySelector('.t3c-send-btn')!;
    const stop = h.root.querySelector('.t3c-stop-btn')!;
    const banner = h.root.querySelector('.t3c-banner')!;
    const bannerText = h.root.querySelector('.t3c-banner-text')!;
    const retry = h.root.querySelector('.t3c-banner-actions')!.querySelector('button')!;

    state.activeTab.submitting = true;
    state.activeTab.busy = true;
    state.activeTab.checking = false;
    state.activeTab.uncertainCommandId = undefined;
    state.refreshControls();
    expect(send.disabled).toBe(true);
    expect(send.title).toContain('正在发送消息');
    expect(send.getAttribute('aria-label')).toContain('正在发送消息');
    expect(send.getAttribute('aria-busy')).toBe('true');
    expect(draft.readOnly).toBe(true);
    expect(banner.hidden).toBe(true);

    state.activeTab.submitting = false;
    state.activeTab.busy = false;
    state.activeTab.uncertainCommandId = 'ux006-command';
    state.refreshControls();
    expect(send.title).toContain('待核对');
    expect(send.getAttribute('aria-label')).toContain('待核对');
    expect(bannerText.textContent).toContain('待确认');
    expect(retry.hidden).toBe(false);
    expect(retry.disabled).toBe(false);

    state.activeTab.checking = true;
    state.refreshControls();
    expect(bannerText.textContent).toContain('正在核对');
    expect(retry.hidden).toBe(true);
    expect(retry.disabled).toBe(true);

    state.activeTab.checking = false;
    state.activeTab.uncertainCommandId = undefined;
    state.activeTab.busy = true;
    state.refreshControls();
    expect(stop.hidden).toBe(false);
    expect(stop.getAttribute('aria-label')).toContain('正在运行');
    expect(stop.getAttribute('aria-busy')).toBe('true');
    expect(banner.hidden).toBe(true);
    await h.view.onClose();
  });

  it('exposes note reference toggle state and accessible name to assistive tech (#30)', async () => {
    rpcMocks.listThreads.mockResolvedValue([]);
    const { view, root, doc } = setupView({ includeNote: false });
    await view.onOpen();
    await waitReady(view);

    const footer = root.querySelector('.t3c-note-footer')!;
    expect(footer.getAttribute('aria-pressed')).toBe('false');
    expect(footer.getAttribute('aria-label')).toBe('当前笔记 note.md，点击恢复自动引用');
    footer.focus();
    expect(doc.activeElement).toBe(footer);

    footer.click();
    await flush();
    expect(footer.getAttribute('aria-pressed')).toBe('true');
    expect(footer.getAttribute('aria-label')).toBe('当前笔记 note.md，点击暂停自动引用');

    footer.click();
    await flush();
    expect(footer.getAttribute('aria-pressed')).toBe('false');
    await view.onClose();
  });

  it('disables new-session actions with a perceptible reason while offline and restores them once connected (#29)', async () => {
    rpcMocks.listThreads.mockRejectedValueOnce(new Error('T3 RPC 不可用'));
    const { view, root } = setupView();
    await view.onOpen();
    await waitUntil(() => {
      const state = view as unknown as { ready: boolean; activeTab: { checking: boolean } };
      return !state.ready && !state.activeTab.checking;
    });

    const newBtn = root.querySelector('.t3c-new-session-btn')!;
    const wideNewBtn = root.querySelector('.t3c-wide-new-session-btn')!;
    expect(newBtn.disabled).toBe(true);
    expect(wideNewBtn.disabled).toBe(true);
    expect(newBtn.title).toContain('未连接');
    expect(newBtn.getAttribute('aria-label')).toContain('未连接');

    root.querySelector('.t3c-banner-actions')!.querySelector('button')!.click();
    await waitReady(view);
    expect(newBtn.disabled).toBe(false);
    expect(wideNewBtn.disabled).toBe(false);
    expect(newBtn.title).toBe('当前标签新建会话');
    expect(newBtn.getAttribute('aria-label')).toBe('当前标签新建会话');
    await view.onClose();
  });

  it('preserves unsent draft and @ attachments when switching threads and offers returning to the parked draft (#28)', async () => {
    const threadA = makeThread({ threadId: 'th-a', title: '会话 A' });
    const threadB = makeThread({ threadId: 'th-b', title: '会话 B' });
    rpcMocks.listThreads.mockResolvedValue([threadA, threadB]);
    rpcMocks.readThread.mockImplementation(async args => {
      const id = String(args.at(-1));
      const thread = id === 'th-b' ? threadB : threadA;
      return { thread, messages: [{ role: 'user', text: '问' }, { role: 'assistant', text: '答 ' + id }] };
    });

    const { view, root, app, saveSessionSnapshot } = setupView();
    const noteFile = { path: 'ref.md', name: 'ref.md', basename: 'ref' } as never;
    (app.vault as unknown as { getMarkdownFiles: () => unknown[] }).getMarkdownFiles = () => [noteFile];
    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as { tabs: Array<{ threadId?: string; checking: boolean }>; activeTab: { threadId?: string; checking: boolean } };

    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = '未发送草稿';
    draft.dispatchEvent(new FakeEvent('input'));
    draft.selectionStart = 0;
    draft.selectionEnd = 0;
    draft.dispatchEvent(new FakeEvent('keydown', { key: '@' }));
    draft.value = '@未发送草稿';
    draft.selectionStart = 1;
    draft.selectionEnd = 1;
    draft.dispatchEvent(new FakeEvent('input'));
    expect(root.querySelector('.t3c-mention-popover')?.hidden).toBe(false);
    draft.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    expect(draft.value).toBe('未发送草稿');
    expect(root.querySelectorAll('.t3c-context-chip')).toHaveLength(1);
    await new Promise(resolve => setTimeout(resolve, 420));
    expect(saveSessionSnapshot).toHaveBeenCalled();
    expect((saveSessionSnapshot.mock.calls.at(-1)?.[1] as { tabs: Array<{ notePaths: string[] }> }).tabs[0]!.notePaths).toEqual(['ref.md']);

    root.querySelector('[aria-label="会话历史"]')!.click();
    await waitUntil(() => root.querySelector('.t3c-history-popover')!.querySelectorAll('.t3c-session-row').length >= 2);
    const historyRowB = root.querySelector('.t3c-history-popover')!.querySelectorAll('.t3c-session-row').find(r => r.textContent.includes('会话 B'))!;
    historyRowB.click();
    await waitUntil(() => state.activeTab.threadId === 'th-b' && !state.activeTab.checking);

    expect(draft.value).toBe('');
    expect(root.querySelectorAll('.t3c-context-chip')).toHaveLength(0);
    const hint = root.querySelector('.t3c-draft-hint')!;
    expect(hint.hidden).toBe(false);
    expect(hint.textContent).toContain('已暂存来自「新会话」的草稿');
    expect(hint.textContent).toContain('5 字');
    expect(hint.textContent).toContain('1 个引用');

    hint.querySelector('.t3c-draft-return')!.click();
    await waitUntil(() => state.activeTab.threadId === undefined && !state.activeTab.checking);
    expect(draft.value).toBe('未发送草稿');
    expect(root.querySelectorAll('.t3c-context-chip')).toHaveLength(1);
    expect(root.querySelector('.t3c-draft-hint')!.hidden).toBe(true);

    // Wide sidebar path also stashes and restores drafts
    FakeResizeObserver.instances.at(-1)!.trigger(700);
    const wideRowB = root.querySelector('.t3c-wide-list')!.querySelectorAll('.t3c-session-row').find(r => r.textContent.includes('会话 B'))!;
    wideRowB.click();
    await waitUntil(() => state.activeTab.threadId === 'th-b' && !state.activeTab.checking);
    expect(draft.value).toBe('');
    expect(root.querySelector('.t3c-draft-hint')!.hidden).toBe(false);

    root.querySelector('.t3c-wide-new-session-btn')!.click();
    await waitUntil(() => state.activeTab.threadId === undefined && draft.value === '未发送草稿');
    expect(root.querySelectorAll('.t3c-context-chip')).toHaveLength(1);
    expect(root.querySelector('.t3c-draft-hint')!.hidden).toBe(true);
    await view.onClose();
  });

  it('restores tabs, active tab, drafts and note references after reload without auto-sending (#31)', async () => {
    const threadA = makeThread({ threadId: 'th-a', title: '会话 A' });
    rpcMocks.listThreads.mockResolvedValue([threadA]);
    rpcMocks.readThread.mockResolvedValue({
      thread: threadA,
      messages: [{ role: 'user', text: '问题' }, { role: 'assistant', text: '历史回复 th-a' }],
    });
    const projectKey = buildProjectStorageKey({ vaultPath: vaultDir });
    const snapshots = new Map<string, unknown>([[projectKey, {
      version: 1,
      key: projectKey,
      updatedAt: 100,
      activeIndex: 1,
      tabs: [
        { threadId: 'th-a', draft: '恢复草稿 A', notePaths: ['00-Inbox/note.md'] },
        { draft: '恢复草稿 B', notePaths: [] },
      ],
    }]]);
    const { view, root, app, saveSessionSnapshot, defaultRpc } = setupView({}, undefined, snapshots);
    const restoredNote = { path: '00-Inbox/note.md', name: 'note.md', basename: 'note' } as never;
    (app.vault as unknown as { getMarkdownFiles: () => unknown[] }).getMarkdownFiles = () => [restoredNote];

    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as {
      tabs: Array<{ id: string; threadId?: string; draft: string; notes: unknown[]; messages: Array<{ text: string }> }>;
      activeTabId: string;
    };
    const draft = root.querySelector('.t3c-textarea')!;

    expect(state.tabs).toHaveLength(2);
    expect(state.tabs[0]!.threadId).toBe('th-a');
    expect(state.activeTabId).toBe(state.tabs[1]!.id);
    expect(draft.value).toBe('恢复草稿 B');
    expect(root.querySelectorAll('.t3c-tab-badge')).toHaveLength(2);
    expect((defaultRpc.sendMessage as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();

    root.querySelectorAll('.t3c-tab-badge')[0]!.querySelector('.t3c-tab-badge-select')!.click();
    await flush();
    expect(draft.value).toBe('恢复草稿 A');
    expect(root.querySelectorAll('.t3c-context-chip')).toHaveLength(1);
    expect(root.textContent).toContain('历史回复 th-a');

    draft.value = '更新后的草稿 A';
    draft.dispatchEvent(new FakeEvent('input'));
    await view.onClose();

    expect(saveSessionSnapshot).toHaveBeenCalledWith(projectKey, expect.objectContaining({ key: projectKey }));
    const saved = snapshots.get(projectKey) as {
      activeIndex: number;
      tabs: Array<{ threadId?: string; draft: string; notePaths: string[] }>;
    };
    expect(saved.activeIndex).toBe(0);
    expect(saved.tabs).toHaveLength(2);
    expect(saved.tabs[0]).toMatchObject({ threadId: 'th-a', draft: '更新后的草稿 A', notePaths: ['00-Inbox/note.md'] });
    expect(saved.tabs[1]!.draft).toBe('恢复草稿 B');
    expect(JSON.stringify(saved)).not.toContain('# Hello');
    expect(JSON.stringify(saved)).not.toContain('secret');
  });

  it('keeps a deleted explicit note reference visible as unavailable after snapshot restore', async () => {
    rpcMocks.listThreads.mockResolvedValue([]);
    const projectKey = buildProjectStorageKey({ vaultPath: vaultDir });
    const snapshots = new Map<string, unknown>([[projectKey, {
      version: 1,
      key: projectKey,
      updatedAt: 100,
      activeIndex: 0,
      tabs: [{ draft: '检查失效引用', notePaths: ['Notes/Deleted.md'] }],
    }]]);
    const { view, app } = setupView({}, undefined, snapshots);
    (app.vault as unknown as { getMarkdownFiles: () => unknown[] }).getMarkdownFiles = () => [];

    await view.onOpen();
    await waitReady(view);

    const state = view as unknown as {
      activeTab: { notes: Array<{ path: string }> };
      rebuildContextPack: () => Promise<{
        items: Array<{ ref: { kind: string; path: string }; unavailable: boolean; status: string }>;
      }>;
    };
    expect(state.activeTab.notes.map(note => note.path)).toEqual(['Notes/Deleted.md']);
    const pack = await state.rebuildContextPack();
    expect(pack.items).toMatchObject([{
      ref: { kind: 'attachment', path: 'Notes/Deleted.md' },
      unavailable: true,
      status: 'unavailable',
    }]);
    await view.onClose();
  });

  it('recovers missing references when the Vault recreates their Markdown file', async () => {
    const key = buildProjectStorageKey({ vaultPath: vaultDir });
    const path = 'Notes/Reappeared.md';
    const snapshots = new Map([[key, {
      version: 1, key, tabs: [{ draft: 'try again', notePaths: [path],
        anchoredRefs: [{ path, kind: 'section', anchor: 'Intro' }] }],
    }]]);
    const { view, app } = setupView({}, undefined, snapshots);
    const file = { path, name: 'Reappeared.md', basename: 'Reappeared', extension: 'md' };
    const files: typeof file[] = [];
    const listeners: Array<(entry: typeof file) => void> = [];
    Object.assign(app.vault, {
      getMarkdownFiles: () => files,
      on: (type: string, listener: (entry: typeof file) => void) => {
        if (type === 'create') listeners.push(listener);
        return {};
      },
    });
    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as {
      activeTab: { contextPack: { unavailableCount: number } };
      rebuildContextPack(): Promise<unknown>;
    };
    await state.rebuildContextPack();
    expect(state.activeTab.contextPack.unavailableCount).toBe(2);
    files.push(file);
    for (const listener of listeners) listener(file);
    await vi.waitFor(() => expect(state.activeTab.contextPack.unavailableCount).toBe(0), { timeout: 500 });
    await view.onClose();
  });

  it('keeps a deleted section reference visible as unavailable after snapshot restore', async () => {
    rpcMocks.listThreads.mockResolvedValue([]);
    const projectKey = buildProjectStorageKey({ vaultPath: vaultDir });
    const snapshots = new Map<string, unknown>([[projectKey, {
      version: 1,
      key: projectKey,
      updatedAt: 100,
      activeIndex: 0,
      tabs: [{
        draft: '检查失效章节引用',
        notePaths: [],
        anchoredRefs: [{ path: 'Notes/Deleted.md', kind: 'section', anchor: 'Method' }],
      }],
    }]]);
    const { view, app } = setupView({}, undefined, snapshots);
    (app.vault as unknown as { getMarkdownFiles: () => unknown[] }).getMarkdownFiles = () => [];

    await view.onOpen();
    await waitReady(view);

    const state = view as unknown as {
      activeTab: { anchoredRefs: Array<{ path: string; kind: string; anchor: string }> };
      rebuildContextPack: () => Promise<{
        items: Array<{ ref: { kind: string; path: string; anchor?: string }; unavailable: boolean; status: string }>;
      }>;
    };
    expect(state.activeTab.anchoredRefs).toEqual([{
      path: 'Notes/Deleted.md', kind: 'section', anchor: 'Method',
    }]);
    const pack = await state.rebuildContextPack();
    expect(pack.items).toMatchObject([{
      ref: { kind: 'section', path: 'Notes/Deleted.md', anchor: 'Method' },
      unavailable: true,
      status: 'unavailable',
    }]);
    await view.onClose();
  });

  it('restores and saves Related-context exclusions with the session snapshot', async () => {
    rpcMocks.listThreads.mockResolvedValue([]);
    const projectKey = buildProjectStorageKey({ vaultPath: vaultDir });
    const snapshots = new Map<string, unknown>([[projectKey, {
      version: 1,
      key: projectKey,
      updatedAt: 100,
      activeIndex: 0,
      tabs: [{
        draft: 'Related context question',
        notePaths: [],
        includeCurrentNote: false,
        contextMode: 'related',
        excludedContextPaths: ['Related/blocked.md'],
      }],
    }]]);
    const { view, saveSessionSnapshot } = setupView({}, undefined, snapshots);

    await view.onOpen();
    await waitReady(view);

    const state = view as unknown as { activeTab: { excludedContextPaths: Set<string> } };
    expect(state.activeTab.excludedContextPaths.has('Related/blocked.md')).toBe(true);

    await view.onClose();
    const saved = snapshots.get(projectKey) as { tabs: Array<{ excludedContextPaths?: string[] }> };
    expect(saveSessionSnapshot).toHaveBeenCalled();
    expect(saved.tabs[0]!.excludedContextPaths).toEqual(['Related/blocked.md']);
  });

  it('recovers restored threads that no longer exist with a clear notice while keeping the draft (#31)', async () => {
    const threadA = makeThread({ threadId: 'th-a', title: '现存会话' });
    rpcMocks.listThreads.mockResolvedValue([threadA]);
    rpcMocks.readThread.mockImplementation(async args => ({
      thread: makeThread({ threadId: String(args.at(-1)), title: '现存会话' }),
      messages: [],
    }));
    const projectKey = buildProjectStorageKey({ vaultPath: vaultDir });
    const snapshots = new Map<string, unknown>([[projectKey, {
      version: 1,
      key: projectKey,
      updatedAt: 200,
      activeIndex: 0,
      tabs: [{ threadId: 'th-gone', draft: '孤儿草稿', notePaths: [] }],
    }]]);
    const { view, root, defaultRpc } = setupView({}, undefined, snapshots);
    await view.onOpen();
    await waitReady(view);

    const state = view as unknown as { tabs: Array<{ threadId?: string; restoreNotice?: string }> };
    const draft = root.querySelector('.t3c-textarea')!;
    const notice = root.querySelector('.t3c-restore-notice')!;
    expect(state.tabs[0]!.threadId).toBeUndefined();
    expect(draft.value).toBe('孤儿草稿');
    expect(notice.hidden).toBe(false);
    expect(notice.textContent).toContain('已不存在');
    expect(notice.textContent).toContain('已保留草稿');

    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => (defaultRpc.sendMessage as ReturnType<typeof vi.fn>).mock.calls.length === 1);
    await waitUntil(() => draft.value === '');
    expect(notice.hidden).toBe(true);
    expect(root.querySelector('.t3c-tab-badge')?.getAttribute('data-tab-origin')).toBe('existing');
    await view.onClose();
  });

  it('labels new, restored and existing session origins in tab badges', async () => {
    const restoredThread = makeThread({ threadId: 'th-restored', title: '恢复会话' });
    const existingThread = makeThread({ threadId: 'th-existing', title: '历史会话' });
    rpcMocks.listThreads.mockResolvedValue([restoredThread, existingThread]);
    rpcMocks.readThread.mockImplementation(async args => {
      const threadId = String(args.at(-1));
      const thread = threadId === existingThread.threadId ? existingThread : restoredThread;
      return { thread, messages: [] };
    });
    const projectKey = buildProjectStorageKey({ vaultPath: vaultDir });
    const snapshots = new Map<string, unknown>([[projectKey, {
      version: 1,
      key: projectKey,
      updatedAt: 300,
      activeIndex: 1,
      tabs: [
        { threadId: restoredThread.threadId, draft: '恢复草稿', notePaths: [] },
        { draft: '新会话草稿', notePaths: [] },
      ],
    }]]);
    const { view, root } = setupView({}, undefined, snapshots);

    await view.onOpen();
    await waitReady(view);

    const badges = root.querySelectorAll('.t3c-tab-badge');
    expect(badges).toHaveLength(2);
    expect(badges[0]!.getAttribute('data-tab-origin')).toBe('restored');
    expect(badges[1]!.getAttribute('data-tab-origin')).toBe('new');
    expect(badges[0]!.textContent).toContain('已恢复');
    expect(badges[1]!.textContent).toContain('新会话');

    badges[0]!.querySelector('.t3c-tab-badge-select')!.click();
    await flush();
    expect(root.querySelectorAll('.t3c-tab-badge')[0]!.querySelector('.t3c-tab-badge-select')
      ?.getAttribute('aria-label')).toContain('已恢复');

    root.querySelector('[aria-label="会话历史"]')!.click();
    await waitUntil(() => root.querySelector('.t3c-history-popover')!.querySelectorAll('.t3c-session-row').length >= 2);
    const historyRow = root.querySelector('.t3c-history-popover')!.querySelectorAll('.t3c-session-row')
      .find(row => row.textContent.includes('历史会话'))!;
    historyRow.click();
    await waitUntil(() => (view as unknown as { activeTab: { threadId?: string } }).activeTab.threadId === existingThread.threadId);
    expect(root.querySelectorAll('.t3c-tab-badge')[0]!.getAttribute('data-tab-origin')).toBe('existing');
    expect(root.querySelectorAll('.t3c-tab-badge')[0]!.textContent).toContain('会话');
    await view.onClose();
  });

  async function writingWorkspace() {
    const thread = makeThread({ threadId: 'writing', title: '定稿' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    rpcMocks.readThread.mockResolvedValue({ thread, messages: [
      { role: 'user', text: '整理' }, { role: 'assistant', text: '周会摘要' },
      { role: 'user', text: '继续' }, { role: 'assistant', text: '周会决议' },
      { role: 'user', text: '再看' }, { role: 'assistant', text: '项目范围' },
    ] });
    const h = setupView();
    const md = h.app.workspace.getMostRecentLeaf()!.view as MarkdownView;
    const write = vi.spyOn(md.editor, 'replaceRange');
    const focus = vi.fn();
    md.editor.focus = focus;
    md.getMode = () => 'source';
    await h.view.onOpen();
    await waitReady(h.view);
    await (h.view as unknown as { switchThread(t: CliThread): Promise<void> }).switchThread(thread);
    await waitUntil(() => h.root.querySelectorAll('.t3c-msg-actions').length === 3);
    const insert = () => h.root.querySelector('[aria-label="插入整条回复到当前光标处"]')!.click();
    const search = h.root.querySelector('.t3c-rp-search')!;
    return { ...h, md, write, insert, focus, search };
  }

  it.each([
    ['Properties', '---\nstatus: 草稿\n---\n正文', 1, 8],
    ['代码块', '正文\n~~~~yaml\ndate: 今天\n~~~\n原例', 4, 1],
    ['链接', '跟进 [[华东/春季计划|订单]]。', 0, 7],
    ['注释', '%% 暂不发布\n内部意见\n%%', 1, 2],
  ] as const)('R2 avoids inserting a reply into %s in either entry point', async (area, body, line, ch) => {
    const h = await writingWorkspace();
    h.md.editor.getValue = () => body;
    h.md.editor.getCursor = () => ({ line, ch });
    h.insert();
    await flush();
    expect(h.write).not.toHaveBeenCalled();
    const notices = (Notice as unknown as { messages: string[] }).messages;
    expect(notices.at(-1)).toContain(area);
    await h.view.openHistoryReplyPicker();
    h.search.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    expect(h.write).not.toHaveBeenCalled();
    expect(h.root.querySelector('.t3c-reply-palette')!.hidden).toBe(false);
    expect(h.root.querySelector('.t3c-rp-copy')!.disabled).toBe(false);
    h.md.editor.getValue = () => '---\nstatus: 草稿\n---\n~~~\n例子\n~~~\n[[引用]] 在这里';
    h.md.editor.getCursor = () => ({ line: 6, ch: 7 });
    h.root.querySelector('.t3c-rp-insert')!.click();
    expect(h.write).toHaveBeenCalledOnce();
    await h.view.onClose();
  });

  it('R2 prevents writing into a hidden editor after switching to reading view', async () => {
    const h = await writingWorkspace();
    await h.view.openHistoryReplyPicker();
    h.md.getMode = () => 'preview';
    h.root.querySelector('.t3c-rp-insert')!.click();
    expect(h.write).not.toHaveBeenCalled();
    expect((Notice as unknown as { messages: string[] }).messages.at(-1)).toContain('编辑模式');
    h.root.querySelector('.t3c-rp-cancel')!.click();
    h.insert();
    await flush();
    expect(h.write).not.toHaveBeenCalled();
    await h.view.onClose();
  });

  it('R2 returns focus to the note so undo works immediately after a chat insert', async () => {
    const h = await writingWorkspace();
    h.insert();
    await flush();
    expect(h.write).toHaveBeenCalledOnce();
    expect(h.focus).toHaveBeenCalledOnce();
    await h.view.onClose();
  });

  it('R2 returns to the original editor after cancelling the history command', async () => {
    const h = await writingWorkspace();
    await h.view.openHistoryReplyPicker();
    h.doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(h.focus).toHaveBeenCalledOnce();
    expect(h.write).not.toHaveBeenCalled();
    await h.view.onClose();
  });

  it('R2 starts at the best remaining history match after changing the query', async () => {
    const h = await writingWorkspace();
    await h.view.openHistoryReplyPicker();
    h.search.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowDown' }));
    h.search.value = '周会';
    h.search.dispatchEvent(new FakeEvent('input'));
    expect(h.root.querySelectorAll('.t3c-rp-item')).toHaveLength(2);
    expect(h.search.getAttribute('aria-activedescendant')).toBe('t3c-rp-opt-0');
    await h.view.onClose();
  });

  it('R2 lets the IME cancel composition before Escape dismisses the reply picker', async () => {
    const h = await writingWorkspace();
    await h.view.openHistoryReplyPicker();
    const escape = new FakeEvent('keydown', { key: 'Escape', isComposing: true });
    h.doc.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
    expect(h.root.querySelector('.t3c-reply-palette')!.hidden).toBe(false);
    await h.view.onClose();
  });

  it('R2 reports a failed history read without claiming an empty project', async () => {
    rpcMocks.listThreads.mockResolvedValue([makeThread({ threadId: 'lost' })]);
    rpcMocks.readThread.mockRejectedValue(new Error('disconnected'));
    const { view } = setupView();
    await view.onOpen();
    await waitReady(view);
    await expect(view.openHistoryReplyPicker()).rejects.toThrow('读取');
    await view.onClose();
  });

  it('R2 keeps Tab and Shift Tab inside the history dialog', async () => {
    const h = await writingWorkspace();
    await h.view.openHistoryReplyPicker();
    const cancel = h.root.querySelector('.t3c-rp-cancel')!;
    const backward = new FakeEvent('keydown', { key: 'Tab', shiftKey: true });
    h.search.dispatchEvent(backward);
    expect(backward.defaultPrevented).toBe(true);
    expect(h.doc.activeElement === cancel).toBe(true);
    const forward = new FakeEvent('keydown', { key: 'Tab' });
    cancel.dispatchEvent(forward);
    expect(forward.defaultPrevented).toBe(true);
    expect(h.doc.activeElement === h.search).toBe(true);
    await h.view.onClose();
  });

  it('R2 keeps keyboard navigation available after clicking a reply in the results', async () => {
    const h = await writingWorkspace();
    await h.view.openHistoryReplyPicker();
    const row = h.root.querySelectorAll('.t3c-rp-item')[1]!;
    row.focus();
    row.click();
    expect(h.doc.activeElement === h.search).toBe(true);
    expect(row.getAttribute('tabindex')).toBe('-1');
    h.search.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowDown' }));
    expect(h.search.getAttribute('aria-activedescendant')).toBe('t3c-rp-opt-2');
    await h.view.onClose();
  });

  it('R2 shows the beginning of the next history reply after reading a long preview', async () => {
    const h = await writingWorkspace();
    await h.view.openHistoryReplyPicker();
    const body = h.root.querySelector('.t3c-rp-markdown')!;
    body.scrollTop = 800;
    h.search.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowDown' }));
    await flush();
    expect(body.scrollTop).toBe(0);
    await h.view.onClose();
  });

  it('R2 dismisses mention results that cover the history command', async () => {
    const h = await writingWorkspace();
    const draft = h.root.querySelector('.t3c-textarea')!;
    draft.value = '稍后 @';
    draft.selectionStart = draft.selectionEnd = draft.value.length;
    draft.dispatchEvent(new FakeEvent('input', { data: '@' }));
    const panel = h.root.querySelector('.t3c-mention-popover')!;
    expect(panel.hidden).toBe(false);
    await h.view.openHistoryReplyPicker();
    expect(panel.hidden).toBe(true);
    expect(draft.value).toBe('稍后 @');
    await h.view.onClose();
  });

  it('R2 avoids opening a late history dialog over the next note', async () => {
    const thread = makeThread({ threadId: 'slow' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    let resolve!: (value: unknown) => void;
    rpcMocks.readThread.mockImplementation(() => new Promise(done => { resolve = done; }));
    const { view, app, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const loading = view.openHistoryReplyPicker();
    await waitUntil(() => Boolean(resolve));
    const md = app.workspace.getMostRecentLeaf()!.view as MarkdownView;
    md.file = { path: 'Next.md' } as never;
    resolve({ thread, messages: [{ role: 'assistant', text: '正文' }] });
    await loading;
    expect(root.querySelector('.t3c-reply-palette')!.hidden).toBe(true);
    await view.onClose();
  });

  it('searches, previews and inserts an existing assistant reply from the command palette (#32)', async () => {
    const threadA = makeThread({ threadId: 'th-a', title: '架构评审', updatedAt: '2026-12-17T10:00:00Z' });
    const threadB = makeThread({ threadId: 'th-b', title: '周报总结', updatedAt: '2026-12-16T10:00:00Z' });
    rpcMocks.listThreads.mockResolvedValue([threadA, threadB]);
    rpcMocks.readThread.mockImplementation(async args => {
      const id = String(args.at(-1));
      if (id === 'th-a') {
        return {
          thread: threadA,
          messages: [{ role: 'user', text: '问' }, { role: 'assistant', text: '建议拆分模块\n\n- 第一点' }],
        };
      }
      return {
        thread: threadB,
        messages: [{ role: 'user', text: '问2' }, { role: 'assistant', text: '本周完成交互优化' }],
      };
    });
    const { view, root, app } = setupView();
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    const cursor = { line: 3, ch: 2 };
    activeView.editor.getCursor = () => cursor;
    const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
    await view.onOpen();
    await waitReady(view);

    await view.openHistoryReplyPicker();
    await waitUntil(() => root.querySelector('.t3c-rp-preview')?.textContent.includes('建议拆分模块') === true);
    const palette = root.querySelector('.t3c-reply-palette')!;
    expect(palette.hidden).toBe(false);
    expect(root.querySelectorAll('.t3c-rp-item')).toHaveLength(2);
    expect(root.querySelector('.t3c-rp-preview-meta')?.textContent).toContain('架构评审');

    const search = root.querySelector('.t3c-rp-search')!;
    search.value = '周报';
    search.dispatchEvent(new FakeEvent('input'));
    expect(root.querySelectorAll('.t3c-rp-item')).toHaveLength(1);
    await waitUntil(() => root.querySelector('.t3c-rp-preview')?.textContent.includes('本周完成交互优化') === true);

    root.querySelector('.t3c-rp-insert')!.click();
    await flush();
    expect(replaceSpy).toHaveBeenCalledWith('本周完成交互优化', cursor);
    expect(palette.hidden).toBe(true);
    expect((Notice as unknown as { messages: string[] }).messages.at(-1)).toContain('已插入历史回复');

    // Keyboard navigation: ArrowDown moves selection, Enter inserts selected reply
    replaceSpy.mockClear();
    await view.openHistoryReplyPicker();
    await waitUntil(() => root.querySelector('.t3c-rp-preview')?.textContent.includes('建议拆分模块') === true);
    const search2 = root.querySelector('.t3c-rp-search')!;
    search2.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowDown' }));
    await waitUntil(() => root.querySelector('.t3c-rp-preview')?.textContent.includes('本周完成交互优化') === true);
    search2.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowUp' }));
    await waitUntil(() => root.querySelector('.t3c-rp-preview')?.textContent.includes('建议拆分模块') === true);
    search2.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    await flush();
    expect(replaceSpy).toHaveBeenCalledWith('建议拆分模块\n\n- 第一点', cursor);
    expect(palette.hidden).toBe(true);

    // Cancel leaves the note untouched
    replaceSpy.mockClear();
    await view.openHistoryReplyPicker();
    await waitUntil(() => root.querySelector('.t3c-rp-item') !== null);
    root.querySelector('.t3c-rp-cancel')!.click();
    await flush();
    expect(palette.hidden).toBe(true);
    expect(replaceSpy).not.toHaveBeenCalled();

    // Target note changed while palette is open -> refuse insert
    await view.openHistoryReplyPicker();
    await waitUntil(() => root.querySelector('.t3c-rp-item') !== null);
    activeView.file = { path: 'other.md', name: 'other.md', basename: 'other' } as never;
    root.querySelector('.t3c-rp-insert')!.click();
    await flush();
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(palette.hidden).toBe(true);
    expect((Notice as unknown as { messages: string[] }).messages.at(-1)).toContain('目标笔记已切换');
    await view.onClose();
  });

  it('neutralizes untrusted Markdown when inserting a history reply and keeps the target-switch guard (BL-007)', async () => {
    const threadA = makeThread({ threadId: 'th-hist-sec', title: '安全历史', updatedAt: '2026-12-17T10:00:00Z' });
    rpcMocks.listThreads.mockResolvedValue([threadA]);
    rpcMocks.readThread.mockResolvedValue({
      thread: threadA,
      messages: [{ role: 'assistant', text: '看 ![[Private.md]] 和 [点我](javascript:alert(1))' }],
    });
    const { view, root, app } = setupView();
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    const cursor = { line: 1, ch: 0 };
    activeView.editor.getCursor = () => cursor;
    const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
    await view.onOpen();
    await waitReady(view);

    await view.openHistoryReplyPicker();
    await waitUntil(() => root.querySelector('.t3c-rp-preview')?.textContent.includes('(blocked embed: Private.md)') === true);
    const preview = root.querySelector('.t3c-rp-preview')!;
    expect(preview.textContent).toContain('(blocked link)');
    expect(preview.textContent).not.toContain('![[Private.md]]');
    expect(preview.textContent).not.toContain('javascript:');
    const notices = (Notice as unknown as { messages: string[] }).messages;
    const before = notices.length;
    root.querySelector('.t3c-rp-insert')!.click();
    await flush();
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy).toHaveBeenCalledWith('看 (blocked embed: Private.md) 和 点我 (blocked link)', cursor);
    expect(notices).toHaveLength(before + 1);
    expect(notices.at(-1)).toBe('已插入历史回复到当前光标处（已中性化 2 处不安全内容，Ctrl+Z 可撤销）。');
    const palette = root.querySelector('.t3c-reply-palette')!;
    expect(palette.hidden).toBe(true);

    // Target note changed while palette is open with a dangerous reply -> refuse insert before writing
    replaceSpy.mockClear();
    const beforeGuard = notices.length;
    await view.openHistoryReplyPicker();
    await waitUntil(() => root.querySelector('.t3c-rp-item') !== null);
    activeView.file = { path: 'other.md', name: 'other.md', basename: 'other' } as never;
    root.querySelector('.t3c-rp-insert')!.click();
    await flush();
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(palette.hidden).toBe(true);
    expect(notices).toHaveLength(beforeGuard + 1);
    expect(notices.at(-1)).toBe('目标笔记已切换，已取消插入。');
    await view.onClose();
  });

  it('neutralizes untrusted Markdown when inserting a history reply with Enter (BL-007)', async () => {
    const raw = '<script>alert(1)</script>\n\n```dataviewjs\ndv.io.load("Secret")\n```\n\n正常结尾';
    const expected = '&lt;script>alert(1)&lt;/script>\n\n```text\ndv.io.load("Secret")\n```\n\n正常结尾';
    const thread = makeThread({ threadId: 'th-hist-enter', title: '回车安全', updatedAt: '2026-12-17T09:00:00Z' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    rpcMocks.readThread.mockResolvedValue({
      thread,
      messages: [{ role: 'assistant', text: raw }],
    });
    const { view, root, app } = setupView();
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    const cursor = { line: 5, ch: 1 };
    activeView.editor.getCursor = () => cursor;
    const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
    await view.onOpen();
    await waitReady(view);

    await view.openHistoryReplyPicker();
    await waitUntil(() => root.querySelector('.t3c-rp-item') !== null);
    const notices = (Notice as unknown as { messages: string[] }).messages;
    const before = notices.length;
    root.querySelector('.t3c-rp-search')!.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    await flush();
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy).toHaveBeenCalledWith(expected, cursor);
    const inserted = replaceSpy.mock.calls[0]![0] as string;
    expect(inserted).not.toContain('<script');
    expect(inserted).not.toContain('dataviewjs');
    expect(inserted).toContain('正常结尾');
    expect(notices).toHaveLength(before + 1);
    expect(notices.at(-1)).toBe('已插入历史回复到当前光标处（已中性化 3 处不安全内容，Ctrl+Z 可撤销）。');
    expect(root.querySelector('.t3c-reply-palette')!.hidden).toBe(true);
    await view.onClose();
  });

  it('refuses to insert an oversized history reply, keeps the palette open, and never calls replaceRange (BL-007)', async () => {
    const raw = '![[Secret.md]]\n' + 'x'.repeat(40_001);
    const thread = makeThread({ threadId: 'th-hist-huge', title: '超长历史', updatedAt: '2026-12-17T08:00:00Z' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    rpcMocks.readThread.mockResolvedValue({
      thread,
      messages: [{ role: 'assistant', text: raw }],
    });
    const { view, root, app } = setupView();
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    activeView.editor.getCursor = () => ({ line: 0, ch: 0 });
    const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
    await view.onOpen();
    await waitReady(view);

    await view.openHistoryReplyPicker();
    await waitUntil(() => root.querySelector('.t3c-rp-item') !== null);
    const palette = root.querySelector('.t3c-reply-palette')!;
    const notices = (Notice as unknown as { messages: string[] }).messages;
    const before = notices.length;
    root.querySelector('.t3c-rp-insert')!.click();
    await flush();
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(palette.hidden).toBe(false);
    expect(notices).toHaveLength(before + 1);
    expect(notices.at(-1)).toBe('回复超过 40,000 字符，未插入；请复制后分段插入。');
    expect(notices.at(-1)).not.toContain('已插入');

    // Enter path also refuses without closing the palette
    root.querySelector('.t3c-rp-search')!.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    await flush();
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(palette.hidden).toBe(false);
    expect(notices).toHaveLength(before + 2);
    expect(notices.at(-1)).toBe('回复超过 40,000 字符，未插入；请复制后分段插入。');
    await view.onClose();
  });

  it('offers starter prompts, auto-grows the composer, opens history via the search command and enriches session rows', async () => {
    const thread = makeThread({ threadId: 'th-1', title: '知识库治理', updatedAt: '2026-11-27T11:45:00Z' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    const { view, root, doc } = setupView();
    await view.onOpen();
    await waitReady(view);

    const starters = root.querySelectorAll('.t3c-starter-chip');
    expect(starters.length).toBeGreaterThanOrEqual(3);
    expect(starters.filter(chip => chip.textContent.includes('笔记')).length).toBeGreaterThanOrEqual(2);
    const draft = root.querySelector('.t3c-textarea')!;
    starters[0]!.click();
    await flush();
    expect(draft.value).toBe(starters[0]!.textContent);
    expect((view as unknown as { activeTab: { draft: string } }).activeTab.draft).toBe(draft.value);
    expect(doc.activeElement).toBe(draft);

    draft.scrollHeight = 96;
    draft.dispatchEvent(new FakeEvent('input'));
    expect(draft.style['--t3c-textarea-height']).toBe('96px');
    expect(draft.hasClass('is-scrolling')).toBe(false);

    expect(draft.placeholder).toBe('输入消息，@ 引用笔记');
    // Mod+K is owned by Obsidian (editor:insert-link) and must not be hijacked by the view.
    draft.focus();
    doc.dispatchEvent(new FakeEvent('keydown', { key: 'k', ctrlKey: true, target: draft }));
    await flush();
    const popover = root.querySelector('.t3c-history-popover')!;
    expect(popover.hidden).toBe(true);

    // The registered Obsidian command opens history search.
    view.openSessionSearch();
    await flush();
    expect(popover.hidden).toBe(false);
    expect(doc.activeElement).toBe(popover.querySelector('input'));
    const rowMeta = popover.querySelector('.t3c-session-meta');
    expect(rowMeta?.textContent).toContain('codex · gpt-5.4');
    expect(rowMeta?.textContent).toContain('15 分钟前');
    expect(popover.querySelector('.t3c-session-title')?.textContent).toBe('知识库治理');

    doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(popover.hidden).toBe(true);

    // Wide layout routes the command to the persistent sidebar search instead of the hidden popover
    FakeResizeObserver.instances.at(-1)!.trigger(700);
    view.openSessionSearch();
    await flush();
    const wideSearch = root.querySelector('.t3c-wide-search')!;
    expect(wideSearch.hidden).toBe(false);
    expect(doc.activeElement).toBe(wideSearch.querySelector('input'));
    await view.onClose();
  });

  it('rejects the history reply picker without an open note, while closed, or when offline', async () => {
    rpcMocks.listThreads.mockRejectedValueOnce(new Error('T3 RPC 不可用'));
    const { view, app } = setupView();
    await view.onOpen();
    await waitUntil(() => {
      const state = view as unknown as { ready: boolean; activeTab: { checking: boolean } };
      return !state.ready && !state.activeTab.checking;
    });
    let tick = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => {
      tick += 1000;
      return tick;
    });
    await expect(view.openHistoryReplyPicker()).rejects.toThrow('尚未连接 T3 Code');

    await view.onClose();
    await expect(view.openHistoryReplyPicker()).rejects.toThrow('侧栏尚未打开');

    (app.workspace as unknown as { getMostRecentLeaf: () => null }).getMostRecentLeaf = () => null;
    await expect(view.openHistoryReplyPicker()).rejects.toThrow('请先在编辑器中打开');
  });

  it('shrinks the composer when text is removed and never overwrites an existing draft from starter prompts', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const draft = root.querySelector('.t3c-textarea')!;
    draft.scrollHeight = 220;
    draft.dispatchEvent(new FakeEvent('input'));
    expect(draft.style['--t3c-textarea-height']).toBe('180px');
    expect(draft.hasClass('is-scrolling')).toBe(true);
    draft.scrollHeight = 60;
    draft.dispatchEvent(new FakeEvent('input'));
    expect(draft.style['--t3c-textarea-height']).toBe('60px');
    expect(draft.hasClass('is-scrolling')).toBe(false);

    draft.value = '我自己的草稿';
    draft.scrollHeight = 60;
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelectorAll('.t3c-starter-chip')[0]!.click();
    await flush();
    expect(draft.value).toBe('我自己的草稿');
    await view.onClose();
  });

  it('isolates drafts between remote projects and restores them when returning', async () => {
    const { view, root, defaultRpc } = setupView({ serverUrl: 'https://remote.example.test' });
    await view.onOpen();
    await waitReady(view);
    const manager = (view as unknown as { ensureManager: () => T3BackendManager }).ensureManager();
    const projects = ['a', 'b'].map(id => ({ id, title: id, workspaceRoot: '/srv/' + id }));
    manager.store.setRemoteProjects(projects);
    vi.mocked(defaultRpc.selectRemoteProject!).mockImplementation(async id => {
      manager.store.setRemoteProjects(projects, id);
    });
    const select = root.querySelector('.t3c-remote-project')!;
    const draft = root.querySelector('.t3c-textarea')!;
    const switchTo = async (id: string) => {
      select.value = id;
      select.dispatchEvent(new FakeEvent('change'));
      await flush();
      await waitUntil(() => !select.disabled);
    };
    await switchTo('a');
    draft.value = 'only project A';
    draft.dispatchEvent(new FakeEvent('input'));
    await switchTo('b');
    expect(draft.value).toBe('');
    draft.value = 'only project B';
    draft.dispatchEvent(new FakeEvent('input'));
    await switchTo('a');
    expect(draft.value).toBe('only project A');
    await view.onClose();
  });

  it('keeps stashed drafts recoverable across a same-project backend reset', async () => {
    const threadA = makeThread({ threadId: 'th-a', title: '会话 A' });
    rpcMocks.listThreads.mockResolvedValue([threadA]);
    rpcMocks.readThread.mockResolvedValue({ thread: threadA, messages: [] });
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = '暂存后重置';
    draft.dispatchEvent(new FakeEvent('input'));
    await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(threadA);
    await waitUntil(() => !(view as unknown as { activeTab: { checking: boolean } }).activeTab.checking);
    expect(root.querySelector('.t3c-draft-hint')!.hidden).toBe(false);

    view.backendChanged();
    await waitReady(view);
    expect(root.querySelector('.t3c-draft-hint')!.hidden).toBe(false);
    root.querySelector('.t3c-draft-return')!.click();
    await waitUntil(() => draft.value === '暂存后重置');
    expect((view as unknown as { activeTab: { threadId?: string } }).activeTab.threadId).toBeUndefined();
    await view.onClose();
  });

  it('cancels in-flight reply picker loads when backend changes and rejects stale editor views (#32)', async () => {
    const threadA = makeThread({ threadId: 'th-a', title: '会话 A' });
    rpcMocks.listThreads.mockResolvedValue([threadA]);
    let resolveRead: ((value: unknown) => void) | undefined;
    rpcMocks.readThread.mockImplementationOnce(() => new Promise(res => { resolveRead = res; }));
    const { view, root, app } = setupView();
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    activeView.editor.getCursor = () => ({ line: 0, ch: 0 });
    const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
    await view.onOpen();
    await waitReady(view);

    const opening = view.openHistoryReplyPicker();
    await waitUntil(() => typeof resolveRead === 'function');
    view.backendChanged();
    await waitReady(view);
    resolveRead!({ thread: threadA, messages: [{ role: 'assistant', text: '过期回复' }] });
    await opening;
    expect(root.querySelector('.t3c-reply-palette')!.hidden).toBe(true);

    rpcMocks.readThread.mockImplementation(async () => ({
      thread: threadA,
      messages: [{ role: 'assistant', text: '有效回复' }],
    }));
    await view.openHistoryReplyPicker();
    await waitUntil(() => root.querySelector('.t3c-rp-item') !== null);
    expect(root.querySelector('.t3c-rp-search')!.getAttribute('aria-activedescendant')).toBe('t3c-rp-opt-0');

    // Same path but a different editor/view instance must not receive the insert
    const otherView = new (MarkdownView as unknown as new () => MarkdownView)();
    otherView.file = { path: '00-Inbox/note.md', name: 'note.md', basename: 'note' } as never;
    (app.workspace as unknown as { getMostRecentLeaf: () => { view: unknown } }).getMostRecentLeaf = () => ({ view: otherView });
    root.querySelector('.t3c-rp-insert')!.click();
    await flush();
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(root.querySelector('.t3c-reply-palette')!.hidden).toBe(true);
    expect((Notice as unknown as { messages: string[] }).messages.at(-1)).toContain('目标笔记已切换');
    await view.onClose();
  });

  function createRpcHarness(options: {
    threads?: CliThread[];
    providers?: ProviderDescriptor[];
    capabilities?: Partial<BackendCapabilities>;
    detail?: ThreadDetail;
    loadOlderThreads?: (input: { before: string; threadId?: string; limit?: number }) => Promise<{ snapshotSequence: number; threads: CliThread[]; counts: Array<{ projectId: string; count: number }> }>;
    settings?: Partial<Settings>;
    store?: T3Store;
  } = {}) {
    const store = options.store ?? new T3Store();
    const caps: BackendCapabilities = {
      mode: 'rpc',
      supportsLiveCatalog: true,
      supportsProviderRefresh: true,
      supportsStreaming: true,
      supportsStop: true,
      supportsMidThreadModelSwitch: true,
      supportsRuntimeModeSwitch: true,
      supportsInteractionModeSwitch: true,
      supportsApprovals: true,
      supportsContextUsage: true,
      supportsQuotaUsage: true,
      supportsOlderSettled: true,
      ...options.capabilities,
    };
    const loadOlder = options.loadOlderThreads ? vi.fn(options.loadOlderThreads) : undefined;
    const fakeRpc = {
      mode: 'rpc',
      connect: vi.fn(async () => caps),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => {
        const providers = options.providers ?? [];
        store.setProviders(providers);
        return providers;
      }),
      listThreads: vi.fn(async () => {
        const threads = options.threads ?? [];
        return threads;
      }),
      openThread: vi.fn(async (_id: string, cb: (ev: BackendEvent) => void) => {
        if (options.detail) {
          store.setThreadDetail(options.detail.thread.threadId, options.detail);
          cb({ type: 'thread.detail', detail: options.detail });
        }
        return { unsubscribe: () => undefined };
      }),
      sendMessage: vi.fn(async () => ({ threadId: options.threads?.[0]?.threadId ?? 'th-1' })),
      stopThread: vi.fn(async () => undefined),
      setModelSelection: vi.fn(async () => undefined),
      setRuntimeMode: vi.fn(async () => undefined),
      setInteractionMode: vi.fn(async () => undefined),
      respondRuntimeRequest: vi.fn(async () => undefined),
      loadApprovalDiff: vi.fn(async () => undefined),
      ...(loadOlder ? { loadOlderThreads: loadOlder } : {}),
    } as unknown as RpcBackend;
    let seq = 0;
    const ctx = setupView(
      { ...options.settings },
      p => new T3BackendManager({
        getSettings: () => p.settings,
        store,
        rpcBackend: fakeRpc,
        discoverFn: async (options) => ({
          origin: options?.serverUrl || 'http://127.0.0.1:3773', environmentId: 'env-1',
          serverVersion: 'test', orchestrationProtocolVersion: 2, capabilities: {},
        }),
        auth: { cancelPendingPairing: vi.fn(), pairWithCode: vi.fn(async () => undefined) } as unknown as T3AuthManager,
        randomId: () => `id-${++seq}`,
      }),
    );
    return { ...ctx, store, rpc: fakeRpc, caps, loadOlder };
  }

  it('connects once per bare code and rejects loopback pairing when the RPC handshake fails', async () => {
    const h = createRpcHarness();
    await h.view.onOpen();
    await waitReady(h.view);
    vi.mocked(h.rpc.connect).mockClear();
    await h.view.pairWithCode('fixture');
    expect(h.rpc.connect).toHaveBeenCalledOnce();
    vi.mocked(h.rpc.connect).mockRejectedValueOnce(new Error('WebSocket Ticket HTTP 503'));
    await expect(h.view.pairWithCode('fixture', 'http://127.0.0.1:3999')).rejects.toThrow('503');
    expect(h.store.getSnapshot().connectionPhase).toBe('disconnected');
    expect(h.rpc.connect).toHaveBeenCalledTimes(2);
    await h.view.onClose();
  });

  it('never reopens an old thread or accepts its detached approval after changing paired services', async () => {
    const thread = makeThread({ status: 'waiting' });
    const detail: ThreadDetail = {
      thread, messages: [], turnItems: [], runIds: [], lastSequence: 1, synchronized: true,
      contextUsage: { status: 'unknown' },
      runtimeRequests: [{ id: 'a', threadId: thread.threadId, kind: 'command', status: 'pending', supportsFeedback: false }],
    };
    const h = createRpcHarness({ threads: [thread], detail });
    await h.view.onOpen();
    await waitReady(h.view);
    await (h.view as unknown as { switchThread(thread: CliThread): Promise<void> }).switchThread(thread);
    const approve = h.root.querySelector('.t3c-approval-actions')!.querySelector('button')!;
    const draft = h.root.querySelector('.t3c-textarea')!;
    draft.value = 'keep this draft';
    draft.dispatchEvent(new FakeEvent('input'));
    vi.mocked(h.rpc.openThread).mockClear();
    vi.mocked(h.rpc.listThreads).mockResolvedValue([]);
    await h.view.pairWithCode('fixture', 'https://remote.example.test');
    approve.click();
    await flush();
    expect(h.rpc.respondRuntimeRequest).not.toHaveBeenCalled();
    expect(h.rpc.openThread).not.toHaveBeenCalled();
    expect(h.root.querySelector('.t3c-approval-card')).toBeNull();
    expect(draft.value).toBe('keep this draft');
    await h.view.onClose();
  });

  it('keeps a live subscription through automatic reconnect and releases it on terminal disconnect', async () => {
    const thread = makeThread();
    const h = createRpcHarness({ threads: [thread] });
    const listeners = new Set<(event: BackendEvent) => void>();
    const unsubscribe = vi.fn();
    vi.mocked(h.rpc.openThread).mockImplementation(async (_, cb) => {
      listeners.add(cb);
      return { unsubscribe: () => { listeners.delete(cb); unsubscribe(); } };
    });
    await h.view.onOpen();
    await waitReady(h.view);
    await (h.view as unknown as { switchThread(t: CliThread): Promise<void> }).switchThread(thread);
    const draft = h.root.querySelector('.t3c-textarea')!;
    draft.value = 'recover this draft';
    draft.dispatchEvent(new FakeEvent('input'));
    expect(listeners.size).toBe(1);
    h.store.setConnection('reconnecting', h.caps);
    h.store.setConnection('connected-rpc', h.caps);
    expect.soft(listeners.size).toBe(1);
    expect.soft(unsubscribe).not.toHaveBeenCalled();
    for (const cb of listeners) {
      cb({ type: 'thread.detail', detail: {
        thread, turnItems: [], runIds: [], lastSequence: 2, synchronized: true,
        contextUsage: { status: 'unknown' }, runtimeRequests: [],
        messages: [{ id: 'resume', role: 'user', text: 'resumed delta', streaming: false }],
      } });
    }
    expect(h.root.querySelector('.t3c-msg-user-body')?.textContent).toBe('resumed delta');
    expect(h.rpc.openThread).toHaveBeenCalledTimes(1);
    h.store.setConnection('disconnected');
    expect(listeners.size).toBe(0);
    expect(draft.value).toBe('recover this draft');
    await h.view.onClose();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('keeps approval controls inactive until a pending request is synchronized again', async () => {
    const thread = makeThread({ status: 'waiting' });
    const detail: ThreadDetail = {
      thread, messages: [], turnItems: [], runIds: [], lastSequence: 1, synchronized: true,
      contextUsage: { status: 'unknown' },
      runtimeRequests: [{ id: 'a', threadId: thread.threadId, kind: 'command', status: 'pending', supportsFeedback: false }],
    };
    const h = createRpcHarness({ threads: [thread], detail });
    await h.view.onOpen();
    await waitReady(h.view);
    await (h.view as unknown as { switchThread(thread: CliThread): Promise<void> }).switchThread(thread);
    const approve = h.root.querySelector('.t3c-approval-actions')!.querySelector('button')!;
    h.store.setConnection('reconnecting');
    h.store.setThreadDetail(thread.threadId, { ...detail, synchronized: false });
    h.store.setConnection('connected-rpc', h.caps);
    expect(h.root.querySelector('.t3c-approval-card')).toBeNull();
    approve.click();
    await flush();
    expect(h.rpc.respondRuntimeRequest).not.toHaveBeenCalled();
    expect(h.root.querySelector('.t3c-approval-card')).toBeNull();
    h.store.setThreadDetail(thread.threadId, { ...detail, lastSequence: 2 });
    expect(h.root.querySelector('.t3c-approval-card')).not.toBeNull();
    await h.view.onClose();
  });

  it('keeps search visible across layouts and lets Escape exit (#90 #91)', async () => {
    const { view, root, doc } = setupView();
    await view.onOpen();
    await waitReady(view);
    view.openSessionSearch();
    const narrow = root.querySelector('.t3c-history-popover')!.querySelector('input')!;
    narrow.value = 'hello';
    narrow.dispatchEvent(new FakeEvent('input'));
    FakeResizeObserver.instances.at(-1)!.trigger(700);
    const wrap = root.querySelector('.t3c-wide-search')!;
    const wide = wrap.querySelector('input')!;
    expect.soft(wrap.hidden).toBe(false);
    expect.soft(wide.value).toBe('hello');
    wide.value = 'world';
    wide.dispatchEvent(new FakeEvent('input'));
    expect.soft(narrow.value).toBe('world');
    wide.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(wrap.hidden).toBe(true);
    expect(narrow.value).toBe('');
    expect(doc.activeElement).toBe(root.querySelectorAll('.t3c-wide-nav-btn')[1]);
    await view.onClose();
  });

  it('explains partial search and recovers from no matches (#92 #93)', async () => {
    const { view, root, store, doc } = createRpcHarness({ threads: [makeThread()] });
    await view.onOpen();
    await waitReady(view);
    store.setOlderSettled({ before: '2026-12-07T00:00:00Z', asOfSequence: 100, count: 2 });
    view.openSessionSearch();
    const panel = root.querySelector('.t3c-history-popover')!;
    const input = panel.querySelector('input')!;
    input.value = 'missing';
    input.dispatchEvent(new FakeEvent('input'));
    expect.soft(panel.textContent).toContain('还有 2 条未加载');
    panel.querySelector('.t3c-clear-filter')!.click();
    await flush();
    expect(input.value).toBe('');
    expect(doc.activeElement).toBe(input);
    expect(panel.querySelector('.t3c-session-row')).toBeTruthy();
    expect(panel.querySelector('.t3c-clear-filter')).toBeNull();
    await view.onClose();
  });

  it('updates Inbox for approval-only changes and shows session metadata (#94 #95 #96)', async () => {
    const thread = makeThread({ pinned: true, snoozed: true });
    const { view, root, store } = createRpcHarness({ threads: [thread] });
    await view.onOpen();
    await waitReady(view);
    const sidebar = root.querySelector('.t3c-wide-sidebar')!;
    sidebar.querySelector('.t3c-mini-btn')!.click();
    await flush();
    const row = sidebar.querySelector('.t3c-session-row')!;
    expect.soft(row.title).toContain(thread.title);
    expect.soft(row.textContent).toContain('置顶');
    expect.soft(row.textContent).toContain('稍后提醒');
    for (const count of [1, 0]) {
      store.setThreads([{ ...thread, pendingRequestCount: count }]);
      expect.soft(sidebar.querySelector('.t3c-session-dot')?.getAttribute('data-status')).toBe(count ? 'action' : undefined);
      expect.soft(sidebar.textContent).toContain(count ? '进行中 / 待处理' : '活跃会话');
    }
    await view.onClose();
  });

  it('remeasures overflow and shows background activity (#97 #98)', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const add = root.querySelector('[aria-label="新开标签页"]')!;
    add.click();
    await flush();
    const button = root.querySelector('.t3c-tab-overflow-btn')!;
    const badges = root.querySelector('.t3c-tab-badges')!;
    const ro = FakeResizeObserver.instances.at(-1)!;
    Object.assign(badges, { scrollWidth: 180, clientWidth: 100 });
    ro.trigger(250);
    expect.soft(button.hidden).toBe(false);
    // At this width the tabs fit only if the overflow control releases its space.
    Object.defineProperty(badges, 'clientWidth', { get: () => button.hidden ? 190 : 160 });
    ro.trigger(440);
    expect(button.hidden).toBe(true);
    (view as unknown as { tabs: { thread?: CliThread }[] }).tabs[0]!.thread = makeThread({ pendingRequestCount: 1 });
    add.click();
    await flush();
    button.click();
    await flush();
    expect(root.querySelectorAll('.t3c-tab-overflow-row')[0]!.textContent).toContain('待处理');
    await view.onClose();
  });

  it('refreshes open history popover and wide list when store threads arrive later (#35)', async () => {
    const h = createRpcHarness({ threads: [] });
    await h.view.onOpen();
    await waitReady(h.view);
    h.root.querySelector('[aria-label="会话历史"]')!.click();
    await flush();
    const popover = h.root.querySelector('.t3c-history-popover')!;
    expect(popover.hidden).toBe(false);
    expect(popover.textContent).toContain('此项目还没有会话');
    await new Promise(resolve => setTimeout(resolve, 20));

    h.store.setThreads([makeThread({ threadId: 'th-late', title: '后到会话', updatedAt: '2026-12-17T11:55:00Z' })]);
    await flush();
    expect(popover.querySelectorAll('.t3c-session-row').map(r => r.textContent).join('|')).toContain('后到会话');

    FakeResizeObserver.instances.at(-1)!.trigger(700);
    h.store.setThreads([
      makeThread({ threadId: 'th-late', title: '后到会话', updatedAt: '2026-12-17T11:55:00Z' }),
      makeThread({ threadId: 'th-late-2', title: '宽栏新会话', updatedAt: '2026-12-17T11:50:00Z' }),
    ]);
    await flush();
    const wideText = h.root.querySelector('.t3c-wide-list')!.querySelectorAll('.t3c-session-row').map(r => r.textContent).join('|');
    expect(wideText).toContain('后到会话');
    expect(wideText).toContain('宽栏新会话');
    await h.view.onClose();
  });

  it('does not show an obsolete history failure on a replacement cursor', async () => {
    let fail!: (reason: Error) => void;
    const h = createRpcHarness({
      threads: [makeThread({ threadId: 'old', title: 'Previous' })],
      loadOlderThreads: () => new Promise((_, reject) => { fail = reject; }),
    });
    await h.view.onOpen();
    await waitReady(h.view);
    FakeResizeObserver.instances.at(-1)!.trigger(700);
    h.store.setOlderSettled({ before: '2026-12-07T00:00:00Z', asOfSequence: 100, count: 2 });
    h.root.querySelector('.t3c-load-older-btn')!.click();
    await waitUntil(() => Boolean(fail));
    h.store.setThreads([makeThread({ threadId: 'current', title: 'Current' })]);
    h.store.setOlderSettled({ before: '2026-12-08T00:00:00Z', asOfSequence: 200, count: 3 });
    fail(new Error('Previous project failed'));
    await flush();
    expect(h.root.querySelector('.t3c-older-error')?.textContent).toBeUndefined();
    expect(h.root.querySelector('.t3c-load-older-btn')!.textContent).toContain('还有 3 条');
    expect(h.root.querySelector('.t3c-wide-list')!.textContent).toContain('Current');
    await h.view.onClose();
  });

  it('lets the replacement cursor load immediately and ignores the previous request finishing', async () => {
    const failures: Array<(reason: Error) => void> = [];
    const h = createRpcHarness({
      threads: [makeThread()],
      loadOlderThreads: () => new Promise((_, reject) => { failures.push(reject); }),
    });
    await h.view.onOpen();
    await waitReady(h.view);
    FakeResizeObserver.instances.at(-1)!.trigger(700);
    const button = () => h.root.querySelector('.t3c-load-older-btn')!;
    h.store.setOlderSettled({ before: '2026-12-07T00:00:00Z', asOfSequence: 100, count: 2 });
    button().click();
    await waitUntil(() => failures.length === 1);
    h.store.setOlderSettled({ before: '2026-12-08T00:00:00Z', asOfSequence: 200, count: 3 });
    expect(button().disabled).toBe(false);
    button().click();
    await waitUntil(() => failures.length === 2);
    failures[0](new Error('Obsolete'));
    await flush();
    expect(button().disabled).toBe(true);
    expect(h.root.querySelector('.t3c-older-error')?.textContent).toBeUndefined();
    failures[1](new Error('Current request failed'));
    await waitUntil(() => h.root.querySelector('.t3c-older-error') !== null);
    expect(h.root.querySelector('.t3c-older-error')!.textContent).toContain('Current request failed');
    expect(button().disabled).toBe(false);
    await h.view.onClose();
  });

  it.each(['close', 'reconnect'] as const)('drops a history refresh still validating the vault on %s', async action => {
    const h = createRpcHarness();
    await h.view.onOpen();
    await waitReady(h.view);

    let finishValidation!: (path: string) => void;
    const validation = new Promise<string>(resolve => { finishValidation = resolve; });
    const validate = vi.spyOn(h.view as unknown as { resolveVaultPath: () => Promise<string> }, 'resolveVaultPath')
      .mockReturnValueOnce(validation);
    const opening = h.view.openHistoryReplyPicker();
    await waitUntil(() => validate.mock.calls.length === 1);
    if (action === 'close') {
      await h.view.onClose();
    } else {
      h.view.backendChanged();
      await waitReady(h.view);
    }

    const listThreads = vi.mocked(h.rpc.listThreads);
    listThreads.mockClear().mockResolvedValueOnce([makeThread({ threadId: 'late-result' })]);
    finishValidation(vaultDir);
    await opening;
    expect(h.store.getSnapshot().threads).toEqual([]);
    expect(listThreads).not.toHaveBeenCalled();
    expect(h.root.querySelector('.t3c-reply-palette')!.hidden).toBe(true);
    if (action === 'reconnect') await h.view.onClose();
  });

  it.each(['close', 'reconnect'] as const)('ignores history results already being read on %s', async action => {
    const h = createRpcHarness();
    await h.view.onOpen();
    await waitReady(h.view);

    let finishRead!: (threads: CliThread[]) => void;
    const current = [makeThread({ threadId: 'new-connection' })];
    vi.mocked(h.rpc.listThreads)
      .mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve; }))
      .mockResolvedValue(current);
    const opening = h.view.openHistoryReplyPicker();
    await waitUntil(() => typeof finishRead === 'function');
    if (action === 'close') {
      await h.view.onClose();
    } else {
      h.view.backendChanged();
      await waitReady(h.view);
    }
    const expected = action === 'close' ? [] : current;
    expect(h.store.getSnapshot().threads).toEqual(expected);
    finishRead([makeThread({ threadId: 'stale-connection' })]);
    await opening;
    expect(h.store.getSnapshot().threads).toEqual(expected);
    expect(h.root.querySelector('.t3c-reply-palette')!.hidden).toBe(true);
    if (action === 'reconnect') await h.view.onClose();
  });

  it('captures the latest draft while immediately invalidating a close-time history refresh', async () => {
    const h = createRpcHarness();
    await h.view.onOpen();
    await waitReady(h.view);
    let finishValidation!: (path: string) => void;
    vi.spyOn(h.view as unknown as { resolveVaultPath: () => Promise<string> }, 'resolveVaultPath')
      .mockImplementationOnce(() => new Promise(resolve => { finishValidation = resolve; }));
    const opening = h.view.openHistoryReplyPicker();
    await waitUntil(() => typeof finishValidation === 'function');
    h.root.querySelector('.t3c-textarea')!.value = 'last edit';
    let finishSave!: () => void;
    h.saveSessionSnapshot.mockImplementationOnce(() => new Promise<void>(resolve => { finishSave = resolve; }));
    const closing = h.view.onClose();
    await waitUntil(() => typeof finishSave === 'function');
    const listThreads = vi.mocked(h.rpc.listThreads).mockClear();
    finishValidation(vaultDir);
    await opening;
    finishSave();
    await closing;
    expect(h.saveSessionSnapshot).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
      tabs: [expect.objectContaining({ draft: 'last edit' })],
    }));
    expect(listThreads).not.toHaveBeenCalled();
    expect(h.root.querySelector('.t3c-reply-palette')!.hidden).toBe(true);
  });

  it.each(['committed', 'thread-only', 'missing'] as const)('drops a %s uncertain-write retry after the view starts closing', async status => {
    const h = createRpcHarness();
    await h.view.onOpen();
    await waitReady(h.view);
    const state = h.view as unknown as {
      activeTab: { uncertainCommandId?: string };
      retryFromBanner: () => Promise<void>;
    };
    state.activeTab.uncertainCommandId = 'pending';
    h.store.upsertPendingDispatch({
      commandId: 'pending', messageId: 'msg', threadId: 'th', projectId: 'proj-1',
      backendOrigin: 'http://127.0.0.1:3773', backendEnvironmentId: 'env-1',
      text: 'keep', status: 'uncertain', createdAt: 1,
    });
    h.root.querySelector('.t3c-textarea')!.value = 'keep';
    h.rpc.getConnectionIdentity = vi.fn(() => ({
      origin: 'http://127.0.0.1:3773', environmentId: 'env-1', projectId: 'proj-1',
    }));
    let finishInspect!: () => void;
    h.rpc.inspectPendingWrite = vi.fn((_threadId: string, _messageId: string) => new Promise<'committed' | 'thread-only' | 'missing' | 'unknown'>(resolve => {
      finishInspect = () => resolve(status);
    }));
    const retry = state.retryFromBanner();
    await waitUntil(() => typeof finishInspect === 'function');
    let finishSave!: () => void;
    h.saveSessionSnapshot.mockImplementationOnce(() => new Promise<void>(resolve => { finishSave = resolve; }));
    const closing = h.view.onClose();
    await waitUntil(() => typeof finishSave === 'function');
    const listThreads = vi.mocked(h.rpc.listThreads).mockClear().mockResolvedValue([makeThread()]);
    finishInspect();
    await retry;
    finishSave();
    await closing;
    expect(listThreads).not.toHaveBeenCalled();
    expect(h.store.getSnapshot().threads).toEqual([]);
    expect(h.rpc.sendMessage).not.toHaveBeenCalled();
  });

  it('does not start a stale refresh after the view is closed during thread attachment', async () => {
    const h = createRpcHarness();
    await h.view.onOpen();
    await waitReady(h.view);
    let finishAttach!: () => void;
    vi.mocked(h.rpc.openThread).mockImplementationOnce(() => new Promise(resolve => {
      finishAttach = () => resolve({ unsubscribe: vi.fn() });
    }));
    const draft = h.root.querySelector('.t3c-textarea')!;
    draft.value = 'new message';
    draft.dispatchEvent(new FakeEvent('input'));
    const sending = (h.view as unknown as { send: () => Promise<void> }).send();
    await waitUntil(() => typeof finishAttach === 'function');
    await h.view.onClose();
    const listThreads = vi.mocked(h.rpc.listThreads).mockClear();
    finishAttach();
    await sending;
    expect(listThreads).not.toHaveBeenCalled();
  });

  it('keeps the history list loading when a refresh lands before the RPC connection is ready', async () => {
    const h = createRpcHarness({ threads: [makeThread({ threadId: 'th-loaded', title: '已加载会话' })] });
    const caps = await vi.mocked(h.rpc.connect).getMockImplementation()!('', '');
    let finishConnect!: () => void;
    vi.mocked(h.rpc.connect).mockImplementationOnce(() => new Promise(resolve => {
      finishConnect = () => resolve(caps);
    }));
    vi.spyOn(h.view as unknown as { resolveVaultPath: () => Promise<string> }, 'resolveVaultPath')
      .mockResolvedValue(vaultDir);
    await h.view.onOpen();
    await waitUntil(() => typeof finishConnect === 'function');
    expect(h.store.getSnapshot().connectionPhase).toBe('connecting');
    (h.view as unknown as { togglePopover: (target: 'history') => void }).togglePopover('history');
    await flush();
    await flush();
    const popover = h.root.querySelector('.t3c-history-popover')!;
    expect(popover.hidden).toBe(false);
    expect(popover.textContent).toContain('正在读取会话');
    expect(h.rpc.listThreads).not.toHaveBeenCalled();
    finishConnect();
    await waitReady(h.view);
    await waitUntil(() => popover.textContent!.includes('已加载会话'));
    expect(h.rpc.listThreads).toHaveBeenCalledTimes(1);
    await h.view.onClose();
  });

  it('loads older settled threads from the sidebar with loading, error, and retry states (#36)', async () => {
    const olderThread = makeThread({
      threadId: 'th-old',
      title: '更早会话',
      status: 'completed',
      settled: true,
      settledAt: '2026-11-20T00:00:00.000Z',
      updatedAt: '2026-11-21T00:00:00.000Z',
    });
    const h = createRpcHarness({
      threads: [makeThread({ threadId: 'th-recent', title: '最近会话', updatedAt: '2026-12-16T00:00:00Z' })],
      loadOlderThreads: async () => {
        const page = { snapshotSequence: 150, threads: [olderThread], counts: [{ projectId: 'proj-1', count: 1 }] };
        h.store.setThreads([...h.store.getSnapshot().threads, olderThread]);
        h.store.setOlderSettled({ before: '2026-11-20T00:00:00.000Z', asOfSequence: 150, count: 1 });
        return page;
      },
    });
    await h.view.onOpen();
    await waitReady(h.view);
    h.store.setOlderSettled({ before: '2026-12-07T00:00:00.000Z', asOfSequence: 100, count: 2 });
    FakeResizeObserver.instances.at(-1)!.trigger(700);
    await flush();

    const btn = h.root.querySelector('.t3c-wide-list')!.querySelector('.t3c-load-older-btn')!;
    expect(btn.textContent).toContain('还有 2 条');
    btn.click();
    await waitUntil(() => h.root.querySelector('.t3c-wide-list')!.textContent.includes('更早会话'));
    await waitUntil(() => h.root.querySelector('.t3c-load-older-btn')?.textContent.includes('还有 1 条') === true);
    expect(h.loadOlder).toHaveBeenCalledWith({ before: '2026-12-07T00:00:00.000Z', limit: 20 });
    expect(h.root.querySelector('.t3c-load-older-btn')!.textContent).toContain('还有 1 条');

    h.loadOlder!.mockRejectedValueOnce(new Error('网络错误'));
    h.root.querySelector('.t3c-load-older-btn')!.click();
    await waitUntil(() => h.root.querySelector('.t3c-older-error') !== null);
    expect(h.root.querySelector('.t3c-older-error')!.textContent).toContain('网络错误');
    expect(h.root.querySelector('.t3c-load-older-btn')!.textContent).toContain('重试加载更早会话');
    await h.view.onClose();
  });

  it('marks the selected model, pressed states, and missing-model hint in the popover (#37)', async () => {
    const providers: ProviderDescriptor[] = [{
      instanceId: 'codex',
      driver: 'codex',
      displayName: 'Codex',
      enabled: true,
      installed: true,
      status: 'ready',
      reportsContextWindow: true,
      supportedRuntimeModes: ['approval-required', 'full-access'],
      showInteractionModeToggle: true,
      quota: { status: 'unsupported', reason: 'unsupported', windows: [] },
      models: [{
        providerId: 'codex',
        slug: 'gpt-6-astra',
        name: 'GPT-6 Astra',
        isDefault: true,
        reasoningOption: {
          id: 'reasoningEffort',
          type: 'select',
          label: 'Reasoning',
          options: [{ id: 'high', label: 'High', isDefault: true }],
        },
        extraOptions: [],
      }],
    }];
    const h = createRpcHarness({ providers, settings: { model: 'gpt-6-astra', modelPresets: 'codex | gpt-6-astra' } });
    await h.view.onOpen();
    await waitReady(h.view);
    FakeResizeObserver.instances.at(-1)!.trigger(280);
    h.root.querySelector('.t3c-model-chip')!.click();

    const rows = h.root.querySelectorAll('.t3c-mp-model-row');
    expect(rows[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(rows[0]!.hasClass('is-selected')).toBe(true);
    expect(rows[0]!.querySelector('.t3c-mp-check')?.textContent).toBe('✓');
    expect(h.root.querySelectorAll('.t3c-mp-effort-row').every(b => b.getAttribute('aria-pressed') !== null)).toBe(true);
    expect(h.root.querySelector('.t3c-mp-missing')).toBeNull();
    await h.view.onClose();

    const missing = createRpcHarness({ providers, settings: { model: 'ghost-model', modelPresets: 'codex | ghost-model' } });
    await missing.view.onOpen();
    await waitReady(missing.view);
    missing.root.querySelector('.t3c-model-chip')!.click();
    expect(missing.root.querySelector('.t3c-mp-missing')?.textContent).toContain('ghost-model');
    expect(missing.root.querySelector('.t3c-mp-missing')?.textContent).toContain('未在目录中找到');
    await missing.view.onClose();
  });

  it('gives the permission chip an accessible name and explains the new-session default permission (#38)', async () => {
    const thread = makeThread({ threadId: 'th-perm', runtimeMode: 'approval-required' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    rpcMocks.readThread.mockResolvedValue({ thread, messages: [] });
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    FakeResizeObserver.instances.at(-1)!.trigger(280);

    const chip = root.querySelector('.t3c-perm-chip')!;
    expect(chip.getAttribute('aria-label')).toBe('运行权限：需要审批');
    expect(chip.title).toBe(chip.getAttribute('aria-label'));
    chip.click();
    const popover = root.querySelector('.t3c-perm-popover')!;
    expect(popover.textContent).toContain('运行权限需要审批');

    await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
    await flush();
    const activeChip = root.querySelector('.t3c-perm-chip')!;
    expect(activeChip.getAttribute('aria-label')).toBe('运行权限：需要审批');
    activeChip.click();
    expect(root.querySelector('.t3c-perm-popover')!.textContent).toContain('当前生效');
    await view.onClose();
  });

  it('defaults new sessions to approval-required and allows free runtime mode selection in the bound Vault', async () => {
    const h = createRpcHarness({ threads: [] });
    await h.view.onOpen();
    await waitReady(h.view);
    expect(h.root.querySelector('.t3c-perm-chip')?.textContent).toContain('需审批');
    expect(h.root.querySelector('.t3c-perm-chip')?.getAttribute('aria-label')).toBe('运行权限：需要审批');
    expect(h.root.querySelector('.t3c-workspace-scope')).toBeNull();

    h.root.querySelector('.t3c-perm-chip')!.click();
    expect(h.root.querySelector('.t3c-perm-lock-banner')).toBeNull();
    const rows = h.root.querySelectorAll('.t3c-perm-row');
    const autoRow = rows.find(row => {
      const title = row.querySelector('.t3c-perm-row-title')?.textContent ?? '';
      return title.includes('自动') && !title.includes('接受');
    })!;
    expect(autoRow.tagName).toBe('BUTTON');
    expect(autoRow.disabled).toBe(false);
    autoRow.click();
    await flush();
    expect(h.root.querySelector('.t3c-perm-chip')?.textContent).toContain('自动');
    expect(h.root.querySelector('.t3c-perm-chip')?.getAttribute('aria-label')).toBe('运行权限：自动');
    expect(h.root.querySelector('.t3c-perm-popover')?.textContent).toContain('新会话使用');

    const draft = h.root.querySelector('.t3c-textarea')!;
    draft.value = 'hello vault';
    draft.dispatchEvent(new FakeEvent('input'));
    h.root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => (h.rpc.sendMessage as unknown as { mock: { calls: unknown[][] } }).mock.calls.length > 0);
    expect((h.rpc.sendMessage as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]![0]).toMatchObject({ runtimeMode: 'auto' });
    await h.view.onClose();
  });

  it('allows sending directly on an existing non-approval thread in the bound Vault', async () => {
    const autoThread = makeThread({ threadId: 'th-auto-vault', runtimeMode: 'auto', projectId: 'proj-1' });
    const detail = {
      thread: autoThread,
      messages: [],
      turnItems: [],
      runtimeRequests: [],
      contextUsage: { status: 'unknown' as const },
      runIds: [],
      lastSequence: 0,
      synchronized: true,
    };
    const h = createRpcHarness({ threads: [autoThread], detail });
    await h.view.onOpen();
    await waitReady(h.view);
    await (h.view as unknown as { switchThread: (thread?: CliThread) => Promise<void> }).switchThread(autoThread);
    await flush();
    const draft = h.root.querySelector('.t3c-textarea')!;
    draft.value = '继续自动模式';
    draft.dispatchEvent(new FakeEvent('input'));
    const sendBtn = h.root.querySelector('.t3c-send-btn')!;
    expect(sendBtn.disabled).toBe(false);
    sendBtn.click();
    await waitUntil(() => (h.rpc.sendMessage as unknown as { mock: { calls: unknown[][] } }).mock.calls.length > 0);
    expect((h.rpc.sendMessage as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]![0]).toMatchObject({ runtimeMode: 'auto' });
    await h.view.onClose();
  });

  async function mentionWorkspace(paths: string[], read: (path: string) => Promise<string> = async () => '') {
    const h = setupView();
    const files = paths.map(path => {
      const name = path.split('/').pop()!;
      return { path, name, basename: name.slice(0, -3), extension: 'md' };
    });
    Object.assign(h.app.vault, {
      getMarkdownFiles: () => files,
      cachedRead: (file: { path: string }) => read(file.path),
    });
    await h.view.onOpen();
    await waitReady(h.view);
    const draft = h.root.querySelector('.t3c-textarea')!;
    const input = (value: string, data = value.slice(-1)) => {
      draft.value = value;
      draft.selectionStart = draft.selectionEnd = value.length;
      draft.dispatchEvent(new FakeEvent('input', { data }));
    };
    const press = (key: string, extra: Partial<FakeEvent> = {}) => {
      const event = new FakeEvent('keydown', { key, ...extra });
      draft.dispatchEvent(event);
      return event;
    };
    const rows = () => h.root.querySelectorAll('.t3c-mention-item');
    return { ...h, files, draft, input, press, rows };
  }

  it('R2 mentions after Chinese punctuation keep the preceding prose', async () => {
    const h = await mentionWorkspace(['华东/春季计划.md']);
    h.input('请对照：@');
    h.input('请对照：@春季');
    expect(h.rows()).toHaveLength(1);
    h.press('Enter');
    expect(h.draft.value).toBe('请对照：');
    expect(h.root.querySelector('.t3c-context-chip')?.textContent).toContain('华东/春季计划.md');
    await h.view.onClose();
  });

  it('R2 completes a file name with embedded spaces while typing', async () => {
    const h = await mentionWorkspace(['Project Alpha.md', 'Project Bravo.md']);
    h.input('@');
    h.input('@Project');
    h.input('@Project ');
    h.input('@Project A');
    expect(h.rows().map(row => row.getAttribute('data-path'))).toEqual(['Project Alpha.md']);
    h.press('Enter');
    expect(h.draft.value).toBe('');
    await h.view.onClose();
  });

  it('R2 shows the matching Property in the local picker without sharing its value on send', async () => {
    const h = await mentionWorkspace(['春季计划.md', '秋季计划.md']);
    Object.assign(h.app, { metadataCache: { getFileCache: (file: { basename: string }) =>
      ({ frontmatter: file.basename === '春季计划' ? { project: '甲方' } : { partner: '甲方' } }) } });
    h.input('@');
    h.input('@甲方');
    expect(h.rows().map(row => row.textContent).join(' ')).toContain('属性：project:甲方');
    h.press('Enter');
    h.input('总结附件');
    h.root.querySelector('.t3c-send-btn')!.click();
    const send = vi.mocked(h.defaultRpc.sendMessage);
    await waitUntil(() => send.mock.calls.length > 0);
    expect(send.mock.calls[0]![0].text).not.toContain('甲方');
    await h.view.onClose();
  });

  it('R2 ranks an exact project name ahead of a body hit in the current minutes', async () => {
    const h = await mentionWorkspace(['00-Inbox/note.md', '华东/春季计划.md'],
      async path => path.includes('note') ? '跟进 [[春季计划]]' : '');
    h.input('@');
    h.input('@春季计划');
    await flush();
    expect(h.rows().map(row => row.getAttribute('data-path'))).toEqual(['华东/春季计划.md', '00-Inbox/note.md']);
    await h.view.onClose();
  });

  it('R2 keeps the keyboard choice when a late body result reranks two names', async () => {
    let resolve!: (value: string) => void;
    const late = new Promise<string>(done => { resolve = done; });
    const h = await mentionWorkspace(['a/Alpha.md', 'b/Alpha.md'], async path => path.startsWith('b') ? late : '');
    h.input('@');
    h.input('@Alpha');
    h.press('ArrowDown');
    expect(h.rows()[1]?.getAttribute('data-path')).toBe('b/Alpha.md');
    resolve('Alpha');
    await flush();
    h.press('Enter');
    expect(h.root.querySelector('.t3c-context-chip')?.textContent).toContain('b/Alpha.md');
    await h.view.onClose();
  });

  it('R2 reveals the highlighted mention after wrapping to the bottom of a long list', async () => {
    const h = await mentionWorkspace(Array.from({ length: 14 }, (_, i) => '会议/' + i + '.md'));
    h.input('@');
    h.press('ArrowUp');
    expect(h.rows().at(-1)?.lastScrollOptions).toEqual({ block: 'nearest' });
    await h.view.onClose();
  });

  it('R2 lets the composer select lines with Shift and arrows during mention search', async () => {
    const h = await mentionWorkspace(['A.md', 'B.md']);
    h.input('改写\n@');
    expect(h.press('ArrowUp', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(h.rows()[0]?.getAttribute('aria-selected')).toBe('true');
    await h.view.onClose();
  });

  it('R2 refreshes a deleted choice without consuming the mention or sending', async () => {
    const h = await mentionWorkspace(['A.md', 'B.md']);
    h.input('参考 @');
    const gone = h.rows()[0]!.getAttribute('data-path');
    h.files.splice(h.files.findIndex(file => file.path === gone), 1);
    h.press('Enter');
    expect(h.draft.value).toBe('参考 @');
    expect(h.rows().map(row => row.getAttribute('data-path'))).not.toContain(gone);
    expect(h.defaultRpc.sendMessage).not.toHaveBeenCalled();
    await h.view.onClose();
  });

  it('R2 restores a dismissed selection when the same range contains new text', async () => {
    const { app, root, doc, view } = setupView({ includeNote: true });
    const md = app.workspace.getMostRecentLeaf()!.view as MarkdownView;
    md.editor.getSelection = () => '周五发货';
    md.editor.getCursor = side => ({ line: 5, ch: side === 'from' ? 0 : 4 });
    await view.onOpen();
    await waitReady(view);
    const range = root.querySelector('.t3c-selection-range')!;
    range.click();
    expect(range.hidden).toBe(true);
    md.editor.getSelection = () => '周日发货';
    doc.dispatchEvent(new FakeEvent('selectionchange'));
    expect(range.hidden).toBe(false);
    expect(range.title).toContain('周日发货');
    await view.onClose();
  });

  it('R2 blocks stale anchors after a heading edit and recovers when restored', async () => {
    const { view, app, root, defaultRpc } = setupView();
    const path = '资料/待整理.md';
    const file = { path, name: '待整理.md', basename: '待整理', extension: 'md' };
    Object.assign(app.vault, { getMarkdownFiles: () => [file] });
    const cache = { headings: [{ heading: '初稿' }], blocks: { old: {} } };
    Object.assign(app, { metadataCache: { getFileCache: () => cache } });
    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as {
      activeTab: { anchoredRefs: unknown[] };
      rebuildContextPack(): Promise<{ unavailableCount: number }>;
    };
    state.activeTab.anchoredRefs = [{ path, kind: 'section', anchor: '初稿' }, { path, kind: 'block', anchor: 'old' }];
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = '比较修订';
    draft.dispatchEvent(new FakeEvent('input'));
    expect((await state.rebuildContextPack()).unavailableCount).toBe(0);
    Object.assign(cache, { headings: [{ heading: '定稿' }], blocks: {} });
    expect((await state.rebuildContextPack()).unavailableCount).toBe(2);
    expect(root.querySelector('.t3c-send-btn')!.disabled).toBe(true);
    expect(defaultRpc.sendMessage).not.toHaveBeenCalled();
    Object.assign(cache, { headings: [{ heading: '初稿' }], blocks: { old: {} } });
    expect((await state.rebuildContextPack()).unavailableCount).toBe(0);
    expect(root.querySelector('.t3c-send-btn')!.disabled).toBe(false);
    await view.onClose();
  });

  it('opens an input-only @ at a token boundary without triggering on email or composition', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const draft = root.querySelector('.t3c-textarea')!;
    const panel = root.querySelector('.t3c-mention-popover')!;
    const insert = (value: string, isComposing = false) => {
      draft.value = value;
      draft.selectionStart = draft.selectionEnd = value.length;
      draft.dispatchEvent(new FakeEvent('input', { data: '@', isComposing }));
    };
    insert('team@');
    expect(panel.hidden).toBe(true);
    insert('请看 @', true);
    expect(panel.hidden).toBe(true);
    insert('请看 @');
    expect(panel.hidden).toBe(false);
    draft.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    draft.dispatchEvent(new FakeEvent('keyup', { key: 'Escape' }));
    expect(panel.hidden).toBe(true);
    await view.onClose();
  });

  it.each(['Enter', 'Tab'])('leaves Shift+%s to the editor while @ suggestions are open', async key => {
    const { view, root, app, defaultRpc } = setupView();
    const file = { path: 'Other.md', basename: 'Other', name: 'Other.md' };
    Object.assign(app.vault, { getMarkdownFiles: () => [file] });
    await view.onOpen();
    await waitReady(view);
    const draft = root.querySelector('.t3c-textarea')!;
    draft.dispatchEvent(new FakeEvent('keydown', { key: '@' }));
    draft.value = '@';
    draft.selectionStart = draft.selectionEnd = 1;
    draft.dispatchEvent(new FakeEvent('input'));
    expect(root.querySelectorAll('.t3c-mention-item')).toHaveLength(1);
    const event = new FakeEvent('keydown', { key, shiftKey: true });
    draft.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(draft.value).toBe('@');
    expect(root.querySelectorAll('.t3c-context-chip')).toHaveLength(0);
    expect(defaultRpc.sendMessage).not.toHaveBeenCalled();
    await view.onClose();
  });

  it('opens an inline @ mention popover with filtering, keyboard selection, dedupe and draft cleanup (#40)', async () => {
    const { view, root, doc, app } = setupView();
    const currentFile = { path: '00-Inbox/note.md', name: 'note.md', basename: 'note' };
    const otherFile = { path: 'Other.md', name: 'Other.md', basename: 'Other' };
    const zetaFile = { path: 'Zeta.md', name: 'Zeta.md', basename: 'Zeta' };
    (app.vault as unknown as { getMarkdownFiles: () => unknown[] }).getMarkdownFiles = () => [zetaFile, otherFile, currentFile];
    await view.onOpen();
    await waitReady(view);

    const draft = root.querySelector('.t3c-textarea')!;
    const popover = root.querySelector('.t3c-mention-popover')!;
    const combobox = draft.parentElement!;
    expect(combobox.getAttribute('role')).toBe('combobox');
    expect(combobox.getAttribute('aria-label')).toBe('消息');
    expect(combobox.getAttribute('aria-autocomplete')).toBe('list');
    expect(combobox.getAttribute('aria-controls')).toBe('t3c-mention-list');
    expect(combobox.getAttribute('aria-expanded')).toBe('false');
    expect(draft.getAttribute('aria-expanded')).toBeNull();
    const openAtStart = () => {
      draft.value = '';
      draft.selectionStart = 0;
      draft.selectionEnd = 0;
      draft.dispatchEvent(new FakeEvent('keydown', { key: '@' }));
      draft.value = '@';
      draft.selectionStart = 1;
      draft.selectionEnd = 1;
      draft.dispatchEvent(new FakeEvent('input'));
    };
    openAtStart();
    expect(popover.hidden).toBe(false);
    expect(combobox.getAttribute('aria-expanded')).toBe('true');
    expect(combobox.getAttribute('aria-activedescendant')).toBe('t3c-mention-opt-0');
    let items = root.querySelectorAll('.t3c-mention-item');
    expect(items).toHaveLength(3);
    expect(items[0]!.getAttribute('id')).toBe('t3c-mention-opt-0');
    expect(items[0]!.getAttribute('data-path')).toBe('00-Inbox/note.md');
    expect(items[0]!.textContent).toContain('最近访问');
    expect(items[0]!.textContent).toContain('当前笔记');
    expect(items[0]!.getAttribute('aria-selected')).toBe('true');

    draft.value = '@oth';
    draft.selectionStart = 4;
    draft.selectionEnd = 4;
    draft.dispatchEvent(new FakeEvent('input'));
    items = root.querySelectorAll('.t3c-mention-item');
    expect(items).toHaveLength(1);
    expect(items[0]!.getAttribute('data-path')).toBe('Other.md');
    draft.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    expect(popover.hidden).toBe(true);
    expect(draft.value).toBe('');
    expect(doc.activeElement).toBe(draft);
    expect(root.querySelectorAll('.t3c-context-chip').map(chip => chip.textContent)).toEqual(['Other.md ×']);

    // Duplicate attachment excluded; arrow navigation wraps and Escape closes while keeping text.
    openAtStart();
    items = root.querySelectorAll('.t3c-mention-item');
    expect(items).toHaveLength(2);
    expect(items.some(item => item.getAttribute('data-path') === 'Other.md')).toBe(false);
    draft.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowDown' }));
    items = root.querySelectorAll('.t3c-mention-item');
    expect(items[1]!.getAttribute('aria-selected')).toBe('true');
    expect(combobox.getAttribute('aria-activedescendant')).toBe('t3c-mention-opt-1');
    draft.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowUp' }));
    items = root.querySelectorAll('.t3c-mention-item');
    expect(items[0]!.getAttribute('aria-selected')).toBe('true');
    draft.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(popover.hidden).toBe(true);
    expect(combobox.getAttribute('aria-expanded')).toBe('false');
    expect(combobox.getAttribute('aria-activedescendant')).toBeNull();
    expect(draft.value).toBe('@');

    // Moving the caret before '@' (keyup/click) closes the stale mention list.
    openAtStart();
    expect(popover.hidden).toBe(false);
    draft.selectionStart = 0;
    draft.selectionEnd = 0;
    draft.dispatchEvent(new FakeEvent('keyup'));
    expect(popover.hidden).toBe(true);

    // No match: Enter dismisses the popover without clearing the draft or sending.
    openAtStart();
    draft.value = '@zzz';
    draft.selectionStart = 4;
    draft.selectionEnd = 4;
    draft.dispatchEvent(new FakeEvent('input'));
    expect(root.querySelectorAll('.t3c-mention-item')).toHaveLength(0);
    expect(draft.getAttribute('aria-activedescendant')).toBeNull();
    draft.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    expect(popover.hidden).toBe(true);
    expect(draft.value).toBe('@zzz');

    // Whitespace ends the mention token.
    draft.value = '@ ';
    draft.selectionStart = 2;
    draft.selectionEnd = 2;
    draft.dispatchEvent(new FakeEvent('input'));
    expect(popover.hidden).toBe(true);
    await view.onClose();
  });

  it('copies only the visible user prompt and rendered assistant body, retaining whole Markdown copy', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const { text } = composeContextMessage('用户问题', [{
      ref: { kind: 'selection', path: 'Hidden.md' }, content: 'private selection', retrievalReason: ['selection'],
    }]);
    const messages = [
      { id: 'u', role: 'user', text, streaming: false },
      { id: 'a', role: 'assistant', text: '# 标题', streaming: false },
    ];
    const state = view as unknown as { activeTab: { messages: unknown[] }; renderMessages: (input: unknown[]) => void };
    state.activeTab.messages = messages;
    state.renderMessages(messages);
    await flush();
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const buttons = root.querySelectorAll('.t3c-msg-copy-action');
    expect(buttons).toHaveLength(2);
    buttons[0].click();
    buttons[1].click();
    root.querySelector('[aria-label="复制整条回复 Markdown"]')!.click();
    await flush();
    expect(writeText.mock.calls).toEqual([['用户问题'], ['标题'], ['# 标题']]);
    writeText.mockRejectedValueOnce(new Error('clipboard denied'));
    buttons[0].click();
    await flush();
    expect((Notice as unknown as { messages: string[] }).messages.at(-1)).toContain('复制失败');
    await view.onClose();
  });

  async function reviewWorkspace() {
    const h = await projectWorkspace();
    const state = h.view as unknown as {
      activeTab: SessionTabState;
      renderMessages(messages: SessionTabState['messages']): void;
      switchThread(thread: CliThread): Promise<void>;
    };
    const open = vi.spyOn(EditReviewModal.prototype, 'open').mockImplementation(() => {});
    const proposal = { kind: 'insert-section', path: '周会.md', anchor: { type: 'heading', value: '决议' }, after: '周五交付' };
    const fence = ['```t3c-edit', JSON.stringify(proposal), '```'].join('\n');
    const render = (first: string) => {
      state.activeTab.messages = [first, '请核对期限。'].map((text, index) =>
        ({ role: 'assistant', id: String(index), streaming: false, text }));
      state.renderMessages(state.activeTab.messages);
    };
    const review = () => h.root.querySelector('[aria-label="审阅 1 个编辑提案"]');
    h.app.vault.cachedRead = async () => '# 决议\n待确认';
    h.state.plugin.appendEditAudit = vi.fn(async () => undefined);
    h.state.plugin.recordKnowledgeOutput = vi.fn(async () => undefined);
    const write = vi.fn(async (_file: { path: string }, change: (content: string) => string) => change('# 决议\n待确认'));
    Object.assign(h.app.vault, { process: write });
    render(fence);
    const openReview = async () => {
      review()!.click();
      await waitUntil(() => open.mock.calls.length === 1);
      const modal = open.mock.instances[0] as unknown as {
        callbacks: EditReviewCallbacks;
        proposals: Parameters<EditReviewCallbacks['apply']>[0][];
      };
      return { callbacks: modal.callbacks, proposal: modal.proposals[0]! };
    };
    return {
      ...h,
      open,
      openReview,
      write,
      fence,
      render,
      review,
      switchToNewThread: () => state.switchThread(makeThread({ threadId: 'another' })),
    };
  }

  it('R2 drops obsolete review actions when the first paragraph of a multi-part answer changes', async () => {
    const h = await reviewWorkspace();
    expect(h.review()).not.toBeNull();
    h.render('已经取消本次编辑。');
    expect(h.review()).toBeNull();
    h.render(h.fence);
    expect(h.review()).not.toBeNull();
    await h.view.onClose();
  });

  it('R2 cancels late edit review when the user has opened another conversation', async () => {
    const h = await reviewWorkspace();
    let resume!: (text: string) => void;
    h.app.vault.cachedRead = () => new Promise<string>(resolve => { resume = resolve; });
    h.review()!.click();
    await waitUntil(() => Boolean(resume));
    await h.switchToNewThread();
    resume('# 决议\n待确认');
    await flush();
    expect(h.open).not.toHaveBeenCalled();
    await h.view.onClose();
  });

  it('R2 drops an edit review prepared while a new tab opens on the same note', async () => {
    const h = await reviewWorkspace();
    let resume!: (text: string) => void;
    h.app.vault.cachedRead = () => new Promise<string>(resolve => { resume = resolve; });
    h.review()!.click();
    await waitUntil(() => Boolean(resume));
    h.root.querySelector('[aria-label="新开标签页"]')!.click();
    resume('# 决议\n待确认');
    await flush();
    expect(h.open).not.toHaveBeenCalled();
    await h.view.onClose();
  });

  it.each(['标签', '会话', '笔记'])('R2 invalidates an open review after switching %s', async target => {
    const h = await reviewWorkspace();
    const { callbacks, proposal } = await h.openReview();
    if (target === '标签') h.root.querySelector('[aria-label="新开标签页"]')!.click();
    if (target === '会话') await h.switchToNewThread();
    if (target === '笔记') h.md.file = h.files[1] as never;
    await expect(callbacks.apply(proposal)).rejects.toThrow(target);
    await expect(callbacks.prepareAgain!(proposal)).rejects.toThrow(target);
    callbacks.reject(proposal);
    expect(h.write).not.toHaveBeenCalled();
    expect(h.state.plugin.appendEditAudit).not.toHaveBeenCalled();
    expect(h.state.plugin.recordKnowledgeOutput).not.toHaveBeenCalled();
    await h.view.onClose();
  });

  it('R2 records a committed edit on the original thread if the next conversation opens before acknowledgement', async () => {
    const h = await reviewWorkspace();
    h.tab.threadId = 'original';
    const { callbacks, proposal } = await h.openReview();
    h.write.mockImplementationOnce(async (_file, change) => {
      const result = change('# 决议\n待确认');
      await h.switchToNewThread();
      return result;
    });
    await callbacks.apply(proposal);
    expect(h.write).toHaveBeenCalledOnce();
    expect(h.state.plugin.recordKnowledgeOutput).toHaveBeenCalledWith('original', '周会.md', 'note');
    await h.view.onClose();
  });

  it('R2 aborts before the atomic edit when the conversation changes while waiting on the file', async () => {
    const h = await reviewWorkspace();
    const { callbacks, proposal } = await h.openReview();
    h.write.mockImplementationOnce(async (_file, change) => {
      await h.switchToNewThread();
      return change('# 决议\n待确认');
    });
    await expect(callbacks.apply(proposal)).rejects.toThrow('会话');
    expect(h.state.plugin.recordKnowledgeOutput).not.toHaveBeenCalled();
    await h.view.onClose();
  });

  it('R2 informs the writer when a rejected proposal cannot be recorded in the audit', async () => {
    const h = await reviewWorkspace();
    const failed = Promise.reject(new Error('本地保存失败'));
    void failed.catch(() => undefined);
    h.state.plugin.appendEditAudit = vi.fn(() => failed);
    const { callbacks, proposal } = await h.openReview();
    callbacks.reject(proposal);
    await flush();
    expect((Notice as unknown as { messages: string[] }).messages.at(-1)).toContain('审计');
    await h.view.onClose();
  });

  it('preserves a cross-row selection made during async render and flushes only the last update', async () => {
    const { view, doc, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as { renderMessages: (input: unknown[]) => void };
    const render = (text: string) => state.renderMessages([{ id: 'a', role: 'assistant', text, streaming: false }]);
    render('原始内容');
    await flush();
    const body = root.querySelector('.t3c-markdown')!;
    const original = body.firstChild;
    let selected = false;
    Object.defineProperty(doc, 'getSelection', { value: () => ({
      rangeCount: 1, isCollapsed: !selected, anchorNode: root, focusNode: root,
      containsNode: (el: unknown) => selected && (el === body || el === body.parentElement?.parentElement),
    }) });
    const renderer = MarkdownRenderer.render;
    let finish!: () => void;
    vi.spyOn(MarkdownRenderer, 'render').mockImplementationOnce(async (...args) => {
      await new Promise<void>(resolve => { finish = resolve; });
      await renderer(...args);
    });
    render('异步内容');
    selected = true;
    finish();
    await flush();
    expect(body.firstChild).toBe(original);
    render('中间内容');
    render('最终内容');
    await flush();
    expect(body.textContent).toBe('原始内容');
    selected = false;
    doc.dispatchEvent(new FakeEvent('selectionchange'));
    await flush();
    expect(body.textContent).toBe('最终内容');
    selected = true;
    render('stale');
    render('');
    selected = false;
    doc.dispatchEvent(new FakeEvent('selectionchange'));
    await flush();
    expect(body.textContent).toBe('');
    await view.onClose();
  });

  it('groups consecutive assistant paragraphs into whole-reply actions and expands turn item details (#41)', async () => {
    const thread = makeThread({ threadId: 'th-multi', title: '多段回复' });
    const detail: ThreadDetail = {
      thread,
      messages: [
        { id: 'u1', role: 'user', text: '问题', streaming: false },
        { id: 'a1', role: 'assistant', text: '第一段', streaming: false },
        { id: 'a2', role: 'assistant', text: '第二段', streaming: false },
      ],
      turnItems: [
        { id: 'ti-1', type: 'reasoning', title: 'Thinking', status: 'completed', body: '考虑中' },
        { id: 'ti-2', type: 'command_execution', title: 'Run tests', status: 'completed', detail: 'npm test', body: 'all green' },
      ],
      runtimeRequests: [],
      contextUsage: { status: 'unknown' },
      runIds: ['run-1'],
      lastSequence: 5,
      synchronized: true,
    };
    const h = createRpcHarness({ threads: [thread], detail });
    await h.view.onOpen();
    await waitReady(h.view);
    await (h.view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
    await waitUntil(() => h.root.querySelectorAll('.t3c-msg').length === 3);
    await flush();

    const rows = h.root.querySelectorAll('.t3c-msg');
    expect(rows[1]!.querySelector('.t3c-msg-actions')).toBeNull();
    const actions = rows[2]!.querySelector('.t3c-msg-actions');
    expect(actions).not.toBeNull();

    const editor = (h.app.workspace.getMostRecentLeaf(h.app.workspace.rootSplit)!.view as unknown as MarkdownView).editor;
    const replaceSpy = vi.spyOn(editor, 'replaceRange');
    actions!.querySelector('[aria-label="插入整条回复到当前光标处"]')!.click();
    await flush();
    expect(replaceSpy).toHaveBeenCalledWith('第一段\n\n第二段', expect.anything());

    let pills = h.root.querySelectorAll('.t3c-turn-pill');
    expect(pills).toHaveLength(2);
    expect(pills[0]!.tagName).toBe('BUTTON');
    expect(pills[0]!.getAttribute('aria-expanded')).toBe('false');
    expect(h.root.querySelectorAll('.t3c-turn-detail')[0]!.hidden).toBe(true);
    pills[0]!.focus();
    pills[0]!.click();
    pills = h.root.querySelectorAll('.t3c-turn-pill');
    expect(pills[0]!.getAttribute('aria-expanded')).toBe('true');
    expect(h.doc.activeElement?.getAttribute('data-item-id')).toBe('ti-1');
    const details = h.root.querySelectorAll('.t3c-turn-detail');
    expect(details[0]!.hidden).toBe(false);
    expect(details[0]!.textContent).toContain('考虑中');
    pills[1]!.click();
    const nextDetails = h.root.querySelectorAll('.t3c-turn-detail');
    expect(nextDetails[1]!.hidden).toBe(false);
    expect(nextDetails[1]!.textContent).toContain('npm test');
    expect(nextDetails[1]!.textContent).toContain('all green');
    await h.view.onClose();
  });

  it('neutralizes untrusted Markdown when inserting a whole assistant reply (BL-007)', async () => {
    const raw = '要点：![[Secret.md]]\n\n![track](https://evil.example/p.png)\n\n```dataviewjs\nawait dv.io.load("Secret.md")\n```';
    const expected = '要点：(blocked embed: Secret.md)\n\ntrack (blocked image)\n\n```text\nawait dv.io.load("Secret.md")\n```';
    const thread = makeThread({ threadId: 'th-sec', title: '安全回复' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    rpcMocks.readThread.mockResolvedValue({
      thread,
      messages: [{ role: 'user', text: '问' }, { role: 'assistant', text: raw }],
    });
    const { view, root, app } = setupView();
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    const cursor = { line: 2, ch: 4 };
    activeView.editor.getCursor = () => cursor;
    const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
    await waitUntil(() => root.querySelectorAll('.t3c-msg-actions').length === 1);
    await flush();
    const notices = (Notice as unknown as { messages: string[] }).messages;
    const before = notices.length;
    root.querySelector('[aria-label="插入整条回复到当前光标处"]')!.click();
    await flush();
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy).toHaveBeenCalledWith(expected, cursor);
    const inserted = replaceSpy.mock.calls[0]![0] as string;
    expect(inserted).not.toContain('![[Secret.md]]');
    expect(inserted).not.toContain('dataviewjs');
    expect(inserted).toContain('要点：');
    expect(notices).toHaveLength(before + 1);
    expect(notices.at(-1)).toBe('已插入当前光标处（已中性化 3 处不安全内容，Ctrl+Z 可撤销）。');
    await view.onClose();
  });

  it('neutralizes embeds, images, fences, raw HTML, unsafe links, inline Dataview, Templater and currency embeds when inserting a whole reply (BL-007)', async () => {
    const raw = [
      '要点：![[Secret]] 与 ![x](https://evil.example/p.png)',
      '',
      '```dataviewjs',
      'dv.pages()',
      '```',
      '',
      '<script>alert(1)</script> 与 [x](javascript:alert(1))',
      '',
      '[![a](https://evil.example/p.png)](https://example.com)',
      '',
      '`$= dv.pages()` 与 <% tp.file.title %>',
      '',
      '价格 $5 ![[Secret]] $10',
    ].join('\n');
    const expected = [
      '要点：(blocked embed: Secret) 与 x (blocked image)',
      '',
      '```text',
      'dv.pages()',
      '```',
      '',
      '&lt;script>alert(1)&lt;/script> 与 x (blocked link)',
      '',
      '[a (blocked image)](https://example.com)',
      '',
      '`\\$= dv.pages()` 与 &lt;% tp.file.title %>',
      '',
      '价格 $5 (blocked embed: Secret) $10',
    ].join('\n');
    const thread = makeThread({ threadId: 'th-sec-all', title: '全量安全回复' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    rpcMocks.readThread.mockResolvedValue({
      thread,
      messages: [{ role: 'user', text: '问' }, { role: 'assistant', text: raw }],
    });
    const { view, root, app } = setupView();
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    const cursor = { line: 0, ch: 0 };
    activeView.editor.getCursor = () => cursor;
    const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
    await waitUntil(() => root.querySelectorAll('.t3c-msg-actions').length === 1);
    await flush();
    const notices = (Notice as unknown as { messages: string[] }).messages;
    const before = notices.length;
    root.querySelector('[aria-label="插入整条回复到当前光标处"]')!.click();
    await flush();
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy).toHaveBeenCalledWith(expected, cursor);
    const inserted = replaceSpy.mock.calls[0]![0] as string;
    expect(inserted).not.toContain('![[Secret]]');
    expect(inserted).not.toContain('javascript:');
    expect(inserted).not.toContain('dataviewjs');
    expect(inserted).not.toContain('<script');
    expect(inserted).not.toContain('`$=');
    expect(inserted).not.toContain('<%');
    expect(inserted).toContain('要点：');
    expect(inserted).toContain('价格 $5');
    expect(inserted).toContain('`\\$= dv.pages()`');
    expect(inserted).toContain('&lt;% tp.file.title %>');
    expect(notices).toHaveLength(before + 1);
    expect(notices.at(-1)).toBe('已插入当前光标处（已中性化 10 处不安全内容，Ctrl+Z 可撤销）。');
    await view.onClose();
  });

  it('neutralizes constructs formed only after joining consecutive assistant paragraphs (BL-007)', async () => {
    const thread = makeThread({ threadId: 'th-join', title: '跨段回复' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    rpcMocks.readThread.mockResolvedValue({
      thread,
      messages: [
        { role: 'user', text: '问' },
        { role: 'assistant', text: '前缀 ![' },
        { role: 'assistant', text: 'alt](https://evil.example/a.png) 后缀' },
      ],
    });
    const { view, root, app } = setupView();
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    const cursor = { line: 0, ch: 0 };
    activeView.editor.getCursor = () => cursor;
    const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
    await waitUntil(() => root.querySelectorAll('.t3c-msg-actions').length === 1);
    await flush();
    const rows = root.querySelectorAll('.t3c-msg');
    expect(rows[1]!.querySelector('.t3c-msg-actions')).toBeNull();
    expect(rows[2]!.querySelector('.t3c-msg-actions')).not.toBeNull();
    const notices = (Notice as unknown as { messages: string[] }).messages;
    const before = notices.length;
    rows[2]!.querySelector('[aria-label="插入整条回复到当前光标处"]')!.click();
    await flush();
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy).toHaveBeenCalledWith('前缀 alt (blocked image) 后缀', cursor);
    expect(notices).toHaveLength(before + 1);
    expect(notices.at(-1)).toBe('已插入当前光标处（已中性化 1 处不安全内容，Ctrl+Z 可撤销）。');
    await view.onClose();
  });

  it('keeps benign whole-reply insertion byte-identical with the existing notice (BL-007)', async () => {
    const benign = '建议保留 **重点** 与 [文档](https://example.com) 和 `code` 与 $a < b$';
    const thread = makeThread({ threadId: 'th-benign', title: '良性回复' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    rpcMocks.readThread.mockResolvedValue({
      thread,
      messages: [{ role: 'user', text: '问' }, { role: 'assistant', text: benign }],
    });
    const { view, root, app } = setupView();
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    const cursor = { line: 1, ch: 2 };
    activeView.editor.getCursor = () => cursor;
    const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
    await waitUntil(() => root.querySelectorAll('.t3c-msg-actions').length === 1);
    await flush();
    const notices = (Notice as unknown as { messages: string[] }).messages;
    const before = notices.length;
    root.querySelector('[aria-label="插入整条回复到当前光标处"]')!.click();
    await flush();
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy).toHaveBeenCalledWith(benign, cursor);
    expect(notices).toHaveLength(before + 1);
    expect(notices.at(-1)).toBe('已插入当前光标处（Ctrl+Z 可撤销）。');
    expect(notices.at(-1)).not.toContain('中性化');
    await view.onClose();
  });

  it('refuses to insert an oversized whole reply and never calls replaceRange (BL-007)', async () => {
    const raw = '![[Secret.md]]\n' + 'x'.repeat(40_001);
    const thread = makeThread({ threadId: 'th-huge', title: '超长回复' });
    rpcMocks.listThreads.mockResolvedValue([thread]);
    rpcMocks.readThread.mockResolvedValue({
      thread,
      messages: [{ role: 'user', text: '问' }, { role: 'assistant', text: raw }],
    });
    const { view, root, app } = setupView();
    const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    activeView.editor.getCursor = () => ({ line: 0, ch: 0 });
    const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
    await waitUntil(() => root.querySelectorAll('.t3c-msg-actions').length === 1);
    await flush();
    const notices = (Notice as unknown as { messages: string[] }).messages;
    const before = notices.length;
    root.querySelector('[aria-label="插入整条回复到当前光标处"]')!.click();
    await flush();
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(notices).toHaveLength(before + 1);
    expect(notices.at(-1)).toBe('回复超过 40,000 字符，未插入；请复制后分段插入。');
    expect(notices.at(-1)).not.toContain('已插入');
    await view.onClose();
  });

  it('switches composer placeholder by layout and keeps shortcut hints readable (#43)', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const draft = root.querySelector('.t3c-textarea')!;
    const ro = FakeResizeObserver.instances.at(-1)!;
    ro.trigger(280);
    expect(draft.placeholder).toBe('输入消息，@ 引用笔记');
    expect(draft.title).toContain('Enter 发送');
    expect(draft.title).toContain('@ 引用笔记');
    ro.trigger(720);
    expect(draft.placeholder).toBe('输入消息，@ 引用笔记');
    expect(draft.placeholder).not.toContain('Shift+Enter');
    expect(draft.placeholder).toContain('@ 引用笔记');
    const replySearch = root.querySelector('.t3c-rp-search')!;
    expect(replySearch.getAttribute('placeholder')).toBe('搜索历史回复…');
    expect(replySearch.getAttribute('aria-label')).toBe('搜索历史回复（正文、会话标题或模型）');
    await view.onClose();
  });

  it('bounds Skills/capabilities popovers, exposes close buttons, and focuses the current workspace (#68 #73 #77)', async () => {
    const providers: ProviderDescriptor[] = [{
      instanceId: 'codex',
      driver: 'codex',
      displayName: 'Codex',
      enabled: true,
      installed: true,
      status: 'ready',
      reportsContextWindow: true,
      supportedRuntimeModes: ['approval-required'],
      showInteractionModeToggle: false,
      quota: { status: 'unsupported', reason: 'unsupported', windows: [] },
      models: [],
      workspaceSnapshots: [
        { cwd: 'C:\\Users\\tester\\other\\project', skillCount: 2, slashCommandCount: 1 },
        { cwd: vaultDir, skillCount: 5, slashCommandCount: 2 },
      ],
    } as ProviderDescriptor];
    const h = createRpcHarness({ providers });
    await h.view.onOpen();
    await waitReady(h.view);

    h.root.querySelectorAll('button').find(b => b.getAttribute('aria-label') === 'T3 能力边界')!.click();
    await flush();
    const capabilities = h.root.querySelector('.t3c-capabilities-popover')!;
    expect(capabilities.hidden).toBe(false);
    expect(capabilities.querySelector('.t3c-popover-close')).not.toBeNull();
    expect(capabilities.querySelector('.t3c-cap-snapshot')?.hasClass('is-current')).toBe(true);
    expect(capabilities.querySelector('.t3c-cap-badge')?.textContent).toBe('当前');
    expect(capabilities.querySelector('.t3c-cap-others')?.textContent).toContain('显示其他 1 个工作区');
    expect(capabilities.querySelectorAll('.t3c-cap-snapshot')).toHaveLength(2);
    const capSearch = capabilities.querySelector('.t3c-cap-search')!;
    capSearch.value = 'other';
    capSearch.dispatchEvent(new FakeEvent('input'));
    expect(capabilities.querySelectorAll('.t3c-cap-snapshot')).toHaveLength(1);
    expect(capabilities.querySelector('.t3c-cap-snapshot')?.getAttribute('title')).toContain('other');
    expect(capabilities.querySelector('.t3c-cap-others')).toBeNull();
    (capabilities.querySelector('.t3c-popover-close') as unknown as HTMLButtonElement).click();
    await flush();
    expect(capabilities.hidden).toBe(true);

    h.root.querySelectorAll('button').find(b => b.getAttribute('aria-label') === '知识工作 Skills')!.click();
    await flush();
    const skills = h.root.querySelector('.t3c-skills-popover')!;
    expect(skills.querySelector('.t3c-popover-close')).not.toBeNull();
    expect(skills.querySelectorAll('.t3c-skill-card')).toHaveLength(3);
    expect(skills.querySelectorAll('.t3c-skill-details')).toHaveLength(3);
    expect(skills.querySelector('.t3c-skill-details')?.textContent).toContain('输入、依赖与输出');
    expect(skills.querySelector('.t3c-skill-install-status')).not.toBeNull();
    await waitUntil(() => /已安装 \d\/3/.test(skills.querySelector('.t3c-skill-install-status')?.textContent ?? ''));
    await h.view.onClose();
  });

  it('shows the connected T3 runtime and plugin versions in the capabilities popover', async () => {
    const h = createRpcHarness();
    await h.view.onOpen();
    await waitReady(h.view);
    h.store.setConnection('connected-rpc', h.caps, undefined, '0.1.19-nightly.20261228.6952', 2);

    h.root.querySelectorAll('button').find(b => b.getAttribute('aria-label') === 'T3 能力边界')!.click();
    await flush();

    const diagnostics = h.root.querySelector('.t3c-connection-diagnostics');
    expect(diagnostics).not.toBeNull();
    expect(diagnostics?.textContent).toContain('T3 Code 0.1.19-nightly.20261228.6952');
    expect(diagnostics?.textContent).toContain('协议 v2');
    expect(diagnostics?.textContent).toContain('插件 0.4.1');
    expect(diagnostics?.getAttribute('aria-label')).toContain('T3 Code 0.1.19-nightly.20261228.6952');

    await h.view.onClose();
  });

  it('shows friendly Agent labels and recoverable actions for a missing default model (#69)', async () => {
    const providers: ProviderDescriptor[] = [
      {
        instanceId: 'codex',
        driver: 'codex',
        displayName: 'Codex',
        enabled: true,
        installed: true,
        status: 'ready',
        reportsContextWindow: true,
        supportedRuntimeModes: ['approval-required'],
        showInteractionModeToggle: false,
        quota: { status: 'unsupported', windows: [] },
        models: [{
          providerId: 'codex', slug: 'gpt-6-astra', name: 'GPT-6 Astra', isDefault: true,
          reasoningOption: { id: 'reasoningEffort', type: 'select', label: 'Reasoning', options: [] }, extraOptions: [],
        }],
      },
      {
        instanceId: 'claudeAgent',
        driver: 'claudeAgent',
        displayName: 'Claude',
        enabled: true,
        installed: true,
        status: 'ready',
        reportsContextWindow: true,
        supportedRuntimeModes: ['approval-required'],
        showInteractionModeToggle: false,
        quota: { status: 'unsupported', windows: [] },
        models: [{
          providerId: 'claudeAgent', slug: 'claude-sonnet-4-6', name: 'Claude Sonnet',
          reasoningOption: { id: 'effort', type: 'select', label: 'Reasoning', options: [] }, extraOptions: [],
        }],
      },
    ];
    const h = createRpcHarness({ providers, settings: { model: 'ghost-model', provider: 'codex', modelPresets: '' } });
    await h.view.onOpen();
    await waitReady(h.view);
    h.root.querySelector('.t3c-model-chip')!.click();
    const claudeBtn = h.root.querySelectorAll('.t3c-mp-agent-btn').find(b => b.getAttribute('data-provider') === 'claudeAgent')!;
    expect(claudeBtn.getAttribute('aria-label')).toBe('Claude');
    expect(claudeBtn.getAttribute('title')).toBe('Claude');
    const missing = h.root.querySelector('.t3c-mp-missing')!;
    expect(missing.textContent).toContain('ghost-model');
    expect(h.root.querySelector('.t3c-mp-recommend-btn')).not.toBeNull();
    expect(h.root.querySelector('.t3c-mp-settings-btn')?.textContent).toBe('打开设置');
    await h.view.onClose();
  });

  it('labels empty tabs distinctly, offers an overflow list, and closes on middle click (#72)', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const addBtn = root.querySelector('[aria-label="新开标签页"]')!;
    addBtn.click();
    addBtn.click();
    await flush();
    const badges = root.querySelectorAll('.t3c-tab-badge');
    expect(badges).toHaveLength(3);
    expect(badges.map(b => b.querySelector('.t3c-tab-badge-select')?.textContent)).toEqual(['新会话 1', '新会话 2', '新会话 3']);
    expect(badges.map(b => b.querySelector('.t3c-tab-badge-select')?.getAttribute('title'))).toEqual(['切换到：新会话 1', '切换到：新会话 2', '新会话 3']);
    const overflowBtn = root.querySelector('.t3c-tab-overflow-btn') as unknown as HTMLButtonElement;
    expect(overflowBtn.hidden).toBe(false);
    overflowBtn.click();
    await flush();
    const overflowRows = root.querySelectorAll('.t3c-tab-overflow-row');
    expect(overflowRows).toHaveLength(3);
    expect(overflowRows[2]!.getAttribute('aria-current')).toBe('true');
    overflowRows[0]!.click();
    await flush();
    expect(root.querySelectorAll('.t3c-tab-badge')[0]!.hasClass('is-expanded')).toBe(true);
    root.querySelectorAll('.t3c-tab-badge')[0]!.dispatchEvent(new FakeEvent('auxclick', { button: 1 }));
    expect(root.querySelectorAll('.t3c-tab-badge')).toHaveLength(2);
    await view.onClose();
  });

  async function openThreeTabs() {
    const thread = makeThread();
    const h = createRpcHarness({ threads: [thread] });
    await h.view.onOpen();
    await waitReady(h.view);
    await (h.view as unknown as { switchThread(t: CliThread): Promise<void> }).switchThread(thread);
    const add = h.root.querySelector('[aria-label="新开标签页"]')!;
    add.click();
    add.click();
    await flush();
    return {
      ...h, thread,
      tabs: () => h.root.querySelectorAll('.t3c-tab-badge-select'),
      rows: () => h.root.querySelectorAll('.t3c-tab-overflow-row'),
      overflow: h.root.querySelector('.t3c-tab-overflow-btn')!,
    };
  }

  it('keyboard navigates tabs without dropping focus to the composer', async () => {
    const { view, root, doc, tabs } = await openThreeTabs();
    const current = () => tabs().find(button => button.getAttribute('aria-current') === 'true')!;
    current().focus();
    expect(tabs().map(button => button.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
    const move = (key: string, index: number) => {
      const event = new FakeEvent('keydown', { key });
      current().dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(tabs().indexOf(current())).toBe(index);
      expect(tabs().map(b => b.getAttribute('tabindex'))).toEqual([0, 1, 2].map(i => i === index ? '0' : '-1'));
      expect(doc.activeElement === current()).toBe(true);
    };
    move('ArrowLeft', 1);
    move('ArrowRight', 2);
    move('ArrowRight', 0);
    move('ArrowLeft', 2);
    move('Home', 0);
    move('End', 2);
    tabs()[1]!.click();
    expect(doc.activeElement === root.querySelector('.t3c-textarea')).toBe(true);
    await view.onClose();
  });

  it('focuses the current overflow tab and keeps keyboard focus recoverable', async () => {
    const { view, root, doc, tabs, rows, overflow } = await openThreeTabs();
    overflow.click();
    await flush();
    expect(doc.activeElement === rows()[2]).toBe(true);
    const move = (key: string, index: number) => {
      const event = new FakeEvent('keydown', { key });
      doc.activeElement!.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(doc.activeElement === rows()[index]).toBe(true);
      expect(rows().map(row => row.getAttribute('tabindex'))).toEqual([0, 1, 2].map(i => i === index ? '0' : '-1'));
      expect(rows()[2]!.getAttribute('aria-current')).toBe('true');
    };
    move('ArrowDown', 0);
    move('ArrowUp', 2);
    move('Home', 0);
    move('End', 2);
    move('ArrowUp', 1);
    doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(doc.activeElement === overflow).toBe(true);
    overflow.click();
    await flush();
    expect(doc.activeElement === rows()[2]).toBe(true);
    move('ArrowUp', 1);
    doc.activeElement!.click();
    await flush();
    expect(root.querySelector('.t3c-tab-overflow-popover')!.hidden).toBe(true);
    expect(tabs()[1]!.getAttribute('aria-current')).toBe('true');
    expect(doc.activeElement === tabs()[1]).toBe(true);
    await view.onClose();
  });

  it('preserves tab and overflow focus through background updates without taking external focus', async () => {
    const { view, root, doc, store, thread, tabs, rows, overflow } = await openThreeTabs();
    const close = () => root.querySelectorAll('.t3c-tab-badge-close')[1]!;
    const panelClose = () => root.querySelector('.t3c-tab-overflow-popover')!.querySelector('.t3c-popover-close')!;
    tabs()[2]!.focus();
    store.setThreads([{ ...thread, pendingRequestCount: 1 }]);
    expect(root.querySelector('.t3c-tab-badge')!.getAttribute('data-tab-status')).toBe('action');
    expect.soft(doc.activeElement === tabs()[2]).toBe(true);
    close().focus();
    store.setThreads([thread]);
    expect.soft(doc.activeElement === close()).toBe(true);
    overflow.click();
    await flush();
    rows()[2]!.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowUp' }));
    store.setThreads([{ ...thread, title: '更新后的会话' }]);
    expect(rows()[0]!.textContent).toContain('更新后的会话');
    expect.soft(doc.activeElement === rows()[1]).toBe(true);
    expect.soft(rows()[1]!.getAttribute('tabindex')).toBe('0');
    expect(rows()[2]!.getAttribute('aria-current')).toBe('true');
    panelClose().focus();
    store.setThreads([thread]);
    expect.soft(doc.activeElement === panelClose()).toBe(true);
    const outside = doc.body.createEl('button', { cls: 't3c-tab-badge-select', attr: { 'data-tab-id': tabs()[2]!.getAttribute('data-tab-id')! } });
    outside.focus();
    store.setThreads([{ ...thread, pendingRequestCount: 1 }]);
    expect(doc.activeElement === outside).toBe(true);
    const composer = root.querySelector('.t3c-textarea')!;
    composer.focus();
    store.setThreads([thread]);
    expect(doc.activeElement === composer).toBe(true);
    await view.onClose();
  });

  it('reveals the current badge on a strip-only resize without resizing or focusing the pane', async () => {
    const { view, root, doc, tabs } = await openThreeTabs();
    const strip = Object.assign(root.querySelector('.t3c-tab-badges')!, { clientWidth: 226, scrollWidth: 243, scrollLeft: 0 });
    const badge = tabs()[2]!.parentElement!;
    const rect = badge.getBoundingClientRect();
    vi.spyOn(badge, 'getBoundingClientRect').mockReturnValue({ ...rect, left: 160, right: 243, width: 83 });
    const composer = root.querySelector('.t3c-textarea')!;
    composer.focus();
    const ro = FakeResizeObserver.instances.at(-1)!;
    ro.trigger(420);
    strip.scrollLeft = 0;
    ro.trigger(226, 24, strip);
    expect(strip.scrollLeft).toBe(17);
    expect(root.hasClass('is-narrow')).toBe(false);
    expect(doc.activeElement === composer).toBe(true);
    // Reselecting the current tab after scrolling away does not rebuild the badges.
    strip.scrollLeft = 0;
    root.querySelector('.t3c-tab-overflow-btn')!.click();
    await flush();
    doc.activeElement!.click();
    await flush();
    expect(doc.activeElement === tabs()[2]).toBe(true);
    expect(strip.scrollLeft).toBe(17);
    await view.onClose();
  });

  it('recovers focus when a tab close button or the overflow trigger disappears', async () => {
    const { view, root, doc, tabs, overflow } = await openThreeTabs();
    const strip = Object.assign(root.querySelector('.t3c-tab-badges')!, { clientWidth: 112, scrollWidth: 163, scrollLeft: 0 });
    const close = root.querySelector('.t3c-tab-badge-close')!;
    close.focus();
    close.click();
    expect(tabs()).toHaveLength(2);
    expect.soft(doc.activeElement === tabs()[1]).toBe(true);
    expect(overflow.hidden).toBe(false);
    overflow.click();
    await flush();
    doc.activeElement!.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowUp' }));
    strip.clientWidth = 234;
    FakeResizeObserver.instances.at(-1)!.trigger(420);
    expect(overflow.hidden).toBe(true);
    expect(root.querySelector('.t3c-tab-overflow-popover')!.hidden).toBe(true);
    expect.soft(doc.activeElement === tabs()[1]).toBe(true);
    await view.onClose();
  });

  it('closes the tab chooser in wide mode without taking focus from other panes', async () => {
    const { view, root, doc, overflow } = await openThreeTabs();
    const ro = FakeResizeObserver.instances.at(-1)!;
    overflow.click();
    await flush();
    ro.trigger(680);
    expect(root.querySelector('.t3c-tab-overflow-popover')!.hidden).toBe(true);
    expect(doc.activeElement === root.querySelector('.t3c-textarea')).toBe(true);
    ro.trigger(300);
    overflow.click();
    await flush();
    const outside = doc.body.createEl('button');
    outside.focus();
    ro.trigger(680);
    expect(root.querySelector('.t3c-tab-overflow-popover')!.hidden).toBe(true);
    expect(doc.activeElement === outside).toBe(true);
    await view.onClose();
  });

  it('leaves modified, composing and already handled tab navigation keys alone', async () => {
    const { view, doc, tabs, rows, overflow } = await openThreeTabs();
    const check = (button: FakeElement, key: string) => {
      button.focus();
      for (const flag of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey', 'isComposing', 'defaultPrevented']) {
        const event = new FakeEvent('keydown', { key, [flag]: true });
        button.dispatchEvent(event);
        expect(event.defaultPrevented, flag).toBe(flag === 'defaultPrevented');
        expect(doc.activeElement === button, flag).toBe(true);
        expect(tabs()[2]!.getAttribute('aria-current'), flag).toBe('true');
      }
    };
    check(tabs()[2]!, 'ArrowLeft');
    overflow.click();
    await flush();
    check(rows()[2]!, 'ArrowUp');
    await view.onClose();
  });

  it('leaves modified, composing and already handled Escape to the host while the tab chooser is open', async () => {
    const { view, doc, root, overflow } = await openThreeTabs();
    const chooser = root.querySelector('.t3c-tab-overflow-popover')!;
    const composer = root.querySelector('.t3c-textarea')!;
    overflow.click();
    await flush();
    composer.focus();
    for (const flag of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey', 'isComposing', 'defaultPrevented']) {
      const event = new FakeEvent('keydown', { key: 'Escape', [flag]: true });
      doc.dispatchEvent(event);
      expect(chooser.hidden, flag).toBe(false);
      expect(doc.activeElement === composer, flag).toBe(true);
      expect(event.defaultPrevented, flag).toBe(flag === 'defaultPrevented');
      expect(event.propagationStopped, flag).toBe(false);
    }
    doc.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(chooser.hidden).toBe(true);
    expect(doc.activeElement === overflow).toBe(true);
    await view.onClose();
  });

  it('keeps expanded tool details when tab navigation stays on the current tab', async () => {
    const thread = makeThread();
    const detail: ThreadDetail = {
      thread, messages: [], runIds: [], runtimeRequests: [], lastSequence: 1, synchronized: true,
      contextUsage: { status: 'unknown' },
      turnItems: [{ id: 'tool-1', type: 'command', title: 'test', status: 'completed', body: 'output' }],
    };
    const { view, root } = createRpcHarness({ threads: [thread], detail });
    await view.onOpen();
    await waitReady(view);
    await (view as unknown as { switchThread(t: CliThread): Promise<void> }).switchThread(thread);
    root.querySelector('.t3c-turn-pill')!.click();
    expect(root.querySelector('.t3c-turn-pill')!.getAttribute('aria-expanded')).toBe('true');
    const tab = root.querySelector('.t3c-tab-badge-select')!;
    tab.focus();
    for (const key of ['End', 'Home', 'ArrowRight', 'ArrowLeft']) {
      tab.dispatchEvent(new FakeEvent('keydown', { key }));
      expect(root.querySelector('.t3c-turn-pill')!.getAttribute('aria-expanded')).toBe('true');
    }
    for (const key of ['Enter', ' ']) {
      // Native buttons emit a zero-detail click on Enter down or Space up.
      tab.dispatchEvent(new FakeEvent('keydown', { key }));
      if (key === ' ') tab.dispatchEvent(new FakeEvent('keyup', { key }));
      tab.dispatchEvent(new FakeEvent('click', { detail: 0 }));
      if (key === 'Enter') tab.dispatchEvent(new FakeEvent('keyup', { key }));
      expect.soft(root.querySelector('.t3c-turn-pill')!.getAttribute('aria-expanded'), key).toBe('true');
      expect.soft(root.ownerDocument.activeElement === tab, key).toBe(true);
    }
    tab.click();
    expect(root.ownerDocument.activeElement === root.querySelector('.t3c-textarea')).toBe(true);
    await view.onClose();
  });

  it('explains usage states with actions, hides the empty gauge, and adds a single permission lock banner + settings shortcut (#75 #76)', async () => {
    const providers: ProviderDescriptor[] = [{
      instanceId: 'codex',
      driver: 'codex',
      displayName: 'Codex',
      enabled: true,
      installed: true,
      status: 'ready',
      reportsContextWindow: true,
      supportedRuntimeModes: ['approval-required', 'full-access'],
      showInteractionModeToggle: false,
      quota: { status: 'unsupported', reason: 'unsupported', windows: [] },
      models: [],
    }];
    const h = createRpcHarness({ providers });
    await h.view.onOpen();
    await waitReady(h.view);
    expect(h.root.querySelector('.t3c-usage-pct')).toBeNull();
    expect(h.root.querySelector('.t3c-usage-chip')?.getAttribute('title')).toContain('暂无上下文用量数据');
    h.root.querySelector('.t3c-usage-chip')!.click();
    await flush();
    const usage = h.root.querySelector('.t3c-usage-popover')!;
    expect(usage.querySelector('.t3c-popover-close')).not.toBeNull();
    expect(usage.textContent).toContain('尚未开始会话');
    expect(usage.textContent).not.toContain('未提供额度查询接口');
    expect(usage.querySelectorAll('button').some(b => b.textContent === '开始新对话')).toBe(true);
    expect(usage.querySelectorAll('button').some(b => b.textContent === '打开设置')).toBe(true);

    h.root.querySelector('.t3c-perm-chip')!.click();
    await flush();
    const perm = h.root.querySelector('.t3c-perm-popover')!;
    expect(perm.querySelectorAll('.t3c-perm-lock-banner')).toHaveLength(0);
    expect(perm.querySelectorAll('.t3c-perm-row').every(row => !row.disabled)).toBe(true);
    await h.view.onClose();
  });

  it('marks the active note as already included in @ mentions and avoids a duplicate attachment chip (#71)', async () => {
    const { view, root, app } = setupView({ includeNote: true });
    const noteFile = { path: '00-Inbox/note.md', name: 'note.md', basename: 'note' };
    (app.vault as unknown as { getMarkdownFiles: () => unknown[] }).getMarkdownFiles = () => [noteFile];
    await view.onOpen();
    await waitReady(view);
    await flush();
    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = '';
    draft.selectionStart = 0;
    draft.selectionEnd = 1;
    draft.dispatchEvent(new FakeEvent('keydown', { key: '@' }));
    draft.value = '@';
    draft.selectionStart = 1;
    draft.selectionEnd = 1;
    draft.dispatchEvent(new FakeEvent('input'));
    const row = root.querySelector('.t3c-mention-item')!;
    expect(row.querySelector('.t3c-mention-included')?.textContent).toBe('已包含');
    draft.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    expect(root.querySelectorAll('.t3c-context-chip')).toHaveLength(0);
    expect(draft.value).toBe('');
    await view.onClose();
  });

  it('reports an unreadable attachment as unavailable instead of a budget overflow and blocks sending', async () => {
    rpcMocks.listThreads.mockResolvedValue([]);
    const { view, root, app } = setupView();
    const currentFile = { path: '00-Inbox/note.md', name: 'note.md', basename: 'note' };
    const missingFile = { path: 'Missing.md', name: 'Missing.md', basename: 'Missing' };
    (app.vault as unknown as { getMarkdownFiles: () => unknown[] }).getMarkdownFiles = () => [currentFile, missingFile];
    (app.vault as unknown as { cachedRead: (file: unknown) => Promise<string> }).cachedRead = async (file) => {
      if ((file as { path?: string }).path === 'Missing.md') throw new Error('ENOENT');
      return '';
    };
    await view.onOpen();
    await waitReady(view);

    const draft = root.querySelector('.t3c-textarea')!;
    draft.value = '';
    draft.selectionStart = 0;
    draft.selectionEnd = 0;
    draft.dispatchEvent(new FakeEvent('keydown', { key: '@' }));
    draft.value = '@';
    draft.selectionStart = 1;
    draft.selectionEnd = 1;
    draft.dispatchEvent(new FakeEvent('input'));
    draft.value = '@mis';
    draft.selectionStart = 4;
    draft.selectionEnd = 4;
    draft.dispatchEvent(new FakeEvent('input'));
    const mentionItems = root.querySelectorAll('.t3c-mention-item');
    expect(mentionItems).toHaveLength(1);
    expect(mentionItems[0]!.getAttribute('data-path')).toBe('Missing.md');
    draft.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    const chips = root.querySelectorAll('.t3c-context-chip');
    expect(chips).toHaveLength(1);
    expect(chips[0]!.textContent).toContain('Missing.md');

    // The attachment was deleted after the picker resolved its path.
    app.vault.getAbstractFileByPath = () => null;
    draft.value = '这条提问不应被发送';
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => (root.querySelector('.t3c-banner-text')?.textContent ?? '').includes('无法读取'));

    const tab = (view as unknown as {
      activeTab: { contextPack?: { unavailableCount: number; omittedCount: number } };
    }).activeTab;
    expect(tab.contextPack?.unavailableCount).toBe(1);
    expect(tab.contextPack?.omittedCount).toBe(0);
    const bannerText = root.querySelector('.t3c-banner-text')?.textContent ?? '';
    expect(bannerText).toContain('1 条上下文无法读取');
    expect(bannerText).not.toContain('预算');
    expect(root.querySelector('.t3c-send-btn')!.disabled).toBe(true);
    expect(root.querySelector('.t3c-send-btn')!.getAttribute('aria-label')).toContain('无法读取');
    const chip = root.querySelector('.t3c-context-chip')!;
    expect(chip.textContent).toContain('不可用');
    expect(chip.title).toContain('无法读取');
    await view.onClose();
  });

  it('marks a missing pinned knowledge binding as unavailable instead of silently dropping it', async () => {
    rpcMocks.listThreads.mockResolvedValue([]);
    const projectKey = buildProjectStorageKey({ vaultPath: vaultDir });
    const snapshots = new Map<string, unknown>([[projectKey, {
      version: 1,
      key: projectKey,
      updatedAt: 100,
      activeIndex: 0,
      tabs: [{ draft: '继续项目', notePaths: [], knowledgeBinding: { mode: 'pinned', notePath: 'Pinned.md' } }],
    }]]);
    const { view, root } = setupView({}, undefined, snapshots);
    await view.onOpen();
    await waitReady(view);
    const draft = root.querySelector('.t3c-textarea')!;
    expect(draft.value).toBe('继续项目');
    draft.dispatchEvent(new FakeEvent('input'));
    root.querySelector('.t3c-send-btn')!.click();
    await waitUntil(() => (root.querySelector('.t3c-banner-text')?.textContent ?? '').includes('无法读取'));

    const tab = (view as unknown as {
      activeTab: {
        contextPack?: {
          unavailableCount: number;
          omittedCount: number;
          items: Array<{ status: string; ref: { path: string }; retrievalReason: string[] }>;
        };
      };
    }).activeTab;
    expect(tab.contextPack?.unavailableCount).toBe(1);
    expect(tab.contextPack?.omittedCount).toBe(0);
    expect(tab.contextPack?.items[0]).toMatchObject({
      status: 'unavailable',
      ref: { path: 'Pinned.md' },
      retrievalReason: ['pinned-note', 'read-error'],
    });
    expect(root.querySelector('.t3c-banner-text')?.textContent ?? '').not.toContain('预算');
    expect(root.querySelector('.t3c-send-btn')!.disabled).toBe(true);
    expect(root.querySelector('.t3c-send-btn')!.getAttribute('aria-label')).toContain('无法读取');
    await view.onClose();
  });

  it('shows 打开设置 on configuration-error banners, opens plugin settings, and resets after recovery (BL-004)', async () => {
    rpcMocks.listThreads.mockResolvedValue([]);
    const { view, root, app, settings, defaultRpc } = setupView({ serverUrl: 'https://host.tailnet.ts.net:8443' });
    (defaultRpc.connect as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('T3 服务地址不是有效的 URL。'));
    const settingOpen = vi.fn();
    const openTabById = vi.fn();
    (app as unknown as { setting?: { open: () => void; openTabById: (id: string) => void } }).setting = {
      open: settingOpen,
      openTabById,
    };

    await view.onOpen();
    const banner = root.querySelector('.t3c-banner')!;
    await waitUntil(() => banner.hidden === false);

    expect(banner.getAttribute('data-tone')).toBe('error');
    const expectedMessage = 'T3 服务地址不是有效的 URL。';
    expect(root.querySelector('.t3c-banner-text')?.textContent).toBe(expectedMessage);
    const actions = banner.querySelector('.t3c-banner-actions')!;
    expect(actions.querySelector('button')?.textContent).toBe('重试');

    const settingsBtn = root.querySelector('.t3c-banner-settings');
    expect(settingsBtn).not.toBeNull();
    expect(settingsBtn!.textContent).toBe('打开设置');
    expect(settingsBtn!.hidden).toBe(false);
    expect(settingsBtn!.disabled).toBe(false);
    expect(settingsBtn!.hasClass('mod-cta')).toBe(true);
    expect(settingsBtn!.getAttribute('aria-label')).toBe('打开设置：T3-Codian 插件设置');
    expect(settingsBtn!.getAttribute('title')).toBe('打开 T3-Codian 插件设置');

    settingsBtn!.click();
    await flush();
    expect(settingOpen).toHaveBeenCalledTimes(1);
    expect(openTabById).toHaveBeenCalledTimes(1);
    expect(openTabById).toHaveBeenCalledWith('t-three-codian');
    expect(settingOpen.mock.invocationCallOrder[0]!).toBeLessThan(openTabById.mock.invocationCallOrder[0]!);
    // Clicking 打开设置 must not overwrite the banner with a retry/action error.
    expect(root.querySelector('.t3c-banner-text')?.textContent).toBe(expectedMessage);

    // Clearing the invalid remote URL reconnects automatically; banner and settings button reset.
    settings.serverUrl = '';
    (defaultRpc.connect as ReturnType<typeof vi.fn>).mockResolvedValue({
      mode: 'rpc', supportsLiveCatalog: false, supportsProviderRefresh: false, supportsStreaming: true,
      supportsStop: true, supportsMidThreadModelSwitch: true, supportsRuntimeModeSwitch: true,
      supportsInteractionModeSwitch: true, supportsApprovals: true, supportsContextUsage: true, supportsQuotaUsage: true,
    });
    view.backendChanged();
    await waitReady(view);
    expect(banner.hidden).toBe(true);
    expect(settingsBtn!.hidden).toBe(true);
    await view.onClose();
  });

  it('keeps the 打开设置 button hidden for non-configuration banners (BL-004)', async () => {
    const failedThread = makeThread({ threadId: 'th-fail', status: 'failed', pendingRequestCount: 0 });
    rpcMocks.listThreads.mockResolvedValue([failedThread]);
    rpcMocks.readThread.mockResolvedValue({ thread: failedThread, messages: [] });
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);

    const settingsButtons = root.querySelectorAll('.t3c-banner-settings');
    expect(settingsButtons).toHaveLength(1);
    const settingsBtn = settingsButtons[0]!;
    expect(settingsBtn.hidden).toBe(true);

    await (view as unknown as { switchThread: (thread?: CliThread) => Promise<void> }).switchThread(failedThread);
    await flush();
    const banner = root.querySelector('.t3c-banner')!;
    expect(banner.hidden).toBe(false);
    expect(root.querySelector('.t3c-banner-text')?.textContent).toContain('任务失败');
    expect(banner.querySelector('.t3c-banner-actions')!.querySelector('button')?.hidden).toBe(true);
    expect(root.querySelectorAll('.t3c-banner-settings')).toHaveLength(1);
    expect(root.querySelector('.t3c-banner-settings')).toBe(settingsBtn);
    expect(settingsBtn.hidden).toBe(true);
    await view.onClose();
  });

  it('recovers model filtering, reports history counts, and exposes copy actions (#101 #102 #110)', async () => {
    const threadA = makeThread({ threadId: 'th-copy-a', title: '复制测试', updatedAt: '2026-12-17T10:00:00Z' });
    rpcMocks.listThreads.mockResolvedValue([threadA]);
    rpcMocks.readThread.mockResolvedValue({
      thread: threadA,
      messages: [{ role: 'assistant', text: '可复制的回复内容' }],
    });
    const { view, root, app } = setupView();
    const noteView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
    await view.onOpen();
    await waitReady(view);

    root.querySelector('.t3c-model-chip')!.click();
    const modelFilter = root.querySelector('.t3c-mp-filter') as unknown as HTMLInputElement;
    modelFilter.value = '没有这个模型';
    modelFilter.dispatchEvent(new FakeEvent('input') as unknown as Event);
    expect(root.querySelector('.t3c-mp-clear-filter')).not.toBeNull();
    (root.querySelector('.t3c-mp-clear-filter') as unknown as HTMLButtonElement).click();
    expect(modelFilter.value).toBe('');
    expect(root.querySelectorAll('.t3c-mp-model-row').length).toBeGreaterThan(0);

    await view.openHistoryReplyPicker();
    await waitUntil(() => root.querySelector('.t3c-rp-item') !== null);
    expect(root.querySelector('.t3c-rp-count')?.textContent).toContain('1 / 1');
    const replySearch = root.querySelector('.t3c-rp-search') as unknown as HTMLInputElement;
    replySearch.value = '没有这个回复';
    replySearch.dispatchEvent(new FakeEvent('input') as unknown as Event);
    expect(root.querySelector('.t3c-rp-clear-filter')).not.toBeNull();
    (root.querySelector('.t3c-rp-clear-filter') as unknown as HTMLButtonElement).click();
    expect(replySearch.value).toBe('');

    const clipboardWrite = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clipboardWrite } });
    (root.querySelector('.t3c-rp-copy') as unknown as HTMLButtonElement).click();
    await flush();
    expect(clipboardWrite).toHaveBeenCalledWith('可复制的回复内容');
    expect(noteView.file?.path).toBe('00-Inbox/note.md');
    await view.onClose();
  });

  it('uses T3 automatic delivery for a follow-up while the active run is busy', async () => {
    const thread = makeThread({ threadId: 'th-interject', title: '插话测试', status: 'running' });
    const running: ThreadDetail = {
      thread,
      messages: [
        { id: 'user-1', role: 'user', text: '先做第一件事', streaming: false },
        { id: 'assistant-1', role: 'assistant', text: '正在处理……', streaming: true },
      ],
      turnItems: [],
      runtimeRequests: [],
      contextUsage: { status: 'unknown' },
      activeRunId: 'run-1',
      runIds: ['run-1'],
      lastSequence: 1,
      synchronized: true,
    };
    const h = createRpcHarness({ threads: [thread], detail: running });
    vi.mocked(h.rpc.stopThread).mockImplementation(async () => {
      h.store.setThreadDetail(thread.threadId, {
        ...running,
        thread: { ...thread, status: 'interrupted' },
        activeRunId: undefined,
        lastSequence: 2,
        messages: running.messages.map(message => ({ ...message, streaming: false })),
      });
    });
    await h.view.onOpen();
    await waitReady(h.view);
    await (h.view as unknown as { switchThread(t: CliThread): Promise<void> }).switchThread(thread);

    const draft = h.root.querySelector('.t3c-textarea')!;
    draft.value = '补充一个约束';
    draft.dispatchEvent(new FakeEvent('input'));
    const send = h.root.querySelector('.t3c-send-btn')!;
    expect(send.hidden).toBe(false);
    expect(send.title).toContain('插话并发送');
    send.click();
    await waitUntil(() => vi.mocked(h.rpc.sendMessage).mock.calls.length === 1);
    expect(h.rpc.stopThread).not.toHaveBeenCalled();
    expect(vi.mocked(h.rpc.sendMessage).mock.calls[0]![0]).toMatchObject({
      text: '补充一个约束',
      deliveryIntent: 'auto',
      dispatchMode: { type: 'start_immediately' },
      expectedRunId: 'run-1',
    });
    await h.view.onClose();
  });

  async function openActiveRun(supportsStop = true) {
    const thread = makeThread({ threadId: 'th-busy', status: 'running' });
    const running: ThreadDetail = {
      thread,
      messages: [{ id: 'assistant-1', role: 'assistant', text: '处理中', streaming: true }],
      turnItems: [], runtimeRequests: [], contextUsage: { status: 'unknown' },
      activeRunId: 'run-original', runIds: ['run-original'], lastSequence: 1, synchronized: true,
    };
    const h = createRpcHarness({ threads: [thread], detail: running, capabilities: { supportsStop } });
    const state = h.view as unknown as {
      switchThread(t: CliThread): Promise<void>;
      activeTab: { activeRunId?: string; busy: boolean; interrupting?: boolean; submitting: boolean; runStartedAt?: number };
      resolveVaultPath(): Promise<string>;
      send(): Promise<void>;
    };
    await h.view.onOpen();
    await waitReady(h.view);
    await state.switchThread(thread);
    const draft = h.root.querySelector('.t3c-textarea')!;
    draft.value = '补充要求';
    draft.dispatchEvent(new FakeEvent('input'));
    const project = (activeRunId?: string) => h.store.setThreadDetail(thread.threadId, {
      ...running, activeRunId, thread: { ...thread, status: activeRunId ? 'running' : 'interrupted' },
      runIds: activeRunId ? ['run-original', activeRunId] : running.runIds, lastSequence: 2,
    });
    return { ...h, state, draft, project, send: h.root.querySelector('.t3c-send-btn')!, stop: h.root.querySelector('.t3c-stop-btn')! };
  }

  it.each(['run-replacement', undefined])('keeps the draft if a pending follow-up loses its run to %s', async next => {
    const h = await openActiveRun();
    let releaseVault!: (path: string) => void;
    h.state.resolveVaultPath = () => new Promise(resolve => { releaseVault = resolve; });
    const sending = h.state.send();
    await waitUntil(() => Boolean(releaseVault));
    h.project(next);
    releaseVault(projectDir);
    await sending;
    expect(h.rpc.sendMessage).not.toHaveBeenCalled();
    expect(h.draft.value).toBe('补充要求');
    expect(h.state.activeTab.activeRunId).toBe(next);
    expect(h.state.activeTab.busy).toBe(Boolean(next));
    expect(h.root.querySelector('.t3c-banner-text')?.textContent).toContain('运行已变化');
    await h.view.onClose();
  });

  it('captures the follow-up target on click, before yielding for context collection', async () => {
    const h = await openActiveRun();
    h.send.click();
    h.project('another-run');
    await flush();
    await flush();
    expect(h.rpc.sendMessage).not.toHaveBeenCalled();
    expect(h.draft.value).toBe('补充要求');
    await h.view.onClose();
  });

  it('preserves the running timer and draft after a rejected interjection', async () => {
    const h = await openActiveRun();
    const started = Date.now() - 60000;
    h.state.activeTab.runStartedAt = started;
    vi.mocked(h.rpc.sendMessage).mockRejectedValueOnce(new Error('插话请求失败'));
    await h.state.send();
    expect(h.state.activeTab).toMatchObject({ busy: true, activeRunId: 'run-original', runStartedAt: started });
    expect(h.send.disabled).toBe(false);
    expect(h.stop.hidden).toBe(false);
    expect(h.draft.value).toBe('补充要求');
    await h.view.onClose();
  });

  it('serializes stop clicks and preserves the active run when stopping fails', async () => {
    const h = await openActiveRun();
    let rejectStop!: (error: Error) => void;
    vi.mocked(h.rpc.stopThread).mockImplementation(() => new Promise<void>((_, reject) => { rejectStop = reject; }));
    h.stop.click();
    h.stop.click();
    await flush();
    const attempts = vi.mocked(h.rpc.stopThread).mock.calls.length;
    rejectStop(new Error('停止请求失败'));
    await flush();
    expect(attempts).toBe(1);
    expect(h.state.activeTab).toMatchObject({ activeRunId: 'run-original', busy: true, interrupting: false });
    expect(h.root.querySelector('.t3c-banner-text')?.textContent).toContain('停止请求失败');
    expect(h.stop.disabled).toBe(false);
    expect(h.draft.value).toBe('补充要求');
    await h.view.onClose();
  });

  it('waits for the stopped projection, then accepts the preserved draft on Enter outside IME composition', async () => {
    const h = await openActiveRun();
    h.stop.click();
    await flush();
    expect(h.stop.disabled).toBe(true);
    expect(h.send.disabled).toBe(true);
    expect(h.draft.readOnly).toBe(false);
    h.draft.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    expect(h.rpc.sendMessage).not.toHaveBeenCalled();
    h.project();
    expect(h.draft.value).toBe('补充要求');
    expect(h.stop.hidden).toBe(true);
    expect(h.send.disabled).toBe(false);
    h.draft.dispatchEvent(new FakeEvent('keydown', { key: 'Enter', isComposing: true }));
    await flush();
    expect(h.rpc.sendMessage).not.toHaveBeenCalled();
    h.draft.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    h.draft.dispatchEvent(new FakeEvent('keydown', { key: 'Enter' }));
    await waitUntil(() => h.draft.value === '');
    expect(h.rpc.sendMessage).toHaveBeenCalledOnce();
    const input = vi.mocked(h.rpc.sendMessage).mock.calls[0]![0];
    expect(input).toMatchObject({ threadId: 'th-busy', text: '补充要求' });
    expect(input.expectedRunId).toBeUndefined();
    expect(input.deliveryIntent).toBeUndefined();
    await h.view.onClose();
  });

  it('does not let a late stop failure interfere with the next active run', async () => {
    const h = await openActiveRun();
    let rejectStop!: (error: Error) => void;
    vi.mocked(h.rpc.stopThread).mockImplementationOnce(() => new Promise<void>((_, reject) => { rejectStop = reject; }));
    h.stop.click();
    await flush();
    h.project('next');
    rejectStop(new Error('old run failure'));
    await flush();
    expect(h.root.querySelector('.t3c-banner-text')?.textContent).not.toContain('old run failure');
    expect(h.stop.disabled).toBe(false);
    expect(h.send.disabled).toBe(false);
    await h.view.onClose();
  });

  it.each([
    ['插话到当前运行', { type: 'steer_active', targetRunId: 'run-original' }],
    ['排队发送', { type: 'queue_after_active' }],
    ['打断并发送', { type: 'restart_active', targetRunId: 'run-original' }],
  ] as const)('sends %s as one targeted dispatch without stopping first', async (label, mode) => {
    const h = await openActiveRun();
    const options = h.root.querySelector('.t3c-delivery-btn')!;
    expect(options?.hidden).toBe(false);
    expect(options.getAttribute('aria-haspopup')).toBe('menu');
    options.click();
    await flush();
    const item = testMenus().at(-1)?.items.find(i => i.title === label);
    expect(item).toBeDefined();
    item!.click();
    await waitUntil(() => h.draft.value === '');
    expect(h.rpc.stopThread).not.toHaveBeenCalled();
    expect(h.rpc.sendMessage).toHaveBeenCalledOnce();
    const input = vi.mocked(h.rpc.sendMessage).mock.calls[0]![0];
    expect(input).toMatchObject({ dispatchMode: mode, expectedRunId: 'run-original', text: '补充要求' });
    expect(input.deliveryIntent).toBeUndefined();
    expect(Boolean(input.explicitQueue)).toBe(mode.type === 'queue_after_active');
    await h.view.onClose();
  });

  it('allows busy auto and queue without stop capability, guarding a menu opened on a stale run', async () => {
    const h = await openActiveRun(false);
    expect(h.send.disabled).toBe(false);
    expect(h.stop.hidden).toBe(true);
    h.root.querySelector('.t3c-delivery-btn')!.click();
    await flush();
    const items = testMenus().at(-1)!.items;
    expect(items.some(i => i.title === '打断并发送')).toBe(false);
    h.project('another-run');
    items.find(i => i.title === '排队发送')!.click();
    await flush();
    expect(h.rpc.sendMessage).not.toHaveBeenCalled();
    expect(h.draft.value).toBe('补充要求');
    await h.view.onClose();
  });

  it('unlocks stop and offers resync when its receipt is never projected', async () => {
    const h = await openActiveRun();
    vi.useFakeTimers();
    try {
      h.stop.click();
      await vi.advanceTimersByTimeAsync(5100);
      expect(h.stop.disabled).toBe(false);
      expect(h.draft.value).toBe('补充要求');
      expect(h.root.querySelector('.t3c-banner-text')?.textContent).toContain('停止');
      expect(h.root.querySelector('.t3c-banner-actions')!.querySelector('button')!.disabled).toBe(false);
    } finally {
      vi.useRealTimers();
      await h.view.onClose();
    }
  });

  describe('R2 approval cards across file changes and tabs', () => {
    const thread = makeThread({ status: 'waiting', pendingRequestCount: 1 });
    const request = {
      id: 'file-approval', threadId: thread.threadId, kind: 'file-change', status: 'pending',
      title: '修改周会纪要', detail: '本周计划.md +旧日期', supportsFeedback: true,
    };
    const detail: ThreadDetail = {
      thread, messages: [], turnItems: [], runIds: [], lastSequence: 1, synchronized: true,
      contextUsage: { status: 'unknown' }, runtimeRequests: [request],
    };

    async function openApproval() {
      const h = createRpcHarness({ threads: [thread], detail });
      await h.view.onOpen();
      await waitReady(h.view);
      await (h.view as unknown as { switchThread(thread: CliThread): Promise<void> }).switchThread(thread);
      const approve = h.root.querySelector('.t3c-approval-actions')!.querySelector('button')!;
      return { ...h, approve };
    }

    const projected = {
      ...request, command: '周会.md · +1 · -1', detail: '修改日期？', turnItemId: 'step',
      filePreview: { id: 'step', type: 'file_change', title: '周会.md', updatedAt: '2027-01-01T00:00:00.000Z' },
    };
    async function openPreview() {
      const h = await openApproval();
      expect(h.root.querySelector('.t3c-approval-diff-toggle')).toBeNull();
      h.store.setThreadDetail(thread.threadId, { ...detail, lastSequence: 2, runtimeRequests: [projected] });
      const toggle = h.root.querySelector('.t3c-approval-diff-toggle')!;
      return { ...h, toggle, load: vi.mocked(h.rpc.loadApprovalDiff) };
    }

    it.each([
      ['add', '新增', { additions: 1, deletions: 0 }, ' · +1 · -0'],
      ['delete', '删除', { deletions: 3 }, ' · -3'],
      ['update', '修改', { additions: 2 }, ' · +2'],
    ] as const)(
      'shows the absolute path once for a native %s approval but preserves a separate grant root', async (operation, label, stats, suffix) => {
        const h = await openApproval();
        try {
          const path = 'E:/test-vault/工作安排/周五会议纪要.md';
          const nativeItemRef = { driver: 'codex', strength: 'strong', nativeId: 'patch' };
          const show = (prompt: string, counts?: { additions?: number; deletions?: number }) => {
            const { detail } = parseThreadSnapshot({
              thread: { id: thread.threadId, projectId: thread.projectId },
              turnItems: [
                { ...projected.filePreview, fileName: path, nativeItemRef, changes: [{ operation, path }], ...counts },
                { id: 'confirm', type: 'approval_request', requestId: request.id, nativeItemRef, prompt },
              ],
              runtimeRequests: [{ id: request.id, kind: 'file-change', status: 'pending' }],
            });
            h.store.setThreadDetail(thread.threadId, { ...detail, synchronized: true });
            return h.root.querySelector('.t3c-approval-card')!;
          };
          const short = show(`${operation} ${path}`);
          expect.soft(short.textContent.split(path)).toHaveLength(2);
          expect.soft(short.getAttribute('aria-label')).toContain(`${label} ${path}`);
          expect(short.querySelector('.t3c-approval-diff-toggle')).not.toBeNull();
          const counted = show(`${operation} ${path}`, stats);
          expect.soft(counted.textContent.split(path)).toHaveLength(2);
          expect.soft(counted.querySelector('.t3c-approval-title')?.textContent).toBe(`${label} ${path}${suffix}`);
          expect(counted.querySelector('.t3c-approval-risk-label')?.textContent).toBe('高风险');
          const scoped = show(`${operation} ${path}\nwrite E:/other-root`, stats);
          expect(scoped.textContent).toContain('write E:/other-root');
          expect(scoped.textContent).toContain(`${label} ${path}${suffix}`);
        } finally {
          await h.view.onClose();
        }
      },
    );

    it('reads a projected file only once on explicit inspection and lets the user collapse it', async () => {
      const h = await openPreview();
      try {
        const card = h.root.querySelector('.t3c-approval-card')!;
        expect(card.textContent).toContain('周会.md');
        expect(card.textContent).toContain('修改日期？');
        expect(h.load).not.toHaveBeenCalled();
        expect(h.toggle?.textContent).toBe('查看文件差异');
        h.load.mockResolvedValue('-周四\n+周五 <b>正文</b>');
        h.toggle.click();
        h.toggle.click();
        await flush();
        const preview = card.querySelector('.t3c-approval-diff')!;
        expect(preview.textContent).toBe('-周四\n+周五 <b>正文</b>');
        expect(preview.children).toHaveLength(0);
        expect(preview.hidden).toBe(false);
        expect(preview.lastScrollOptions).toEqual({ block: 'nearest' });
        expect(h.toggle.getAttribute('aria-expanded')).toBe('true');
        h.toggle.click();
        expect(preview.hidden).toBe(true);
        h.toggle.click();
        expect(preview.hidden).toBe(false);
        expect(h.load).toHaveBeenCalledExactlyOnceWith(projected);
        expect(h.rpc.respondRuntimeRequest).not.toHaveBeenCalled();
      } finally {
        await h.view.onClose();
      }
    });

    it.each(['empty', 'error'])('offers a safe retry on %s without losing the reason for declining', async failure => {
      const h = await openPreview();
      try {
        if (failure === 'empty') h.load.mockResolvedValueOnce(undefined);
        else h.load.mockRejectedValueOnce(new Error('unexpected ?ticket=fixture-value'));
        h.load.mockResolvedValueOnce('+周一');
        const feedback = h.root.querySelector('.t3c-approval-feedback')!;
        feedback.value = '日期有误';
        feedback.dispatchEvent(new FakeEvent('input'));
        h.toggle.click();
        await flush();
        expect(h.toggle.textContent).toContain('重试');
        expect(h.root.querySelector('.t3c-approval-card')!.textContent).toContain('T3 Code');
        expect(h.root.textContent).not.toContain('fixture-value');
        h.toggle.click();
        await flush();
        expect(h.root.querySelector('.t3c-approval-diff')!.textContent).toBe('+周一');
        expect(h.root.querySelector('.t3c-approval-feedback')!.value).toBe('日期有误');
        expect(h.load).toHaveBeenCalledTimes(2);
        expect(h.rpc.respondRuntimeRequest).not.toHaveBeenCalled();
      } finally {
        await h.view.onClose();
      }
    });

    it.each(['tab', 'revision', 'withdrawn'])('discards delayed approval text after a change of %s', async change => {
      const h = await openPreview();
      try {
        let resolve!: (value: string) => void;
        h.load.mockReturnValueOnce(new Promise<string>(done => { resolve = done; }));
        const previous = h.root.querySelector('.t3c-approval-card')!;
        h.toggle.click();
        if (change === 'tab') h.root.querySelector('[aria-label="新开标签页"]')!.click();
        else h.store.setThreadDetail(thread.threadId, {
          ...detail, lastSequence: 3,
          runtimeRequests: change === 'withdrawn' ? [] : [
            { ...projected, filePreview: { ...projected.filePreview, updatedAt: '2027-01-01T00:00:05.000Z' } },
          ],
        });
        resolve('+旧周五');
        await flush();
        expect(h.root.textContent).not.toContain('旧周五');
        expect(previous.textContent).not.toContain('旧周五');
        h.toggle.click();
        expect(h.load).toHaveBeenCalledTimes(1);
        if (change === 'revision') {
          h.load.mockResolvedValueOnce('+下周一');
          h.root.querySelector('.t3c-approval-diff-toggle')!.click();
          await flush();
          expect(h.root.querySelector('.t3c-approval-diff')!.textContent).toBe('+下周一');
        }
      } finally {
        await h.view.onClose();
      }
    });

    it('redacts the approval step label, tooltip and expanded tool output as well as the card', async () => {
      const h = await openApproval();
      try {
        const step = {
          id: 'prompt', type: 'approval_request', title: '修改日期 ?ticket=example-label',
          detail: '查看 ?token=example-detail', body: 'Bearer example-output',
        };
        h.store.setThreadDetail(thread.threadId, { ...detail, turnItems: [step], lastSequence: 2 });
        const pill = h.root.querySelector('.t3c-turn-pill')!;
        expect.soft(pill.textContent).toContain('修改日期 ?ticket=[REDACTED]');
        expect.soft(pill.getAttribute('aria-label')).not.toContain('example-label');
        expect.soft(pill.getAttribute('title')).toBe('查看 ?token=[REDACTED]');
        pill.click();
        const expanded = h.root.querySelector('.t3c-turn-detail')!;
        expect.soft(expanded.textContent).not.toContain('example-');
        expect.soft(expanded.textContent).toContain('Bearer [REDACTED]');
      } finally {
        await h.view.onClose();
      }
    });

    it('preserves selected tool output and its scroll position while the reply streams', async () => {
      const h = await openApproval();
      try {
        const step = { id: 'command', type: 'command_execution', body: '普通步骤\n'.repeat(120) };
        h.store.setThreadDetail(thread.threadId, { ...detail, turnItems: [step], lastSequence: 2 });
        h.root.querySelector('.t3c-turn-pill')!.click();
        const output = h.root.querySelector('.t3c-turn-detail-body')!;
        output.scrollTop = 80;
        h.store.setThreadDetail(thread.threadId, {
          ...detail, lastSequence: 3, turnItems: [step, { id: 'reply', type: 'assistant_message', body: '继续' }],
        });
        expect(h.root.contains(output)).toBe(true);
        expect(h.root.querySelector('.t3c-turn-detail-body')!.scrollTop).toBe(80);
        h.store.setThreadDetail(thread.threadId, {
          ...detail, lastSequence: 4, turnItems: [{ ...step, body: '完成' }],
        });
        expect(h.root.querySelector('.t3c-turn-detail-body')!.textContent).toBe('完成');
      } finally {
        await h.view.onClose();
      }
    });

    it('explains how to verify a file when only the approval prompt has arrived', async () => {
      const h = await openApproval();
      try {
        const prompt = '允许删除旧纪要？';
        h.store.setThreadDetail(thread.threadId, {
          ...detail, lastSequence: 2, runtimeRequests: [{ ...request, title: prompt, detail: prompt, turnItemId: 'prompt' }],
        });
        const card = h.root.querySelector('.t3c-approval-card')!;
        expect.soft(card.textContent.split(prompt)).toHaveLength(2);
        expect.soft(card.textContent).toContain('在 T3 Code 核对');
        expect(card.querySelector('.t3c-approval-diff-toggle')).toBeNull();
        expect(h.rpc.loadApprovalDiff).not.toHaveBeenCalled();
      } finally {
        await h.view.onClose();
      }
    });

    it('redacts sensitive approval titles in the visible card and accessible name', async () => {
      const h = await openApproval();
      try {
        const changed = { ...request, title: '确认访问 ?ticket=example-fixture' };
        h.store.setThreadDetail(thread.threadId, { ...detail, lastSequence: 2, runtimeRequests: [changed] });
        const card = h.root.querySelector('.t3c-approval-card')!;
        expect(card.querySelector('.t3c-approval-title')?.textContent).toBe('确认访问 ?ticket=[REDACTED]');
        expect(card.getAttribute('aria-label')).toContain('确认访问 ?ticket=[REDACTED]');
        expect(card.textContent).not.toContain('example-fixture');
      } finally {
        await h.view.onClose();
      }
    });

    it('shows a replacement diff once and rejects the button for the previous contents', async () => {
      const h = await openApproval();
      try {
        const feedback = h.root.querySelector('.t3c-approval-feedback')!;
        feedback.value = '日期不对';
        feedback.dispatchEvent(new FakeEvent('input'));
        const changed = { ...request, detail: '本周计划.md +新日期' };
        h.store.setThreadDetail(thread.threadId, { ...detail, lastSequence: 2, runtimeRequests: [changed] });
        const card = h.root.querySelector('.t3c-approval-card')!;
        expect.soft(card.textContent).not.toContain('旧日期');
        expect.soft(card.textContent.split(changed.detail)).toHaveLength(2);
        expect.soft(card.querySelector('.t3c-approval-feedback')?.value).toBe('日期不对');
        h.approve.click();
        await flush();
        expect.soft(h.rpc.respondRuntimeRequest).not.toHaveBeenCalled();
        expect(h.root.contains(card)).toBe(true);
        card.querySelector('.t3c-approval-actions')!.querySelector('button')!.click();
        await flush();
        expect(h.rpc.respondRuntimeRequest).toHaveBeenCalledTimes(1);
      } finally {
        await h.view.onClose();
      }
    });

    it('rejects an approval control left behind when the user switches to a new tab', async () => {
      const h = await openApproval();
      try {
        h.root.querySelector('[aria-label="新开标签页"]')!.click();
        h.approve.click();
        await flush();
        expect(h.rpc.respondRuntimeRequest).not.toHaveBeenCalled();
        expect(h.root.querySelectorAll('.t3c-approval-card').length).toBe(0);
      } finally {
        await h.view.onClose();
      }
    });

    it('hides a cached approval as soon as the final thread subscription is released', async () => {
      const h = await openApproval();
      try {
        h.store.removeThreadDetail(thread.threadId);
        expect(h.root.querySelectorAll('.t3c-approval-card').length).toBe(0);
        h.approve.click();
        await flush();
        expect(h.rpc.respondRuntimeRequest).not.toHaveBeenCalled();
      } finally {
        await h.view.onClose();
      }
    });

    it('keeps a late response from restoring the old card in a new tab', async () => {
      const h = await openApproval();
      let finish!: () => void;
      vi.mocked(h.rpc.respondRuntimeRequest).mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
      try {
        h.approve.click();
        expect(h.rpc.respondRuntimeRequest).toHaveBeenCalledTimes(1);
        h.root.querySelector('[aria-label="新开标签页"]')!.click();
        expect(h.root.querySelectorAll('.t3c-approval-card').length).toBe(0);
        finish();
        await flush();
        expect(h.root.querySelectorAll('.t3c-approval-card').length).toBe(0);
      } finally {
        await h.view.onClose();
      }
    });
  });

  it('makes approval responses idempotent while a decision is in flight (#103)', async () => {
    const thread = makeThread({ threadId: 'th-approval', status: 'waiting', pendingRequestCount: 1 });
    const detail: ThreadDetail = {
      thread,
      messages: [],
      turnItems: [],
      runtimeRequests: [{ id: 'req-duplicate', threadId: thread.threadId, kind: 'command', status: 'pending', command: 'echo ok', supportsFeedback: false }],
      contextUsage: { status: 'unknown' },
      runIds: [],
      lastSequence: 1,
      synchronized: true,
    };
    const h = createRpcHarness({ threads: [thread], detail });
    let release!: () => void;
    const respond = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
    h.rpc.respondRuntimeRequest = respond as never;
    await h.view.onOpen();
    await waitReady(h.view);
    await (h.view as unknown as { switchThread: (thread?: CliThread) => Promise<void> }).switchThread(thread);
    await flush();
    const approve = h.root.querySelector('.t3c-approval-actions')!.querySelector('button') as unknown as HTMLButtonElement;
    approve.click();
    await flush();
    approve.click();
    expect(approve.disabled).toBe(true);
    expect(respond).toHaveBeenCalledTimes(1);
    release();
    await flush();
    await h.view.onClose();
  });

  it('explains approval risk and supports safe keyboard defaults', async () => {
    const thread = makeThread({ threadId: 'th-approval-keyboard', status: 'waiting', pendingRequestCount: 1 });
    const detail: ThreadDetail = {
      thread,
      messages: [],
      turnItems: [],
      runtimeRequests: [{
        id: 'req-keyboard',
        threadId: thread.threadId,
        kind: 'command',
        status: 'pending',
        title: '删除生成文件',
        command: 'rm -f build/output.md',
        operation: 'write',
        risk: 'high',
        supportsFeedback: true,
      }],
      contextUsage: { status: 'unknown' },
      runIds: [],
      lastSequence: 1,
      synchronized: true,
    };
    const h = createRpcHarness({ threads: [thread], detail });
    const respond = vi.fn(async () => undefined);
    h.rpc.respondRuntimeRequest = respond as never;
    await h.view.onOpen();
    await waitReady(h.view);
    await (h.view as unknown as { switchThread: (thread?: CliThread) => Promise<void> }).switchThread(thread);
    await flush();

    const card = h.root.querySelector('.t3c-approval-card')!;
    expect(card.getAttribute('tabindex')).toBe('0');
    expect(card.getAttribute('aria-label')).toContain('高风险');
    expect(h.root.querySelector('.t3c-approval-risk-label')?.textContent).toBe('高风险');
    expect(h.root.querySelector('.t3c-approval-risk-note')?.textContent).toContain('修改或删除');
    const allowOnce = h.root.querySelector('.t3c-approval-actions')!.querySelector('button')!;
    expect(allowOnce.getAttribute('aria-keyshortcuts')).toContain('Enter');

    card.dispatchEvent(new FakeEvent('keydown', { key: 'Enter', target: allowOnce }));
    await flush();
    expect(respond).not.toHaveBeenCalled();

    card.focus();
    card.dispatchEvent(new FakeEvent('keydown', { key: 'Enter', target: card }));
    await flush();
    expect(respond).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'req-keyboard', decision: 'accept' }));

    const feedback = h.root.querySelector('.t3c-approval-feedback')!;
    feedback.dispatchEvent(new FakeEvent('keydown', { key: 'Enter', target: feedback }));
    await flush();
    expect(respond).toHaveBeenCalledTimes(1);

    const rebuiltCard = h.root.querySelector('.t3c-approval-card')!;
    rebuiltCard.focus();
    rebuiltCard.dispatchEvent(new FakeEvent('keydown', { key: 'Escape', target: rebuiltCard }));
    await flush();
    expect(respond).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'req-keyboard', decision: 'decline' }));
    await h.view.onClose();
  });

  it('keeps context clearing available before Context Pack generation (#104)', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const tab = (view as unknown as { activeTab: { notes: unknown[]; contextPack?: unknown } }).activeTab;
    tab.notes = [{ path: 'Notes/Second Note.md', name: 'Second Note.md', basename: 'Second Note', extension: 'md', stat: { mtime: 1, size: 10 } } as never];
    tab.contextPack = undefined;
    (view as unknown as { renderContextInspector: () => void }).renderContextInspector();
    expect(root.querySelector('[aria-label="清空本轮上下文"]')).not.toBeNull();
    await view.onClose();
  });

  it('gives the context budget a readable percentage and warning state (#105)', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const tab = (view as unknown as { activeTab: { notes: unknown[]; contextPack?: unknown } }).activeTab;
    tab.notes = [{ path: 'Notes/Second Note.md', name: 'Second Note.md', basename: 'Second Note', extension: 'md', stat: { mtime: 1, size: 10 } } as never];
    tab.contextPack = {
      prompt: '', mode: 'explicit', scope: {}, budget: 100, estimatedTokens: 30,
      items: [{ ref: { kind: 'note', path: 'Notes/Second Note.md' }, content: 'x', retrievalReason: [], relations: [], trust: 'user', chars: 100, originalChars: 100, estimatedTokens: 30, truncated: false, omitted: false, unavailable: false, status: 'included' }],
      truncatedCount: 0, omittedCount: 0, unavailableCount: 0,
    };
    (view as unknown as { renderContextInspector: () => void }).renderContextInspector();
    const bar = root.querySelector('.t3c-context-budget-bar')!;
    expect(bar.getAttribute('aria-valuetext')).toContain('100%');
    expect(root.querySelector('.t3c-context-budget-warning')).not.toBeNull();
    await view.onClose();
  });

  it('offers a one-click cleanup for omitted context items and keeps other states intact', async () => {
    const { view, root, defaultRpc } = setupView();
    await view.onOpen();
    await waitReady(view);
    const tab = (view as unknown as {
      activeTab: {
        notes: unknown[];
        contextPack?: {
          [key: string]: unknown;
          items: Array<{ status: string; [key: string]: unknown }>;
          omittedCount: number;
          truncatedCount: number;
          unavailableCount: number;
        };
      };
    }).activeTab;
    tab.notes = [
      { path: 'Notes/Included.md', name: 'Included.md', basename: 'Included', extension: 'md', stat: { mtime: 1, size: 10 } },
      { path: 'Notes/Omitted.md', name: 'Omitted.md', basename: 'Omitted', extension: 'md', stat: { mtime: 1, size: 10 } },
      { path: 'Notes/Truncated.md', name: 'Truncated.md', basename: 'Truncated', extension: 'md', stat: { mtime: 1, size: 10 } },
      { path: 'Notes/Missing.md', name: 'Missing.md', basename: 'Missing', extension: 'md', stat: { mtime: 1, size: 10 } },
    ] as never;
    tab.contextPack = {
      prompt: '', mode: 'explicit', scope: {}, budget: 100, estimatedTokens: 25,
      items: [
        { ref: { kind: 'attachment', path: 'Notes/Included.md' }, content: 'included', retrievalReason: ['explicit-attachment'], relations: [], trust: 'vault', chars: 8, originalChars: 8, estimatedTokens: 2, truncated: false, omitted: false, unavailable: false, status: 'included' },
        { ref: { kind: 'attachment', path: 'Notes/Omitted.md' }, content: '', retrievalReason: ['explicit-attachment'], relations: [], trust: 'vault', chars: 0, originalChars: 20, estimatedTokens: 5, truncated: false, omitted: true, unavailable: false, status: 'omitted' },
        { ref: { kind: 'attachment', path: 'Notes/Truncated.md' }, content: 'truncated', retrievalReason: ['explicit-attachment'], relations: [], trust: 'vault', chars: 10, originalChars: 20, estimatedTokens: 3, truncated: true, omitted: false, unavailable: false, status: 'truncated' },
      ],
      truncatedCount: 1, omittedCount: 1, unavailableCount: 0,
    };
    (view as unknown as { renderContextInspector: () => void }).renderContextInspector();

    const cleanup = root.querySelector('.t3c-context-remove-omitted') as unknown as HTMLButtonElement;
    expect(cleanup).not.toBeNull();
    expect(cleanup.getAttribute('aria-label')).toContain('超限引用');
    expect(root.querySelector('.t3c-context-alert')?.getAttribute('aria-label')).toContain('超出上限');
    expect(root.querySelector('.t3c-context-alert')?.getAttribute('title')).toContain('超出上限');
    expect(root.querySelector('.t3c-context-alert')?.getAttribute('aria-haspopup')).toBe('dialog');
    (root.querySelector('.t3c-context-alert') as unknown as HTMLButtonElement).click();
    expect(root.querySelector('.t3c-usage-popover')?.hidden).toBe(false);
    const sendCallsBeforeCleanup = vi.mocked(defaultRpc.sendMessage).mock.calls.length;

    tab.contextPack = {
      ...tab.contextPack!,
      items: [
        ...tab.contextPack!.items,
        { ref: { kind: 'attachment', path: 'Notes/Missing.md' }, content: '', retrievalReason: ['explicit-attachment'], relations: [], trust: 'vault', chars: 0, originalChars: 20, estimatedTokens: 0, truncated: false, omitted: false, unavailable: true, status: 'unavailable' },
      ],
      unavailableCount: 1,
    };
    (view as unknown as { renderContextInspector: () => void }).renderContextInspector();
    const cleanupWithUnavailable = root.querySelector('.t3c-context-remove-omitted') as unknown as HTMLButtonElement;
    cleanupWithUnavailable.click();
    cleanupWithUnavailable.click();

    expect((tab.notes as Array<{ path: string }>).map(item => item.path)).toEqual([
      'Notes/Included.md',
      'Notes/Truncated.md',
      'Notes/Missing.md',
    ]);
    expect(tab.contextPack?.omittedCount).toBe(0);
    expect(tab.contextPack?.truncatedCount).toBe(1);
    expect(tab.contextPack?.unavailableCount).toBe(1);
    expect(tab.contextPack?.items.map(item => item.status)).toEqual(['included', 'truncated', 'unavailable']);
    expect(vi.mocked(defaultRpc.sendMessage).mock.calls.length).toBe(sendCallsBeforeCleanup);
    expect(root.querySelector('.t3c-context-remove-omitted')).toBeNull();
    await view.onClose();
  });

  it('does not render omitted cleanup when the Context Pack has no omitted items', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const tab = (view as unknown as { activeTab: { notes: unknown[]; contextPack?: unknown } }).activeTab;
    tab.notes = [{ path: 'Notes/Included.md', name: 'Included.md', basename: 'Included', extension: 'md', stat: { mtime: 1, size: 10 } }] as never;
    tab.contextPack = {
      prompt: '', mode: 'explicit', scope: {}, budget: 100, estimatedTokens: 2,
      items: [{ ref: { kind: 'attachment', path: 'Notes/Included.md' }, content: 'included', retrievalReason: ['explicit-attachment'], relations: [], trust: 'vault', chars: 8, originalChars: 8, estimatedTokens: 2, truncated: false, omitted: false, unavailable: false, status: 'included' }],
      truncatedCount: 0, omittedCount: 0, unavailableCount: 0,
    };
    (view as unknown as { renderContextInspector: () => void }).renderContextInspector();
    expect(root.querySelector('.t3c-context-remove-omitted')).toBeNull();
    await view.onClose();
  });

  it('discloses the bounded body-search range in @ mentions (#106)', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as { mentionOpen: boolean; mentionQuery: string; mentionItems: unknown[]; renderMentionPopover: () => void };
    state.mentionOpen = true;
    state.mentionQuery = '正文关键词';
    state.mentionItems = [];
    state.renderMentionPopover();
    expect(root.querySelector('.t3c-mention-foot')?.textContent).toContain('最近 120 篇');
    await view.onClose();
  });

  it('does not promise body search before the two-character threshold', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const state = view as unknown as {
      mentionOpen: boolean;
      mentionQuery: string;
      mentionItems: unknown[];
      renderMentionPopover: () => void;
    };
    state.mentionOpen = true;
    state.mentionQuery = 'a';
    state.mentionItems = [];
    state.renderMentionPopover();
    expect(root.querySelector('.t3c-mention-foot')?.textContent).not.toContain('最近 120 篇');
    await view.onClose();
  });

  it('offers a direct action when history is empty (#107 #110)', async () => {
    const h = createRpcHarness({ threads: [] });
    await h.view.onOpen();
    await waitReady(h.view);
    h.view.openSessionSearch();
    await flush();
    const start = h.root.querySelector('.t3c-history-new-btn') as unknown as HTMLButtonElement;
    expect(start).not.toBeNull();
    start.click();
    await flush();
    expect(h.root.querySelector('.t3c-history-popover')?.hidden).toBe(true);
    expect(h.doc.activeElement).toBe(h.root.querySelector('.t3c-textarea'));
    await h.view.onClose();
  });

  it('announces elapsed runs and completed duration to assistive tech (#108)', async () => {
    const { view, root } = setupView();
    await view.onOpen();
    await waitReady(view);
    const tab = (view as unknown as { activeTab: { busy: boolean; runStartedAt?: number; lastElapsedMs?: number } }).activeTab;
    tab.busy = true;
    tab.runStartedAt = Date.now() - 1200;
    (view as unknown as { renderRunIndicator: () => void }).renderRunIndicator();
    const indicator = root.querySelector('.t3c-run-indicator')!;
    expect(indicator.getAttribute('role')).toBe('status');
    expect(indicator.getAttribute('aria-label')).toContain('运行中');
    tab.busy = false;
    (view as unknown as { renderRunIndicator: () => void }).renderRunIndicator();
    expect(indicator.getAttribute('aria-label')).toContain('已完成');
    await view.onClose();
  });

  it('shows backend session tags in history rows (#109)', async () => {
    const thread = makeThread({ threadId: 'th-tagged', tags: ['研究', '季度计划', '额外'] });
    const h = createRpcHarness({ threads: [thread] });
    await h.view.onOpen();
    await waitReady(h.view);
    const row = h.root.querySelector('.t3c-history-popover .t3c-session-row');
    h.view.openSessionSearch();
    await flush();
    expect(h.root.querySelector('.t3c-session-tags')?.textContent).toContain('研究');
    expect(h.root.querySelector('.t3c-session-tags')?.getAttribute('title')).toContain('额外');
    expect(row).toBeNull();
    await h.view.onClose();
  });
});
