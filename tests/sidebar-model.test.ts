import { describe, expect, it } from 'vitest';
import type { CliThread } from '../src/t3/cli';
import {
  COMPACT_TOOLBAR_MAX_WIDTH,
  WIDE_LAYOUT_MIN_WIDTH,
  buildModelCatalog,
  buildModelCatalogFromProviders,
  filterThreads,
  formatContextUsage,
  formatElapsedMs,
  formatAgentLabel,
  formatModelTrigger,
  shortenWorkspacePath,
  truncateMiddleText,
  formatQuotaSummary,
  formatRelativeTime,
  groupThreads,
  isConfigurationErrorMessage,
  parseEffortLabel,
  resolveLayoutMode,
  resolveStatusBanner,
  resolveTabBadgeStatus,
  starterPrompts,
} from '../src/ui/sidebar-model';

describe('sidebar-model layout breakpoints', () => {
  it('resolves narrow, single, and wide modes at 300px and 600px boundaries', () => {
    expect(COMPACT_TOOLBAR_MAX_WIDTH).toBe(300);
    expect(WIDE_LAYOUT_MIN_WIDTH).toBe(600);
    expect(resolveLayoutMode(240)).toBe('narrow');
    expect(resolveLayoutMode(299)).toBe('narrow');
    expect(resolveLayoutMode(300)).toBe('single');
    expect(resolveLayoutMode(360)).toBe('single');
    expect(resolveLayoutMode(599)).toBe('single');
    expect(resolveLayoutMode(600)).toBe('wide');
    expect(resolveLayoutMode(728)).toBe('wide');
  });
});

describe('sidebar-model Agent · Model · Effort catalog and trigger', () => {
  it('parses reasoning effort options into human labels and 1-4 signal bars', () => {
    expect(parseEffortLabel()).toBeUndefined();
    expect(parseEffortLabel('')).toBeUndefined();
    expect(parseEffortLabel('invalid-no-equals')).toBeUndefined();
    expect(parseEffortLabel('effort=')).toBeUndefined();
    expect(parseEffortLabel('reasoningEffort=low')).toEqual({ label: 'Low', bars: 1 });
    expect(parseEffortLabel('effort=minimal')).toEqual({ label: 'Low', bars: 1 });
    expect(parseEffortLabel('effort=medium')).toEqual({ label: 'Medium', bars: 2 });
    expect(parseEffortLabel('reasoningEffort=high')).toEqual({ label: 'High', bars: 3 });
    expect(parseEffortLabel('reasoningEffort=xhigh')).toEqual({ label: 'xHigh', bars: 4 });
    expect(parseEffortLabel('thinking=max')).toEqual({ label: 'Max', bars: 4 });
    expect(parseEffortLabel('effort=ultrathink')).toEqual({ label: 'Max', bars: 4 });
    expect(parseEffortLabel('speed=fast')).toEqual({ label: 'fast', bars: 2 });
  });

  it('groups configured model selections by Agent and model without inventing entries', () => {
    const groups = buildModelCatalog([
      { provider: 'codex', model: 'gpt-5.4' },
      { provider: 'codex', model: 'gpt-5.4', option: 'reasoningEffort=low' },
      { provider: 'codex', model: 'gpt-5.4', option: 'reasoningEffort=high' },
      { provider: 'codex', model: 'gpt-5.4', option: 'reasoningEffort=high' },
      { provider: 'claude', model: 'sonnet', option: 'effort=medium' },
      { provider: 'claude', model: 'opus', option: 'invalid-effort' },
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0]).toEqual({
      provider: 'codex',
      models: [
        {
          provider: 'codex',
          model: 'gpt-5.4',
          subtitle: 'codex',
          defaultSelection: { provider: 'codex', model: 'gpt-5.4' },
          efforts: [
            { option: 'reasoningEffort=low', label: 'Low', bars: 1, selection: { provider: 'codex', model: 'gpt-5.4', option: 'reasoningEffort=low' } },
            { option: 'reasoningEffort=high', label: 'High', bars: 3, selection: { provider: 'codex', model: 'gpt-5.4', option: 'reasoningEffort=high' } },
          ],
        },
      ],
    });
    expect(groups[1].models[0].efforts).toHaveLength(1);
    expect(groups[1].models[1].efforts).toEqual([]);
  });

  it('formats Agent · Model · Effort trigger for drafts and existing CLI threads', () => {
    expect(formatModelTrigger()).toEqual({ primary: 'Agent · 模型', full: 'Agent · 模型' });
    expect(formatModelTrigger({ provider: 'codex', model: 'gpt-5.4' })).toEqual({
      primary: 'codex · gpt-5.4',
      full: 'codex · gpt-5.4',
    });
    expect(formatModelTrigger({ provider: 'codex', model: 'gpt-5.4', option: 'reasoningEffort=high' })).toEqual({
      primary: 'codex · gpt-5.4',
      secondary: 'High',
      full: 'codex · gpt-5.4 · High',
    });
    expect(formatModelTrigger(
      { provider: 'claude', model: 'opus', option: 'effort=max' },
      { threadId: 't1', title: 'T', status: 'idle', providerInstanceId: 'codex-p', model: 'gpt-5.4' },
    )).toEqual({
      primary: 'codex-p · gpt-5.4',
      full: 'codex-p · gpt-5.4',
    });
    expect(formatModelTrigger(
      undefined,
      { threadId: 't2', title: 'T2', status: 'idle' },
    )).toEqual({
      primary: 'Agent · 模型',
      full: 'Agent · 模型',
    });
  });
});

