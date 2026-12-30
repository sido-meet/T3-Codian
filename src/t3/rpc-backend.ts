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
  RemoteProjectDescriptor,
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
  serverVersion?: string;
  orchestrationProtocolVersion?: number;
  projectId?: string;
}

interface PendingCreateThread {
  threadId: string;
  projectId: string;
  origin: string;
  environmentId: string;
  createCommitted: boolean;
}

type RpcHttpResponse = Pick<Response, 'ok' | 'status'> & { body: unknown };

interface ShellRevision {
  sequence: number;
  source: 'snapshot' | 'live' | 'page';
}

function replacedByFullSnapshot(current: ShellRevision, sequence: number): boolean {
  return current.sequence < sequence || (current.sequence === sequence && current.source === 'snapshot');
}

function sameCursor(a: OlderSettledInfo, b?: OlderSettledInfo): boolean {
  return a.before === b?.before && a.asOfSequence === b.asOfSequence && a.counts.length === b.counts.length
    && a.counts.every((c, i) => c.projectId === b.counts[i].projectId && c.count === b.counts[i].count);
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
 * Bridge to an existing T3 Code server over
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
  // Undefined while resolving, empty when no project matches this Vault.
  private resolvedProjectId?: string;
  private projectRevision = 0;
  private shellSequence = 0;
  private fullShellSequence = -1;
  private shellLoaded = false;
  private readonly shellProjects = new Map<string, ShellRevision & { workspaceRoot: string; title: string }>();
  private readonly shellThreads = new Map<string, CliThread>();
  private displayedThreads: CliThread[] = [];
  // An ID with a revision but no thread is a deletion tombstone.
  private readonly shellThreadRevisions = new Map<string, ShellRevision>();
  private olderSettledInfo?: OlderSettledInfo & { firstPageSequence?: number };
  private publishedCursor?: { info: OlderSettledInfo; projectId: string };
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
    if (!this.server || !this.rpc) return undefined;
    return {
      origin: this.server.origin,
      environmentId: this.server.environmentId,
      serverVersion: this.server.serverVersion,
      orchestrationProtocolVersion: this.server.orchestrationProtocolVersion,
      ...(this.remote && !this.resolvedProjectId ? {} : { projectId: this.resolvedProjectId }),
    };
  }

  getRemoteProjects(): RemoteProjectDescriptor[] {
    if (!this.remote) return [];
    return [...this.shellProjects.entries()].map(([id, project]) => ({
      id,
      title: project.title,
      workspaceRoot: project.workspaceRoot,
    }));
  }

  async selectRemoteProject(projectId: string): Promise<void> {
    if (!this.remote) throw new Error('本机连接不需要选择远程项目。');
    const id = projectId.trim();
    if (!this.shellProjects.has(id)) throw new Error('远程项目不存在或已不可用，请刷新项目列表。');
    if (id === this.resolvedProjectId) {
      this.options.store?.setRemoteProjects(this.getRemoteProjects(), id);
      return;
    }
    // A project switch changes the remote execution context. Do not let old
    // thread streams, approval details, or history cursors leak into it.
    this.clearProjectProjection();
    this.requestedProjectId = id;
    await this.resolveSnapshotAndSync(this.connectEpoch, this.transportAttemptGeneration, false);
    if (this.resolvedProjectId !== id) throw new Error('远程项目选择未生效，请重新连接。');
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

  private async httpRequest(
    path: string,
    init: RequestInit & { isOrchestration?: boolean } = {},
  ): Promise<RpcHttpResponse> {
    if (!this.server) throw new Error(`尚未连接到${this.serverLabel()} T3 Code 服务。`);
    const epoch = this.connectEpoch;
    const attempt = this.transportAttemptGeneration;
    const { origin, environmentId } = this.server;
    // Remote sessions can only be paired. Never issue CLI credentials for another host.
    const options = { origin, environmentId, ...(this.remote ? {} : this.getCliContext()) };
    const request = async (retry: boolean): Promise<RpcHttpResponse> => {
      const lookup = retry ? this.auth.renewOnUnauthorized(options) : this.auth.ensureSession(options);
      const revision = this.auth.sessionRevision;
      const session = await lookup;
      const assertCurrent = () => {
        this.assertTransport(epoch, attempt);
        if (revision !== this.auth.sessionRevision || session !== this.auth.getCachedSession()
          || session.origin !== origin || session.environmentId !== environmentId) throw new LifecycleSupersededError();
      };
      assertCurrent();
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${session.token}`);
      if (init.isOrchestration) {
        headers.set('x-t3-orchestration-protocol', '2');
      }
      const response = await this.fetcher(new URL(path, origin), {
        ...init,
        headers,
        credentials: 'omit',
        redirect: 'error',
        signal: init.signal ?? AbortSignal.timeout(10_000),
      });
      assertCurrent();
      if (!retry && response.status === 401) return request(true);
      // Headers can arrive before a reconnect or new pairing, and the body after it.
      const body: unknown = response.ok ? await response.json() : undefined;
      assertCurrent();
      return { ok: response.ok, status: response.status, body };
    };
    return request(false);
  }

  private async httpJson(path: string, init: RequestInit & { isOrchestration?: boolean } = {}): Promise<unknown> {
    const res = await this.httpRequest(path, init);
    if (!res.ok) {
      throw new Error(redactSensitiveText(`T3 HTTP v2 请求失败（HTTP ${res.status}）。`));
    }
    return res.body;
  }

  private async mintWsTicket(): Promise<string> {
    let res = await this.httpRequest('/api/auth/websocket-ticket/rpc', { method: 'POST' });
    if (res.status === 404) {
      res = await this.httpRequest('/api/auth/websocket-ticket', { method: 'POST' });
    }
    if (!res.ok) {
      throw new Error(redactSensitiveText(`无法获取 T3 WebSocket Ticket（HTTP ${res.status}）。`));
    }
    const body = record(res.body);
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

  getResolvedProjectWorkspaceRoot(): string | undefined {
    return this.resolvedProjectId ? this.shellProjects.get(this.resolvedProjectId)?.workspaceRoot : undefined;
  }

  private filteredThreads(projectId = this.resolvedProjectId): CliThread[] {
    const pid = projectId?.trim();
    return pid ? [...this.shellThreads.values()].filter(t => t.projectId === pid) : [];
  }

  private syncThreadsToStore(): void {
    if (this.resolvedProjectId === undefined) return;
    this.displayedThreads = this.filteredThreads();
    this.options.store?.setThreads(this.displayedThreads);
  }

  private syncOlderSettledToStore(): void {
    const projectId = this.resolvedProjectId;
    if (projectId === undefined) return;
    const info = this.olderSettledInfo;
    if (!info) {
      this.publishedCursor = undefined;
      this.options.store?.setOlderSettled(undefined);
      return;
    }
    // The sidebar associates its in-flight load with the published cursor object.
    if (this.publishedCursor?.info === info && this.publishedCursor.projectId === projectId) return;
    this.publishedCursor = { info, projectId };
    const count = info.counts.find(c => c.projectId === projectId)?.count ?? 0;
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

  private clearShell(): void {
    this.fullShellSequence = -1;
    this.shellProjects.clear();
    this.shellThreads.clear();
    this.shellThreadRevisions.clear();
    this.olderSettledInfo = undefined;
  }

  private clearProjectProjection(): void {
    for (const sub of this.threadSubs.values()) {
      sub.resyncGen++;
      sub.streamHandle?.unsubscribe();
    }
    this.threadSubs.clear();
    this.pendingCreateThreads.clear();
    this.displayedThreads = [];
    this.olderSettledInfo = undefined;
    this.publishedCursor = undefined;
    const store = this.options.store;
    if (!store) return;
    for (const id of store.getSnapshot().activeThreadDetails.keys()) store.removeThreadDetail(id);
    store.setThreads([]);
    store.setOlderSettled(undefined);
    store.setRemoteProjects(this.getRemoteProjects());
  }

  private updateProject(id: string, workspaceRoot: string, sequence: number, source: 'live' | 'snapshot', title = id): boolean {
    const previous = this.shellProjects.get(id);
    if (previous && (sequence < previous.sequence || (sequence === previous.sequence && source === 'snapshot'))) return false;
    this.shellProjects.set(id, { workspaceRoot, title, sequence, source });
    return true;
  }

  private mergeThreads(
    { threads, snapshotSequence }: OlderSettledPage | ReturnType<typeof parseShellSnapshot>,
    source: 'snapshot' | 'page',
  ): void {
    const revision = { sequence: snapshotSequence, source };
    for (const thread of threads) {
      const id = thread.threadId;
      if (snapshotSequence <= (this.shellThreadRevisions.get(id)?.sequence ?? -1)) continue;
      this.shellThreads.set(id, thread);
      this.shellThreadRevisions.set(id, revision);
    }
  }

  private applyShellSnapshot(parsed: ReturnType<typeof parseShellSnapshot>, merge: boolean): boolean {
    const { snapshotSequence, olderSettled } = parsed;
    if (snapshotSequence < this.fullShellSequence) return false;
    if (!merge) {
      // Replace prior snapshots even at the same sequence. Live edits, removals
      // and loaded history at that sequence take precedence over the snapshot.
      this.fullShellSequence = snapshotSequence;
      for (const [id, project] of this.shellProjects) {
        if (replacedByFullSnapshot(project, snapshotSequence)) this.shellProjects.delete(id);
      }
      for (const [id, revision] of this.shellThreadRevisions) {
        if (!replacedByFullSnapshot(revision, snapshotSequence)) continue;
        this.shellThreads.delete(id);
        this.shellThreadRevisions.delete(id);
      }
      const cursor = this.olderSettledInfo;
      // A count read can be newer than the pages it describes. When a full
      // snapshot discards those pages, restart at its cursor so none are skipped.
      if (cursor && (cursor.firstPageSequence !== undefined
        ? cursor.firstPageSequence < snapshotSequence
        : cursor.asOfSequence <= snapshotSequence && !sameCursor(cursor, olderSettled))) {
        this.olderSettledInfo = undefined;
      }
    }
    for (const p of parsed.projects) this.updateProject(p.id, p.workspaceRoot, snapshotSequence, 'snapshot', p.title);
    this.mergeThreads(parsed, 'snapshot');
    this.shellSequence = Math.max(this.shellSequence, snapshotSequence);
    if (olderSettled && olderSettled.asOfSequence > (this.olderSettledInfo?.asOfSequence ?? -1)) {
      this.olderSettledInfo = olderSettled;
    }
    return true;
  }

  private async resolveSnapshotAndSync(epoch: number, attempt: number, recover = true): Promise<void> {
    const revision = ++this.projectRevision;
    this.resolvedProjectId = undefined;
    const current = () => revision === this.projectRevision && this.isCurrentTransport(epoch, attempt);
    let id = this.requestedProjectId;
    // Remote roots belong to another machine and cannot be matched by a local path.
    if (!id && !this.remote && this.workspacePath) {
      const target = await this.normalizeFsPath(this.workspacePath);
      if (!current()) return;
      for (const [key, project] of this.shellProjects) {
        const root = await this.normalizeFsPath(project.workspaceRoot);
        if (!current()) return;
        if (target && root === target) {
          id = key;
          break;
        }
      }
      if (!id && recover) {
        // Retry an incomplete shell once, without publishing a transient empty list.
        const full = await this.requestShellSnapshot();
        if (!current()) return;
        if (!full.resumable) {
          this.applyShellSnapshot(full, false);
          return this.resolveSnapshotAndSync(epoch, attempt, false);
        }
      }
    }
    this.resolvedProjectId = id;
    if (this.remote) this.options.store?.setRemoteProjects(this.getRemoteProjects(), id || undefined);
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
    // HTTP resumeFrom answers either `{ resumable: true }` or a full authoritative snapshot.
    const applied = !parsed.resumable && this.applyShellSnapshot(parsed, false);
    if (!applied && this.resolvedProjectId !== undefined) return;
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
      if (!this.applyShellSnapshot(parsed, isEnrichmentRefresh)) return;
      void this.resolveSnapshotAndSync(expectedEpoch, expectedAttempt).catch(() => undefined);
      return;
    }
    if (kind === 'snapshot-required') {
      void this.fetchShellSnapshot().catch(() => undefined);
      return;
    }
    const seq = typeof item.sequence === 'number' ? item.sequence : undefined;
    const sequence = seq ?? this.shellSequence;
    if (sequence < this.fullShellSequence) return;
    this.shellSequence = Math.max(this.shellSequence, sequence);
    if (kind === 'thread.updated' || kind === 'thread.removed') {
      const thread = kind === 'thread.updated' ? parseV2Thread(item.thread) : undefined;
      const id = kind === 'thread.removed' ? item.threadId : thread?.threadId;
      if (typeof id !== 'string') return;
      const previous = this.shellThreadRevisions.get(id)?.sequence;
      if (previous !== undefined && (sequence < previous || (sequence === previous && !this.shellThreads.has(id)))) return;
      if (thread) {
        if (item.location === 'archive') thread.archived = true;
        this.shellThreads.set(id, thread);
      } else {
        this.shellThreads.delete(id);
      }
      this.shellThreadRevisions.set(id, { sequence, source: 'live' });
      this.syncThreadsToStore();
    } else if (kind === 'project.updated') {
      const p = record(item.project);
      if (typeof p.id === 'string' && typeof p.workspaceRoot === 'string'
        && this.updateProject(p.id, p.workspaceRoot, sequence, 'live', typeof p.title === 'string' ? p.title : p.id)) {
        void this.resolveSnapshotAndSync(expectedEpoch, expectedAttempt, false).catch(() => undefined);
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
    const existing = this.shellThreads.get(detail.thread.threadId);
    if (existing && detail.lastSequence >= (this.shellThreadRevisions.get(existing.threadId)?.sequence ?? -1)) {
      this.shellThreads.set(existing.threadId, { ...existing, ...detail.thread });
      this.shellThreadRevisions.set(existing.threadId, { sequence: detail.lastSequence, source: 'live' });
      this.syncThreadsToStore();
    }
    for (const listener of [...sub.listeners]) {
      listener({ type: 'thread.detail', detail });
    }
  }

  private async resyncThreadOverHttp(sub: ThreadSubscriptionState): Promise<void> {
    if (sub.resyncing) return;
    this.markThreadUnsynchronized(sub);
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
      if (error instanceof LifecycleSupersededError || epoch !== this.connectEpoch
        || this.threadSubs.get(sub.threadId) !== sub || resyncGen !== sub.resyncGen) return;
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
      if (chunkKind === 'synchronized') return;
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

  private resetTransport(clearSubscriptions = false): number {
    const attempt = ++this.transportAttemptGeneration;
    this.shellSub?.unsubscribe();
    this.shellSub = undefined;
    this.configSub?.unsubscribe();
    this.configSub = undefined;
    for (const sub of this.threadSubs.values()) {
      sub.resyncGen++;
      sub.streamHandle?.unsubscribe();
      sub.streamHandle = undefined;
    }
    this.rpc?.close();
    this.rpc = undefined;
    if (clearSubscriptions) {
      // Only automatic reconnects can resume streams from the previous transport.
      this.threadSubs.clear();
      const store = this.options.store;
      if (store) {
        for (const id of store.getSnapshot().activeThreadDetails.keys()) store.removeThreadDetail(id);
      }
    }
    return attempt;
  }

  private markThreadDetailsUnsynchronized(): void {
    const store = this.options.store;
    for (const sub of this.threadSubs.values()) {
      if (sub.acc.detail?.synchronized) {
        sub.acc.detail = { ...sub.acc.detail, synchronized: false };
      }
    }
    if (!store) return;
    for (const [threadId, detail] of store.getSnapshot().activeThreadDetails) {
      if (detail.synchronized) store.setThreadDetail(threadId, { ...detail, synchronized: false });
    }
  }

  private markThreadUnsynchronized(sub: ThreadSubscriptionState): void {
    if (sub.acc.detail?.synchronized) {
      sub.acc.detail = { ...sub.acc.detail, synchronized: false };
    }
    const detail = this.options.store?.getSnapshot().activeThreadDetails.get(sub.threadId);
    if (detail?.synchronized) {
      this.options.store?.setThreadDetail(sub.threadId, { ...detail, synchronized: false });
    }
  }

  private scheduleReconnect(attempt = 0): void {
    if (this.intentionalClose || !this.server) return;
    if (this.reconnectTimer) {
      this.clearTimer(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    if (attempt >= MAX_RECONNECT_ATTEMPTS) {
      const epoch = this.connectEpoch;
      const reason = `与${this.serverLabel()} T3 Code 的 RPC 连接连续 ${MAX_RECONNECT_ATTEMPTS} 次未恢复。请确认 T3 Code 已完成启动后点击“重试”。`;
      this.threadSubs.clear();
      this.displayedThreads = [];
      this.options.store?.setConnection('disconnected', undefined, reason);
      this.options.onReconnectExhausted?.(reason, epoch);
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
    let transportAttempt = this.transportAttemptGeneration;
    const current = () => !this.intentionalClose && this.isCurrentTransport(epoch, transportAttempt);
    try {
      const discover = this.options.discoverFn ?? discoverLocalServer;
      const discovered = await discover({
        serverUrl: this.options.getSettings().serverUrl?.trim() || undefined,
        cliPath: this.options.getSettings().cliPath,
      });
      if (epoch !== this.connectEpoch || this.intentionalClose) return;
      const previous = this.server;
      if (
        discovered.origin !== previous.origin
        || discovered.environmentId !== previous.environmentId
      ) {
        this.resetTransport(true);
        const reason = 'T3 Code 服务身份已变化，旧会话不会自动迁移。请点击“重试”重新连接。';
        this.options.store?.setConnection('disconnected', undefined, reason);
        this.options.onReconnectExhausted?.(reason, epoch);
        return;
      }
      this.server = discovered;
      this.serverCapabilities = discovered.capabilities;
      this.capabilities = toBackendCapabilities(discovered.capabilities);
      transportAttempt = this.resetTransport();
      await this.establishTransport(true, epoch, transportAttempt);
      if (current()) {
        this.options.store?.setConnection(
          'connected-rpc',
          this.capabilities,
          undefined,
          this.server?.serverVersion,
          this.server?.orchestrationProtocolVersion,
        );
      }
    } catch {
      // Pairing can temporarily block authorization without replacing this transport.
      if (current()) {
        this.resetTransport();
        this.scheduleReconnect(attempt + 1);
      }
    }
  }

  private async establishTransport(isReconnect: boolean, expectedEpoch: number, transportAttempt: number): Promise<void> {
    const ticket = await this.mintWsTicket();
    this.assertTransport(expectedEpoch, transportAttempt);
    const rpc = await this.openRpcSocket(ticket);
    if (!this.isCurrentTransport(expectedEpoch, transportAttempt)) {
      rpc.close();
      throw new LifecycleSupersededError(RPC_SUPERSEDED_MESSAGE);
    }
    this.rpc = rpc;

    // A socket lost during hydration is a failed attempt, not a fresh disconnect.
    // Only a fully initialized connection can restart the reconnect budget.
    await Promise.race([
      rpc.disconnected,
      Promise.all([
        this.fetchShellSnapshot(isReconnect && this.shellSequence > 0 ? this.shellSequence : undefined, expectedEpoch, transportAttempt),
        this.getProviders(false, expectedEpoch, transportAttempt),
      ]),
    ]);
    this.assertTransport(expectedEpoch, transportAttempt);
    if (rpc.isClosed) throw new Error('T3 连接在初始化期间中断。');
    await this.attachSubscriptions(isReconnect, expectedEpoch, transportAttempt);
    this.assertTransport(expectedEpoch, transportAttempt);
    if (rpc.isClosed) throw new Error('T3 连接在初始化期间中断。');
    void rpc.disconnected.then(() => {
      if (this.rpc !== rpc || this.intentionalClose) return;
      this.resetTransport();
      this.markThreadDetailsUnsynchronized();
      this.options.store?.setConnection('reconnecting', this.capabilities, '连接中断，正在重连...');
      this.scheduleReconnect(0);
    });
  }

  async connect(projectWorkspacePath: string, projectId: string): Promise<BackendCapabilities> {
    const epoch = ++this.connectEpoch;
    this.explicitDisconnect = false;
    this.intentionalClose = true;
    if (this.reconnectTimer) {
      this.clearTimer(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    const transportAttempt = this.resetTransport(true);
    this.shellLoaded = false;
    this.shellSequence = 0;
    this.clearShell();
    this.displayedThreads = [];
    this.resolvedProjectId = undefined;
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

    try {
      await this.establishTransport(false, epoch, transportAttempt);
    } catch (error) {
      this.assertEpoch(epoch);
      this.intentionalClose = true;
      if (this.reconnectTimer) {
        this.clearTimer(this.reconnectTimer);
        this.reconnectTimer = undefined;
      }
      this.resetTransport();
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
    this.resetTransport(true);
    this.publishedCursor = undefined;
    this.olderSettledInfo = undefined;
    this.displayedThreads = [];
    this.resolvedProjectId = undefined;
    this.options.store?.setOlderSettled(undefined);
    await this.clearAuth();
  }

  async getProviders(
    refresh = false,
    expectedEpoch = this.connectEpoch,
    expectedAttempt = this.transportAttemptGeneration,
  ): Promise<ProviderDescriptor[]> {
    const rpc = this.rpc;
    if (!rpc) throw new Error('T3 RPC 尚未建立连接。');
    if (refresh && this.capabilities.supportsProviderRefresh) {
      await rpc.request('server.refreshProviders', {
        ...(this.remote || !this.workspacePath ? {} : { cwd: this.workspacePath }),
        fresh: true,
        refreshModels: true,
      }).result;
      this.assertTransport(expectedEpoch, expectedAttempt);
    }
    const raw = record(await rpc.request('server.getConfig', {}).result);
    this.assertTransport(expectedEpoch, expectedAttempt);
    this.providers = parseServerProviders(raw.providers);
    this.options.store?.setProviders(this.providers);
    return this.providers;
  }

  async listThreads(projectId: string, expectedEpoch = this.connectEpoch): Promise<CliThread[]> {
    if (!this.shellLoaded) {
      await this.fetchShellSnapshot(undefined, expectedEpoch);
    }
    this.assertEpoch(expectedEpoch);
    // Keep the last published list visible while an updated project root is checked.
    return projectId ? this.filteredThreads(projectId) : [...this.displayedThreads];
  }

  async loadOlderThreads(input: { before: string; threadId?: string; limit?: number }): Promise<OlderSettledPage> {
    const rpc = this.rpc;
    const projectId = this.resolvedProjectId;
    if (!rpc) throw new Error('T3 RPC 尚未建立连接。');
    if (!projectId) throw new Error('尚未解析当前 T3 项目，无法加载更早会话。');
    const epoch = this.connectEpoch;
    const attempt = this.transportAttemptGeneration;
    const prev = this.olderSettledInfo;
    const assertCurrent = () => {
      this.assertTransport(epoch, attempt);
      if (rpc !== this.rpc || projectId !== this.resolvedProjectId || prev !== this.olderSettledInfo) {
        throw new LifecycleSupersededError();
      }
    };
    const read = async (settledAt: string, threadId: string | undefined, limit: number) => {
      const result = await rpc.request('orchestration.getOlderSettledThreads', {
        before: { settledAt, ...(threadId ? { threadId } : {}) },
        projectIds: [projectId],
        limit,
      }).result;
      return parseOlderSettledPage(result, projectId);
    };
    const limit = Math.max(1, Math.min(50, Math.floor(input.limit ?? 20)));
    const page = await read(input.before, input.threadId, limit);
    assertCurrent();
    if (prev) {
      const last = page.threads.at(-1);
      const before = last?.settledAt ?? prev.before;
      const threadId = last?.threadId ?? prev.threadId;
      // Failed count refreshes can fall back to an estimate only for the same cursor.
      const remaining = last ? await read(before, threadId, 0).catch(() => undefined) : undefined;
      assertCurrent();
      const counts = remaining?.counts ?? prev.counts.map(c => c.projectId === projectId
        ? { ...c, count: last ? Math.max(0, c.count - page.threads.length) : 0 }
        : c);
      this.olderSettledInfo = {
        before, ...(threadId ? { threadId } : {}), counts,
        firstPageSequence: prev.firstPageSequence ?? page.snapshotSequence,
        asOfSequence: remaining?.snapshotSequence || page.snapshotSequence,
      };
    }
    this.mergeThreads(page, 'page');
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
        if (entry !== sub) return;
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
      const parsed = parseThreadSnapshot(res.body, threadId);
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
    const attempt = this.transportAttemptGeneration;
    const initialProject = this.resolvedProjectId;
    const assertCurrent = () => {
      this.assertTransport(epoch, attempt);
      if (initialProject !== this.resolvedProjectId) throw new LifecycleSupersededError();
    };
    const projectId = input.projectId.trim() || initialProject;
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
          || existingPending.projectId !== currentIdentity.projectId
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
        assertCurrent();
        try {
          await input.onThreadReady(threadId);
        } catch (error) {
          if (error instanceof LifecycleSupersededError) {
            this.pendingCreateThreads.delete(input.commandId);
            throw error;
          }
          // Best-effort pre-dispatch subscription; send() attaches if stream was not opened.
        }
      }
    }

    assertCurrent();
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
    const detail = this.options.store?.getSnapshot().activeThreadDetails.get(input.threadId);
    const cachedReq = detail?.runtimeRequests.find(r => r.id === input.requestId);
    if (
      !detail?.synchronized
      || !cachedReq
      || cachedReq.status !== 'pending'
      || detail.thread.projectId !== this.resolvedProjectId
    ) {
      throw new Error('审批请求已过期或尚未完成同步，请等待会话恢复后重试。');
    }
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
