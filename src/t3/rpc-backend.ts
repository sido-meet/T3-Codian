import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Settings } from '../settings';
import { redactSensitiveText, T3AuthManager } from './auth';
import type {
  ApprovalResponseInput,
  BackendCapabilities,
  BackendEvent,
  BackendModelSelection,
  OlderSettledInfo,
  OlderSettledPage,
  ProviderDescriptor,
  SendMessageInput,
  T3Backend,
  ThreadDetail,
} from './backend';
import type { CliThread } from './cli';
import { discoverCliPath, discoverLocalServer, resolveT3Home, type DiscoveredServer } from './discovery';
import { LifecycleSupersededError } from './lifecycle';
import { isLoopbackOrigin } from './remote';
import {
  parseOlderSettledPage,
  parseServerProviders,
  parseShellSnapshot,
  parseThreadSnapshot,
  parseV2Thread,
  reduceThreadStreamItem,
  type ThreadStreamAccumulator,
} from './protocol-v2';
import { record, T3Rpc } from './rpc';
import type { T3Store } from './store';

const MAX_RECONNECT_ATTEMPTS = 5;
const WS_CONNECT_TIMEOUT_MS = 10_000;
const RPC_SUPERSEDED_MESSAGE = 'T3 RPC 连接已被取消或替代。';
const PENDING_THREAD_IDENTITY_MESSAGE = '待确认消息属于另一 T3 服务或项目，已阻止重试。';

export class UncertainWriteError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'UncertainWriteError';
  }
}

export interface RpcSocketLike extends EventTarget {
  send(data: string): void;
  close(): void;
}

export interface RpcBackendOptions {
  getSettings: () => Pick<Settings, 'cliPath' | 'provider' | 'model' | 'modelPresets'> & { serverUrl?: string };
  auth?: T3AuthManager;
  store?: T3Store;
  discoverFn?: typeof discoverLocalServer;
  discoverCliFn?: typeof discoverCliPath;
  resolveT3HomeFn?: typeof resolveT3Home;
  realpathFn?: (path: string) => Promise<string>;
  fetcher?: typeof fetch;
  createWebSocket?: (url: string) => RpcSocketLike;
  createRpc?: (socket: RpcSocketLike) => T3Rpc;
  randomId?: () => string;
  randomFn?: () => number;
  setTimeoutFn?: (fn: () => void, ms: number) => number;
  clearTimeoutFn?: (id: number) => void;
  onReconnectExhausted?: (reason: string, connectEpoch: number) => void;
}

interface ThreadSubscriptionState {
  threadId: string;
  acc: ThreadStreamAccumulator;
  listeners: Set<(event: BackendEvent) => void>;
  streamHandle?: { unsubscribe: () => void };
  resyncing: boolean;
  resyncGen: number;
  bufferedDuringResync: unknown[];
}

export interface RpcConnectionIdentity {
  origin: string;
  environmentId: string;
  projectId?: string;
}

interface PendingCreateThread {
  threadId: string;
  projectId: string;
  origin: string;
  environmentId: string;
  createCommitted: boolean;
}

function toBackendCapabilities(caps: Record<string, unknown>): BackendCapabilities {
  return {
    mode: 'rpc',
    supportsLiveCatalog: true,
    supportsProviderRefresh: caps.modelCatalogRefresh === true,
    supportsStreaming: true,
    supportsStop: caps.threadStop === true || caps.threadForceStop === true,
    supportsMidThreadModelSwitch: true,
    supportsRuntimeModeSwitch: true,
    supportsInteractionModeSwitch: true,
    supportsApprovals: true,
    supportsContextUsage: true,
    supportsQuotaUsage: true,
    supportsOlderSettled: caps.shellOlderSettled === true,
  };
}

function toWireModelSelection(sel: BackendModelSelection): Record<string, unknown> {
  return {
    instanceId: sel.instanceId,
    model: sel.model,
    ...(sel.options && sel.options.length > 0 ? { options: sel.options } : {}),
  };
}

function canonicalPath(p: string): string {
  const trimmed = p.trim().replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed;
}

function isTransportFailure(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.includes('连接') || msg.includes('发送') || msg.includes('超时') || msg.includes('中断');
}

/**
 * Primary RPC First backend talking directly to the local T3 Code server over
 * WebSocket Effect RPC + HTTP v2 with bounded incremental reconnect recovery.
 */
export class RpcBackend implements T3Backend {
  readonly mode = 'rpc' as const;

  private readonly auth: T3AuthManager;
  private readonly fetcher: typeof fetch;
  private readonly randomId: () => string;
  private readonly randomFn: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => number;
  private readonly clearTimer: (id: number) => void;

  private server?: DiscoveredServer;
  private remote = false;
  private capabilities: BackendCapabilities = toBackendCapabilities({});
  private serverCapabilities: Record<string, unknown> = {};
  private rpc?: T3Rpc;
  private shellSub?: { unsubscribe: () => void };
  private configSub?: { unsubscribe: () => void };

  private workspacePath = '';
  private requestedProjectId = '';
  private resolvedProjectId = '';
  private resolvedProjectWorkspaceRoot?: string;
  private shellSequence = 0;
  private shellLoaded = false;
  private shellProjects: Array<{ id: string; title: string; workspaceRoot: string }> = [];
  private shellThreads: CliThread[] = [];
  private readonly shellThreadSequences = new Map<string, number>();
  private readonly shellThreadTombstones = new Map<string, number>();
  private olderSettledInfo?: OlderSettledInfo;
  private shellProjectResolved = false;
  private recoveringShell = false;
  private providers: ProviderDescriptor[] = [];

  private readonly threadSubs = new Map<string, ThreadSubscriptionState>();
  private readonly pendingCreateThreads = new Map<string, PendingCreateThread>();
  private reconnectTimer?: number;
  private intentionalClose = true;
  private explicitDisconnect = false;
  private connectEpoch = 0;
  private transportAttemptGeneration = 0;

  constructor(private readonly options: RpcBackendOptions) {
    this.auth = options.auth ?? new T3AuthManager({ fetcher: options.fetcher });
    this.fetcher = options.fetcher ?? ((input: RequestInfo | URL, init?: RequestInit) => window.fetch(input, init));
    this.randomId = options.randomId ?? (() => randomUUID());
    this.randomFn = options.randomFn ?? Math.random;
    this.setTimer = options.setTimeoutFn ?? ((fn, ms) => window.setTimeout(fn, ms));
    this.clearTimer = options.clearTimeoutFn ?? (id => window.clearTimeout(id));
  }