describe('sidebar-model session filtering, grouping, tabs, and silent banners', () => {
  const now = Date.parse('2026-11-27T12:00:00.000Z');
  const threads: CliThread[] = [
    { threadId: 'a', title: 'Archived', status: 'idle', archived: true },
    { threadId: 'p', title: 'Pinned Sync', status: 'completed', pinned: true, settled: true, updatedAt: '2026-11-10T00:00:00.000Z' },
    { threadId: 'w', title: 'Active Run', status: 'running', model: 'gpt-5.4', providerInstanceId: 'codex', updatedAt: '2026-11-27T11:00:00.000Z' },
    { threadId: 'q', title: 'Wait Approval', status: 'idle', pendingRequestCount: 1, createdAt: '2026-11-26T10:00:00.000Z' },
    { threadId: 'o', title: 'Old Session', status: 'completed', settled: true, updatedAt: '2026-11-01T00:00:00.000Z' },
    { threadId: 'u', title: 'No Timestamp', status: 'idle' },
  ];

  it('filters out archived threads and searches title/provider/model', () => {
    expect(filterThreads(threads, '').map(t => t.threadId)).toEqual(['p', 'w', 'q', 'o', 'u']);
    expect(filterThreads(threads, 'GPT-5.4').map(t => t.threadId)).toEqual(['w']);
    expect(filterThreads(threads, 'sync').map(t => t.threadId)).toEqual(['p']);
  });

  it('groups threads by time and T3 Inbox state', () => {
    const byTime = groupThreads(filterThreads(threads, ''), 'time', now);
    expect(byTime.map(g => [g.label, g.threads.map(t => t.threadId)])).toEqual([
      ['置顶', ['p']],
      ['最近 7 天', ['w', 'q', 'u']],
      ['更早', ['o']],
    ]);

    const byInbox = groupThreads(filterThreads(threads, ''), 'inbox', now);
    expect(byInbox.map(g => [g.label, g.threads.map(t => t.threadId)])).toEqual([
      ['进行中 / 待处理', ['w', 'q']],
      ['活跃会话', ['u']],
      ['已完成 (Settled)', ['p', 'o']],
    ]);
  });

  it('separates snoozed work in the inbox but keeps outstanding approvals visible', () => {
    const later = { threadId: 'later', title: '查资料', status: 'idle', snoozed: true, snoozedUntil: new Date(now + 60000).toISOString() };
    const groups = groupThreads([later, { ...later, threadId: 'urgent', pendingRequestCount: 1 }], 'inbox', now);
    expect(groups.map(group => [group.label, group.threads.map(t => t.threadId)])).toEqual([
      ['进行中 / 待处理', ['urgent']], ['稍后处理', ['later']],
    ]);
    expect(groupThreads([later], 'inbox', now + 60001)[0].label).toBe('活跃会话');
  });

  it('resolves tab badge border status', () => {
    expect(resolveTabBadgeStatus({ status: 'waiting' })).toBe('action');
    expect(resolveTabBadgeStatus({ status: 'idle', pendingRequestCount: 2 })).toBe('action');
    expect(resolveTabBadgeStatus({ status: 'running' })).toBe('running');
    expect(resolveTabBadgeStatus({ status: 'failed' })).toBe('error');
    expect(resolveTabBadgeStatus({ status: 'completed', unread: true })).toBe('done');
    expect(resolveTabBadgeStatus({ status: 'idle' })).toBe('idle');
  });

  it('stays completely silent when connected normally and only surfaces anomalies', () => {
    expect(resolveStatusBanner({ ready: true, checking: false })).toBeNull();
    expect(resolveStatusBanner({ ready: false, checking: true })).toBeNull();
    expect(resolveStatusBanner({ ready: false, checking: false })).toEqual({
      tone: 'error',
      message: '本地 T3 Code 未连接。',
      showRetry: true,
    });
    expect(resolveStatusBanner({
      ready: false,
      checking: false,
      error: '连接超时',
    })).toEqual({
      tone: 'error',
      message: '连接超时',
      showRetry: true,
    });
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      error: '请先打开要插入内容的 Markdown 笔记。',
    })).toEqual({
      tone: 'error',
      message: '请先打开要插入内容的 Markdown 笔记。',
      showRetry: false,
    });
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      thread: { threadId: 't1', title: 'T', status: 'waiting' },
      safeLink: 'https://app.t3.codes/threads/local/t1',
    })).toEqual({
      tone: 'warning',
      message: '等待处理，请在 T3 Code 中查看',
      showRetry: false,
      link: 'https://app.t3.codes/threads/local/t1',
    });
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      thread: { threadId: 't1', title: 'T', status: 'idle', pendingRequestCount: 1 },
    })).toEqual({
      tone: 'warning',
      message: '等待处理，请在 T3 Code 中查看',
      showRetry: false,
    });
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      thread: { threadId: 't1', title: 'T', status: 'failed' },
      safeLink: 'https://app.t3.codes/threads/local/t2',
    })).toEqual({
      tone: 'error',
      message: '任务失败，请在 T3 Code 中查看详情',
      showRetry: false,
      link: 'https://app.t3.codes/threads/local/t2',
    });
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      thread: { threadId: 't1', title: 'T', status: 'failed' },
    })).toEqual({
      tone: 'error',
      message: '任务失败，请在 T3 Code 中查看详情',
      showRetry: false,
    });
  });

  it('distinguishes uncertain-write verification from a retryable uncertain write', () => {
    expect(resolveStatusBanner({
      ready: true,
      checking: true,
      hasUncertainDispatch: true,
    })).toEqual({
      tone: 'warning',
      message: '正在核对上一条消息，请稍候…',
      showRetry: false,
    });
  });

  it('formats elapsed runtime in MM:SS', () => {
    expect(formatElapsedMs(-100)).toBe('耗时 00:00');
    expect(formatElapsedMs(33_000)).toBe('耗时 00:33');
    expect(formatElapsedMs(125_400)).toBe('耗时 02:05');
  });

  it('builds live catalog from server providers and formats real context usage, quotas, and RPC banners', () => {
    const groups = buildModelCatalogFromProviders([
      {
        instanceId: 'disabled-one',
        driver: 'cursor',
        displayName: 'Cursor',
        enabled: false,
        installed: false,
        status: 'disabled',
        reportsContextWindow: false,
        supportedRuntimeModes: [],
        showInteractionModeToggle: false,
        models: [],
        quota: { status: 'unknown', windows: [] },
      },
      {
        instanceId: 'codex',
        driver: 'codex',
        displayName: 'Codex',
        enabled: true,
        installed: true,
        status: 'ready',
        reportsContextWindow: true,
        supportedRuntimeModes: ['approval-required'],
        showInteractionModeToggle: true,
        models: [
          {
            providerId: 'codex',
            slug: 'gpt-6-astra',
            name: 'GPT-6 Astra',
            shortName: 'Astra',
            isDefault: true,
            reasoningOption: {
              id: 'reasoningEffort',
              type: 'select',
              label: 'Reasoning',
              currentValue: 'high',
              options: [
                { id: 'low', label: 'Low' },
                { id: 'high', label: 'High', isDefault: true },
                { id: 'custom-tier', label: 'CustomTier' },
              ],
            },
            extraOptions: [{ id: 'fast', type: 'boolean', label: 'Fast' }],
          },
          {
            providerId: 'codex',
            slug: 'gpt-mini',
            name: 'GPT Mini',
            reasoningOption: {
              id: 'effort',
              type: 'select',
              label: 'Reasoning',
              options: [{ id: 'medium', label: 'Medium', isDefault: true }],
            },
            extraOptions: [],
          },
          {
            providerId: 'codex',
            slug: 'gpt-bare',
            name: 'GPT Bare',
            extraOptions: [],
          },
        ],
        quota: { status: 'unsupported', reason: 'unsupported', windows: [] },
      },
      {
        instanceId: 'warn',
        driver: 'claudeAgent',
        displayName: 'ClaudeWarn',
        enabled: true,
        installed: true,
        status: 'warning',
        reportsContextWindow: false,
        supportedRuntimeModes: [],
        showInteractionModeToggle: false,
        models: [],
        quota: { status: 'unknown', windows: [] },
      },
      {
        instanceId: 'err-with-models',
        driver: 'other',
        displayName: 'Other',
        enabled: true,
        installed: true,
        status: 'error',
        reportsContextWindow: false,
        supportedRuntimeModes: [],
        showInteractionModeToggle: false,
        models: [{ providerId: 'err-with-models', slug: 'm1', name: 'M1', extraOptions: [] }],
        quota: { status: 'unknown', windows: [] },
      },
    ]);

    expect(groups).toHaveLength(3);
    expect(groups[0].models[0]).toMatchObject({
      model: 'gpt-6-astra',
      subtitle: 'Astra',
      isDefault: true,
      defaultSelection: { provider: 'codex', model: 'gpt-6-astra', option: 'reasoningEffort=high' },
    });
    expect(groups[0].models[0].efforts[2]).toMatchObject({ label: 'CustomTier', bars: 2 });
    expect(groups[0].models[0].extraOptions).toHaveLength(1);
    expect(groups[0].models[1].defaultSelection.option).toBe('effort=medium');
    expect(groups[0].models[2].efforts).toEqual([]);

    expect(formatModelTrigger(
      { provider: 'codex', model: 'gpt-6-astra', option: 'reasoningEffort=high' },
      { threadId: 't1', title: 'T1', status: 'idle', providerInstanceId: 'codex', model: 'gpt-6-astra' },
    )).toEqual({ primary: 'codex · gpt-6-astra', secondary: 'High', full: 'codex · gpt-6-astra · High' });

    expect(formatContextUsage(undefined)).toEqual({ shortLabel: '—', detailLines: ['当前会话暂无上下文窗口用量数据'] });
    expect(formatContextUsage({
      status: 'available',
      usedTokens: 25_000,
      maxTokens: 100_000,
      inputTokens: 20_000,
      cachedInputTokens: 5_000,
      outputTokens: 5_000,
      reasoningOutputTokens: 1_000,
      percent: 25.4,
      source: 'providerTurn',
    })).toEqual({
      shortLabel: '25%',
      percent: 25,
      detailLines: [
        '已用 25,000 / 100,000 tokens',
        '输入 20,000（提示缓存 5,000）',
        '输出 5,000（思考 1,000）',
        '提示缓存命中率 25.00%（最近一次响应 5,000 / 20,000 输入 tokens）',
      ],
    });
    expect(formatContextUsage({ status: 'available', inputTokens: 10, outputTokens: 2 })).toEqual({
      shortLabel: '0',
      detailLines: ['已用 0 tokens', '输入 10', '输出 2'],
    });
    expect(formatContextUsage({ status: 'available', usedTokens: 4096 }).shortLabel).toBe('4096');

    expect(formatQuotaSummary()).toEqual([{ label: '账号额度', value: '未知 / Provider 未提供' }]);
    expect(formatQuotaSummary({ status: 'loading', windows: [] })).toEqual([{ label: '账号额度', value: '查询中…' }]);
    expect(formatQuotaSummary({ status: 'error', reason: 'timeout', windows: [] })).toEqual([{ label: '账号额度', value: 'timeout' }]);
    expect(formatQuotaSummary({ status: 'error', windows: [] })).toEqual([{ label: '账号额度', value: '额度查询失败' }]);
    expect(formatQuotaSummary({ status: 'unsupported', reason: 'unsupported', windows: [] })).toEqual([
      { label: '账号额度', value: '当前 Provider 暂不支持额度查询' },
    ]);
    expect(formatQuotaSummary({ status: 'unsupported', reason: 'plan disabled', windows: [] })).toEqual([
      { label: '账号额度', value: 'plan disabled' },
    ]);
    expect(formatQuotaSummary({
      status: 'available',
      windows: [
        { id: 'w1', kind: 'session', label: '5h Window', usedPercent: 42.3, resetsAt: '2026-11-28T08:30:00Z' },
        { id: 'w2', kind: 'weekly', label: 'Weekly', usedPercent: 10 },
      ],
    })).toEqual([
      { label: '5h Window', value: '42% · 重置 2026-11-28 08:30' },
      { label: 'Weekly', value: '10%' },
    ]);

    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      hasUncertainDispatch: true,
    })).toEqual({
      tone: 'warning',
      message: '上一条消息发送状态待确认，请点重试向服务端核对（不会重复发送）。',
      showRetry: true,
    });
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      supportsApprovals: true,
      thread: { threadId: 't1', title: 'T', status: 'waiting', pendingRequestCount: 1 },
    })).toBeNull();
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      connectionPhase: 'disconnected',
      error: 'RPC 离线',
    })).toEqual({ tone: 'error', message: 'RPC 离线', showRetry: true });
    expect(resolveStatusBanner({
      ready: false,
      checking: false,
      connectionPhase: 'reconnecting',
      error: '连接中断，正在重连...',
    })).toEqual({
      tone: 'warning',
      message: '连接中断，正在重连...',
      showRetry: true,
    });
  });
});

