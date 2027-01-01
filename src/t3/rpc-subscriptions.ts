import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { BackendEvent, OlderSettledInfo, OlderSettledPage, ProviderDescriptor, RemoteProjectDescriptor, ThreadDetail } from './backend';
import type { CliThread } from './cli';
import { LifecycleSupersededError } from './lifecycle';
import {
  parseServerProviders, parseShellSnapshot, parseThreadSnapshot, parseV2Thread, reconcilePendingRequests, reduceThreadStreamItem,
  type ApprovalClearance, type ThreadStreamAccumulator,
} from './protocol-v2';
import { record, redactSensitiveText } from './rpc';
import type { RpcStreams, RpcTransport } from './rpc-transport';

interface ThreadSubscriptionState {
  threadId: string;
  acc: ThreadStreamAccumulator;
  listeners: Set<(event: BackendEvent) => void>;
  streamHandle?: { unsubscribe: () => void };
  resyncing: boolean;
  resyncGen: number;
  bufferedDuringResync: unknown[];
}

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

function canonicalPath(p: string): string {
  const trimmed = p.trim().replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed;
}

function mergeThreadMetadata(row: CliThread, next: CliThread, previous?: CliThread): CliThread {
  // Only snapshots and thread metadata updates carry the full row. Other
  // events can update run progress but still have an older title or pin.
  if (!previous) {
    const { pendingRequestCount, pendingRequestId } = row;
    return { ...row, ...next, pendingRequestCount, pendingRequestId };
  }
  const { status, latestRunId, latestRunCompletedAt, unread } = next;
  if (previous.status === status && previous.latestRunId === latestRunId
    && previous.latestRunCompletedAt === latestRunCompletedAt && previous.unread === unread) return row;
  return { ...row, status, latestRunId, latestRunCompletedAt, unread };
}

/** Shell, provider and thread projections survive physical reconnects within one session. */
export class RpcSubscriptions implements RpcStreams {
  private providerRevision = 0;
  private shellSub?: { unsubscribe: () => void };
  private configSub?: { unsubscribe: () => void };

  private workspacePath = '';
  private requestedProjectId = '';
  // Undefined while resolving, empty when no project matches this Vault.
  resolvedProjectId?: string;
  projectRevision = 0;
  private shellSequence = 0;
  private fullShellSequence = -1;
  private shellLoaded = false;
  private readonly shellProjects = new Map<string, ShellRevision & { workspaceRoot: string; title: string }>();
  private readonly shellThreads = new Map<string, CliThread>();
  private displayedThreads: CliThread[] = [];
  // An ID with a revision but no thread is a deletion tombstone.
  private readonly shellThreadRevisions = new Map<string, ShellRevision>();
  private readonly approvalClears = new Map<string, ApprovalClearance>();
  olderSettledInfo?: OlderSettledInfo & { firstPageSequence?: number };
  private publishedCursor?: { info: OlderSettledInfo; projectId: string };
  private providers: ProviderDescriptor[] = [];

  private readonly threadSubs = new Map<string, ThreadSubscriptionState>();

  readonly #transport: RpcTransport;

  constructor(transport: RpcTransport) {
    this.#transport = transport;
  }

  configure(workspace: string, projectId: string): void {
    this.workspacePath = workspace.trim();
    this.requestedProjectId = projectId.trim();
  }

