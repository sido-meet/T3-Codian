import type { Settings } from '../settings';
import { redactSensitiveText, T3AuthManager } from './auth';
import type { BackendCapabilities } from './backend';
import { discoverCliPath, discoverLocalServer, resolveT3Home, type DiscoveredServer } from './discovery';
import { LifecycleSupersededError } from './lifecycle';
import { isLoopbackOrigin } from './remote';
import { record, T3Rpc } from './rpc';
import type { T3Store } from './store';

const MAX_RECONNECT_ATTEMPTS = 5;
const WS_CONNECT_TIMEOUT_MS = 10_000;
const RPC_SUPERSEDED_MESSAGE = 'T3 RPC 连接已被取消或替代。';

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

export interface RpcConnectionIdentity {
  origin: string;
  environmentId: string;
  serverVersion?: string;
  orchestrationProtocolVersion?: number;
  projectId?: string;
}

type RpcHttpResponse = Pick<Response, 'ok' | 'status'> & { body: unknown };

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
    threadPinning: caps.threadPinning === true,
    threadSnooze: caps.threadSnooze === true,
    threadSettlement: caps.threadSettlement === true,
    threadVisitedTracking: caps.threadVisitedTracking === true,
  };
}

/** A physical connection is ready only after its projections have been hydrated. */
export interface RpcStreams {
  start(reconnect: boolean, epoch: number, attempt: number): Promise<void>;
  detach(clear: boolean): void;
  suspend(): void;
}

export class RpcTransport {
  #streams?: RpcStreams;
  private cancelOpening?: () => void;
  private readonly auth: T3AuthManager;
  private readonly fetcher: typeof fetch;
  private readonly randomFn: () => number;
  readonly setTimer: (fn: () => void, ms: number) => number;
  readonly clearTimer: (id: number) => void;

  private server?: DiscoveredServer;
  remote = false;
  capabilities: BackendCapabilities = toBackendCapabilities({});
  serverCapabilities: Record<string, unknown> = {};
  rpc?: T3Rpc;
  private reconnectTimer?: number;
  intentionalClose = true;
  private explicitDisconnect = false;
  epoch = 0;
  attempt = 0;

  constructor(readonly options: RpcBackendOptions) {
    this.auth = options.auth ?? new T3AuthManager({ fetcher: options.fetcher });
    this.fetcher = options.fetcher ?? ((input: RequestInfo | URL, init?: RequestInit) => window.fetch(input, init));
    this.randomFn = options.randomFn ?? Math.random;
    this.setTimer = options.setTimeoutFn ?? ((fn, ms) => window.setTimeout(fn, ms));
    this.clearTimer = options.clearTimeoutFn ?? (id => window.clearTimeout(id));
  }

  getConnectionIdentity(projectId?: string): RpcConnectionIdentity | undefined {
    if (!this.server || !this.rpc) return undefined;
    return {
      origin: this.server.origin,
      environmentId: this.server.environmentId,
      serverVersion: this.server.serverVersion,
      orchestrationProtocolVersion: this.server.orchestrationProtocolVersion,
      ...(this.remote && !projectId ? {} : { projectId }),
    };
  }

  assertEpoch(epoch: number): void {
    if (epoch !== this.epoch) throw new LifecycleSupersededError(RPC_SUPERSEDED_MESSAGE);
  }

  isCurrent(epoch: number, attempt: number): boolean {
    return epoch === this.epoch && attempt === this.attempt;
  }

  assertCurrent(epoch: number, attempt: number): void {
    if (!this.isCurrent(epoch, attempt)) throw new LifecycleSupersededError(RPC_SUPERSEDED_MESSAGE);
  }

