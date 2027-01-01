import { randomUUID } from 'node:crypto';
import type { Settings } from '../settings';
import { redactSensitiveText, T3AuthManager } from './auth';
import {
  type ApprovalResponseInput,
  type BackendCapabilities,
  type BackendEvent,
  type BackendModelSelection,
  type OlderSettledPage,
  type ProviderDescriptor,
  type RemoteProjectDescriptor,
  type RuntimeRequestItem,
  type SendMessageInput,
  type ThreadAction,
  threadActionConfirmed,
} from './backend';
import type { CliThread } from './cli';
import { discoverLocalServer } from './discovery';
import { isLoopbackOrigin, isRemoteServerUrl } from './remote';
import { RpcBackend, UncertainWriteError } from './rpc-backend';
import { T3Store } from './store';
import {
  createLifecycleGeneration,
  createRequestToken,
  isCurrentGeneration,
  isCurrentRequest,
  LifecycleSupersededError,
} from './lifecycle';

const RPC_RETRY_REQUIRED = '当前未连接 T3 Code RPC 服务，无法重放未确认的消息。请先恢复 RPC 连接。';

export type BackendManagerSettings = Pick<Settings, 'cliPath' | 'provider' | 'model' | 'modelPresets'> & {
  serverUrl?: string;
};

export interface BackendManagerOptions {
  getSettings: () => BackendManagerSettings;
  store?: T3Store;
  auth?: T3AuthManager;
  rpcBackend?: RpcBackend;
  discoverFn?: typeof discoverLocalServer;
  randomId?: () => string;
  now?: () => number;
}

/**
 * Coordinates the RPC lifecycle for the current Obsidian Vault and idempotent
 * pending-write tracking across reconnects.
 */
export class T3BackendManager {
  readonly store: T3Store;
  private readonly auth: T3AuthManager;
  private readonly rpcBackend: RpcBackend;
  private readonly discoverFn: typeof discoverLocalServer;
  private readonly randomId: () => string;
  private readonly now: () => number;

  private vaultPath = '';
  private resolvedServerRoot?: string;
  private connectionGeneration = 0;
  // Pairing supersedes connection attempts, but an unsuccessful exchange leaves subscriptions intact.
  private subscriptionGeneration = 0;
  private readonly uncertainActions = new Map<string, { key: string; commandId: string; action: ThreadAction }>();

  constructor(private readonly options: BackendManagerOptions) {
    this.store = options.store ?? new T3Store();
    this.auth = options.auth ?? new T3AuthManager();
    this.discoverFn = options.discoverFn ?? discoverLocalServer;
    this.randomId = options.randomId ?? (() => randomUUID());
    this.now = options.now ?? Date.now;

    this.rpcBackend = options.rpcBackend ?? new RpcBackend({
      getSettings: () => this.options.getSettings(),
      auth: this.auth,
      store: this.store,
      randomId: this.randomId,
    });
  }

  get activeMode(): 'rpc' {
    return this.rpcBackend.mode;
  }

  getResolvedWorkspaceRoot(): string | undefined {
    if (this.resolvedServerRoot && this.store.getSnapshot().connectionPhase === 'connected-rpc') {
      // A local project may move or lose its match without a new manager connection.
      if (!this.rpcBackend.getConnectionIdentity) return this.resolvedServerRoot;
      const current = this.rpcBackend.getConnectionIdentity();
      if (current?.projectId && isLoopbackOrigin(current.origin)) {
        return this.rpcBackend.getResolvedProjectWorkspaceRoot?.() || this.vaultPath;
      }
    }
    return this.vaultPath || undefined;
  }

  private beginConnectionGeneration(): number {
    this.auth.cancelPendingPairing();
    this.connectionGeneration = createLifecycleGeneration(this.connectionGeneration);
    return this.connectionGeneration;
  }

  private assertCurrentGeneration(generation: number): void {
    if (!isCurrentGeneration(this.connectionGeneration, generation)) {
      throw new LifecycleSupersededError();
    }
  }

