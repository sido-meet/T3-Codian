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

  it('keeps the latest run separate from an active run and derives unread from the server visit watermark', () => {
    const shell = {
      id: 'th-read', projectId: 'p', status: 'completed',
      latestRunId: 'finished', activeRunId: null,
      latestRunCompletedAt: '2026-12-30T02:00:00.000Z',
      lastVisitedAt: '2026-12-30T01:59:59.999Z',
    };
    expect(parseV2Thread(shell)).toMatchObject({
      latestRunId: 'finished', latestRunCompletedAt: shell.latestRunCompletedAt, unread: true,
    });
    for (const lastVisitedAt of [null, undefined, 'invalid', shell.latestRunCompletedAt, '2026-12-30T02:01:00Z']) {
      expect(parseV2Thread({ ...shell, lastVisitedAt })?.unread).toBeFalsy();
    }
    for (const status of ['cancelled', 'interrupted']) {
      expect(parseV2Thread({ ...shell, status })?.unread).toBeFalsy();
    }
    expect(parseV2Thread({ id: 'empty', latestRunCompletedAt: 'invalid' })?.latestRunCompletedAt).toBeUndefined();
  });

  it('does not keep expired snoozes or a stale settledAt active after reopening', () => {
    const shell = { id: 'th-sleep', snoozedAt: '2025-01-01', settledOverride: 'active', settledAt: '2025-01-01' };
    const future = new Date(Date.now() + 60_000).toISOString();
    expect(parseV2Thread({ ...shell, snoozedUntil: future })).toMatchObject({
      snoozed: true, snoozedUntil: future, settled: false,
    });
    for (const snoozedUntil of ['invalid', null, undefined, new Date(Date.now() - 60_000).toISOString()]) {
      expect(parseV2Thread({ ...shell, snoozedUntil })?.snoozed).toBe(false);
    }
  });

  it('keeps legacy snoozedAt projections visible as snoozed', () => {
    const legacyDeadline = new Date(Date.now() + 60_000).toISOString();

    expect(parseV2Thread({ id: 'legacy-snooze', snoozedAt: legacyDeadline })).toMatchObject({
      snoozed: true,
      snoozedUntil: legacyDeadline,
    });
  });

  it('clears a previously projected snooze deadline when the server sends null', () => {
    const deadline = new Date(Date.now() + 60_000).toISOString();
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, {
      kind: 'snapshot',
      snapshotSequence: 1,
      projection: { thread: { id: 'th-clear-snooze', snoozedUntil: deadline, status: 'idle' }, messages: [] },
    }, 'th-clear-snooze');

    const updated = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 2,
      event: {
        id: 'clear-snooze',
        type: 'thread.metadata-updated',
        payload: { id: 'th-clear-snooze', snoozedUntil: null },
      },
    }, 'th-clear-snooze');

    expect(updated.detail?.thread.snoozed).toBe(false);
    expect(updated.detail?.thread.snoozedUntil).toBeUndefined();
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

    // Fall back to the latest turn when the active provider thread has no report yet.
    expect(extractContextUsage({
      thread: { activeProviderThreadId: 'pt-new' },
      providerTurns: [{ id: 't1', providerThreadId: 'pt-old', tokenUsage: { usedTokens: 120, maxTokens: 400 } }],
    })).toMatchObject({ status: 'available', usedTokens: 120, percent: 30, source: 'providerTurn' });

    // Context transfer fallback
    expect(extractContextUsage({
      thread: {
        id: 'target-thread',
        modelSelection: { instanceId: 'codex' },
        forkedFrom: { type: 'run', threadId: 'source-thread', runId: 'source-run' },
      },
      contextTransfers: [{
        type: 'fork',
        sourceThreadId: 'source-thread',
        targetThreadId: 'target-thread',
        sourcePoint: { runId: 'source-run' },
        sourceProviderInstanceId: 'codex',
        status: 'pending',
        sourceTokenUsage: { usedTokens: 80, maxTokens: 200 },
      }],
    })).toMatchObject({ status: 'available', usedTokens: 80, percent: 40, source: 'contextTransfer' });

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

  it('keeps provider-thread usage scoped and only accepts the matching fork transfer', () => {
    const usage = extractContextUsage({
      thread: {
        id: 'target-thread',
        activeProviderThreadId: 'pt-current',
        modelSelection: { instanceId: 'codex' },
        forkedFrom: { type: 'run', threadId: 'source-thread', runId: 'source-run' },
      },
      providerTurns: [{
        id: 'old-turn',
        providerThreadId: 'pt-old',
        tokenUsage: { usedTokens: 111, maxTokens: 1000, updatedAt: '2026-12-20T01:00:00Z' },
        turnTokenUsage: {
          usageScope: 'main_agent',
          usageStatus: 'complete',
          inputTokens: 90,
          cachedInputTokens: 30,
          outputTokens: 4,
          hasSubagents: false,
        },
      }],
      providerThreads: [{
        id: 'pt-current',
        contextUsage: { usedTokens: 222, maxTokens: 1000, updatedAt: '2026-12-20T02:00:00Z' },
      }],
      contextTransfers: [{
        id: 'unrelated-transfer',
        type: 'fork',
        sourceThreadId: 'other-thread',
        targetThreadId: 'target-thread',
        sourcePoint: { runId: 'other-run' },
        sourceProviderInstanceId: 'codex',
        status: 'pending',
        sourceTokenUsage: { usedTokens: 333, maxTokens: 1000, updatedAt: '2026-12-20T03:00:00Z' },
      }],
    });

    expect(usage).toMatchObject({ usedTokens: 222, source: 'providerThread' });
  });

  it('uses a matching pending fork transfer when the active provider has no report', () => {
    const usage = extractContextUsage({
      thread: {
        id: 'target-thread',
        activeProviderThreadId: 'pt-current',
        modelSelection: { instanceId: 'codex' },
        forkedFrom: { type: 'run', threadId: 'source-thread', runId: 'source-run' },
      },
      providerThreads: [{ id: 'pt-current', contextUsage: null }],
      contextTransfers: [{
        id: 'matching-transfer',
        type: 'fork',
        sourceThreadId: 'source-thread',
        targetThreadId: 'target-thread',
        sourcePoint: { runId: 'source-run' },
        sourceProviderInstanceId: 'codex',
        status: 'pending',
        sourceTokenUsage: { usedTokens: 333, maxTokens: 1000, updatedAt: '2026-12-20T03:00:00Z' },
      }],
    });

    expect(usage).toMatchObject({ usedTokens: 333, source: 'contextTransfer' });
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

  it('keeps a late event from an older run from replacing the active run', () => {
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, {
      kind: 'snapshot', snapshotSequence: 1,
      projection: { thread: { id: 'th-runs', status: 'idle' }, runs: [{ id: 'run-a', status: 'completed' }], messages: [], turnItems: [], runtimeRequests: [] },
    }, 'th-runs');
    reduceThreadStreamItem(acc, {
      kind: 'event', sequence: 2, event: { id: 'run-b-start', type: 'run.updated', payload: { id: 'run-b', status: 'running' } },
    }, 'th-runs');
    reduceThreadStreamItem(acc, {
      kind: 'event', sequence: 3, event: { id: 'run-a-stop', type: 'run.updated', payload: { id: 'run-a', status: 'interrupted' } },
    }, 'th-runs');
    reduceThreadStreamItem(acc, {
      kind: 'event', sequence: 4, event: { id: 'run-a-late', type: 'run.updated', payload: { id: 'run-a', status: 'running' } },
    }, 'th-runs');

    expect(acc.detail?.activeRunId).toBe('run-b');
    expect(acc.detail?.latestRunId).toBe('run-b');
    expect(acc.detail?.thread.status).toBe('running');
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

describe('context usage breakdown (BL-066)', () => {
  const MODELS = ['minimax-cn/MiniMax-M3.1-Flash'];
  const turnTokenUsage = (overrides: Record<string, unknown> = {}) => ({
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cacheCreationTokens: 0,
    usageScope: 'main_agent',
    hasSubagents: false,
    models: MODELS,
    usageStatus: 'complete',
    ...overrides,
  });
  const tokenUsage = (
    inputTokens: number,
    cachedInputTokens: number,
    outputTokens: number,
    updatedAt: string,
    usedTokens = inputTokens + outputTokens,
  ) => ({
    usedTokens,
    maxTokens: 950000,
    inputTokens,
    cachedInputTokens,
    outputTokens,
    reasoningOutputTokens: 0,
    cacheCreationTokens: null,
    updatedAt,
  });

  it('derives usageBreakdown latestTurn and session from two real-shaped provider turns', () => {
    const usage = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'turn-1',
          providerThreadId: 'pt-1',
          status: 'completed',
          tokenUsage: tokenUsage(15119, 189, 8, '2026-12-20T09:00:01.000Z', 15127),
          turnTokenUsage: turnTokenUsage({ inputTokens: 15119, cachedInputTokens: 189, outputTokens: 8 }),
        },
        {
          id: 'turn-2',
          providerThreadId: 'pt-1',
          status: 'completed',
          tokenUsage: tokenUsage(18411, 18391, 9, '2026-12-20T09:00:03.000Z', 18420),
          turnTokenUsage: turnTokenUsage({ inputTokens: 18411, cachedInputTokens: 18391, outputTokens: 9 }),
        },
      ],
    });
    // Top-level snapshot stays the latest response (not the turn cumulative).
    expect(usage).toMatchObject({
      status: 'available',
      usedTokens: 18420,
      maxTokens: 950000,
      inputTokens: 18411,
      cachedInputTokens: 18391,
      outputTokens: 9,
      reasoningOutputTokens: 0,
      source: 'providerTurn',
      updatedAt: '2026-12-20T09:00:03.000Z',
    });
    expect(usage.percent).toBeCloseTo((18420 / 950000) * 100);
    expect(usage.usageBreakdown?.latestTurn).toStrictEqual({
      inputTokens: 18411,
      cachedInputTokens: 18391,
      outputTokens: 9,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      usageStatus: 'complete',
      models: MODELS,
    });
    expect(usage.usageBreakdown?.session).toStrictEqual({
      inputTokens: 33530,
      cachedInputTokens: 18580,
      outputTokens: 17,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 2,
    });
  });

  it('keeps top-level response usage separate from latestTurn on a tool turn', () => {
    const usage = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-2' },
      providerTurns: [
        {
          id: 'turn-tool',
          providerThreadId: 'pt-2',
          status: 'completed',
          tokenUsage: tokenUsage(16870, 16640, 11, '2026-12-20T09:00:27.000Z', 16881),
          turnTokenUsage: turnTokenUsage({ inputTokens: 33645, cachedInputTokens: 20992, outputTokens: 48 }),
        },
      ],
    });
    expect(usage).toMatchObject({
      status: 'available',
      usedTokens: 16881,
      maxTokens: 950000,
      inputTokens: 16870,
      cachedInputTokens: 16640,
      outputTokens: 11,
      reasoningOutputTokens: 0,
      source: 'providerTurn',
      updatedAt: '2026-12-20T09:00:27.000Z',
    });
    expect(usage.percent).toBeCloseTo((16881 / 950000) * 100);
    expect(usage.usageBreakdown?.latestTurn).toStrictEqual({
      inputTokens: 33645,
      cachedInputTokens: 20992,
      outputTokens: 48,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      usageStatus: 'complete',
      models: MODELS,
    });
    expect(usage.usageBreakdown?.session).toStrictEqual({
      inputTokens: 33645,
      cachedInputTokens: 20992,
      outputTokens: 48,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 1,
    });
  });

  it('exposes usageBreakdown through parseThreadSnapshot', () => {
    const snapshot = parseThreadSnapshot({
      snapshotSequence: 5,
      projection: {
        thread: { id: 'th-1', title: 'T', status: 'waiting', activeProviderThreadId: 'pt-1' },
        messages: [],
        turnItems: [],
        providerTurns: [
          {
            id: 'turn-1',
            providerThreadId: 'pt-1',
            status: 'completed',
            tokenUsage: tokenUsage(15119, 189, 8, '2026-12-20T09:00:01.000Z', 15127),
            turnTokenUsage: turnTokenUsage({ inputTokens: 15119, cachedInputTokens: 189, outputTokens: 8 }),
          },
        ],
        providerThreads: [],
      },
    }, 'th-1');
    expect(snapshot.detail.contextUsage.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 15119 });
    expect(snapshot.detail.contextUsage.usageBreakdown?.session).toMatchObject({ inputTokens: 15119, turns: 1 });
    expect(snapshot.detail).not.toHaveProperty('usageBreakdown');
  });

  it('filters session and latest turn by activeProviderThreadId and follows the selected thread on fallback', () => {
    const active = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 't1',
          providerThreadId: 'pt-1',
          status: 'completed',
          tokenUsage: tokenUsage(100, 50, 10, '2026-12-20T09:00:01.000Z', 110),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 50, outputTokens: 10 }),
        },
        {
          id: 't2',
          providerThreadId: 'pt-1',
          status: 'completed',
          tokenUsage: tokenUsage(120, 60, 12, '2026-12-20T09:00:02.000Z', 132),
          turnTokenUsage: turnTokenUsage({ inputTokens: 120, cachedInputTokens: 60, outputTokens: 12 }),
        },
        {
          id: 't3',
          providerThreadId: 'pt-2',
          status: 'completed',
          tokenUsage: tokenUsage(800, 700, 100, '2026-12-20T09:00:09.000Z', 900),
          turnTokenUsage: turnTokenUsage({ inputTokens: 800, cachedInputTokens: 700, outputTokens: 100 }),
        },
      ],
    });
    expect(active).toMatchObject({ usedTokens: 132, inputTokens: 120, source: 'providerTurn', updatedAt: '2026-12-20T09:00:02.000Z' });
    expect(active.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 120, cachedInputTokens: 60, outputTokens: 12 });
    expect(active.usageBreakdown?.session).toStrictEqual({
      inputTokens: 220,
      cachedInputTokens: 110,
      outputTokens: 22,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 2,
    });

    // Without an active provider thread, the latest turn's provider thread bounds the session.
    const fallback = extractContextUsage({
      providerTurns: [
        {
          id: 'old-1',
          providerThreadId: 'pt-old',
          tokenUsage: tokenUsage(100, 20, 5, '2026-12-20T09:00:01.000Z', 105),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 20, outputTokens: 5 }),
        },
        {
          id: 'old-2',
          providerThreadId: 'pt-old',
          tokenUsage: tokenUsage(200, 40, 7, '2026-12-20T09:00:02.000Z', 207),
          turnTokenUsage: turnTokenUsage({ inputTokens: 200, cachedInputTokens: 40, outputTokens: 7 }),
        },
      ],
    });
    expect(fallback).toMatchObject({ usedTokens: 207, updatedAt: '2026-12-20T09:00:02.000Z' });
    expect(fallback.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 200 });
    expect(fallback.usageBreakdown?.session).toStrictEqual({
      inputTokens: 300,
      cachedInputTokens: 60,
      outputTokens: 12,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 2,
    });

    // Cross-thread fallback: selected turn on pt-A -> session only sums pt-A turns, never pt-B.
    const crossThread = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-new' },
      providerTurns: [
        {
          id: 'a-1',
          providerThreadId: 'pt-A',
          tokenUsage: tokenUsage(100, 20, 5, '2026-12-20T09:00:01.000Z', 105),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 20, outputTokens: 5 }),
        },
        {
          id: 'b-1',
          providerThreadId: 'pt-B',
          tokenUsage: tokenUsage(500, 400, 50, '2026-12-20T09:00:05.000Z', 550),
          turnTokenUsage: turnTokenUsage({ inputTokens: 500, cachedInputTokens: 400, outputTokens: 50 }),
        },
        {
          id: 'a-2',
          providerThreadId: 'pt-A',
          tokenUsage: tokenUsage(300, 80, 7, '2026-12-20T09:00:09.000Z', 307),
          turnTokenUsage: turnTokenUsage({ inputTokens: 300, cachedInputTokens: 80, outputTokens: 7 }),
        },
      ],
    });
    expect(crossThread).toMatchObject({ usedTokens: 307, updatedAt: '2026-12-20T09:00:09.000Z' });
    expect(crossThread.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 300 });
    expect(crossThread.usageBreakdown?.session).toStrictEqual({
      inputTokens: 400,
      cachedInputTokens: 100,
      outputTokens: 12,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 2,
    });

    // No activeProviderThreadId -> latest turn's thread bounds the session.
    const noActive = extractContextUsage({
      providerTurns: [
        {
          id: 'a',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(100, 50, 10, '2026-12-20T09:00:01.000Z', 110),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 50, outputTokens: 10 }),
        },
        {
          id: 'b',
          providerThreadId: 'pt-2',
          tokenUsage: tokenUsage(900, 800, 99, '2026-12-20T09:00:09.000Z', 999),
          turnTokenUsage: turnTokenUsage({ inputTokens: 900, cachedInputTokens: 800, outputTokens: 99 }),
        },
      ],
    });
    expect(noActive.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 900 });
    expect(noActive.usageBreakdown?.session).toStrictEqual({
      inputTokens: 900,
      cachedInputTokens: 800,
      outputTokens: 99,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 1,
    });
  });

  it('retains non-complete latestTurn status but excludes those turns from session', () => {
    const partial = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'complete-1',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(100, 50, 10, '2026-12-20T09:00:01.000Z', 110),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 50, outputTokens: 10 }),
        },
        {
          id: 'partial-2',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(200, 10, 20, '2026-12-20T09:00:02.000Z', 220),
          turnTokenUsage: turnTokenUsage({
            inputTokens: 200,
            cachedInputTokens: 10,
            outputTokens: 20,
            reasoningTokens: 5,
            usageStatus: 'partial',
          }),
        },
      ],
    });
    expect(partial).toMatchObject({ usedTokens: 220 });
    expect(partial.usageBreakdown?.latestTurn).toStrictEqual({
      inputTokens: 200,
      cachedInputTokens: 10,
      outputTokens: 20,
      reasoningTokens: 5,
      cacheCreationTokens: 0,
      usageStatus: 'partial',
      models: MODELS,
    });
    expect(partial.usageBreakdown?.session).toStrictEqual({
      inputTokens: 100,
      cachedInputTokens: 50,
      outputTokens: 10,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 1,
    });

    const unavailable = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'unavail-1',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(50, 5, 5, '2026-12-20T09:00:01.000Z', 55),
          turnTokenUsage: turnTokenUsage({ inputTokens: 50, cachedInputTokens: 5, outputTokens: 5, usageStatus: 'unavailable' }),
        },
      ],
    });
    expect(unavailable.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 50, usageStatus: 'unavailable' });
    expect(unavailable.usageBreakdown).not.toHaveProperty('session');

    // Real upstream shape: unavailable/partial turns carry no numeric fields.
    const statusOnlyUnavailable = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'complete-1',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(100, 50, 10, '2026-12-20T09:00:01.000Z', 110),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 50, outputTokens: 10 }),
        },
        {
          id: 'unavail-2',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(120, 60, 12, '2026-12-20T09:00:02.000Z', 132),
          turnTokenUsage: { usageScope: 'main_agent', hasSubagents: false, usageStatus: 'unavailable' },
        },
      ],
    });
    expect(statusOnlyUnavailable.usageBreakdown?.latestTurn).toStrictEqual({ usageStatus: 'unavailable' });
    expect(statusOnlyUnavailable.usageBreakdown?.session).toStrictEqual({
      inputTokens: 100,
      cachedInputTokens: 50,
      outputTokens: 10,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 1,
    });

    const statusOnlyPartial = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'partial-1',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(120, 60, 12, '2026-12-20T09:00:02.000Z', 132),
          turnTokenUsage: { usageScope: 'main_agent', hasSubagents: false, usageStatus: 'partial' },
        },
      ],
    });
    expect(statusOnlyPartial.usageBreakdown?.latestTurn).toStrictEqual({ usageStatus: 'partial' });
    expect(statusOnlyPartial.usageBreakdown).not.toHaveProperty('session');

    // Raw status handles empty strings and non-strings: represented as 'unknown' and excluded from session.
    const invalidStatus = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'empty-status',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(100, 10, 5, '2026-12-20T09:00:01.000Z', 105),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 10, outputTokens: 5, usageStatus: '' }),
        },
        {
          id: 'numeric-status',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(200, 20, 6, '2026-12-20T09:00:02.000Z', 206),
          turnTokenUsage: turnTokenUsage({ inputTokens: 200, cachedInputTokens: 20, outputTokens: 6, usageStatus: 42 }),
        },
      ],
    });
    expect(invalidStatus.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 200, usageStatus: 'unknown' });
    expect(invalidStatus.usageBreakdown).not.toHaveProperty('session');

    // Missing usageStatus with numeric fields is included in session.
    const missingStatus = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'legacy-1',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(40, 10, 4, '2026-12-20T09:00:01.000Z', 44),
          turnTokenUsage: { inputTokens: 40, cachedInputTokens: 10, outputTokens: 4 },
        },
      ],
    });
    expect(missingStatus.usageBreakdown?.latestTurn).toStrictEqual({ inputTokens: 40, cachedInputTokens: 10, outputTokens: 4 });
    expect(missingStatus.usageBreakdown?.session).toStrictEqual({ inputTokens: 40, cachedInputTokens: 10, outputTokens: 4, turns: 1 });

    // Whitespace-padded complete status displays trimmed and remains eligible for the session total.
    const paddedStatus = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'padded-1',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(60, 12, 6, '2026-12-20T09:00:01.000Z', 66),
          turnTokenUsage: { inputTokens: 60, cachedInputTokens: 12, outputTokens: 6, usageStatus: ' complete ' },
        },
      ],
    });
    expect(paddedStatus.usageBreakdown?.latestTurn).toStrictEqual({
      inputTokens: 60,
      cachedInputTokens: 12,
      outputTokens: 6,
      usageStatus: 'complete',
    });
    expect(paddedStatus.usageBreakdown?.session).toStrictEqual({ inputTokens: 60, cachedInputTokens: 12, outputTokens: 6, turns: 1 });
  });

  it('ignores invalid turnTokenUsage fields and rejects negative values', () => {
    const invalid = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'invalid-1',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(100, 10, 5, '2026-12-20T09:00:01.000Z', 105),
          turnTokenUsage: {
            inputTokens: -5,
            cachedInputTokens: '50',
            outputTokens: null,
            reasoningTokens: Number.NaN,
            cacheCreationTokens: Number.POSITIVE_INFINITY,
            usageStatus: 'complete',
            models: MODELS,
          },
        },
        {
          id: 'empty-1',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(200, 20, 6, '2026-12-20T09:00:02.000Z', 206),
          turnTokenUsage: {},
        },
      ],
    });
    expect(invalid).toMatchObject({ usedTokens: 206 });
    expect(invalid).not.toHaveProperty('usageBreakdown');

    const partialFields = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'mixed-1',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(300, 30, 7, '2026-12-20T09:00:03.000Z', 307),
          turnTokenUsage: {
            inputTokens: 300,
            cachedInputTokens: '30',
            outputTokens: null,
            reasoningTokens: -1,
            cacheCreationTokens: Number.NaN,
            models: ['minimax-cn/MiniMax-M3.1-Flash', 42, ''],
          },
        },
      ],
    });
    expect(partialFields.usageBreakdown?.latestTurn).toStrictEqual({
      inputTokens: 300,
      models: MODELS,
    });
    expect(partialFields.usageBreakdown?.session).toStrictEqual({ inputTokens: 300, turns: 1 });
  });

  it('rejects negative context-window counters and negative compaction counts', () => {
    expect(extractContextUsage({
      providerTurns: [{
        id: 'negative-context',
        providerThreadId: 'pt-1',
        tokenUsage: {
          usedTokens: -1,
          maxTokens: -100,
          inputTokens: -20,
          cachedInputTokens: -3,
          outputTokens: -4,
          reasoningOutputTokens: -5,
        },
      }],
      providerThreads: [{ id: 'pt-1', contextUsage: { usedTokens: -2, maxTokens: -200 } }],
      turnItems: [{ id: 'negative-compact', type: 'compaction', afterTokenCount: -10 }],
    })).toStrictEqual({ status: 'unknown' });
  });

  it('rejects fractional and unsafe token counts without discarding reported zeroes', () => {
    const usage = extractContextUsage({
      providerTurns: [
        {
          id: 'valid',
          providerThreadId: 'pt-1',
          tokenUsage: { usedTokens: 0, maxTokens: 0, inputTokens: 0, outputTokens: 3.5 },
          turnTokenUsage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: Number.MAX_SAFE_INTEGER + 1 },
        },
        { id: 'fraction', providerThreadId: 'pt-1', tokenUsage: { usedTokens: 1.5 } },
      ],
    });
    expect(usage).toStrictEqual({
      status: 'available', source: 'providerTurn', usedTokens: 0, maxTokens: 0, inputTokens: 0,
      usageBreakdown: {
        latestTurn: { inputTokens: 0, cachedInputTokens: 0 },
        session: { turns: 1, inputTokens: 0, cachedInputTokens: 0 },
      },
    });
    expect(extractContextUsage({
      turnItems: [{ type: 'compaction', afterTokenCount: 1.5 }],
    })).toStrictEqual({ status: 'unknown' });
  });

  it('excludes malformed complete turns from session totals and accepts legacy statusless reports', () => {
    const usage = extractContextUsage({
      providerTurns: [
        { id: 'legacy', turnTokenUsage: { inputTokens: 25, outputTokens: 2 } },
        { id: 'missing-input', turnTokenUsage: { usageStatus: 'complete', outputTokens: 12 } },
        { id: 'missing-output', turnTokenUsage: { usageStatus: 'complete', inputTokens: 30 } },
        { id: 'zero', tokenUsage: { usedTokens: 0 }, turnTokenUsage: { usageStatus: 'complete', inputTokens: 0, outputTokens: 0 } },
      ],
    });
    expect(usage.usageBreakdown?.session).toStrictEqual({ turns: 2, inputTokens: 25, outputTokens: 2 });
  });

  it('omits incomplete session counters instead of counting missing cache reports as zero', () => {
    const reported = {
      id: 'reported',
      tokenUsage: { usedTokens: 108 },
      turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 80, outputTokens: 8, reasoningTokens: 4 }),
    };
    const missing = { id: 'missing', turnTokenUsage: { usageStatus: 'complete', inputTokens: 300, outputTokens: 10 } };
    for (const providerTurns of [[reported, missing], [missing, reported]]) {
      const usage = extractContextUsage({ providerTurns });
      expect(usage.usageBreakdown?.session).toStrictEqual({ turns: 2, inputTokens: 400, outputTokens: 18 });
      expect(usage.usageBreakdown?.latestTurn).toMatchObject({ cachedInputTokens: 80, reasoningTokens: 4 });
    }
  });

  it('does not let valid turns mask impossible cache or reasoning subsets in session totals', () => {
    const usage = extractContextUsage({
      providerTurns: [
        {
          id: 'invalid',
          turnTokenUsage: turnTokenUsage({
            inputTokens: 10, cachedInputTokens: 11, outputTokens: 3, reasoningTokens: 4,
          }),
        },
        {
          id: 'valid',
          tokenUsage: { usedTokens: 120 },
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 20, outputTokens: 20 }),
        },
      ],
    });
    expect(usage.usageBreakdown?.session).toStrictEqual({
      turns: 2, inputTokens: 110, outputTokens: 23, cacheCreationTokens: 0,
    });
  });

  it('retains parent counts when a response or turn reports contradictory subsets', () => {
    const usage = extractContextUsage({
      providerTurns: [{
        id: 'inconsistent',
        tokenUsage: { usedTokens: 10, inputTokens: 8, cachedInputTokens: 9, outputTokens: 2, reasoningOutputTokens: 3 },
        turnTokenUsage: { inputTokens: 100, cachedInputTokens: 80, cacheCreationTokens: 30, outputTokens: 20 },
      }],
    });
    expect(usage).toStrictEqual({
      status: 'available', source: 'providerTurn', usedTokens: 10, inputTokens: 8, outputTokens: 2,
      usageBreakdown: {
        latestTurn: { inputTokens: 100, outputTokens: 20 },
        session: { turns: 1, inputTokens: 100, outputTokens: 20 },
      },
    });
  });

  it('omits a session counter that overflows exact integer precision during summation', () => {
    const usage = extractContextUsage({
      providerTurns: [
        { id: 'a', turnTokenUsage: { inputTokens: Number.MAX_SAFE_INTEGER, outputTokens: 1 } },
        { id: 'b', tokenUsage: { usedTokens: 4 }, turnTokenUsage: { inputTokens: 2, outputTokens: 2 } },
      ],
    });
    expect(usage.usageBreakdown?.session).toStrictEqual({ turns: 2, outputTokens: 3 });
  });

  it('excludes local-command and non-main-agent turn usage from session totals', () => {
    const usage = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'main',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(200, 100, 20, '2026-12-20T09:00:01.000Z', 220),
          turnTokenUsage: turnTokenUsage({ inputTokens: 200, cachedInputTokens: 100, outputTokens: 20 }),
        },
        {
          id: 'local-command',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(300, 200, 30, '2026-12-20T09:00:02.000Z', 330),
          turnTokenUsage: turnTokenUsage({
            inputTokens: 300,
            cachedInputTokens: 200,
            outputTokens: 30,
            localCommand: true,
          }),
        },
        {
          id: 'other-scope',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(400, 300, 40, '2026-12-20T09:00:03.000Z', 440),
          turnTokenUsage: turnTokenUsage({
            inputTokens: 400,
            cachedInputTokens: 300,
            outputTokens: 40,
            usageScope: 'subagent',
          }),
        },
      ],
    });

    expect(usage.usageBreakdown).not.toHaveProperty('latestTurn');
    expect(usage.usageBreakdown?.session).toStrictEqual({
      inputTokens: 200,
      cachedInputTokens: 100,
      outputTokens: 20,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 1,
    });
  });

  it('omits the usageBreakdown key when no valid turnTokenUsage exists', () => {
    const usage = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 't1',
          providerThreadId: 'pt-1',
          tokenUsage: { usedTokens: 250, maxTokens: 1000, inputTokens: 200, cachedInputTokens: 50, outputTokens: 50, reasoningOutputTokens: 10, updatedAt: '2026-12-20T02:00:00Z' },
        },
      ],
    });
    expect(usage).toStrictEqual({
      status: 'available',
      usedTokens: 250,
      maxTokens: 1000,
      inputTokens: 200,
      cachedInputTokens: 50,
      outputTokens: 50,
      reasoningOutputTokens: 10,
      percent: 25,
      source: 'providerTurn',
      updatedAt: '2026-12-20T02:00:00Z',
    });
    expect(usage).not.toHaveProperty('usageBreakdown');
  });

  it('does not attach usageBreakdown to providerThread, contextTransfer, compaction, or unknown sources', () => {
    const ttuOnlyTurn = {
      id: 'ttu-only',
      providerThreadId: 'pt-1',
      turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 10, outputTokens: 5 }),
    };
    const transfer = extractContextUsage({
      thread: {
        id: 'target-thread',
        activeProviderThreadId: 'pt-1',
        modelSelection: { instanceId: 'codex' },
        forkedFrom: { type: 'run', threadId: 'source-thread', runId: 'source-run' },
      },
      providerTurns: [ttuOnlyTurn],
      contextTransfers: [{
        type: 'fork',
        sourceThreadId: 'source-thread',
        targetThreadId: 'target-thread',
        sourcePoint: { runId: 'source-run' },
        sourceProviderInstanceId: 'codex',
        status: 'pending',
        sourceTokenUsage: { usedTokens: 80, maxTokens: 200 },
      }],
    });
    expect(transfer).toStrictEqual({ status: 'available', usedTokens: 80, maxTokens: 200, percent: 40, source: 'contextTransfer' });
    expect(transfer).not.toHaveProperty('usageBreakdown');

    const providerThread = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [ttuOnlyTurn],
      providerThreads: [{ id: 'pt-1', contextUsage: { usedTokens: 300, maxTokens: 600 } }],
    });
    expect(providerThread).toStrictEqual({ status: 'available', usedTokens: 300, maxTokens: 600, percent: 50, source: 'providerThread' });
    expect(providerThread).not.toHaveProperty('usageBreakdown');

    const compaction = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [ttuOnlyTurn],
      turnItems: [{ id: 'c1', type: 'compaction', afterTokenCount: 4096 }],
    });
    expect(compaction).toStrictEqual({ status: 'available', usedTokens: 4096, source: 'compaction' });
    expect(compaction).not.toHaveProperty('usageBreakdown');

    const unknown = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [ttuOnlyTurn],
    });
    expect(unknown).toStrictEqual({ status: 'unknown' });
  });

  it('recomputes usageBreakdown on provider-turn.updated and preserves turnTokenUsage across null updates', () => {
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, {
      kind: 'snapshot',
      snapshotSequence: 1,
      projection: {
        thread: { id: 'th-usage', title: 'Usage', status: 'running', activeProviderThreadId: 'pt-1' },
        runs: [],
        messages: [],
        turnItems: [],
        runtimeRequests: [],
        providerTurns: [],
        providerThreads: [],
      },
    }, 'th-usage');

    const running = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 2,
      event: {
        id: 'ev-run-1',
        type: 'provider-turn.updated',
        payload: {
          id: 'turn-1',
          providerThreadId: 'pt-1',
          status: 'running',
          tokenUsage: tokenUsage(16870, 16640, 11, '2026-12-20T09:00:27.000Z', 16881),
        },
      },
    }, 'th-usage');
    expect(running.detail?.contextUsage).toMatchObject({ status: 'available', usedTokens: 16881 });
    expect(running.detail?.contextUsage).not.toHaveProperty('usageBreakdown');

    const completed = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 3,
      event: {
        id: 'ev-done-1',
        type: 'provider-turn.updated',
        payload: {
          id: 'turn-1',
          providerThreadId: 'pt-1',
          status: 'completed',
          turnTokenUsage: turnTokenUsage({ inputTokens: 33645, cachedInputTokens: 20992, outputTokens: 48 }),
        },
      },
    }, 'th-usage');
    expect(completed.detail?.contextUsage).toMatchObject({
      status: 'available',
      usedTokens: 16881,
      inputTokens: 16870,
      cachedInputTokens: 16640,
      outputTokens: 11,
    });
    expect(completed.detail?.contextUsage.usageBreakdown?.latestTurn).toMatchObject({
      inputTokens: 33645,
      cachedInputTokens: 20992,
      outputTokens: 48,
      usageStatus: 'complete',
    });
    expect(completed.detail?.contextUsage.usageBreakdown?.session).toStrictEqual({
      inputTokens: 33645,
      cachedInputTokens: 20992,
      outputTokens: 48,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 1,
    });

    // Explicit null tokenUsage + turnTokenUsage preserves both prior values and the breakdown.
    const nullUpdate = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 4,
      event: {
        id: 'ev-null-1',
        type: 'provider-turn.updated',
        payload: { id: 'turn-1', providerThreadId: 'pt-1', status: 'completed', tokenUsage: null, turnTokenUsage: null },
      },
    }, 'th-usage');
    expect(nullUpdate.detail?.contextUsage).toMatchObject({ usedTokens: 16881, inputTokens: 16870 });
    expect(nullUpdate.detail?.contextUsage.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 33645 });
    expect(nullUpdate.detail?.contextUsage.usageBreakdown?.session).toMatchObject({ inputTokens: 33645, turns: 1 });

    // Updating turnTokenUsage on the same turn recomputes the breakdown.
    const updatedSameTurn = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 5,
      event: {
        id: 'ev-upd-1',
        type: 'provider-turn.updated',
        payload: {
          id: 'turn-1',
          providerThreadId: 'pt-1',
          status: 'completed',
          turnTokenUsage: turnTokenUsage({ inputTokens: 34000, cachedInputTokens: 21000, outputTokens: 50 }),
        },
      },
    }, 'th-usage');
    expect(updatedSameTurn.detail?.contextUsage.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 34000 });
    expect(updatedSameTurn.detail?.contextUsage.usageBreakdown?.session).toMatchObject({ inputTokens: 34000, turns: 1 });

    // A new turn accumulates into the session total.
    const nextTurn = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 6,
      event: {
        id: 'ev-new-2',
        type: 'provider-turn.updated',
        payload: {
          id: 'turn-2',
          providerThreadId: 'pt-1',
          status: 'completed',
          tokenUsage: tokenUsage(18411, 18391, 9, '2026-12-20T09:00:30.000Z', 18420),
          turnTokenUsage: turnTokenUsage({ inputTokens: 18411, cachedInputTokens: 18391, outputTokens: 9 }),
        },
      },
    }, 'th-usage');
    expect(nextTurn.detail?.contextUsage).toMatchObject({ usedTokens: 18420 });
    expect(nextTurn.detail?.contextUsage.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 18411 });
    expect(nextTurn.detail?.contextUsage.usageBreakdown?.session).toMatchObject({ inputTokens: 34000 + 18411, turns: 2 });
  });

  it('breaks updatedAt ties in favor of the later array entry for snapshot and latestTurn', () => {
    const sameTimestamp = '2026-12-20T09:00:05.000Z';
    const forward = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'first',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(100, 10, 5, sameTimestamp, 105),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 10, outputTokens: 5 }),
        },
        {
          id: 'second',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(200, 20, 7, sameTimestamp, 207),
          turnTokenUsage: turnTokenUsage({ inputTokens: 200, cachedInputTokens: 20, outputTokens: 7 }),
        },
      ],
    });
    expect(forward).toMatchObject({ usedTokens: 207, inputTokens: 200 });
    expect(forward.usageBreakdown?.latestTurn).toStrictEqual({
      inputTokens: 200,
      cachedInputTokens: 20,
      outputTokens: 7,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      usageStatus: 'complete',
      models: MODELS,
    });

    // Reversed order: the later array entry ('first') wins the tie.
    const reversed = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'second',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(200, 20, 7, sameTimestamp, 207),
          turnTokenUsage: turnTokenUsage({ inputTokens: 200, cachedInputTokens: 20, outputTokens: 7 }),
        },
        {
          id: 'first',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(100, 10, 5, sameTimestamp, 105),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 10, outputTokens: 5 }),
        },
      ],
    });
    expect(reversed).toMatchObject({ usedTokens: 105, inputTokens: 100 });
    expect(reversed.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 100 });
    expect(reversed.usageBreakdown?.session).toMatchObject({ inputTokens: 300, turns: 2 });

    // Missing updatedAt ties at 0 as well: later array entry wins.
    const missingTimestamp = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        { id: 'no-ts-1', providerThreadId: 'pt-1', tokenUsage: { usedTokens: 100, maxTokens: 1000 }, turnTokenUsage: turnTokenUsage({ inputTokens: 100 }) },
        { id: 'no-ts-2', providerThreadId: 'pt-1', tokenUsage: { usedTokens: 200, maxTokens: 1000 }, turnTokenUsage: turnTokenUsage({ inputTokens: 200 }) },
      ],
    });
    expect(missingTimestamp).toMatchObject({ usedTokens: 200 });
    expect(missingTimestamp.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 200 });
  });

  it('emits a session-only breakdown when the selected turn has no turnTokenUsage', () => {
    const usage = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'older',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(100, 50, 10, '2026-12-20T09:00:01.000Z', 110),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 50, outputTokens: 10 }),
        },
        {
          id: 'latest',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(200, 150, 20, '2026-12-20T09:00:02.000Z', 220),
        },
      ],
    });
    expect(usage).toMatchObject({ usedTokens: 220, inputTokens: 200 });
    expect(usage.usageBreakdown).toStrictEqual({
      session: {
        inputTokens: 100,
        cachedInputTokens: 50,
        outputTokens: 10,
        reasoningTokens: 0,
        cacheCreationTokens: 0,
        turns: 1,
      },
    });
    expect(usage.usageBreakdown).not.toHaveProperty('latestTurn');
  });

  it('dedupes session turns by non-empty id with last occurrence winning', () => {
    const usage = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'dup-1',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(100, 10, 5, '2026-12-20T09:00:01.000Z', 105),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 10, outputTokens: 5 }),
        },
        {
          id: 'dup-1',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(300, 30, 7, '2026-12-20T09:00:02.000Z', 307),
          turnTokenUsage: turnTokenUsage({ inputTokens: 300, cachedInputTokens: 30, outputTokens: 7 }),
        },
      ],
    });
    expect(usage).toMatchObject({ usedTokens: 307 });
    expect(usage.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 300 });
    expect(usage.usageBreakdown?.session).toStrictEqual({
      inputTokens: 300,
      cachedInputTokens: 30,
      outputTokens: 7,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 1,
    });
  });

  it('does not let an out-of-scope duplicate id suppress an in-scope turn', () => {
    const usage = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-1' },
      providerTurns: [
        {
          id: 'dup-cross',
          providerThreadId: 'pt-1',
          tokenUsage: tokenUsage(100, 10, 5, '2026-12-20T09:00:01.000Z', 105),
          turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 10, outputTokens: 5 }),
        },
        {
          id: 'dup-cross',
          providerThreadId: 'pt-2',
          tokenUsage: tokenUsage(500, 400, 50, '2026-12-20T09:00:05.000Z', 550),
          turnTokenUsage: turnTokenUsage({ inputTokens: 500, cachedInputTokens: 400, outputTokens: 50 }),
        },
      ],
    });
    expect(usage).toMatchObject({ usedTokens: 105 });
    expect(usage.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 100 });
    expect(usage.usageBreakdown?.session).toStrictEqual({
      inputTokens: 100,
      cachedInputTokens: 10,
      outputTokens: 5,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 1,
    });
  });

  it('keeps unscoped legacy readings out of the active provider snapshot and totals', () => {
    const active = {
      id: 'active', providerThreadId: 'pt-a',
      tokenUsage: { usedTokens: 30 }, turnTokenUsage: { inputTokens: 25, outputTokens: 5 },
    };
    const legacy = {
      id: 'legacy', tokenUsage: { usedTokens: 900 }, turnTokenUsage: { inputTokens: 880, outputTokens: 20 },
    };
    const usage = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-a' },
      providerTurns: [active, legacy],
    });
    expect(usage).toMatchObject({
      usedTokens: 30,
      usageBreakdown: { latestTurn: { inputTokens: 25 }, session: { turns: 1, inputTokens: 25, outputTokens: 5 } },
    });
    const fallback = extractContextUsage({ providerTurns: [active, legacy] });
    expect(fallback).toMatchObject({
      usedTokens: 900, usageBreakdown: { session: { turns: 1, inputTokens: 880, outputTokens: 20 } },
    });
    const switched = extractContextUsage({
      thread: { activeProviderThreadId: 'pt-new' },
      providerThreads: [{ id: 'pt-new', contextUsage: { usedTokens: 50 } }],
      providerTurns: [active, legacy],
    });
    expect(switched).toStrictEqual({ status: 'available', source: 'providerThread', usedTokens: 50 });
  });

  it('recomputes usageBreakdown when provider-thread.updated switches activeProviderThreadId', () => {
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, {
      kind: 'snapshot',
      snapshotSequence: 1,
      projection: {
        thread: { id: 'th-switch', title: 'Switch', status: 'running', activeProviderThreadId: 'pt-1' },
        runs: [],
        messages: [],
        turnItems: [],
        runtimeRequests: [],
        providerTurns: [
          {
            id: 'turn-pt1',
            providerThreadId: 'pt-1',
            tokenUsage: tokenUsage(100, 10, 5, '2026-12-20T09:00:01.000Z', 105),
            turnTokenUsage: turnTokenUsage({ inputTokens: 100, cachedInputTokens: 10, outputTokens: 5 }),
          },
          {
            id: 'turn-pt2',
            providerThreadId: 'pt-2',
            tokenUsage: tokenUsage(500, 400, 50, '2026-12-20T09:00:05.000Z', 550),
            turnTokenUsage: turnTokenUsage({ inputTokens: 500, cachedInputTokens: 400, outputTokens: 50 }),
          },
        ],
        providerThreads: [],
      },
    }, 'th-switch');

    const initial = reduceThreadStreamItem(acc, { kind: 'synchronized' }, 'th-switch');
    expect(initial.detail?.contextUsage).toMatchObject({ usedTokens: 105, inputTokens: 100 });
    expect(initial.detail?.contextUsage.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 100 });
    expect(initial.detail?.contextUsage.usageBreakdown?.session).toStrictEqual({
      inputTokens: 100,
      cachedInputTokens: 10,
      outputTokens: 5,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 1,
    });

    const switched = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 2,
      event: {
        id: 'ev-pt-switch',
        type: 'provider-thread.updated',
        payload: {
          id: 'pt-2',
          appThreadId: 'th-switch',
          status: 'active',
          firstRunOrdinal: 1,
          nativeThreadRef: 'native-2',
          providerSessionId: 'sess-2',
        },
      },
    }, 'th-switch');
    expect((acc.rawProjection.thread as Record<string, unknown>).activeProviderThreadId).toBe('pt-2');
    expect(switched.detail?.contextUsage).toMatchObject({ usedTokens: 550, inputTokens: 500 });
    expect(switched.detail?.contextUsage.usageBreakdown?.latestTurn).toMatchObject({ inputTokens: 500 });
    expect(switched.detail?.contextUsage.usageBreakdown?.session).toStrictEqual({
      inputTokens: 500,
      cachedInputTokens: 400,
      outputTokens: 50,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      turns: 1,
    });
  });
});

