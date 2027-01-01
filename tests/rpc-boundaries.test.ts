import { describe, expect, it } from 'vitest';
import { RpcBackend, UncertainWriteError } from '../src/t3/rpc-backend';
import { buildMessageDispatchCommand, buildThreadStopCommand, UncertainWriteError as ServiceError } from '../src/t3/rpc-thread-service';

describe('RPC phase-two boundaries', () => {
  it('keeps explicit target IDs in dispatchMode and local guards off the wire', () => {
    const input = { commandId: 'cmd', messageId: 'message', text: 'follow up', expectedRunId: 'run-1' };
    const command = buildMessageDispatchCommand({
      ...input, dispatchMode: { type: 'steer_active', targetRunId: 'run-1' },
    }, 'thread');
    expect(command).toMatchObject({
      type: 'message.dispatch', threadId: 'thread',
      dispatchMode: { type: 'steer_active', targetRunId: 'run-1' },
    });
    expect(command).not.toHaveProperty('expectedRunId');
    const queued = buildMessageDispatchCommand({
      ...input, explicitQueue: true, dispatchMode: { type: 'queue_after_active' },
    }, 'thread');
    expect(queued).toMatchObject({ explicitQueue: true, dispatchMode: { type: 'queue_after_active' } });
    expect(queued).not.toHaveProperty('deliveryIntent');
  });

  it('uses a targeted interrupt for a run and thread.stop for thread-wide stop', () => {
    expect(buildThreadStopCommand('thread', 'cmd', 'run-1')).toMatchObject({
      type: 'run.interrupt', threadId: 'thread', commandId: 'cmd', runId: 'run-1', holdQueue: true,
    });
    const stop = buildThreadStopCommand('thread', 'cmd');
    expect(stop.type).toBe('thread.stop');
    expect(stop).not.toHaveProperty('runId');
  });

  it('invalidates callbacks from replaced sessions and preserves facade error identity', async () => {
    const backend = new RpcBackend({ getSettings: () => ({ provider: '', model: '', modelPresets: '', cliPath: '' }) });
    const epoch = backend.getConnectionEpoch();
    await backend.disconnect();
    expect(backend.getConnectionEpoch()).toBeGreaterThan(epoch);
    expect(new ServiceError('uncertain')).toBeInstanceOf(UncertainWriteError);
  });
});
