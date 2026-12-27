import { randomUUID } from 'node:crypto';
import type { Settings } from '../settings';
import { redactSensitiveText, T3AuthManager } from './auth';
import {
  CLI_BACKEND_CAPABILITIES,
  type ApprovalResponseInput,
  type BackendCapabilities,
  type BackendEvent,
  type BackendModelSelection,
  type OlderSettledPage,
  type ProviderDescriptor,
  type SendMessageInput,
  type T3Backend,
} from './backend';
import type { CliThread } from './cli';
import { CliBackend } from './cli-backend';
import { discoverLocalServer } from './discovery';
import { isLoopbackOrigin, isRemoteServerUrl, validateServerOrigin } from './remote';
import { RpcBackend, UncertainWriteError } from './rpc-backend';
import { T3Store } from './store';
import {
  createLifecycleGeneration,
  createRequestToken,
  isCurrentGeneration,
  isCurrentRequest,
  LifecycleSupersededError,
} from './lifecycle';

const RPC_RETRY_REQUIRED = '当前处于 CLI 降级模式，禁止通过 CLI 重放未确认的 RPC 消息；请先恢复 RPC 连接。';

export type BackendManagerSettings = Pick<Settings, 'cliPath' | 'provider' | 'model' | 'modelPresets'> & {
  serverUrl?: string;
  backendPreference?: 'auto' | 'cli';
};

export interface BackendManagerOptions {
  getSettings: () => BackendManagerSettings;
  store?: T3Store;
  auth?: T3AuthManager;
  rpcBackend?: RpcBackend;
  cliBackend?: CliBackend;
  discoverFn?: typeof discoverLocalServer;
  randomId?: () => string;
  now?: () => number;
}

/**
 * Coordinates RPC First + CLI Fallback lifecycle for the current Obsidian Vault
 * and idempotent pending-write tracking across reconnects.
 */
export class T3BackendManager {
  readonly store: T3Store;
  private readonly auth: T3AuthManager;
  private readonly rpcBackend: RpcBackend;
  private readonly cliBackend: CliBackend;
  private readonly discoverFn: typeof discoverLocalServer;
  private readonly randomId: () => string;
  private readonly now: () => number;