describe('live context usage projection', () => {
  const thread = { id: 'chat', activeProviderThreadId: 'pt-a', status: 'running' };
  const firstTurn = {
    id: 'turn-1', providerThreadId: 'pt-a',
    tokenUsage: { usedTokens: 120, updatedAt: '2026-12-29T09:01:00Z' },
    turnTokenUsage: { inputTokens: 100, outputTokens: 20 },
  };
  const otherTurn = {
    id: 'turn-2', providerThreadId: 'pt-b',
    tokenUsage: { usedTokens: 300, updatedAt: '2026-12-29T09:00:00Z' },
    turnTokenUsage: { inputTokens: 270, outputTokens: 30 },
  };

  function stream(projection: Record<string, unknown>) {
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, { kind: 'snapshot', snapshotSequence: 1, projection }, thread.id);
    let sequence = 1;
    return (type: string, payload: Record<string, unknown>) => {
      sequence++;
      return reduceThreadStreamItem(acc, {
        kind: 'event', sequence, event: { id: `ev-${sequence}`, type, payload },
      }, thread.id).detail?.contextUsage;
    };
  }

  const undone = {
    id: 'turn-undo', providerThreadId: 'pt-a', runAttemptId: 'attempt-2',
    tokenUsage: { usedTokens: 970, updatedAt: '2026-12-29T09:02:00Z' },
    turnTokenUsage: { inputTokens: 900, cachedInputTokens: 810, outputTokens: 70 },
  };
  const rewind = {
    thread,
    runs: [{ id: 'run-1', status: 'completed' }, { id: 'run-2', status: 'rolled_back' }],
    attempts: [{ id: 'attempt-1', runId: 'run-1' }, { id: 'attempt-2', runId: 'run-2' }],
    providerTurns: [{ ...firstTurn, runAttemptId: 'attempt-1' }, undone],
    providerThreads: [{ id: 'pt-a', contextUsage: { usedTokens: 970 } }],
  };

  it('R2 rewind keeps prior usage and totals on the same provider thread', () => {
    const { detail } = parseThreadSnapshot({ projection: rewind });
    expect(detail.contextUsage).toMatchObject({
      source: 'providerTurn', usedTokens: 120,
      usageBreakdown: { latestTurn: { inputTokens: 100 }, session: { turns: 1, inputTokens: 100 } },
    });
    expect(detail.contextUsage.usageBreakdown?.session?.cachedInputTokens).toBeUndefined();
  });

  it('R2 rewind excludes delayed turn readings and accepts the next real turn', () => {
    const send = stream({ ...rewind, runs: [{ id: 'run-2', status: 'running' }] });
    expect(send('run.updated', { id: 'run-2', status: 'rolled_back' })?.usedTokens).toBe(120);
    expect(send('provider-turn.updated', {
      id: undone.id, providerThreadId: 'pt-a', tokenUsage: { usedTokens: 999, updatedAt: '2026-12-29T09:03:00Z' },
    })?.usedTokens).toBe(120);
    expect(send('provider-thread.updated', rewind.providerThreads[0]!)?.usedTokens).toBe(120);
    const next = send('provider-turn.updated', {
      id: 'turn-3', providerThreadId: 'pt-a', runAttemptId: 'attempt-3',
      tokenUsage: { usedTokens: 130, updatedAt: '2026-12-29T09:04:00Z' },
      turnTokenUsage: { inputTokens: 30, outputTokens: 10 },
    });
    expect(next).toMatchObject({ usedTokens: 130, usageBreakdown: { session: { inputTokens: 130, turns: 2 } } });
  });

  it('R2 rewind uses live run-attempt events when retries share a run', () => {
    const send = stream({ ...rewind, runs: [], attempts: [] });
    send('run.created', { id: 'run-2', status: 'running' });
    send('run-attempt.created', { id: 'attempt-2', runId: 'run-2' });
    send('run-attempt.updated', { id: 'attempt-2', status: 'superseded' });
    expect(send('run.updated', { id: 'run-2', activeAttemptId: 'retry', status: 'rolled_back' })?.usedTokens).toBe(120);
  });

  it('R2 rewind skips an obsolete thread reading and recovers from the last retained compaction', () => {
    const snapshot = {
      ...rewind, providerTurns: [undone], attempts: [],
      runs: [{ id: 'run-2', activeAttemptId: 'attempt-2', status: 'rolled_back' }],
      turnItems: [{ id: 'compact', type: 'compaction', runId: 'run-1', afterTokenCount: 42 }],
    };
    expect(extractContextUsage(snapshot)).toMatchObject({ source: 'compaction', usedTokens: 42 });
    expect(extractContextUsage({ ...snapshot, providerTurns: [firstTurn] })).toMatchObject({ usedTokens: 120 });
  });

  it('R2 rewind follows a late node association for a provider turn without an attempt id', () => {
    const send = stream({ ...rewind, providerTurns: [firstTurn, { ...undone, nodeId: 'node', runAttemptId: null }] });
    expect(send('node.updated', { id: 'node', runId: 'run-2' })?.usedTokens).toBe(120);
  });

  it('R2 rewind accepts a thread reading owned by the next run on the same provider', () => {
    const send = stream({ ...rewind, providerTurns: [undone] });
    expect(send('provider-thread.updated', { id: 'pt-a', contextUsage: { usedTokens: 970 } })?.status).toBe('unknown');
    send('run.created', { id: 'run-3', ordinal: 3, status: 'running', providerThreadId: 'pt-a' });
    expect(send('provider-thread.updated', { id: 'pt-a', lastRunOrdinal: 3, contextUsage: { usedTokens: 25 } })).toMatchObject({
      source: 'providerThread', usedTokens: 25,
    });
  });

  it('R2 rewind ignores a provider summary copied forward when the checkpoint resets lastRunOrdinal', () => {
    const send = stream({
      ...rewind,
      runs: [
        { id: 'run-1', providerThreadId: 'pt-a', ordinal: 1, status: 'completed' },
        { id: 'run-2', providerThreadId: 'pt-a', ordinal: 2, status: 'completed' },
      ],
      providerTurns: [undone],
      turnItems: [{ id: 'kept', runId: 'run-1', type: 'compaction', afterTokenCount: 42 }],
    });
    send('provider-thread.updated', { id: 'pt-a', lastRunOrdinal: 1 });
    expect(send('run.updated', { id: 'run-2', status: 'rolled_back' })).toMatchObject({
      source: 'compaction', usedTokens: 42,
    });
  });

  it('reprojects the active usage on thread.provider-switched without waiting for another turn', () => {
    const send = stream({ thread, providerTurns: [firstTurn, otherTurn] });
    const next = send('thread.provider-switched', { ...thread, activeProviderThreadId: 'pt-b' });
    expect(next).toMatchObject({
      usedTokens: 300, usageBreakdown: { latestTurn: { inputTokens: 270 }, session: { turns: 1, inputTokens: 270 } },
    });
  });

  it('does not overwrite another provider thread when live turn ids collide', () => {
    const send = stream({ thread, providerTurns: [firstTurn] });
    const next = send('provider-turn.updated', { ...otherTurn, id: firstTurn.id });
    expect(next).toMatchObject({ usedTokens: 120, usageBreakdown: { session: { turns: 1, inputTokens: 100 } } });
    const switched = send('provider-thread.updated', { id: 'pt-b', appThreadId: 'chat' });
    expect(switched).toMatchObject({ usedTokens: 300, usageBreakdown: { session: { turns: 1, inputTokens: 270 } } });
  });

  it('preserves a newer window reading when a later turn event carries an older sample', () => {
    const send = stream({ thread, providerTurns: [firstTurn] });
    const next = send('provider-turn.updated', {
      id: 'turn-1', providerThreadId: 'pt-a', status: 'completed',
      tokenUsage: { usedTokens: 50, updatedAt: '2026-12-29T09:00:00Z' },
      turnTokenUsage: { inputTokens: 180, outputTokens: 30 },
    });
    expect(next).toMatchObject({
      usedTokens: 120, updatedAt: '2026-12-29T09:01:00Z',
      usageBreakdown: { latestTurn: { inputTokens: 180 }, session: { turns: 1, inputTokens: 180 } },
    });
  });

  it('keeps the last valid window when a newer event has a malformed reading', () => {
    const send = stream({ thread, providerTurns: [firstTurn] });
    expect(send('provider-turn.updated', {
      ...firstTurn, tokenUsage: { usedTokens: -1, updatedAt: '2026-12-29T09:02:00Z' },
    })).toMatchObject({ usedTokens: 120, updatedAt: firstTurn.tokenUsage.updatedAt });
    expect(send('provider-turn.updated', {
      ...firstTurn, tokenUsage: { usedTokens: 0, updatedAt: '2026-12-29T09:03:00Z' },
    })).toMatchObject({ usedTokens: 0 });
  });

  it('ignores stale provider-thread reports without reactivating a retired provider', () => {
    const provider = {
      id: 'pt-a', appThreadId: 'chat', updatedAt: '2026-12-29T09:01:00Z', contextUsage: { usedTokens: 120 },
    };
    const send = stream({ thread, providerThreads: [provider], providerTurns: [otherTurn] });
    const stale = { ...provider, updatedAt: '2026-12-29T09:00:00Z', contextUsage: { usedTokens: 50 } };
    expect(send('provider-thread.updated', stale)).toMatchObject({ usedTokens: 120 });
    expect(send('thread.provider-switched', { ...thread, activeProviderThreadId: 'pt-b' })).toMatchObject({ usedTokens: 300 });
    expect(send('provider-thread.updated', stale)).toMatchObject({ usedTokens: 300 });
    expect(send('provider-thread.updated', {
      ...provider, updatedAt: '2026-12-29T09:02:00Z', contextUsage: { usedTokens: 0 },
    })).toMatchObject({ usedTokens: 0 });
  });

  it('retains a valid provider-thread window across malformed readings and accepts a subsequent zero', () => {
    const provider = { id: 'pt-a', appThreadId: 'chat', contextUsage: { usedTokens: 120 } };
    const send = stream({ thread, providerThreads: [provider] });
    expect(send('provider-thread.updated', { ...provider, contextUsage: { usedTokens: -1 } })).toMatchObject({
      usedTokens: 120, source: 'providerThread',
    });
    expect(send('provider-thread.updated', { ...provider, contextUsage: { usedTokens: 0 } })).toMatchObject({
      usedTokens: 0, source: 'providerThread',
    });
  });

  it('updates the effective turn after a bounded snapshot contains duplicate rows', () => {
    const send = stream({ thread, providerTurns: [firstTurn, { ...firstTurn, turnTokenUsage: { inputTokens: 110 } }] });
    expect(send('provider-turn.updated', {
      ...firstTurn, turnTokenUsage: { inputTokens: 130, outputTokens: 12 },
    })).toMatchObject({
      usageBreakdown: { latestTurn: { inputTokens: 130 }, session: { turns: 1, inputTokens: 130, outputTokens: 12 } },
    });
  });

  it('recovers local compaction usage from visible-only bounded history', () => {
    const snapshot = parseThreadSnapshot({
      projection: {
        thread,
        turnItems: [],
        visibleTurnItems: [
          { visibility: 'local', sourceThreadId: 'chat', item: { id: 'c1', type: 'compaction', afterTokenCount: 42 } },
          { visibility: 'inherited', sourceThreadId: 'other', item: { id: 'c2', type: 'compaction', afterTokenCount: 91 } },
        ],
      },
    });
    expect(snapshot.detail.contextUsage).toStrictEqual({ status: 'available', usedTokens: 42, source: 'compaction' });
    expect(snapshot.rawProjection.turnItems).toStrictEqual([]);
    expect(extractContextUsage(snapshot.rawProjection)).toStrictEqual(snapshot.detail.contextUsage);
  });

  it('prefers a scoped compaction snapshot over a different provider turn', () => {
    const usage = extractContextUsage({
      thread,
      providerTurns: [otherTurn],
      turnItems: [{ id: 'compact', type: 'compaction', providerThreadId: 'pt-a', afterTokenCount: 40 }],
    });
    expect(usage).toStrictEqual({ status: 'available', usedTokens: 40, source: 'compaction' });
  });

  it('refreshes live compaction counts when a turn item arrives', () => {
    const send = stream({
      thread,
      visibleTurnItems: [
        { visibility: 'local', sourceThreadId: 'chat', item: { id: 'old', type: 'compaction', afterTokenCount: 22 } },
      ],
    });
    const next = send('turn-item.updated', {
      id: 'compact', type: 'compaction', providerThreadId: 'pt-a', afterTokenCount: 40,
    });
    expect(next).toStrictEqual({ status: 'available', usedTokens: 40, source: 'compaction' });
    const other = send('turn-item.updated', {
      id: 'foreign', type: 'compaction', providerThreadId: 'pt-b', afterTokenCount: 95,
    });
    expect(other).toStrictEqual({ status: 'available', usedTokens: 40, source: 'compaction' });
  });

  it('applies and invalidates a matching fork report on context-transfer events', () => {
    const send = stream({
      thread: {
        ...thread, modelSelection: { instanceId: 'codex' },
        forkedFrom: { type: 'run', threadId: 'source', runId: 'run-1' },
      },
    });
    const transfer = {
      id: 'transfer-1', type: 'fork', sourceThreadId: 'source', targetThreadId: 'chat',
      sourcePoint: { runId: 'run-1' }, sourceProviderInstanceId: 'codex',
      status: 'pending', sourceTokenUsage: { usedTokens: 90 },
    };
    expect(send('context-transfer.created', transfer)).toStrictEqual({
      status: 'available', usedTokens: 90, source: 'contextTransfer',
    });
    expect(send('context-transfer.updated', { ...transfer, status: 'failed' })).toStrictEqual({ status: 'unknown' });
  });
});