  async start(reconnect: boolean, epoch: number, attempt: number): Promise<void> {
    await Promise.all([
      this.fetchShellSnapshot(reconnect ? this.shellSequence : undefined, epoch, attempt),
      this.getProviders(false, epoch, attempt),
    ]);
    this.#transport.assertCurrent(epoch, attempt);
    if (this.#transport.rpc?.isClosed) throw new Error('T3 连接在初始化期间中断。');
    this.attachSubscriptions(reconnect, epoch, attempt);
  }

  detach(clear: boolean): void {
    this.shellSub?.unsubscribe();
    this.shellSub = undefined;
    this.configSub?.unsubscribe();
    this.configSub = undefined;
    for (const sub of this.threadSubs.values()) {
      sub.resyncGen++;
      sub.streamHandle?.unsubscribe();
      sub.streamHandle = undefined;
    }
    if (clear) {
      this.clearThreads();
      this.clearShell();
      this.shellSequence = 0;
      this.shellLoaded = false;
      this.displayedThreads = [];
      this.publishedCursor = undefined;
      this.resolvedProjectId = undefined;
      this.#transport.options.store?.setOlderSettled(undefined);
    }
  }

  private clearThreads(): void {
    this.threadSubs.clear();
    const store = this.#transport.options.store;
    if (store) {
      for (const id of store.getSnapshot().activeThreadDetails.keys()) store.removeThreadDetail(id);
    }
  }

  currentThread(id: string, sequence?: number): CliThread | undefined {
    if (sequence !== undefined && (this.shellThreadRevisions.get(id)?.sequence ?? -1) < sequence) return;
    const row = this.shellThreads.get(id);
    if (row && row.projectId === this.resolvedProjectId && this.displayedThreads.includes(row)) return row;
  }

  async readThreads(projectId: string, expectedEpoch: number): Promise<CliThread[]> {
    if (!this.shellLoaded) await this.fetchShellSnapshot(undefined, expectedEpoch);
    this.#transport.assertEpoch(expectedEpoch);
    return projectId ? this.filteredThreads(projectId) : [...this.displayedThreads];
  }

  applyPage(page: OlderSettledPage, cursor: RpcSubscriptions['olderSettledInfo']): void {
    this.olderSettledInfo = cursor;
    this.mergeThreads(page, 'page');
    this.syncOlderSettledToStore();
    this.syncThreadsToStore();
  }

  getRemoteProjects(): RemoteProjectDescriptor[] {
    if (!this.#transport.remote) return [];
    return [...this.shellProjects.entries()].map(([id, project]) => ({
      id,
      title: project.title,
      workspaceRoot: project.workspaceRoot,
    }));
  }

  async selectRemoteProject(projectId: string): Promise<void> {
    if (!this.#transport.remote) throw new Error('本机连接不需要选择远程项目。');
    const id = projectId.trim();
    if (!this.shellProjects.has(id)) throw new Error('远程项目不存在或已不可用，请刷新项目列表。');
    if (id === this.resolvedProjectId) {
      this.#transport.options.store?.setRemoteProjects(this.getRemoteProjects(), id);
      return;
    }
    // A project switch changes the remote execution context. Do not let old
    // thread streams, approval details, or history cursors leak into it.
    this.clearProjectProjection();
    this.requestedProjectId = id;
    await this.resolveSnapshotAndSync(this.#transport.epoch, this.#transport.attempt, false);
    if (this.resolvedProjectId !== id) throw new Error('远程项目选择未生效，请重新连接。');
  }

  private async normalizeFsPath(p: string): Promise<string> {
    const trimmed = p.trim();
    if (!trimmed) return '';
    const rf = this.#transport.options.realpathFn ?? realpath;
    try {
      return canonicalPath(await rf(trimmed));
    } catch {
      return canonicalPath(resolve(trimmed));
    }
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
    const rows = this.filteredThreads();
    // The sidebar keeps its menu handlers when the rendered data is identical.
    // Keep the exact same target for the write guard on these unchanged rows.
    for (const [index, row] of rows.entries()) {
      const previous = this.displayedThreads[index];
      if (previous === row || previous?.threadId !== row.threadId) continue;
      if (JSON.stringify(previous) !== JSON.stringify(row)) continue;
      rows[index] = previous;
      this.shellThreads.set(row.threadId, previous);
    }
    this.displayedThreads = rows;
    this.#transport.options.store?.setThreads(this.displayedThreads);
  }

  private applyShellThread(thread: CliThread, revision: ShellRevision): void {
    const id = thread.threadId;
    const prior = this.shellThreadRevisions.get(id)?.sequence ?? -1;
    const newerRow = revision.sequence > prior || (revision.sequence === prior
      && revision.source === 'live' && this.shellThreads.has(id));
    if (!newerRow && !this.shellThreads.has(id)) return;
    const sub = this.threadSubs.get(id);
    const previous = sub?.acc.detail;
    // A newer detail may already have renamed this row. Its title revision
    // cannot tell us when the individual approvals were issued.
    const priorClear = this.approvalClears.get(id);
    if (thread.closedRequestId || (thread.pendingRequestId === null && revision.sequence > (priorClear?.through ?? -1))) {
      const clear = priorClear ?? { through: -1 };
      if (thread.closedRequestId) (clear.closed ??= new Set()).add(thread.closedRequestId);
      else clear.through = revision.sequence;
      this.approvalClears.set(id, clear);
      if (sub && previous && (!previous.thread.projectId || previous.thread.projectId === thread.projectId)) {
        reconcilePendingRequests(sub.acc, clear, thread);
      }
    }
    if (newerRow) {
      this.shellThreadRevisions.set(id, revision);
      this.shellThreads.set(id, this.withCurrentApprovals(thread, revision.sequence));
    }
    if (sub && sub.acc.detail !== previous) this.emitThreadDetail(sub, previous);
  }

  private withCurrentApprovals(thread: CliThread, sequence: number): CliThread {
    const acc = this.threadSubs.get(thread.threadId)?.acc;
    if (thread.pendingRequestId && this.approvalClears.get(thread.threadId)?.closed?.has(thread.pendingRequestId)) {
      thread = {
        ...thread, pendingRequestId: undefined, pendingRequestCount: undefined,
        status: thread.status === 'waiting' ? acc?.detail?.thread.status ?? 'idle' : thread.status,
      };
    }
    if (!acc?.detail?.synchronized) return thread;
    const detail = acc.detail;
    if (detail.thread.threadId !== thread.threadId) return thread;
    if (detail.thread.projectId && detail.thread.projectId !== thread.projectId) return thread;

    // Shell and detail arrive independently. A known request can already be
    // withdrawn, but an unseen request on the same run may be the next prompt.
    if (sequence > detail.lastSequence) {
      if (thread.latestRunId && thread.latestRunId !== detail.latestRunId) return thread;
      const requests = acc.rawProjection.runtimeRequests;
      if (thread.pendingRequestId && Array.isArray(requests)
        && !requests.some(item => record(item).id === thread.pendingRequestId)) return thread;
    }
    const { pendingRequestCount, pendingRequestId } = detail.thread;
    // The inbox also uses waiting alone to flag a thread as actionable.
    const status = thread.status === 'waiting' && detail.thread.status === 'rolled_back' && !pendingRequestCount
      ? 'rolled_back' : thread.status;
    if (thread.status === status && thread.pendingRequestCount === pendingRequestCount
      && thread.pendingRequestId === pendingRequestId) return thread;
    return { ...thread, status, pendingRequestCount, pendingRequestId };
  }

  private syncOlderSettledToStore(): void {
    const projectId = this.resolvedProjectId;
    if (projectId === undefined) return;
    const info = this.olderSettledInfo;
    if (!info) {
      this.publishedCursor = undefined;
      this.#transport.options.store?.setOlderSettled(undefined);
      return;
    }
    // The sidebar associates its in-flight load with the published cursor object.
    if (this.publishedCursor?.info === info && this.publishedCursor.projectId === projectId) return;
    this.publishedCursor = { info, projectId };
    const count = info.counts.find(c => c.projectId === projectId)?.count ?? 0;
    this.#transport.options.store?.setOlderSettled({ before: info.before, ...(info.threadId ? { threadId: info.threadId } : {}), asOfSequence: info.asOfSequence, count });
  }

  private async requestShellSnapshot(resumeFrom?: number) {
    const qs = new URLSearchParams({ omitIdleSubagents: '1', omitOlderSettled: '1' });
    if (resumeFrom !== undefined && resumeFrom > 0) {
      qs.set('resumeFrom', String(resumeFrom));
    }
    const raw = await this.#transport.httpJson(`/api/orchestration/shell?${qs.toString()}`, { isOrchestration: true });
    return parseShellSnapshot(raw);
  }

  private clearShell(): void {
    this.fullShellSequence = -1;
    this.shellProjects.clear();
    this.shellThreads.clear();
    this.shellThreadRevisions.clear();
    this.approvalClears.clear();
    this.olderSettledInfo = undefined;
  }

  private clearProjectProjection(): void {
    for (const sub of this.threadSubs.values()) {
      sub.resyncGen++;
      sub.streamHandle?.unsubscribe();
    }
    this.clearThreads();
    this.displayedThreads = [];
    this.olderSettledInfo = undefined;
    this.publishedCursor = undefined;
    const store = this.#transport.options.store;
    if (!store) return;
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
    for (const thread of threads) this.applyShellThread(thread, revision);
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
    if (!merge) {
      for (const id of this.approvalClears.keys()) {
        if (!this.shellThreads.has(id) && !this.threadSubs.has(id)) this.approvalClears.delete(id);
      }
    }
    this.shellSequence = Math.max(this.shellSequence, snapshotSequence);
    if (olderSettled && olderSettled.asOfSequence > (this.olderSettledInfo?.asOfSequence ?? -1)) {
      this.olderSettledInfo = olderSettled;
    }
    return true;
  }

  private async resolveSnapshotAndSync(epoch: number, attempt: number, recover = true): Promise<void> {
    const revision = ++this.projectRevision;
    this.resolvedProjectId = undefined;
    const current = () => revision === this.projectRevision && this.#transport.isCurrent(epoch, attempt);
    let id = this.requestedProjectId;
    // Remote roots belong to another machine and cannot be matched by a local path.
    if (!id && !this.#transport.remote && this.workspacePath) {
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
    if (this.#transport.remote) this.#transport.options.store?.setRemoteProjects(this.getRemoteProjects(), id || undefined);
    this.syncOlderSettledToStore();
    this.syncThreadsToStore();
  }

  private async fetchShellSnapshot(
    resumeFrom?: number,
    expectedEpoch = this.#transport.epoch,
    expectedAttempt = this.#transport.attempt,
  ): Promise<void> {
    const parsed = await this.requestShellSnapshot(resumeFrom);
    this.#transport.assertCurrent(expectedEpoch, expectedAttempt);
    this.shellLoaded = true;
    // HTTP resumeFrom answers either `{ resumable: true }` or a full authoritative snapshot.
    const applied = !parsed.resumable && this.applyShellSnapshot(parsed, false);
    if (!applied && this.resolvedProjectId !== undefined) return;
    await this.resolveSnapshotAndSync(expectedEpoch, expectedAttempt);
  }

  private handleShellStreamItem(
    rawItem: unknown,
    expectedEpoch = this.#transport.epoch,
    expectedAttempt = this.#transport.attempt,
  ): void {
    if (!this.#transport.isCurrent(expectedEpoch, expectedAttempt)) return;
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
      if (thread) {
        if (item.location === 'archive') thread.archived = true;
        this.applyShellThread(thread, { sequence, source: 'live' });
      } else {
        if (sequence < (this.shellThreadRevisions.get(id)?.sequence ?? -1)) return;
        this.shellThreads.delete(id);
        this.approvalClears.delete(id);
        this.shellThreadRevisions.set(id, { sequence, source: 'live' });
      }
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
      this.providerRevision++;
      this.providers = parseServerProviders(providersRaw);
      this.#transport.options.store?.setProviders(this.providers);
      return;
    }
    if (ev.type === 'providerStatusDeltas' || ev.type === 'usageLimitSourcesUpdated') {
      void this.getProviders(false).catch(() => undefined);
    }
  }

  private attachSubscriptions(
    isReconnect: boolean,
    expectedEpoch = this.#transport.epoch,
    expectedAttempt = this.#transport.attempt,
  ): void {
    if (!this.#transport.rpc) return;
    this.#transport.assertCurrent(expectedEpoch, expectedAttempt);
    const currentRpc = this.#transport.rpc;
    const shellPayload: Record<string, unknown> = {
      httpSnapshotFallback: true,
      requestCompletionMarker: true,
      ...(this.#transport.serverCapabilities.shellOlderSettled === true ? { omitOlderSettled: true } : {}),
      ...(this.#transport.serverCapabilities.shellThreadFamilies === true ? { omitIdleSubagents: true } : {}),
      ...(isReconnect && this.shellSequence > 0 ? { afterSequence: this.shellSequence } : {}),
    };
    const shellHandle = this.#transport.rpc.subscribe('orchestration.subscribeShell', shellPayload, chunk => {
      if (!this.#transport.isCurrent(expectedEpoch, expectedAttempt) || this.#transport.rpc !== currentRpc) return;
      this.handleShellStreamItem(chunk, expectedEpoch, expectedAttempt);
    });
    void shellHandle.result.catch(() => undefined);
    this.shellSub = { unsubscribe: shellHandle.unsubscribe };

    const cfgHandle = this.#transport.rpc.subscribe('subscribeServerConfig', { usageLimitSources: true }, chunk => {
      if (!this.#transport.isCurrent(expectedEpoch, expectedAttempt) || this.#transport.rpc !== currentRpc) return;
      this.handleServerConfigStreamItem(chunk);
    });
    void cfgHandle.result.catch(() => undefined);
    this.configSub = { unsubscribe: cfgHandle.unsubscribe };

    for (const sub of this.threadSubs.values()) {
      this.startThreadStream(sub);
    }
  }

  private startThreadStream(sub: ThreadSubscriptionState): void {
    const currentRpc = this.#transport.rpc;
    if (!currentRpc) return;
    sub.streamHandle?.unsubscribe();
    sub.resyncGen++;
    sub.resyncing = false;
    sub.bufferedDuringResync = [];
    const epoch = this.#transport.epoch;
    const attempt = this.#transport.attempt;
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
    const isCurrent = () => !unsubscribed && this.threadSubs.get(sub.threadId) === sub
      && this.#transport.isCurrent(epoch, attempt) && this.#transport.rpc === currentRpc && !currentRpc.isClosed;
    const handle = currentRpc.subscribe('orchestration.subscribeThread', payload, chunk => {
      if (!isCurrent()) return;
      this.handleThreadChunk(sub, chunk);
    });
    const wrappedUnsub = () => {
      unsubscribed = true;
      handle.unsubscribe();
    };
    sub.streamHandle = { unsubscribe: wrappedUnsub };
    const ended = (message: string) => {
      if (!isCurrent() || this.#transport.intentionalClose || sub.streamHandle?.unsubscribe !== wrappedUnsub) return;
      this.endThreadStream(sub, message);
    };
    void handle.result.then(
      () => ended('会话订阅已结束，请重试同步。'),
      error => ended(redactSensitiveText(error instanceof Error ? error.message : '会话订阅被服务端拒绝。')),
    );
  }

  private endThreadStream(sub: ThreadSubscriptionState, message: string): void {
    sub.streamHandle?.unsubscribe();
    sub.streamHandle = undefined;
    sub.resyncGen++;
    sub.resyncing = false;
    sub.bufferedDuringResync = [];
    this.markThreadUnsynchronized(sub);
    for (const listener of [...sub.listeners]) listener({ type: 'error', message });
  }

  private updateShellFromDetail(detail: ThreadDetail, previous?: ThreadDetail): void {
    if (previous?.thread === detail.thread && previous.synchronized === detail.synchronized) return;
    const { threadId, projectId } = detail.thread;
    const existing = this.shellThreads.get(threadId);
    if (!existing || (projectId && existing.projectId !== projectId)) return;
    const sequence = this.shellThreadRevisions.get(threadId)?.sequence ?? -1;
    const row = detail.lastSequence >= sequence
      ? mergeThreadMetadata(existing, detail.thread, previous?.thread)
      : existing;
    if (row !== existing) {
      this.shellThreadRevisions.set(threadId, { sequence: detail.lastSequence, source: 'live' });
    }
    const updated = this.withCurrentApprovals(row, sequence);
    if (updated === existing) return;
    this.shellThreads.set(threadId, updated);
    this.syncThreadsToStore();
  }

  private emitThreadDetail(sub: ThreadSubscriptionState, previous?: ThreadDetail): void {
    const { acc } = sub;
    if (!acc.detail) return;
    if (acc.detail.thread.threadId !== sub.threadId) {
      sub.acc = { rawProjection: {}, seenEventIds: new Set() };
      this.endThreadStream(sub, '会话标识已变化，请重试同步。');
      return;
    }
    if (previous?.thread !== acc.detail.thread || previous.runtimeRequests !== acc.detail.runtimeRequests) {
      this.reconcileApprovals(sub.threadId, acc);
    }
    const detail = acc.detail;
    this.#transport.options.store?.setThreadDetail(sub.threadId, detail);
    this.updateShellFromDetail(detail, previous);
    for (const listener of [...sub.listeners]) {
      listener({ type: 'thread.detail', detail });
    }
  }

  private reconcileApprovals(id: string, acc: ThreadStreamAccumulator): void {
    const shell = this.shellThreads.get(id);
    if (shell && acc.detail?.thread.projectId && acc.detail.thread.projectId !== shell.projectId) return;
    reconcilePendingRequests(acc, this.approvalClears.get(id), shell);
  }

  private async resyncThreadOverHttp(sub: ThreadSubscriptionState): Promise<void> {
    if (sub.resyncing) return;
    this.markThreadUnsynchronized(sub);
    const epoch = this.#transport.epoch;
    const resyncGen = ++sub.resyncGen;
    sub.resyncing = true;
    sub.bufferedDuringResync = [];
    try {
      for (const listener of [...sub.listeners]) {
        listener({ type: 'thread.resync-required', threadId: sub.threadId });
      }
      const raw = await this.#transport.httpJson(
        `/api/orchestration/threads/${encodeURIComponent(sub.threadId)}/bounded?compactTurnItems=1&deferWork=1`,
        { isOrchestration: true },
      );
      if (
        epoch !== this.#transport.epoch
        || this.threadSubs.get(sub.threadId) !== sub
        || this.#transport.intentionalClose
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
      this.reconcileApprovals(sub.threadId, mergedAcc);
      for (const chunk of buffered) {
        reduceThreadStreamItem(mergedAcc, chunk, sub.threadId);
        this.reconcileApprovals(sub.threadId, mergedAcc);
      }
      const prevDetail = sub.acc.detail;
      if (prevDetail && mergedAcc.detail && mergedAcc.detail.lastSequence < prevDetail.lastSequence) {
        return;
      }
      sub.acc = mergedAcc;
      this.emitThreadDetail(sub);
    } catch (error) {
      if (error instanceof LifecycleSupersededError || epoch !== this.#transport.epoch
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
          sub.acc = { ...incoming, seenEventIds: new Set() };
          this.emitThreadDetail(sub);
        }
        return;
      }
      if (chunkKind === 'event' || chunkKind === 'unknown-event') {
        sub.bufferedDuringResync.push(rawChunk);
      }
      if (chunkKind === 'synchronized' || !sub.acc.detail) return;
    }

    const previous = sub.acc.detail;
    const res = reduceThreadStreamItem(sub.acc, rawChunk, sub.threadId);
    if (res.resyncRequired) {
      void this.resyncThreadOverHttp(sub);
      return;
    }
    if (res.detail) {
      const type = record(item.event).type;
      const full = chunkKind === 'snapshot' || (typeof type === 'string' && type.startsWith('thread.'));
      this.emitThreadDetail(sub, full ? undefined : previous);
    }
  }

  suspend(): void {
    const store = this.#transport.options.store;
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
    const detail = this.#transport.options.store?.getSnapshot().activeThreadDetails.get(sub.threadId);
    if (detail?.synchronized) {
      this.#transport.options.store?.setThreadDetail(sub.threadId, { ...detail, synchronized: false });
    }
  }

  async getProviders(
    refresh = false,
    expectedEpoch = this.#transport.epoch,
    expectedAttempt = this.#transport.attempt,
  ): Promise<ProviderDescriptor[]> {
    const rpc = this.#transport.rpc;
    if (!rpc) throw new Error('T3 RPC 尚未建立连接。');
    if (refresh && this.#transport.capabilities.supportsProviderRefresh) {
      await rpc.request('server.refreshProviders', {
        ...(this.#transport.remote || !this.workspacePath ? {} : { cwd: this.workspacePath }),
        fresh: true,
        refreshModels: true,
      }).result;
      this.#transport.assertCurrent(expectedEpoch, expectedAttempt);
    }
    const revision = ++this.providerRevision;
    const raw = record(await rpc.request('server.getConfig', {}).result);
    this.#transport.assertCurrent(expectedEpoch, expectedAttempt);
    if (revision !== this.providerRevision) return this.providers;
    this.providers = parseServerProviders(raw.providers);
    this.#transport.options.store?.setProviders(this.providers);
    return this.providers;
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
      if (!sub.streamHandle && this.#transport.rpc) {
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
          this.#transport.options.store?.removeThreadDetail(threadId);
        }
      },
    };
  }
}
