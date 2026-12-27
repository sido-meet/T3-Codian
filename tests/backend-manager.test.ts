import { describe, expect, it, vi } from 'vitest';
import { T3AuthManager } from '../src/t3/auth';
import { CLI_BACKEND_CAPABILITIES, type BackendCapabilities, type BackendEvent } from '../src/t3/backend';
import { T3BackendManager, type BackendManagerSettings } from '../src/t3/backend-manager';
import { CliBackend } from '../src/t3/cli-backend';
import { RpcBackend, UncertainWriteError } from '../src/t3/rpc-backend';
import { T3Store } from '../src/t3/store';
import { LifecycleSupersededError } from '../src/t3/lifecycle';
import type { DiscoveredServer } from '../src/t3/discovery';

function makeSettings(overrides: Partial<BackendManagerSettings> = {}): BackendManagerSettings {
  return {
    cliPath: '/usr/bin/t3',
    provider: 'codex',
    model: 'gpt-5',
    modelPresets: 'claudeAgent | claude-sonnet | reasoningEffort=high',
    serverUrl: '',
    backendPreference: 'auto',
    ...overrides,
  };
}

function createRaceHarness(remote = false) {
  const origin = remote ? 'https://t3.example.test' : 'http://127.0.0.1:3773';
  const rpc = {
    mode: 'rpc',
    getConnectionIdentity: vi.fn<RpcBackend['getConnectionIdentity']>(() => ({ origin, environmentId: 'env', projectId: 'p' })),
    connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
    disconnect: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    getProviders: vi.fn(async () => []),
    listThreads: vi.fn(async () => [{ threadId: 'current', title: 'Current', status: 'idle' }]),
    sendMessage: vi.fn<RpcBackend['sendMessage']>().mockResolvedValue({ threadId: 'th' }),
    inspectPendingWrite: vi.fn<RpcBackend['inspectPendingWrite']>(),
    getPendingThreadIdForCommand: vi.fn(() => 'th'),
  };
  const cli = {
    mode: 'cli',
    connect: vi.fn(async () => CLI_BACKEND_CAPABILITIES),
    disconnect: vi.fn(async () => undefined),
    getProviders: vi.fn(async () => []),
    listThreads: vi.fn(async () => []),
  };
  const manager = new T3BackendManager({
    getSettings: () => makeSettings({ serverUrl: origin }),
    rpcBackend: rpc as unknown as RpcBackend,
    cliBackend: cli as unknown as CliBackend,
    discoverFn: async () => ({
      origin, environmentId: 'env', serverVersion: '0.1.13', orchestrationProtocolVersion: 2, capabilities: {},
    }),
    auth: { cancelPendingPairing: vi.fn(), pairWithCode: vi.fn(async () => undefined) } as unknown as T3AuthManager,
  });
  return { manager, rpc, cli, store: manager.store };
}