  private async connectRpc(remote: boolean, generation: number): Promise<BackendCapabilities> {
    const caps = await this.rpcBackend.connect(this.vaultPath, '');
    this.assertCurrentGeneration(generation);
    const serverRoot = typeof this.rpcBackend.getResolvedProjectWorkspaceRoot === 'function'
      ? this.rpcBackend.getResolvedProjectWorkspaceRoot()
      : undefined;
    // A remote workspace root lives on another machine; never use it for local Skills paths.
    this.resolvedServerRoot = remote ? undefined : serverRoot || this.vaultPath;
    const initialThreads = this.store.getSnapshot().threads;
    const [providers, threads] = await Promise.all([
      this.rpcBackend.getProviders(false),
      this.rpcBackend.listThreads(''),
    ]);
    this.assertCurrentGeneration(generation);
    this.store.setProviders(providers);
    this.publishThreadList(initialThreads, threads);
    const identity = this.rpcBackend.getConnectionIdentity?.();
    this.store.setConnection(
      'connected-rpc',
      caps,
      undefined,
      identity?.serverVersion,
      identity?.orchestrationProtocolVersion,
    );
    return caps;
  }

  private async connectWithGeneration(vaultPath: string, generation: number): Promise<BackendCapabilities> {
    this.assertCurrentGeneration(generation);
    this.subscriptionGeneration = generation;
    this.vaultPath = vaultPath.trim();
    this.resolvedServerRoot = undefined;

    this.store.setConnection('connecting');
    const remote = isRemoteServerUrl(this.options.getSettings().serverUrl);

    try {
      return await this.connectRpc(remote, generation);
    } catch (rpcErr) {
      this.assertCurrentGeneration(generation);
      await this.rpcBackend.disconnect().catch(() => undefined);
      this.assertCurrentGeneration(generation);
      const rpcReason = redactSensitiveText(rpcErr instanceof Error ? rpcErr.message : '无法连接本地 T3 Code RPC 服务。');
      this.store.setConnection('disconnected', undefined, rpcReason);
      throw new Error(rpcReason, { cause: rpcErr });
    }
  }

  async connect(vaultPath: string): Promise<BackendCapabilities> {
    return this.connectWithGeneration(vaultPath, this.beginConnectionGeneration());
  }

  async retryRpc(): Promise<BackendCapabilities> {
    return this.connect(this.vaultPath);
  }

  async pairWithCode(pairingCode: string, pairingOrigin?: string): Promise<{ mode: 'rpc' }> {
    const settings = this.options.getSettings();
    const originOverride = pairingOrigin?.trim() || undefined;
    const generation = this.beginConnectionGeneration();
    const server = await this.discoverFn({
      serverUrl: originOverride ?? (settings.serverUrl?.trim() || undefined),
      cliPath: settings.cliPath,
    });
    this.assertCurrentGeneration(generation);
    await this.auth.pairWithCode({
      origin: server.origin,
      environmentId: server.environmentId,
      pairingCode,
    });
    this.assertCurrentGeneration(generation);
    if (originOverride) {
      // The caller persists the paired origin (and RPC preference) before running
      // the normal connect/check flow, so never connect against the stale setting.
      return { mode: 'rpc' };
    }
    await this.connectWithGeneration(this.vaultPath, generation);
    return { mode: 'rpc' };
  }

  async refreshProviders(): Promise<ProviderDescriptor[]> {
    const generation = this.connectionGeneration;
    const providers = await this.rpcBackend.getProviders(true);
    this.assertCurrentGeneration(generation);
    this.store.setProviders(providers);
    return providers;
  }

  private publishThreadList(initial: CliThread[], result: CliThread[]): CliThread[] {
    // The live stream may publish a newer row while a list read is in flight.
    const current = this.store.getSnapshot().threads;
    if (current !== initial) return current;
    this.store.setThreads(result);
    return result;
  }