describe('sidebar-model relative time and starter prompts', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');

  it('formats relative timestamps across minute, hour, day and date thresholds', () => {
    expect(formatRelativeTime(undefined, now)).toBe('');
    expect(formatRelativeTime('not-a-date', now)).toBe('');
    expect(formatRelativeTime('2026-12-17T11:59:30Z', now)).toBe('刚刚');
    expect(formatRelativeTime('2026-12-17T12:00:30Z', now)).toBe('刚刚');
    expect(formatRelativeTime('2026-12-17T11:45:00Z', now)).toBe('15 分钟前');
    expect(formatRelativeTime('2026-12-17T09:00:00Z', now)).toBe('3 小时前');
    expect(formatRelativeTime('2026-12-16T10:00:00Z', now)).toBe('昨天');
    expect(formatRelativeTime('2026-12-13T12:00:00Z', now)).toBe('4 天前');
    expect(formatRelativeTime('2026-11-01T08:00:00Z', now)).toBe('2026-11-01');
  });

  it('offers context-aware starter prompts without auto sending', () => {
    const withNote = starterPrompts(true);
    const withoutNote = starterPrompts(false);
    expect(withNote.length).toBeGreaterThanOrEqual(3);
    expect(withNote.some(p => p.includes('笔记'))).toBe(true);
    expect(withoutNote.length).toBeGreaterThanOrEqual(3);
    expect(withoutNote.some(p => p.includes('笔记'))).toBe(false);
    expect(new Set(withNote).size).toBe(withNote.length);
  });
});


