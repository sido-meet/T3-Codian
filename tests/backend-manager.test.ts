import { describe, expect, it, vi } from 'vitest';
import { T3AuthManager } from '../src/t3/auth';
import { DISCONNECTED_RPC_CAPABILITIES, type BackendCapabilities } from '../src/t3/backend';
import { T3BackendManager, type BackendManagerSettings } from '../src/t3/backend-manager';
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
    ...overrides,
  };
}

function createRaceHarness(remote = false) {
  const origin = remote ? 'https://t3.example.test' : 'http://127.0.0.1:3773';
  const rpc = {
    mode: 'rpc',
    getConnectionIdentity: vi.fn<RpcBackend['getConnectionIdentity']>(() => ({ origin, environmentId: 'env', projectId: 'p' })),
    connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const })),
    disconnect: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    getProviders: vi.fn(async () => []),
    listThreads: vi.fn(async () => [{ threadId: 'current', title: 'Current', status: 'idle' }]),
    sendMessage: vi.fn<RpcBackend['sendMessage']>().mockResolvedValue({ threadId: 'th' }),
    manageThread: vi.fn<RpcBackend['manageThread']>().mockResolvedValue(undefined),
    inspectPendingWrite: vi.fn<RpcBackend['inspectPendingWrite']>(),
    getPendingThreadIdForCommand: vi.fn(() => 'th'),
  };
  const manager = new T3BackendManager({
    getSettings: () => makeSettings({ serverUrl: origin }),
    rpcBackend: rpc as unknown as RpcBackend,
    discoverFn: async () => ({
      origin, environmentId: 'env', serverVersion: '0.1.13', orchestrationProtocolVersion: 2, capabilities: {},
    }),
    auth: { cancelPendingPairing: vi.fn(), pairWithCode: vi.fn(async () => undefined) } as unknown as T3AuthManager,
  });
  return { manager, rpc, store: manager.store };
}