  getConnectionEpoch(): number {
    return this.connectEpoch;
  }

  getConnectionIdentity(): RpcConnectionIdentity | undefined {
    if (!this.server) return undefined;
    return {
      origin: this.server.origin,
      environmentId: this.server.environmentId,
      ...(this.resolvedProjectId ? { projectId: this.resolvedProjectId } : {}),
    };
  }

  private assertEpoch(epoch: number): void {
    if (epoch !== this.connectEpoch) throw new LifecycleSupersededError(RPC_SUPERSEDED_MESSAGE);
  }

  private isCurrentTransport(epoch: number, attempt: number): boolean {
    return epoch === this.connectEpoch && attempt === this.transportAttemptGeneration;
  }

  private assertTransport(epoch: number, attempt: number): void {
    if (!this.isCurrentTransport(epoch, attempt)) throw new LifecycleSupersededError(RPC_SUPERSEDED_MESSAGE);
  }

  private getCliContext(): { cliPath?: string; t3Home?: string } {
    const configured = this.options.getSettings().cliPath;
    const discoverCli = this.options.discoverCliFn ?? discoverCliPath;
    const resolveHome = this.options.resolveT3HomeFn ?? resolveT3Home;
    const cliPath = discoverCli(configured);
    const t3Home = resolveHome(cliPath);
    return { cliPath, t3Home };
  }

  private async normalizeFsPath(p: string): Promise<string> {
    const trimmed = p.trim();
    if (!trimmed) return '';
    const rf = this.options.realpathFn ?? realpath;
    try {
      return canonicalPath(await rf(trimmed));
    } catch {
      return canonicalPath(resolve(trimmed));
    }
  }

  private async clearAuth(): Promise<void> {
    // A remote pairing token is memory-only and single-use to obtain; transient
    // socket failures or reconnect exhaustion must not drop it (only a 401 or
    // plugin reload should require re-pairing).
    if (this.remote) return;
    const { cliPath, t3Home } = this.getCliContext();
    await this.auth.revokeAndClear(cliPath, t3Home);
  }

  private serverLabel(): string {
    return this.remote ? '远程' : '本地';
  }

  private async ensureSession(): Promise<{ origin: string; environmentId: string; token: string }> {
    if (!this.server) throw new Error(`尚未连接到${this.serverLabel()} T3 Code 服务。`);
    // Remote servers authenticate only through a one-time pairing code; never
    // invoke the local t3 CLI to issue (or renew) credentials for another host.
    const session = this.remote
      ? await this.auth.ensureSession({
        origin: this.server.origin,
        environmentId: this.server.environmentId,
      })
      : await this.auth.ensureSession({
        origin: this.server.origin,
        environmentId: this.server.environmentId,
        ...this.getCliContext(),
      });
    return { origin: session.origin, environmentId: session.environmentId, token: session.token };
  }

  private async httpRequest(
    path: string,
    init: RequestInit & { isOrchestration?: boolean } = {},
  ): Promise<Response> {
    if (!this.server) throw new Error(`尚未连接到${this.serverLabel()} T3 Code 服务。`);
    const epoch = this.connectEpoch;
    const server = this.server;
    const doFetch = async (token: string): Promise<Response> => {
      this.assertEpoch(epoch);
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      if (init.isOrchestration) {
        headers.set('x-t3-orchestration-protocol', '2');
      }
      const response = await this.fetcher(new URL(path, server.origin), {
        ...init,
        headers,
        credentials: 'omit',
        redirect: 'error',
        signal: init.signal ?? AbortSignal.timeout(10_000),
      });
      this.assertEpoch(epoch);
      return response;
    };

    const session = await this.ensureSession();
    let res = await doFetch(session.token);
    if (res.status === 401) {
      const renewed = await this.auth.renewOnUnauthorized({
        origin: server.origin,
        environmentId: server.environmentId,
        ...(this.remote ? {} : this.getCliContext()),
      });
      res = await doFetch(renewed.token);
    }
    return res;
  }

  private async httpJson(path: string, init: RequestInit & { isOrchestration?: boolean } = {}): Promise<unknown> {
    const res = await this.httpRequest(path, init);
    if (!res.ok) {
      throw new Error(redactSensitiveText(`T3 HTTP v2 请求失败（HTTP ${res.status}）。`));
    }
    return res.json();
  }

  private async mintWsTicket(): Promise<string> {
    let res = await this.httpRequest('/api/auth/websocket-ticket/rpc', { method: 'POST' });
    if (res.status === 404) {
      res = await this.httpRequest('/api/auth/websocket-ticket', { method: 'POST' });
    }
    if (!res.ok) {
      throw new Error(redactSensitiveText(`无法获取 T3 WebSocket Ticket（HTTP ${res.status}）。`));
    }
    const body = record(await res.json());
    if (typeof body.ticket !== 'string' || !body.ticket) {
      throw new Error('T3 Code 返回了无效的 WebSocket Ticket。');
    }
    return body.ticket;
  }

  private async openRpcSocket(ticket: string): Promise<T3Rpc> {
    if (!this.server) throw new Error(`尚未发现${this.serverLabel()} T3 Code 服务。`);
    const wsUrl = new URL('/ws', this.server.origin);
    wsUrl.protocol = wsUrl.protocol === 'https:' ? 'wss:' : 'ws:';
    wsUrl.searchParams.set('orchestrationProtocol', '2');
    wsUrl.searchParams.set('wsTicket', ticket);

    const socketFactory = this.options.createWebSocket ?? ((url: string) => new WebSocket(url));
    const socket = socketFactory(wsUrl.toString());

    await new Promise<void>((resolveReady, rejectReady) => {
      let settled = false;
      const timer = this.setTimer(() => {
        if (settled) return;
        settled = true;
        cleanup();
        socket.close();
        rejectReady(new Error(`连接${this.serverLabel()} T3 WebSocket 超时。`));
      }, WS_CONNECT_TIMEOUT_MS);

      const cleanup = () => {
        this.clearTimer(timer);
        socket.removeEventListener('open', onOpen);
        socket.removeEventListener('error', onErr);
        socket.removeEventListener('close', onClose);
      };
      const onOpen = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolveReady();
      };
      const onErr = () => {
        if (settled) return;
        settled = true;
        cleanup();
        socket.close();
        rejectReady(new Error('无法建立 T3 WebSocket RPC 连接。'));
      };
      const onClose = () => {
        if (settled) return;
        settled = true;
        cleanup();
        rejectReady(new Error('T3 WebSocket 在握手完成前关闭。'));
      };

      socket.addEventListener('open', onOpen);
      socket.addEventListener('error', onErr);
      socket.addEventListener('close', onClose);
    });

