import { describe, expect, it, vi } from 'vitest';
import { T3AuthManager } from '../src/t3/auth';
import { T3BackendManager } from '../src/t3/backend-manager';
import { RpcBackend, UncertainWriteError, type RpcBackendOptions, type RpcSocketLike } from '../src/t3/rpc-backend';
import { T3Store } from '../src/t3/store';
import { LifecycleSupersededError } from '../src/t3/lifecycle';

class MockRpcSocket extends EventTarget implements RpcSocketLike {
  sent: Array<Record<string, unknown>> = [];
  closed = false;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.dispatchEvent(new Event('close'));
  }

  open(): void {
    queueMicrotask(() => this.dispatchEvent(new Event('open')));
  }

  receive(frame: unknown): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) }));
  }

  shell(...values: unknown[]): void {
    const request = this.sent.find(frame => frame.tag === 'orchestration.subscribeShell');
    if (!request) throw new Error('Missing shell subscription');
    this.receive({ _tag: 'Chunk', requestId: request.id, values });
  }

  thread(...values: unknown[]): void {
    const request = [...this.sent].reverse().find(frame => frame.tag === 'orchestration.subscribeThread');
    if (!request) throw new Error('Missing thread subscription');
    this.receive({ _tag: 'Chunk', requestId: request.id, values });
  }
}

function createHarness(options: {
  serverCapabilities?: Record<string, unknown>;
  socketResponder?: (socket: MockRpcSocket, req: Record<string, unknown>, connIndex: number) => void;
  boundedOverride?: () => Record<string, unknown>;
  onTicketAttempt?: (url: string, count: number) => Response | null;
  shellHttp?: (url: string, call: number) => Record<string, unknown> | null | Promise<Record<string, unknown>>;
  realpathFn?: (path: string) => Promise<string>;
  discoverFn?: RpcBackendOptions['discoverFn'];
  origin?: string;
  serverUrl?: string;
  onBounded?: () => Promise<Response>;
  onPair?: () => Promise<Response>;
  onReconnectExhausted?: RpcBackendOptions['onReconnectExhausted'];
} = {}) {
  const sockets: MockRpcSocket[] = [];
  const store = new T3Store();
  const origin = options.origin ?? 'http://127.0.0.1:3773';
  let ticketCount = 0;
  let httpShellCalls = 0;

  const fetcher = vi.fn<typeof fetch>(async input => {
    const url = String(input);
    if (url.endsWith('/oauth/token')) {
      if (options.onPair) return options.onPair();
      return new Response(JSON.stringify({ token_type: 'Bearer', access_token: 'tok-remote', expires_in: 3600 }), { status: 200 });
    }
    if (url.endsWith('/api/auth/session')) {
      return new Response(JSON.stringify({ authenticated: true, scopes: ['orchestration:read', 'orchestration:operate'] }), { status: 200 });
    }
    if (url.includes('/api/auth/websocket-ticket')) {
      ticketCount++;
      const custom = options.onTicketAttempt?.(url, ticketCount);
      if (custom) return custom;
      return new Response(JSON.stringify({ ticket: `wst-${ticketCount}` }), { status: 200 });
    }
    if (url.includes('/api/orchestration/shell')) {
      httpShellCalls++;
      const customShell = await options.shellHttp?.(url, httpShellCalls);
      if (customShell) return new Response(JSON.stringify(customShell), { status: 200 });
      if (url.includes('resumeFrom=')) {
        return new Response(JSON.stringify({ resumable: true }), { status: 200 });
      }
      return new Response(JSON.stringify({
        snapshotSequence: 100,
        projects: [{ id: 'proj-1', title: 'VaultRepo', workspaceRoot: 'E:\\Repo' }],
        threads: [{ id: 'th-1', title: 'First Thread', projectId: 'proj-1', status: 'idle', runtimeMode: 'approval-required' }],
      }), { status: 200 });
    }
    if (url.includes('/bounded')) {
      if (options.onBounded) return options.onBounded();
      const payload = options.boundedOverride?.() ?? {
        snapshotSequence: 150,
        projection: {
          thread: { id: 'th-1', title: 'First Thread', status: 'idle', runtimeMode: 'approval-required' },
          messages: [{ id: 'msg-1', role: 'user', text: 'hello', streaming: false }],
          turnItems: [],
          runtimeRequests: [],
          runs: [],
        },
      };
      return new Response(JSON.stringify(payload), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  });

  const runCli = vi.fn(async (_exe: string, args: string[]) => {
    if (args.includes('issue')) return JSON.stringify({ token: 'tok-live-1', sessionId: 'sess-1' });
    return '';
  });
  const auth = new T3AuthManager({ platform: 'linux', runCli, fetcher });
  let ids = 0;
  const backend = new RpcBackend({
    getSettings: () => ({ cliPath: '/usr/bin/t3', provider: 'codex', model: 'gpt-5', modelPresets: '', serverUrl: options.serverUrl ?? 'http://127.0.0.1:3773' }),
    auth,
    store,
    fetcher,
    discoverFn: options.discoverFn ?? (async () => ({
      origin,
      environmentId: 'env-1',
      serverVersion: '0.1.13',
      orchestrationProtocolVersion: 2,
      capabilities: options.serverCapabilities ?? { threadStop: true, modelCatalogRefresh: true },
    })),
    discoverCliFn: () => '/usr/bin/t3',
    resolveT3HomeFn: () => '/home/user/.t3',
    realpathFn: options.realpathFn ?? (async p => p),
    createWebSocket: () => {
      const connIndex = sockets.length;
      const socket = new MockRpcSocket();
      const origSend = socket.send.bind(socket);
      socket.send = (raw: string) => {
        origSend(raw);
        const frame = JSON.parse(raw) as Record<string, unknown>;
        if (frame._tag !== 'Request') return;
        if (options.socketResponder) {
          options.socketResponder(socket, frame, connIndex);
          return;
        }
        queueMicrotask(() => {
          if (frame.tag === 'server.getConfig') {
            socket.receive({
              _tag: 'Exit',
              requestId: frame.id,
              exit: {
                _tag: 'Success',
                value: {
                  providers: [{
                    instanceId: 'codex',
                    displayName: 'Codex',
                    enabled: true,
                    installed: true,
                    status: 'ready',
                    models: [{ slug: 'gpt-5', name: 'GPT 5', isDefault: true }],
                    usageLimits: { unavailable: { reason: 'unsupported' }, windows: [] },
                  }],
                },
              },
            });
          } else if (frame.tag === 'server.refreshProviders') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: {} } });
          } else if (frame.tag === 'orchestration.dispatchCommand') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { sequence: 101 } } });
          }
        });
      };
      sockets.push(socket);
      socket.open();
      return socket;
    },
    randomId: () => `uuid-${++ids}`,
    randomFn: () => 0.5,
    onReconnectExhausted: options.onReconnectExhausted,
  });

  return { backend, store, sockets, fetcher, runCli, auth, getHttpShellCalls: () => httpShellCalls };
}