describe('T3BackendManager', () => {
  it.each([
    { dispatchMode: { type: 'start_immediately' }, deliveryIntent: 'auto' },
    { dispatchMode: { type: 'steer_active', targetRunId: 'run' } },
    { dispatchMode: { type: 'restart_active', targetRunId: 'run' } },
    { dispatchMode: { type: 'queue_after_active' }, explicitQueue: true },
  ] as const)('keeps delivery intent and run identity on uncertain retry for $dispatchMode.type', async delivery => {
    const { manager, rpc } = createRaceHarness();
    await manager.connect('/repo');
    const input = { projectId: 'p', threadId: 'th', commandId: 'cmd', messageId: 'm', text: 'follow up',
      expectedRunId: 'run', ...delivery };
    rpc.sendMessage.mockRejectedValueOnce(new UncertainWriteError('lost'));
    await expect(manager.sendMessage(input)).rejects.toThrow('lost');
    rpc.inspectPendingWrite.mockResolvedValueOnce('thread-only');
    await manager.retryPendingDispatch('cmd');
    expect(rpc.sendMessage).toHaveBeenLastCalledWith(expect.objectContaining(input));
    await manager.dispose();
  });

  it('never recreates a missing existing thread while retrying a follow-up', async () => {
    const { manager, rpc, store } = createRaceHarness();
    await manager.connect('/repo');
    rpc.sendMessage.mockRejectedValueOnce(new UncertainWriteError('lost'));
    await expect(manager.sendMessage({
      projectId: 'p', threadId: 'th', commandId: 'cmd', text: 'steer', expectedRunId: 'run',
    })).rejects.toThrow('lost');
    rpc.inspectPendingWrite.mockResolvedValueOnce('missing');
    await expect(manager.retryPendingDispatch('cmd')).rejects.toThrow('会话');
    expect(rpc.sendMessage).toHaveBeenCalledOnce();
    expect(store.getSnapshot().pendingDispatches.has('cmd')).toBe(false);
    await manager.dispose();
  });

  it('reuses the command identity only for the same uncertain thread action and run', async () => {
    const { manager, rpc } = createRaceHarness();
    await manager.connect('/repo');
    const thread = { projectId: 'p', threadId: 'th', status: 'idle', title: 'one', latestRunId: 'r1', pinned: false };
    rpc.manageThread.mockRejectedValueOnce(new UncertainWriteError('lost'));
    await expect(manager.manageThread(thread, { type: 'pin' })).rejects.toThrow('lost');
    await manager.manageThread({ ...thread }, { type: 'pin' });
    const command = rpc.manageThread.mock.calls[0][1];
    expect(rpc.manageThread.mock.calls[1][1]).toBe(command);
    rpc.manageThread.mockRejectedValueOnce(new UncertainWriteError('lost'));
    await expect(manager.manageThread(thread, { type: 'settle' })).rejects.toThrow('lost');
    await manager.manageThread({ ...thread, latestRunId: 'r2' }, { type: 'settle' });
    expect(rpc.manageThread.mock.calls[3][1]).not.toBe(rpc.manageThread.mock.calls[2][1]);
    await manager.dispose();
  });

  it('never publishes a connected state when initial hydration fails', async () => {
    const { manager, rpc, store } = createRaceHarness();
    const phases: string[] = [];
    store.subscribe(state => phases.push(state.connectionPhase));
    rpc.getProviders.mockRejectedValueOnce(new Error('config unavailable'));
    await expect(manager.connect('/repo')).rejects.toThrow('config unavailable');
    expect(phases).not.toContain('connected-rpc');
    expect(store.getSnapshot().connectionPhase).toBe('disconnected');
  });

  it('R2 retains a live approval received while startup is waiting for provider configuration', async () => {
    const { manager, rpc, store } = createRaceHarness();
    let finish!: () => void;
    rpc.getProviders.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve([]); }));
    const connecting = manager.connect('/repo');
    await vi.waitFor(() => expect(rpc.listThreads).toHaveBeenCalledOnce());
    const incoming = { threadId: 'current', title: '周会', status: 'waiting', pendingRequestCount: 1 };
    store.setThreads([incoming]);
    finish();
    await connecting;
    try {
      expect(store.getSnapshot().threads[0]).toBe(incoming);
    } finally {
      await manager.dispose();
    }
  });

  it('does not issue a thread refresh before the RPC connection is ready', async () => {
    const { manager, rpc, store } = createRaceHarness();
    let finishConnect!: () => void;
    rpc.connect.mockImplementationOnce(() => new Promise(resolve => {
      finishConnect = () => resolve({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const });
    }));
    const connecting = manager.connect('/repo');
    await vi.waitFor(() => expect(rpc.connect).toHaveBeenCalledTimes(1));
    expect(store.getSnapshot().connectionPhase).toBe('connecting');
    await expect(manager.refreshThreads()).resolves.toEqual([]);
    expect(rpc.listThreads).not.toHaveBeenCalled();
    finishConnect();
    await connecting;
    expect(rpc.listThreads).toHaveBeenCalledTimes(1);
    await expect(manager.refreshThreads()).resolves.toEqual([
      { threadId: 'current', title: 'Current', status: 'idle' },
    ]);
    expect(rpc.listThreads).toHaveBeenCalledTimes(2);
    await manager.dispose();
  });

  it.each(['before', 'during'])('blocks replay when RPC reconnects %s inspection', async when => {
    const { manager, rpc, store } = createRaceHarness();
    await manager.connect('/repo');
    rpc.sendMessage.mockRejectedValueOnce(new UncertainWriteError('lost acknowledgement'));
    const input = { projectId: 'p', threadId: 'th', commandId: 'cmd', messageId: 'msg', text: 'once' };
    await expect(manager.sendMessage(input)).rejects.toBeInstanceOf(UncertainWriteError);
    const pending = store.getSnapshot().pendingDispatches.get('cmd');
    if (when === 'before') store.setConnection('reconnecting');
    rpc.inspectPendingWrite.mockImplementationOnce(async () => {
      store.setConnection('reconnecting');
      return 'thread-only';
    });
    await expect(manager.retryPendingDispatch('cmd')).rejects.toThrow('未连接 T3 Code RPC');
    expect(rpc.inspectPendingWrite).toHaveBeenCalledTimes(when === 'before' ? 0 : 1);
    expect(store.getSnapshot().pendingDispatches.get('cmd')).toBe(pending);
    expect(rpc.sendMessage).toHaveBeenCalledOnce();
  });

  it('requires an explicit server check before reusing an uncertain command', async () => {
    const { manager, rpc, store } = createRaceHarness();
    await manager.connect('/repo');
    rpc.sendMessage.mockRejectedValueOnce(new UncertainWriteError('lost acknowledgement'));
    const input = { projectId: 'p', threadId: 'th', commandId: 'cmd', messageId: 'msg', text: 'once' };
    await expect(manager.sendMessage(input)).rejects.toBeInstanceOf(UncertainWriteError);
    const pending = store.getSnapshot().pendingDispatches.get('cmd');
    await expect(manager.sendMessage(input)).rejects.toThrow('待确认');
    expect(store.getSnapshot().pendingDispatches.get('cmd')).toBe(pending);
    expect(rpc.sendMessage).toHaveBeenCalledOnce();
  });

  it('refuses to inspect or replay an uncertain RPC write after the service identity changes', async () => {
    let identity = { origin: 'https://service-a.example.test', environmentId: 'env-a', projectId: 'project-a' };
    const inspect = vi.fn<RpcBackend['inspectPendingWrite']>().mockResolvedValue('missing');
    const send = vi.fn<RpcBackend['sendMessage']>().mockRejectedValueOnce(new UncertainWriteError('lost acknowledgement'));
    const rpc = {
      mode: 'rpc' as const,
      connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      sendMessage: send,
      inspectPendingWrite: inspect,
      getConnectionIdentity: vi.fn(() => identity),
      getPendingThreadIdForCommand: vi.fn(() => undefined),
    };
    const manager = new T3BackendManager({
      getSettings: () => makeSettings({ serverUrl: identity.origin }),
      rpcBackend: rpc as unknown as RpcBackend,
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
      const { manager, rpc, store } = createRaceHarness(operation.startsWith('remote'));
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
    const rpcCaps: BackendCapabilities = { ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc', supportsLiveCatalog: true, supportsStreaming: true };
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


    const mgr = new T3BackendManager({
      getSettings: () => makeSettings(),
      store,
      rpcBackend,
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
    const rpcCaps: BackendCapabilities = { ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' };
    let resolveConnect!: (caps: BackendCapabilities) => void;
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(() => new Promise<BackendCapabilities>(resolve => { resolveConnect = resolve; })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      getResolvedProjectWorkspaceRoot: vi.fn(() => 'E:\\DisposedVault'),
    } as unknown as RpcBackend;

    const mgr = new T3BackendManager({ getSettings: () => makeSettings(), store, rpcBackend });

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
      connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      sendMessage: vi.fn(() => new Promise<{ threadId: string }>(resolve => { sendResolvers.push(resolve); })),
      getResolvedProjectWorkspaceRoot: vi.fn(() => 'E:\\Vault'),
    } as unknown as RpcBackend;

    const mgr = new T3BackendManager({ getSettings: () => makeSettings(), store, rpcBackend });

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
      connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => {
        providerCalls += 1;
        if (providerCalls === 2) return new Promise<[]>(resolve => { resolveRefresh = resolve; });
        return [];
      }),
      listThreads: vi.fn(async () => []),
    } as unknown as RpcBackend;

    const mgr = new T3BackendManager({ getSettings: () => makeSettings(), rpcBackend });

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
      connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const, supportsOlderSettled: true })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      loadOlderThreads: vi.fn(() => new Promise(resolve => { resolvePage = resolve; })),
    } as unknown as RpcBackend;

    const mgr = new T3BackendManager({ getSettings: () => makeSettings(), rpcBackend });

    await mgr.connect('E:\\Vault');
    const loading = mgr.loadOlderThreads({ before: '2026-12-01T00:00:00Z' });
    await vi.waitFor(() => expect(resolvePage).toBeDefined());
    await mgr.connect('E:\\Vault-2');
    resolvePage({ snapshotSequence: 1, threads: [], counts: [] });

    await expect(loading).rejects.toBeInstanceOf(LifecycleSupersededError);
  });

  it('does not replay an uncertain write after the same command is replaced', async () => {
    let resolveInspect!: (status: 'committed' | 'thread-only' | 'missing' | 'unknown') => void;
    let sendCalls = 0;
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const })),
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

    const mgr = new T3BackendManager({ getSettings: () => makeSettings(), rpcBackend });

    await mgr.connect('E:\\Vault');
    await expect(mgr.sendMessage({ projectId: 'proj-1', commandId: 'cmd-1', messageId: 'msg-old', text: 'old' })).rejects.toBeInstanceOf(UncertainWriteError);
    const retry = mgr.retryPendingDispatch('cmd-1');
    await vi.waitFor(() => expect(rpcBackend.inspectPendingWrite).toHaveBeenCalledTimes(1));
    const replacement = { ...mgr.store.getSnapshot().pendingDispatches.get('cmd-1')!, messageId: 'msg-new', text: 'new' };
    mgr.store.upsertPendingDispatch(replacement);
    resolveInspect('committed');

    await expect(retry).rejects.toBeInstanceOf(LifecycleSupersededError);
    expect(mgr.store.getSnapshot().pendingDispatches.get('cmd-1')).toBe(replacement);
  });

  it('keeps the bridge disconnected when RPC discovery or connection fails', async () => {
    const store = new T3Store();
    const rpcCaps: BackendCapabilities = { ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc', supportsLiveCatalog: true, supportsStreaming: true, supportsStop: true };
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

    const mgr = new T3BackendManager({
      getSettings: () => makeSettings(),
      store,
      rpcBackend,
    });

    await mgr.connect('E:\\Vault');
    expect(mgr.activeMode).toBe('rpc');
    expect(mgr.getResolvedWorkspaceRoot()).toBe('E:\\ResolvedRepo');
    expect(store.getSnapshot().connectionPhase).toBe('connected-rpc');
    expect(store.getSnapshot().threads[0].threadId).toBe('t-rpc');

    // RPC failure must not change the backend or invent a second chat protocol.
    rpcShouldFail = true;
    await expect(mgr.retryRpc()).rejects.toThrow('Bearer [REDACTED]');
    expect(rpcBackend.disconnect).toHaveBeenCalled();
    expect(mgr.activeMode).toBe('rpc');
    expect(store.getSnapshot().connectionPhase).toBe('disconnected');
    expect(store.getSnapshot().connectionError).toContain('Bearer [REDACTED]');
    expect(store.getSnapshot().connectionError).not.toContain('secret-abc');
    expect(store.getSnapshot().threads).toEqual([]);
    expect(mgr.getResolvedWorkspaceRoot()).toBe('E:\\Vault');
  });

  it('forwards thread tags through the RPC bridge and rejects unsupported RPC capabilities', async () => {
    const setThreadTag = vi.fn(async () => undefined);
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      setThreadTag,
    } as unknown as RpcBackend;
    const mgr = new T3BackendManager({ getSettings: () => makeSettings(), store: new T3Store(), rpcBackend });
    await mgr.connect('E:\\Vault');
    await mgr.setThreadTag('th-1', 'dca', true);
    expect(setThreadTag).toHaveBeenCalledWith('th-1', expect.any(String), 'dca', true);

    const unsupported = { ...rpcBackend, setThreadTag: undefined } as unknown as RpcBackend;
    const mgrUnsupported = new T3BackendManager({ getSettings: () => makeSettings(), store: new T3Store(), rpcBackend: unsupported });
    await mgrUnsupported.connect('E:\\Vault');
    await expect(mgrUnsupported.setThreadTag('th-1', 'dca', true)).rejects.toThrow('不支持同步 T3 会话标签');
  });

  it('keeps uncertain RPC writes pending and retries only through RPC with the same identifiers', async () => {
    const store = new T3Store();
    let shouldDrop = true;
    let serverAlreadyHasMessage = false;
    let idSeq = 0;
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const })),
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
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings(), store, rpcBackend, randomId: () => `id-${++idSeq}`,
    });
    await mgr.connect('E:\\Vault');
    await expect(mgr.sendMessage({ projectId: '', text: 'Do not duplicate', runtimeMode: 'approval-required' }))
      .rejects.toBeInstanceOf(UncertainWriteError);
    expect(store.getSnapshot().pendingDispatches.get('id-1')).toMatchObject({
      commandId: 'id-1', messageId: 'id-2', threadId: 'th-created', projectId: 'proj-1', status: 'uncertain',
    });

    (rpcBackend.connect as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('offline'));
    await expect(mgr.connect('E:\\Vault')).rejects.toThrow('offline');
    await expect(mgr.retryPendingDispatch('id-1')).rejects.toThrow('未连接 T3 Code RPC');

    const mgr2 = new T3BackendManager({
      getSettings: () => makeSettings(), store, rpcBackend, randomId: () => `id-${++idSeq}`,
    });
    await mgr2.connect('E:\\Vault');
    serverAlreadyHasMessage = true;
    const deduped = await mgr2.retryPendingDispatch('id-1');
    expect(deduped).toEqual({ threadId: 'th-created', deduplicated: true });
    shouldDrop = false;
    await mgr2.dispose();
  });

  it('recreates a missing thread through the RPC bridge without a CLI replay path', async () => {
    const store = new T3Store();
    let idSeq = 0;
    const rpcSend = vi.fn(async (input: { threadId?: string }) => ({ threadId: input.threadId ?? 'th-recreated' }));
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      openThread: vi.fn(async () => ({ unsubscribe: () => undefined })),
      sendMessage: rpcSend,
      inspectPendingWrite: vi.fn(async () => 'missing' as const),
      getPendingThreadIdForCommand: vi.fn(() => 'th-lost'),
      getConnectionIdentity: () => ({ origin: 'http://127.0.0.1:3773', environmentId: 'env', projectId: 'proj-1' }),
    } as unknown as RpcBackend;
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings(), store, rpcBackend, randomId: () => `m-${++idSeq}`,
    });
    await mgr.connect('E:\\RealVault');
    rpcSend.mockRejectedValueOnce(new UncertainWriteError('dropped during thread.create'));
    await expect(mgr.sendMessage({ projectId: '', runtimeMode: 'approval-required', title: 'Safe title', text: 'context and prompt' }))
      .rejects.toBeInstanceOf(UncertainWriteError);
    const recreated = await mgr.retryPendingDispatch('m-1');
    expect(recreated).toEqual({ threadId: 'th-recreated', deduplicated: false });
    expect(rpcSend).toHaveBeenLastCalledWith(expect.objectContaining({
      commandId: 'm-1', messageId: 'm-2', projectId: 'proj-1', threadId: undefined, runtimeMode: 'approval-required',
      title: 'Safe title', text: 'context and prompt',
    }));
  });

  it('pairs through memory-only auth and disposes only the RPC backend', async () => {
    const auth = {
      cancelPendingPairing: vi.fn(),
      pairWithCode: vi.fn(async () => ({ token: 'p-1', environmentId: 'env-1', origin: 'http://127.0.0.1:3773', issuedByCli: false })),
    } as unknown as T3AuthManager;
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as RpcBackend;
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings(), auth, rpcBackend,
      discoverFn: async () => ({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', serverVersion: '0.1.13', orchestrationProtocolVersion: 2, capabilities: {} }),
    });
    await mgr.pairWithCode('bootstrap-code');
    expect(auth.pairWithCode).toHaveBeenCalledWith({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', pairingCode: 'bootstrap-code' });
    expect(mgr.activeMode).toBe('rpc');
    await mgr.dispose();
    expect(rpcBackend.disconnect).toHaveBeenCalled();
  });

  it('keeps remote servers on RPC and reports connection failures without CLI fallback', async () => {
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => { throw new Error('getaddrinfo ENOTFOUND host.tailnet.ts.net'); }),
      disconnect: vi.fn(async () => undefined),
    } as unknown as RpcBackend;
    const store = new T3Store();
    const mgr = new T3BackendManager({ getSettings: () => makeSettings({ serverUrl: 'https://host.tailnet.ts.net:8443' }), store, rpcBackend });
    await expect(mgr.connect('E:\\Vault')).rejects.toThrow('ENOTFOUND');
    expect(rpcBackend.connect).toHaveBeenCalled();
    expect(store.getSnapshot().connectionPhase).toBe('disconnected');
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
      connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
    } as unknown as RpcBackend;

    const mgr = new T3BackendManager({
      getSettings: () => makeSettings(),
      auth,
      rpcBackend,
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

  it('keeps a remote workspace root out of local path logic and resolves local Vault instead', async () => {
    const rpcBackend = {
      mode: 'rpc',
      connect: vi.fn(async () => ({ ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' as const })),
      disconnect: vi.fn(async () => undefined),
      getProviders: vi.fn(async () => []),
      listThreads: vi.fn(async () => []),
      getResolvedProjectWorkspaceRoot: vi.fn(() => '/home/ubuntu/repo'),
    } as unknown as RpcBackend;
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings({ serverUrl: 'https://host.tailnet.ts.net:8443' }),
      rpcBackend,
    });
    await mgr.connect('E:\\Vault');
    expect(mgr.getResolvedWorkspaceRoot()).toBe('E:\\Vault');
  });

  it('exchanges a pairing URL without connecting to the previous origin', async () => {
    const auth = {
      cancelPendingPairing: vi.fn(),
      pairWithCode: vi.fn(async () => ({
        token: 'p-remote',
        environmentId: 'env-r',
        origin: 'https://host.tailnet.ts.net:8443',
        issuedByCli: false,
      })),
    } as unknown as T3AuthManager;
    const rpcConnect = vi.fn();

    const discoverFn = vi.fn(async () => ({
      origin: 'https://host.tailnet.ts.net:8443',
      environmentId: 'env-r',
      serverVersion: '0.1.18',
      orchestrationProtocolVersion: 2,
      capabilities: {},
    }));
    const mgr = new T3BackendManager({
      getSettings: () => makeSettings({ serverUrl: '' }),
      auth,
      rpcBackend: { mode: 'rpc', connect: rpcConnect, disconnect: vi.fn(async () => undefined) } as unknown as RpcBackend,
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
    expect(rpcConnect).not.toHaveBeenCalled();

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
      getSettings: () => makeSettings({ serverUrl: 'http://127.0.0.1:3773' }),
      auth,
      rpcBackend: { mode: 'rpc', connect: loopbackRpcConnect, disconnect: vi.fn(async () => undefined) } as unknown as RpcBackend,
      discoverFn: loopbackDiscover,
    });
    const loopbackResult = await loopbackMgr.pairWithCode('local-code', 'http://127.0.0.1:3999');
    expect(loopbackDiscover).toHaveBeenCalledWith({ serverUrl: 'http://127.0.0.1:3999', cliPath: '/usr/bin/t3' });
    expect(loopbackResult).toEqual({ mode: 'rpc' });
    expect(loopbackRpcConnect).not.toHaveBeenCalled();
  });
});