describe('sidebar-model display helpers (#69 #72 #77)', () => {
  it('formats friendly Agent labels without leaking internal camelCase ids', () => {
    expect(formatAgentLabel('claudeAgent')).toBe('Claude Agent');
    expect(formatAgentLabel('codex')).toBe('Codex');
    expect(formatAgentLabel('antigravity')).toBe('Antigravity');
    expect(formatAgentLabel('claudeAgent', 'Claude')).toBe('Claude');
    expect(formatAgentLabel('customAgent')).toBe('Custom Agent');
  });

  it('keeps distinguishing head and tail when truncating tab titles', () => {
    expect(truncateMiddleText('新会话 1', 5)).toBe('新会话 1');
    const truncated = truncateMiddleText('A very long thread title ending', 12);
    expect(truncated).toContain('…');
    expect(truncated.startsWith('A')).toBe(true);
    expect(truncated.endsWith('g')).toBe(true);
  });

  it('shortens workspace paths while preserving the tail segments', () => {
    expect(shortenWorkspacePath('C:\\Users\\tester\\Projects\\demo')).toBe('~\\Projects\\demo');
    const long = shortenWorkspacePath('D:\\Workspaces\\2026\\a-very-long-folder-name\\final-project\\subfolder', 28);
    expect(long).toContain('…');
    expect(long).toContain('subfolder');
    expect(Array.from(long).length).toBeLessThanOrEqual(28);
  });
});