  async refreshThreads(isCurrent?: () => boolean): Promise<CliThread[]> {
    const generation = this.connectionGeneration;
    const initial = this.store.getSnapshot();
    if (initial.connectionPhase !== 'connected-rpc' || (isCurrent && !isCurrent())) return initial.threads;
    const threads = await this.rpcBackend.listThreads('');
    this.assertCurrentGeneration(generation);
    const current = this.store.getSnapshot();
    if (current.connectionPhase !== 'connected-rpc' || (isCurrent && !isCurrent())) return current.threads;
    return this.publishThreadList(initial.threads, threads);
  }

  getRemoteProjects(): RemoteProjectDescriptor[] {
    return this.store.getSnapshot().remoteProjects;
  }

  getSelectedRemoteProjectId(): string | undefined {
    return this.store.getSnapshot().selectedRemoteProjectId;
  }

  async selectRemoteProject(projectId: string): Promise<void> {
    const generation = this.connectionGeneration;
    await this.rpcBackend.selectRemoteProject(projectId);
    this.assertCurrentGeneration(generation);
    const initial = this.store.getSnapshot().threads;
    const threads = await this.rpcBackend.listThreads(projectId);
    this.assertCurrentGeneration(generation);
    this.publishThreadList(initial, threads);
  }

  async loadOlderThreads(input: { before: string; threadId?: string; limit?: number }): Promise<OlderSettledPage> {
    const generation = this.connectionGeneration;
    if (this.store.getSnapshot().capabilities.supportsOlderSettled !== true) {
      throw new Error('当前连接不支持加载更早会话。');
    }
    const page = await this.rpcBackend.loadOlderThreads(input);
    this.assertCurrentGeneration(generation);
    return page;
  }

  async openThread(threadId: string, onEvent?: (event: BackendEvent) => void): Promise<{ unsubscribe: () => void }> {
    const generation = this.subscriptionGeneration;
    return this.rpcBackend.openThread(threadId, event => {
      if (!isCurrentGeneration(this.subscriptionGeneration, generation)) return;
      onEvent?.(event);
    });
  }

  private async executeSend(
    input: SendMessageInput & { knownRuntimeMode?: string },
    flags: { createdNewThread: boolean },
  ): Promise<{ threadId: string; runId?: string; sequence?: number }> {
    const state = this.store.getSnapshot();
    const requestToken = createRequestToken(this.connectionGeneration, input.threadId, input.commandId, input.messageId);
    const storeThread = input.threadId
      ? (state.activeThreadDetails.get(input.threadId)?.thread ?? state.threads.find(t => t.threadId === input.threadId))
      : undefined;
    const existingThread = Boolean(input.threadId && !flags.createdNewThread);
    const effectiveRuntimeMode = existingThread
      ? (storeThread?.runtimeMode ?? input.knownRuntimeMode)
      : (input.runtimeMode ?? input.knownRuntimeMode);
    const backendIdentity = this.rpcBackend.getConnectionIdentity?.();

    // Keep the wire intent intact. Never retain the view callback in a retry record.
    const message = { ...input };
    delete message.onThreadReady;
    delete message.knownRuntimeMode;
    this.store.upsertPendingDispatch({
      ...message,
      createdNewThread: flags.createdNewThread,
      projectId: input.projectId.trim() || backendIdentity?.projectId || '',
      runtimeMode: effectiveRuntimeMode,
      backendOrigin: backendIdentity?.origin,
      backendEnvironmentId: backendIdentity?.environmentId,
      status: 'sending',
      createdAt: this.now(),
      token: requestToken,
    });

    try {
      const result = await this.rpcBackend.sendMessage(input);
      this.store.clearPendingDispatchIfCurrent(requestToken);
      return result;
    } catch (error) {
      if (error instanceof UncertainWriteError) {
        const pending = this.store.getSnapshot().pendingDispatches.get(input.commandId);
        if (!pending?.token || !isCurrentRequest(pending.token, requestToken)) throw error;
        this.store.upsertPendingDispatch({
          ...pending,
          threadId: input.threadId ?? this.rpcBackend.getPendingThreadIdForCommand(input.commandId),
          status: 'uncertain',
        });
        throw error;
      }
      this.store.clearPendingDispatchIfCurrent(requestToken);
      throw error;
    }
  }