describe('long conversation projection regressions', () => {
  const baseThread = {
    id: 'th-long',
    projectId: 'p1',
    title: '长对话',
    modelSelection: { instanceId: 'codex', model: 'gpt-5' },
    runtimeMode: 'approval-required',
    interactionMode: 'default',
    lastVisitedAt: '2026-12-30T01:00:00.000Z',
    settledOverride: null,
    settledAt: null,
    archivedAt: null,
  };

  it('counts a real pending runtime request summary that has no status field', () => {
    const snapshot = parseShellSnapshot({
      snapshotSequence: 3,
      projects: [],
      threads: [
        {
          id: 'th-pending',
          title: '等待审批',
          status: 'waiting',
          pendingRuntimeRequest: {
            id: 'req-real',
            kind: 'command',
            createdAt: '2026-12-30T02:00:00.000Z',
            blocking: true,
          },
        },
        {
          id: 'th-resolved',
          title: '已处理',
          status: 'completed',
          pendingRuntimeRequest: { id: 'req-old', kind: 'command', status: 'resolved' },
        },
        {
          id: 'th-cancelled',
          title: '已取消',
          status: 'cancelled',
          pendingRuntimeRequest: { id: 'req-old-2', kind: 'command', status: 'cancelled' },
        },
      ],
    });

    expect(snapshot.threads.find(thread => thread.threadId === 'th-pending')?.pendingRequestCount).toBe(1);
    expect(snapshot.threads.find(thread => thread.threadId === 'th-resolved')?.pendingRequestCount).toBeUndefined();
    expect(snapshot.threads.find(thread => thread.threadId === 'th-cancelled')?.pendingRequestCount).toBeUndefined();
  });

  it('hydrates shell status, latest run completion, and unread state from a bounded projection snapshot', () => {
    const running = parseThreadSnapshot({
      snapshotSequence: 5,
      projection: {
        thread: { ...baseThread, id: 'th-running' },
        runs: [
          { id: 'run-1', status: 'completed', ordinal: 1, userMessageId: 'u1', completedAt: '2026-12-30T02:00:00.000Z' },
          { id: 'run-2', status: 'running', ordinal: 2, userMessageId: 'u2', startedAt: '2026-12-30T03:00:00.000Z' },
        ],
        messages: [],
        turnItems: [],
        runtimeRequests: [],
      },
    });
    expect(running.detail.thread).toMatchObject({
      status: 'running',
      latestRunId: 'run-2',
    });
    expect(running.detail.thread.latestRunCompletedAt).toBeUndefined();
    expect(running.detail.activeRunId).toBe('run-2');

    const completed = parseThreadSnapshot({
      snapshotSequence: 6,
      projection: {
        thread: { ...baseThread, id: 'th-completed' },
        runs: [
          { id: 'run-1', status: 'completed', ordinal: 1, userMessageId: 'u1', completedAt: '2026-12-30T02:00:00.000Z' },
          { id: 'run-2', status: 'completed', ordinal: 2, userMessageId: 'u2', completedAt: '2026-12-30T03:00:00.000Z' },
        ],
        messages: [],
        turnItems: [],
        runtimeRequests: [],
      },
    });
    expect(completed.detail.thread).toMatchObject({
      status: 'completed',
      latestRunId: 'run-2',
      latestRunCompletedAt: '2026-12-30T03:00:00.000Z',
      unread: true,
    });
  });

  it('selects the latest unheld and highest-ordinal active run when hydrating a snapshot', () => {
    const held = parseThreadSnapshot({
      snapshotSequence: 7,
      projection: {
        thread: { ...baseThread, id: 'th-held' },
        runs: [
          { id: 'run-done', status: 'completed', ordinal: 1, completedAt: '2026-12-30T02:00:00.000Z' },
          { id: 'run-held', status: 'queued', ordinal: 2, queueHeld: true, userMessageId: 'u2' },
        ],
        messages: [],
        turnItems: [],
        runtimeRequests: [],
      },
    });
    expect(held.detail.activeRunId).toBeUndefined();
    expect(held.detail.latestRunId).toBe('run-done');
    expect(held.detail.thread.status).toBe('completed');

    const overlapping = parseThreadSnapshot({
      snapshotSequence: 8,
      projection: {
        thread: { ...baseThread, id: 'th-overlap' },
        runs: [
          { id: 'run-a', status: 'running', ordinal: 5 },
          { id: 'run-b', status: 'starting', ordinal: 6 },
          { id: 'run-c', status: 'queued', ordinal: 7 },
        ],
        messages: [],
        turnItems: [],
        runtimeRequests: [],
      },
    });
    expect(overlapping.detail.activeRunId).toBe('run-b');
    expect(overlapping.detail.latestRunId).toBe('run-c');
    expect(overlapping.detail.thread.status).toBe('queued');
  });

  it('keeps the running run active while a queued run is created and does not clear it on earlier completion', () => {
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, {
      kind: 'snapshot',
      snapshotSequence: 10,
      projection: {
        thread: { ...baseThread, id: 'th-queue' },
        runs: [{ id: 'run-1', status: 'running', ordinal: 1, userMessageId: 'u1' }],
        messages: [],
        turnItems: [],
        runtimeRequests: [],
      },
    }, 'th-queue');

    reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 11,
      event: {
        id: 'ev-queue',
        type: 'run.created',
        payload: { id: 'run-2', status: 'queued', ordinal: 2, userMessageId: 'u2' },
      },
    }, 'th-queue');
    expect(acc.detail?.activeRunId).toBe('run-1');
    expect(acc.detail?.latestRunId).toBe('run-2');
    expect(acc.detail?.thread.status).toBe('queued');

    reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 12,
      event: {
        id: 'ev-finish',
        type: 'run.updated',
        payload: { id: 'run-1', status: 'completed', ordinal: 1, userMessageId: 'u1', completedAt: '2026-12-30T03:00:00.000Z' },
      },
    }, 'th-queue');
    expect(acc.detail?.activeRunId).toBeUndefined();
    expect(acc.detail?.latestRunId).toBe('run-2');
    expect(acc.detail?.thread.status).toBe('queued');
  });

  it('keeps derived running status and latest run when a thread metadata event arrives', () => {
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, {
      kind: 'snapshot',
      snapshotSequence: 20,
      projection: {
        thread: { ...baseThread, id: 'th-rename' },
        runs: [{ id: 'run-live', status: 'running', ordinal: 4, userMessageId: 'u-live' }],
        messages: [],
        turnItems: [],
        runtimeRequests: [],
      },
    }, 'th-rename');
    expect(acc.detail?.thread.status).toBe('running');

    const renamed = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 21,
      event: {
        id: 'ev-rename',
        type: 'thread.metadata-updated',
        payload: { ...baseThread, id: 'th-rename', title: '重命名后的会话' },
      },
    }, 'th-rename');
    expect(renamed.detail?.thread).toMatchObject({
      title: '重命名后的会话',
      status: 'running',
      latestRunId: 'run-live',
    });
    expect(renamed.detail?.activeRunId).toBe('run-live');
    expect(renamed.detail?.latestRunId).toBe('run-live');
  });

  it('hides undone messages and uses the previous compaction after a run rolls back', () => {
    const projection = {
      thread: { ...baseThread, id: 'th-rewind' },
      runs: [
        { id: 'run-1', status: 'completed', ordinal: 1, userMessageId: 'u1', completedAt: '2026-12-30T02:00:00.000Z' },
        { id: 'run-2', status: 'running', ordinal: 2, userMessageId: 'u2' },
      ],
      messages: [
        { id: 'u1', runId: 'run-1', role: 'user', text: '第一问', streaming: false },
        { id: 'a1', runId: 'run-1', role: 'assistant', text: '第一答', streaming: false },
        { id: 'u2', runId: 'run-2', role: 'user', text: '第二问', streaming: false },
        { id: 'a2', runId: 'run-2', role: 'assistant', text: '第二答', streaming: true },
      ],
      turnItems: [
        { id: 'c1', runId: 'run-1', ordinal: 1, type: 'compaction', status: 'completed', afterTokenCount: 40 },
        { id: 'c2', runId: 'run-2', ordinal: 2, type: 'compaction', status: 'completed', afterTokenCount: 90 },
        { id: 'cmd-2', runId: 'run-2', ordinal: 3, type: 'command_execution', status: 'running', input: 'echo undone' },
      ],
      runtimeRequests: [],
    };
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    const initial = reduceThreadStreamItem(acc, {
      kind: 'snapshot',
      snapshotSequence: 30,
      projection,
    }, 'th-rewind');
    expect(initial.detail?.contextUsage).toEqual({ status: 'available', usedTokens: 90, source: 'compaction' });

    const rolledBack = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 31,
      event: {
        id: 'ev-rollback',
        type: 'run.updated',
        payload: { ...projection.runs[1], status: 'rolled_back', completedAt: '2026-12-30T03:00:00.000Z' },
      },
    }, 'th-rewind');
    expect(rolledBack.detail?.messages.map(message => message.id)).toEqual(['u1', 'a1']);
    expect(rolledBack.detail?.turnItems.map(item => item.id)).toEqual(['c1']);
    expect(rolledBack.detail?.contextUsage).toEqual({ status: 'available', usedTokens: 40, source: 'compaction' });

    const resynced = parseThreadSnapshot({
      snapshotSequence: 32,
      projection: {
        ...projection,
        runs: [projection.runs[0], { ...projection.runs[1], status: 'rolled_back', completedAt: '2026-12-30T03:00:00.000Z' }],
      },
    });
    expect(resynced.detail.messages.map(message => message.id)).toEqual(['u1', 'a1']);
    expect(resynced.detail.contextUsage).toEqual({ status: 'available', usedTokens: 40, source: 'compaction' });
  });

  const approval = { id: 'approval', nodeId: 'n2', kind: 'command', status: 'pending' };
  const question = { id: 'question', nodeId: 'q2', kind: 'user_input', status: 'pending' };
  const pendingProjection = {
    thread: baseThread,
    runs: [{ id: 'r2', status: 'waiting', rootNodeId: 'root' }],
    nodes: [{ id: 'n2', runId: 'r2' }, { id: 'q2', runId: 'r2' }],
    runtimeRequests: [approval, question],
  };

  function requestStream(projection: Record<string, unknown>) {
    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, { kind: 'snapshot', snapshotSequence: 0, projection }, baseThread.id);
    let sequence = 0;
    return (type: string, payload: Record<string, unknown>) => reduceThreadStreamItem(acc, {
      kind: 'event', sequence: ++sequence, event: { id: String(sequence), type, payload },
    }, baseThread.id).detail!;
  }

  it('R2 rewind removes pending approvals and input badges from snapshots and live updates', () => {
    const rolledBack = { id: 'r2', status: 'rolled_back' };
    const send = requestStream(pendingProjection);
    expect(send('thread.metadata-updated', { title: '审批中' }).thread.pendingRequestCount).toBe(2);
    for (const detail of [
      send('run.updated', rolledBack),
      send('runtime-request.updated', { id: approval.id, status: 'pending' }),
      send('thread.metadata-updated', { title: '已撤回' }),
      parseThreadSnapshot({ ...pendingProjection, runs: [rolledBack] }).detail,
    ]) {
      expect(detail.runtimeRequests).toEqual([]);
      expect(detail.thread.pendingRequestCount).toBeUndefined();
    }
  });

  it('R2 rewind keeps unrelated approvals visible when node events arrive first', () => {
    const send = requestStream({
      ...pendingProjection,
      runtimeRequests: [...pendingProjection.runtimeRequests, { ...approval, id: 'keep', nodeId: 'n1' }],
    });
    const partial = send('node.updated', { id: 'n2', status: 'rolled_back' });
    expect(partial.runtimeRequests.map(req => req.id)).toEqual(['keep']);
    expect(partial.thread.pendingRequestCount).toBe(2);
    const final = send('run.updated', { id: 'r2', status: 'rolled_back' });
    expect(final.runtimeRequests.map(req => req.id)).toEqual(['keep']);
    expect(final.thread.pendingRequestCount).toBe(1);
  });

  it('R2 rewind resolves bounded requests through a root or provider turn and retains unlinked legacy cards', () => {
    const { detail } = parseThreadSnapshot({
      thread: baseThread,
      runs: [{ id: 'r2', status: 'rolled_back', rootNodeId: 'root', activeAttemptId: 'a2' }],
      providerTurns: [{ id: 'turn-2', runAttemptId: 'a2' }],
      runtimeRequests: [
        { ...approval, nodeId: 'root' },
        { ...question, providerTurnId: 'turn-2' },
        { ...approval, id: 'keep', nodeId: 'unlinked' },
      ],
    });
    expect(detail.runtimeRequests.map(req => req.id)).toEqual(['keep']);
    expect(detail.thread.pendingRequestCount).toBe(1);
  });

  it('R2 rewind keeps the pending summary in a legacy snapshot without a request list', () => {
    const thread = { ...baseThread, pendingRuntimeRequest: { id: 'pending', kind: 'command' } };
    const send = requestStream({ thread });
    expect(parseThreadSnapshot({ thread }).detail.thread.pendingRequestCount).toBe(1);
    expect(send('thread.metadata-updated', { title: '新标题' }).thread.pendingRequestCount).toBe(1);
    expect(send('runtime-request.updated', { id: 'pending', status: 'resolved' }).thread.pendingRequestCount).toBeUndefined();
  });

  it('R2 clears a legacy pending summary when the snapshot has a rolled-back run but no request list', () => {
    const thread = { ...baseThread, pendingRuntimeRequest: { id: 'pending', kind: 'command' } };
    const projection = { thread, runs: [{ id: 'r2', status: 'rolled_back' }] };
    const parsed = parseThreadSnapshot(projection);
    expect(parsed.detail.thread.pendingRequestCount).toBeUndefined();
    expect(parsed.rawProjection.thread).not.toHaveProperty('pendingRuntimeRequest');
    expect(thread.pendingRuntimeRequest.id).toBe('pending');

    const send = requestStream(projection);
    expect(send('thread.metadata-updated', { title: '已撤回' }).thread.pendingRequestCount).toBeUndefined();
    send('run.created', { id: 'retry', status: 'running' });
    expect(send('thread.metadata-updated', { title: '重试' }).thread.pendingRequestCount).toBeUndefined();
  });

  it('R2 preserves a legacy pending summary when only an older run rolled back', () => {
    const thread = { ...baseThread, pendingRuntimeRequest: { id: 'pending', kind: 'command' } };
    const projection = {
      thread,
      runs: [
        { id: 'old', status: 'rolled_back', ordinal: 1 },
        { id: 'new', status: 'waiting', ordinal: 2 },
      ],
    };

    expect(parseThreadSnapshot(projection).detail.thread.pendingRequestCount).toBe(1);

    const send = requestStream(projection);
    expect(send('thread.metadata-updated', { title: '等待新审批' }).thread.pendingRequestCount).toBe(1);
  });

  it.each(['running', 'waiting'])('R2 keeps a legacy approval on the %s run if a later queued run is rolled back', status => {
    const projection = {
      thread: { ...baseThread, pendingRuntimeRequest: { id: 'active', kind: 'command' } },
      runs: [
        { id: 'active', status, ordinal: 1 },
        { id: 'later', status: 'queued', ordinal: 2 },
      ],
    };
    const send = requestStream(projection);
    const rollback = send('run.updated', { id: 'later', status: 'rolled_back' });
    expect(rollback.activeRunId).toBe(status === 'running' ? 'active' : undefined);
    expect(rollback.thread.pendingRequestCount).toBe(1);
    expect(send('thread.metadata-updated', { title: '正在审批' }).thread.pendingRequestCount).toBe(1);
  });

  it('R2 honors an explicit legacy request owner when another run is active', () => {
    const send = requestStream({
      thread: { ...baseThread, pendingRuntimeRequest: { id: 'pending', runId: 'old' } },
      runs: [{ id: 'old', status: 'waiting' }, { id: 'new', status: 'running' }],
    });
    expect(send('run.updated', { id: 'old', status: 'rolled_back' }).thread.pendingRequestCount).toBeUndefined();
    expect(send('thread.updated', {
      pendingRuntimeRequest: { id: 'new-req', runId: 'new' },
    }).thread.pendingRequestCount).toBe(1);
  });

  it('R2 does not revive a withdrawn legacy summary when the next run is renamed', () => {
    const send = requestStream({
      thread: { ...baseThread, pendingRuntimeRequest: { id: 'old-req', kind: 'command' } },
      runs: [{ id: 'old', status: 'waiting', ordinal: 1 }],
    });
    expect(send('run.updated', { id: 'old', status: 'rolled_back' }).thread.pendingRequestCount).toBeUndefined();
    send('run.created', { id: 'new', ordinal: 2, status: 'running' });
    expect(send('thread.metadata-updated', { title: '重试' }).thread.pendingRequestCount).toBeUndefined();
    expect(send('thread.updated', {
      pendingRuntimeRequest: { id: 'new-req', kind: 'command' },
    }).thread.pendingRequestCount).toBe(1);
  });

  it('R2 rewind drops a legacy approval when an attempt and provider turn arrive after rollback', () => {
    const send = requestStream({
      thread: baseThread, runs: [{ id: 'r2', status: 'rolled_back' }],
      runtimeRequests: [{ ...approval, providerTurnId: 'turn-2' }],
    });
    expect(send('run-attempt.updated', { id: 'a2', runId: 'r2' }).runtimeRequests).toHaveLength(1);
    const detail = send('provider-turn.updated', { id: 'turn-2', runAttemptId: 'a2', providerThreadId: 'pt' });
    expect(detail.runtimeRequests).toEqual([]);
    expect(detail.thread.pendingRequestCount).toBeUndefined();
  });

  it('R2 rewind uses approval and input item owners in a bounded timeline missing the node table', () => {
    const projection = {
      thread: baseThread, runs: [{ id: 'r2', status: 'rolled_back' }],
      runtimeRequests: [approval, question],
      turnItems: [{ id: 't', type: 'approval_request', requestId: approval.id, runId: 'r2' }],
      visibleTurnItems: [{ visibility: 'local', item: {
        id: 'v', type: 'user_input_request', requestId: question.id, runId: 'r2',
      } }],
    };
    const snapshot = parseThreadSnapshot(projection).detail;
    expect(snapshot.runtimeRequests).toEqual([]);
    expect(snapshot.thread.pendingRequestCount).toBeUndefined();
    const send = requestStream({ ...projection, turnItems: [] });
    expect(send('turn-item.updated', projection.turnItems[0]!).runtimeRequests).toEqual([]);
  });

  it('R2 rewind retains a live approval when two providers reuse a native turn id', () => {
    const snapshot = parseThreadSnapshot({
      thread: baseThread, runs: [{ id: 'old', status: 'rolled_back' }, { id: 'new', status: 'waiting' }],
      nodes: [{ id: 'live-node', runId: 'new' }],
      attempts: [{ id: 'old-a', runId: 'old' }, { id: 'new-a', runId: 'new' }],
      providerTurns: [
        { id: 'shared', providerThreadId: 'old-pt', runAttemptId: 'old-a' },
        { id: 'shared', providerThreadId: 'new-pt', runAttemptId: 'new-a' },
      ],
      runtimeRequests: [{ ...approval, providerTurnId: 'shared', nodeId: 'live-node' }],
    }).detail;
    expect(snapshot.runtimeRequests.map(row => row.id)).toEqual([approval.id]);
    expect(snapshot.thread.pendingRequestCount).toBe(1);
  });

  it('classifies a hyphenated file-change approval as a high-risk write operation', () => {
    const snapshot = parseThreadSnapshot({
      snapshotSequence: 40,
      projection: {
        thread: { ...baseThread, id: 'th-file-risk' },
        runs: [{ id: 'run-file', status: 'running', ordinal: 1 }],
        messages: [],
        turnItems: [
          {
            id: 'fc-1', runId: 'run-file', providerTurnId: 'pt-1', ordinal: 1,
            type: 'file_change', status: 'running', fileName: 'notes/plan.md',
          },
          {
            id: 'appr-1', runId: 'run-file', providerTurnId: 'pt-1', ordinal: 2,
            type: 'approval_request', status: 'waiting', requestId: 'req-file',
            requestKind: 'file-change', prompt: 'Allow this change?',
          },
        ],
        runtimeRequests: [{
          id: 'req-file', nodeId: 'node-1', providerTurnId: 'pt-1',
          kind: 'file-change', status: 'pending',
          responseCapability: { type: 'live', supportsFeedback: false },
          createdAt: '2026-12-30T04:00:00.000Z',
        }],
      },
    }, 'th-file-risk');
    expect(snapshot.detail.runtimeRequests[0]).toMatchObject({
      id: 'req-file',
      operation: 'write',
      risk: 'high',
    });
  });

  it('projects the changed file and diff into a file-change step and pending approval', () => {
    const diff = '@@ -1 +1,2 @@\n-old\n+new\n+more';
    const snapshot = parseThreadSnapshot({
      snapshotSequence: 41,
      projection: {
        thread: { ...baseThread, id: 'th-file-detail' },
        runs: [{ id: 'run-file', status: 'running', ordinal: 1 }],
        messages: [],
        turnItems: [
          {
            id: 'fc-1', runId: 'run-file', providerTurnId: 'pt-1', ordinal: 1,
            type: 'file_change', status: 'running', fileName: 'notes/plan.md',
            additions: 2, deletions: 1, diffStr: diff,
          },
          {
            id: 'appr-1', runId: 'run-file', providerTurnId: 'pt-1', ordinal: 2,
            type: 'approval_request', status: 'waiting', requestId: 'req-file',
            requestKind: 'file-change', prompt: '允许修改文件？',
          },
        ],
        runtimeRequests: [{
          id: 'req-file', nodeId: 'node-1', providerTurnId: 'pt-1',
          kind: 'file-change', status: 'pending',
          responseCapability: { type: 'live', supportsFeedback: false },
          createdAt: '2026-12-30T04:00:00.000Z',
        }],
      },
    }, 'th-file-detail');

    const changeStep = snapshot.detail.turnItems.find(item => item.id === 'fc-1');
    expect(changeStep).toMatchObject({ title: 'notes/plan.md' });
    expect(changeStep?.detail).toContain('+2');
    expect(changeStep?.body).toContain('@@ -1 +1,2 @@');
    const approval = snapshot.detail.runtimeRequests[0];
    expect(approval).toMatchObject({
      id: 'req-file',
      title: '允许修改文件？',
      turnItemId: 'fc-1',
      operation: 'write',
      risk: 'high',
    });
    expect(`${approval?.command ?? ''}\n${approval?.detail ?? ''}`).toContain('notes/plan.md');
    expect(`${approval?.command ?? ''}\n${approval?.detail ?? ''}`).toContain('@@ -1 +1,2 @@');
  });

  it.each(['full', 'partial', 'bounded'])('R2 updates the diff of a pending file approval on a %s item update', mode => {
    const file = {
      id: 'change', type: 'file_change', fileName: '周会.md', diffStr: '-周四\n+周五',
      providerTurnId: 'pt', runId: 'run', ordinal: 1,
    };
    const prompt = { id: 'prompt', type: 'approval_request', requestId: 'req', providerTurnId: 'pt', runId: 'run' };
    const send = requestStream({
      thread: baseThread,
      runs: [{ id: 'run', status: 'waiting' }],
      turnItems: mode === 'bounded' ? [prompt] : [file, prompt],
      visibleTurnItems: mode === 'bounded' ? [{ visibility: 'local', item: file }] : [],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'file-change', status: 'pending' }],
    });
    const before = send('thread.metadata-updated', { title: '校对日期' });
    expect(before.runtimeRequests[0].detail).toBe(file.diffStr);
    const diffStr = '-周四\n+下周一';
    const result = send('turn-item.updated', { ...(mode === 'full' ? file : { id: file.id }), diffStr });
    expect(result.turnItems.find(item => item.id === file.id)?.body).toBe(diffStr);
    expect(result.runtimeRequests[0]).toMatchObject({ id: 'req', command: file.fileName, detail: diffStr, risk: 'high' });
    expect(before.runtimeRequests[0].detail).toBe(file.diffStr);
    expect(send('turn-item.updated', { id: file.id, status: 'completed' }).runtimeRequests[0].detail).toBe(diffStr);
  });

  it('tracks a projected file change separately from the approval prompt and its wire revision', () => {
    const file = {
      id: 'change', type: 'file_change', fileName: '周会.md', status: 'running', providerTurnId: 'pt',
      additions: 1, deletions: 1, updatedAt: '2027-01-01T00:00:00.000Z',
    };
    const send = requestStream({
      thread: baseThread,
      turnItems: [{ id: 'confirm', type: 'approval_request', requestId: 'req', providerTurnId: 'pt', prompt: '允许修改？' }],
      visibleTurnItems: [{ visibility: 'local', item: file }],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'file-change', status: 'pending' }],
    });
    const before = send('thread.metadata-updated', { title: '确认日期' }).runtimeRequests[0];
    expect(before).toMatchObject({
      command: '周会.md · +1 · -1', detail: '允许修改？',
      filePreview: { id: 'change', title: file.fileName, updatedAt: file.updatedAt },
    });
    const inline = send('turn-item.updated', { id: file.id, diffStr: '-周四\n+周五' }).runtimeRequests[0];
    expect(inline.filePreview).toBeUndefined();
    expect(inline.detail).toBe('-周四\n+周五');
    const updatedAt = '2027-01-01T00:00:05.000Z';
    const next = send('turn-item.updated', { ...file, updatedAt }).runtimeRequests[0];
    expect(next.filePreview?.updatedAt).toBe(updatedAt);
    expect(next.detail).toBe('允许修改？');
    expect(before.filePreview?.updatedAt).toBe(file.updatedAt);
  });

  it('never exposes a file preview for a step from a different thread in a bounded snapshot', () => {
    const { detail } = parseThreadSnapshot({
      thread: baseThread,
      turnItems: [{
        id: 'step', threadId: 'different', type: 'file_change', fileName: '别的会话.md',
        providerTurnId: 'pt', updatedAt: '2027-01-01T00:00:00.000Z',
      }],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'file-change', status: 'pending' }],
    });
    expect(detail.runtimeRequests[0].command).toBeUndefined();
    expect(detail.runtimeRequests[0].filePreview).toBeUndefined();
  });

  it.each([['add', '新增'], ['delete', '删除']])('names a single %s operation before the file diff is read', (operation, label) => {
    const { detail } = parseThreadSnapshot({
      thread: baseThread,
      turnItems: [{
        id: 'change', type: 'file_change', fileName: '旧计划.md', updatedAt: '2027-01-01T00:00:00.000Z',
        changes: [{ operation, path: '旧计划.md' }], deletions: 3,
      }],
      runtimeRequests: [{ id: 'req', turnItemId: 'change', kind: 'file-change', status: 'pending' }],
    });
    expect(detail.runtimeRequests[0].command).toBe(`${label} 旧计划.md · -3`);
  });

  it('shows all paths and warns that a multi-file Codex preview may only cover the first one', () => {
    const { detail } = parseThreadSnapshot({
      thread: baseThread,
      turnItems: [{
        id: 'step', type: 'file_change', fileName: '旧周会.md', updatedAt: '2027-01-01T00:00:00.000Z',
        changes: [
          { operation: 'update', oldPath: '旧周会.md', path: '新周会.md' },
          { operation: 'delete', path: '旧计划.md' },
          { operation: 'add', path: '总结.md' },
        ],
      }],
      runtimeRequests: [{ id: 'req', turnItemId: 'step', kind: 'file-change', status: 'pending' }],
    });
    const { command } = detail.runtimeRequests[0];
    expect(command).toContain('旧周会.md → 新周会.md');
    expect(command).toContain('删除 旧计划.md');
    expect(command).toContain('新增 总结.md');
    expect(command).toContain('3 个文件');
    expect(command).toContain('首个文件');
  });

  it.each(['file-change', 'command'])('waits for the matching Codex approval item before guessing a %s from a sibling', kind => {
    const common = { runId: 'run', providerTurnId: 'turn' };
    const nativeItemRef = { driver: 'codex', nativeId: 'requested', strength: 'strong' };
    const tool = kind === 'command'
      ? { type: 'command_execution', input: 'echo unrelated' }
      : { type: 'file_change', fileName: '其他文件.md' };
    const send = requestStream({
      thread: baseThread,
      turnItems: [{ ...common, ...tool, id: 'other', nativeItemRef: { ...nativeItemRef, nativeId: 'other' } }],
      runtimeRequests: [{
        id: 'req', kind, providerTurnId: 'turn', status: 'pending',
        nativeRequestRef: { ...nativeItemRef, nativeId: kind === 'command' ? 'approval-id' : 'requested' },
      }],
    });
    const before = send('thread.metadata-updated', { title: '确认请求' }).runtimeRequests[0];
    expect(before.command).toBeUndefined();
    expect(before.filePreview).toBeUndefined();
    send('turn-item.updated', { ...common, ...tool, id: 'related', nativeItemRef });
    const confirmed = send('turn-item.updated', {
      ...common, id: 'prompt', type: 'approval_request', requestId: 'req', nativeItemRef,
    }).runtimeRequests[0];
    expect(confirmed.turnItemId).toBe('related');
  });

  it('does not guess a file from two same-turn candidates without a target', () => {
    const file = { type: 'file_change', providerTurnId: 'pt', updatedAt: '2027-01-01T00:00:00.000Z' };
    const { detail } = parseThreadSnapshot({
      thread: baseThread,
      turnItems: [
        { ...file, id: 'a', fileName: '季度计划.md', ordinal: 1 },
        { ...file, id: 'b', fileName: '周会.md', ordinal: 2 },
        { id: 'approve', requestId: 'req', type: 'approval_request', ordinal: 3 },
      ],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'file-change', status: 'pending' }],
    });
    expect(detail.runtimeRequests[0].command).toBeUndefined();
    expect(detail.runtimeRequests[0].filePreview).toBeUndefined();
  });

  it('R2 keeps a file approval attached to its diff when a command shares the provider turn', () => {
    const send = requestStream({
      thread: baseThread,
      runs: [{ id: 'run', status: 'waiting' }],
      turnItems: [
        { id: 'other', type: 'command_execution', providerTurnId: 'pt', input: 'echo unrelated', ordinal: 1 },
        { id: 'change', type: 'file_change', providerTurnId: 'pt', fileName: '周会.md', diffStr: '+周五', ordinal: 2 },
        { id: 'confirm', type: 'approval_request', providerTurnId: 'pt', requestId: 'req', ordinal: 3 },
      ],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'file-change', status: 'pending' }],
    });
    const result = send('thread.metadata-updated', { title: '审批文件变更' });
    expect(result.runtimeRequests[0]).toMatchObject({ command: '周会.md', turnItemId: 'change', detail: '+周五' });
  });

  it('R2 follows a named file change when another note is edited in the same turn', () => {
    const file = { id: 'first', type: 'file_change', providerTurnId: 'pt', fileName: '周会.md', diffStr: '+周五' };
    const send = requestStream({
      thread: baseThread,
      turnItems: [file, { ...file, id: 'second', fileName: '月会.md', diffStr: '+周六', ordinal: 2 }],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'file-change', status: 'pending', turnItemId: 'first' }],
    });
    expect(send('turn-item.updated', { ...file, diffStr: '+周日' }).runtimeRequests[0]).toMatchObject({
      command: '周会.md', turnItemId: 'first', detail: '+周日',
    });
  });

  it('waits for the named change instead of presenting a different note while the item is missing', () => {
    const send = requestStream({
      thread: baseThread,
      turnItems: [{ id: 'other', type: 'file_change', providerTurnId: 'pt', fileName: '月会.md', diffStr: '+周日' }],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'file-change', status: 'pending', turnItemId: 'expected' }],
    });
    const waiting = send('thread.metadata-updated', { title: '核对周会' }).runtimeRequests[0];
    expect(waiting.command).toBeUndefined();
    expect(waiting.detail).toBeUndefined();
    const arrived = send('turn-item.updated', {
      id: 'expected', type: 'file_change', providerTurnId: 'pt', fileName: '周会.md', diffStr: '+周五',
    });
    expect(arrived.runtimeRequests[0]).toMatchObject({ command: '周会.md', turnItemId: 'expected', detail: '+周五' });
  });

  it.each(['file-change', 'command'])('pairs separate Codex tool and approval nodes for %s by native item', kind => {
    const nativeItemRef = { driver: 'codex', nativeId: 'tool-1', strength: 'strong' };
    const common = { runId: 'run', providerThreadId: 'session', providerTurnId: 'pt', nativeItemRef };
    const tool = kind === 'file-change'
      ? { type: 'file_change', fileName: '周会.md', diffStr: '+周五' }
      : { type: 'command_execution', input: 'cat agenda.md' };
    const send = requestStream({
      thread: baseThread,
      turnItems: [
        { ...common, ...tool, id: 'tool', nodeId: 'tool-node', ordinal: 1 },
        { ...common, ...tool, id: 'sibling', nodeId: 'other', ordinal: 2, nativeItemRef: { ...nativeItemRef, nativeId: 'tool-2' } },
        { ...common, id: 'prompt', nodeId: 'request-node', type: 'approval_request', requestId: 'req', ordinal: 3 },
      ],
      runtimeRequests: [{ id: 'req', nodeId: 'request-node', providerTurnId: 'pt', kind, status: 'pending' }],
    });
    const result = send('thread.metadata-updated', { title: '核对操作' }).runtimeRequests[0];
    expect(result).toMatchObject({ turnItemId: 'tool', command: kind === 'file-change' ? '周会.md' : 'cat agenda.md' });
    if (kind === 'file-change') {
      expect(send('turn-item.updated', { id: 'tool', diffStr: '+周六' }).runtimeRequests[0].detail).toBe('+周六');
    }
  });

  it.each([
    { providerThreadId: 'other-session' },
    { nativeItemRef: { driver: 'other', nativeId: 'tool', strength: 'strong' } },
    { nativeItemRef: { driver: 'codex', nativeId: 'other', strength: 'strong' } },
  ])('ignores a conflicting tool reference in the same turn %j', conflict => {
    const common = {
      providerThreadId: 'session', providerTurnId: 'pt', nativeItemRef: { driver: 'codex', nativeId: 'tool', strength: 'strong' },
    };
    const { detail } = parseThreadSnapshot({
      thread: baseThread,
      turnItems: [
        { ...common, ...conflict, id: 'other', type: 'file_change', fileName: '月会.md', diffStr: '+周六' },
        { ...common, id: 'prompt', type: 'approval_request', requestId: 'req' },
      ],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'file-change', status: 'pending' }],
    });
    expect(detail.runtimeRequests[0].command).toBeUndefined();
    expect(detail.runtimeRequests[0].detail).toBeUndefined();
  });

  it.each(['missing', 'weak', 'duplicate', 'missing-session', 'missing-turn', 'missing-run'])(
    'requires one unambiguous Codex tool when its reference is %s', mismatch => {
      const nativeItemRef = { driver: 'codex', nativeId: 'target', strength: 'strong' };
      const owner = { runId: 'run', providerThreadId: 'session', providerTurnId: 'pt', nativeItemRef };
      const tool = {
        ...owner, id: 'cmd', type: 'command_execution', input: 'echo unrelated',
        ...(mismatch === 'missing' ? { nativeItemRef: undefined } : {}),
        ...(mismatch === 'weak' ? { nativeItemRef: { ...nativeItemRef, strength: 'weak' } } : {}),
        ...(mismatch === 'missing-session' ? { providerThreadId: null } : {}),
        ...(mismatch === 'missing-turn' ? { providerTurnId: null } : {}),
        ...(mismatch === 'missing-run' ? { runId: null } : {}),
      };
      const { detail } = parseThreadSnapshot({
        thread: baseThread,
        turnItems: [
          tool, ...(mismatch === 'duplicate' ? [{ ...tool, id: 'second', input: 'echo second' }] : []),
          { ...owner, id: 'prompt', type: 'approval_request', requestId: 'req' },
        ],
        runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'command', status: 'pending' }],
      });
      expect(detail.runtimeRequests[0].command).toBeUndefined();
      expect(detail.runtimeRequests[0].turnItemId).toBe('prompt');
    },
  );

  it('drops a previously matched file as soon as a second tool claims the same strong reference', () => {
    const nativeItemRef = { driver: 'codex', nativeId: 'change', strength: 'strong' };
    const file = { id: 'one', type: 'file_change', nativeItemRef, fileName: '周会.md', diffStr: '+周五' };
    const send = requestStream({
      thread: baseThread,
      turnItems: [file, { id: 'prompt', type: 'approval_request', requestId: 'req', nativeItemRef }],
      runtimeRequests: [{ id: 'req', kind: 'file-change', status: 'pending' }],
    });
    expect(send('thread.metadata-updated', { title: '核对' }).runtimeRequests[0].detail).toBe('+周五');
    const ambiguous = send('turn-item.updated', { ...file, id: 'two', fileName: '月会.md' }).runtimeRequests[0];
    expect(ambiguous.command).toBeUndefined();
    expect(ambiguous.detail).toBeUndefined();
    expect(ambiguous.turnItemId).toBe('prompt');
  });

  it('ignores a matching native item if the approval and request disagree about their provider turn', () => {
    const nativeItemRef = { driver: 'codex', nativeId: 'change', strength: 'strong' };
    const { detail } = parseThreadSnapshot({
      thread: baseThread,
      turnItems: [
        { id: 'one', type: 'file_change', providerTurnId: 'pt', nativeItemRef, fileName: '周会.md' },
        { id: 'prompt', type: 'approval_request', providerTurnId: 'other', requestId: 'req', nativeItemRef },
      ],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'file-change', status: 'pending' }],
    });
    expect(detail.runtimeRequests[0].command).toBeUndefined();
  });

  it('does not show a file from a previous run before the new approval item arrives', () => {
    const { detail } = parseThreadSnapshot({
      thread: baseThread,
      turnItems: [{ id: 'old', runId: 'older', providerTurnId: 'pt', type: 'file_change', fileName: '旧计划.md' }],
      runtimeRequests: [{ id: 'req', runId: 'new', providerTurnId: 'pt', kind: 'file-change', status: 'pending' }],
    });
    expect(detail.runtimeRequests[0].command).toBeUndefined();
  });

  it.each(['file-read', 'permission', 'mcp-elicitation'])('keeps %s separate from earlier commands', kind => {
    const { detail } = parseThreadSnapshot({
      thread: baseThread,
      turnItems: [
        { id: 'cmd', providerTurnId: 'pt', type: 'command_execution', input: 'echo previous' },
        { id: 'prompt', providerTurnId: 'pt', type: 'approval_request', requestId: 'req', prompt: '访问周会.md' },
      ],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind, status: 'pending' }],
    });
    expect(detail.runtimeRequests[0].command).toBeUndefined();
    expect(detail.runtimeRequests[0].detail).toBe('访问周会.md');
  });

  it('R2 does not attach another note diff to a command approval in the same turn', () => {
    const send = requestStream({
      thread: baseThread,
      turnItems: [
        { id: 'cmd', type: 'command_execution', providerTurnId: 'pt', input: 'echo test', ordinal: 1 },
        { id: 'file', type: 'file_change', providerTurnId: 'pt', fileName: '周会.md', diffStr: '+周五', ordinal: 2 },
      ],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'command', status: 'pending' }],
    });
    const result = send('thread.metadata-updated', { title: '运行命令' });
    expect(result.runtimeRequests[0].command).toBe('echo test');
    expect(result.runtimeRequests[0].detail).toBeUndefined();
  });

  it('R2 keeps the original file when a second change follows an approval in the same turn', () => {
    const file = { id: 'first', type: 'file_change', providerTurnId: 'pt', fileName: '周会.md', diffStr: '+周五', ordinal: 1 };
    const send = requestStream({
      thread: baseThread,
      turnItems: [file, { id: 'approve', type: 'approval_request', providerTurnId: 'pt', requestId: 'req', ordinal: 2 }],
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'file-change', status: 'pending' }],
    });
    const updated = send('turn-item.updated', { ...file, id: 'second', fileName: '月会.md', diffStr: '+周六', ordinal: 3 });
    expect(updated.runtimeRequests[0]).toMatchObject({ command: '周会.md', turnItemId: 'first', detail: '+周五' });
    expect(send('thread.metadata-updated', { title: '继续审批' }).runtimeRequests[0].turnItemId).toBe('first');
  });

  it('R2 ignores a lone active change from another provider turn when the request has an owner', () => {
    const send = requestStream({
      thread: baseThread,
      runtimeRequests: [{ id: 'req', providerTurnId: 'pt', kind: 'file-change', status: 'pending' }],
    });
    const detail = send('turn-item.updated', {
      id: 'other', type: 'file_change', providerTurnId: 'different', status: 'running', fileName: '月会.md', diffStr: '+周六',
    });
    expect(detail.runtimeRequests[0].command).toBeUndefined();
    expect(detail.runtimeRequests[0].detail).toBeUndefined();
  });

  it('does not expose pending user-input or non-resumable requests as actionable approvals', () => {
    const rawRequests = [
      {
        id: 'req-question', nodeId: 'node-q', providerTurnId: null,
        kind: 'user_input', status: 'pending',
        responseCapability: { type: 'live', supportsFeedback: false },
        createdAt: '2026-12-30T04:00:00.000Z',
      },
      {
        id: 'req-imported', nodeId: 'node-i', providerTurnId: null,
        kind: 'command', status: 'pending',
        responseCapability: { type: 'not_resumable', reason: 'Imported history' },
        createdAt: '2026-12-30T04:00:01.000Z',
      },
    ];
    const snapshot = parseThreadSnapshot({
      snapshotSequence: 42,
      projection: {
        thread: { ...baseThread, id: 'th-non-actionable' },
        runs: [{ id: 'run-wait', status: 'waiting', ordinal: 1 }],
        messages: [],
        turnItems: [
          { id: 'ui-1', runId: 'run-wait', ordinal: 1, type: 'user_input_request', status: 'waiting', requestId: 'req-question' },
        ],
        runtimeRequests: rawRequests,
      },
    }, 'th-non-actionable');
    expect(snapshot.detail.runtimeRequests).toEqual([]);
    expect(snapshot.detail.thread.pendingRequestCount).toBe(1);

    const acc: ThreadStreamAccumulator = { rawProjection: {}, seenEventIds: new Set() };
    reduceThreadStreamItem(acc, {
      kind: 'snapshot',
      snapshotSequence: 43,
      projection: { thread: { ...baseThread, id: 'th-non-actionable-live' }, runs: [], messages: [], turnItems: [], runtimeRequests: [] },
    }, 'th-non-actionable-live');
    const question = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 44,
      event: { id: 'ev-question', type: 'runtime-request.updated', payload: rawRequests[0] },
    }, 'th-non-actionable-live');
    const imported = reduceThreadStreamItem(acc, {
      kind: 'event',
      sequence: 45,
      event: { id: 'ev-imported', type: 'runtime-request.updated', payload: rawRequests[1] },
    }, 'th-non-actionable-live');
    expect(question.detail?.runtimeRequests).toEqual([]);
    expect(imported.detail?.runtimeRequests).toEqual([]);
    expect(imported.detail?.thread.pendingRequestCount).toBe(1);
  });

  it('projects provider failure and system notice text into expandable turn item details', () => {
    const snapshot = parseThreadSnapshot({
      snapshotSequence: 46,
      projection: {
        thread: { ...baseThread, id: 'th-diagnostics' },
        runs: [{ id: 'run-failed', status: 'failed', ordinal: 1 }],
        messages: [],
        turnItems: [
          {
            id: 'err-1', runId: 'run-failed', ordinal: 1, type: 'error', status: 'failed',
            failure: { class: 'provider', message: 'Rate limit exceeded', code: 'rate_limit' },
          },
          {
            id: 'notice-1', runId: 'run-failed', ordinal: 2, type: 'system_notice', status: 'completed',
            message: '上下文已压缩',
          },
        ],
        runtimeRequests: [],
      },
    }, 'th-diagnostics');
    const error = snapshot.detail.turnItems.find(item => item.id === 'err-1');
    const notice = snapshot.detail.turnItems.find(item => item.id === 'notice-1');
    expect(error?.detail).toContain('Rate limit exceeded');
    expect(notice?.detail).toContain('上下文已压缩');
  });
});
