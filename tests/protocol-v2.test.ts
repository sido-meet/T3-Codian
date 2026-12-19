import { describe, expect, it } from 'vitest';
import {
  extractContextUsage,
  parseProviderQuota,
  parseOlderSettledPage,
  parseServerProviders,
  parseShellSnapshot,
  parseThreadSnapshot,
  parseV2Thread,
  reduceThreadStreamItem,
  type ThreadStreamAccumulator,
} from '../src/t3/protocol-v2';

describe('protocol-v2 normalizers', () => {
  it('parses provider descriptors across codex, claudeAgent, antigravity, and disabled providers', () => {
    const providers = parseServerProviders([
      {
        instanceId: 'codex',
        driver: 'codex',
        displayName: 'Codex',
        enabled: true,
        installed: true,
        status: 'ready',
        reportsContextWindow: true,
        supportedRuntimeModes: ['approval-required', 'full-access'],
        showInteractionModeToggle: true,
        skills: [{ name: 'review', description: 'Review code', scope: 'workspace', enabled: true }],
        slashCommands: [{ name: 'test', description: 'Run tests', input: { hint: 'file' } }],
        workspaceSnapshots: [{ cwd: 'E:\\Repo', skills: [{}], slashCommands: [{}, {}] }],
        usageLimits: { checkedAt: '2026-11-28T03:00:00Z', unavailable: { reason: 'unsupported' }, windows: [] },
        optionDescriptors: [
          {
            id: 'reasoningEffort',
            type: 'select',
            label: 'Reasoning',
            options: [{ id: 'low', label: 'Low' }, { id: 'high', label: 'High', isDefault: true }],
          },
          { id: 'serviceTier', type: 'select', label: 'Tier', options: [{ id: 'fast', label: 'Fast' }] },
        ],
        models: [{ slug: 'gpt-5', name: 'GPT 5', isDefault: true }],
      },
      {
        instanceId: 'claudeAgent',
        driver: 'claudeAgent',
        displayName: 'Claude',
        enabled: true,
        installed: true,
        status: 'ready',
        reportsContextWindow: true,
        supportedRuntimeModes: ['approval-required'],
        showInteractionModeToggle: true,
        usageLimits: {
          checkedAt: '2026-11-28T03:00:00Z',
          windows: [{ id: 'w1', kind: 'session', label: '5h', usedPercent: 120, resetsAt: '2026-11-28T08:00:00Z', windowDurationMins: 300 }],
        },
        models: [{
          slug: 'claude-sonnet',
          name: 'Sonnet',
          capabilities: {
            optionDescriptors: [
              { id: 'effort', type: 'select', label: 'Reasoning', options: [{ id: 'ultrathink', label: 'Ultra' }] },
              { id: 'fastMode', type: 'boolean', label: 'Fast', currentValue: false },
            ],
          },
        }],
      },
      {
        instanceId: 'antigravity',
        driver: 'antigravity',
        displayName: 'Antigravity',
        enabled: true,
        installed: true,
        status: 'ready',
        reportsContextWindow: false,
        usageLimits: null,
        optionDescriptors: [
          { id: 'thought_level', type: 'select', role: 'reasoning', label: 'Thinking Level', options: [{ id: 'xhigh', label: 'xHigh' }] },
        ],
        models: [{ slug: 'gemini-3', name: 'Gemini 3' }],
      },
      { instanceId: 'cursor', enabled: false, installed: false, status: 'disabled', models: [] },
    ]);

    expect(providers).toHaveLength(4);
    expect(providers[0].quota).toEqual({ status: 'unsupported', reason: 'unsupported', checkedAt: '2026-11-28T03:00:00Z', windows: [] });
    expect(providers[0].models[0].reasoningOption?.id).toBe('reasoningEffort');
    expect(providers[0].models[0].extraOptions.map(o => o.id)).toEqual(['serviceTier']);
    expect(providers[0].skills?.[0]).toMatchObject({ name: 'review', enabled: true, userInvocable: true });
    expect(providers[0].slashCommands?.[0]).toMatchObject({ name: 'test', hint: 'file' });
    expect(providers[0].workspaceSnapshots?.[0]).toMatchObject({ cwd: 'E:\\Repo', skillCount: 1, slashCommandCount: 2 });

    expect(providers[1].quota).toEqual({
      status: 'available',
      checkedAt: '2026-11-28T03:00:00Z',
      windows: [{ id: 'w1', kind: 'session', label: '5h', usedPercent: 100, resetsAt: '2026-11-28T08:00:00Z', windowDurationMins: 300 }],
    });
    expect(providers[1].models[0].reasoningOption?.id).toBe('effort');
    expect(providers[1].models[0].extraOptions[0]).toMatchObject({ id: 'fastMode', type: 'boolean', currentValue: false });

    expect(providers[2].quota).toEqual({ status: 'unknown', windows: [] });
    expect(providers[2].models[0].reasoningOption?.id).toBe('thought_level');
    expect(providers[3].status).toBe('disabled');
    expect(parseProviderQuota({ checkedAt: 'now', windows: [] })).toEqual({ status: 'unknown', checkedAt: 'now', windows: [] });
  });

  it('parses shell snapshots, filters deleted entries, and normalizes threads', () => {
    expect(parseShellSnapshot({ resumable: true })).toEqual({
      resumable: true,
      snapshotSequence: 0,
      projects: [],
      threads: [],
    });

    const parsed = parseShellSnapshot({
      snapshotSequence: 42,
      projects: [
        { id: 'p1', title: 'Repo', workspaceRoot: 'E:\\Repo' },
        { id: 'p2', title: 'Archived', workspaceRoot: 'E:\\Old', archivedAt: '2026-01-01' },
      ],
      threads: [
        {
          id: 'th-1',
          title: 'Active',
          projectId: 'p1',
          status: 'waiting',
          modelSelection: { instanceId: 'codex', model: 'gpt-5' },
          pendingRuntimeRequest: { id: 'req-1', status: 'pending' },
          pinnedAt: '2026-11-28',
        },
        { id: 'th-del', title: 'Deleted', deletedAt: '2026-11-28' },
      ],
    });
    expect(parsed.snapshotSequence).toBe(42);
    expect(parsed.projects).toEqual([{ id: 'p1', title: 'Repo', workspaceRoot: 'E:\\Repo' }]);
    expect(parsed.threads).toHaveLength(1);
    expect(parsed.threads[0]).toMatchObject({
      threadId: 'th-1',
      providerInstanceId: 'codex',
      model: 'gpt-5',
      pinned: true,
      pendingRequestCount: 1,
    });
    expect(parseV2Thread({})).toBeUndefined();
  });

  it('parses olderSettled cursor/counts, settledAt timestamps, and older-settled pages (#36)', () => {
    const parsed = parseShellSnapshot({
      snapshotSequence: 7,
      projects: [{ id: 'p1', title: 'Repo', workspaceRoot: 'E:\\Repo' }],
      threads: [{ id: 'th-1', title: 'Recent', projectId: 'p1', settledAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z' }],
      olderSettled: { before: '2026-12-07T02:08:32.516Z', asOfSequence: 7, counts: [{ projectId: 'p1', count: 3 }, { projectId: 'p2', count: 5 }] },
    });
    expect(parsed.olderSettled).toEqual({
      before: '2026-12-07T02:08:32.516Z',
      asOfSequence: 7,
      counts: [{ projectId: 'p1', count: 3 }, { projectId: 'p2', count: 5 }],
    });
    expect(parsed.threads[0]).toMatchObject({ threadId: 'th-1', settled: true, settledAt: '2026-12-01T00:00:00.000Z' });
    expect(parseShellSnapshot({ snapshotSequence: 1, projects: [], threads: [] }).olderSettled).toBeUndefined();

    const page = parseOlderSettledPage({
      snapshotSequence: 9,
      threads: [
        { id: 'old-1', title: 'Older 1', projectId: 'p1', status: 'completed', settledAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z' },
        { id: 'old-x', title: 'Other project', projectId: 'p2', status: 'completed', settledAt: '2026-11-01T00:00:00.000Z' },
        { id: 'old-del', title: 'Deleted', projectId: 'p1', deletedAt: '2026-11-03T00:00:00.000Z' },
      ],
      counts: [{ projectId: 'p1', count: 4 }],
    }, 'p1');
    expect(page.threads.map(t => t.threadId)).toEqual(['old-1']);
    expect(page.threads[0]).toMatchObject({ settled: true, settledAt: '2026-11-01T00:00:00.000Z' });
    expect(page.counts).toEqual([{ projectId: 'p1', count: 4 }]);
  });

  it('extracts expandable turn item detail/body for reasoning, command execution, and tool calls (#41)', () => {
    const snapshot = parseThreadSnapshot({
      snapshotSequence: 12,
      projection: {
        thread: { id: 'th-1', title: 'T', status: 'completed', runtimeMode: 'approval-required' },
        messages: [],
        turnItems: [
          { id: 'ti-1', runId: 'run-1', type: 'reasoning', status: 'completed', title: 'Thinking', text: 'considering options' },
          { id: 'ti-2', runId: 'run-1', type: 'command_execution', status: 'completed', description: 'Run tests', input: 'npm test', output: 'all green' },
          { id: 'ti-3', runId: 'run-1', type: 'dynamic_tool', status: 'completed', toolName: 'Read', title: 'Read notes.md', input: { filePath: 'notes.md' }, output: { content: 'file body' } },
          { id: 'ti-4', runId: 'run-1', type: 'command_execution', status: 'completed', description: 'Hidden output', input: 'echo big', outputOmitted: true },
        ],
        runtimeRequests: [],
        runs: [{ id: 'run-1', status: 'completed' }],
      },
    }, 'th-1');
    const items = snapshot.detail.turnItems;
    expect(items[0]).toMatchObject({ id: 'ti-1', title: 'Thinking', status: 'completed', body: 'considering options' });
    expect(items[1]).toMatchObject({ id: 'ti-2', type: 'command_execution', title: 'Run tests', detail: 'npm test', body: 'all green' });
    expect(items[2]).toMatchObject({ id: 'ti-3', title: 'Read notes.md' });
    expect(items[2]!.detail).toContain('notes.md');
    expect(items[2]!.body).toContain('file body');
    expect(items[3]).toMatchObject({ id: 'ti-4', detail: 'echo big', body: '（服务端已省略输出）' });
  });

  it('correlates approval requests with command turn items without guessing unrelated commands (#54)', () => {
    const snapshot = parseThreadSnapshot({
      snapshotSequence: 1,
      projection: {
        thread: { id: 'th-approval', title: 'Approval', status: 'waiting' },
        messages: [],
        runs: [{ id: 'run-1', status: 'running' }],
        turnItems: [
          { id: 'cmd-1', runId: 'run-1', providerTurnId: 'pt-1', ordinal: 1, type: 'command_execution', title: 'Read files', input: 'Get-ChildItem -Recurse' },
          { id: 'approval-1', runId: 'run-1', providerTurnId: 'pt-1', ordinal: 2, type: 'approval_request', requestId: 'req-1', title: '需要运行审批', prompt: 'Allow this read?' },
        ],
        runtimeRequests: [{
          id: 'req-1',
          providerTurnId: 'pt-1',
          kind: 'command',
          status: 'pending',
          responseCapability: { type: 'live', supportsFeedback: true },
          createdAt: '2026-12-18T00:00:00.000Z',
        }],
        providerTurns: [],
        providerThreads: [],
      },
    }, 'th-approval');
    expect(snapshot.detail.runtimeRequests[0]).toMatchObject({
      id: 'req-1',
      command: 'Get-ChildItem -Recurse',
      turnItemId: 'cmd-1',
      operation: 'read',
      risk: 'low',
      title: '需要运行审批',
    });
  });

  it('re-correlates a pending runtime request when its command item arrives later (#54)', () => {
    const base = {
      thread: { id: 'th-late', title: 'Late command', status: 'waiting' },
      messages: [],
      runs: [{ id: 'run-1', status: 'running' }],
      providerTurns: [],
      providerThreads: [],
    };
    const runtimeRequests = [{
      id: 'req-late',
      providerTurnId: 'pt-1',
      kind: 'command',
      status: 'pending',
      responseCapability: { type: 'message' },
      createdAt: '2026-12-18T00:00:00.000Z',
    }];

    const matched = reduceThreadStreamItem({ rawProjection: {}, seenEventIds: new Set() }, {
      kind: 'snapshot',
      snapshotSequence: 1,
      projection: { ...base, turnItems: [], runtimeRequests },
    }, 'th-late');
    expect(matched.detail?.runtimeRequests[0]?.command).toBeUndefined();
    const matchedUpdate = reduceThreadStreamItem(matched.acc, {
      kind: 'event',
      sequence: 2,
      event: {
        id: 'ev-late-1',
        type: 'turn-item.updated',
        payload: {
          id: 'cmd-late',
          runId: 'run-1',
          providerTurnId: 'pt-1',
          type: 'command_execution',
          status: 'running',
          input: 'echo APPROVAL-CANARY',
        },
      },
    }, 'th-late');
    expect(matchedUpdate.detail?.runtimeRequests[0]).toMatchObject({
      id: 'req-late',
      command: 'echo APPROVAL-CANARY',
      turnItemId: 'cmd-late',
      operation: 'execute',
      risk: 'medium',
    });

    const anonymous = reduceThreadStreamItem({ rawProjection: {}, seenEventIds: new Set() }, {
      kind: 'snapshot',
      snapshotSequence: 1,
      projection: {
        ...base,
        turnItems: [],
        runtimeRequests: [{ ...runtimeRequests[0], id: 'req-anon', providerTurnId: undefined }],
      },
    }, 'th-late');
    const anonymousUpdate = reduceThreadStreamItem(anonymous.acc, {
      kind: 'event',
      sequence: 2,
      event: {
        id: 'ev-late-2',
        type: 'turn-item.updated',
        payload: {
          id: 'cmd-anon',
          runId: 'run-1',
          type: 'command_execution',
          status: 'running',
          input: 'echo ANON-CANARY',
        },
      },
    }, 'th-late');
    expect(anonymousUpdate.detail?.runtimeRequests[0]).toMatchObject({
      command: 'echo ANON-CANARY',
      turnItemId: 'cmd-anon',
    });
  });

  it('does not guess a command when multiple unlinked commands precede an approval (#54)', () => {
    const snapshot = parseThreadSnapshot({
      snapshotSequence: 1,
      projection: {
        thread: { id: 'th-ambiguous', title: 'Ambiguous', status: 'waiting' },
        messages: [],
        runs: [{ id: 'run-1', status: 'running' }],
        turnItems: [
          { id: 'cmd-1', runId: 'run-1', ordinal: 1, type: 'command_execution', status: 'completed', input: 'echo one' },
          { id: 'cmd-2', runId: 'run-1', ordinal: 2, type: 'command_execution', status: 'completed', input: 'echo two' },
          { id: 'approval-1', runId: 'run-1', ordinal: 3, type: 'approval_request', requestId: 'req-1', title: '需要运行审批' },
        ],
        runtimeRequests: [{
          id: 'req-1',
          kind: 'command',
          status: 'pending',
          responseCapability: { type: 'message' },
          createdAt: '2026-12-18T00:00:00.000Z',
        }],
        providerTurns: [],
        providerThreads: [],
      },
    }, 'th-ambiguous');
    expect(snapshot.detail.runtimeRequests[0]?.command).toBeUndefined();
    expect(snapshot.detail.runtimeRequests[0]?.turnItemId).toBe('approval-1');
  });

  it('does not use a lone prior command as an ordinal fallback (#54)', () => {
    const snapshot = parseThreadSnapshot({
      snapshotSequence: 1,
      projection: {
        thread: { id: 'th-lone', title: 'Lone command', status: 'waiting' },
        messages: [],
        runs: [{ id: 'run-1', status: 'running' }],
        turnItems: [
          { id: 'cmd-1', runId: 'run-1', ordinal: 1, type: 'command_execution', status: 'completed', input: 'echo unrelated' },
          { id: 'approval-1', runId: 'run-1', ordinal: 2, type: 'approval_request', requestId: 'req-1', title: '需要运行审批' },
        ],
        runtimeRequests: [{
          id: 'req-1',
          kind: 'command',
          status: 'pending',
          responseCapability: { type: 'message' },
          createdAt: '2026-12-18T00:00:00.000Z',
        }],
        providerTurns: [],
        providerThreads: [],
      },
    }, 'th-lone');
    expect(snapshot.detail.runtimeRequests[0]?.command).toBeUndefined();
    expect(snapshot.detail.runtimeRequests[0]?.turnItemId).toBe('approval-1');
  });

  it('restores local visible turn items omitted from a bounded snapshot (#54)', () => {
    const snapshot = parseThreadSnapshot({
      snapshotSequence: 1,
      turnItemsOmitLocalVisible: true,
      projection: {
        thread: { id: 'th-bounded', title: 'Bounded', status: 'waiting' },
        messages: [],
        runs: [{ id: 'run-1', status: 'running' }],
        turnItems: [],
        visibleTurnItems: [{
          visibility: 'local',
          sourceThreadId: 'th-bounded',
          item: {
            id: 'cmd-visible',
            runId: 'run-1',
            providerTurnId: 'pt-visible',
            ordinal: 3,
            type: 'command_execution',
            status: 'running',
            input: 'echo VISIBLE-CANARY',
          },
        }],
        runtimeRequests: [{
          id: 'req-visible',
          providerTurnId: 'pt-visible',
          kind: 'command',
          status: 'pending',
          responseCapability: { type: 'message' },
          createdAt: '2026-12-18T00:00:00.000Z',
        }],
      },
    }, 'th-bounded');
    expect(snapshot.detail.turnItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'cmd-visible', detail: 'echo VISIBLE-CANARY' }),
    ]));
    expect(snapshot.detail.runtimeRequests[0]).toMatchObject({
      id: 'req-visible',
      command: 'echo VISIBLE-CANARY',
      turnItemId: 'cmd-visible',
    });
  });

  it('extracts contextUsage in strict priority order and falls back cleanly to unknown', () => {
    // 1. Active providerThread turn wins, falling back to any turn if activePtId lacks one
    expect(extractContextUsage({
      thread: { activeProviderThreadId: 'pt-2' },
      providerTurns: [
        { id: 't1', providerThreadId: 'pt-1', tokenUsage: { usedTokens: 100, maxTokens: 1000, updatedAt: '2026-11-28T01:00:00Z' } },
        { id: 't2', providerThreadId: 'pt-2', tokenUsage: { usedTokens: 250, maxTokens: 1000, inputTokens: 200, cachedInputTokens: 50, outputTokens: 50, reasoningOutputTokens: 10, updatedAt: '2026-11-28T02:00:00Z' } },
      ],
      providerThreads: [{ id: 'pt-2', contextUsage: { usedTokens: 999, maxTokens: 1000 } }],
    })).toEqual({
      status: 'available',
      usedTokens: 250,
      maxTokens: 1000,
      inputTokens: 200,
      cachedInputTokens: 50,
      outputTokens: 50,
      reasoningOutputTokens: 10,
      percent: 25,
      source: 'providerTurn',
      updatedAt: '2026-11-28T02:00:00Z',
    });

    // Fallback to any turn when activePtId has no turn usage yet
    expect(extractContextUsage({
      thread: { activeProviderThreadId: 'pt-new' },
      providerTurns: [{ id: 't1', providerThreadId: 'pt-old', tokenUsage: { usedTokens: 120, maxTokens: 400 } }],
    })).toMatchObject({ status: 'available', usedTokens: 120, percent: 30, source: 'providerTurn' });

    // Context transfer fallback
    expect(extractContextUsage({
      contextTransfers: [{ sourceTokenUsage: { usedTokens: 80, maxTokens: 200 } }],
    })).toMatchObject({ status: 'available', usedTokens: 80, percent: 40, source: 'providerTurn' });

    // 2. ProviderThread fallback
    expect(extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerThreads: [{ id: 'pt-1', contextUsage: { usedTokens: 300, maxTokens: 600 } }],
    })).toMatchObject({ status: 'available', usedTokens: 300, percent: 50, source: 'providerThread' });

    // 3. Compaction fallback & unknown
    expect(extractContextUsage({
      turnItems: [{ id: 'c1', type: 'compaction', afterTokenCount: 4096 }],
    })).toEqual({ status: 'available', usedTokens: 4096, source: 'compaction' });
    expect(extractContextUsage({})).toEqual({ status: 'unknown' });
  });

  it('reduces snapshot, non-contiguous global sequences, deduplication, unknown events, and mutations', () => {
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    const snapRes = reduceThreadStreamItem(acc, {
      kind: 'snapshot',
      snapshotSequence: 10,
      projection: {
        thread: { id: 'th-1', title: 'Demo', status: 'running' },
        runs: [{ id: 'run-1', status: 'running' }],
        messages: [{ id: 'm1', role: 'user', text: 'hi', streaming: false }],
        turnItems: [],
        runtimeRequests: [],
        providerTurns: [],
        providerThreads: [],
      },
    }, 'th-1');
    expect(snapRes.detail?.activeRunId).toBe('run-1');
    expect(snapRes.detail?.lastSequence).toBe(10);

    expect(reduceThreadStreamItem(acc, { kind: 'synchronized' }, 'th-1').detail?.synchronized).toBe(true);

    // Non-contiguous global sequence jump (10 -> 25) MUST NOT force resync
    const msgUpdate = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 25,
      event: { id: 'ev-1', type: 'message.created', payload: { id: 'm2', role: 'assistant', text: 'Hel', streaming: true } },
    }, 'th-1');
    expect(msgUpdate.resyncRequired).toBe(false);
    expect(msgUpdate.detail?.lastSequence).toBe(25);
    expect(msgUpdate.detail?.messages).toHaveLength(2);

    // Duplicate sequence or eventId dropped
    expect(reduceThreadStreamItem(acc, { kind: 'event', sequence: 25, event: { id: 'ev-other', type: 'message.updated', payload: { id: 'm2', role: 'assistant', text: 'x' } } }, 'th-1').detail).toBeUndefined();
    expect(reduceThreadStreamItem(acc, { kind: 'event', sequence: 26, event: { id: 'ev-1', type: 'message.updated', payload: { id: 'm2', role: 'assistant', text: 'x' } } }, 'th-1').detail).toBeUndefined();

    // unknown-event advances cursor
    const unknownEv = reduceThreadStreamItem(acc, { kind: 'unknown-event', sequence: 28 }, 'th-1');
    expect(unknownEv.detail?.lastSequence).toBe(28);

    // turn-item, runtime-request with supportsFeedback gating, provider-turn, run completion, snapshot-required
    reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 30,
      event: { id: 'ev-3', type: 'turn-item.updated', payload: { id: 'ti-1', type: 'command', toolName: 'rg', status: 'completed', command: 'rg foo' } },
    }, 'th-1');
    const reqEv = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 31,
      event: {
        id: 'ev-4',
        type: 'runtime-request.updated',
        payload: {
          id: 'req-1',
          kind: 'command',
          status: 'pending',
          responseCapability: { type: 'live', supportsFeedback: true },
          detail: { title: 'Run tests', command: 'npm test', description: 'Execute Vitest' },
        },
      },
    }, 'th-1');
    expect(reqEv.detail?.runtimeRequests[0]).toMatchObject({
      id: 'req-1',
      command: 'npm test',
      detail: 'Execute Vitest',
      supportsFeedback: true,
    });
    expect(reqEv.detail?.thread.pendingRequestCount).toBe(1);

    const turnEv = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 32,
      event: { id: 'ev-5', type: 'provider-turn.updated', payload: { id: 'pturn-1', tokenUsage: { usedTokens: 500, maxTokens: 1000 } } },
    }, 'th-1');
    expect(turnEv.detail?.contextUsage).toMatchObject({ status: 'available', usedTokens: 500, percent: 50 });

    const ptEv = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 33,
      event: { id: 'ev-5b', type: 'provider-thread.updated', payload: { id: 'pt-1', contextUsage: { usedTokens: 600, maxTokens: 1000 } } },
    }, 'th-1');
    expect(ptEv.detail?.contextUsage).toMatchObject({ status: 'available', usedTokens: 500 });

    const metaEv = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 34,
      event: { id: 'ev-5c', type: 'thread.metadata-updated', payload: { id: 'th-1', title: 'Renamed', status: 'running' } },
    }, 'th-1');
    expect(metaEv.detail?.thread.title).toBe('Renamed');

    // Partial delta event without title/status/runtimeMode must NOT clobber existing thread metadata
    acc.rawProjection.thread = {
      id: 'th-1',
      title: 'Renamed',
      status: 'running',
      runtimeMode: 'approval-required',
      activeProviderThreadId: 'pt-1',
    };
    acc.detail = { ...acc.detail!, thread: { ...acc.detail!.thread, runtimeMode: 'approval-required' } };
    const deltaEv = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 34.5,
      event: { id: 'ev-5d', type: 'thread.interaction-mode-updated', payload: { id: 'th-1', interactionMode: 'plan' } },
    }, 'th-1');
    expect(deltaEv.detail?.thread).toMatchObject({
      title: 'Renamed',
      status: 'running',
      runtimeMode: 'approval-required',
      interactionMode: 'plan',
    });
    expect((acc.rawProjection.thread as Record<string, unknown>).activeProviderThreadId).toBe('pt-1');

    const runDone = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 35,
      event: { id: 'ev-6', type: 'run.updated', payload: { id: 'run-1', status: 'completed' } },
    }, 'th-1');
    expect(runDone.detail?.activeRunId).toBeUndefined();
    expect(runDone.detail?.thread.status).toBe('completed');

    expect(reduceThreadStreamItem(acc, { kind: 'snapshot-required' }, 'th-1').resyncRequired).toBe(true);

    // Direct parseThreadSnapshot without projection wrapper handles non-feedback request safely
    const direct = parseThreadSnapshot({
      thread: { id: 'th-2', status: 'waiting' },
      runtimeRequests: [{ id: 'req-2', status: 'pending', responseCapability: { type: 'live' } }],
    });
    expect(direct.detail.runtimeRequests[0].supportsFeedback).toBe(false);
  });

  it('preserves prior tokenUsage on provider-turn.updated and skips queued placeholder activeProviderThreadId', () => {
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, {
      kind: 'snapshot',
      snapshotSequence: 10,
      projection: {
        thread: { id: 'th-usage', title: 'Usage Test', status: 'running', activeProviderThreadId: 'pt-live' },
        runs: [],
        messages: [],
        turnItems: [],
        runtimeRequests: [],
        providerTurns: [],
        providerThreads: [],
      },
    }, 'th-usage');

    // Queued placeholder must not replace activeProviderThreadId
    reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 11,
      event: {
        id: 'ev-pt-queued',
        type: 'provider-thread.updated',
        payload: {
          id: 'pt-queued',
          appThreadId: 'th-usage',
          status: 'not_loaded',
          firstRunOrdinal: null,
          nativeThreadRef: null,
          providerSessionId: null,
        },
      },
    }, 'th-usage');
    expect((acc.rawProjection.thread as Record<string, unknown>).activeProviderThreadId).toBe('pt-live');

    // Real active provider thread updates activeProviderThreadId
    reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 12,
      event: {
        id: 'ev-pt-active',
        type: 'provider-thread.updated',
        payload: {
          id: 'pt-next',
          appThreadId: 'th-usage',
          status: 'active',
          firstRunOrdinal: 1,
          nativeThreadRef: 'native-1',
          providerSessionId: 'sess-1',
        },
      },
    }, 'th-usage');
    expect((acc.rawProjection.thread as Record<string, unknown>).activeProviderThreadId).toBe('pt-next');

    // First provider-turn.updated carries tokenUsage while running
    const withUsage = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 13,
      event: {
        id: 'ev-turn-usage',
        type: 'provider-turn.updated',
        payload: {
          id: 'turn-1',
          providerThreadId: 'pt-next',
          status: 'running',
          tokenUsage: { usedTokens: 25807, maxTokens: 950000, updatedAt: '2026-11-28T04:25:50.545Z' },
        },
      },
    }, 'th-usage');
    expect(withUsage.detail?.contextUsage).toMatchObject({ status: 'available', usedTokens: 25807, maxTokens: 950000 });

    // Terminal provider-turn.updated arrives without tokenUsage -> must preserve prior tokenUsage
    const terminalWithoutUsage = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 14,
      event: {
        id: 'ev-turn-done',
        type: 'provider-turn.updated',
        payload: {
          id: 'turn-1',
          providerThreadId: 'pt-next',
          status: 'completed',
        },
      },
    }, 'th-usage');
    expect(terminalWithoutUsage.detail?.contextUsage).toMatchObject({
      status: 'available',
      usedTokens: 25807,
      maxTokens: 950000,
      source: 'providerTurn',
    });
  });

  it('streams progressive assistant_message turn-item.updated deltas into messages and hydrates mid-turn snapshots', () => {
    // 1. Mid-turn bounded/snapshot hydration when message is still only in turnItems
    const midSnap = parseThreadSnapshot({
      snapshotSequence: 5,
      projection: {
        thread: { id: 'th-stream', status: 'running' },
        messages: [{ id: 'u1', role: 'user', text: 'Write guide', streaming: false }],
        turnItems: [{ id: 'ti-asst', type: 'assistant_message', messageId: 'm-asst-1', text: 'Partial...', streaming: true }],
      },
    }, 'th-stream');
    expect(midSnap.detail.messages).toEqual([
      { id: 'u1', role: 'user', text: 'Write guide', streaming: false },
      { id: 'm-asst-1', role: 'assistant', text: 'Partial...', streaming: true },
    ]);

    // 2. Progressive turn-item.updated deltas followed by final message.updated merge by messageId without duplicates
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, {
      kind: 'snapshot',
      snapshotSequence: 1,
      projection: { thread: { id: 'th-stream', status: 'running' }, messages: [{ id: 'u1', role: 'user', text: 'hi', streaming: false }], turnItems: [] },
    }, 'th-stream');

    const d1 = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 2,
      event: { id: 'ev-a1', type: 'turn-item.updated', payload: { id: 'ti-1', type: 'assistant_message', messageId: 'm-1', text: '## 1. First\n', streaming: true } },
    }, 'th-stream');
    expect(d1.detail?.messages).toHaveLength(2);
    expect(d1.detail?.messages[1]).toEqual({ id: 'm-1', role: 'assistant', text: '## 1. First\n', streaming: true });

    const d2 = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 3,
      event: { id: 'ev-a2', type: 'turn-item.updated', payload: { id: 'ti-1', type: 'assistant_message', messageId: 'm-1', text: '## 1. First\n\n## 2. Second', streaming: true } },
    }, 'th-stream');
    expect(d2.detail?.messages[1]).toEqual({ id: 'm-1', role: 'assistant', text: '## 1. First\n\n## 2. Second', streaming: true });

    // Terminal message.updated finalizes same message id with streaming: false
    const fin = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 4,
      event: { id: 'ev-fin', type: 'message.updated', payload: { id: 'm-1', role: 'assistant', text: '## 1. First\n\n## 2. Second\nDone.', streaming: false } },
    }, 'th-stream');
    expect(fin.detail?.messages).toHaveLength(2);
    expect(fin.detail?.messages[1]).toEqual({ id: 'm-1', role: 'assistant', text: '## 1. First\n\n## 2. Second\nDone.', streaming: false });

    // Stale/reordered or late non-streaming/textOmitted turn-item update must NEVER overwrite finalized message or blank it
    const stale = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 5,
      event: { id: 'ev-stale', type: 'turn-item.updated', payload: { id: 'ti-1', type: 'assistant_message', messageId: 'm-1', text: 'Stale', streaming: true } },
    }, 'th-stream');
    expect(stale.detail?.messages[1]).toEqual({ id: 'm-1', role: 'assistant', text: '## 1. First\n\n## 2. Second\nDone.', streaming: false });
    const lateNonStreaming = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 6,
      event: { id: 'ev-late-compacted', type: 'turn-item.updated', payload: { id: 'ti-1', type: 'assistant_message', messageId: 'm-1', text: 'Truncated', streaming: false } },
    }, 'th-stream');
    expect(lateNonStreaming.detail?.messages[1]?.text).toBe('## 1. First\n\n## 2. Second\nDone.');
    const omitted = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 7,
      event: { id: 'ev-omit', type: 'turn-item.updated', payload: { id: 'ti-1', type: 'assistant_message', messageId: 'm-1', text: 'Omitted note', textOmitted: true } },
    }, 'th-stream');
    expect(omitted.detail?.messages[1]?.text).toBe('## 1. First\n\n## 2. Second\nDone.');
  });

  it('infers assistant_message streaming when omitted, replaces streaming snapshot placeholders, clears streaming on run end, and preserves usage across null updates', () => {
    // 1. Mid-turn snapshot replaces empty streaming placeholder with richer turnItems text, while completed run sets omitted streaming to false
    const midPlaceholderSnap = parseThreadSnapshot({
      snapshotSequence: 9,
      projection: {
        thread: { id: 'th-h1', status: 'running', activeRunId: 'r-1' },
        runs: [{ id: 'r-1', status: 'running' }],
        messages: [{ id: 'm-a', role: 'assistant', text: '', streaming: true }],
        turnItems: [{ id: 'ti-a', type: 'assistant_message', messageId: 'm-a', runId: 'r-1', text: 'Mid-turn partial' }],
      },
    }, 'th-h1');
    expect(midPlaceholderSnap.detail.messages).toEqual([
      { id: 'm-a', role: 'assistant', text: 'Mid-turn partial', streaming: true },
    ]);

    const completedSnap = parseThreadSnapshot({
      snapshotSequence: 10,
      projection: {
        thread: { id: 'th-h1', status: 'completed' },
        runs: [{ id: 'r-1', status: 'completed' }],
        messages: [],
        turnItems: [{ id: 'ti-a', type: 'assistant_message', messageId: 'm-a', runId: 'r-1', text: 'Final text' }],
      },
    }, 'th-h1');
    expect(completedSnap.detail.messages[0]?.streaming).toBe(false);

    // 2. Live turn-item.updated without explicit boolean streaming starts streaming, then run.updated terminal clears streaming
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, {
      kind: 'snapshot',
      snapshotSequence: 1,
      projection: { thread: { id: 'th-h1', status: 'running', activeRunId: 'r-2' }, runs: [{ id: 'r-2', status: 'running' }], messages: [] },
    }, 'th-h1');
    const liveNoFlag = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 2,
      event: { id: 'ev-1', type: 'turn-item.updated', payload: { id: 'ti-2', type: 'assistant_message', messageId: 'm-2', runId: 'r-2', text: 'Chunk 1' } },
    }, 'th-h1');
    expect(liveNoFlag.detail?.messages[0]).toEqual({ id: 'm-2', role: 'assistant', text: 'Chunk 1', streaming: true });

    const runEnded = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 3,
      event: { id: 'ev-2', type: 'run.updated', payload: { id: 'r-2', status: 'completed' } },
    }, 'th-h1');
    expect(runEnded.detail?.messages[0]?.streaming).toBe(false);

    // 3. Explicit null tokenUsage / contextUsage does not wipe previously reported usage
    reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 4,
      event: { id: 'ev-u1', type: 'provider-turn.updated', payload: { id: 'pturn-1', tokenUsage: { usedTokens: 400, maxTokens: 1000 } } },
    }, 'th-h1');
    const nullTurn = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 5,
      event: { id: 'ev-u2', type: 'provider-turn.updated', payload: { id: 'pturn-1', tokenUsage: null } },
    }, 'th-h1');
    expect(nullTurn.detail?.contextUsage).toMatchObject({ status: 'available', usedTokens: 400, maxTokens: 1000 });

    reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 6,
      event: { id: 'ev-p1', type: 'provider-thread.updated', payload: { id: 'pt-1', appThreadId: 'th-h1', contextUsage: { usedTokens: 500, maxTokens: 1000 } } },
    }, 'th-h1');
    const nullPt = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 7,
      event: { id: 'ev-p2', type: 'provider-thread.updated', payload: { id: 'pt-1', appThreadId: 'th-h1', contextUsage: null } },
    }, 'th-h1');
    expect(nullPt.detail?.contextUsage).toMatchObject({ status: 'available', usedTokens: 400, maxTokens: 1000 });
  });

  it('signals resyncRequired on snapshot-required even before initial snapshot arrives', () => {
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    const res = reduceThreadStreamItem(acc, { kind: 'snapshot-required' }, 'th-init');
    expect(res.resyncRequired).toBe(true);
    expect(res.detail).toBeUndefined();
  });
});