  async sendMessage(
    input: Omit<SendMessageInput, 'commandId' | 'messageId'> & {
      commandId?: string;
      messageId?: string;
      knownRuntimeMode?: string;
    },
  ): Promise<{ threadId: string; runId?: string; sequence?: number }> {
    const commandId = input.commandId ?? this.randomId();
    const messageId = input.messageId ?? this.randomId();
    const priorPending = this.store.getSnapshot().pendingDispatches.get(commandId);
    if (priorPending?.status === 'uncertain') {
      throw new Error('这条消息的发送状态待确认，请通过重试核对原消息。');
    }
    return this.executeSend(
      { ...input, commandId, messageId },
      { createdNewThread: priorPending?.createdNewThread ?? !input.threadId },
    );
  }

  /**
   * Re-checks whether an uncertain RPC write already committed on the server before replaying
   * with the exact same `commandId` and `messageId`.
   */
  async retryPendingDispatch(
    commandId: string,
    isCurrent?: () => boolean,
  ): Promise<{ threadId: string; deduplicated: boolean }> {
    const pending = this.store.getSnapshot().pendingDispatches.get(commandId);
    if (!pending) {
      throw new Error('未找到需要重试的待确认发送记录。');
    }
    if (pending.status === 'sending') throw new Error('消息仍在发送中，请等待发送结果。');
    const generation = this.connectionGeneration;
    const assertIdentity = () => {
      if (isCurrent && !isCurrent()) throw new LifecycleSupersededError();
      if (this.store.getSnapshot().connectionPhase !== 'connected-rpc') throw new Error(RPC_RETRY_REQUIRED);
      const current = this.rpcBackend.getConnectionIdentity();
      if (!current?.projectId || current.projectId !== pending.projectId
        || current.origin !== pending.backendOrigin || current.environmentId !== pending.backendEnvironmentId) {
        throw new Error('服务身份或项目未确认或已改变，已阻止重试。');
      }
    };
    assertIdentity();
    let status: 'committed' | 'thread-only' | 'missing' | 'unknown' = 'missing';
    if (pending.threadId) {
      if (typeof this.rpcBackend.inspectPendingWrite === 'function') {
        status = await this.rpcBackend.inspectPendingWrite(pending.threadId, pending.messageId);
      } else {
        status = (await this.rpcBackend.hasMessageOnServer(pending.threadId, pending.messageId))
          ? 'committed'
          : 'thread-only';
      }
      this.assertCurrentGeneration(generation);
      // Every replacement has a distinct store entry, even when a retry reuses both IDs.
      if (this.store.getSnapshot().pendingDispatches.get(commandId) !== pending) throw new LifecycleSupersededError();
      assertIdentity();
      if (status === 'committed') {
        if (pending.token) this.store.clearPendingDispatchIfCurrent(pending.token);
        else this.store.clearPendingDispatch(commandId);
        await this.refreshThreads(isCurrent).catch(() => undefined);
        return { threadId: pending.threadId, deduplicated: true };
      }
      if (status === 'missing' && !pending.createdNewThread) {
        this.store.clearPendingDispatch(commandId);
        throw new Error('原会话已不存在，已保留草稿。');
      }
      if (status === 'unknown') {
        throw new Error('无法核对服务端消息状态，请稍后重试。');
      }
    }

    if (isCurrent && !isCurrent()) throw new LifecycleSupersededError();

    const replayThreadId = status === 'missing' ? undefined : pending.threadId;
    const res = await this.executeSend(
      {
        projectId: pending.projectId,
        threadId: replayThreadId,
        commandId: pending.commandId,
        messageId: pending.messageId,
        text: pending.text,
        title: pending.title,
        dispatchMode: pending.dispatchMode,
        deliveryIntent: pending.deliveryIntent,
        explicitQueue: pending.explicitQueue,
        expectedRunId: pending.expectedRunId,
        ...(pending.modelSelection ? { modelSelection: pending.modelSelection } : {}),
        ...(pending.runtimeMode ? { runtimeMode: pending.runtimeMode, knownRuntimeMode: pending.runtimeMode } : {}),
        ...(pending.interactionMode ? { interactionMode: pending.interactionMode } : {}),
      },
      { createdNewThread: !replayThreadId || Boolean(pending.createdNewThread) },
    );
    return { threadId: res.threadId, deduplicated: false };
  }

