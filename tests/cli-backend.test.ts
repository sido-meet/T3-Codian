import { describe, expect, it, vi } from 'vitest';
import { CLI_BACKEND_CAPABILITIES } from '../src/t3/backend';
import { CliBackend } from '../src/t3/cli-backend';

describe('CliBackend', () => {
  it('connects via CLI check, exposes configured providers/reasoning presets, and disconnects cleanly', async () => {
    const signals: AbortSignal[] = [];
    const runner = vi.fn(async (args: string[]) => {
      if (args[1] === 'list') return [{ threadId: 'th-1', title: 'Alpha', status: 'idle', projectId: 'proj-1' }];
      return {};
    });
    const backend = new CliBackend({
      getSettings: () => ({
        cliPath: 't3',
        provider: 'codex',
        model: 'gpt-6.2-sol',
        modelPresets: 'codex | gpt-6.2-sol | reasoningEffort=low\ncodex | gpt-6.2-sol | reasoningEffort=high\nclaudeAgent | claude-sonnet-5-5 | effort=medium',
      }),
      createRunner: (_path, signal) => {
        signals.push(signal);
        return runner;
      },
    });

    const caps = await backend.connect('/ws/proj', 'proj-1');
    expect(caps).toEqual(CLI_BACKEND_CAPABILITIES);
    expect(await backend.listThreads('proj-1')).toHaveLength(1);

    const providers = await backend.getProviders();
    expect(providers).toHaveLength(2);
    expect(providers[0].instanceId).toBe('codex');
    expect(providers[0].models[0].reasoningOption?.options?.map(o => o.id)).toEqual(['low', 'high']);
    expect(providers[0].quota.status).toBe('unsupported');

    await backend.disconnect();
    expect(signals[0].aborted).toBe(true);
  });

  it('polls active threads, emits errors gracefully, sends messages, and rejects unsupported RPC-only actions', async () => {
    vi.useFakeTimers();
    try {
      let showCalls = 0;
      const backend = new CliBackend({
        pollIntervalMs: 500,
        getSettings: () => ({ cliPath: 't3', provider: 'codex', model: 'gpt-6.2-sol', modelPresets: '' }),
        createRunner: () => async (args: string[]) => {
          if (args[1] === 'start') return { threadId: 'th-new', runId: 'run-1' };
          if (args[1] === 'show') {
            showCalls++;
            if (showCalls === 1) {
              return { thread: { threadId: 'th-new', title: 'New', status: 'running' }, messages: [{ role: 'user', text: 'hi' }] };
            }
            if (showCalls === 2) {
              return { thread: { threadId: 'th-new', title: 'New', status: 'completed' }, messages: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'done' }] };
            }
            throw new Error('read err');
          }
          return [];
        },
      });

      const sent = await backend.sendMessage({
        projectId: 'proj-1',
        commandId: 'c1',
        messageId: 'm1',
        text: 'hello',
        modelSelection: { instanceId: 'codex', model: 'gpt-6.2-sol', options: [{ id: 'reasoningEffort', value: 'high' }] },
      });
      expect(sent).toEqual({ threadId: 'th-new', runId: 'run-1' });

      const events: unknown[] = [];
      const sub = await backend.openThread('th-new', ev => events.push(ev));
      expect(events).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(500);
      expect(events).toHaveLength(2);
      sub.unsubscribe();

      const errEvents: unknown[] = [];
      await backend.openThread('th-new', ev => errEvents.push(ev));
      expect(errEvents[0]).toEqual({ type: 'error', message: 'read err' });

      await expect(backend.stopThread()).rejects.toThrow('CLI 降级模式');
      await expect(backend.setModelSelection()).rejects.toThrow('CLI 降级模式');
      await expect(backend.setRuntimeMode()).rejects.toThrow('CLI 降级模式');
      await expect(backend.setInteractionMode()).rejects.toThrow('CLI 降级模式');
      await expect(backend.respondRuntimeRequest({ threadId: 't', requestId: 'r', commandId: 'c', decision: 'decline' })).rejects.toThrow('CLI 降级模式');
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back to workspacePath when projectId is empty and kicks dormant openThread pollers on Turn 2 sendMessage', async () => {
    const startProjects: string[] = [];
    let turn = 1;
    let showPhase = 0;
    const runner = vi.fn(async (args: string[]) => {
      if (args[1] === 'list') return [];
      if (args[1] === 'start') {
        startProjects.push(args[args.length - 2]!);
        return { threadId: 'th-turn', runId: 'run-1' };
      }
      if (args[1] === 'send') {
        turn = 2;
        showPhase = 0;
        return { threadId: 'th-turn', runId: 'run-2' };
      }
      if (args[1] === 'show') {
        showPhase++;
        return {
          thread: { threadId: 'th-turn', title: 'Multi Turn', status: 'completed' },
          messages: turn === 1
            ? [{ role: 'user', text: 'p1' }, { role: 'assistant', text: 'a1' }]
            : [{ role: 'user', text: 'p1' }, { role: 'assistant', text: 'a1' }, { role: 'user', text: 'p2' }, { role: 'assistant', text: 'a2' }],
        };
      }
      return [];
    });

    const backend = new CliBackend({
      pollIntervalMs: 500,
      getSettings: () => ({ cliPath: 't3', provider: 'codex', model: 'gpt-6.2-sol', modelPresets: '' }),
      createRunner: () => runner,
    });
    await backend.connect('E:\\FallbackWorkspace', '');

    const t1 = await backend.sendMessage({ projectId: '', commandId: 'c1', messageId: 'm1', text: 'p1' });
    expect(t1.threadId).toBe('th-turn');
    expect(startProjects[0]).toBe('E:\\FallbackWorkspace');

    const details: Array<{ msgCount: number }> = [];
    const sub = await backend.openThread('th-turn', ev => {
      if (ev.type === 'thread.detail') details.push({ msgCount: ev.detail.messages.length });
    });
    expect(details).toEqual([{ msgCount: 2 }]);

    // Turn 2 on the same thread immediately wakes existing dormant poller even though status was 'completed'
    await backend.sendMessage({ projectId: '', threadId: 'th-turn', commandId: 'c2', messageId: 'm2', text: 'p2' });
    await vi.waitFor(() => expect(details.at(-1)?.msgCount).toBe(4));
    expect(showPhase).toBeGreaterThanOrEqual(1);

    // M2/H3 checks: disconnect aborts all openThread pollers, grace polling catches delayed Turn 2 transition, and verifyWorkspaceProjectBinding catches mismatched projectId
    vi.useFakeTimers();
    try {
      let readCount = 0;
      const graceBackend = new CliBackend({
        pollIntervalMs: 400,
        getSettings: () => ({ cliPath: 't3', provider: 'codex', model: 'gpt-6.2-sol', modelPresets: '' }),
        createRunner: () => async (args: string[]) => {
          if (args[1] === 'send') return { threadId: 'th-g', runId: 'run-g2' };
          if (args[1] === 'show') {
            readCount++;
            if (readCount <= 2) {
              return { thread: { threadId: 'th-g', title: 'Grace', status: 'completed' }, messages: [{ role: 'user', text: '1' }, { role: 'assistant', text: 'a1' }] };
            }
            return { thread: { threadId: 'th-g', title: 'Grace', status: 'completed', latestRunId: 'run-g2' }, messages: [{ role: 'user', text: '1' }, { role: 'assistant', text: 'a1' }, { role: 'user', text: '2' }, { role: 'assistant', text: 'a2' }] };
          }
          return [];
        },
      });
      const counts: number[] = [];
      await graceBackend.openThread('th-g', ev => {
        if (ev.type === 'thread.detail') counts.push(ev.detail.messages.length);
      });
      expect(counts).toEqual([2]);
      await graceBackend.sendMessage({ projectId: 'p', threadId: 'th-g', commandId: 'c3', messageId: 'm3', text: '2' });
      await vi.advanceTimersByTimeAsync(450);
      expect(counts.at(-1)).toBe(4);
      await graceBackend.disconnect();
    } finally {
      vi.useRealTimers();
    }

    await backend.disconnect();
    sub.unsubscribe();

    const mismatchBackend = new CliBackend({
      getSettings: () => ({ cliPath: 't3', provider: 'codex', model: 'gpt-6.2-sol', modelPresets: '' }),
      createRunner: () => async (args: string[]) => {
        if (args[1] === 'list') return [{ threadId: 't-x', title: 'X', status: 'idle', projectId: 'other-proj' }];
        return {};
      },
    });
    await mismatchBackend.connect('E:\\OutsideWorkspace', 'vault-proj-id');
    await expect(mismatchBackend.verifyWorkspaceProjectBinding('vault-proj-id')).rejects.toThrow('其他项目');
    await mismatchBackend.disconnect();
  });

  it('continues bounded grace polling when a newly created thread reads stale idle before reflecting runId (#20)', async () => {
    vi.useFakeTimers();
    try {
      let showCount = 0;
      const backend = new CliBackend({
        pollIntervalMs: 400,
        getSettings: () => ({ cliPath: 't3', provider: 'codex', model: 'gpt-6.2-sol', modelPresets: '' }),
        createRunner: () => async (args: string[]) => {
          if (args[1] === 'start') return { threadId: 'th-fresh', runId: 'run-fresh' };
          if (args[1] === 'show') {
            showCount++;
            if (showCount === 1) {
              return { thread: { threadId: 'th-fresh', title: 'Fresh', status: 'idle' }, messages: [] };
            }
            return {
              thread: { threadId: 'th-fresh', title: 'Fresh', status: 'completed', latestRunId: 'run-fresh' },
              messages: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'fresh reply' }],
            };
          }
          return [];
        },
      });

      const sent = await backend.sendMessage({ projectId: 'proj-1', commandId: 'c1', messageId: 'm1', text: 'hi' });
      expect(sent).toEqual({ threadId: 'th-fresh', runId: 'run-fresh' });

      const details: Array<{ status: string; texts: string[] }> = [];
      const sub = await backend.openThread('th-fresh', ev => {
        if (ev.type === 'thread.detail') {
          details.push({ status: ev.detail.thread.status, texts: ev.detail.messages.map(m => m.text) });
        }
      });
      expect(details).toHaveLength(1);
      expect(details[0]?.status).toBe('idle');

      await vi.advanceTimersByTimeAsync(450);
      expect(details).toHaveLength(2);
      expect(details[1]).toEqual({ status: 'completed', texts: ['hi', 'fresh reply'] });
      sub.unsubscribe();

      // Bounded cap when thread permanently stays idle without observing runId
      let staleReads = 0;
      const staleBackend = new CliBackend({
        pollIntervalMs: 400,
        getSettings: () => ({ cliPath: 't3', provider: 'codex', model: 'gpt-6.2-sol', modelPresets: '' }),
        createRunner: () => async (args: string[]) => {
          if (args[1] === 'start') return { threadId: 'th-stale', runId: 'run-missing' };
          if (args[1] === 'show') {
            staleReads++;
            return { thread: { threadId: 'th-stale', title: 'Stale', status: 'idle' }, messages: [] };
          }
          return [];
        },
      });
      await staleBackend.sendMessage({ projectId: 'proj-1', commandId: 'c2', messageId: 'm2', text: 'hi' });
      const staleSub = await staleBackend.openThread('th-stale', () => undefined);
      await vi.advanceTimersByTimeAsync(5000);
      expect(staleReads).toBeLessThanOrEqual(4);
      expect(staleReads).toBeGreaterThan(1);
      staleSub.unsubscribe();
      await backend.disconnect();
      await staleBackend.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries transient read errors with bounded cap for active CLI threads and stops cleanly on unsubscribe (#21)', async () => {
    vi.useFakeTimers();
    try {
      // 1. Single transient error while running recovers and delivers completed snapshot
      let call = 0;
      const events: unknown[] = [];
      const backend = new CliBackend({
        pollIntervalMs: 400,
        getSettings: () => ({ cliPath: 't3', provider: 'codex', model: 'gpt-6.2-sol', modelPresets: '' }),
        createRunner: () => async (args: string[]) => {
          if (args[1] !== 'show') return [];
          call++;
          if (call === 1) {
            return { thread: { threadId: 'th-r', title: 'Retry', status: 'running' }, messages: [{ role: 'user', text: 'q' }] };
          }
          if (call === 2) {
            throw new Error('temporary read timeout');
          }
          return {
            thread: { threadId: 'th-r', title: 'Retry', status: 'completed' },
            messages: [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'recovered answer' }],
          };
        },
      });
      const sub1 = await backend.openThread('th-r', ev => events.push(ev));
      expect(events).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(400);
      expect(events.some(e => (e as { type: string }).type === 'error')).toBe(false);
      await vi.advanceTimersByTimeAsync(400);
      expect(events).toHaveLength(2);
      expect((events[1] as { type: string; detail: { thread: { status: string }; messages: Array<{ text: string }> } }).detail.thread.status).toBe('completed');
      expect((events[1] as { detail: { messages: Array<{ text: string }> } }).detail.messages[1]?.text).toBe('recovered answer');
      sub1.unsubscribe();
      await backend.disconnect();

      // 2. Persistent failures emit error after bounded retries and stop polling
      let persistentCalls = 0;
      const errEvents: unknown[] = [];
      const persistentBackend = new CliBackend({
        pollIntervalMs: 300,
        getSettings: () => ({ cliPath: 't3', provider: 'codex', model: 'gpt-6.2-sol', modelPresets: '' }),
        createRunner: () => async (args: string[]) => {
          if (args[1] !== 'show') return [];
          persistentCalls++;
          if (persistentCalls === 1) {
            return { thread: { threadId: 'th-fail', title: 'Fail', status: 'running' }, messages: [] };
          }
          throw new Error('persistent failure');
        },
      });
      const sub2 = await persistentBackend.openThread('th-fail', ev => errEvents.push(ev));
      await vi.advanceTimersByTimeAsync(5000);
      expect(persistentCalls).toBe(5); // 1 initial + 3 retries + 1 terminal failure
      expect(errEvents.at(-1)).toEqual({ type: 'error', message: 'persistent failure' });
      const countAtStop = persistentCalls;
      await vi.advanceTimersByTimeAsync(3000);
      expect(persistentCalls).toBe(countAtStop);
      sub2.unsubscribe();
      await persistentBackend.disconnect();

      // 3. Unsubscribing while retry timer is pending stops all further CLI reads
      let cancelCalls = 0;
      const cancelBackend = new CliBackend({
        pollIntervalMs: 300,
        getSettings: () => ({ cliPath: 't3', provider: 'codex', model: 'gpt-6.2-sol', modelPresets: '' }),
        createRunner: () => async (args: string[]) => {
          if (args[1] !== 'show') return [];
          cancelCalls++;
          if (cancelCalls === 1) {
            return { thread: { threadId: 'th-c', title: 'Cancel', status: 'running' }, messages: [] };
          }
          throw new Error('transient');
        },
      });
      const sub3 = await cancelBackend.openThread('th-c', () => undefined);
      await vi.advanceTimersByTimeAsync(300);
      expect(cancelCalls).toBe(2);
      sub3.unsubscribe();
      await vi.advanceTimersByTimeAsync(3000);
      expect(cancelCalls).toBe(2);
      await cancelBackend.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });
});