    return (this.options.createRpc ?? (s => new T3Rpc(s)))(socket);
  }

  private async resolveEffectiveProjectId(): Promise<void> {
    if (this.requestedProjectId) {
      this.resolvedProjectId = this.requestedProjectId;
      this.resolvedProjectWorkspaceRoot = this.shellProjects.find(p => p.id === this.requestedProjectId)?.workspaceRoot;
      return;
    }
    if (this.remote) {
      // A remote workspace root lives on another machine; never match it by a local path.
      this.resolvedProjectId = '';
      this.resolvedProjectWorkspaceRoot = undefined;
      return;
    }
    const epoch = this.connectEpoch;
    const target = await this.normalizeFsPath(this.workspacePath);
    if (epoch !== this.connectEpoch) return;
    if (!target) {
      this.resolvedProjectId = '';
      this.resolvedProjectWorkspaceRoot = undefined;
      return;
    }
    for (const proj of this.shellProjects) {
      const root = await this.normalizeFsPath(proj.workspaceRoot);
      if (epoch !== this.connectEpoch) return;
      if (root === target) {
        this.resolvedProjectId = proj.id;
        this.resolvedProjectWorkspaceRoot = proj.workspaceRoot;
        return;
      }
    }
    this.resolvedProjectId = '';
    this.resolvedProjectWorkspaceRoot = undefined;
  }

  getResolvedProjectWorkspaceRoot(): string | undefined {
    return this.resolvedProjectWorkspaceRoot;
  }

  private filteredThreads(projectIdOverride?: string): CliThread[] {
    const pid = (projectIdOverride ?? this.resolvedProjectId).trim();
    if (!pid) return [];
    return this.shellThreads.filter(t => t.projectId === pid);
  }

  private syncThreadsToStore(): void {
    if (!this.shellProjectResolved) return;
    this.options.store?.setThreads(this.filteredThreads());
  }

  private syncOlderSettledToStore(): void {
    if (!this.shellProjectResolved) return;
    const info = this.olderSettledInfo;
    if (!info) {
      this.options.store?.setOlderSettled(undefined);
      return;
    }
    const count = info.counts.find(c => c.projectId === this.resolvedProjectId)?.count ?? 0;
    this.options.store?.setOlderSettled({ before: info.before, ...(info.threadId ? { threadId: info.threadId } : {}), asOfSequence: info.asOfSequence, count });
  }

  private async requestShellSnapshot(resumeFrom?: number) {
    const qs = new URLSearchParams({ omitIdleSubagents: '1', omitOlderSettled: '1' });
    if (resumeFrom !== undefined && resumeFrom > 0) {
      qs.set('resumeFrom', String(resumeFrom));
    }
    const raw = await this.httpJson(`/api/orchestration/shell?${qs.toString()}`, { isOrchestration: true });
    return parseShellSnapshot(raw);
  }

  private applyShellSnapshot(parsed: ReturnType<typeof parseShellSnapshot>, merge: boolean): void {
    if (!merge) {
      this.shellThreadSequences.clear();
      this.shellThreadTombstones.clear();
    }
    if (merge) {
      const projects = new Map(this.shellProjects.map(p => [p.id, p] as const));
      for (const p of parsed.projects) projects.set(p.id, p);
      this.shellProjects = [...projects.values()];
      const threads = new Map(this.shellThreads.map(t => [t.threadId, t] as const));
      for (const t of parsed.threads) threads.set(t.threadId, t);
      this.shellThreads = [...threads.values()];
    } else {
      this.shellProjects = parsed.projects;
      this.shellThreads = parsed.threads;
    }
    for (const thread of parsed.threads) {
      const sequence = this.shellThreadSequences.get(thread.threadId) ?? -1;
      const tombstone = this.shellThreadTombstones.get(thread.threadId) ?? -1;
      if (parsed.snapshotSequence >= sequence && parsed.snapshotSequence > tombstone) {
        this.shellThreadSequences.set(thread.threadId, parsed.snapshotSequence);
        this.shellThreadTombstones.delete(thread.threadId);
      }
    }
    this.shellSequence = Math.max(this.shellSequence, parsed.snapshotSequence);
    if (parsed.olderSettled) this.olderSettledInfo = parsed.olderSettled;
    else if (!merge) this.olderSettledInfo = undefined;
  }

  private async resolveSnapshotAndSync(
    expectedEpoch = this.connectEpoch,
    expectedAttempt = this.transportAttemptGeneration,
  ): Promise<void> {
    this.assertTransport(expectedEpoch, expectedAttempt);
    const epoch = expectedEpoch;
    this.shellProjectResolved = false;
    await this.resolveEffectiveProjectId();
    this.assertTransport(expectedEpoch, expectedAttempt);
    this.shellProjectResolved = true;
    if (!this.resolvedProjectId && this.workspacePath && !this.remote && !this.recoveringShell) {
      await this.recoverShellSnapshot(epoch, expectedAttempt);
      return;
    }
    this.assertTransport(expectedEpoch, expectedAttempt);
    this.syncOlderSettledToStore();
    this.syncThreadsToStore();
  }

  /** If a snapshot cannot name the current project, re-read a full snapshot once before publishing. */
  private async recoverShellSnapshot(
    epoch = this.connectEpoch,
    expectedAttempt = this.transportAttemptGeneration,
  ): Promise<void> {
    this.assertTransport(epoch, expectedAttempt);
    this.recoveringShell = true;
    try {
      const full = await this.requestShellSnapshot();
      this.assertTransport(epoch, expectedAttempt);
      if (!full.resumable) this.applyShellSnapshot(full, false);
      await this.resolveEffectiveProjectId();
    } finally {
      this.recoveringShell = false;
    }
    this.assertTransport(epoch, expectedAttempt);
    this.shellProjectResolved = true;
    this.syncOlderSettledToStore();
    this.syncThreadsToStore();
  }

  private async fetchShellSnapshot(
    resumeFrom?: number,
    expectedEpoch = this.connectEpoch,
    expectedAttempt = this.transportAttemptGeneration,
  ): Promise<void> {
    const parsed = await this.requestShellSnapshot(resumeFrom);
    this.assertTransport(expectedEpoch, expectedAttempt);
    this.shellLoaded = true;
    if (parsed.resumable) return;
    // HTTP resumeFrom answers either `{ resumable: true }` or a full authoritative snapshot.
    this.applyShellSnapshot(parsed, false);
    await this.resolveSnapshotAndSync(expectedEpoch, expectedAttempt);
  }

  private handleShellStreamItem(
    rawItem: unknown,
    expectedEpoch = this.connectEpoch,
    expectedAttempt = this.transportAttemptGeneration,
  ): void {
    if (!this.isCurrentTransport(expectedEpoch, expectedAttempt)) return;
    const item = record(rawItem);
    const kind = item.kind;
    if (kind === 'snapshot') {
      const parsed = parseShellSnapshot(item.snapshot);
      this.shellLoaded = true;
      if (parsed.resumable) return;
      // Enrichment refreshes reuse `kind: 'snapshot'` with only changed projects and no threads;
      // they must be merged. Authoritative snapshots arrive before `synchronized` and replace.
      const isEnrichmentRefresh = item.resolvedRepositoryIdentityRoots !== undefined;
      this.applyShellSnapshot(parsed, isEnrichmentRefresh);
      void this.resolveSnapshotAndSync(expectedEpoch, expectedAttempt).catch(() => undefined);
      return;
    }
    if (kind === 'snapshot-required') {
      void this.fetchShellSnapshot().catch(() => undefined);
      return;
    }
    const seq = typeof item.sequence === 'number' ? item.sequence : undefined;
    if (seq !== undefined && seq > this.shellSequence) {
      this.shellSequence = seq;
    }
    if (kind === 'thread.updated') {
      const parsed = parseV2Thread(item.thread);
      if (!parsed) return;
      const eventSequence = seq ?? this.shellSequence;
      const currentSequence = this.shellThreadSequences.get(parsed.threadId) ?? -1;
      const tombstone = this.shellThreadTombstones.get(parsed.threadId) ?? -1;
      if (eventSequence < currentSequence || eventSequence <= tombstone) return;
      const archived = item.location === 'archive' || parsed.archived === true;
      const updated: CliThread = archived ? { ...parsed, archived: true } : parsed;
      const idx = this.shellThreads.findIndex(t => t.threadId === updated.threadId);
      if (idx < 0) {
        this.shellThreads = [...this.shellThreads, updated];
      } else {
        const copy = [...this.shellThreads];
        copy[idx] = updated;
        this.shellThreads = copy;
      }
      this.shellThreadSequences.set(updated.threadId, eventSequence);
      this.shellThreadTombstones.delete(updated.threadId);
      this.syncThreadsToStore();
    } else if (kind === 'thread.removed' && typeof item.threadId === 'string') {
      const eventSequence = seq ?? this.shellSequence;
      const currentSequence = this.shellThreadSequences.get(item.threadId) ?? -1;
      const tombstone = this.shellThreadTombstones.get(item.threadId) ?? -1;
      if (eventSequence < currentSequence || eventSequence <= tombstone) return;
      this.shellThreads = this.shellThreads.filter(t => t.threadId !== item.threadId);
      this.shellThreadSequences.delete(item.threadId);
      this.shellThreadTombstones.set(item.threadId, eventSequence);
      this.syncThreadsToStore();
    } else if (kind === 'project.updated') {
      const p = record(item.project);
      if (typeof p.id === 'string' && typeof p.workspaceRoot === 'string') {
        const nextProj = { id: p.id, title: typeof p.title === 'string' ? p.title : p.id, workspaceRoot: p.workspaceRoot };
        const idx = this.shellProjects.findIndex(existing => existing.id === nextProj.id);
        this.shellProjects = idx < 0
          ? [...this.shellProjects, nextProj]
          : this.shellProjects.map(existing => existing.id === nextProj.id ? nextProj : existing);
        const epoch = this.connectEpoch;
        this.shellProjectResolved = false;
        void this.resolveEffectiveProjectId().then(() => {
          if (epoch !== this.connectEpoch) return;
          this.shellProjectResolved = true;
          if (!this.intentionalClose) {
            this.syncOlderSettledToStore();
            this.syncThreadsToStore();
          }
        });
      }
    }
  }

  private handleServerConfigStreamItem(rawItem: unknown): void {
    const ev = record(rawItem);
    const config = record(ev.config);
    const providersRaw = config.providers ?? ev.providers;
    if (Array.isArray(providersRaw)) {
      this.providers = parseServerProviders(providersRaw);
      this.options.store?.setProviders(this.providers);
      return;
    }
    if (ev.type === 'providerStatusDeltas' || ev.type === 'usageLimitSourcesUpdated') {
      void this.getProviders(false).catch(() => undefined);
    }
  }

  private async attachSubscriptions(
    isReconnect: boolean,
    expectedEpoch = this.connectEpoch,
    expectedAttempt = this.transportAttemptGeneration,
  ): Promise<void> {
    if (!this.rpc) return;
    this.assertTransport(expectedEpoch, expectedAttempt);
    const currentRpc = this.rpc;
    const shellPayload: Record<string, unknown> = {
      httpSnapshotFallback: true,
      requestCompletionMarker: true,
      ...(this.serverCapabilities.shellOlderSettled === true ? { omitOlderSettled: true } : {}),
      ...(this.serverCapabilities.shellThreadFamilies === true ? { omitIdleSubagents: true } : {}),
      ...(isReconnect && this.shellSequence > 0 ? { afterSequence: this.shellSequence } : {}),
    };
    const shellHandle = this.rpc.subscribe('orchestration.subscribeShell', shellPayload, chunk => {
      if (!this.isCurrentTransport(expectedEpoch, expectedAttempt) || this.rpc !== currentRpc) return;
      this.handleShellStreamItem(chunk, expectedEpoch, expectedAttempt);
    });
    void shellHandle.result.catch(() => undefined);
    this.shellSub = { unsubscribe: shellHandle.unsubscribe };

    const cfgHandle = this.rpc.subscribe('subscribeServerConfig', { usageLimitSources: true }, chunk => {
      if (!this.isCurrentTransport(expectedEpoch, expectedAttempt) || this.rpc !== currentRpc) return;
      this.handleServerConfigStreamItem(chunk);
    });
    void cfgHandle.result.catch(() => undefined);
    this.configSub = { unsubscribe: cfgHandle.unsubscribe };

    for (const sub of this.threadSubs.values()) {
      this.startThreadStream(sub);
    }
  }

  private startThreadStream(sub: ThreadSubscriptionState): void {
    const currentRpc = this.rpc;
    if (!currentRpc) return;
    sub.streamHandle?.unsubscribe();
    sub.resyncGen++;
    sub.resyncing = false;
    sub.bufferedDuringResync = [];
    const epoch = this.connectEpoch;
    const attempt = this.transportAttemptGeneration;
    let unsubscribed = false;
    const afterSeq = sub.acc.detail?.lastSequence;
    const payload: Record<string, unknown> = {
      threadId: sub.threadId,
      acceptBoundedSnapshot: true,
      acceptCompactTurnItems: true,
      acceptDeferredWork: true,
      requestCompletionMarker: true,
      ...(afterSeq !== undefined && afterSeq > 0 ? { afterSequence: afterSeq } : {}),
    };
    const handle = currentRpc.subscribe('orchestration.subscribeThread', payload, chunk => {
      if (!this.isCurrentTransport(epoch, attempt) || this.rpc !== currentRpc) return;
      this.handleThreadChunk(sub, chunk);
    });
    const wrappedUnsub = () => {
      unsubscribed = true;
      handle.unsubscribe();
    };
    sub.streamHandle = { unsubscribe: wrappedUnsub };
    void handle.result.catch(error => {
      if (
        unsubscribed
        || this.intentionalClose
        || !this.isCurrentTransport(epoch, attempt)
        || this.rpc !== currentRpc
        || currentRpc.isClosed
        || this.threadSubs.get(sub.threadId) !== sub
        || sub.streamHandle?.unsubscribe !== wrappedUnsub
      ) {
        return;
      }
      sub.streamHandle = undefined;
      const message = redactSensitiveText(error instanceof Error ? error.message : '会话订阅被服务端拒绝。');
      for (const listener of [...sub.listeners]) {
        listener({ type: 'error', message });
      }
    });
  }

  private emitThreadDetail(sub: ThreadSubscriptionState, detail: ThreadDetail): void {
    this.options.store?.setThreadDetail(sub.threadId, detail);
    const idx = this.shellThreads.findIndex(t => t.threadId === detail.thread.threadId);
    if (idx >= 0) {
      const copy = [...this.shellThreads];
      copy[idx] = { ...copy[idx], ...detail.thread };
      this.shellThreads = copy;
      this.syncThreadsToStore();
    }
    for (const listener of [...sub.listeners]) {
      listener({ type: 'thread.detail', detail });
    }
  }

  private async resyncThreadOverHttp(sub: ThreadSubscriptionState): Promise<void> {
    if (sub.resyncing) return;
    const epoch = this.connectEpoch;
    const resyncGen = ++sub.resyncGen;
    sub.resyncing = true;
    sub.bufferedDuringResync = [];
    try {
      for (const listener of [...sub.listeners]) {
        listener({ type: 'thread.resync-required', threadId: sub.threadId });
      }
      const raw = await this.httpJson(
        `/api/orchestration/threads/${encodeURIComponent(sub.threadId)}/bounded?compactTurnItems=1&deferWork=1`,
        { isOrchestration: true },
      );
      if (
        epoch !== this.connectEpoch
        || this.threadSubs.get(sub.threadId) !== sub
        || this.intentionalClose
        || resyncGen !== sub.resyncGen
      ) {
        return;
      }
      const parsed = parseThreadSnapshot(raw, sub.threadId);
      const mergedAcc: ThreadStreamAccumulator = {
        rawProjection: parsed.rawProjection,
        seenEventIds: new Set(),
        detail: { ...parsed.detail, synchronized: true },
      };
      const buffered = sub.bufferedDuringResync;
      sub.bufferedDuringResync = [];
      for (const chunk of buffered) {
        const nextRes = reduceThreadStreamItem(mergedAcc, chunk, sub.threadId);
        if (nextRes.detail && !nextRes.detail.synchronized) {
          mergedAcc.detail = { ...nextRes.detail, synchronized: true };
        }
      }
      const prevDetail = sub.acc.detail;
      if (prevDetail && mergedAcc.detail && mergedAcc.detail.lastSequence < prevDetail.lastSequence) {
        return;
      }
      sub.acc.rawProjection = mergedAcc.rawProjection;
      sub.acc.seenEventIds = mergedAcc.seenEventIds;
      sub.acc.detail = mergedAcc.detail;
      if (sub.acc.detail) {
        this.emitThreadDetail(sub, sub.acc.detail);
      }
    } catch (error) {
      if (epoch !== this.connectEpoch || this.threadSubs.get(sub.threadId) !== sub || resyncGen !== sub.resyncGen) return;
      const message = redactSensitiveText(error instanceof Error ? error.message : '重新同步会话失败。');
      for (const listener of [...sub.listeners]) {
        listener({ type: 'error', message });
      }
    } finally {
      if (resyncGen === sub.resyncGen) {
        sub.resyncing = false;
        sub.bufferedDuringResync = [];
      }
    }
  }

  private handleThreadChunk(sub: ThreadSubscriptionState, rawChunk: unknown): void {
    const item = record(rawChunk);
    const chunkKind = typeof item.kind === 'string' ? item.kind : undefined;
    if (sub.resyncing) {
      if (chunkKind === 'snapshot-required') {
        return;
      }
      if (chunkKind === 'snapshot') {
        const incoming = parseThreadSnapshot(item, sub.threadId);
        if (!sub.acc.detail || incoming.detail.lastSequence >= sub.acc.detail.lastSequence) {
          sub.resyncGen++;
          sub.resyncing = false;
          sub.bufferedDuringResync = [];
          sub.acc.rawProjection = incoming.rawProjection;
          sub.acc.detail = { ...incoming.detail, synchronized: false };
          sub.acc.seenEventIds.clear();
          this.emitThreadDetail(sub, sub.acc.detail);
        }
        return;
      }
      if (chunkKind === 'event' || chunkKind === 'unknown-event') {
        sub.bufferedDuringResync.push(rawChunk);
      }
      if (sub.acc.detail) {
        const res = reduceThreadStreamItem(sub.acc, rawChunk, sub.threadId);
        if (res.detail) {
          this.emitThreadDetail(sub, res.detail);
        }
      }
      return;
    }

    const res = reduceThreadStreamItem(sub.acc, rawChunk, sub.threadId);
    if (res.resyncRequired) {
      void this.resyncThreadOverHttp(sub);
      return;
    }
    if (res.detail) {
      this.emitThreadDetail(sub, res.detail);
    }
  }

  private cleanupSocketAndSubs(): void {
    this.shellSub?.unsubscribe();
    this.shellSub = undefined;
    this.configSub?.unsubscribe();
    this.configSub = undefined;
    for (const sub of this.threadSubs.values()) {
      sub.streamHandle?.unsubscribe();
      sub.streamHandle = undefined;
    }
    this.rpc?.close();
    this.rpc = undefined;
  }

  private scheduleReconnect(attempt = 0): void {
    if (this.intentionalClose || !this.server) return;
    if (this.reconnectTimer) {
      this.clearTimer(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    if (attempt >= MAX_RECONNECT_ATTEMPTS) {
      this.options.onReconnectExhausted?.(`与${this.serverLabel()} T3 Code 服务断线且重连次数已达上限。`, this.connectEpoch);
      return;
    }
    const baseMs = Math.min(1000 * (2 ** attempt), 30_000);
    const jitterMs = Math.round(baseMs * (0.5 + 0.5 * this.randomFn()));
    this.reconnectTimer = this.setTimer(() => {
      this.reconnectTimer = undefined;
      void this.attemptReconnect(attempt);
    }, jitterMs);
  }

  private async attemptReconnect(attempt: number): Promise<void> {
    if (this.intentionalClose || !this.server) return;
    const epoch = this.connectEpoch;
    try {
      await this.establishTransport(true, epoch);
      if (!this.intentionalClose && epoch === this.connectEpoch) {
        this.options.store?.setConnection('connected-rpc', this.capabilities);
      }
    } catch (error) {
      if (error instanceof LifecycleSupersededError) return;
      if (!this.intentionalClose && epoch === this.connectEpoch) {
        this.scheduleReconnect(attempt + 1);
      }
    }
  }

  private async establishTransport(isReconnect: boolean, expectedEpoch = this.connectEpoch): Promise<void> {
    const transportAttempt = ++this.transportAttemptGeneration;
    this.cleanupSocketAndSubs();
    const ticket = await this.mintWsTicket();
    this.assertTransport(expectedEpoch, transportAttempt);
    const rpc = await this.openRpcSocket(ticket);
    if (!this.isCurrentTransport(expectedEpoch, transportAttempt)) {
      rpc.close();
      throw new LifecycleSupersededError(RPC_SUPERSEDED_MESSAGE);
    }
    this.rpc = rpc;

    void rpc.disconnected.then(() => {
      if (this.rpc !== rpc || this.intentionalClose) return;
      this.cleanupSocketAndSubs();
      this.options.store?.setConnection('reconnecting', this.capabilities, '连接中断，正在重连...');
      this.scheduleReconnect(0);
    });

    try {
      await Promise.all([
        this.fetchShellSnapshot(isReconnect && this.shellSequence > 0 ? this.shellSequence : undefined, expectedEpoch, transportAttempt),
        this.getProviders(false, expectedEpoch, transportAttempt),
      ]);
      this.assertTransport(expectedEpoch, transportAttempt);
      await this.attachSubscriptions(isReconnect, expectedEpoch, transportAttempt);
    } catch (error) {
      if (this.rpc === rpc) this.cleanupSocketAndSubs();
      throw error;
    }
  }

  async connect(projectWorkspacePath: string, projectId: string): Promise<BackendCapabilities> {
    const epoch = ++this.connectEpoch;
    this.explicitDisconnect = false;
    this.intentionalClose = true;
    if (this.reconnectTimer) {
      this.clearTimer(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    this.cleanupSocketAndSubs();
    this.shellLoaded = false;
    this.shellSequence = 0;
    this.shellThreadSequences.clear();
    this.shellThreadTombstones.clear();
    this.olderSettledInfo = undefined;
    this.shellProjectResolved = false;
    this.options.store?.setOlderSettled(undefined);
    this.options.store?.setOlderSettled(undefined);

    this.workspacePath = projectWorkspacePath.trim();
    this.requestedProjectId = projectId.trim();

    const discover = this.options.discoverFn ?? discoverLocalServer;
    const discovered = await discover({
      serverUrl: this.options.getSettings().serverUrl?.trim() || undefined,
      cliPath: this.options.getSettings().cliPath,
    });
    if (epoch !== this.connectEpoch) {
      if (this.explicitDisconnect) {
        await this.clearAuth().catch(() => undefined);
      }
      throw new Error('T3 RPC 连接已被取消或替代。');
    }
    this.remote = !isLoopbackOrigin(discovered.origin);
    this.server = discovered;
    this.serverCapabilities = this.server.capabilities;
    this.capabilities = toBackendCapabilities(this.serverCapabilities);

    await this.ensureSession();
    if (epoch !== this.connectEpoch) {
      if (this.explicitDisconnect) {
        await this.clearAuth().catch(() => undefined);
      }
      throw new Error('T3 RPC 连接已被取消或替代。');
    }
    try {
      await this.establishTransport(false, epoch);
    } catch (error) {
      this.assertEpoch(epoch);
      this.intentionalClose = true;
      if (this.reconnectTimer) {
        this.clearTimer(this.reconnectTimer);
        this.reconnectTimer = undefined;
      }
      this.cleanupSocketAndSubs();
      throw error;
    }
    if (epoch !== this.connectEpoch || !this.rpc) {
      if (this.explicitDisconnect) {
        await this.clearAuth().catch(() => undefined);
      }
      throw new Error('T3 RPC 连接已被取消或替代。');
    }
    this.intentionalClose = false;
    return this.capabilities;
  }

  async disconnect(): Promise<void> {
    this.connectEpoch++;
    this.explicitDisconnect = true;
    this.intentionalClose = true;
    if (this.reconnectTimer) {
      this.clearTimer(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    this.cleanupSocketAndSubs();
    this.threadSubs.clear();
    this.olderSettledInfo = undefined;
    this.shellProjectResolved = false;
    this.options.store?.setOlderSettled(undefined);
    await this.clearAuth();
  }

  async getProviders(
    refresh = false,
    expectedEpoch = this.connectEpoch,
    expectedAttempt = this.transportAttemptGeneration,
  ): Promise<ProviderDescriptor[]> {
    if (!this.rpc) throw new Error('T3 RPC 尚未建立连接。');
    if (refresh && this.capabilities.supportsProviderRefresh) {
      await this.rpc.request('server.refreshProviders', {
        ...(this.remote || !this.workspacePath ? {} : { cwd: this.workspacePath }),
        fresh: true,
        refreshModels: true,
      }).result;
    }
    const raw = record(await this.rpc.request('server.getConfig', {}).result);
    this.assertTransport(expectedEpoch, expectedAttempt);
    this.providers = parseServerProviders(raw.providers);
    this.options.store?.setProviders(this.providers);
    return this.providers;
  }

  async listThreads(projectId: string, expectedEpoch = this.connectEpoch): Promise<CliThread[]> {
    if (!this.shellLoaded) {
      await this.fetchShellSnapshot(undefined, expectedEpoch);
    }
    if (expectedEpoch !== this.connectEpoch) return this.filteredThreads(projectId || this.resolvedProjectId);
    return this.filteredThreads(projectId || this.resolvedProjectId);
  }

  async loadOlderThreads(input: { before: string; threadId?: string; limit?: number }): Promise<OlderSettledPage> {
    if (!this.rpc) throw new Error('T3 RPC 尚未建立连接。');
    if (!this.resolvedProjectId) throw new Error('尚未解析当前 T3 项目，无法加载更早会话。');
    const epoch = this.connectEpoch;
    const limit = Math.max(1, Math.min(50, Math.floor(input.limit ?? 20)));
    const payload = {
      before: { settledAt: input.before, ...(input.threadId ? { threadId: input.threadId } : {}) },
      projectIds: [this.resolvedProjectId],
      limit,
    };
    const result = await this.rpc.request('orchestration.getOlderSettledThreads', payload).result;
    this.assertEpoch(epoch);
    const page = parseOlderSettledPage(result, this.resolvedProjectId);
    const prev = this.olderSettledInfo;
    if (prev) {
      const last = page.threads.at(-1);
      const nextBefore = last?.settledAt ?? prev.before;
      const nextThreadId = last?.threadId ?? prev.threadId;
      let asOfSequence = page.snapshotSequence;
      let counts = prev.counts.map(c => c.projectId === this.resolvedProjectId
        ? { ...c, count: page.threads.length === 0 ? 0 : Math.max(0, c.count - page.threads.length) }
        : c);
      if (page.threads.length > 0) {
        // A limit:0 read returns exact remaining counts below the new cursor.
        try {
          const rawCounts = await this.rpc.request('orchestration.getOlderSettledThreads', {
            before: { settledAt: nextBefore, ...(nextThreadId ? { threadId: nextThreadId } : {}) },
            projectIds: [this.resolvedProjectId],
            limit: 0,
          }).result;
          const countPage = parseOlderSettledPage(rawCounts, this.resolvedProjectId);
          counts = countPage.counts;
          asOfSequence = countPage.snapshotSequence || asOfSequence;
        } catch {
          // Keep the approximate decremented count when the count refresh fails.
        }
        this.assertEpoch(epoch);
      }
      this.olderSettledInfo = {
        before: nextBefore,
        ...(nextThreadId ? { threadId: nextThreadId } : {}),
        asOfSequence,
        counts,
      };
    }
    const merged = new Map(this.shellThreads.map(t => [t.threadId, t] as const));
    for (const thread of page.threads) {
      const currentSequence = this.shellThreadSequences.get(thread.threadId) ?? -1;
      const tombstone = this.shellThreadTombstones.get(thread.threadId) ?? -1;
      if (currentSequence > page.snapshotSequence || tombstone >= page.snapshotSequence) continue;
      merged.set(thread.threadId, thread);
      this.shellThreadSequences.set(thread.threadId, page.snapshotSequence);
      this.shellThreadTombstones.delete(thread.threadId);
    }
    this.shellThreads = [...merged.values()];
    this.shellSequence = Math.max(this.shellSequence, page.snapshotSequence);
    this.syncOlderSettledToStore();
    this.syncThreadsToStore();
    return page;
  }

  async openThread(threadId: string, onEvent: (event: BackendEvent) => void): Promise<{ unsubscribe: () => void }> {
    let sub = this.threadSubs.get(threadId);
    if (!sub) {
      sub = {
        threadId,
        acc: { rawProjection: {}, seenEventIds: new Set() },
        listeners: new Set([onEvent]),
        resyncing: false,
        resyncGen: 0,
        bufferedDuringResync: [],
      };
      this.threadSubs.set(threadId, sub);
      this.startThreadStream(sub);
    } else {
      sub.listeners.add(onEvent);
      if (sub.acc.detail) {
        onEvent({ type: 'thread.detail', detail: sub.acc.detail });
      }
      if (!sub.streamHandle && this.rpc) {
        this.startThreadStream(sub);
      }
    }

    return {
      unsubscribe: () => {
        const entry = this.threadSubs.get(threadId);
        if (!entry) return;
        entry.listeners.delete(onEvent);
        if (entry.listeners.size === 0) {
          entry.streamHandle?.unsubscribe();
          this.threadSubs.delete(threadId);
        }
      },
    };
  }

  getPendingThreadIdForCommand(commandId: string): string | undefined {
    return this.pendingCreateThreads.get(commandId)?.threadId;
  }

  async inspectPendingWrite(
    threadId: string,
    messageId: string,
  ): Promise<'committed' | 'thread-only' | 'missing' | 'unknown'> {
    try {
      const res = await this.httpRequest(
        `/api/orchestration/threads/${encodeURIComponent(threadId)}/bounded?compactTurnItems=1&deferWork=1`,
        { isOrchestration: true },
      );
      if (res.status === 404) return 'missing';
      if (!res.ok) return 'unknown';
      const parsed = parseThreadSnapshot(await res.json(), threadId);
      return parsed.detail.messages.some(m => m.id === messageId) ? 'committed' : 'thread-only';
    } catch {
      return 'unknown';
    }
  }

  async hasMessageOnServer(threadId: string, messageId: string): Promise<boolean> {
    return (await this.inspectPendingWrite(threadId, messageId)) === 'committed';
  }

  private async dispatchCommand(command: Record<string, unknown>, markUncertainOnTransportError = false): Promise<{ sequence?: number }> {
    if (!this.rpc) {
      const msg = 'T3 WebSocket 连接已断开，无法执行写操作。';
      throw markUncertainOnTransportError ? new UncertainWriteError(msg) : new Error(msg);
    }
    try {
      const res = record(await this.rpc.request('orchestration.dispatchCommand', command).result);
      return typeof res.sequence === 'number' ? { sequence: res.sequence } : {};
    } catch (error) {
      const cleanMsg = redactSensitiveText(error instanceof Error ? error.message : 'T3 指令执行失败。');
      if (error instanceof Error) error.message = cleanMsg;
      if (markUncertainOnTransportError && isTransportFailure(error)) {
        throw new UncertainWriteError(cleanMsg || '发送状态未知，请勿自动重发。', { cause: error });
      }
      throw new Error(cleanMsg, { cause: error });
    }
  }

  async sendMessage(input: SendMessageInput): Promise<{ threadId: string; runId?: string; sequence?: number }> {
    const epoch = this.connectEpoch;
    const projectId = input.projectId.trim() || this.resolvedProjectId;
    if (!projectId) {
      throw new Error(this.remote
        ? '远程 T3 Code 服务端未匹配到当前知识库项目；请在本地 T3 Code 中打开并添加当前知识库目录。'
        : '当前知识库目录尚未在 T3 Code 中添加为项目，请先在 T3 Code 中打开并添加当前知识库目录。');
    }

    let threadId = input.threadId?.trim();
    if (!threadId) {
      const existingPending = this.pendingCreateThreads.get(input.commandId);
      const currentIdentity = this.getConnectionIdentity();
      let createCommitted = false;
      if (existingPending) {
        if (!currentIdentity
          || existingPending.origin !== currentIdentity.origin
          || existingPending.environmentId !== currentIdentity.environmentId
          || (currentIdentity.projectId && existingPending.projectId !== currentIdentity.projectId)
          || existingPending.projectId !== projectId) {
          throw new Error(PENDING_THREAD_IDENTITY_MESSAGE);
        }
        threadId = existingPending.threadId;
        createCommitted = existingPending.createCommitted;
      } else {
        threadId = this.randomId();
        if (!currentIdentity) throw new Error('尚未建立 T3 RPC 服务身份，无法创建会话。');
        this.pendingCreateThreads.set(input.commandId, {
          threadId,
          projectId,
          origin: currentIdentity.origin,
          environmentId: currentIdentity.environmentId,
          createCommitted: false,
        });
      }
      if (!createCommitted) {
        const fallbackModel = this.options.getSettings();
        const wireSel = input.modelSelection
          ? toWireModelSelection(input.modelSelection)
          : { instanceId: fallbackModel.provider, model: fallbackModel.model };
        const title = (input.title ?? input.text).trim().replace(/\s+/g, ' ').slice(0, 80) || '新会话';
        await this.dispatchCommand({
          type: 'thread.create',
          commandId: `${input.commandId}:create`,
          threadId,
          projectId,
          title,
          modelSelection: wireSel,
          runtimeMode: input.runtimeMode ?? 'approval-required',
          interactionMode: input.interactionMode ?? 'default',
          branch: null,
          worktreePath: null,
          createdBy: 'user',
          creationSource: 'web',
        }, true);
        const pending = this.pendingCreateThreads.get(input.commandId);
        if (pending?.threadId === threadId) pending.createCommitted = true;
      }
      if (input.onThreadReady) {
        try {
          await input.onThreadReady(threadId);
        } catch {
          // Best-effort pre-dispatch subscription; send() attaches if stream was not opened.
        }
      }
    }

    this.assertEpoch(epoch);
    const result = await this.dispatchCommand({
      type: 'message.dispatch',
      commandId: input.commandId,
      threadId,
      messageId: input.messageId,
      text: input.text,
      attachments: [],
      ...(input.modelSelection ? { modelSelection: toWireModelSelection(input.modelSelection) } : {}),
      dispatchMode: { type: 'start_immediately' },
      createdBy: 'user',
      creationSource: 'web',
    }, true);

    this.pendingCreateThreads.delete(input.commandId);
    return { threadId, ...(result.sequence !== undefined ? { sequence: result.sequence } : {}) };
  }

  async stopThread(threadId: string, commandId: string, activeRunId?: string): Promise<void> {
    if (this.serverCapabilities.threadStop === true) {
      await this.dispatchCommand({
        type: 'thread.stop',
        commandId,
        threadId,
        reason: 'Stopped from T3-Codian',
      });
      return;
    }
    const detailRunId = activeRunId ?? this.options.store?.getSnapshot().activeThreadDetails.get(threadId)?.activeRunId;
    if (!detailRunId) {
      throw new Error('当前没有可中断的活动运行 ID。');
    }
    await this.dispatchCommand({
      type: 'run.interrupt',
      commandId,
      threadId,
      runId: detailRunId,
      reason: 'Interrupted from T3-Codian',
      holdQueue: true,
    });
  }

  async setModelSelection(threadId: string, commandId: string, selection: BackendModelSelection): Promise<void> {
    await this.dispatchCommand({
      type: 'thread.model-selection.set',
      commandId,
      threadId,
      modelSelection: toWireModelSelection(selection),
    });
  }

  async setRuntimeMode(threadId: string, commandId: string, runtimeMode: string): Promise<void> {
    await this.dispatchCommand({
      type: 'thread.runtime-mode.set',
      commandId,
      threadId,
      runtimeMode,
    });
  }

  async setInteractionMode(threadId: string, commandId: string, mode: 'default' | 'plan'): Promise<void> {
    await this.dispatchCommand({
      type: 'thread.interaction-mode.set',
      commandId,
      threadId,
      interactionMode: mode,
    });
  }

  async setThreadTag(threadId: string, commandId: string, tag: string, tagged: boolean): Promise<void> {
    const clean = tag.trim();
    const hasControlChar = [...clean].some(ch => {
      const code = ch.charCodeAt(0);
      return code < 0x20 || code === 0x7f;
    });
    if (!clean || clean.length > 64 || hasControlChar) {
      throw new Error('T3 会话标签必须为单行且不超过 64 字符。');
    }
    await this.dispatchCommand({
      type: 'thread.tag.set',
      commandId,
      threadId,
      tag: clean,
      tagged,
    });
  }

  async respondRuntimeRequest(input: ApprovalResponseInput): Promise<void> {
    const cachedReq = this.options.store?.getSnapshot().activeThreadDetails.get(input.threadId)?.runtimeRequests
      .find(r => r.id === input.requestId);
    const trimmedFeedback = input.feedback?.trim();
    const allowFeedback = Boolean(trimmedFeedback && cachedReq?.supportsFeedback === true && input.decision === 'decline');
    await this.dispatchCommand({
      type: 'runtime-request.respond',
      commandId: input.commandId,
      threadId: input.threadId,
      requestId: input.requestId,
      ...(input.decision ? { decision: input.decision } : {}),
      ...(allowFeedback ? { feedback: trimmedFeedback } : {}),
      ...(input.answers ? { answers: input.answers } : {}),
    });
  }
}