  private activeBackend: T3Backend;
  private vaultPath = '';
  private resolvedServerRoot?: string;
  private connectionGeneration = 0;
  // Pairing supersedes connection attempts, but an unsuccessful exchange leaves subscriptions intact.
  private subscriptionGeneration = 0;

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
      onReconnectExhausted: (reason, rpcEpoch) => {
        void this.handleRpcDropped(reason, rpcEpoch);
      },
    });
    this.cliBackend = options.cliBackend ?? new CliBackend({
      getSettings: () => this.options.getSettings(),
    });
    this.activeBackend = this.cliBackend;
  }

  get activeMode(): 'rpc' | 'cli' {
    return this.activeBackend.mode;
  }

  getResolvedWorkspaceRoot(): string | undefined {
    if (this.activeBackend === this.rpcBackend && this.resolvedServerRoot) {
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

  private assertCurrentGeneration(generation: number, backend = this.activeBackend): void {
    if (!isCurrentGeneration(this.connectionGeneration, generation) || backend !== this.activeBackend) {
      throw new LifecycleSupersededError();
    }
  }

  private async handleRpcDropped(reason: string, rpcEpoch?: number): Promise<void> {
    if (this.activeBackend !== this.rpcBackend) return;
    if (rpcEpoch !== undefined && typeof this.rpcBackend.getConnectionEpoch === 'function'
      && this.rpcBackend.getConnectionEpoch() !== rpcEpoch) return;
    const generation = this.connectionGeneration;
    // RpcBackend has already cleaned up its exhausted transport. Calling
    // disconnect here could invalidate a newer connect() using the same instance.
    if (!isCurrentGeneration(this.connectionGeneration, generation)) return;
    if (this.isRemoteServer()) {
      // Remote servers authenticated with a one-time pairing code; local CLI
      // fallback is neither possible nor meaningful for another machine.
      this.store.setConnection('disconnected', { ...CLI_BACKEND_CAPABILITIES }, redactSensitiveText(reason));
      return;
    }
    try {
      await this.cliBackend.connect(this.vaultPath, '');
      if (!isCurrentGeneration(this.connectionGeneration, generation)) return;
      this.activeBackend = this.cliBackend;
      this.store.setOlderSettled(undefined);
      this.store.setConnection('fallback-cli', { ...CLI_BACKEND_CAPABILITIES }, redactSensitiveText(reason));
      const [providers, threads] = await Promise.all([
        this.cliBackend.getProviders(),
        this.cliBackend.listThreads(''),
      ]);
      if (!isCurrentGeneration(this.connectionGeneration, generation)) return;
      this.store.setProviders(providers);
      this.store.setThreads(threads);
    } catch {
      if (!isCurrentGeneration(this.connectionGeneration, generation)) return;
      this.store.setConnection('disconnected', { ...CLI_BACKEND_CAPABILITIES }, redactSensitiveText(reason));
    }
  }

  private isRemoteServer(): boolean {
    const raw = this.options.getSettings().serverUrl?.trim();
    if (!raw) return false;
    if (isRemoteServerUrl(raw)) return true;
    try {
      // A valid loopback origin keeps the local CLI fallback; anything else
      // (invalid URL, plain-http remote, credentials, path) must not fall back.
      validateServerOrigin(raw);
      return false;
    } catch {
      return true;
    }
  }

  private async connectRpc(remote: boolean, generation: number): Promise<BackendCapabilities> {
    this.subscriptionGeneration = generation;
    const caps = await this.rpcBackend.connect(this.vaultPath, '');
    this.assertCurrentGeneration(generation);
    const serverRoot = typeof this.rpcBackend.getResolvedProjectWorkspaceRoot === 'function'
      ? this.rpcBackend.getResolvedProjectWorkspaceRoot()
      : undefined;
    // A remote workspace root lives on another machine; never use it for local Skills paths.
    this.resolvedServerRoot = remote ? undefined : serverRoot || this.vaultPath;
    this.activeBackend = this.rpcBackend;
    this.store.setConnection('connected-rpc', caps);
    const [providers, threads] = await Promise.all([
      this.rpcBackend.getProviders(false),
      this.rpcBackend.listThreads(''),
    ]);
    this.assertCurrentGeneration(generation);
    this.store.setProviders(providers);
    this.store.setThreads(threads);
    return caps;
  }

  private async connectWithGeneration(vaultPath: string, generation: number): Promise<BackendCapabilities> {
    this.assertCurrentGeneration(generation);
    this.subscriptionGeneration = generation;
    this.vaultPath = vaultPath.trim();
    this.resolvedServerRoot = undefined;

    this.store.setConnection('connecting');
    const settings = this.options.getSettings();
    const remote = this.isRemoteServer();

    if (settings.backendPreference === 'cli') {
      // A prior RPC connection (including an unfinished handshake) can publish
      // shell updates directly to the store, independently of activeBackend.
      if (this.activeBackend === this.rpcBackend || this.rpcBackend.getConnectionEpoch?.()) {
        await this.rpcBackend.disconnect().catch(() => undefined);
        this.assertCurrentGeneration(generation);
      }
      if (remote) {
        const msg = '远程 T3 Code 服务必须使用 RPC 模式，请将「后端连接模式」改为「RPC 优先 + CLI 降级」。';
        this.activeBackend = this.rpcBackend;
        this.store.setConnection('disconnected', { ...CLI_BACKEND_CAPABILITIES }, msg);
        throw new Error(msg);
      }
      return this.connectCliOnly(undefined, generation);
    }

    try {
      return await this.connectRpc(remote, generation);
    } catch (rpcErr) {
      this.assertCurrentGeneration(generation);
      await this.rpcBackend.disconnect().catch(() => undefined);
      this.assertCurrentGeneration(generation);
      const rpcReason = redactSensitiveText(rpcErr instanceof Error ? rpcErr.message : '无法连接本地 T3 Code RPC 服务。');
      if (remote) {
        this.activeBackend = this.rpcBackend;
        this.store.setConnection('disconnected', { ...CLI_BACKEND_CAPABILITIES }, rpcReason);
        throw new Error(rpcReason, { cause: rpcErr });
      }
      return this.connectCliOnly(rpcReason, generation);
    }
  }

  async connect(vaultPath: string): Promise<BackendCapabilities> {
    return this.connectWithGeneration(vaultPath, this.beginConnectionGeneration());
  }

  private async connectCliOnly(fallbackReason: string | undefined, generation: number): Promise<BackendCapabilities> {
    try {
      const caps = await this.cliBackend.connect(this.vaultPath, '');
      this.assertCurrentGeneration(generation);
      this.activeBackend = this.cliBackend;
      this.store.setOlderSettled(undefined);
      this.store.setConnection('fallback-cli', caps, fallbackReason);
      const [providers, threads] = await Promise.all([
        this.cliBackend.getProviders(),
        this.cliBackend.listThreads(''),
      ]);
      this.assertCurrentGeneration(generation);
      this.store.setProviders(providers);
      this.store.setThreads(threads);
      return caps;
    } catch (cliErr) {
      this.assertCurrentGeneration(generation);
      const cliReason = redactSensitiveText(cliErr instanceof Error ? cliErr.message : 'T3 CLI 不可用。');
      const combined = fallbackReason ? `${fallbackReason} CLI 降级同样不可用：${cliReason}` : cliReason;
      this.activeBackend = this.cliBackend;
      this.store.setConnection('disconnected', { ...CLI_BACKEND_CAPABILITIES }, combined);
      throw new Error(combined, { cause: cliErr });
    }
  }

  async retryRpc(): Promise<BackendCapabilities> {
    return this.connect(this.vaultPath);
  }

  async pairWithCode(pairingCode: string, pairingOrigin?: string): Promise<{ mode: 'rpc' | 'cli'; fallbackReason?: string }> {
    const settings = this.options.getSettings();
    const originOverride = pairingOrigin?.trim() || undefined;
    const remote = originOverride ? !isLoopbackOrigin(originOverride) : this.isRemoteServer();
    if (settings.backendPreference === 'cli' && !remote) {
      throw new Error('当前为「仅使用 CLI 模式」，无法通过配对切换至 RPC 实时模式；请先切换为「RPC 优先 + CLI 降级」并保存后再配对。');
    }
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
    if (!isLoopbackOrigin(server.origin)) {
      try {
        await this.connectRpc(true, generation);
      } catch (error) {
        this.assertCurrentGeneration(generation);
        await this.rpcBackend.disconnect().catch(() => undefined);
        this.assertCurrentGeneration(generation);
        const msg = redactSensitiveText(error instanceof Error ? error.message : '无法连接远程 T3 Code 服务。');
        this.activeBackend = this.rpcBackend;
        this.store.setConnection('disconnected', { ...CLI_BACKEND_CAPABILITIES }, msg);
        throw new Error(msg, { cause: error });
      }
      return { mode: 'rpc' };
    }
    await this.connectWithGeneration(this.vaultPath, generation);
    const snap = this.store.getSnapshot();
    return {
      mode: this.activeMode,
      ...(this.activeMode === 'cli' && snap.connectionError ? { fallbackReason: snap.connectionError } : {}),
    };
  }

  async refreshProviders(): Promise<ProviderDescriptor[]> {
    const generation = this.connectionGeneration;
    const backend = this.activeBackend;
    // RPC captures its own epoch and transport attempt at method entry.
    const providers = await backend.getProviders(true);
    this.assertCurrentGeneration(generation, backend);
    this.store.setProviders(providers);
    return providers;
  }

  async refreshThreads(): Promise<CliThread[]> {
    const generation = this.connectionGeneration;
    const backend = this.activeBackend;
    const threads = await backend.listThreads('');
    this.assertCurrentGeneration(generation, backend);
    this.store.setThreads(threads);
    return threads;
  }

  async loadOlderThreads(input: { before: string; threadId?: string; limit?: number }): Promise<OlderSettledPage> {
    const backend = this.activeBackend;
    const generation = this.connectionGeneration;
    if (!backend.loadOlderThreads || this.store.getSnapshot().capabilities.supportsOlderSettled !== true) {
      throw new Error('当前连接不支持加载更早会话。');
    }
    const page = await backend.loadOlderThreads(input);
    this.assertCurrentGeneration(generation, backend);
    return page;
  }

  async openThread(threadId: string, onEvent?: (event: BackendEvent) => void): Promise<{ unsubscribe: () => void }> {
    const backend = this.activeBackend;
    const generation = this.subscriptionGeneration;
    return backend.openThread(threadId, event => {
      if (!isCurrentGeneration(this.subscriptionGeneration, generation) || this.activeBackend !== backend) return;
      if (event.type === 'thread.detail' && backend.mode !== 'rpc') {
        this.store.setThreadDetail(threadId, event.detail);
      }
      onEvent?.(event);
    });
  }

  private async executeSend(
    targetBackend: T3Backend,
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
    const backendIdentity = targetBackend === this.rpcBackend
      ? this.rpcBackend.getConnectionIdentity?.()
      : undefined;

    this.store.upsertPendingDispatch({
      commandId: input.commandId,
      messageId: input.messageId,
      threadId: input.threadId,
      createdNewThread: flags.createdNewThread,
      projectId: input.projectId.trim() || backendIdentity?.projectId || '',
      text: input.text,
      runtimeMode: effectiveRuntimeMode,
      modelSelection: input.modelSelection,
      interactionMode: input.interactionMode,
      backendOrigin: backendIdentity?.origin,
      backendEnvironmentId: backendIdentity?.environmentId,
      status: 'sending',
      createdAt: this.now(),
      token: requestToken,
    });

    try {
      const result = await targetBackend.sendMessage(input);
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
    if (priorPending?.status === 'uncertain' && this.activeBackend !== this.rpcBackend) {
      throw new Error(RPC_RETRY_REQUIRED);
    }
    return this.executeSend(
      this.activeBackend,
      { ...input, commandId, messageId },
      { createdNewThread: priorPending?.createdNewThread ?? !input.threadId },
    );
  }

  /**
   * Re-checks whether an uncertain RPC write already committed on the server before replaying
   * with the exact same `commandId` and `messageId`. NEVER replays an uncertain RPC write on CLI.
   */
  async retryPendingDispatch(commandId: string): Promise<{ threadId: string; deduplicated: boolean }> {
    const pending = this.store.getSnapshot().pendingDispatches.get(commandId);
    if (!pending) {
      throw new Error('未找到需要重试的待确认发送记录。');
    }
    if (pending.status === 'sending') throw new Error('消息仍在发送中，请等待发送结果。');
    const generation = this.connectionGeneration;
    if (this.activeBackend !== this.rpcBackend) {
      throw new Error(RPC_RETRY_REQUIRED);
    }
    const assertIdentity = () => {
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
      if (this.activeBackend !== this.rpcBackend) {
        throw new Error('等待校验期间 RPC 连接已断开，已阻止降级重发。');
      }
      assertIdentity();
      if (status === 'committed') {
        if (pending.token) this.store.clearPendingDispatchIfCurrent(pending.token);
        else this.store.clearPendingDispatch(commandId);
        await this.refreshThreads().catch(() => undefined);
        return { threadId: pending.threadId, deduplicated: true };
      }
      if (status === 'unknown') {
        throw new Error('无法核对服务端消息状态，请稍后重试。');
      }
    }

    const replayThreadId = status === 'missing' ? undefined : pending.threadId;
    const res = await this.executeSend(
      this.rpcBackend,
      {
        projectId: pending.projectId,
        threadId: replayThreadId,
        commandId: pending.commandId,
        messageId: pending.messageId,
        text: pending.text,
        ...(pending.modelSelection ? { modelSelection: pending.modelSelection } : {}),
        ...(pending.runtimeMode ? { runtimeMode: pending.runtimeMode, knownRuntimeMode: pending.runtimeMode } : {}),
        ...(pending.interactionMode ? { interactionMode: pending.interactionMode } : {}),
      },
      { createdNewThread: !replayThreadId || Boolean(pending.createdNewThread) },
    );
    return { threadId: res.threadId, deduplicated: false };
  }

  async stopThread(threadId: string, activeRunId?: string): Promise<void> {
    await this.activeBackend.stopThread(threadId, this.randomId(), activeRunId);
  }

  async setModelSelection(threadId: string, selection: BackendModelSelection): Promise<void> {
    await this.activeBackend.setModelSelection(threadId, this.randomId(), selection);
  }

  async setRuntimeMode(threadId: string, runtimeMode: string): Promise<void> {
    await this.activeBackend.setRuntimeMode(threadId, this.randomId(), runtimeMode);
  }

  async setInteractionMode(threadId: string, mode: 'default' | 'plan'): Promise<void> {
    await this.activeBackend.setInteractionMode(threadId, this.randomId(), mode);
  }

  async setThreadTag(threadId: string, tag: string, tagged: boolean): Promise<void> {
    const backend = this.activeBackend;
    if (!backend.setThreadTag) {
      throw new Error('当前连接不支持同步 T3 会话标签；本地笔记绑定仍可用。');
    }
    await backend.setThreadTag(threadId, this.randomId(), tag, tagged);
  }

  async respondRuntimeRequest(input: Omit<ApprovalResponseInput, 'commandId'> & { commandId?: string }): Promise<void> {
    await this.activeBackend.respondRuntimeRequest({
      ...input,
      commandId: input.commandId ?? this.randomId(),
    });
  }

  async dispose(): Promise<void> {
    this.subscriptionGeneration = this.beginConnectionGeneration();
    this.vaultPath = '';
    this.resolvedServerRoot = undefined;
    // Reset our own state before asynchronous cleanup can overlap a new connect().
    this.store.reset(true);
    await Promise.allSettled([
      this.rpcBackend.disconnect(),
      this.cliBackend.disconnect(),
    ]);
  }
}