describe('sidebar-model configuration error classifier and settings action (BL-004)', () => {
  const CONFIGURATION_MESSAGES = [
    // T3 server address / backend mode
    'T3 服务地址不是有效的 URL。',
    'T3 服务地址必须是 http(s) URL。',
    'T3 服务地址只能包含 origin（不能含用户名、密码、路径、查询或片段）。',
    '远程 T3 Code 服务必须使用 HTTPS（不支持明文 HTTP）。',
    'T3 服务地址不是有效的 URL。',
    '远程 T3 Code 服务需要一次性配对码授权：请在设置中粘贴配对码或配对 URL 后点击「配对连接」。',
    // Remote pairing / auth configuration
    '远程 T3 Code 服务需要一次性配对码授权：请在设置中粘贴配对码或配对 URL 后点击「配对连接」。',
    '未找到可用的 T3 CLI，无法自动签发短期会话；请在设置中使用配对码授权。',
    '配对码兑换失败（HTTP 403）：配对码无效、已过期或已被使用。请重新在 T3 Code 生成配对码。',
    '请输入配对码。',
    '请输入配对码或配对 URL。',
    '配对链接格式无效。',
    '配对链接缺少 pairingUrl 参数。',
    '配对 URL 格式无效。',
    '配对 URL 不能包含用户名或密码。',
    '配对 URL 路径应为 /pair。',
    '配对 URL 的 token 编码无效。',
    '配对 URL 缺少 token。',
    // CLI path / Windows .cmd launcher
    '无法运行 T3 CLI，请检查插件设置中的 CLI 路径。',
    'T3 CLI 路径或参数包含 Windows 批处理不支持的字符。',
    '指定的 T3 .cmd 启动器不存在。',
    '无法启动 T3 CLI 进行鉴权。',
    'T3 CLI 启动器格式无效。',
    'T3 CLI 启动器包含非法的绝对路径或受限字符。',
    'T3 CLI 启动器文件过大。',
    '未识别的 T3 .cmd 启动器结构，拒绝以 Shell 执行。',
    '未通过 T3 .cmd 启动器头部校验。',
    'T3 .cmd 环境变量定义无效。',
    'T3 .cmd 运行模式标志校验失败。',
    'T3 .cmd 执行模板校验失败。',
    'T3 .cmd 可执行路径不一致。',
    'T3 .cmd 环境路径包含非法字符。',
    // Combined fallback errors: CLI-path segment is still settings-fixable
    '未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。 CLI 降级同样不可用：无法运行 T3 CLI，请检查插件设置中的 CLI 路径。',
  ];

  const NON_CONFIGURATION_MESSAGES = [
    '使用知识库目录时请在 T3 Code 中确认会话权限为需要审批。',
    '等待处理，请在 T3 Code 中查看',
    '任务失败，请在 T3 Code 中查看详情',
    '上一条消息发送状态待确认，请点重试向服务端核对（不会重复发送）。',
    '连接超时',
    '请先打开要插入内容的 Markdown 笔记。',
    'RPC 离线',
    '本地 T3 Code 未连接。',
    '仅允许连接本机回环地址（127.0.0.1 / localhost / [::1]）的 T3 Code 服务。',
    '本地 T3 Code 服务不支持 Orchestrator 协议 v2。',
    '远程 T3 Code 服务不支持 Orchestrator 协议 v2。',
    '本地 T3 Code 服务不支持 Orchestrator 协议 v2。 CLI 降级同样不可用：无法运行 T3 CLI，请检查插件设置中的 CLI 路径。',
    '本地 T3 Code 服务版本与运行时文件不匹配，拒绝连接。 CLI 降级同样不可用：无法运行 T3 CLI，请检查插件设置中的 CLI 路径。',
    '未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。',
    '本机 T3 Code 服务进程未运行（server-runtime.json 已过期）。',
    '连接远程 T3 Code 服务超时（请检查同 tailnet 连通、主机在线与端口）。',
    '远程 T3 Code 服务证书校验失败（请确认 HTTPS 证书受系统信任）。',
    '无法解析远程 T3 Code 主机名（请确认两台设备在同一 tailnet 或已双向共享，并启用 MagicDNS）。',
    '无法连接远程 T3 Code 服务（请检查主机是否在线、Tailscale 端口映射与同 tailnet 连通）。',
    '无法连接远程 T3 Code 服务（请检查地址、同 tailnet 连通与 TLS 证书）。',
    'T3 拒绝了请求。请检查项目、Codex 配置和配对权限。',
    'T3 CLI 请求失败。请确认 T3 Code 正在运行、项目已注册，再在 T3 Code 中核对任务状态。',
    'CLI 降级模式无法为与知识库重叠的项目保证「需要审批」权限。请点击重试恢复 RPC 连接；若接受风险，可在插件设置中开启高风险开关。',
    'CLI 降级模式无法为与知识库重叠的项目保证「需要审批」权限（t3 CLI 会按 T3 Code 项目默认权限创建会话）。请恢复 RPC 连接；若你接受直接修改笔记的风险，可在插件设置中开启高风险开关后重试。',
    '当前为仅 CLI 模式：无法为与知识库重叠的项目保证「需要审批」权限。请在插件设置中改为「RPC 优先 + CLI 降级」并连接本机 T3 Code；若接受风险，可开启高风险开关。',
    'CLI 降级模式：未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。',
    '知识库目录安全保护：当项目目录与当前知识库重叠时，仅允许在「需要审批 (approval-required)」模式下发送消息。',
    '知识库目录安全保护：禁止将与当前知识库重叠的会话权限切换为非「需要审批」模式。',
    'Invalid workspace root',
    '',
  ];

  it('classifies real configuration-class error messages across all 7 anchored regexes', () => {
    for (const message of CONFIGURATION_MESSAGES) {
      expect(isConfigurationErrorMessage(message), `expected config error: ${message}`).toBe(true);
    }
  });

  it('keeps transient, security, environment, and empty messages out of the config classifier', () => {
    for (const message of NON_CONFIGURATION_MESSAGES) {
      expect(isConfigurationErrorMessage(message), `expected non-config error: ${message}`).toBe(false);
    }
    expect(isConfigurationErrorMessage()).toBe(false);
  });

  it('adds showSettings to the !ready error banner only for config errors', () => {
    const configMessage = 'T3 服务地址不是有效的 URL。';
    expect(resolveStatusBanner({
      ready: false,
      checking: false,
      error: configMessage,
    })).toEqual({
      tone: 'error',
      message: configMessage,
      showRetry: true,
      showSettings: true,
    });
    expect(resolveStatusBanner({
      ready: false,
      checking: true,
      error: configMessage,
    })).toEqual({
      tone: 'error',
      message: configMessage,
      showRetry: true,
      showSettings: true,
    });
    expect(resolveStatusBanner({
      ready: false,
      checking: false,
      error: '未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。',
    })).toEqual({
      tone: 'error',
      message: '未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。',
      showRetry: true,
    });
    // Reconnecting suppresses the settings action even when the underlying error is config-class.
    expect(resolveStatusBanner({
      ready: false,
      checking: false,
      error: configMessage,
      connectionPhase: 'reconnecting',
    })).toEqual({
      tone: 'warning',
      message: configMessage,
      showRetry: true,
    });
  });

  it('adds showSettings to ready-state input errors only for config errors', () => {
    const configMessage = '远程 T3 Code 服务必须使用 HTTPS（不支持明文 HTTP）。';
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      error: configMessage,
    })).toEqual({
      tone: 'error',
      message: configMessage,
      showRetry: false,
      showSettings: true,
    });
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      error: '请先打开要插入内容的 Markdown 笔记。',
    })).toEqual({
      tone: 'error',
      message: '请先打开要插入内容的 Markdown 笔记。',
      showRetry: false,
    });
  });

  it('adds showSettings to thread errors only for config errors', () => {
    const configMessage = '无法运行 T3 CLI，请检查插件设置中的 CLI 路径。';
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      threadError: configMessage,
    })).toEqual({
      tone: 'error',
      message: configMessage,
      showRetry: true,
      showSettings: true,
    });
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      threadError: '会话订阅被服务端拒绝。',
    })).toEqual({
      tone: 'error',
      message: '会话订阅被服务端拒绝。',
      showRetry: true,
    });
  });

  it('adds showSettings to disconnected warnings classified from the raw error', () => {
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      connectionPhase: 'disconnected',
      error: 'T3 服务地址不是有效的 URL。',
    })).toEqual({
      tone: 'error',
      message: 'T3 服务地址不是有效的 URL。',
      showRetry: true,
      showSettings: true,
    });
    expect(resolveStatusBanner({
      ready: true,
      checking: false,
      connectionPhase: 'disconnected',
      error: 'RPC 离线',
    })).toEqual({
      tone: 'error',
      message: 'RPC 离线',
      showRetry: true,
    });
  });
});

