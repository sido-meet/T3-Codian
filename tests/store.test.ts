import { describe, expect, it, vi } from 'vitest';
import { DISCONNECTED_RPC_CAPABILITIES, type ThreadDetail } from '../src/t3/backend';
import { createRequestToken } from '../src/t3/lifecycle';
import { T3Store } from '../src/t3/store';

function makeDetail(threadId: string): ThreadDetail {
  return {
    thread: { threadId, title: `Thread ${threadId}`, status: 'ready' },
    messages: [],
    turnItems: [],
    runtimeRequests: [],
    contextUsage: { status: 'unknown' },
    runIds: [],
    lastSequence: 5,
    synchronized: true,
  };
}

describe('T3Store', () => {
  it('clears stale projections atomically on disconnect and keeps pending writes', () => {
    const store = new T3Store();
    store.setConnection('connected-rpc', { ...DISCONNECTED_RPC_CAPABILITIES, supportsStreaming: true });
    store.setThreads([makeDetail('old').thread]);
    store.setThreadDetail('old', makeDetail('old'));
    store.setOlderSettled({ before: 'old', asOfSequence: 5, count: 1 });
    store.upsertPendingDispatch({
      commandId: 'cmd', messageId: 'msg', projectId: 'p', text: 'once', status: 'uncertain', createdAt: 1,
    });
    store.setConnection('reconnecting');
    expect(store.getSnapshot().threads).toHaveLength(1);
    const listener = vi.fn();
    store.subscribe(listener);
    store.setConnection('disconnected', undefined, 'offline');
    expect(listener).toHaveBeenCalledOnce();
    expect(store.getSnapshot()).toMatchObject({
      connectionPhase: 'disconnected', connectionError: 'offline', capabilities: DISCONNECTED_RPC_CAPABILITIES,
      threads: [], activeThreadDetails: new Map(), olderSettled: undefined,
    });
    expect(store.getSnapshot().pendingDispatches.get('cmd')?.status).toBe('uncertain');
  });

  it('initializes with idle RPC defaults and notifies subscribers on updates until unsubscribed', () => {
    const store = new T3Store();
    expect(store.getSnapshot().connectionPhase).toBe('idle');
    expect(store.getSnapshot().capabilities).toEqual(DISCONNECTED_RPC_CAPABILITIES);

    const listener = vi.fn();
    const unsub = store.subscribe(listener);

    store.setConnection('connected-rpc', { ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc', supportsStreaming: true });
    expect(store.getSnapshot().connectionPhase).toBe('connected-rpc');
    expect(store.getSnapshot().capabilities.supportsStreaming).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    unsub();
    store.setThreads([{ threadId: 't1', title: 'T1', status: 'idle' }]);
    expect(listener).toHaveBeenCalledTimes(1);

    store.setConnection('connected-rpc', { ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' }, undefined, '0.1.19-nightly.20261228.6952');
    expect(store.getSnapshot().connectionServerVersion).toBe('0.1.19-nightly.20261228.6952');
  });

  it('clears runtime diagnostics when the connection is no longer active', () => {
    const store = new T3Store();
    store.setConnection('connected-rpc', { ...DISCONNECTED_RPC_CAPABILITIES, mode: 'rpc' }, undefined, '0.1.19');
    expect(store.getSnapshot().connectionServerVersion).toBe('0.1.19');

    store.setConnection('disconnected', undefined, 'offline');
    expect(store.getSnapshot().connectionServerVersion).toBeUndefined();
  });

  it('tracks active thread details and pending dispatches independently and supports reset', () => {
    const store = new T3Store();
    store.setThreadDetail('t1', makeDetail('t1'));
    store.setThreadDetail('t2', makeDetail('t2'));
    expect(store.getSnapshot().activeThreadDetails.size).toBe(2);

    store.removeThreadDetail('t1');
    store.removeThreadDetail('missing');
    expect(store.getSnapshot().activeThreadDetails.has('t1')).toBe(false);
    expect(store.getSnapshot().activeThreadDetails.has('t2')).toBe(true);

    store.upsertPendingDispatch({
      commandId: 'cmd-1',
      messageId: 'msg-1',
      projectId: 'proj-1',
      text: 'hello',
      status: 'sending',
      createdAt: 100,
    });
    expect(store.getSnapshot().pendingDispatches.get('cmd-1')?.status).toBe('sending');

    // Reset without clearDispatches preserves uncertain/in-flight recovery records
    store.reset(false);
    expect(store.getSnapshot().activeThreadDetails.size).toBe(0);
    expect(store.getSnapshot().pendingDispatches.size).toBe(1);

    store.clearPendingDispatch('missing');
    store.clearPendingDispatch('cmd-1');
    expect(store.getSnapshot().pendingDispatches.size).toBe(0);

    store.upsertPendingDispatch({
      commandId: 'cmd-2',
      messageId: 'msg-2',
      projectId: 'proj-1',
      text: 'hi',
      status: 'uncertain',
      createdAt: 200,
    });
    store.reset(true);
    expect(store.getSnapshot().pendingDispatches.size).toBe(0);
  });

  it('ignores a terminal update from an older request token', () => {
    const store = new T3Store();
    const oldToken = createRequestToken(1, 'thread-1', 'cmd-1', 'msg-old');
    const currentToken = createRequestToken(2, 'thread-1', 'cmd-1', 'msg-new');

    store.upsertPendingDispatch({
      commandId: 'cmd-1',
      messageId: 'msg-old',
      projectId: 'proj-1',
      text: 'old',
      status: 'sending',
      createdAt: 100,
      token: oldToken,
    });
    store.upsertPendingDispatch({
      commandId: 'cmd-1',
      messageId: 'msg-new',
      projectId: 'proj-1',
      text: 'new',
      status: 'sending',
      createdAt: 200,
      token: currentToken,
    });
    store.upsertPendingDispatch({
      commandId: 'cmd-1',
      messageId: 'msg-old',
      projectId: 'proj-1',
      text: 'old completion',
      status: 'uncertain',
      createdAt: 300,
      token: oldToken,
    });

    expect(store.clearPendingDispatchIfCurrent(oldToken)).toBe(false);
    expect(store.getSnapshot().pendingDispatches.get('cmd-1')?.messageId).toBe('msg-new');
    expect(store.clearPendingDispatchIfCurrent(currentToken)).toBe(true);
    expect(store.getSnapshot().pendingDispatches.has('cmd-1')).toBe(false);
  });
});