  private getCliContext(): { cliPath?: string; t3Home?: string } {
    const configured = this.options.getSettings().cliPath;
    const discoverCli = this.options.discoverCliFn ?? discoverCliPath;
    const resolveHome = this.options.resolveT3HomeFn ?? resolveT3Home;
    const cliPath = discoverCli(configured);
    const t3Home = resolveHome(cliPath);
    return { cliPath, t3Home };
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

  async httpRequest(
    path: string,
    init: RequestInit & { isOrchestration?: boolean } = {},
  ): Promise<RpcHttpResponse> {
    if (!this.server) throw new Error(`尚未连接到${this.serverLabel()} T3 Code 服务。`);
    const epoch = this.epoch;
    const attempt = this.attempt;
    const { origin, environmentId } = this.server;
    // Remote sessions can only be paired. Never issue CLI credentials for another host.
    const options = { origin, environmentId, ...(this.remote ? {} : this.getCliContext()) };
    const request = async (retry: boolean): Promise<RpcHttpResponse> => {
      const lookup = retry ? this.auth.renewOnUnauthorized(options) : this.auth.ensureSession(options);
      const revision = this.auth.sessionRevision;
      const session = await lookup;
      const assertCurrent = () => {
        this.assertCurrent(epoch, attempt);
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

  async httpJson(path: string, init: RequestInit & { isOrchestration?: boolean } = {}): Promise<unknown> {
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
        this.cancelOpening = undefined;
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

      this.cancelOpening = () => {
        onClose();
        socket.close();
      };
      socket.addEventListener('open', onOpen);
      socket.addEventListener('error', onErr);
      socket.addEventListener('close', onClose);
    });

    return (this.options.createRpc ?? (s => new T3Rpc(s)))(socket);
  }

  private resetTransport(clear = false): number {
    const attempt = ++this.attempt;
    this.cancelOpening?.();
    this.#streams?.detach(clear);
    this.rpc?.close();
    this.rpc = undefined;
    return attempt;
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer === undefined) return;
    this.clearTimer(this.reconnectTimer);
    this.reconnectTimer = undefined;
  }

  private scheduleReconnect(attempt = 0): void {
    if (this.intentionalClose || !this.server) return;
    this.cancelReconnect();
    if (attempt >= MAX_RECONNECT_ATTEMPTS) {
      const epoch = this.epoch;
      const reason = `与${this.serverLabel()} T3 Code 的 RPC 连接连续 ${MAX_RECONNECT_ATTEMPTS} 次未恢复。请确认 T3 Code 已完成启动后点击“重试”。`;
      this.#streams?.detach(true);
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
    const epoch = this.epoch;
    let transportAttempt = this.attempt;
    const current = () => !this.intentionalClose && this.isCurrent(epoch, transportAttempt);
    try {
      const discover = this.options.discoverFn ?? discoverLocalServer;
      const discovered = await discover({
        serverUrl: this.options.getSettings().serverUrl?.trim() || undefined,
        cliPath: this.options.getSettings().cliPath,
      });
      if (!current()) return;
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
    this.assertCurrent(expectedEpoch, transportAttempt);
    const rpc = await this.openRpcSocket(ticket);
    if (!this.isCurrent(expectedEpoch, transportAttempt)) {
      rpc.close();
      throw new LifecycleSupersededError(RPC_SUPERSEDED_MESSAGE);
    }
    this.rpc = rpc;

    // A socket lost during hydration is a failed attempt, not a fresh disconnect.
    // Only a fully initialized connection can restart the reconnect budget.
    await Promise.race([
      rpc.disconnected,
      this.#streams!.start(isReconnect, expectedEpoch, transportAttempt),
    ]);
    this.assertCurrent(expectedEpoch, transportAttempt);
    if (rpc.isClosed) throw new Error('T3 连接在初始化期间中断。');
    void rpc.disconnected.then(() => {
      if (this.rpc !== rpc || this.intentionalClose) return;
      this.resetTransport();
      this.#streams?.suspend();
      this.options.store?.setConnection('reconnecting', this.capabilities, '连接中断，正在重连...');
      this.scheduleReconnect(0);
    });
  }

  async connect(streams: RpcStreams): Promise<BackendCapabilities> {
    const epoch = ++this.epoch;
    this.explicitDisconnect = false;
    this.intentionalClose = true;
    this.cancelReconnect();
    const transportAttempt = this.resetTransport(true);
    this.#streams = streams;

    const discover = this.options.discoverFn ?? discoverLocalServer;
    const discovered = await discover({
      serverUrl: this.options.getSettings().serverUrl?.trim() || undefined,
      cliPath: this.options.getSettings().cliPath,
    });
    if (epoch !== this.epoch) {
      if (this.explicitDisconnect) {
        await this.clearAuth().catch(() => undefined);
      }
      throw new LifecycleSupersededError(RPC_SUPERSEDED_MESSAGE);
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
      this.cancelReconnect();
      this.resetTransport();
      throw error;
    }
    if (epoch !== this.epoch || !this.rpc) {
      if (this.explicitDisconnect) {
        await this.clearAuth().catch(() => undefined);
      }
      throw new LifecycleSupersededError(RPC_SUPERSEDED_MESSAGE);
    }
    this.intentionalClose = false;
    return this.capabilities;
  }

  async disconnect(): Promise<void> {
    this.epoch++;
    this.explicitDisconnect = true;
    this.intentionalClose = true;
    this.cancelReconnect();
    this.resetTransport(true);
    this.#streams = undefined;
    await this.clearAuth();
  }

}