describe('T3BackendManager', () => {
  it('refuses to inspect or replay an uncertain RPC write after the service identity changes', async () => {
    let identity = { origin: 'https://service-a.example.test', environmentId: 'env-a', projectId: 'project-a' };
    const inspect = vi.fn<RpcBackend['inspectPendingWrite']>().mockResolvedValue('missing');
    const send = vi.fn<RpcBackend['sendMessage']>().mockRejectedValueOnce(new UncertainWriteError('lost acknowledgement'));
    const rpc = {
      mode: 'rpc' as const,
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      sendMessage: send,
      inspectPendingWrite: inspect,
      getConnectionIdentity: vi.fn(() => identity),
      getPendingThreadIdForCommand: vi.fn(() => undefined),
    };
    const cli = {
      mode: 'cli' as const,
      connect: vi.fn(async () => CLI_BACKEND_CAPABILITIES),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    };
    const manager = new T3BackendManager({
      getSettings: () => makeSettings({ serverUrl: identity.origin }),
      rpcBackend: rpc as unknown as RpcBackend,
      cliBackend: cli as unknown as CliBackend,
    });
    await manager.connect('/repo');
    await expect(manager.sendMessage({ projectId: 'project-a', commandId: 'cmd-a', messageId: 'msg-a', text: 'once' }))
      .rejects.toBeInstanceOf(UncertainWriteError);

    identity = { origin: 'https://service-b.example.test', environmentId: 'env-b', projectId: 'project-a' };
    await manager.retryRpc();
    await expect(manager.retryPendingDispatch('cmd-a')).rejects.toThrow('服务身份');
    expect(inspect).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
    await manager.dispose();
  });

  it.each([undefined, '', 'other'])('blocks inspection when the current RPC project is %s', async projectId => {
    const { manager, rpc, store } = createRaceHarness();
    await manager.connect('/repo');
    rpc.sendMessage.mockRejectedValueOnce(new UncertainWriteError('lost acknowledgement'));
    await expect(manager.sendMessage({ projectId: 'p', threadId: 'th', commandId: 'cmd', text: 'once' }))
      .rejects.toBeInstanceOf(UncertainWriteError);
    rpc.getConnectionIdentity.mockReturnValue({ origin: 'http://127.0.0.1:3773', environmentId: 'env', projectId });
    rpc.inspectPendingWrite.mockResolvedValue('missing');
    await expect(manager.retryPendingDispatch('cmd')).rejects.toThrow('服务身份');
    expect(rpc.inspectPendingWrite).not.toHaveBeenCalled();
    expect(store.getSnapshot().pendingDispatches.get('cmd')?.status).toBe('uncertain');
    await manager.dispose();
  });

  it.each(['committed', 'thread-only', 'missing'] as const)('ignores %s if the project changes during inspection', async status => {
    const { manager, rpc, store } = createRaceHarness();
    await manager.connect('/repo');
    rpc.sendMessage.mockRejectedValueOnce(new UncertainWriteError('lost acknowledgement'));
    await expect(manager.sendMessage({ projectId: 'p', threadId: 'th', commandId: 'cmd', text: 'once' }))
      .rejects.toBeInstanceOf(UncertainWriteError);
    const pending = store.getSnapshot().pendingDispatches.get('cmd');
    rpc.inspectPendingWrite.mockImplementationOnce(async () => {
      rpc.getConnectionIdentity.mockReturnValue({ origin: 'http://127.0.0.1:3773', environmentId: 'env', projectId: 'other' });
      return status;
    });
    await expect(manager.retryPendingDispatch('cmd')).rejects.toThrow('服务身份');
    expect(store.getSnapshot().pendingDispatches.get('cmd')).toBe(pending);
    expect(rpc.sendMessage).toHaveBeenCalledOnce();
    await manager.dispose();
  });

  it.each(['dispose', 'local failure', 'remote failure', 'remote pairing'] as const)(
    'keeps the replacement connection when %s finishes disconnecting late', async operation => {
      const { manager, rpc, cli, store } = createRaceHarness(operation.startsWith('remote'));
      await manager.connect('/first');
      let finishDisconnect!: () => void;
      rpc.disconnect.mockImplementationOnce(() => new Promise<void>(resolve => { finishDisconnect = resolve; }));
      if (operation !== 'dispose') rpc.connect.mockRejectedValueOnce(new Error('old RPC failed'));
      const old = operation === 'dispose' ? manager.dispose()
        : operation === 'remote pairing' ? manager.pairWithCode('test-code') : manager.retryRpc();
      await vi.waitFor(() => expect(rpc.disconnect).toHaveBeenCalledTimes(1));
      await manager.connect('/new');
      finishDisconnect();
      if (operation === 'dispose') await old;
      else await expect(old).rejects.toBeInstanceOf(LifecycleSupersededError);
      expect(cli.connect).not.toHaveBeenCalled();
      expect(manager.getResolvedWorkspaceRoot()).toBe('/new');
      expect(store.getSnapshot().connectionPhase).toBe('connected-rpc');
      expect(store.getSnapshot().threads.map(t => t.threadId)).toEqual(['current']);
    },
  );

  it.each(['replaced', 'cleared', 'disposed'] as const)(
    'ignores a late uncertain result for a %s pending dispatch', async action => {
      const { manager, rpc, store } = createRaceHarness();
      await manager.connect('/repo');
      const input = { projectId: 'p', threadId: 'th', commandId: 'cmd', messageId: 'old', text: 'old' };
      let fail!: (reason: Error) => void;
      rpc.sendMessage.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
      const first = manager.sendMessage(input);
      let finish!: (result: { threadId: string }) => void;
      let second;
      if (action === 'replaced') {
        rpc.sendMessage.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        second = manager.sendMessage({ ...input, messageId: 'new', text: 'new' });
      } else if (action === 'disposed') {
        await manager.dispose();
      } else {
        store.clearPendingDispatch('cmd');
      }
      const current = store.getSnapshot().pendingDispatches.get('cmd');
      fail(new UncertainWriteError('lost acknowledgement'));
      await expect(first).rejects.toBeInstanceOf(UncertainWriteError);
      expect(store.getSnapshot().pendingDispatches.get('cmd')).toBe(current);
      if (second) {
        finish({ threadId: 'th' });
        await second;
      }
      expect(store.getSnapshot().pendingDispatches.size).toBe(0);
    },
  );

  it.each(['committed', 'thread-only', 'missing'] as const)(
    'discards a %s inspection from a superseded RPC connection', async status => {
      const { manager, rpc, store } = createRaceHarness();
      await manager.connect('/repo');
      rpc.sendMessage.mockRejectedValueOnce(new UncertainWriteError('lost acknowledgement'));
      await expect(manager.sendMessage({
        projectId: 'p', threadId: 'th', commandId: 'cmd', messageId: 'msg', text: 'only once',
      })).rejects.toBeInstanceOf(UncertainWriteError);
      const pending = store.getSnapshot().pendingDispatches.get('cmd');
      let finishInspect!: (result: typeof status) => void;
      rpc.inspectPendingWrite.mockImplementationOnce(() => new Promise(resolve => { finishInspect = resolve; }));
      const retry = manager.retryPendingDispatch('cmd');
      expect(rpc.inspectPendingWrite).toHaveBeenCalledWith('th', 'msg');
      await manager.retryRpc();
      finishInspect(status);
      await expect(retry).rejects.toBeInstanceOf(LifecycleSupersededError);
      expect(store.getSnapshot().pendingDispatches.get('cmd')).toBe(pending);
      expect(rpc.sendMessage).toHaveBeenCalledTimes(1);
    },
  );

  it('does not retry a dispatch while its original send is still in flight', async () => {
    const { manager, rpc } = createRaceHarness();
    await manager.connect('/repo');
    let finish!: (result: { threadId: string }) => void;
    rpc.sendMessage.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const sending = manager.sendMessage({ projectId: 'p', commandId: 'cmd', messageId: 'msg', text: 'once' });
    await expect(manager.retryPendingDispatch('cmd')).rejects.toThrow('发送中');
    expect(rpc.sendMessage).toHaveBeenCalledTimes(1);
    finish({ threadId: 'th' });
    await sending;
  });

  it('does not let an older connect completion replace a newer connection generation', async () => {
    const store = new T3Store();
    const rpcCaps: BackendCapabilities = { ...CLI_BACKEND_CAPABILITIES, mode: 'rpc', supportsLiveCatalog: true, supportsStreaming: true };
    const pendingConnects: Array<{ resolve: (caps: BackendCapabilities) => void; path: string }> = [];
    let resolvedRoot = '';
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn((path: string) => new Promise<BackendCapabilities>(resolve => {
        pendingConnects.push({ resolve, path });
      })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      getResolvedProjectWorkspaceRoot: vi.fn(() => resolvedRoot),
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as CliBackend;

    const mgr = new T3BackendManager({
      getSettings: () => makeSettings(),
      store,
      rpcBackend,
      cliBackend,
    });

    const first = mgr.connect('E:\\FirstVault');
    await vi.waitFor(() => expect(pendingConnects).toHaveLength(1));
    const second = mgr.connect('E:\\SecondVault');
    await vi.waitFor(() => expect(pendingConnects).toHaveLength(2));

    resolvedRoot = pendingConnects[1].path;
    pendingConnects[1].resolve(rpcCaps);
    await second;
    expect(mgr.getResolvedWorkspaceRoot()).toBe('E:\\SecondVault');

    resolvedRoot = pendingConnects[0].path;
    pendingConnects[0].resolve(rpcCaps);
    await expect(first).rejects.toBeInstanceOf(LifecycleSupersededError);
    expect(mgr.getResolvedWorkspaceRoot()).toBe('E:\\SecondVault');
    expect(store.getSnapshot().connectionPhase).toBe('connected-rpc');
  });

  it('invalidates a pending connect when disposed before it completes', async () => {
    const store = new T3Store();
    const rpcCaps: BackendCapabilities = { ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' };
    let resolveConnect!: (caps: BackendCapabilities) => void;
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(() => new Promise<BackendCapabilities>(resolve => { resolveConnect = resolve; })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      getResolvedProjectWorkspaceRoot: vi.fn(() => 'E:\\DisposedVault'),
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as CliBackend;
    const mgr = new T3BackendManager({ getSettings: () => makeSettings(), store, rpcBackend, cliBackend });

    const pending = mgr.connect('E:\\DisposedVault');
    await vi.waitFor(() => expect(rpcBackend.connect).toHaveBeenCalledTimes(1));
    await mgr.dispose();
    resolveConnect(rpcCaps);

    await expect(pending).rejects.toBeInstanceOf(LifecycleSupersededError);
    expect(store.getSnapshot().connectionPhase).toBe('idle');
    expect(mgr.getResolvedWorkspaceRoot()).toBeUndefined();
  });

  it('does not let an older send completion clear a newer pending dispatch with the same command id', async () => {
    const store = new T3Store();
    const sendResolvers: Array<(result: { threadId: string }) => void> = [];
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      sendMessage: vi.fn(() => new Promise<{ threadId: string }>(resolve => { sendResolvers.push(resolve); })),
      getResolvedProjectWorkspaceRoot: vi.fn(() => 'E:\\Vault'),
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as CliBackend;
    const mgr = new T3BackendManager({ getSettings: () => makeSettings(), store, rpcBackend, cliBackend });

    await mgr.connect('E:\\Vault');
    const first = mgr.sendMessage({
      projectId: 'proj-1',
      threadId: 'thread-1',
      commandId: 'cmd-shared',
      messageId: 'msg-old',
      text: 'old',
    });
    await vi.waitFor(() => expect(sendResolvers).toHaveLength(1));

    await mgr.connect('E:\\Vault');
    const second = mgr.sendMessage({
      projectId: 'proj-1',
      threadId: 'thread-1',
      commandId: 'cmd-shared',
      messageId: 'msg-new',
      text: 'new',
    });
    await vi.waitFor(() => expect(sendResolvers).toHaveLength(2));
    expect(store.getSnapshot().pendingDispatches.get('cmd-shared')?.messageId).toBe('msg-new');

    sendResolvers[0]({ threadId: 'thread-1' });
    await first;
    expect(store.getSnapshot().pendingDispatches.get('cmd-shared')?.messageId).toBe('msg-new');

    sendResolvers[1]({ threadId: 'thread-1' });
    await second;
    expect(store.getSnapshot().pendingDispatches.has('cmd-shared')).toBe(false);
  });

  it('rejects provider refresh results from a superseded connection', async () => {
    let resolveRefresh!: (providers: []) => void;
    let providerCalls = 0;
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => {
        providerCalls += 1;
        if (providerCalls === 2) return new Promise<[]>(resolve => { resolveRefresh = resolve; });
        return [];
      }),
      listThreads: vi.fn(async () => []),
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as CliBackend;
    const mgr = new T3BackendManager({ getSettings: () => makeSettings(), rpcBackend, cliBackend });

    await mgr.connect('E:\\Vault');
    const refresh = mgr.refreshProviders();
    await vi.waitFor(() => expect(providerCalls).toBe(2));
    await mgr.connect('E:\\Vault-2');
    resolveRefresh([]);

    await expect(refresh).rejects.toBeInstanceOf(LifecycleSupersededError);
  });

  it('rejects an older settled page after the manager switches connections', async () => {
    let resolvePage!: (page: { snapshotSequence: number; threads: []; counts: [] }) => void;
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const, supportsOlderSettled: true })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      loadOlderThreads: vi.fn(() => new Promise(resolve => { resolvePage = resolve; })),
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => CLI_BACKEND_CAPABILITIES),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as CliBackend;
    const mgr = new T3BackendManager({ getSettings: () => makeSettings(), rpcBackend, cliBackend });

    await mgr.connect('E:\\Vault');
    const loading = mgr.loadOlderThreads({ before: '2026-12-01T00:00:00Z' });
    await vi.waitFor(() => expect(resolvePage).toBeDefined());
    await mgr.connect('E:\\Vault-2');
    resolvePage({ snapshotSequence: 1, threads: [], counts: [] });

    await expect(loading).rejects.toBeInstanceOf(LifecycleSupersededError);
  });

  it.each(['discovery', 'exchange', 'success'] as const)('keeps CLI polling until pairing replaces the connection (%s)', async stage => {
    vi.useFakeTimers();
    const { rpc } = createRaceHarness();
    rpc.connect.mockRejectedValueOnce(new Error('unavailable'));
    let reads = 0;
    const cliBackend = new CliBackend({
      getSettings: makeSettings,
      pollIntervalMs: 100,
      createRunner: () => async args => {
        if (args[1] !== 'show') return [];
        return {
          thread: { threadId: 'th', title: 'Task', status: ++reads === 1 ? 'running' : 'completed' },
          messages: [],
        };
      },
    });
    const manager = new T3BackendManager({
      getSettings: makeSettings,
      rpcBackend: rpc as unknown as RpcBackend,
      cliBackend,
      discoverFn: async () => {
        if (stage === 'discovery') throw new Error('discovery failed');
        return {
          origin: 'http://127.0.0.1:3773', environmentId: 'env', serverVersion: '0.1.13',
          orchestrationProtocolVersion: 2, capabilities: {},
        };
      },
      auth: new T3AuthManager({
        fetcher: async input => {
          if (stage === 'exchange') return new Response(null, { status: 400 });
          return Response.json(String(input).endsWith('/oauth/token')
            ? { token_type: 'Bearer', access_token: 'fixture' }
            : { authenticated: true });
        },
      }),
    });
    try {
      await manager.connect('/repo');
      const statuses: string[] = [];
      await manager.openThread('th', event => {
        if (event.type === 'thread.detail') statuses.push(event.detail.thread.status);
      });
      expect(statuses).toEqual(['running']);
      const pairing = manager.pairWithCode('code');
      if (stage === 'success') await expect(pairing).resolves.toEqual({ mode: 'rpc' });
      else await expect(pairing).rejects.toThrow(stage === 'discovery' ? 'discovery failed' : '配对码兑换失败');
      await vi.advanceTimersByTimeAsync(100);
      if (stage === 'success') {
        expect(statuses).toEqual(['running']);
        expect(manager.activeMode).toBe('rpc');
      } else {
        expect(reads).toBe(2);
        expect(statuses).toEqual(['running', 'completed']);
        expect(manager.store.getSnapshot().activeThreadDetails.get('th')?.thread.status).toBe('completed');
        expect(manager.activeMode).toBe('cli');
      }
    } finally {
      await manager.dispose();
      vi.useRealTimers();
    }
  });

  it('drops stale CLI thread detail events after a new connection starts', async () => {
    let cliListener!: (event: BackendEvent) => void;
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      openThread: vi.fn(async () => ({ unsubscribe: () => undefined })),
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      openThread: vi.fn(async (_threadId: string, listener: (event: BackendEvent) => void) => {
        cliListener = listener;
        return { unsubscribe: () => undefined };
      }),
    } as unknown as CliBackend;
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings({ backendPreference: 'cli' }),
      rpcBackend,
      cliBackend,
    });

    await mgr.connect('E:\\Vault');
    const received = vi.fn();
    await mgr.openThread('thread-1', received);
    const staleDetail = {
      thread: { threadId: 'thread-1', title: 'stale', status: 'idle' as const },
      messages: [],
      turnItems: [],
      runtimeRequests: [],
      contextUsage: { status: 'unknown' as const },
      latestRunId: undefined,
      runIds: [],
      lastSequence: 0,
      synchronized: true,
    };

    await mgr.connect('E:\\NewVault');
    cliListener({ type: 'thread.detail', detail: staleDetail });

    expect(received).not.toHaveBeenCalled();
    expect(mgr.store.getSnapshot().activeThreadDetails.has('thread-1')).toBe(false);
  });

  it('does not replay an uncertain write after the same command is replaced', async () => {
    let resolveInspect!: (status: 'committed' | 'thread-only' | 'missing' | 'unknown') => void;
    let sendCalls = 0;
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      sendMessage: vi.fn(async () => {
        sendCalls += 1;
        if (sendCalls === 1) throw new UncertainWriteError('dropped');
        return { threadId: 'thread-1' };
      }),
      inspectPendingWrite: vi.fn(() => new Promise(resolve => { resolveInspect = resolve; })),
      getConnectionIdentity: () => ({ origin: 'http://127.0.0.1:3773', environmentId: 'env', projectId: 'proj-1' }),
      getPendingThreadIdForCommand: vi.fn(() => 'thread-1'),
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as CliBackend;
    const mgr = new T3BackendManager({ getSettings: () => makeSettings(), rpcBackend, cliBackend });

    await mgr.connect('E:\\Vault');
    await expect(mgr.sendMessage({ projectId: 'proj-1', commandId: 'cmd-1', messageId: 'msg-old', text: 'old' })).rejects.toBeInstanceOf(UncertainWriteError);
    const retry = mgr.retryPendingDispatch('cmd-1');
    await vi.waitFor(() => expect(rpcBackend.inspectPendingWrite).toHaveBeenCalledTimes(1));
    await mgr.sendMessage({ projectId: 'proj-1', commandId: 'cmd-1', messageId: 'msg-new', text: 'new' });
    resolveInspect('committed');

    await expect(retry).rejects.toBeInstanceOf(LifecycleSupersededError);
    expect(mgr.store.getSnapshot().pendingDispatches.has('cmd-1')).toBe(false);
  });

  it('connects to RpcBackend first and falls back to CliBackend when RPC discovery/connection fails', async () => {
    const store = new T3Store();
    const rpcCaps: BackendCapabilities = { ...CLI_BACKEND_CAPABILITIES, mode: 'rpc', supportsLiveCatalog: true, supportsStreaming: true, supportsStop: true };
    let rpcShouldFail = false;

    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => {
        if (rpcShouldFail) throw new Error('Failed with Bearer secret-abc');
        return rpcCaps;
      }),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => [{
        instanceId: 'codex', driver: 'codex', displayName: 'Codex', enabled: true, installed: true,
        status: 'ready' as const, reportsContextWindow: true, supportedRuntimeModes: ['approval-required'],
        showInteractionModeToggle: true, models: [], quota: { status: 'unsupported' as const, windows: [] },
      }]),
      listThreads: vi.fn(async () => [{ threadId: 't-rpc', title: 'RPC Thread', status: 'idle', runtimeMode: 'approval-required' }]),
      openThread: vi.fn(async () => ({ unsubscribe: () => undefined })),
      sendMessage: vi.fn(async () => ({ threadId: 't-rpc' })),
      stopThread: vi.fn(async () => undefined),
      setModelSelection: vi.fn(async () => undefined),
      setRuntimeMode: vi.fn(async () => undefined),
      setInteractionMode: vi.fn(async () => undefined),
      respondRuntimeRequest: vi.fn(async () => undefined),
      getResolvedProjectWorkspaceRoot: vi.fn(() => 'E:\\ResolvedRepo'),
      hasMessageOnServer: vi.fn(async () => false),
      getPendingThreadIdForCommand: vi.fn(() => undefined),
    } as unknown as RpcBackend;

    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => [{ threadId: 't-cli', title: 'CLI Thread', status: 'idle' }]),
      openThread: vi.fn(async () => ({ unsubscribe: () => undefined })),
      sendMessage: vi.fn(async () => ({ threadId: 't-cli' })),
      stopThread: vi.fn(async () => undefined),
      setModelSelection: vi.fn(async () => undefined),
      setRuntimeMode: vi.fn(async () => undefined),
      setInteractionMode: vi.fn(async () => undefined),
      respondRuntimeRequest: vi.fn(async () => undefined),
    } as unknown as CliBackend;

    const mgr = new T3BackendManager({
      getSettings: () => makeSettings(),
      store,
      rpcBackend,
      cliBackend,
    });

    await mgr.connect('E:\\Vault');
    expect(mgr.activeMode).toBe('rpc');
    expect(mgr.getResolvedWorkspaceRoot()).toBe('E:\\ResolvedRepo');
    expect(store.getSnapshot().connectionPhase).toBe('connected-rpc');
    expect(store.getSnapshot().threads[0].threadId).toBe('t-rpc');

    // Fall back to CLI when RPC fails: must explicitly disconnect leaked RPC state first, redacting tokens in banner
    rpcShouldFail = true;
    await mgr.retryRpc();
    expect(rpcBackend.disconnect).toHaveBeenCalled();
    expect(mgr.activeMode).toBe('cli');
    expect(store.getSnapshot().connectionPhase).toBe('fallback-cli');
    expect(store.getSnapshot().connectionError).toContain('Bearer [REDACTED]');
    expect(store.getSnapshot().connectionError).not.toContain('secret-abc');
    expect(store.getSnapshot().threads[0].threadId).toBe('t-cli');
    expect(mgr.getResolvedWorkspaceRoot()).toBe('E:\\Vault');
  });

  it('forwards T3 thread tag updates and rejects unsupported backends', async () => {
    const setThreadTag = vi.fn(async (
      _threadId: string,
      _commandId: string,
      _tag: string,
      _tagged: boolean,
    ) => undefined);
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      setThreadTag,
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as CliBackend;

    const mgr = new T3BackendManager({
      getSettings: () => makeSettings(),
      store: new T3Store(),
      rpcBackend,
      cliBackend,
    });
    await mgr.connect('E:\\Vault');
    expect(mgr.getResolvedWorkspaceRoot()).toBe('E:\\Vault');
    await mgr.setThreadTag('th-1', 'dca', true);
    expect(setThreadTag).toHaveBeenCalledWith('th-1', expect.any(String), 'dca', true);
    expect(setThreadTag.mock.calls[0]?.[1]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

    const cliOnly = new T3BackendManager({
      getSettings: () => makeSettings({ backendPreference: 'cli' }),
      store: new T3Store(),
      rpcBackend,
      cliBackend,
    });
    await cliOnly.connect('E:\\Vault');
    await expect(cliOnly.setThreadTag('th-1', 'dca', true)).rejects.toThrow('不支持同步 T3 会话标签');
  });

  it('allows free runtime mode selection and sending directly in the bound Obsidian Vault across RPC and CLI', async () => {
    const store = new T3Store();
    const rpcSend = vi.fn(async () => ({ threadId: 'th-1' }));
    const rpcSetMode = vi.fn(async () => undefined);
    const cliSend = vi.fn(async () => ({ threadId: 'th-1' }));

    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => [{ threadId: 'th-1', title: 'Vault Thread', status: 'idle', runtimeMode: 'full-access' }]),
      openThread: vi.fn(async () => ({ unsubscribe: () => undefined })),
      sendMessage: rpcSend,
      stopThread: vi.fn(async () => undefined),
      setModelSelection: vi.fn(async () => undefined),
      setRuntimeMode: rpcSetMode,
      setInteractionMode: vi.fn(async () => undefined),
      respondRuntimeRequest: vi.fn(async () => undefined),
      hasMessageOnServer: vi.fn(async () => false),
      getPendingThreadIdForCommand: vi.fn(() => undefined),
    } as unknown as RpcBackend;

    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => [{ threadId: 'th-1', title: 'Vault Thread', status: 'idle', runtimeMode: 'full-access' }]),
      openThread: vi.fn(async () => ({ unsubscribe: () => undefined })),
      sendMessage: cliSend,
    } as unknown as CliBackend;

    let preference: 'auto' | 'cli' = 'auto';
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings({ backendPreference: preference }),
      store,
      rpcBackend,
      cliBackend,
    });

    await mgr.connect('E:\\MyVault');
    await mgr.sendMessage({ projectId: '', threadId: 'th-1', text: 'hi' });
    expect(rpcSend).toHaveBeenCalledTimes(1);
    await mgr.setRuntimeMode('th-1', 'full-access');
    expect(rpcSetMode).toHaveBeenCalledWith('th-1', expect.any(String), 'full-access');

    // CLI mode can also send in the bound Vault for both existing and new threads.
    preference = 'cli';
    await mgr.connect('E:\\MyVault');
    await mgr.sendMessage({ projectId: '', threadId: 'th-1', text: 'hi' });
    await mgr.sendMessage({ projectId: '', text: 'new cli thread' });
    expect(cliSend).toHaveBeenCalledTimes(2);
  });

  it('never replays an uncertain RPC write via CLI and deduplicates committed writes on retry', async () => {
    const store = new T3Store();
    const cliSend = vi.fn(async () => ({ threadId: 'th-dup' }));
    let serverAlreadyHasMessage = false;
    let shouldDrop = true;
    let idSeq = 0;

    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      openThread: vi.fn(async () => ({ unsubscribe: () => undefined })),
      sendMessage: vi.fn(async (input: { threadId?: string }) => {
        if (shouldDrop) throw new UncertainWriteError('socket dropped mid-flight');
        return { threadId: input.threadId ?? 'th-created' };
      }),
      hasMessageOnServer: vi.fn(async () => serverAlreadyHasMessage),
      getConnectionIdentity: () => ({ origin: 'http://127.0.0.1:3773', environmentId: 'env', projectId: 'proj-1' }),
      getPendingThreadIdForCommand: vi.fn(() => 'th-created'),
    } as unknown as RpcBackend;

    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      sendMessage: cliSend,
    } as unknown as CliBackend;

    let preference: 'auto' | 'cli' = 'auto';
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings({ backendPreference: preference }),
      store,
      rpcBackend,
      cliBackend,
      randomId: () => `id-${++idSeq}`,
    });

    await mgr.connect('E:\\Vault');
    await expect(mgr.sendMessage({ projectId: '', text: 'Do not duplicate', runtimeMode: 'approval-required' }))
      .rejects.toBeInstanceOf(UncertainWriteError);

    const pending = store.getSnapshot().pendingDispatches.get('id-1');
    expect(pending).toMatchObject({
      commandId: 'id-1',
      messageId: 'id-2',
      threadId: 'th-created',
      projectId: 'proj-1',
      status: 'uncertain',
    });

    // While degraded to CLI, retry MUST refuse to resend on CLI
    preference = 'cli';
    await mgr.connect('E:\\Vault');
    await expect(mgr.retryPendingDispatch('id-1')).rejects.toThrow('CLI');
    expect(cliSend).not.toHaveBeenCalled();

    // Back on RPC: if server already committed messageId -> deduplicate cleanly without resending
    preference = 'auto';
    await mgr.connect('E:\\Vault');
    serverAlreadyHasMessage = true;
    const deduped = await mgr.retryPendingDispatch('id-1');
    expect(deduped).toEqual({ threadId: 'th-created', deduplicated: true });
    expect(store.getSnapshot().pendingDispatches.size).toBe(0);

    // If not yet committed -> replay with exact same commandId & messageId
    shouldDrop = true;
    idSeq = 10;
    await expect(mgr.sendMessage({ projectId: 'proj-1', text: 'Second attempt', runtimeMode: 'approval-required' }))
      .rejects.toBeInstanceOf(UncertainWriteError);
    serverAlreadyHasMessage = false;
    shouldDrop = false;
    const rpcSendSpy = rpcBackend.sendMessage as ReturnType<typeof vi.fn>;
    const replayed = await mgr.retryPendingDispatch('id-11');
    expect(replayed).toEqual({ threadId: 'th-created', deduplicated: false });
    expect(rpcSendSpy).toHaveBeenLastCalledWith(expect.objectContaining({
      commandId: 'id-11',
      messageId: 'id-12',
      threadId: 'th-created',
      runtimeMode: 'approval-required',
    }));
  });

  it('handles missing 404 thread retry, blocks TOCTOU CLI replay, and delegates CLI errors', async () => {
    const store = new T3Store();
    const rpcSend = vi.fn(async (input: { threadId?: string }) => ({ threadId: input.threadId ?? 'th-recreated' }));
    let inspectStatus: 'committed' | 'thread-only' | 'missing' | 'unknown' = 'missing';
    let flipToCliDuringInspect = false;
    let idSeq = 0;

    const mgrHolder: { mgr?: T3BackendManager } = {};
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => [{ threadId: 'th-full', title: 'Full', status: 'idle', runtimeMode: 'full-access' }]),
      openThread: vi.fn(async () => ({ unsubscribe: () => undefined })),
      sendMessage: rpcSend,
      inspectPendingWrite: vi.fn(async () => {
        if (flipToCliDuringInspect && mgrHolder.mgr) {
          (mgrHolder.mgr as unknown as { activeBackend: unknown }).activeBackend = cliBackend;
        }
        return inspectStatus;
      }),
      getPendingThreadIdForCommand: vi.fn(() => 'th-lost'),
      getConnectionIdentity: () => ({ origin: 'http://127.0.0.1:3773', environmentId: 'env', projectId: 'proj-1' }),
      getResolvedProjectWorkspaceRoot: vi.fn(() => 'E:\\RealVault'),
    } as unknown as RpcBackend;

    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      sendMessage: vi.fn(async () => ({ threadId: 'th-cli' })),
      setRuntimeMode: vi.fn(async () => { throw new Error('CLI 不支持'); }),
    } as unknown as CliBackend;

    let settings = makeSettings();
    const mgrRef = new T3BackendManager({
      getSettings: () => settings,
      store,
      rpcBackend,
      cliBackend,
      randomId: () => `m-${++idSeq}`,
    });
    mgrHolder.mgr = mgrRef;

    await mgrRef.connect('E:\\RealVault');

    // Brand-new Vault thread hitting UncertainWriteError retains approval-required and clears threadId on 404 'missing' retry
    rpcSend.mockRejectedValueOnce(new UncertainWriteError('dropped during thread.create'));
    await expect(mgrRef.sendMessage({
      projectId: '',
      runtimeMode: 'approval-required',
      text: 'retry new vault thread',
    })).rejects.toBeInstanceOf(UncertainWriteError);

    inspectStatus = 'missing';
    const recreated = await mgrRef.retryPendingDispatch('m-1');
    expect(recreated).toEqual({ threadId: 'th-recreated', deduplicated: false });
    expect(rpcSend).toHaveBeenLastCalledWith(expect.objectContaining({
      commandId: 'm-1',
      messageId: 'm-2',
      projectId: 'proj-1',
      threadId: undefined,
      runtimeMode: 'approval-required',
    }));

    // TOCTOU race: if backend falls back to CLI while inspectPendingWrite is in flight, replay is aborted
    rpcSend.mockRejectedValueOnce(new UncertainWriteError('dropped mid-flight'));
    await expect(mgrRef.sendMessage({
      projectId: '',
      runtimeMode: 'approval-required',
      text: 'toctou guard',
    })).rejects.toBeInstanceOf(UncertainWriteError);
    inspectStatus = 'thread-only';
    flipToCliDuringInspect = true;
    await expect(mgrRef.retryPendingDispatch('m-3')).rejects.toThrow('RPC 连接已断开');
    expect(cliBackend.sendMessage).not.toHaveBeenCalled();

    // Verify both-backends-fail -> 'disconnected' and setRuntimeMode delegation in CLI mode
    settings = makeSettings({ backendPreference: 'cli' });
    (cliBackend.connect as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('cli missing'));
    await expect(mgrRef.connect('E:\\RealVault')).rejects.toThrow('cli missing');
    expect(store.getSnapshot().connectionPhase).toBe('disconnected');
    await expect(mgrRef.setRuntimeMode('th-1', 'approval-required')).rejects.toThrow('CLI 不支持');
  });

  it('pairs via memory-only OAuth token exchange and disposes sessions cleanly', async () => {
    const auth = {
      cancelPendingPairing: vi.fn(),
      pairWithCode: vi.fn(async () => ({ token: 'p-1', environmentId: 'env-1', origin: 'http://127.0.0.1:3773', issuedByCli: false })),
    } as unknown as T3AuthManager;
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      disconnect: vi.fn(async () => undefined),
    } as unknown as CliBackend;

    const mgr = new T3BackendManager({
      getSettings: () => makeSettings(),
      auth,
      rpcBackend,
      cliBackend,
      discoverFn: async () => ({
        origin: 'http://127.0.0.1:3773',
        environmentId: 'env-1',
        serverVersion: '0.1.13',
        orchestrationProtocolVersion: 2,
        capabilities: {},
      }),
    });

    await mgr.pairWithCode('bootstrap-code');
    expect(auth.pairWithCode).toHaveBeenCalledWith({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
      pairingCode: 'bootstrap-code',
    });
    expect(mgr.activeMode).toBe('rpc');

    await mgr.dispose();
    expect(rpcBackend.disconnect).toHaveBeenCalled();
    expect(cliBackend.disconnect).toHaveBeenCalled();
  });

  it('rejects a stale pairing completion without resetting the newer connection state', async () => {
    let resolveDiscover!: (value: {
      origin: string;
      environmentId: string;
      serverVersion: string;
      orchestrationProtocolVersion: number;
      capabilities: Record<string, unknown>;
    }) => void;
    const auth = {
      cancelPendingPairing: vi.fn(),
      pairWithCode: vi.fn(async () => ({
        token: 'pair-token',
        environmentId: 'env-1',
        origin: 'http://127.0.0.1:3773',
        issuedByCli: false,
      })),
    } as unknown as T3AuthManager;
    const discoverFn = vi.fn(() => new Promise<DiscoveredServer>(resolve => {
      resolveDiscover = resolve;
    }));
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as CliBackend;
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings(),
      auth,
      rpcBackend,
      cliBackend,
      discoverFn,
    });

    const pairing = mgr.pairWithCode('pair-code');
    await vi.waitFor(() => expect(discoverFn).toHaveBeenCalledTimes(1));

    await mgr.connect('E:\\NewVault');
    expect(mgr.activeMode).toBe('rpc');
    expect(mgr.store.getSnapshot().connectionPhase).toBe('connected-rpc');

    resolveDiscover({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
      serverVersion: '0.1.18',
      orchestrationProtocolVersion: 2,
      capabilities: {},
    });

    await expect(pairing).rejects.toBeInstanceOf(LifecycleSupersededError);
    expect(mgr.activeMode).toBe('rpc');
    expect(mgr.store.getSnapshot().connectionPhase).toBe('connected-rpc');
  });

  it('rejects pairWithCode in cli-only mode and reports fallback vs RPC accurately in auto mode (#19)', async () => {
    const store = new T3Store();
    const auth = {
      cancelPendingPairing: vi.fn(),
      pairWithCode: vi.fn(async () => ({ token: 'mem-tok', environmentId: 'env-1', origin: 'http://127.0.0.1:3773', issuedByCli: false })),
    } as unknown as T3AuthManager;
    let rpcUp = false;
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => {
        if (!rpcUp) throw new Error('RPC handshake failed');
        return { ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const };
      }),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as CliBackend;

    let pref: 'auto' | 'cli' = 'cli';
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings({ backendPreference: pref }),
      store,
      auth,
      rpcBackend,
      cliBackend,
      discoverFn: async () => ({
        origin: 'http://127.0.0.1:3773',
        environmentId: 'env-1',
        serverVersion: '0.1.13',
        orchestrationProtocolVersion: 2,
        capabilities: {},
      }),
    });

    await expect(mgr.pairWithCode('test-code-1')).rejects.toThrow('仅使用 CLI 模式');
    expect(auth.pairWithCode).not.toHaveBeenCalled();

    // Auto mode: token exchange succeeds, RPC unavailable -> stays on CLI fallback and reports cli mode
    pref = 'auto';
    const fallbackResult = await mgr.pairWithCode('test-code-2');
    expect(mgr.activeMode).toBe('cli');
    expect(fallbackResult).toEqual({ mode: 'cli', fallbackReason: 'RPC handshake failed' });

    // Auto mode: RPC succeeds -> switches to rpc mode
    rpcUp = true;
    const rpcResult = await mgr.pairWithCode('test-code-3');
    expect(mgr.activeMode).toBe('rpc');
    expect(rpcResult).toEqual({ mode: 'rpc' });
  });

  it('keeps remote https servers on RPC only and never falls back to the local CLI', async () => {
    const cliConnect = vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES }));
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => { throw new Error('getaddrinfo ENOTFOUND host.tailnet.ts.net'); }),
      disconnect: vi.fn(async () => undefined),
    } as unknown as RpcBackend;
    const cliBackend = {
      mode: 'cli',
      connect: cliConnect,
      disconnect: vi.fn(async () => undefined),
    } as unknown as CliBackend;
    const store = new T3Store();
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings({ serverUrl: 'https://host.tailnet.ts.net:8443' }),
      store,
      rpcBackend,
      cliBackend,
    });
    await expect(mgr.connect('E:\\Vault')).rejects.toThrow('ENOTFOUND');
    expect(cliConnect).not.toHaveBeenCalled();
    expect(store.getSnapshot().connectionPhase).toBe('disconnected');

    const cliOnlyStore = new T3Store();
    const cliOnly = new T3BackendManager({
      getSettings: () => makeSettings({ serverUrl: 'https://host.tailnet.ts.net:8443', backendPreference: 'cli' }),
      store: cliOnlyStore,
      rpcBackend,
      cliBackend,
    });
    await expect(cliOnly.connect('E:\\Vault')).rejects.toThrow('必须使用 RPC 模式');
    expect(cliConnect).not.toHaveBeenCalled();

    // A non-loopback plain-http (invalid) serverUrl must surface the error, not fall back to CLI.
    const badStore = new T3Store();
    const bad = new T3BackendManager({
      getSettings: () => makeSettings({ serverUrl: 'http://host.tailnet.ts.net:8443' }),
      store: badStore,
      rpcBackend,
      cliBackend,
    });
    await expect(bad.connect('E:\\Vault')).rejects.toThrow('ENOTFOUND');
    expect(cliConnect).not.toHaveBeenCalled();
  });

  it('keeps a remote workspace root out of local path logic and resolves local Vault instead', async () => {
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...CLI_BACKEND_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      getResolvedProjectWorkspaceRoot: vi.fn(() => '/home/ubuntu/repo'),
    } as unknown as RpcBackend;
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings({ serverUrl: 'https://host.tailnet.ts.net:8443' }),
      rpcBackend,
      cliBackend: { mode: 'cli', disconnect: vi.fn(async () => undefined) } as unknown as CliBackend,
    });
    await mgr.connect('E:\\Vault');
    expect(mgr.getResolvedWorkspaceRoot()).toBe('E:\\Vault');
  });

  it('accepts a pairing URL origin override without touching the local CLI', async () => {
    const auth = {
      cancelPendingPairing: vi.fn(),
      pairWithCode: vi.fn(async () => ({
        token: 'p-remote',
        environmentId: 'env-r',
        origin: 'https://host.tailnet.ts.net:8443',
        issuedByCli: false,
      })),
    } as unknown as T3AuthManager;
    const cliConnect = vi.fn();
    const cliBackend = { mode: 'cli', connect: cliConnect, disconnect: vi.fn(async () => undefined) } as unknown as CliBackend;
    const discoverFn = vi.fn(async () => ({
      origin: 'https://host.tailnet.ts.net:8443',
      environmentId: 'env-r',
      serverVersion: '0.1.18',
      orchestrationProtocolVersion: 2,
      capabilities: {},
    }));
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings({ backendPreference: 'cli', serverUrl: '' }),
      auth,
      rpcBackend: { mode: 'rpc', connect: vi.fn(), disconnect: vi.fn(async () => undefined) } as unknown as RpcBackend,
      cliBackend,
      discoverFn,
    });

    const result = await mgr.pairWithCode('remote-code-1', 'https://host.tailnet.ts.net:8443');
    expect(discoverFn).toHaveBeenCalledWith({ serverUrl: 'https://host.tailnet.ts.net:8443', cliPath: '/usr/bin/t3' });
    expect(auth.pairWithCode).toHaveBeenCalledWith({
      origin: 'https://host.tailnet.ts.net:8443',
      environmentId: 'env-r',
      pairingCode: 'remote-code-1',
    });
    expect(result).toEqual({ mode: 'rpc' });
    expect(cliConnect).not.toHaveBeenCalled();

    // A loopback pairing URL override also returns before connecting so the caller
    // can persist the new origin and run the normal check flow.
    const loopbackDiscover = vi.fn(async () => ({
      origin: 'http://127.0.0.1:3999',
      environmentId: 'env-l',
      serverVersion: '0.1.18',
      orchestrationProtocolVersion: 2,
      capabilities: {},
    }));
    const loopbackRpcConnect = vi.fn();
    const loopbackMgr = new T3BackendManager({
      getSettings: () => makeSettings({ backendPreference: 'auto', serverUrl: 'http://127.0.0.1:3773' }),
      auth,
      rpcBackend: { mode: 'rpc', connect: loopbackRpcConnect, disconnect: vi.fn(async () => undefined) } as unknown as RpcBackend,
      cliBackend,
      discoverFn: loopbackDiscover,
    });
    const loopbackResult = await loopbackMgr.pairWithCode('local-code', 'http://127.0.0.1:3999');
    expect(loopbackDiscover).toHaveBeenCalledWith({ serverUrl: 'http://127.0.0.1:3999', cliPath: '/usr/bin/t3' });
    expect(loopbackResult).toEqual({ mode: 'rpc' });
    expect(loopbackRpcConnect).not.toHaveBeenCalled();
  });
});