describe('RpcBackend', () => {
  it('preserves the discovered T3 runtime version in the connection identity', async () => {
    const { backend } = createHarness();

    await backend.connect('/repo', '');

    expect(backend.getConnectionIdentity()).toMatchObject({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
      serverVersion: '0.1.13',
    });
    await backend.disconnect();
  });

  it('retains a created thread identity across a transient disconnect and reuses it on retry', async () => {
    let dispatchCount = 0;
    const { backend, sockets } = createHarness({
      socketResponder: (socket, frame) => {
        const respond = (value: unknown) => socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value } });
        if (frame.tag === 'server.getConfig') respond({ providers: [] });
        if (frame.tag !== 'orchestration.dispatchCommand') return;
        const payload = frame.payload as { type?: string };
        if (payload.type === 'thread.create') {
          respond({ sequence: 1 });
          return;
        }
        dispatchCount++;
        if (dispatchCount === 1) socket.close();
        else respond({ sequence: 2 });
      },
    });
    await backend.connect('E:\\Repo', 'proj-1');
    await expect(backend.sendMessage({
      projectId: 'proj-1', commandId: 'cmd-retry', messageId: 'msg-retry', text: 'retry once',
    })).rejects.toBeInstanceOf(UncertainWriteError);
    const firstThread = backend.getPendingThreadIdForCommand('cmd-retry');
    expect(firstThread).toBeTruthy();

    await backend.disconnect();
    await backend.connect('E:\\Repo', 'proj-1');
    await backend.sendMessage({
      projectId: 'proj-1', commandId: 'cmd-retry', messageId: 'msg-retry', text: 'retry once',
    });

    const commands = sockets.flatMap(socket => socket.sent)
      .filter(frame => frame.tag === 'orchestration.dispatchCommand')
      .map(frame => frame.payload as { type?: string; threadId?: string });
    expect(commands.filter(command => command.type === 'thread.create')).toHaveLength(1);
    expect(commands.filter(command => command.type === 'message.dispatch').at(-1)?.threadId).toBe(firstThread);
    await backend.disconnect();
  });

  it.each(['direct', 'after disconnect'])('does not carry old thread subscriptions or details into an explicit replacement connection (%s)', async replacement => {
    let environment = 0;
    const { backend, sockets, store } = createHarness({
      discoverFn: async () => ({
        origin: 'http://127.0.0.1:3773', environmentId: String(++environment),
        serverVersion: '0.1.13', orchestrationProtocolVersion: 2, capabilities: {},
      }),
    });
    const listener = vi.fn();
    const publish = (socket: MockRpcSocket, title: string) => {
      const request = socket.sent.find(frame => frame.tag === 'orchestration.subscribeThread')!;
      socket.receive({
        _tag: 'Chunk', requestId: request.id, values: [{
          kind: 'snapshot', snapshotSequence: 100, projection: { thread: { id: 'shared', title }, messages: [] },
        }],
      });
    };
    await backend.connect('/repo', 'proj-1');
    const previous = await backend.openThread('shared', listener);
    publish(sockets[0], 'Previous');
    expect(store.getSnapshot().activeThreadDetails.get('shared')?.thread.title).toBe('Previous');
    listener.mockClear();
    if (replacement === 'after disconnect') await backend.disconnect();
    await backend.connect('/repo', 'proj-1');
    expect(backend.getConnectionIdentity()?.environmentId).toBe('2');
    expect(sockets[1].sent.some(frame => frame.tag === 'orchestration.subscribeThread')).toBe(false);
    expect(store.getSnapshot().activeThreadDetails.has('shared')).toBe(false);
    await backend.openThread('shared', listener);
    expect(listener).not.toHaveBeenCalled();
    previous.unsubscribe();
    publish(sockets[1], 'Current');
    expect(listener).toHaveBeenCalledOnce();
    expect(store.getSnapshot().activeThreadDetails.get('shared')?.thread.title).toBe('Current');
    await backend.disconnect();
  });

  it('resumes automatic reconnect after an overlapping pairing fails', async () => {
    let fail!: () => void;
    const { backend, sockets, store, auth, runCli } = createHarness({
      onPair: () => new Promise(resolve => { fail = () => resolve(new Response(null, { status: 403 })); }),
    });
    await backend.connect('/vault', 'proj-1');
    const session = auth.getCachedSession()!;
    vi.useFakeTimers();
    try {
      const pairing = auth.pairWithCode({ origin: session.origin, environmentId: session.environmentId, pairingCode: 'old' });
      sockets[0].close();
      await vi.advanceTimersByTimeAsync(1000);
      expect(store.getSnapshot().connectionPhase).toBe('reconnecting');
      expect(sockets).toHaveLength(1);
      fail();
      await expect(pairing).rejects.toThrow('403');
      await vi.advanceTimersByTimeAsync(2000);
      expect(store.getSnapshot().connectionPhase).toBe('connected-rpc');
      expect(sockets).toHaveLength(2);
      expect(auth.getCachedSession()).toBe(session);
      expect(runCli).toHaveBeenCalledOnce();
    } finally {
      await backend.disconnect();
      vi.useRealTimers();
    }
  });

  it('lets a newer explicit connection supersede a pending pairing without losing the current session', async () => {
    let finish!: () => void;
    const { backend, sockets, store, auth, runCli } = createHarness({
      onPair: () => new Promise(resolve => {
        finish = () => resolve(Response.json({ token_type: 'Bearer', access_token: 'late' }));
      }),
    });
    const manager = new T3BackendManager({
      getSettings: () => ({ cliPath: '/usr/bin/t3', provider: 'codex', model: 'gpt-5', modelPresets: '' }),
      rpcBackend: backend, auth, store,
      discoverFn: async () => ({
        origin: 'http://127.0.0.1:3773', environmentId: 'env-1',
        serverVersion: '0.1.13', orchestrationProtocolVersion: 2, capabilities: {},
      }),
    });
    await manager.connect('E:\\Repo');
    const original = auth.getCachedSession();
    const pairing = manager.pairWithCode('old');
    await vi.waitFor(() => expect(finish).toBeDefined());
    await manager.retryRpc();
    finish();
    await expect(pairing).rejects.toBeInstanceOf(LifecycleSupersededError);
    expect(manager.activeMode).toBe('rpc');
    expect(sockets).toHaveLength(2);
    expect(auth.getCachedSession()).toBe(original);
    expect(runCli).toHaveBeenCalledOnce();
    await manager.dispose();
  });

  it('does not attach duplicate shell subscriptions when an older reconnect attempt finishes late', async () => {
    let releaseFirstShell!: () => void;
    let shellCalls = 0;
    const { backend, sockets } = createHarness({
      shellHttp: (_url, call) => {
        shellCalls = call;
        if (call === 2) return new Promise<Record<string, unknown>>(resolve => {
          releaseFirstShell = () => resolve({ resumable: true });
        });
        return null;
      },
    });
    await backend.connect('E:\\Repo', 'proj-1');
    const first = (backend as unknown as { attemptReconnect: (attempt: number) => Promise<void> }).attemptReconnect(0);
    await vi.waitFor(() => expect(shellCalls).toBe(2));
    const second = (backend as unknown as { attemptReconnect: (attempt: number) => Promise<void> }).attemptReconnect(0);
    await vi.waitFor(() => expect(sockets).toHaveLength(3));
    await second;
    releaseFirstShell();
    await first;

    const latest = sockets[2];
    expect(latest.sent.filter(frame => frame.tag === 'orchestration.subscribeShell')).toHaveLength(1);
    await backend.disconnect();
  });

  it.each([
    ['updated', 11], ['removed', 11], ['updated', 10], ['removed', 10],
  ] as const)('preserves thread.%s at sequence %i when loading page 10', async (kind, sequence) => {
    let shellRequestId = '';
    const { backend, store } = createHarness({
      serverCapabilities: { shellOlderSettled: true },
      shellHttp: () => ({
        snapshotSequence: 5,
        projects: [{ id: 'p', title: 'Vault', workspaceRoot: 'E:\\Repo' }],
        threads: [],
        olderSettled: { before: '2026-12-12T00:00:00Z', asOfSequence: 5, counts: [{ projectId: 'p', count: 1 }] },
      }),
      socketResponder: (socket, frame) => {
        const respond = (value: unknown) => socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value } });
        if (frame.tag === 'server.getConfig') respond({ providers: [] });
        if (frame.tag === 'orchestration.subscribeShell') {
          shellRequestId = String(frame.id);
          return;
        }
        if (frame.tag !== 'orchestration.getOlderSettledThreads') return;
        const payload = frame.payload as { limit: number };
        if (payload.limit > 0) {
          respond({ snapshotSequence: 10, threads: [{ id: 'older', projectId: 'p', title: 'Older page', status: 'completed', settledAt: '2026-12-01T00:00:00Z' }], counts: [] });
          return;
        }
        socket.receive({ _tag: 'Chunk', requestId: shellRequestId, values: [{
          kind: kind === 'updated' ? 'thread.updated' : 'thread.removed',
          sequence,
          ...(kind === 'updated'
            ? { thread: { id: 'older', projectId: 'p', title: 'Realtime title', status: 'completed', settledAt: '2026-12-01T00:00:00Z' } }
            : { threadId: 'older' }),
        }] });
        respond({ snapshotSequence: 11, threads: [], counts: [{ projectId: 'p', count: 0 }] });
      },
    });
    await backend.connect('E:\\Repo', 'p');
    expect(shellRequestId).toBeTruthy();
    await backend.loadOlderThreads({ before: '2026-12-12T00:00:00Z', limit: 1 });
    const older = store.getSnapshot().threads.find(thread => thread.threadId === 'older');
    if (kind === 'updated') expect(older?.title).toBe('Realtime title');
    else expect(older).toBeUndefined();
    await backend.disconnect();
  });

  it.each([110, 120])('prevents merged snapshot %i from overwriting live threads or resurrecting tombstones', async sequence => {
    const { backend, store, sockets } = createHarness();
    await backend.connect('E:\\Repo', 'proj-1');
    sockets[0].shell(
      { kind: 'thread.updated', sequence: 120, thread: { id: 'live', projectId: 'proj-1', title: 'Live' } },
      { kind: 'thread.removed', sequence: 120, threadId: 'gone' },
      {
        kind: 'snapshot',
        resolvedRepositoryIdentityRoots: ['E:\\Repo'],
        snapshot: {
          snapshotSequence: sequence,
          projects: [],
          threads: [
            { id: 'live', projectId: 'proj-1', title: 'Stale' },
            { id: 'gone', projectId: 'proj-1', title: 'Resurrected' },
            { id: 'other', projectId: 'proj-1', title: 'Additional' },
          ],
        },
      },
    );
    await vi.waitFor(() => expect(store.getSnapshot().threads.some(t => t.threadId === 'other')).toBe(true));
    expect(store.getSnapshot().threads.find(t => t.threadId === 'live')?.title).toBe('Live');
    expect(store.getSnapshot().threads.some(t => t.threadId === 'gone')).toBe(false);
    sockets[0].shell({ kind: 'thread.updated', sequence: 121, thread: { id: 'gone', projectId: 'proj-1', title: 'Restored' } });
    expect(store.getSnapshot().threads.find(t => t.threadId === 'gone')?.title).toBe('Restored');
    await backend.disconnect();
  });

  it.each(['snapshot', 'project.updated'])('keeps a newer project root when a stale %s arrives', async kind => {
    const { backend, sockets } = createHarness();
    await backend.connect('/repo', 'proj-1');
    const project = { id: 'proj-1', workspaceRoot: '/stale' };
    sockets[0].shell({ kind: 'project.updated', sequence: 120, project: { ...project, workspaceRoot: '/live' } });
    await vi.waitFor(() => expect(backend.getResolvedProjectWorkspaceRoot()).toBe('/live'));
    sockets[0].shell(kind === 'snapshot'
      ? { kind, resolvedRepositoryIdentityRoots: ['/stale'], snapshot: { snapshotSequence: 110, projects: [project], threads: [] } }
      : { kind, sequence: 110, project });
    await flushMicrotasks();
    expect(backend.getResolvedProjectWorkspaceRoot()).toBe('/live');
    await backend.disconnect();
  });

  it.each([105, 112])('does not replace live state with a delayed full HTTP shell refresh at %i', async snapshotSequence => {
    let finish!: () => void;
    const { backend, sockets, store } = createHarness({
      shellHttp: (_url, call) => call === 1 ? null : new Promise(resolve => {
        finish = () => resolve({
          snapshotSequence, projects: [{ id: 'proj-1', workspaceRoot: '/old' }],
          threads: [{ id: 'th-1', projectId: 'proj-1', title: 'Old' }],
        });
      }),
    });
    await backend.connect('/repo', 'proj-1');
    sockets[0].shell({ kind: 'snapshot-required' });
    await vi.waitFor(() => expect(finish).toBeDefined());
    sockets[0].shell(
      { kind: 'project.updated', sequence: 112, project: { id: 'proj-1', workspaceRoot: '/live' } },
      { kind: 'thread.removed', sequence: 112, threadId: 'th-1' },
      { kind: 'thread.updated', sequence: 112, thread: { id: 'new', projectId: 'proj-1', title: 'Live' } },
    );
    finish();
    await flushMicrotasks();
    expect(backend.getResolvedProjectWorkspaceRoot()).toBe('/live');
    expect(store.getSnapshot().threads.map(t => t.threadId)).toEqual(['new']);
    await backend.disconnect();
  });

  it('replaces an equal-sequence full snapshot and removes omitted threads from the store and list', async () => {
    const projects = [{ id: 'p', workspaceRoot: '/repo' }];
    const { backend, store, sockets } = createHarness({
      shellHttp: () => ({
        snapshotSequence: 100, projects,
        threads: ['a', 'b'].map(id => ({ id, projectId: 'p', title: 'Original' })),
      }),
    });
    await backend.connect('/repo', 'p');
    expect(store.getSnapshot().threads.map(t => t.threadId)).toEqual(['a', 'b']);
    sockets[0].shell({
      kind: 'snapshot',
      snapshot: { snapshotSequence: 100, projects, threads: [{ id: 'a', projectId: 'p', title: 'Revised' }] },
    });
    expect(store.getSnapshot().threads.map(t => [t.threadId, t.title])).toEqual([['a', 'Revised']]);
    expect(await backend.listThreads('p')).toEqual(store.getSnapshot().threads);
    await backend.disconnect();
  });

  it.each(['omitted', 'moved'])('reassigns the Vault when an equal-sequence full snapshot leaves the old project %s', async change => {
    const { backend, sockets } = createHarness({
      shellHttp: () => ({
        snapshotSequence: 100, projects: [{ id: 'p', workspaceRoot: '/repo' }], threads: [],
      }),
    });
    await backend.connect('/repo', '');
    expect(backend.getConnectionIdentity()?.projectId).toBe('p');
    sockets[0].shell({
      kind: 'snapshot',
      snapshot: {
        snapshotSequence: 100,
        projects: [
          ...(change === 'moved' ? [{ id: 'p', workspaceRoot: '/other' }] : []),
          { id: 'q', workspaceRoot: '/repo' },
        ],
        threads: [],
      },
    });
    await flushMicrotasks();
    expect(backend.getConnectionIdentity()?.projectId).toBe('q');
    await backend.disconnect();
  });

  it('preserves equal-sequence live changes and removals across repeated full snapshots', async () => {
    const { backend, sockets, store } = createHarness();
    await backend.connect('/repo', 'proj-1');
    const snapshot = {
      kind: 'snapshot',
      snapshot: {
        snapshotSequence: 100, projects: [{ id: 'proj-1', workspaceRoot: '/stale' }],
        threads: ['th-1', 'gone'].map(id => ({ id, projectId: 'proj-1', title: 'Stale' })),
      },
    };
    sockets[0].shell(
      { kind: 'project.updated', sequence: 100, project: { id: 'proj-1', workspaceRoot: '/live' } },
      { kind: 'thread.updated', sequence: 100, thread: { id: 'th-1', projectId: 'proj-1', title: 'Live' } },
      { kind: 'thread.removed', sequence: 100, threadId: 'gone' },
      snapshot, snapshot,
    );
    expect(backend.getResolvedProjectWorkspaceRoot()).toBe('/live');
    expect(store.getSnapshot().threads.map(t => [t.threadId, t.title])).toEqual([['th-1', 'Live']]);
    await backend.disconnect();
  });

  it('keeps current thread stream details in the shell across an equal-sequence full snapshot', async () => {
    const { backend, sockets, store } = createHarness();
    await backend.connect('/repo', 'proj-1');
    await backend.openThread('th-1', vi.fn());
    const request = sockets[0].sent.find(frame => frame.tag === 'orchestration.subscribeThread')!;
    sockets[0].receive({
      _tag: 'Chunk', requestId: request.id, values: [{
        kind: 'snapshot', snapshotSequence: 102,
        projection: { thread: { id: 'th-1', projectId: 'proj-1', title: 'Current' }, messages: [] },
      }],
    });
    expect(store.getSnapshot().threads[0]?.title).toBe('Current');
    sockets[0].shell({
      kind: 'snapshot',
      snapshot: {
        snapshotSequence: 102, projects: [{ id: 'proj-1', workspaceRoot: '/repo' }],
        threads: [{ id: 'th-1', projectId: 'proj-1', title: 'Stale' }],
      },
    });
    expect(store.getSnapshot().threads[0]?.title).toBe('Current');
    await backend.disconnect();
  });

  it('reconciles equal-sequence full snapshot cursors without restarting an unchanged page', async () => {
    const base = { snapshotSequence: 100, projects: [{ id: 'p', workspaceRoot: '/repo' }], threads: [] };
    const olderSettled = { before: '2026-12-07T00:00:00Z', asOfSequence: 100, counts: [{ projectId: 'p', count: 3 }] };
    const { backend, sockets, store } = createHarness({ shellHttp: () => ({ ...base, olderSettled }) });
    await backend.connect('/repo', 'p');
    const cursor = store.getSnapshot().olderSettled;
    expect(cursor?.count).toBe(3);
    sockets[0].shell({ kind: 'snapshot', snapshot: { ...base, olderSettled } });
    expect(store.getSnapshot().olderSettled).toBe(cursor);
    sockets[0].shell({ kind: 'snapshot', snapshot: {
      ...base, olderSettled: { ...olderSettled, counts: [{ projectId: 'p', count: 1 }] },
    } });
    expect(store.getSnapshot().olderSettled?.count).toBe(1);
    sockets[0].shell({ kind: 'snapshot', snapshot: base });
    expect(store.getSnapshot().olderSettled).toBeUndefined();
    await backend.disconnect();
  });

  it('applies a delayed project reassignment even after unrelated live thread events', async () => {
    let finish!: () => void;
    const { backend, sockets, store } = createHarness({
      shellHttp: (_url, call) => call === 1 ? {
        snapshotSequence: 100, projects: [{ id: 'p', workspaceRoot: '/repo' }],
        threads: [{ id: 'old', projectId: 'p', title: 'Old project' }],
      } : new Promise(resolve => {
        finish = () => resolve({
          snapshotSequence: 105, projects: [{ id: 'q', workspaceRoot: '/repo' }],
          threads: ['recent', 'live', 'gone'].map(id => ({ id, projectId: 'q', title: 'Snapshot' })),
        });
      }),
    });
    await backend.connect('/repo', '');
    sockets[0].shell({ kind: 'snapshot-required' });
    await vi.waitFor(() => expect(finish).toBeDefined());
    sockets[0].shell(
      { kind: 'thread.updated', sequence: 110, thread: { id: 'live', projectId: 'q', title: 'Latest' } },
      { kind: 'thread.removed', sequence: 111, threadId: 'gone' },
    );
    finish();
    await flushMicrotasks();
    await backend.sendMessage({ projectId: '', commandId: 'new', messageId: 'msg', text: 'hello' });
    const create = sockets[0].sent.find(f => f.tag === 'orchestration.dispatchCommand');
    expect(create?.payload).toMatchObject({ type: 'thread.create', projectId: 'q' });
    expect(backend.getConnectionIdentity()?.projectId).toBe('q');
    expect(store.getSnapshot().threads.map(t => t.threadId).sort()).toEqual(['live', 'recent']);
    expect(store.getSnapshot().threads.find(t => t.threadId === 'live')?.title).toBe('Latest');
    expect(await backend.listThreads('p')).toEqual([]);
    await backend.disconnect();
  });

  it('updates the local workspace root when a different project alias matches the Vault', async () => {
    const { backend, sockets, store, auth } = createHarness({
      realpathFn: async path => path.startsWith('/alias-') ? '/vault' : path,
      shellHttp: () => ({
        snapshotSequence: 100, projects: [{ id: 'p', workspaceRoot: '/alias-one' }], threads: [],
      }),
    });
    const manager = new T3BackendManager({
      getSettings: () => ({ cliPath: '/usr/bin/t3', provider: 'codex', model: 'gpt-5', modelPresets: '' }),
      rpcBackend: backend, store, auth,
    });
    await manager.connect('/vault');
    expect(manager.getResolvedWorkspaceRoot()).toBe('/alias-one');
    sockets[0].shell({ kind: 'project.updated', sequence: 101, project: { id: 'p', workspaceRoot: '/moved' } });
    await vi.waitFor(() => expect(backend.getConnectionIdentity()?.projectId).toBe(''));
    expect(manager.getResolvedWorkspaceRoot()).toBe('/vault');
    sockets[0].shell({ kind: 'project.updated', sequence: 102, project: { id: 'q', workspaceRoot: '/alias-two' } });
    await vi.waitFor(() => expect(backend.getConnectionIdentity()?.projectId).toBe('q'));
    expect(manager.getResolvedWorkspaceRoot()).toBe('/alias-two');
    await manager.dispose();
  });

  it.each(['full', 'enrichment', 'event'])('does not restore records omitted by a newer full snapshot from an older %s', async source => {
    const { backend, sockets, store } = createHarness();
    await backend.connect('/repo', 'proj-1');
    sockets[0].shell({ kind: 'snapshot', snapshot: { snapshotSequence: 120, projects: [], threads: [] } });
    const project = { id: 'proj-1', workspaceRoot: '/old' };
    const thread = { id: 'th-1', projectId: 'proj-1', title: 'Old' };
    if (source === 'event') {
      sockets[0].shell({ kind: 'thread.updated', sequence: 110, thread }, { kind: 'project.updated', sequence: 111, project });
    } else {
      sockets[0].shell({
        kind: 'snapshot', ...(source === 'enrichment' ? { resolvedRepositoryIdentityRoots: ['/old'] } : {}),
        snapshot: { snapshotSequence: 110, projects: [project], threads: [thread] },
      });
    }
    await flushMicrotasks();
    expect(backend.getResolvedProjectWorkspaceRoot()).toBeUndefined();
    expect(store.getSnapshot().threads).toEqual([]);
    await backend.disconnect();
  });

  it('keeps the same history cursor during unrelated project refreshes but replaces it on project change', async () => {
    const { backend, sockets, store } = createHarness({
      shellHttp: () => ({
        snapshotSequence: 100, projects: [{ id: 'p', workspaceRoot: '/repo' }], threads: [],
        olderSettled: {
          before: '2026-12-07T00:00:00Z', asOfSequence: 100,
          counts: ['p', 'q'].map(projectId => ({ projectId, count: 3 })),
        },
      }),
    });
    await backend.connect('/repo', '');
    const cursor = store.getSnapshot().olderSettled;
    expect(cursor?.count).toBe(3);
    sockets[0].shell({ kind: 'project.updated', sequence: 110, project: { id: 'q', workspaceRoot: '/other' } });
    await flushMicrotasks();
    expect(store.getSnapshot().olderSettled).toBe(cursor);
    sockets[0].shell(
      { kind: 'project.updated', sequence: 111, project: { id: 'p', workspaceRoot: '/moved' } },
      { kind: 'project.updated', sequence: 112, project: { id: 'q', workspaceRoot: '/repo' } },
    );
    await vi.waitFor(() => expect(backend.getConnectionIdentity()?.projectId).toBe('q'));
    expect(store.getSnapshot().olderSettled).toEqual(cursor);
    expect(store.getSnapshot().olderSettled).not.toBe(cursor);
    await backend.disconnect();
  });

  it('counts sockets that close during configuration toward the reconnect limit', async () => {
    const exhausted = vi.fn();
    const { backend, sockets, store } = createHarness({
      onReconnectExhausted: exhausted,
      socketResponder: (socket, frame, index) => {
        if (frame.tag !== 'server.getConfig') return;
        if (index > 0) socket.close();
        else socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
      },
    });
    await backend.connect('/vault', 'proj-1');
    vi.useFakeTimers();
    try {
      sockets[0].close();
      await vi.advanceTimersByTimeAsync(32_000);
      expect(sockets).toHaveLength(6);
      expect(exhausted).toHaveBeenCalledOnce();
      expect(store.getSnapshot()).toMatchObject({ connectionPhase: 'disconnected', threads: [], providers: [] });
    } finally {
      await backend.disconnect();
      vi.useRealTimers();
    }
  });

  it('rejects a socket that closes after config but before the initial shell arrives', async () => {
    let finish!: () => void;
    const { backend, sockets, store } = createHarness({
      shellHttp: () => new Promise(resolve => {
        finish = () => resolve({ snapshotSequence: 100, projects: [],
          threads: [{ id: 'stale', projectId: 'proj-1', title: 'Obsolete' }] });
      }),
    });
    const connecting = backend.connect('/vault', 'proj-1');
    await vi.waitFor(() => expect(finish).toBeDefined());
    sockets[0].close();
    finish();
    await expect(connecting).rejects.toThrow();
    expect(backend.getConnectionIdentity()).toBeUndefined();
    expect(store.getSnapshot().threads).toEqual([]);
    await backend.disconnect();
  });

  it('discards the shell response of a transport that already failed to load its providers', async () => {
    let finishShell!: () => void;
    let failConfig!: () => void;
    const { backend, sockets, store } = createHarness({
      shellHttp: () => new Promise(resolve => {
        finishShell = () => resolve({
          snapshotSequence: 101, projects: [{ id: 'proj-1', workspaceRoot: '/vault' }],
          threads: [{ id: 'stale', projectId: 'proj-1', title: 'Obsolete' }],
        });
      }),
      socketResponder: (socket, frame) => {
        if (frame.tag === 'server.getConfig') {
          failConfig = () => socket.receive({ _tag: 'Exit', requestId: frame.id, exit: {
            _tag: 'Failure', cause: { _tag: 'Fail', error: { message: 'Config failed' } },
          } });
        }
      },
    });
    const connecting = backend.connect('/vault', 'proj-1');
    await vi.waitFor(() => expect(finishShell).toBeDefined());
    failConfig();
    await expect(connecting).rejects.toThrow('Config failed');
    expect(sockets[0].closed).toBe(true);
    finishShell();
    await flushMicrotasks();
    expect(store.getSnapshot().threads).toEqual([]);
    expect(backend.getResolvedProjectWorkspaceRoot()).toBeUndefined();
    await backend.disconnect();
  });

  it('preserves remote workspace handling when an older local discovery finishes late', async () => {
    const remote = 'https://workspace.example.test';
    let finish!: () => void;
    let calls = 0;
    const { backend, auth, sockets, runCli } = createHarness({
      discoverFn: async () => {
        const first = ++calls === 1;
        if (first) await new Promise<void>(resolve => { finish = resolve; });
        return {
          origin: first ? 'http://127.0.0.1:3773' : remote,
          environmentId: 'env-1', serverVersion: '0.1.13', orchestrationProtocolVersion: 2,
          capabilities: { modelCatalogRefresh: true },
        };
      },
    });
    await auth.pairWithCode({ origin: remote, environmentId: 'env-1', pairingCode: 'fixture' });
    const first = backend.connect('/first', '');
    await backend.connect('/local-files', 'proj-1');
    finish();
    await expect(first).rejects.toThrow('取消或替代');
    await backend.getProviders(true);
    const refresh = sockets[0].sent.find(f => f.tag === 'server.refreshProviders')!;
    expect(refresh.payload).not.toHaveProperty('cwd');
    await backend.disconnect();
    expect(runCli).not.toHaveBeenCalled();
    expect(auth.getCachedSession()?.origin).toBe(remote);
  });

  it('does not start an obsolete HTTP read after a delayed session lookup', async () => {
    const { backend, auth, fetcher } = createHarness();
    await backend.connect('/old', 'proj-1');
    const firstSession = auth.getCachedSession()!;
    let finish!: () => void;
    vi.spyOn(auth, 'ensureSession').mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve(firstSession);
    }));
    const inspection = backend.inspectPendingWrite('th-1', 'msg-1');
    expect(finish).toBeDefined();
    await backend.connect('/new', 'proj-2');
    finish();
    await expect(inspection).resolves.toBe('unknown');
    expect(fetcher.mock.calls.some(([url]) => String(url).includes('/bounded'))).toBe(false);
    await backend.disconnect();
  });

  it('never renews a new session in response to an obsolete HTTP 401', async () => {
    let finish!: () => void;
    const { backend, auth } = createHarness({
      onBounded: () => new Promise(resolve => {
        finish = () => resolve(new Response(null, { status: 401 }));
      }),
    });
    await backend.connect('/old', 'proj-1');
    const renew = vi.spyOn(auth, 'renewOnUnauthorized');
    const inspection = backend.inspectPendingWrite('th-1', 'msg-1');
    await vi.waitFor(() => expect(finish).toBeDefined());
    await backend.connect('/new', 'proj-2');
    finish();
    await expect(inspection).resolves.toBe('unknown');
    expect(renew).not.toHaveBeenCalled();
    await backend.disconnect();
  });

  it.each(['pending pairing', 'completed pairing', 'same token', 'reconnect'] as const)(
    'does not renew an obsolete same-epoch 401 after %s', async change => {
      let releaseRequest: (() => void) | undefined;
      let releasePair!: () => void;
      const { backend, auth, sockets, runCli } = createHarness({
        onBounded: () => new Promise(resolve => {
          if (releaseRequest) return resolve(new Response(null, { status: 404 }));
          releaseRequest = () => resolve(new Response(null, { status: 401 }));
        }),
        onPair: () => new Promise(resolve => {
          releasePair = () => resolve(Response.json({ token_type: 'Bearer', access_token: token }));
        }),
      });
      await backend.connect('/old', 'proj-1');
      const original = auth.getCachedSession()!;
      const token = change === 'same token' ? original.token : 'replacement';
      const renew = vi.spyOn(auth, 'renewOnUnauthorized');
      const inspection = backend.inspectPendingWrite('th-1', 'msg-1');
      await vi.waitFor(() => expect(releaseRequest).toBeDefined());
      let pairing: ReturnType<T3AuthManager['pairWithCode']> | undefined;
      if (change === 'reconnect') {
        await reconnect(backend, sockets);
      } else {
        pairing = auth.pairWithCode({ origin: original.origin, environmentId: original.environmentId, pairingCode: 'new' });
        if (change !== 'pending pairing') {
          releasePair();
          await pairing;
        }
      }
      releaseRequest!();
      await expect(inspection).resolves.toBe('unknown');
      if (change === 'pending pairing') releasePair();
      const expected = await pairing ?? original;
      expect(renew).not.toHaveBeenCalled();
      expect(runCli).toHaveBeenCalledOnce();
      expect(auth.getCachedSession()).toBe(expected);
      await backend.disconnect();
    },
  );

  it.each(['success', 'failure'] as const)('keeps the new socket open after a stale shell %s', async outcome => {
    let finish!: () => void;
    const { backend, sockets } = createHarness({
      shellHttp: (_url, call) => call === 1 ? new Promise<Record<string, unknown>>((resolve, reject) => {
        finish = () => outcome === 'failure' ? reject(new Error('old shell failed')) : resolve({ resumable: true });
      }) : null,
    });
    const first = backend.connect('/old', 'proj-1');
    await vi.waitFor(() => expect(finish).toBeDefined());
    await backend.connect('/new', 'proj-1');
    expect(sockets[0].closed).toBe(true);
    finish();
    await expect(first).rejects.toThrow();
    expect(sockets[1].closed).toBe(false);
    await expect(backend.getProviders(true)).resolves.toHaveLength(1);
    await backend.disconnect();
  });

  it.each(['workspace', 'project'] as const)('ignores superseded %s path normalization', async stage => {
    let finish!: () => void;
    let lookups = 0;
    const { backend } = createHarness({
      realpathFn: async path => {
        if (++lookups !== (stage === 'workspace' ? 1 : 2)) return path;
        return new Promise<string>(resolve => { finish = () => resolve(path); });
      },
      shellHttp: (_url, call) => ({
        snapshotSequence: call,
        projects: [{ id: 'project-' + call, title: 'Vault', workspaceRoot: call === 1 ? '/old' : '/new' }],
        threads: [{ id: 'thread-' + call, projectId: 'project-' + call, title: 'Thread', status: 'idle' }],
      }),
    });
    const first = backend.connect('/old', '');
    await vi.waitFor(() => expect(finish).toBeDefined());
    await backend.connect('/new', 'project-2');
    expect(backend.getResolvedProjectWorkspaceRoot()).toBe('/new');
    finish();
    await expect(first).rejects.toThrow();
    expect(backend.getResolvedProjectWorkspaceRoot()).toBe('/new');
    expect((await backend.listThreads('')).map(t => t.threadId)).toEqual(['thread-2']);
    await backend.disconnect();
  });

  it('requires explicit remote project selection and clears the previous project projection', async () => {
    const origin = 'https://remote.example.test';
    const { backend, store, auth } = createHarness({
      origin,
      serverUrl: origin,
      shellHttp: () => ({
        snapshotSequence: 20,
        projects: [
          { id: 'remote-a', title: 'Alpha', workspaceRoot: '/srv/alpha' },
          { id: 'remote-b', title: 'Beta', workspaceRoot: '/srv/beta' },
        ],
        threads: [
          { id: 'thread-a', projectId: 'remote-a', title: 'Alpha thread', status: 'idle' },
          { id: 'thread-b', projectId: 'remote-b', title: 'Beta thread', status: 'idle' },
        ],
      }),
    });

    await auth.pairWithCode({ origin, environmentId: 'env-1', pairingCode: 'remote-code' });
    await backend.connect('C:\\Vault', '');
    expect(backend.getRemoteProjects().map(project => project.id)).toEqual(['remote-a', 'remote-b']);
    expect(backend.getConnectionIdentity()?.projectId).toBeUndefined();
    await expect(backend.sendMessage({ projectId: '', commandId: 'before-select', messageId: 'before-select-msg', text: 'blocked' }))
      .rejects.toThrow('未匹配到当前知识库项目');

    store.setThreadDetail('thread-a', {
      thread: { threadId: 'thread-a', projectId: 'remote-a', title: 'Alpha thread', status: 'idle' },
      messages: [], turnItems: [], runtimeRequests: [], contextUsage: { status: 'unknown' },
      runIds: [], lastSequence: 1, synchronized: true,
    });
    await backend.selectRemoteProject('remote-b');

    expect(backend.getConnectionIdentity()?.projectId).toBe('remote-b');
    expect(store.getSnapshot().selectedRemoteProjectId).toBe('remote-b');
    expect(store.getSnapshot().threads.map(thread => thread.threadId)).toEqual(['thread-b']);
    expect(store.getSnapshot().activeThreadDetails.has('thread-a')).toBe(false);
    await backend.disconnect();
  });

  it.each(['reconnect', 'project update'] as const)('ignores delayed project resolution after a newer %s', async change => {
    let finishRoot!: () => void;
    const { backend, sockets, store } = createHarness({
      shellHttp: (_url, call) => call === 1 ? null : {
        snapshotSequence: 120,
        projects: [{ id: 'proj-1', workspaceRoot: '/fresh' }],
        threads: [{ id: 'latest', projectId: 'proj-1', title: 'New' }],
      },
      realpathFn: async path => {
        if (path === '/stale') {
          return new Promise<string>(resolve => { finishRoot = () => resolve(path); });
        }
        return path === '/fresh' ? 'E:\\Repo' : path;
      },
    });
    await backend.connect('E:\\Repo', '');
    sockets[0].shell({ kind: 'project.updated', sequence: 110, project: { id: 'proj-1', workspaceRoot: '/stale' } });
    await vi.waitFor(() => expect(finishRoot).toBeDefined());
    expect(backend.getConnectionIdentity()?.projectId).toBeFalsy();
    if (change === 'reconnect') await reconnect(backend, sockets);
    else sockets[0].shell({ kind: 'project.updated', sequence: 120, project: { id: 'proj-1', workspaceRoot: '/fresh' } });
    await vi.waitFor(() => expect(backend.getResolvedProjectWorkspaceRoot()).toBe('/fresh'));
    finishRoot();
    await flushMicrotasks();
    expect(backend.getResolvedProjectWorkspaceRoot()).toBe('/fresh');
    expect(backend.getConnectionIdentity()?.projectId).toBe('proj-1');
    expect(store.getSnapshot().threads.map(t => t.threadId)).toEqual([change === 'reconnect' ? 'latest' : 'th-1']);
    await backend.disconnect();
  });

  it.each(['reconnect', 'pairing'] as const)('ignores a pending write response body delayed across %s', async change => {
    const response = Response.json({});
    let finish!: () => void;
    vi.spyOn(response, 'json').mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ projection: { thread: { id: 'th-1' }, messages: [{ id: 'msg-1', role: 'user', text: 'hi' }] } });
    }));
    const { backend, sockets, auth } = createHarness({ onBounded: async () => response });
    await backend.connect('/old', 'proj-1');
    const inspection = backend.inspectPendingWrite('th-1', 'msg-1');
    await vi.waitFor(() => expect(finish).toBeDefined());
    if (change === 'reconnect') await reconnect(backend, sockets);
    else await auth.pairWithCode({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', pairingCode: 'new' });
    finish();
    await expect(inspection).resolves.toBe('unknown');
    await backend.disconnect();
  });

  it('ignores delayed HTTP thread resync while the socket is disconnected', async () => {
    let finish!: () => void;
    const response = Response.json({});
    vi.spyOn(response, 'json').mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ snapshotSequence: 151, projection: { thread: { id: 'th-1', title: 'Obsolete' } } });
    }));
    const { backend, sockets, store } = createHarness({ onBounded: async () => response });
    await backend.connect('/old', 'proj-1');
    const events: string[] = [];
    await backend.openThread('th-1', event => events.push(event.type));
    const request = sockets[0].sent.find(frame => frame.tag === 'orchestration.subscribeThread')!;
    sockets[0].receive({ _tag: 'Chunk', requestId: request.id, values: [{ kind: 'snapshot-required' }] });
    await vi.waitFor(() => expect(finish).toBeDefined());
    sockets[0].close();
    await vi.waitFor(() => expect(store.getSnapshot().connectionPhase).toBe('reconnecting'));
    finish();
    await flushMicrotasks();
    expect(events).toEqual(['thread.resync-required']);
    expect(store.getSnapshot().activeThreadDetails.has('th-1')).toBe(false);
    await backend.disconnect();
  });

  it('stops a provider refresh if its socket closes before the configuration read', async () => {
    const { backend } = createHarness({
      socketResponder: (socket, frame) => {
        if (frame.tag === 'server.getConfig' || frame.tag === 'server.refreshProviders') {
          socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
        }
      },
    });
    await backend.connect('/old', 'proj-1');
    const refresh = backend.getProviders(true);
    const rejected = expect(refresh).rejects.toBeInstanceOf(LifecycleSupersededError);
    await backend.disconnect();
    await rejected;
  });

  it.each(['replacement', 'reconnect', 'project change'] as const)('blocks message dispatch after %s during thread creation', async change => {
    const { backend, sockets } = createHarness();
    await backend.connect('E:\\Repo', '');
    let finish!: () => void;
    const sending = backend.sendMessage({
      projectId: 'proj-1', commandId: 'create', messageId: 'msg', text: 'original workspace only',
      onThreadReady: () => new Promise<void>(resolve => { finish = resolve; }),
    });
    await vi.waitFor(() => expect(finish).toBeDefined());
    if (change === 'replacement') await backend.connect('/new', 'proj-2');
    else if (change === 'reconnect') await reconnect(backend, sockets);
    else {
      sockets[0].shell({ kind: 'project.updated', sequence: 101, project: { id: 'proj-1', workspaceRoot: '/moved' } });
      await vi.waitFor(() => expect(backend.getConnectionIdentity()?.projectId).toBe(''));
    }
    finish();
    await expect(sending).rejects.toBeInstanceOf(LifecycleSupersededError);
    const commands = sockets.flatMap(s => s.sent).filter(f => f.tag === 'orchestration.dispatchCommand');
    expect(commands.map(f => (f.payload as { type: string }).type)).toEqual(['thread.create']);
    expect(backend.getPendingThreadIdForCommand('create')).toBe('uuid-1');
    await backend.disconnect();
  });

  it('refuses to reuse a pending thread while the connected project is unknown', async () => {
    const { backend, sockets } = createHarness();
    const input = { projectId: 'proj-1', commandId: 'create', messageId: 'msg', text: 'original only' };
    await backend.connect('/old', 'proj-1');
    await expect(backend.sendMessage({ ...input, onThreadReady: () => backend.disconnect() }))
      .rejects.toBeInstanceOf(LifecycleSupersededError);
    await backend.connect('/unmatched', '');
    await expect(backend.sendMessage(input)).rejects.toThrow('已阻止重试');
    expect(sockets[1].sent.filter(frame => frame.tag === 'orchestration.dispatchCommand')).toEqual([]);
    await backend.disconnect();
  });

  it.each(['disconnect', 'reconnect', 'project switch'] as const)('rejects a history page if %s interrupts the count read', async change => {
    let finishCount!: () => void;
    const { backend, sockets, store } = createHarness({
      serverCapabilities: { shellOlderSettled: true },
      shellHttp: () => ({
        snapshotSequence: 10, projects: [{ id: 'p', workspaceRoot: '/repo' }], threads: [],
        olderSettled: { before: '2026-12-12T00:00:00Z', asOfSequence: 10, counts: [{ projectId: 'p', count: 2 }] },
      }),
      socketResponder: (socket, frame) => {
        const respond = (value: unknown) => socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value } });
        if (frame.tag === 'server.getConfig') respond({ providers: [] });
        if (frame.tag !== 'orchestration.getOlderSettledThreads') return;
        if ((frame.payload as { limit: number }).limit === 0) {
          finishCount = () => respond({ snapshotSequence: 11, threads: [], counts: [] });
          return;
        }
        respond({ snapshotSequence: 11, threads: [
          { id: 'old', projectId: 'p', title: 'Older', status: 'completed', settledAt: '2026-12-01T00:00:00Z' },
        ], counts: [] });
      },
    });
    await backend.connect('/repo', '');
    const loading = backend.loadOlderThreads({ before: '2026-12-12T00:00:00Z' }).catch(error => error);
    await vi.waitFor(() => expect(finishCount).toBeDefined());
    if (change === 'disconnect') await backend.disconnect();
    else if (change === 'reconnect') await reconnect(backend, sockets);
    else {
      sockets[0].shell(
        { kind: 'project.updated', sequence: 12, project: { id: 'p', workspaceRoot: '/moved' } },
        { kind: 'project.updated', sequence: 13, project: { id: 'q', workspaceRoot: '/repo' } },
      );
      await vi.waitFor(() => expect(backend.getConnectionIdentity()?.projectId).toBe('q'));
      finishCount();
    }
    expect(await loading).toBeInstanceOf(LifecycleSupersededError);
    if (change === 'disconnect') expect(store.getSnapshot().olderSettled).toBeUndefined();
    else expect(store.getSnapshot().olderSettled?.before).toBe('2026-12-12T00:00:00Z');
    expect(store.getSnapshot().threads).toEqual([]);
    await backend.disconnect();
  });

  it('connects over ticket fallback /ws, hydrates shell/providers, streams threads, and reconnects with afterSequence + HTTP resync', async () => {
    const subPayloads: Array<Record<string, unknown>> = [];
    const harness = createHarness({
      onTicketAttempt: (url, count) => {
        if (count === 1 && url.endsWith('/api/auth/websocket-ticket/rpc')) {
          return new Response('', { status: 404 });
        }
        return null;
      },
      socketResponder: (socket, frame) => {
        if (frame.tag === 'orchestration.subscribeThread' || frame.tag === 'orchestration.subscribeShell') {
          subPayloads.push({ tag: frame.tag, payload: frame.payload });
        }
        queueMicrotask(() => {
          if (frame.tag === 'server.getConfig') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
          }
        });
      },
    });

    const caps = await harness.backend.connect('E:\\Repo', '');
    expect(caps.supportsStop).toBe(true);
    expect(await harness.backend.listThreads('')).toHaveLength(1);

    const events: Array<{ type: string; seq?: number }> = [];
    const sub = await harness.backend.openThread('th-1', ev => {
      events.push({ type: ev.type, seq: ev.type === 'thread.detail' ? ev.detail.lastSequence : undefined });
    });

    const sock0 = harness.sockets[0];
    const threadSubReq = sock0.sent.find(f => f.tag === 'orchestration.subscribeThread');
    expect(threadSubReq).toBeDefined();
    const reqId = String(threadSubReq?.id);
    sock0.receive({
      _tag: 'Chunk',
      requestId: reqId,
      values: [
        { kind: 'snapshot', snapshotSequence: 100, projection: { thread: { id: 'th-1', status: 'idle' }, messages: [] } },
        { kind: 'synchronized' },
        { kind: 'event', sequence: 105, event: { id: 'ev-1', type: 'message.updated', payload: { id: 'm1', role: 'assistant', text: 'hi', streaming: false } } },
      ],
    });
    expect(events[events.length - 1]).toEqual({ type: 'thread.detail', seq: 105 });
    expect(sock0.sent).toContainEqual({ _tag: 'Ack', requestId: reqId });

    // Trigger snapshot-required resync over HTTP bounded endpoint
    sock0.receive({ _tag: 'Chunk', requestId: reqId, values: [{ kind: 'snapshot-required' }] });
    await vi.waitFor(() => {
      expect(events.some(e => e.type === 'thread.resync-required')).toBe(true);
      expect(events[events.length - 1]).toEqual({ type: 'thread.detail', seq: 150 });
    });

    // Disconnect WS -> reconnects and passes afterSequence: 150 + resumeFrom: 100
    vi.useFakeTimers();
    try {
      sock0.close();
      await vi.advanceTimersByTimeAsync(1500);
      await vi.waitFor(() => expect(harness.sockets).toHaveLength(2));
      const resumed = subPayloads.find(p => p.tag === 'orchestration.subscribeThread' && (p.payload as Record<string, unknown>).afterSequence === 150);
      expect(resumed).toBeDefined();
      expect(harness.getHttpShellCalls()).toBeGreaterThanOrEqual(2);
    } finally {
      vi.useRealTimers();
    }

    sub.unsubscribe();
    await harness.backend.disconnect();
    expect(harness.runCli).toHaveBeenLastCalledWith('/usr/bin/t3', ['auth', 'session', 'revoke', '--base-dir', '/home/user/.t3', 'sess-1'], undefined, 5000);
  });

  it('does not treat the first resumed delta as a synchronization marker', async () => {
    const { backend, sockets, store } = createHarness();
    await backend.connect('/vault', 'proj-1');
    const sub = await backend.openThread('th-1', () => undefined);
    sockets[0].thread({
      kind: 'snapshot', snapshotSequence: 10, projection: {
        thread: { id: 'th-1', status: 'waiting', projectId: 'proj-1' },
        runtimeRequests: [{ id: 'req', status: 'pending', kind: 'command' }],
      },
    }, { kind: 'synchronized' });
    await reconnect(backend, sockets);
    sockets[1].thread({ kind: 'event', sequence: 11, event: {
      type: 'message.updated', payload: { id: 'm1', role: 'assistant', text: 'new', streaming: true },
    } });
    expect.soft(store.getSnapshot().activeThreadDetails.get('th-1')).toMatchObject({
      synchronized: false, lastSequence: 11, messages: [{ text: 'new' }],
    });
    const approve = () => backend.respondRuntimeRequest({
      commandId: 'approve', threadId: 'th-1', requestId: 'req', decision: 'accept',
    });
    await expect(approve()).rejects.toThrow('审批');
    sockets[1].thread({ kind: 'synchronized' });
    await approve();
    expect(sockets[1].sent.filter(f => f.tag === 'orchestration.dispatchCommand')).toHaveLength(1);
    sub.unsubscribe();
    await backend.disconnect();
  });

  it('suspends stale approvals while an HTTP resync is still outstanding', async () => {
    let complete!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { complete = resolve; });
    const { backend, sockets, store } = createHarness({ onBounded: () => pending });
    await backend.connect('/vault', 'proj-1');
    const sub = await backend.openThread('th-1', () => undefined);
    const projection = {
      thread: { id: 'th-1', status: 'waiting', projectId: 'proj-1' },
      runtimeRequests: [{ id: 'req', status: 'pending', kind: 'command' }],
    };
    sockets[0].thread({ kind: 'snapshot', snapshotSequence: 10, projection }, { kind: 'synchronized' });
    sockets[0].thread({ kind: 'snapshot-required' }, { kind: 'synchronized' });
    expect.soft(store.getSnapshot().activeThreadDetails.get('th-1')?.synchronized).toBe(false);
    const approve = () => backend.respondRuntimeRequest({
      commandId: 'approve', threadId: 'th-1', requestId: 'req', decision: 'accept',
    });
    await expect(approve()).rejects.toThrow('审批');
    complete(new Response(JSON.stringify({ snapshotSequence: 12, projection })));
    await vi.waitFor(() => expect(store.getSnapshot().activeThreadDetails.get('th-1')).toMatchObject({
      lastSequence: 12, synchronized: true,
    }));
    await approve();
    expect(sockets[0].sent.filter(f => f.tag === 'orchestration.dispatchCommand')).toHaveLength(1);
    sub.unsubscribe();
    await backend.disconnect();
  });

  it('updates runtime version and capabilities after a restart at the same identity', async () => {
    let restarted = false;
    const { backend, sockets, store } = createHarness({ discoverFn: async () => ({
      origin: 'http://127.0.0.1:3773', environmentId: 'env', orchestrationProtocolVersion: 2,
      serverVersion: restarted ? 'new' : 'old', capabilities: { threadStop: restarted },
    }) });
    await backend.connect('/vault', 'proj-1');
    restarted = true;
    await reconnect(backend, sockets);
    expect(backend.getConnectionIdentity()?.serverVersion).toBe('new');
    expect(store.getSnapshot().connectionServerVersion).toBe('new');
    expect(store.getSnapshot().capabilities.supportsStop).toBe(true);
    await backend.disconnect();
  });

  it.each(['environment', 'origin'])('never resumes private streams against a changed %s', async change => {
    let switched = false;
    const { backend, sockets, store, fetcher } = createHarness({ discoverFn: async () => ({
      origin: switched && change === 'origin' ? 'http://127.0.0.1:3774' : 'http://127.0.0.1:3773',
      environmentId: switched && change === 'environment' ? 'different' : 'env',
      serverVersion: 'test', orchestrationProtocolVersion: 2, capabilities: {},
    }) });
    await backend.connect('/vault', 'proj-1');
    await backend.openThread('private-thread', () => undefined);
    switched = true;
    fetcher.mockClear();
    vi.useFakeTimers();
    try {
      sockets[0].close();
      await vi.advanceTimersByTimeAsync(40_000);
      expect(sockets).toHaveLength(1);
      expect(fetcher).not.toHaveBeenCalled();
      expect(store.getSnapshot().connectionPhase).toBe('disconnected');
    } finally {
      vi.useRealTimers();
      await backend.disconnect();
    }
  });

  it('checks live synchronized requests and thread ownership before approving after reconnect', async () => {
    const { backend, sockets, store } = createHarness();
    await backend.connect('/vault', 'proj-1');
    const sub = await backend.openThread('th-1', () => undefined);
    const respond = () => backend.respondRuntimeRequest({
      commandId: 'approve', threadId: 'th-1', requestId: 'req', decision: 'accept',
    });
    function emit(...values: unknown[]) {
      const socket = sockets.at(-1)!;
      const request = socket.sent.find(f => f.tag === 'orchestration.subscribeThread')!;
      socket.receive({ _tag: 'Chunk', requestId: request.id, values });
    }
    const snapshot = (sequence: number, projectId: string, status: string) => ({
      kind: 'snapshot', snapshotSequence: sequence, projection: {
        thread: { id: 'th-1', status: 'waiting', projectId },
        runtimeRequests: [{ id: 'req', status, kind: 'command' }],
      },
    });
    const sync = { kind: 'synchronized' };
    emit(snapshot(1, 'proj-1', 'pending'), sync);
    expect(store.getSnapshot().activeThreadDetails.get('th-1')?.synchronized).toBe(true);
    vi.useFakeTimers();
    try {
      sockets[0].close();
      await vi.advanceTimersByTimeAsync(1500);
      expect(sockets).toHaveLength(2);
      await expect(respond()).rejects.toThrow('审批');
      emit(snapshot(2, 'proj-1', 'resolved'), sync);
      await expect(respond()).rejects.toThrow('审批');
      emit(snapshot(3, 'other', 'pending'), sync);
      await expect(respond()).rejects.toThrow('审批');
      emit(snapshot(4, 'proj-1', 'pending'));
      await expect(respond()).rejects.toThrow('审批');
      emit(sync);
      await respond();
      sub.unsubscribe();
      expect(sockets[1].sent.filter(f => f.tag === 'orchestration.dispatchCommand')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
      await backend.disconnect();
    }
  });

  it('keeps remote servers RPC-only: pairing auth, no local cwd, explicit projectId required', async () => {
    const refreshPayloads: Array<Record<string, unknown>> = [];
    const remoteOrigin = 'https://host.tailnet.ts.net:8443';
    const harness = createHarness({
      origin: remoteOrigin,
      serverUrl: remoteOrigin,
      socketResponder: (socket, frame) => {
        if (frame.tag === 'server.refreshProviders') refreshPayloads.push(frame.payload as Record<string, unknown>);
        queueMicrotask(() => {
          if (frame.tag === 'server.getConfig') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
          } else if (frame.tag === 'server.refreshProviders') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: {} } });
          }
        });
      },
    });

    // Connecting before pairing fails with the pairing hint and never invokes the local CLI.
    await expect(harness.backend.connect('E:\\Repo', '')).rejects.toThrow('配对码');
    expect(harness.runCli).not.toHaveBeenCalled();

    await harness.auth.pairWithCode({ origin: remoteOrigin, environmentId: 'env-1', pairingCode: 'code-remote' });
    await harness.backend.connect('E:\\Repo', '');
    expect(harness.runCli).not.toHaveBeenCalled();

    // Without an explicit projectId the remote workspace root is not matched via local paths.
    expect(await harness.backend.listThreads('')).toHaveLength(0);
    await expect(harness.backend.sendMessage({ commandId: 'cmd-remote', messageId: 'msg-remote', projectId: '', text: 'hello' }))
      .rejects.toThrow('远程 T3 Code 服务端未匹配到当前知识库项目');

    // Provider refresh must not send a local workspace path to the remote server.
    await harness.backend.getProviders(true);
    expect(refreshPayloads).toHaveLength(1);
    expect(refreshPayloads[0]).not.toHaveProperty('cwd');
    expect(refreshPayloads[0]).toMatchObject({ fresh: true, refreshModels: true });

    await harness.backend.disconnect();
    expect(harness.runCli).not.toHaveBeenCalled();

    // A transient disconnect must keep the memory-only remote pairing session for retry.
    await harness.backend.connect('E:\\Repo', '');
    expect(harness.runCli).not.toHaveBeenCalled();
    await harness.backend.disconnect();
  });


  it('merges resumed shell snapshots instead of overwriting cached projects and never clears threads during reconnect (#34)', async () => {
    const fullSnapshot = {
      snapshotSequence: 100,
      projects: [
        { id: 'proj-1', title: 'VaultRepo', workspaceRoot: 'E:\\Repo' },
        { id: 'proj-2', title: 'Other', workspaceRoot: 'E:\\Other' },
      ],
      threads: [{ id: 'th-1', title: 'First Thread', projectId: 'proj-1', status: 'idle', runtimeMode: 'approval-required' }],
      olderSettled: { before: '2026-12-07T00:00:00.000Z', asOfSequence: 100, counts: [{ projectId: 'proj-1', count: 2 }] },
    };
    let resumedCalls = 0;
    let latestSocket: MockRpcSocket | undefined;
    const shellSubPayloads: Array<Record<string, unknown>> = [];
    const totalSnapshot = {
      ...fullSnapshot,
      threads: [...fullSnapshot.threads, { id: 'th-del', title: 'Deleted Thread', projectId: 'proj-1', status: 'idle' }],
    };
    const harness = createHarness({
      serverCapabilities: { threadStop: true, shellOlderSettled: true },
      shellHttp: url => {
        if (url.includes('resumeFrom=')) {
          resumedCalls++;
          return { resumable: true };
        }
        return totalSnapshot;
      },
      socketResponder: (socket, frame, connIndex) => {
        latestSocket = socket;
        queueMicrotask(() => {
          if (frame.tag === 'server.getConfig') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
          } else if (frame.tag === 'orchestration.subscribeShell' && connIndex === 0) {
            shellSubPayloads.push(frame.payload as Record<string, unknown>);
            const enrichment = {
              snapshotSequence: 100,
              projects: [{ id: 'proj-2', title: 'Other', workspaceRoot: 'E:\\Other' }],
              threads: [],
            };
            socket.receive({
              _tag: 'Chunk',
              requestId: frame.id,
              values: [
                { kind: 'snapshot', snapshot: totalSnapshot },
                { kind: 'snapshot', snapshot: enrichment, resolvedRepositoryIdentityRoots: ['E:\\Other'] },
                { kind: 'synchronized' },
              ],
            });
          } else if (frame.tag === 'orchestration.subscribeShell' && connIndex > 0) {
            shellSubPayloads.push(frame.payload as Record<string, unknown>);
            const resumeEnrichment = {
              snapshotSequence: 130,
              projects: [{ id: 'proj-2', title: 'Other', workspaceRoot: 'E:\\Other' }],
              threads: [],
              archivedThreads: [],
            };
            socket.receive({
              _tag: 'Chunk',
              requestId: frame.id,
              values: [
                { kind: 'snapshot', snapshot: resumeEnrichment, resolvedRepositoryIdentityRoots: ['E:\\Other'] },
                { kind: 'synchronized' },
                { kind: 'thread.updated', sequence: 131, location: 'active', thread: { id: 'th-other-3', projectId: 'proj-2', title: 'Other Live', status: 'idle' } },
              ],
            });
          }
        });
      },
    });
    const observedThreadCounts: number[] = [];
    harness.store.subscribe(state => {
      if (state.connectionPhase === 'connected-rpc') observedThreadCounts.push(state.threads.length);
    });

    await harness.backend.connect('E:\\Repo', '');
    expect((await harness.backend.listThreads('')).map(t => t.threadId)).toEqual(['th-1', 'th-del']);
    expect(harness.store.getSnapshot().olderSettled).toEqual({ before: '2026-12-07T00:00:00.000Z', asOfSequence: 100, count: 2 });
    expect(shellSubPayloads[0]).toMatchObject({ omitOlderSettled: true });
    expect(shellSubPayloads[0]).not.toHaveProperty('omitIdleSubagents');

    vi.useFakeTimers();
    try {
      harness.sockets[0]!.close();
      await vi.advanceTimersByTimeAsync(1500);
      await vi.waitFor(() => expect(harness.sockets).toHaveLength(2));
      await vi.waitFor(() => expect(latestSocket?.sent.some(f => f.tag === 'orchestration.subscribeShell')).toBe(true));
    } finally {
      vi.useRealTimers();
    }

    expect(resumedCalls).toBe(1);
    // Resumed WS enrichment snapshot omits proj-1; cached project and threads must survive.
    expect((await harness.backend.listThreads('')).map(t => t.threadId)).toEqual(['th-1', 'th-del']);
    expect(harness.store.getSnapshot().threads.map(t => t.threadId)).toEqual(['th-1', 'th-del']);
    expect(observedThreadCounts.every(count => count >= 2)).toBe(true);
    expect(shellSubPayloads[1]).toMatchObject({ afterSequence: 100, omitOlderSettled: true });
    await harness.backend.disconnect();
  });

  it('replaces stale threads when resumeFrom answers with a full snapshot, clears older cursor, and recovers a missing project (#34)', async () => {
    const fullA = {
      snapshotSequence: 100,
      projects: [{ id: 'proj-1', title: 'VaultRepo', workspaceRoot: 'E:\\Repo' }],
      threads: [
        { id: 'th-1', title: 'Keep', projectId: 'proj-1', status: 'idle' },
        { id: 'th-stale', title: 'Deleted Offline', projectId: 'proj-1', status: 'idle' },
      ],
      olderSettled: { before: '2026-12-07T00:00:00.000Z', asOfSequence: 100, counts: [{ projectId: 'proj-1', count: 3 }] },
    };
    const fullB = {
      snapshotSequence: 140,
      projects: [{ id: 'proj-1', title: 'VaultRepo', workspaceRoot: 'E:\\Repo' }],
      threads: [
        { id: 'th-1', title: 'Keep', projectId: 'proj-1', status: 'idle' },
        { id: 'th-new', title: 'New', projectId: 'proj-1', status: 'idle' },
      ],
    };
    let resumeAttempts = 0;
    const harness = createHarness({
      serverCapabilities: { threadStop: true, shellOlderSettled: true },
      shellHttp: url => {
        if (url.includes('resumeFrom=')) {
          resumeAttempts++;
          return fullB;
        }
        return fullA;
      },
      socketResponder: (socket, frame) => {
        queueMicrotask(() => {
          if (frame.tag === 'server.getConfig') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
          } else if (frame.tag === 'orchestration.subscribeShell') {
            socket.receive({ _tag: 'Chunk', requestId: frame.id, values: [{ kind: 'synchronized' }] });
          }
        });
      },
    });
    await harness.backend.connect('E:\\Repo', '');
    expect((await harness.backend.listThreads('')).map(t => t.threadId)).toEqual(['th-1', 'th-stale']);
    expect(harness.store.getSnapshot().olderSettled?.count).toBe(3);

    vi.useFakeTimers();
    try {
      harness.sockets[0]!.close();
      await vi.advanceTimersByTimeAsync(1500);
      await vi.waitFor(() => expect(harness.sockets).toHaveLength(2));
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(async () => {
      expect((await harness.backend.listThreads('')).map(t => t.threadId)).toEqual(['th-1', 'th-new']);
    });
    expect(resumeAttempts).toBe(1);
    expect(harness.store.getSnapshot().threads.map(t => t.threadId)).toEqual(['th-1', 'th-new']);
    expect(harness.store.getSnapshot().olderSettled).toBeUndefined();
    await harness.backend.disconnect();

    // Recovery: a snapshot missing the workspace project triggers one full re-read before publishing.
    let nonResumeCalls = 0;
    const recovery = createHarness({
      shellHttp: url => {
        if (url.includes('resumeFrom=')) return { resumable: true };
        nonResumeCalls++;
        if (nonResumeCalls === 1) {
          return { snapshotSequence: 10, projects: [], threads: [] };
        }
        return { snapshotSequence: 11, projects: [{ id: 'proj-1', title: 'VaultRepo', workspaceRoot: 'E:\\Repo' }], threads: [{ id: 'th-r', title: 'Recovered', projectId: 'proj-1', status: 'idle' }] };
      },
    });
    await recovery.backend.connect('E:\\Repo', '');
    expect(nonResumeCalls).toBe(2);
    expect((await recovery.backend.listThreads('')).map(t => t.threadId)).toEqual(['th-r']);
    await recovery.backend.disconnect();
  });

  it('loads older settled threads over orchestration.getOlderSettledThreads, advances the cursor with tie-breaker, and refreshes counts (#36)', async () => {
    const requested: Array<Record<string, unknown>> = [];
    const shellSubPayloads: Array<Record<string, unknown>> = [];
    const harness = createHarness({
      serverCapabilities: { threadStop: true, shellOlderSettled: true, shellThreadFamilies: true },
      shellHttp: () => ({
        snapshotSequence: 100,
        projects: [{ id: 'proj-1', title: 'VaultRepo', workspaceRoot: 'E:\\Repo' }],
        threads: [{ id: 'th-1', title: 'Recent', projectId: 'proj-1', status: 'idle', runtimeMode: 'approval-required' }],
        olderSettled: { before: '2026-12-07T00:00:00.000Z', asOfSequence: 100, counts: [{ projectId: 'proj-1', count: 2 }] },
      }),
      socketResponder: (socket, frame) => {
        queueMicrotask(() => {
          if (frame.tag === 'server.getConfig') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
          } else if (frame.tag === 'orchestration.subscribeShell') {
            shellSubPayloads.push(frame.payload as Record<string, unknown>);
          } else if (frame.tag === 'orchestration.getOlderSettledThreads') {
            const payload = frame.payload as Record<string, unknown>;
            requested.push(payload);
            const isCountRead = payload.limit === 0;
            socket.receive({
              _tag: 'Exit',
              requestId: frame.id,
              exit: {
                _tag: 'Success',
                value: isCountRead
                  ? { snapshotSequence: 151, threads: [], counts: [{ projectId: 'proj-1', count: 1 }] }
                  : {
                    snapshotSequence: 150,
                    threads: [{ id: 'th-old', title: 'Older Thread', projectId: 'proj-1', status: 'completed', settledAt: '2026-11-20T00:00:00.000Z', updatedAt: '2026-11-21T00:00:00.000Z' }],
                    counts: [],
                  },
              },
            });
          }
        });
      },
    });

    const caps = await harness.backend.connect('E:\\Repo', '');
    expect(caps.supportsOlderSettled).toBe(true);
    expect(shellSubPayloads[0]).toMatchObject({ omitOlderSettled: true, omitIdleSubagents: true });
    const page = await harness.backend.loadOlderThreads({ before: '2026-12-07T00:00:00.000Z', threadId: undefined, limit: 10 });
    expect(requested[0]).toEqual({
      before: { settledAt: '2026-12-07T00:00:00.000Z' },
      projectIds: ['proj-1'],
      limit: 10,
    });
    expect(requested[1]).toEqual({
      before: { settledAt: '2026-11-20T00:00:00.000Z', threadId: 'th-old' },
      projectIds: ['proj-1'],
      limit: 0,
    });
    expect(page.threads.map(t => t.threadId)).toEqual(['th-old']);
    expect((await harness.backend.listThreads('')).map(t => t.threadId)).toEqual(['th-1', 'th-old']);
    expect(harness.store.getSnapshot().olderSettled).toEqual({
      before: '2026-11-20T00:00:00.000Z',
      threadId: 'th-old',
      asOfSequence: 151,
      count: 1,
    });
    const cursor = harness.store.getSnapshot().olderSettled;
    harness.sockets[0].shell({
      kind: 'snapshot',
      snapshot: {
        snapshotSequence: 140, projects: [{ id: 'proj-1', workspaceRoot: 'E:\\Repo' }],
        threads: [{ id: 'th-1', title: 'Refreshed', projectId: 'proj-1' }],
        olderSettled: { before: '2026-12-07T00:00:00.000Z', asOfSequence: 140, counts: [{ projectId: 'proj-1', count: 2 }] },
      },
    });
    await vi.waitFor(() => expect(harness.store.getSnapshot().threads.find(t => t.threadId === 'th-1')?.title).toBe('Refreshed'));
    expect(harness.store.getSnapshot().olderSettled).toBe(cursor);
    expect(harness.store.getSnapshot().threads.some(t => t.threadId === 'th-old')).toBe(true);
    await reconnect(harness.backend, harness.sockets);
    const resume = harness.sockets[1].sent.find(f => f.tag === 'orchestration.subscribeShell');
    expect(resume?.payload).toMatchObject({ afterSequence: 140 });
    harness.sockets[1].shell({
      kind: 'snapshot',
      snapshot: {
        snapshotSequence: 150, projects: [{ id: 'proj-1', workspaceRoot: 'E:\\Repo' }],
        threads: [{ id: 'th-1', title: 'Current', projectId: 'proj-1' }],
      },
    });
    await vi.waitFor(() => expect(harness.store.getSnapshot().threads.find(t => t.threadId === 'th-1')?.title).toBe('Current'));
    expect(harness.store.getSnapshot().threads.some(t => t.threadId === 'th-old')).toBe(true);
    expect(harness.store.getSnapshot().olderSettled).toBe(cursor);
    // The count was refreshed at 151, but the actual page only covered 150.
    harness.sockets[1].shell({
      kind: 'snapshot',
      snapshot: {
        snapshotSequence: 151, projects: [{ id: 'proj-1', workspaceRoot: 'E:\\Repo' }],
        threads: [{ id: 'th-1', title: 'Newer', projectId: 'proj-1' }],
        olderSettled: { before: '2026-12-07T00:00:00.000Z', asOfSequence: 151, counts: [{ projectId: 'proj-1', count: 2 }] },
      },
    });
    await vi.waitFor(() => expect(harness.store.getSnapshot().threads.find(t => t.threadId === 'th-1')?.title).toBe('Newer'));
    expect(harness.store.getSnapshot().threads.some(t => t.threadId === 'th-old')).toBe(false);
    expect(harness.store.getSnapshot().olderSettled).toEqual({
      before: '2026-12-07T00:00:00.000Z', asOfSequence: 151, count: 2,
    });
    await harness.backend.disconnect();
  });

  it('dispatches deterministic thread.create + message.dispatch, throws UncertainWriteError on transport drop, and enforces stop/feedback guards', async () => {
    const dispatchedCommands: Array<Record<string, unknown>> = [];
    let failDispatch = false;

    const harness = createHarness({
      serverCapabilities: { threadStop: false, threadForceStop: true, modelCatalogRefresh: true },
      socketResponder: (socket, frame) => {
        queueMicrotask(() => {
          if (frame.tag === 'server.getConfig' || frame.tag === 'server.refreshProviders') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
            return;
          }
          if (frame.tag === 'orchestration.dispatchCommand') {
            const payload = frame.payload as Record<string, unknown>;
            dispatchedCommands.push(payload);
            if (failDispatch && payload.type === 'message.dispatch') {
              socket.close();
              return;
            }
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { sequence: 201 } } });
          }
        });
      },
    });

    await harness.backend.connect('E:\\Repo', 'proj-1');
    const providers = await harness.backend.getProviders(true);
    expect(providers).toEqual([]);

    // Drop transport on message.dispatch -> creates thread once, throws UncertainWriteError, keeps same threadId on retry
    failDispatch = true;
    await expect(harness.backend.sendMessage({
      projectId: 'proj-1',
      commandId: 'cmd-1',
      messageId: 'msg-1',
      text: 'Hello',
      title: 'Prompt-only title',
      modelSelection: { instanceId: 'codex', model: 'gpt-5' },
    })).rejects.toBeInstanceOf(UncertainWriteError);

    const firstThreadId = dispatchedCommands[0].threadId as string;
    expect(dispatchedCommands[0]).toMatchObject({ type: 'thread.create', title: 'Prompt-only title' });
    expect(harness.backend.getPendingThreadIdForCommand('cmd-1')).toBe(firstThreadId);

    // Manually re-establish connection and retry with identical commandId -> reuses exact threadId
    await harness.backend.connect('E:\\Repo', 'proj-1');
    failDispatch = false;
    const sent = await harness.backend.sendMessage({
      projectId: 'proj-1',
      commandId: 'cmd-1',
      messageId: 'msg-1',
      text: 'Hello',
    });
    expect(sent.threadId).toBe(firstThreadId);
    const dispatchPayloads = dispatchedCommands.filter(c => c.type === 'message.dispatch');
    expect(dispatchPayloads.map(p => [p.commandId, p.messageId, p.threadId])).toEqual([
      ['cmd-1', 'msg-1', firstThreadId],
      ['cmd-1', 'msg-1', firstThreadId],
    ]);

    // When threadStop is false, falls back to run.interrupt with holdQueue: true
    await harness.backend.stopThread(firstThreadId, 'cmd-stop', 'run-active');
    expect(dispatchedCommands[dispatchedCommands.length - 1]).toMatchObject({
      type: 'run.interrupt',
      runId: 'run-active',
      holdQueue: true,
    });

    // Strict feedback guard: omit feedback when supportsFeedback is false or decision !== 'decline'
    harness.store.setThreadDetail('th-1', {
      thread: { threadId: 'th-1', projectId: 'proj-1', title: 'T', status: 'waiting' },
      messages: [],
      turnItems: [],
      runtimeRequests: [
        { id: 'req-nofb', threadId: 'th-1', kind: 'command', status: 'pending', supportsFeedback: false },
        { id: 'req-fb', threadId: 'th-1', kind: 'command', status: 'pending', supportsFeedback: true },
      ],
      contextUsage: { status: 'unknown' },
      runIds: [],
      lastSequence: 1,
      synchronized: true,
    });

    await harness.backend.respondRuntimeRequest({
      threadId: 'th-1',
      requestId: 'req-nofb',
      commandId: 'cmd-r1',
      decision: 'decline',
      feedback: 'should be stripped',
    });
    expect(dispatchedCommands[dispatchedCommands.length - 1]).not.toHaveProperty('feedback');

    await harness.backend.respondRuntimeRequest({
      threadId: 'th-1',
      requestId: 'req-fb',
      commandId: 'cmd-r2',
      decision: 'accept',
      feedback: 'not allowed on accept',
    });
    expect(dispatchedCommands[dispatchedCommands.length - 1]).not.toHaveProperty('feedback');

    await harness.backend.respondRuntimeRequest({
      threadId: 'th-1',
      requestId: 'req-fb',
      commandId: 'cmd-r3',
      decision: 'decline',
      feedback: 'Unsafe command',
    });
    expect(dispatchedCommands[dispatchedCommands.length - 1]).toMatchObject({
      type: 'runtime-request.respond',
      decision: 'decline',
      feedback: 'Unsafe command',
    });

    await harness.backend.disconnect();
  });

  it('handles 401 session renewal, live shell/config deltas, inspectPendingWrite states, non-transport failures, and reconnect exhaustion', async () => {
    const dispatchedCommands: Array<Record<string, unknown>> = [];
    let shellAttempt = 0;
    let boundedStatus = 404;
    let boundedHasMsg = false;
    let failDispatchWithServerError = false;
    const exhausted = vi.fn();
    let activeSocket: MockRpcSocket | undefined;

    const sockets: MockRpcSocket[] = [];
    const store = new T3Store();
    const runCli = vi.fn(async (_exe: string, args: string[]) => {
      if (args.includes('issue')) return JSON.stringify({ token: `tok-${runCli.mock.calls.length}`, sessionId: 's-1' });
      return '';
    });
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.endsWith('/api/auth/session')) {
        return new Response(JSON.stringify({ authenticated: true, scopes: ['orchestration:read', 'orchestration:operate'] }), { status: 200 });
      }
      if (url.includes('/api/auth/websocket-ticket')) {
        return new Response(JSON.stringify({ ticket: 'wst-1' }), { status: 200 });
      }
      if (url.includes('/api/orchestration/shell')) {
        shellAttempt++;
        if (shellAttempt === 1) return new Response('', { status: 401 });
        return new Response(JSON.stringify({
          snapshotSequence: 50,
          projects: [{ id: 'proj-1', title: 'R', workspaceRoot: 'E:\\Repo' }],
          threads: [],
        }), { status: 200 });
      }
      if (url.includes('/bounded')) {
        if (boundedStatus !== 200) return new Response('', { status: boundedStatus });
        return new Response(JSON.stringify({
          snapshotSequence: 60,
          projection: {
            thread: { id: 'th-1', status: 'idle' },
            messages: boundedHasMsg ? [{ id: 'msg-x', role: 'user', text: 'ok', streaming: false }] : [],
          },
        }), { status: 200 });
      }
      return new Response('', { status: 404 });
    });

    let connFailCount = 0;
    const auth = new T3AuthManager({ platform: 'linux', runCli, fetcher });
    const backend = new RpcBackend({
      getSettings: () => ({ cliPath: '/usr/bin/t3', provider: 'codex', model: 'gpt-5', modelPresets: '', serverUrl: 'http://127.0.0.1:3773' }),
      auth,
      store,
      fetcher,
      discoverFn: async () => ({
        origin: 'http://127.0.0.1:3773',
        environmentId: 'env-1',
        serverVersion: '0.1.13',
        orchestrationProtocolVersion: 2,
        capabilities: { threadStop: true },
      }),
      discoverCliFn: () => '/usr/bin/t3',
      resolveT3HomeFn: () => '/home/user/.t3',
      createWebSocket: () => {
        const s = new MockRpcSocket();
        sockets.push(s);
        activeSocket = s;
        if (connFailCount > 0) {
          connFailCount--;
          queueMicrotask(() => s.close());
          return s;
        }
        const origSend = s.send.bind(s);
        s.send = (raw: string) => {
          origSend(raw);
          const frame = JSON.parse(raw) as Record<string, unknown>;
          if (frame._tag !== 'Request') return;
          queueMicrotask(() => {
            if (frame.tag === 'server.getConfig') {
              s.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
            } else if (frame.tag === 'orchestration.dispatchCommand') {
              dispatchedCommands.push(frame.payload as Record<string, unknown>);
              if (failDispatchWithServerError) {
                s.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Failure', cause: { _tag: 'Fail', error: { message: 'Invalid workspace' } } } });
              } else {
                s.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { sequence: 55 } } });
              }
            }
          });
        };
        s.open();
        return s;
      },
      onReconnectExhausted: exhausted,
      randomFn: () => 0,
    });

    await backend.connect('E:\\Repo', 'proj-1');
    expect(shellAttempt).toBe(2); // 401 triggered automatic renewal + retry

    // Verify shell stream & config stream live deltas
    const shellReq = activeSocket!.sent.find(f => f.tag === 'orchestration.subscribeShell')!;
    const cfgReq = activeSocket!.sent.find(f => f.tag === 'subscribeServerConfig')!;
    activeSocket!.receive({
      _tag: 'Chunk',
      requestId: shellReq.id,
      values: [{ kind: 'thread.updated', sequence: 52, location: 'active', thread: { id: 'th-live', projectId: 'proj-1', title: 'Live', status: 'idle' } }],
    });
    expect(store.getSnapshot().threads.map(t => t.threadId)).toEqual(['th-live']);
    activeSocket!.receive({
      _tag: 'Chunk',
      requestId: cfgReq.id,
      values: [{ type: 'snapshot', config: { providers: [{ instanceId: 'codex', displayName: 'Codex', enabled: true, installed: true, status: 'ready', models: [] }] } }],
    });
    expect(store.getSnapshot().providers).toHaveLength(1);

    // Mid-thread setters & inspectPendingWrite states
    await backend.setModelSelection('th-live', 'c1', { instanceId: 'codex', model: 'gpt-5' });
    await backend.setRuntimeMode('th-live', 'c2', 'approval-required');
    await backend.setInteractionMode('th-live', 'c3', 'plan');
    await backend.setThreadTag('th-live', 'c3b', 'dca', true);
    expect(dispatchedCommands.map(c => c.type)).toEqual([
      'thread.model-selection.set',
      'thread.runtime-mode.set',
      'thread.interaction-mode.set',
      'thread.tag.set',
    ]);
    expect(dispatchedCommands[3]).toMatchObject({
      threadId: 'th-live',
      commandId: 'c3b',
      tag: 'dca',
      tagged: true,
    });
    await expect(backend.setThreadTag('th-live', 'bad-1', '   ', true)).rejects.toThrow('单行且不超过 64 字符');
    await expect(backend.setThreadTag('th-live', 'bad-2', 'x'.repeat(65), true)).rejects.toThrow('单行且不超过 64 字符');
    await expect(backend.setThreadTag('th-live', 'bad-3', 'line\nbreak', true)).rejects.toThrow('单行且不超过 64 字符');
    expect(dispatchedCommands).toHaveLength(4);

    expect(await backend.inspectPendingWrite('th-1', 'msg-x')).toBe('missing');
    boundedStatus = 500;
    expect(await backend.inspectPendingWrite('th-1', 'msg-x')).toBe('unknown');
    boundedStatus = 200;
    expect(await backend.inspectPendingWrite('th-1', 'msg-x')).toBe('thread-only');
    boundedHasMsg = true;
    expect(await backend.inspectPendingWrite('th-1', 'msg-x')).toBe('committed');

    // Non-transport business error must reject cleanly without UncertainWriteError
    failDispatchWithServerError = true;
    const errPromise = backend.sendMessage({ projectId: 'proj-1', threadId: 'th-live', commandId: 'c4', messageId: 'm4', text: 'hi' });
    await expect(errPromise).rejects.toThrow('Invalid workspace');
    await expect(errPromise).rejects.not.toBeInstanceOf(UncertainWriteError);

    // Exhaust MAX_RECONNECT_ATTEMPTS (5 failures) -> notifies exhausted callback
    vi.useFakeTimers();
    try {
      connFailCount = 10;
      activeSocket!.close();
      await vi.runAllTimersAsync();
      expect(exhausted).toHaveBeenCalledTimes(1);
      expect(exhausted).toHaveBeenCalledWith(
        '与本地 T3 Code 的 RPC 连接连续 5 次未恢复。请确认 T3 Code 已完成启动后点击“重试”。',
        expect.any(Number),
      );
    } finally {
      vi.useRealTimers();
    }
    await backend.disconnect();
  });

  it('honors a superseded Context Pack after thread.create without retaining a pending command', async () => {
    const { backend, sockets } = createHarness();
    await backend.connect('E:\\Repo', 'proj-1');
    try {
      await expect(backend.sendMessage({
        projectId: 'proj-1', commandId: 'obsolete', messageId: 'msg', text: 'stale payload',
        onThreadReady: async () => { throw new LifecycleSupersededError(); },
      })).rejects.toBeInstanceOf(LifecycleSupersededError);
      expect(backend.getPendingThreadIdForCommand('obsolete')).toBeUndefined();
      const commands = sockets[0].sent.filter(frame => frame.tag === 'orchestration.dispatchCommand');
      expect(commands.map(frame => (frame.payload as { type: string }).type)).toEqual(['thread.create']);
    } finally {
      await backend.disconnect();
    }
  });

  it('invokes onThreadReady strictly between thread.create and message.dispatch, and aborts connect cleanly when disconnect races mid-handshake', async () => {
    const order: string[] = [];
    const harness = createHarness({
      socketResponder: (socket, frame) => {
        queueMicrotask(() => {
          if (frame.tag === 'server.getConfig') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
          } else if (frame.tag === 'orchestration.dispatchCommand') {
            const payload = frame.payload as Record<string, unknown>;
            order.push(`dispatch:${String(payload.type)}`);
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { sequence: 300 } } });
          } else if (frame.tag === 'orchestration.subscribeThread') {
            order.push(`subscribe:${String((frame.payload as Record<string, unknown>).threadId)}`);
            socket.receive({
              _tag: 'Chunk',
              requestId: frame.id,
              values: [
                { kind: 'snapshot', snapshotSequence: 299, projection: { thread: { id: (frame.payload as Record<string, unknown>).threadId, status: 'idle' }, messages: [] } },
                { kind: 'synchronized' },
              ],
            });
          }
        });
      },
    });

    await harness.backend.connect('E:\\Repo', 'proj-1');
    const sent = await harness.backend.sendMessage({
      projectId: 'proj-1',
      commandId: 'cmd-seq',
      messageId: 'msg-seq',
      text: 'stream me',
      onThreadReady: async tid => {
        order.push(`onThreadReady:${tid}`);
        await harness.backend.openThread(tid, () => undefined);
      },
    });

    expect(order[0]).toBe('dispatch:thread.create');
    expect(order[1]).toBe(`onThreadReady:${sent.threadId}`);
    expect(order[2]).toBe(`subscribe:${sent.threadId}`);
    expect(order[3]).toBe('dispatch:message.dispatch');
    await harness.backend.disconnect();

    // Race disconnect() while connect() is awaiting discovery -> must reject cancelled cleanly and leave 0 open sockets
    let resolveDiscover!: () => void;
    const socketsCreated: MockRpcSocket[] = [];
    const runCliRace = vi.fn(async (_exe: string, args: string[]) => {
      if (args.includes('issue')) return JSON.stringify({ token: 'tok-race', sessionId: 'sess-race' });
      return '';
    });
    const raceBackend = new RpcBackend({
      getSettings: () => ({ cliPath: '/usr/bin/t3', provider: 'codex', model: 'gpt-5', modelPresets: '' }),
      auth: new T3AuthManager({ platform: 'linux', runCli: runCliRace, fetcher: harness.fetcher }),
      discoverCliFn: () => '/usr/bin/t3',
      resolveT3HomeFn: () => '/home/user/.t3',
      discoverFn: () => new Promise(resolve => {
        resolveDiscover = () => resolve({
          origin: 'http://127.0.0.1:3773',
          environmentId: 'env-1',
          serverVersion: '0.1.13',
          orchestrationProtocolVersion: 2,
          capabilities: {},
        });
      }),
      createWebSocket: () => {
        const s = new MockRpcSocket();
        socketsCreated.push(s);
        return s;
      },
    });
    const connectPromise = raceBackend.connect('E:\\Repo', 'proj-1');
    await raceBackend.disconnect();
    resolveDiscover();
    await expect(connectPromise).rejects.toThrow('取消或替代');
    expect(socketsCreated).toHaveLength(0);
  });

  it('cleans up socket without arming reconnect on initial establishTransport failure and does not revoke session on overlapping connect()', async () => {
    const socketsCreated: MockRpcSocket[] = [];
    const runCli = vi.fn(async (_exe: string, args: string[]) => {
      if (args.includes('issue')) return JSON.stringify({ token: 'tok-init', sessionId: 'sess-init' });
      return '';
    });
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.endsWith('/api/auth/session')) {
        return new Response(JSON.stringify({ authenticated: true, scopes: ['orchestration:read', 'orchestration:operate'] }), { status: 200 });
      }
      if (url.includes('/api/auth/websocket-ticket')) {
        return new Response(JSON.stringify({ ticket: 'wst-1' }), { status: 200 });
      }
      if (url.includes('/api/orchestration/shell')) {
        return new Response('server error', { status: 500 });
      }
      return new Response('{}', { status: 404 });
    });
    const auth = new T3AuthManager({ platform: 'linux', runCli, fetcher });
    const backend = new RpcBackend({
      getSettings: () => ({ cliPath: '/usr/bin/t3', provider: 'codex', model: 'gpt-5', modelPresets: '' }),
      auth,
      fetcher,
      discoverCliFn: () => '/usr/bin/t3',
      resolveT3HomeFn: () => '/home/user/.t3',
      discoverFn: async () => ({
        origin: 'http://127.0.0.1:3773',
        environmentId: 'env-1',
        serverVersion: '0.1.13',
        orchestrationProtocolVersion: 2,
        capabilities: {},
      }),
      createWebSocket: () => {
        const s = new MockRpcSocket();
        socketsCreated.push(s);
        s.open();
        return s;
      },
    });

    await expect(backend.connect('E:\\Repo', 'proj-1')).rejects.toThrow('500');
    expect(socketsCreated).toHaveLength(1);
    expect(socketsCreated[0].closed).toBe(true);
    await new Promise(r => setTimeout(r, 30));
    expect(socketsCreated).toHaveLength(1);

    // Overlapping connect() must NOT call revoke on superseded connect()
    let releaseFirst!: () => void;
    let discoverCount = 0;
    const okFetcher = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.endsWith('/api/auth/session')) {
        return new Response(JSON.stringify({ authenticated: true, scopes: ['orchestration:read', 'orchestration:operate'] }), { status: 200 });
      }
      if (url.includes('/api/auth/websocket-ticket')) {
        return new Response(JSON.stringify({ ticket: 'wst-2' }), { status: 200 });
      }
      if (url.includes('/api/orchestration/shell')) {
        return new Response(JSON.stringify({ snapshotSequence: 1, projects: [], threads: [] }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    const overlapCli = vi.fn(async (_exe: string, args: string[]) => {
      if (args.includes('issue')) {
        await new Promise<void>(resolve => { releaseFirst = resolve; });
        return JSON.stringify({ token: 'tok-shared', sessionId: 'sess-shared' });
      }
      return '';
    });
    const overlapBackend = new RpcBackend({
      getSettings: () => ({ cliPath: '/usr/bin/t3', provider: 'codex', model: 'gpt-5', modelPresets: '' }),
      auth: new T3AuthManager({ platform: 'linux', runCli: overlapCli, fetcher: okFetcher }),
      fetcher: okFetcher,
      discoverCliFn: () => '/usr/bin/t3',
      resolveT3HomeFn: () => '/home/user/.t3',
      discoverFn: async () => {
        discoverCount++;
        if (discoverCount === 2) await new Promise(r => setTimeout(r, 5));
        return {
          origin: 'http://127.0.0.1:3773',
          environmentId: 'env-1',
          serverVersion: '0.1.13',
          orchestrationProtocolVersion: 2,
          capabilities: {},
        };
      },
      createWebSocket: () => {
        const s = new MockRpcSocket();
        const origSend = s.send.bind(s);
        s.send = raw => {
          origSend(raw);
          const f = JSON.parse(raw) as Record<string, unknown>;
          if (f.tag === 'server.getConfig') {
            queueMicrotask(() => s.receive({ _tag: 'Exit', requestId: f.id, exit: { _tag: 'Success', value: { providers: [] } } }));
          }
        };
        s.open();
        return s;
      },
    });
    const p1 = overlapBackend.connect('E:\\Repo', 'proj-1');
    await new Promise(r => setTimeout(r, 1));
    const p2 = overlapBackend.connect('E:\\Repo', 'proj-1');
    await new Promise(r => setTimeout(r, 15));
    releaseFirst();
    await expect(p1).rejects.toThrow('取消或替代');
    await expect(p2).resolves.toBeDefined();
    expect(overlapCli).not.toHaveBeenCalledWith(expect.anything(), expect.arrayContaining(['revoke']), expect.anything(), expect.anything());
    await overlapBackend.disconnect();
  });

  it('fetches bounded snapshot once when initial subscribeThread emits concurrent snapshot-required frames (#22)', async () => {
    let boundedCalls = 0;
    const harness = createHarness({
      boundedOverride: () => {
        boundedCalls++;
        return {
          snapshotSequence: 210,
          projection: {
            thread: { id: 'th-initial', title: 'Initial Resync', status: 'idle', runtimeMode: 'approval-required' },
            messages: [{ id: 'm-init', role: 'assistant', text: 'Loaded via bounded HTTP', streaming: false }],
            turnItems: [],
            runtimeRequests: [],
            runs: [],
          },
        };
      },
      socketResponder: (socket, frame) => {
        queueMicrotask(() => {
          if (frame.tag === 'server.getConfig') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
          }
        });
      },
    });

    await harness.backend.connect('E:\\Repo', 'proj-1');
    const events: Array<{ type: string; text?: string[]; synchronized?: boolean }> = [];
    const sub = await harness.backend.openThread('th-initial', ev => {
      events.push({
        type: ev.type,
        ...(ev.type === 'thread.detail'
          ? { text: ev.detail.messages.map(m => m.text), synchronized: ev.detail.synchronized }
          : {}),
      });
    });

    const sock = harness.sockets[0]!;
    const req = sock.sent.find(f => f.tag === 'orchestration.subscribeThread')!;
    sock.receive({
      _tag: 'Chunk',
      requestId: req.id,
      values: [{ kind: 'snapshot-required' }, { kind: 'snapshot-required' }],
    });

    await vi.waitFor(() => {
      expect(events.some(e => e.type === 'thread.detail' && e.synchronized === true)).toBe(true);
    });
    expect(boundedCalls).toBe(1);
    const lastDetail = events.filter(e => e.type === 'thread.detail').at(-1);
    expect(lastDetail?.text).toEqual(['Loaded via bounded HTTP']);
    sub.unsubscribe();
    await harness.backend.disconnect();
  });

  it('preserves monotonic lastSequence and newer WS events when delayed HTTP bounded snapshot resolves (#23)', async () => {
    let releaseBounded!: () => void;
    const boundedPromise = new Promise<void>(resolve => {
      releaseBounded = resolve;
    });
    const subPayloads: Array<Record<string, unknown>> = [];
    const sockets: MockRpcSocket[] = [];
    const store = new T3Store();
    const runCli = vi.fn(async (_exe: string, args: string[]) => {
      if (args.includes('issue')) return JSON.stringify({ token: 'tok-live', sessionId: 'sess-1' });
      return '';
    });
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.endsWith('/api/auth/session')) {
        return new Response(JSON.stringify({ authenticated: true, scopes: ['orchestration:read', 'orchestration:operate'] }), { status: 200 });
      }
      if (url.includes('/api/auth/websocket-ticket')) {
        return new Response(JSON.stringify({ ticket: 'wst-1' }), { status: 200 });
      }
      if (url.includes('/api/orchestration/shell')) {
        return new Response(JSON.stringify({
          snapshotSequence: 100,
          projects: [{ id: 'proj-1', title: 'Repo', workspaceRoot: 'E:\\Repo' }],
          threads: [{ id: 'th-1', title: 'T', projectId: 'proj-1', status: 'idle' }],
        }), { status: 200 });
      }
      if (url.includes('/bounded')) {
        await boundedPromise;
        return new Response(JSON.stringify({
          snapshotSequence: 150,
          projection: {
            thread: { id: 'th-1', title: 'T', status: 'running' },
            messages: [
              { id: 'm-120', role: 'user', text: 'Caught up 120', streaming: false },
            ],
            turnItems: [],
            runtimeRequests: [],
            runs: [],
          },
        }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const backend = new RpcBackend({
      getSettings: () => ({ cliPath: '/usr/bin/t3', provider: 'codex', model: 'gpt-5', modelPresets: '', serverUrl: 'http://127.0.0.1:3773' }),
      auth: new T3AuthManager({ platform: 'linux', runCli, fetcher }),
      store,
      fetcher,
      discoverFn: async () => ({
        origin: 'http://127.0.0.1:3773',
        environmentId: 'env-1',
        serverVersion: '0.1.13',
        orchestrationProtocolVersion: 2,
        capabilities: {},
      }),
      discoverCliFn: () => '/usr/bin/t3',
      resolveT3HomeFn: () => '/home/user/.t3',
      realpathFn: async p => p,
      createWebSocket: () => {
        const s = new MockRpcSocket();
        const origSend = s.send.bind(s);
        s.send = raw => {
          origSend(raw);
          const frame = JSON.parse(raw) as Record<string, unknown>;
          if (frame._tag !== 'Request') return;
          if (frame.tag === 'orchestration.subscribeThread') {
            subPayloads.push(frame.payload as Record<string, unknown>);
          }
          if (frame.tag === 'server.getConfig') {
            queueMicrotask(() => s.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } }));
          }
        };
        sockets.push(s);
        s.open();
        return s;
      },
      randomFn: () => 0.5,
    });

    await backend.connect('E:\\Repo', 'proj-1');
    const seenSequences: number[] = [];
    let latestMessageIds: string[] = [];
    const sub = await backend.openThread('th-1', ev => {
      if (ev.type === 'thread.detail') {
        seenSequences.push(ev.detail.lastSequence);
        latestMessageIds = ev.detail.messages.map(m => m.id);
      }
    });

    const sock0 = sockets[0]!;
    const subReq = sock0.sent.find(f => f.tag === 'orchestration.subscribeThread')!;
    sock0.receive({
      _tag: 'Chunk',
      requestId: subReq.id,
      values: [
        { kind: 'snapshot', snapshotSequence: 100, projection: { thread: { id: 'th-1', status: 'running' }, messages: [] } },
        { kind: 'snapshot-required' },
      ],
    });
    await vi.waitFor(() => expect(fetcher.mock.calls.some(c => String(c[0]).includes('/bounded'))).toBe(true));

    // Newer WS event seq 151 arrives while HTTP bounded snapshot (seq 150) is still in flight
    sock0.receive({
      _tag: 'Chunk',
      requestId: subReq.id,
      values: [
        { kind: 'event', sequence: 151, event: { id: 'ev-151', type: 'message.created', payload: { id: 'm-151', role: 'assistant', text: 'Newer 151', streaming: false } } },
      ],
    });
    expect(seenSequences).toEqual([100, 151]);

    // Delayed HTTP snapshot 150 resolves without m-151 -> must merge m-120 + m-151 and stay at sequence 151
    releaseBounded();
    await vi.waitFor(() => expect(latestMessageIds).toContain('m-120'));
    expect(seenSequences).toEqual([100, 151, 151]);
    expect(latestMessageIds).toEqual(['m-120', 'm-151']);

    // Reconnect after resync uses latest sequence 151
    vi.useFakeTimers();
    try {
      sock0.close();
      await vi.advanceTimersByTimeAsync(1500);
      await vi.waitFor(() => expect(sockets).toHaveLength(2));
      expect(subPayloads.at(-1)?.afterSequence).toBe(151);
    } finally {
      vi.useRealTimers();
    }

    sub.unsubscribe();
    await backend.disconnect();
  });

  it('emits recoverable thread error when subscribeThread fails while WS remains open, but stays silent on unsubscribe and disconnect (#24)', async () => {
    let rejectSubscribe = true;
    const harness = createHarness({
      socketResponder: (socket, frame) => {
        queueMicrotask(() => {
          if (frame.tag === 'server.getConfig') {
            socket.receive({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { providers: [] } } });
            return;
          }
          if (frame.tag === 'orchestration.subscribeThread') {
            if (rejectSubscribe) {
              socket.receive({
                _tag: 'Exit',
                requestId: frame.id,
                exit: { _tag: 'Failure', cause: { _tag: 'Fail', error: { message: 'Thread access denied' } } },
              });
              return;
            }
            socket.receive({
              _tag: 'Chunk',
              requestId: frame.id,
              values: [
                { kind: 'snapshot', snapshotSequence: 300, projection: { thread: { id: 'th-rej', status: 'idle' }, messages: [{ id: 'm1', role: 'assistant', text: 'Recovered ok', streaming: false }] } },
                { kind: 'synchronized' },
              ],
            });
          }
        });
      },
    });

    await harness.backend.connect('E:\\Repo', 'proj-1');
    const events: Array<{ type: string; message?: string; text?: string[] }> = [];
    const sub1 = await harness.backend.openThread('th-rej', ev => {
      events.push({
        type: ev.type,
        ...(ev.type === 'error' ? { message: ev.message } : {}),
        ...(ev.type === 'thread.detail' ? { text: ev.detail.messages.map(m => m.text) } : {}),
      });
    });

    await vi.waitFor(() => expect(events.some(e => e.type === 'error')).toBe(true));
    expect(events[0]).toEqual({ type: 'error', message: 'Thread access denied' });
    // WS stays alive and usable for other calls
    await expect(harness.backend.getProviders(false)).resolves.toEqual([]);

    // Retry opening the thread succeeds when server stops rejecting
    rejectSubscribe = false;
    sub1.unsubscribe();
    const retryEvents: Array<{ type: string; message?: string; text?: string[] }> = [];
    const sub2 = await harness.backend.openThread('th-rej', ev => {
      retryEvents.push({
        type: ev.type,
        ...(ev.type === 'error' ? { message: ev.message } : {}),
        ...(ev.type === 'thread.detail' ? { text: ev.detail.messages.map(m => m.text) } : {}),
      });
    });
    await vi.waitFor(() => expect(retryEvents.some(e => e.type === 'thread.detail')).toBe(true));
    expect(retryEvents.at(-1)?.text).toEqual(['Recovered ok']);

    // Active unsubscribe & unexpected socket close must NOT emit spurious error events
    sub2.unsubscribe();
    const sub3Events: Array<{ type: string }> = [];
    await harness.backend.openThread('th-clean', ev => sub3Events.push({ type: ev.type }));
    await flushMicrotasks();
    harness.sockets[0]!.close();
    await flushMicrotasks();
    expect(sub3Events.some(e => e.type === 'error')).toBe(false);

    await harness.backend.disconnect();
  });

  it('transitions store connectionPhase to reconnecting on WS drop and back to connected-rpc after reconnect (#9)', async () => {
    const harness = createHarness();
    const caps = await harness.backend.connect('E:\\Repo', 'proj-1');
    harness.store.setConnection('connected-rpc', caps);
    expect(harness.store.getSnapshot().connectionPhase).toBe('connected-rpc');

    const phases: string[] = [];
    const unsub = harness.store.subscribe(s => phases.push(s.connectionPhase));

    vi.useFakeTimers();
    try {
      harness.sockets[0]!.close();
      await vi.waitFor(() => expect(harness.store.getSnapshot().connectionPhase).toBe('reconnecting'));
      expect(harness.store.getSnapshot().connectionError).toContain('连接中断，正在重连');

      await vi.advanceTimersByTimeAsync(1500);
      await vi.waitFor(() => expect(harness.store.getSnapshot().connectionPhase).toBe('connected-rpc'));
      expect(harness.store.getSnapshot().connectionError).toBeUndefined();
      expect(phases).toContain('reconnecting');
      expect(phases.at(-1)).toBe('connected-rpc');
    } finally {
      vi.useRealTimers();
      unsub();
    }

    await harness.backend.disconnect();
  });
});

async function reconnect(backend: RpcBackend, sockets: MockRpcSocket[]): Promise<void> {
  const epoch = backend.getConnectionEpoch();
  const count = sockets.length;
  vi.useFakeTimers();
  try {
    sockets[count - 1].close();
    await vi.advanceTimersByTimeAsync(1500);
    expect(sockets).toHaveLength(count + 1);
    expect(sockets[count].sent.some(frame => frame.tag === 'orchestration.subscribeShell')).toBe(true);
    expect(backend.getConnectionEpoch()).toBe(epoch);
  } finally {
    vi.useRealTimers();
  }
}

function flushMicrotasks(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 10));
}