  async stopThread(threadId: string, activeRunId?: string): Promise<void> {
    await this.rpcBackend.stopThread(threadId, this.randomId(), activeRunId);
  }

  async setModelSelection(threadId: string, selection: BackendModelSelection): Promise<void> {
    await this.rpcBackend.setModelSelection(threadId, this.randomId(), selection);
  }

  async setRuntimeMode(threadId: string, runtimeMode: string): Promise<void> {
    await this.rpcBackend.setRuntimeMode(threadId, this.randomId(), runtimeMode);
  }

  async setInteractionMode(threadId: string, mode: 'default' | 'plan'): Promise<void> {
    await this.rpcBackend.setInteractionMode(threadId, this.randomId(), mode);
  }

  async manageThread(thread: CliThread, action: ThreadAction): Promise<void> {
    const server = this.rpcBackend.getConnectionIdentity?.();
    const key = JSON.stringify([server?.origin, server?.environmentId, thread.projectId, thread.latestRunId,
      thread.latestRunCompletedAt, action.type]);
    const previous = this.uncertainActions.get(thread.threadId);
    const retry = previous?.key === key && (action.type !== 'snooze' || previous.action.type === 'snooze'
      && Math.abs(Date.parse(action.snoozedUntil) - Date.parse(previous.action.snoozedUntil)) <= 90_000);
    const request = retry ? previous : { key, commandId: this.randomId(), action };
    this.uncertainActions.delete(thread.threadId);
    if (retry && threadActionConfirmed(thread, thread, request.action)) return;
    const generation = this.connectionGeneration;
    try {
      await this.rpcBackend.manageThread(thread, request.commandId, request.action);
    } catch (error) {
      if (error instanceof UncertainWriteError && generation === this.connectionGeneration) {
        const projection = this.store.getSnapshot().threads.find(row => row.threadId === thread.threadId);
        if (threadActionConfirmed(thread, projection, request.action)) return;
        this.uncertainActions.set(thread.threadId, request);
      }
      throw error;
    }
  }

  async setThreadTag(threadId: string, tag: string, tagged: boolean): Promise<void> {
    if (!this.rpcBackend.setThreadTag) {
      throw new Error('当前连接不支持同步 T3 会话标签；本地笔记绑定仍可用。');
    }
    await this.rpcBackend.setThreadTag(threadId, this.randomId(), tag, tagged);
  }

  loadApprovalDiff(request: RuntimeRequestItem) {
    return this.rpcBackend.loadApprovalDiff(request);
  }

  async respondRuntimeRequest(input: Omit<ApprovalResponseInput, 'commandId'> & { commandId?: string }): Promise<void> {
    await this.rpcBackend.respondRuntimeRequest({
      ...input,
      commandId: input.commandId ?? this.randomId(),
    });
  }

  async dispose(): Promise<void> {
    this.subscriptionGeneration = this.beginConnectionGeneration();
    this.vaultPath = '';
    this.resolvedServerRoot = undefined;
    // Reset our own state before asynchronous cleanup can overlap a new connect().
    this.uncertainActions.clear();
    this.store.reset(true);
    await this.rpcBackend.disconnect().catch(() => undefined);
  }
}