describe('sidebar-model context usage prompt cache and totals (BL-066)', () => {
  const available = {
    status: 'available' as const,
    usedTokens: 100,
  };

  const hitLineFor = (
    inputTokens: number,
    cachedInputTokens: number,
    source?: 'providerTurn' | 'providerThread' | 'compaction' | 'contextTransfer',
  ) =>
    formatContextUsage({
      status: 'available',
      usedTokens: inputTokens,
      inputTokens,
      cachedInputTokens,
      ...(source ? { source } : {}),
    }).detailLines.at(-1);

  it('shows prompt-cache hit rate without breakdown and omits scope for non-providerTurn sources', () => {
    expect(formatContextUsage({
      status: 'available',
      usedTokens: 15_127,
      maxTokens: 950_000,
      inputTokens: 15_119,
      cachedInputTokens: 189,
      source: 'providerTurn',
    })).toEqual({
      shortLabel: '15127',
      detailLines: [
        '已用 15,127 / 950,000 tokens',
        '输入 15,119（提示缓存 189）',
        '提示缓存命中率 1.25%（最近一次响应 189 / 15,119 输入 tokens）',
      ],
    });

    expect(formatContextUsage({
      status: 'available',
      usedTokens: 18_420,
      maxTokens: 950_000,
      inputTokens: 18_411,
      cachedInputTokens: 18_391,
      outputTokens: 9,
      reasoningOutputTokens: 0,
      percent: 1.9389,
      source: 'providerTurn',
    })).toEqual({
      shortLabel: '2%',
      percent: 2,
      detailLines: [
        '已用 18,420 / 950,000 tokens',
        '输入 18,411（提示缓存 18,391）',
        '输出 9（思考 0）',
        '提示缓存命中率 99.89%（最近一次响应 18,391 / 18,411 输入 tokens）',
      ],
    });

    expect(formatContextUsage({
      status: 'available',
      usedTokens: 16_881,
      maxTokens: 950_000,
      inputTokens: 16_870,
      cachedInputTokens: 16_640,
      outputTokens: 11,
      reasoningOutputTokens: 0,
      source: 'providerTurn',
    }).detailLines).toEqual([
      '已用 16,881 / 950,000 tokens',
      '输入 16,870（提示缓存 16,640）',
      '输出 11（思考 0）',
      '提示缓存命中率 98.64%（最近一次响应 16,640 / 16,870 输入 tokens）',
    ]);

    // Two decimals, including trailing zeros and exact rounding.
    expect(hitLineFor(20_000, 5_000, 'providerTurn')).toBe('提示缓存命中率 25.00%（最近一次响应 5,000 / 20,000 输入 tokens）');
    expect(hitLineFor(1_000, 0, 'providerTurn')).toBe('提示缓存命中率 0.00%（最近一次响应 0 / 1,000 输入 tokens）');
    expect(hitLineFor(3, 2, 'providerTurn')).toBe('提示缓存命中率 66.67%（最近一次响应 2 / 3 输入 tokens）');
    expect(hitLineFor(200_000, 200_000, 'providerTurn')).toBe('提示缓存命中率 100.00%（最近一次响应 200,000 / 200,000 输入 tokens）');

    // Fallback sources do not claim "最近一次响应" and never add cumulative lines.
    expect(formatContextUsage({
      status: 'available',
      usedTokens: 300,
      maxTokens: 600,
      inputTokens: 200,
      cachedInputTokens: 50,
      source: 'providerThread',
    }).detailLines).toEqual([
      '已用 300 / 600 tokens',
      '输入 200（提示缓存 50）',
      '提示缓存命中率 25.00%（50 / 200 输入 tokens）',
    ]);
    expect(formatContextUsage({
      status: 'available',
      usedTokens: 300,
      maxTokens: 600,
      inputTokens: 200,
      cachedInputTokens: 50,
      source: 'contextTransfer',
    }).detailLines).toEqual([
      '已用 300 / 600 tokens',
      '输入 200（提示缓存 50）',
      '提示缓存命中率 25.00%（50 / 200 输入 tokens）',
    ]);
    expect(hitLineFor(10, 5)).toBe('提示缓存命中率 50.00%（5 / 10 输入 tokens）');
  });

  it('formats current-turn and session cumulative lines from breakdown', () => {
    expect(formatContextUsage({
      status: 'available',
      usedTokens: 18_420,
      maxTokens: 950_000,
      inputTokens: 18_411,
      cachedInputTokens: 18_391,
      outputTokens: 9,
      reasoningOutputTokens: 0,
      percent: 1.9389,
      source: 'providerTurn',
      usageBreakdown: {
        latestTurn: {
          inputTokens: 18_411,
          cachedInputTokens: 18_391,
          outputTokens: 9,
          reasoningTokens: 0,
          usageStatus: 'complete',
          models: ['minimax-cn/MiniMax-M3.1-Flash'],
        },
        session: {
          inputTokens: 33_530,
          cachedInputTokens: 18_580,
          outputTokens: 17,
          reasoningTokens: 0,
          turns: 2,
        },
      },
    })).toEqual({
      shortLabel: '2%',
      percent: 2,
      detailLines: [
        '已用 18,420 / 950,000 tokens',
        '输入 18,411（提示缓存 18,391）',
        '输出 9（思考 0）',
        '提示缓存命中率 99.89%（最近一次响应 18,391 / 18,411 输入 tokens）',
        '本轮累计：输入 18,411（提示缓存 18,391，命中率 99.89%） · 输出 9',
        '会话累计 2 轮：输入 33,530（提示缓存 18,580，命中率 55.41%） · 输出 17',
      ],
    });

    // A first turn whose session totals duplicate latestTurn does not repeat the session line.
    expect(formatContextUsage({
      status: 'available',
      usedTokens: 16_881,
      maxTokens: 950_000,
      inputTokens: 16_870,
      cachedInputTokens: 16_640,
      outputTokens: 11,
      reasoningOutputTokens: 0,
      percent: 1.7769,
      source: 'providerTurn',
      usageBreakdown: {
        latestTurn: {
          inputTokens: 33_645,
          cachedInputTokens: 20_992,
          outputTokens: 48,
          reasoningTokens: 0,
          usageStatus: 'complete',
        },
        session: {
          inputTokens: 33_645,
          cachedInputTokens: 20_992,
          outputTokens: 48,
          reasoningTokens: 0,
          turns: 1,
        },
      },
    })).toEqual({
      shortLabel: '2%',
      percent: 2,
      detailLines: [
        '已用 16,881 / 950,000 tokens',
        '输入 16,870（提示缓存 16,640）',
        '输出 11（思考 0）',
        '提示缓存命中率 98.64%（最近一次响应 16,640 / 16,870 输入 tokens）',
        '本轮累计：输入 33,645（提示缓存 20,992，命中率 62.39%） · 输出 48',
      ],
    });

    // Missing status also counts as complete for first-turn deduplication.
    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: { inputTokens: 100, cachedInputTokens: 50, outputTokens: 10, reasoningTokens: 0 },
        session: { turns: 1, inputTokens: 100, cachedInputTokens: 50, outputTokens: 10 },
      },
    }).detailLines).toEqual([
      '已用 100 tokens',
      '本轮累计：输入 100（提示缓存 50，命中率 50.00%） · 输出 10',
    ]);

    // Empty-string status is not treated as complete: the turn is marked and not deduplicated.
    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: { inputTokens: 100, cachedInputTokens: 50, outputTokens: 10, usageStatus: '' },
        session: { turns: 1, inputTokens: 100, cachedInputTokens: 50, outputTokens: 10 },
      },
    }).detailLines).toEqual([
      '已用 100 tokens',
      '本轮累计（未知状态）：输入 100（提示缓存 50） · 输出 10',
      '会话累计 1 轮：输入 100（提示缓存 50，命中率 50.00%） · 输出 10',
    ]);

    // session without latestTurn still renders; no current-turn line is invented.
    expect(formatContextUsage({
      status: 'available',
      usedTokens: 500,
      maxTokens: 1_000,
      inputTokens: 200,
      cachedInputTokens: 20,
      outputTokens: 5,
      source: 'providerThread',
      usageBreakdown: {
        session: {
          inputTokens: 200,
          cachedInputTokens: 20,
          outputTokens: 5,
          turns: 1,
        },
      },
    }).detailLines).toEqual([
      '已用 500 / 1,000 tokens',
      '输入 200（提示缓存 20）',
      '输出 5',
      '提示缓存命中率 10.00%（20 / 200 输入 tokens）',
      '会话累计 1 轮：输入 200（提示缓存 20，命中率 10.00%） · 输出 5',
    ]);
  });

  it('shows cache writes and keeps a one-turn session line when cache writes differ', () => {
    expect(formatContextUsage({
      status: 'available',
      usedTokens: 120,
      usageBreakdown: {
        latestTurn: {
          inputTokens: 100,
          cachedInputTokens: 40,
          cacheCreationTokens: 5,
          outputTokens: 20,
          usageStatus: 'complete',
        },
        session: {
          turns: 1,
          inputTokens: 100,
          cachedInputTokens: 40,
          cacheCreationTokens: 7,
          outputTokens: 20,
        },
      },
    }).detailLines).toEqual([
      '已用 120 tokens',
      '本轮累计：输入 100（提示缓存 40，命中率 40.00%，缓存写入 5） · 输出 20',
      '会话累计 1 轮：输入 100（提示缓存 40，命中率 40.00%，缓存写入 7） · 输出 20',
    ]);
  });

  it('rounds prompt-cache percentages from exact token counts at half-cent boundaries', () => {
    expect(hitLineFor(20_000, 3, 'providerTurn')).toBe('提示缓存命中率 0.02%（最近一次响应 3 / 20,000 输入 tokens）');
    expect(hitLineFor(20_000, 201, 'providerTurn')).toBe('提示缓存命中率 1.01%（最近一次响应 201 / 20,000 输入 tokens）');
    expect(hitLineFor(16_000, 12, 'providerTurn')).toBe('提示缓存命中率 0.08%（最近一次响应 12 / 16,000 输入 tokens）');
  });

  it('rounds the same cache ratio consistently for response, turn and session', () => {
    const counts = { inputTokens: 20_000, cachedInputTokens: 3 };
    expect(formatContextUsage({
      ...available,
      ...counts,
      usageBreakdown: {
        latestTurn: { ...counts, outputTokens: 1, usageStatus: 'complete' },
        session: { turns: 2, inputTokens: 40_000, cachedInputTokens: 6, outputTokens: 2 },
      },
    }).detailLines.slice(-3)).toEqual([
      '提示缓存命中率 0.02%（3 / 20,000 输入 tokens）',
      '本轮累计：输入 20,000（提示缓存 3，命中率 0.02%） · 输出 1',
      '会话累计 2 轮：输入 40,000（提示缓存 6，命中率 0.02%） · 输出 2',
    ]);
  });

  it('avoids rounding a cache rate up when scaling large exact counters crosses the half-way mark', () => {
    expect(hitLineFor(Number.MAX_SAFE_INTEGER, 8_106_929_689_229_628)).toContain('命中率 90.00%');
  });

  it('retains known cache counts in partial reports without inventing an input denominator', () => {
    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: { usageStatus: 'partial', cachedInputTokens: 0, cacheCreationTokens: 3 },
        session: { turns: 2, cachedInputTokens: 40 },
      },
    }).detailLines).toEqual([
      '已用 100 tokens',
      '本轮累计（部分上报）：提示缓存 0 · 缓存写入 3',
      '会话累计 2 轮：提示缓存 40',
    ]);
  });

  it('shows response cache and reasoning counts when the corresponding totals are missing', () => {
    expect(formatContextUsage({
      ...available, cachedInputTokens: 15, reasoningOutputTokens: 0,
    }).detailLines).toEqual(['已用 100 tokens', '提示缓存 15', '思考 0']);
  });

  it('keeps an explicitly reported zero context limit visible in the usage line', () => {
    expect(formatContextUsage({
      status: 'available',
      usedTokens: 0,
      maxTokens: 0,
    }).detailLines).toEqual(['已用 0 / 0 tokens']);
  });

  it('omits invalid or zero-denominator gauge percentages and keeps the known token count', () => {
    for (const reading of [{ percent: NaN }, { percent: Infinity }, { percent: 50, maxTokens: 0 }]) {
      const usage = formatContextUsage({ ...available, ...reading });
      expect(usage.shortLabel).toBe('100');
      expect(usage).not.toHaveProperty('percent');
    }
    expect(formatContextUsage({ ...available, percent: 103 })).toMatchObject({ shortLabel: '100%', percent: 100 });
  });

  it('includes positive reasoning, omits zero, and labels non-complete statuses', () => {
    expect(formatContextUsage({
      status: 'available',
      usedTokens: 32_047,
      inputTokens: 32_047,
      cachedInputTokens: 11_257,
      outputTokens: 67,
      usageBreakdown: {
        latestTurn: {
          inputTokens: 32_047,
          cachedInputTokens: 11_257,
          outputTokens: 67,
          reasoningTokens: 18,
          usageStatus: 'complete',
        },
      },
    }).detailLines.at(-1)).toBe('本轮累计：输入 32,047（提示缓存 11,257，命中率 35.13%） · 输出 67（思考 18）');

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: {
          inputTokens: 100,
          cachedInputTokens: 50,
          outputTokens: 10,
          reasoningTokens: 0,
        },
      },
    }).detailLines.at(-1)).toBe('本轮累计：输入 100（提示缓存 50，命中率 50.00%） · 输出 10');

    const partialLines = formatContextUsage({
      status: 'available',
      usedTokens: 220,
      inputTokens: 200,
      cachedInputTokens: 10,
      outputTokens: 20,
      source: 'providerTurn',
      usageBreakdown: {
        latestTurn: {
          inputTokens: 32_047,
          cachedInputTokens: 11_257,
          outputTokens: 67,
          reasoningTokens: 18,
          usageStatus: 'partial',
        },
        session: {
          inputTokens: 100,
          cachedInputTokens: 50,
          outputTokens: 10,
          turns: 1,
        },
      },
    }).detailLines;
    expect(partialLines.at(-2)).toBe('本轮累计（部分上报）：输入 32,047（提示缓存 11,257） · 输出 67（思考 18）');
    expect(partialLines.at(-2)).not.toContain('命中率');
    expect(partialLines.at(-1)).toBe('会话累计 1 轮：输入 100（提示缓存 50，命中率 50.00%） · 输出 10');

    // Even when a non-complete latestTurn has the same numbers as a 1-turn session, keep the session line.
    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: { inputTokens: 100, cachedInputTokens: 50, outputTokens: 10, usageStatus: 'partial' },
        session: { turns: 1, inputTokens: 100, cachedInputTokens: 50, outputTokens: 10 },
      },
    }).detailLines).toEqual([
      '已用 100 tokens',
      '本轮累计（部分上报）：输入 100（提示缓存 50） · 输出 10',
      '会话累计 1 轮：输入 100（提示缓存 50，命中率 50.00%） · 输出 10',
    ]);

    // Unavailable shows only the status, and sessions from completed turns still render.
    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: {
          inputTokens: 50,
          cachedInputTokens: 5,
          outputTokens: 5,
          usageStatus: 'unavailable',
        },
        session: {
          inputTokens: 100,
          cachedInputTokens: 50,
          outputTokens: 10,
          turns: 2,
        },
      },
    }).detailLines).toEqual([
      '已用 100 tokens',
      '本轮累计：未上报',
      '会话累计 2 轮：输入 100（提示缓存 50，命中率 50.00%） · 输出 10',
    ]);

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: { usageStatus: 'unavailable' },
      },
    }).detailLines).toEqual(['已用 100 tokens', '本轮累计：未上报']);

    const unknownStatusLine = formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: {
          inputTokens: 100,
          cachedInputTokens: 50,
          usageStatus: 'degraded',
        },
      },
    }).detailLines.at(-1);
    expect(unknownStatusLine).toBe('本轮累计（未知状态）：输入 100（提示缓存 50）');
    expect(unknownStatusLine).not.toContain('degraded');

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: {
          inputTokens: 100,
          cachedInputTokens: 50,
          outputTokens: 10,
          usageStatus: '',
        },
      },
    }).detailLines.at(-1)).toBe('本轮累计（未知状态）：输入 100（提示缓存 50） · 输出 10');
  });

  it('omits ratio for zero input or cached above input, skips missing parts, and requires turns > 0', () => {
    expect(formatContextUsage({
      status: 'available',
      usedTokens: 100,
      inputTokens: 0,
      cachedInputTokens: 5,
    }).detailLines).toEqual(['已用 100 tokens', '输入 0（提示缓存 5）']);

    expect(formatContextUsage({
      status: 'available',
      usedTokens: 100,
      inputTokens: 100,
      cachedInputTokens: 200,
    }).detailLines).toEqual(['已用 100 tokens', '输入 100（提示缓存 200）']);

    expect(formatContextUsage({
      status: 'available',
      usedTokens: 100,
      inputTokens: 100,
      cachedInputTokens: -1,
    }).detailLines).toEqual(['已用 100 tokens', '输入 100（提示缓存 -1）']);

    expect(formatContextUsage({
      status: 'available',
      usedTokens: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 5,
      usageBreakdown: {
        latestTurn: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 5 },
        session: { turns: 2, inputTokens: 0, cachedInputTokens: 0, outputTokens: 5 },
      },
    }).detailLines).toEqual([
      '已用 0 tokens',
      '输入 0（提示缓存 0）',
      '输出 5',
      '本轮累计：输入 0（提示缓存 0） · 输出 5',
      '会话累计 2 轮：输入 0（提示缓存 0） · 输出 5',
    ]);

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: { inputTokens: 100, cachedInputTokens: 200, outputTokens: 5 },
      },
    }).detailLines.at(-1)).toBe('本轮累计：输入 100（提示缓存 200） · 输出 5');

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: { inputTokens: 1_000 },
        session: { turns: 2, inputTokens: 1_000 },
      },
    }).detailLines.slice(-2)).toEqual([
      '本轮累计：输入 1,000',
      '会话累计 2 轮：输入 1,000',
    ]);

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        session: { turns: 2, inputTokens: 100, cachedInputTokens: 200, outputTokens: 5 },
      },
    }).detailLines.at(-1)).toBe('会话累计 2 轮：输入 100（提示缓存 200） · 输出 5');

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: { outputTokens: 20, usageStatus: 'partial' },
      },
    }).detailLines.at(-1)).toBe('本轮累计（部分上报）：输出 20');

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: { reasoningTokens: 5 },
      },
    }).detailLines.at(-1)).toBe('本轮累计：思考 5');

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: { inputTokens: 100, outputTokens: 10 },
      },
    }).detailLines.at(-1)).toBe('本轮累计：输入 100 · 输出 10');

    // Empty/valueless breakdowns and non-positive turns render no extra lines.
    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        latestTurn: {},
        session: { turns: 2 },
      },
    }).detailLines).toEqual(['已用 100 tokens']);

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        session: { turns: 0, inputTokens: 5 },
      },
    }).detailLines).toEqual(['已用 100 tokens']);

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        session: { inputTokens: 5 },
      },
    }).detailLines).toEqual(['已用 100 tokens']);

    expect(formatContextUsage({
      ...available,
      usageBreakdown: {
        session: { turns: 2, outputTokens: 20 },
      },
    }).detailLines.at(-1)).toBe('会话累计 2 轮：输出 20');
  });

  it('keeps unknown and undefined states unchanged and leaves the gauge percentage untouched', () => {
    const unknown = { shortLabel: '—', detailLines: ['当前会话暂无上下文窗口用量数据'] };
    expect(formatContextUsage(undefined)).toEqual(unknown);
    expect(formatContextUsage({ status: 'unknown' })).toEqual(unknown);
    expect(formatContextUsage({
      status: 'unknown',
      usageBreakdown: { latestTurn: { inputTokens: 5, usageStatus: 'partial' } },
    })).toEqual(unknown);

    const gauge = formatContextUsage({
      status: 'available',
      usedTokens: 18_420,
      maxTokens: 950_000,
      inputTokens: 18_411,
      cachedInputTokens: 18_391,
      percent: 1.9389,
      source: 'providerTurn',
      usageBreakdown: {
        latestTurn: { inputTokens: 33_645, cachedInputTokens: 20_992, outputTokens: 48 },
        session: { turns: 2, inputTokens: 33_530, cachedInputTokens: 18_580, outputTokens: 17 },
      },
    });
    expect(gauge.shortLabel).toBe('2%');
    expect(gauge.percent).toBe(2);
    expect(formatContextUsage({ status: 'available', usedTokens: 4_096 })).toEqual({
      shortLabel: '4096',
      detailLines: ['已用 4,096 tokens'],
    });
  });
});
