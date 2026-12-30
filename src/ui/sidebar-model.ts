import type {
  AccountQuotaSnapshot,
  ConnectionPhase,
  ContextUsageSnapshot,
  ModelOptionDescriptor,
  ProviderDescriptor,
  TokenUsageTotals,
} from '../t3/backend';
import type { CliThread, ModelSelection } from '../t3/cli';

export const WIDE_LAYOUT_MIN_WIDTH = 600;
export const COMPACT_TOOLBAR_MAX_WIDTH = 300;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export type LayoutMode = 'narrow' | 'single' | 'wide';
export type SessionGroupMode = 'time' | 'inbox';
export type TabBadgeStatus = 'action' | 'running' | 'error' | 'done' | 'idle';

export interface EffortInfo {
  label: string;
  bars: 1 | 2 | 3 | 4;
}

export interface EffortOption extends EffortInfo {
  option: string;
  optionId?: string;
  optionValue?: string;
  selection: ModelSelection;
}

export interface ModelCatalogItem {
  provider: string;
  model: string;
  name?: string;
  subtitle: string;
  isDefault?: boolean;
  defaultSelection: ModelSelection;
  efforts: EffortOption[];
  extraOptions?: ModelOptionDescriptor[];
}

export interface AgentCatalogGroup {
  provider: string;
  driver?: string;
  displayName?: string;
  status?: ProviderDescriptor['status'];
  models: ModelCatalogItem[];
}

export interface ThreadGroup {
  label: string;
  threads: CliThread[];
}

export interface StatusBanner {
  tone: 'warning' | 'error';
  message: string;
  showRetry: boolean;
  showSettings?: boolean;
  link?: string;
}

export type ComposerActivity = 'ready' | 'submitting' | 'uncertain' | 'verifying' | 'checking' | 'busy';

/**
 * Anchored phrases from real plugin error messages whose fix lives in the T3-Codian settings tab.
 * Deliberately avoids broad terms like `/设置/`, `/插件设置/` or `/配置/` so safety warnings
 * (e.g. Vault high-risk switch prompts) are never routed to settings.
 */
const CONFIGURATION_ERROR_PATTERNS: readonly RegExp[] = [
  // T3 server address
  /T3 服务地址(?:不是有效的 URL|必须是 http\(s\) URL|只能包含 origin)/,
  /远程 T3 Code 服务必须使用 HTTPS/,
  // Remote pairing / auth configuration
  /需要一次性配对码授权|未找到可用的 T3 CLI|配对码兑换失败|配对码或配对 URL|^请(?:先)?输入(?:一次性)?配对码|^配对(?:链接| URL)/,
  // CLI path / Windows .cmd launcher used for local discovery and auth
  /请检查插件设置中的 CLI 路径|Windows 批处理不支持的字符|指定的 T3 \.cmd 启动器不存在|无法启动 T3 CLI 进行鉴权/,
  /T3 CLI 启动器|未识别的 T3 \.cmd 启动器结构|未通过 T3 \.cmd 启动器|T3 \.cmd (?:环境变量|运行模式|执行模板|可执行路径|环境路径)/,
];

/** Whether an error message describes a configuration problem fixable from plugin settings. */
export function isConfigurationErrorMessage(message?: string): boolean {
  if (!message) return false;
  // Negative-first: protocol/version incompatibility needs a T3 Code upgrade, not plugin settings.
  if (/不支持 Orchestrator 协议 v2|版本与运行时文件不匹配/.test(message)) return false;
  return CONFIGURATION_ERROR_PATTERNS.some(pattern => pattern.test(message));
}

export const ACTIVE_THREAD_STATUSES = new Set([
  'preparing',
  'queued',
  'starting',
  'running',
  'waiting',
  'working',
]);

const EFFORT_LEVEL_MAP: Record<string, EffortInfo> = {
  low: { label: 'Low', bars: 1 },
  minimal: { label: 'Low', bars: 1 },
  medium: { label: 'Medium', bars: 2 },
  high: { label: 'High', bars: 3 },
  xhigh: { label: 'xHigh', bars: 4 },
  max: { label: 'Max', bars: 4 },
  ultrathink: { label: 'Max', bars: 4 },
};

/** Resolve sidebar layout mode from container width (aligned with Claudian DualPane breakpoints). */
export function resolveLayoutMode(width: number): LayoutMode {
  if (width >= WIDE_LAYOUT_MIN_WIDTH) return 'wide';
  if (width < COMPACT_TOOLBAR_MAX_WIDTH) return 'narrow';
  return 'single';
}

/** Parse a `key=value` model option into display label and 1–4 signal bars. */
export function parseEffortLabel(option?: string): EffortInfo | undefined {
  if (!option) return undefined;
  const separator = option.indexOf('=');
  if (separator <= 0) return undefined;
  const rawValue = option.slice(separator + 1).trim();
  if (!rawValue) return undefined;
  return EFFORT_LEVEL_MAP[rawValue.toLowerCase()] ?? { label: rawValue, bars: 2 };
}

/** Group configured ModelSelection entries by Agent (provider) and model without inventing entries. */
export function buildModelCatalog(entries: readonly ModelSelection[]): AgentCatalogGroup[] {
  const groups = new Map<string, Map<string, ModelCatalogItem>>();
  for (const entry of entries) {
    let models = groups.get(entry.provider);
    if (!models) {
      models = new Map();
      groups.set(entry.provider, models);
    }
    let item = models.get(entry.model);
    if (!item) {
      item = {
        provider: entry.provider,
        model: entry.model,
        subtitle: entry.provider,
        defaultSelection: { provider: entry.provider, model: entry.model },
        efforts: [],
      };
      models.set(entry.model, item);
    }
    const parsed = parseEffortLabel(entry.option);
    if (entry.option && parsed && !item.efforts.some(existing => existing.option === entry.option)) {
      item.efforts.push({
        option: entry.option,
        label: parsed.label,
        bars: parsed.bars,
        selection: entry,
      });
    }
  }
  return [...groups.entries()].map(([provider, models]) => ({
    provider,
    models: [...models.values()],
  }));
}

/** Build live Agent · Model · Effort catalog from RPC `server.getConfig` providers. */
export function buildModelCatalogFromProviders(providers: readonly ProviderDescriptor[]): AgentCatalogGroup[] {
  return providers
    .filter(p => p.enabled && (p.status === 'ready' || p.status === 'warning' || p.models.length > 0))
    .map(provider => ({
      provider: provider.instanceId,
      driver: provider.driver,
      displayName: provider.displayName,
      status: provider.status,
      models: provider.models.map(model => {
        const reasoningOpt = model.reasoningOption;
        const efforts: EffortOption[] = reasoningOpt?.options?.map(choice => {
          const info = EFFORT_LEVEL_MAP[choice.id.toLowerCase()] ?? { label: choice.label, bars: 2 as const };
          const optExpr = `${reasoningOpt.id}=${choice.id}`;
          return {
            option: optExpr,
            optionId: reasoningOpt.id,
            optionValue: choice.id,
            label: info.label,
            bars: info.bars,
            selection: { provider: provider.instanceId, model: model.slug, option: optExpr },
          };
        }) ?? [];
        const defaultOpt = reasoningOpt?.currentValue && typeof reasoningOpt.currentValue === 'string'
          ? `${reasoningOpt.id}=${reasoningOpt.currentValue}`
          : efforts.find((_, idx) => reasoningOpt?.options?.[idx]?.isDefault)?.option;
        return {
          provider: provider.instanceId,
          model: model.slug,
          name: model.name,
          subtitle: model.shortName ?? provider.displayName,
          ...(model.isDefault ? { isDefault: true } : {}),
          defaultSelection: {
            provider: provider.instanceId,
            model: model.slug,
            ...(defaultOpt ? { option: defaultOpt } : {}),
          },
          efforts,
          ...(model.extraOptions.length > 0 ? { extraOptions: model.extraOptions } : {}),
        };
      }),
    }));
}

/** Formats real context window usage for the 240° gauge label and details popover. */
export function formatContextUsage(usage?: ContextUsageSnapshot): {
  shortLabel: string;
  percent?: number;
  detailLines: string[];
} {
  if (!usage || usage.status !== 'available') {
    return {
      shortLabel: '—',
      detailLines: ['当前会话暂无上下文窗口用量数据'],
    };
  }
  const pct = usage.percent !== undefined && Number.isFinite(usage.percent) && usage.maxTokens !== 0
    ? Math.round(Math.max(0, Math.min(100, usage.percent)))
    : undefined;
  const shortLabel = pct !== undefined ? `${pct}%` : `${usage.usedTokens ?? 0}`;
  const lines: string[] = [
    `已用 ${(usage.usedTokens ?? 0).toLocaleString('en-US')}${usage.maxTokens !== undefined ? ` / ${usage.maxTokens.toLocaleString('en-US')} tokens` : ' tokens'}`,
  ];
  if (usage.inputTokens !== undefined) {
    lines.push(
      `输入 ${usage.inputTokens.toLocaleString('en-US')}${usage.cachedInputTokens !== undefined ? `（提示缓存 ${usage.cachedInputTokens.toLocaleString('en-US')}）` : ''}`,
    );
  } else if (isNonNegativeFinite(usage.cachedInputTokens)) {
    lines.push(`提示缓存 ${usage.cachedInputTokens.toLocaleString('en-US')}`);
  }
  if (usage.outputTokens !== undefined) {
    lines.push(
      `输出 ${usage.outputTokens.toLocaleString('en-US')}${usage.reasoningOutputTokens !== undefined ? `（思考 ${usage.reasoningOutputTokens.toLocaleString('en-US')}）` : ''}`,
    );
  } else if (isNonNegativeFinite(usage.reasoningOutputTokens)) {
    lines.push(`思考 ${usage.reasoningOutputTokens.toLocaleString('en-US')}`);
  }
  const hitRateLine = formatPromptCacheHitLine(usage);
  if (hitRateLine) lines.push(hitRateLine);
  const latestTurn = usage.usageBreakdown?.latestTurn;
  if (latestTurn) {
    const latestLine = formatLatestTurnLine(latestTurn);
    if (latestLine) lines.push(latestLine);
  }
  const session = usage.usageBreakdown?.session;
  if (session && isNonNegativeFinite(session.turns) && session.turns > 0
    && !isDuplicateFirstTurnSession(session, latestTurn)) {
    const sessionLine = formatUsageBreakdownLine(
      `会话累计 ${session.turns.toLocaleString('en-US')} 轮：`,
      session,
      true,
    );
    if (sessionLine) lines.push(sessionLine);
  }
  return { shortLabel, ...(pct !== undefined ? { percent: pct } : {}), detailLines: lines };
}

function isNonNegativeFinite(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function formatPromptCacheHitPercent(cached: number, input: number): string | undefined {
  if (!Number.isSafeInteger(cached) || !Number.isSafeInteger(input) || cached < 0 || input <= 0 || cached > input) {
    return undefined;
  }
  // Round to the nearest hundredth of a percent before converting back to floating point.
  const denominator = BigInt(input);
  const hundredths = (BigInt(cached) * 10_000n + denominator / 2n) / denominator;
  return `${(Number(hundredths) / 100).toFixed(2)}%`;
}

function formatPromptCacheHitLine(usage: ContextUsageSnapshot): string | undefined {
  const { inputTokens, cachedInputTokens } = usage;
  if (inputTokens === undefined || cachedInputTokens === undefined) return undefined;
  const percent = formatPromptCacheHitPercent(cachedInputTokens, inputTokens);
  if (percent === undefined) return undefined;
  const scope = usage.source === 'providerTurn' ? '最近一次响应 ' : '';
  return `提示缓存命中率 ${percent}（${scope}${cachedInputTokens.toLocaleString('en-US')} / ${inputTokens.toLocaleString('en-US')} 输入 tokens）`;
}

function formatUsageTotalParts(totals: TokenUsageTotals, allowRatio: boolean): string[] {
  const parts: string[] = [];
  const cacheParts: string[] = [];
  if (isNonNegativeFinite(totals.cachedInputTokens)) {
    const percent = allowRatio && totals.inputTokens !== undefined
      ? formatPromptCacheHitPercent(totals.cachedInputTokens, totals.inputTokens)
      : undefined;
    cacheParts.push(`提示缓存 ${totals.cachedInputTokens.toLocaleString('en-US')}${percent ? `，命中率 ${percent}` : ''}`);
  }
  if (isNonNegativeFinite(totals.cacheCreationTokens)) {
    cacheParts.push(`缓存写入 ${totals.cacheCreationTokens.toLocaleString('en-US')}`);
  }
  if (isNonNegativeFinite(totals.inputTokens)) {
    const cachedPart = cacheParts.length > 0 ? `（${cacheParts.join('，')}）` : '';
    parts.push(`输入 ${totals.inputTokens.toLocaleString('en-US')}${cachedPart}`);
  } else {
    parts.push(...cacheParts);
  }
  const reasoning = isNonNegativeFinite(totals.reasoningTokens) && totals.reasoningTokens > 0
    ? totals.reasoningTokens
    : undefined;
  if (isNonNegativeFinite(totals.outputTokens)) {
    parts.push(
      `输出 ${totals.outputTokens.toLocaleString('en-US')}${reasoning !== undefined ? `（思考 ${reasoning.toLocaleString('en-US')}）` : ''}`,
    );
  } else if (reasoning !== undefined) {
    parts.push(`思考 ${reasoning.toLocaleString('en-US')}`);
  }
  return parts;
}

function formatUsageBreakdownLine(
  prefix: string,
  totals: TokenUsageTotals,
  allowRatio: boolean,
): string | undefined {
  const hasNumericField = [totals.inputTokens, totals.cachedInputTokens, totals.outputTokens, totals.reasoningTokens, totals.cacheCreationTokens]
    .some(isNonNegativeFinite);
  if (!hasNumericField) return undefined;
  const parts = formatUsageTotalParts(totals, allowRatio);
  return parts.length > 0 ? `${prefix}${parts.join(' · ')}` : undefined;
}

function formatLatestTurnLine(latest: TokenUsageTotals & { usageStatus?: string }): string | undefined {
  const status = latest.usageStatus;
  if (status === 'unavailable') return '本轮累计：未上报';
  if (status === undefined || status === 'complete') {
    return formatUsageBreakdownLine('本轮累计：', latest, true);
  }
  if (status === 'partial') {
    return formatUsageBreakdownLine('本轮累计（部分上报）：', latest, false);
  }
  return formatUsageBreakdownLine('本轮累计（未知状态）：', latest, false);
}

function isDuplicateFirstTurnSession(
  session: TokenUsageTotals & { turns?: number },
  latest: (TokenUsageTotals & { usageStatus?: string }) | undefined,
): boolean {
  if (!latest || session.turns !== 1) return false;
  if (latest.usageStatus !== undefined && latest.usageStatus !== 'complete') return false;
  const displayed = (value: number | undefined) => (isNonNegativeFinite(value) ? value : undefined);
  const displayedReasoning = (value: number | undefined) => (isNonNegativeFinite(value) && value > 0 ? value : undefined);
  return displayed(session.inputTokens) === displayed(latest.inputTokens)
    && displayed(session.cachedInputTokens) === displayed(latest.cachedInputTokens)
    && displayed(session.outputTokens) === displayed(latest.outputTokens)
    && displayedReasoning(session.reasoningTokens) === displayedReasoning(latest.reasoningTokens)
    && displayed(session.cacheCreationTokens) === displayed(latest.cacheCreationTokens);
}

/** Formats account quota windows or honest unsupported/unknown states. */
export function formatQuotaSummary(quota?: AccountQuotaSnapshot): Array<{ label: string; value: string }> {
  if (!quota || quota.status === 'unknown') {
    return [{ label: '账号额度', value: '未知 / Provider 未提供' }];
  }
  if (quota.status === 'loading') {
    return [{ label: '账号额度', value: '查询中…' }];
  }
  if (quota.status === 'error') {
    return [{ label: '账号额度', value: quota.reason || '额度查询失败' }];
  }
  if (quota.status === 'unsupported') {
    return [{
      label: '账号额度',
      value: quota.reason === 'unsupported' || !quota.reason ? '当前 Provider 暂不支持额度查询' : quota.reason,
    }];
  }
  return quota.windows.map(win => ({
    label: win.label,
    value: `${Math.round(win.usedPercent)}%${win.resetsAt ? ` · 重置 ${win.resetsAt.slice(0, 16).replace('T', ' ')}` : ''}`,
  }));
}

/** Format the composer bottom bar `Agent · Model · Effort` trigger label. */
export function formatModelTrigger(
  selection?: ModelSelection,
  thread?: CliThread,
): { primary: string; secondary?: string; full: string } {
  if (thread) {
    const primary = [thread.providerInstanceId, thread.model].filter(Boolean).join(' · ') || 'Agent · 模型';
    const matchingSel = selection && selection.provider === thread.providerInstanceId && selection.model === thread.model
      ? parseEffortLabel(selection.option)
      : undefined;
    if (!matchingSel) return { primary, full: primary };
    return { primary, secondary: matchingSel.label, full: `${primary} · ${matchingSel.label}` };
  }
  if (!selection) {
    return { primary: 'Agent · 模型', full: 'Agent · 模型' };
  }
  const primary = `${selection.provider} · ${selection.model}`;
  const effort = parseEffortLabel(selection.option);
  if (!effort) return { primary, full: primary };
  return {
    primary,
    secondary: effort.label,
    full: `${primary} · ${effort.label}`,
  };
}

const AGENT_DISPLAY_LABELS: Record<string, string> = {
  codex: 'Codex',
  claudeAgent: 'Claude Agent',
  claude: 'Claude Agent',
  antigravity: 'Antigravity',
  opencode: 'OpenCode',
  gemini: 'Gemini',
};

/** Human-readable Agent label; never leaks internal camelCase provider ids into the picker. */
export function formatAgentLabel(provider: string, displayName?: string): string {
  const friendly = displayName?.trim();
  if (friendly && friendly !== provider) return friendly;
  const known = AGENT_DISPLAY_LABELS[provider];
  if (known) return known;
  if (!provider) return 'Agent';
  return provider
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, char => char.toUpperCase());
}

/** Middle-ellipsis so the distinguishing head and tail of long titles stay visible. */
export function truncateMiddleText(text: string, maxChars = 18): string {
  const chars = Array.from(text.trim());
  if (chars.length <= maxChars) return chars.join('');
  const head = Math.ceil((maxChars - 1) * 0.6);
  const tail = Math.max(1, maxChars - 1 - head);
  return `${chars.slice(0, head).join('')}…${chars.slice(chars.length - tail).join('')}`;
}

/** Compact local workspace path for narrow panels; full path stays available via tooltip. */
export function shortenWorkspacePath(path: string, maxChars = 42): string {
  const normalized = path.trim().replace(/\//g, '\\');
  if (!normalized) return '';
  const homeMatch = normalized.match(/^[A-Za-z]:\\Users\\[^\\]+/i);
  const compact = homeMatch ? `~${normalized.slice(homeMatch[0].length)}` : normalized;
  if (Array.from(compact).length <= maxChars) return compact;
  const parts = compact.split('\\').filter(Boolean);
  if (parts.length <= 2) return truncateMiddleText(compact, maxChars);
  const first = parts[0] ?? '';
  const tail = parts.slice(-2).join('\\');
  const candidate = `${first}\\…\\${tail}`;
  return Array.from(candidate).length <= maxChars ? candidate : truncateMiddleText(candidate, maxChars);
}

/** Filter out archived threads and match query case-insensitively across title, provider, and model. */
export function filterThreads(threads: readonly CliThread[], query: string): CliThread[] {
  const normalized = query.trim().toLowerCase();
  return threads.filter(thread => {
    if (thread.archived) return false;
    if (!normalized) return true;
    const haystack = [thread.title, thread.providerInstanceId ?? '', thread.model ?? '']
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

function sortPinnedFirst(threads: CliThread[]): CliThread[] {
  return threads.slice().sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
}

export function threadWakeTime(thread: CliThread, now = Date.now()): number | undefined {
  const wakeAt = Date.parse(thread.snoozedUntil ?? '');
  return wakeAt > now ? wakeAt : undefined;
}

/** Group threads either chronologically (pinned / recent 7 days / older) or by T3 Inbox state. */
export function groupThreads(
  threads: readonly CliThread[],
  mode: SessionGroupMode,
  nowMs = Date.now(),
): ThreadGroup[] {
  if (mode === 'inbox') {
    const active: CliThread[] = [];
    const open: CliThread[] = [];
    const snoozed: CliThread[] = [];
    const settled: CliThread[] = [];
    for (const thread of threads) {
      if (ACTIVE_THREAD_STATUSES.has(thread.status) || (thread.pendingRequestCount ?? 0) > 0) {
        active.push(thread);
      } else if (threadWakeTime(thread, nowMs)) {
        snoozed.push(thread);
      } else if (thread.settled) {
        settled.push(thread);
      } else {
        open.push(thread);
      }
    }
    return [
      { label: '进行中 / 待处理', threads: sortPinnedFirst(active) },
      { label: '活跃会话', threads: sortPinnedFirst(open) },
      { label: '稍后处理', threads: sortPinnedFirst(snoozed) },
      { label: '已完成 (Settled)', threads: sortPinnedFirst(settled) },
    ].filter(group => group.threads.length > 0);
  }

  const pinned: CliThread[] = [];
  const recent: CliThread[] = [];
  const older: CliThread[] = [];
  for (const thread of threads) {
    if (thread.pinned) {
      pinned.push(thread);
      continue;
    }
    const tsText = thread.updatedAt ?? thread.createdAt;
    const ts = tsText ? Date.parse(tsText) : Number.NaN;
    if (Number.isNaN(ts) || nowMs - ts <= SEVEN_DAYS_MS) {
      recent.push(thread);
    } else {
      older.push(thread);
    }
  }
  return [
    { label: '置顶', threads: pinned },
    { label: '最近 7 天', threads: recent },
    { label: '更早', threads: older },
  ].filter(group => group.threads.length > 0);
}

/** Map thread runtime state and unread status to compact single-pane tab badge border states. */
export function resolveTabBadgeStatus(input: {
  status?: string;
  pendingRequestCount?: number;
  unread?: boolean;
}): TabBadgeStatus {
  if (input.status === 'waiting' || (input.pendingRequestCount ?? 0) > 0) return 'action';
  if (input.status && ACTIVE_THREAD_STATUSES.has(input.status)) return 'running';
  if (input.status === 'failed') return 'error';
  if (input.unread) return 'done';
  return 'idle';
}

/** Surface a banner only for connection faults, Vault permission blocks, pending requests, or failures. */
export function resolveStatusBanner(input: {
  ready: boolean;
  checking: boolean;
  activity?: ComposerActivity;
  error?: string;
  threadError?: string;
  connectionPhase?: ConnectionPhase;
  supportsApprovals?: boolean;
  hasUncertainDispatch?: boolean;
  thread?: CliThread;
  safeLink?: string;
}): StatusBanner | null {
  if (input.connectionPhase === 'reconnecting') {
    return {
      tone: 'warning',
      message: input.error || '连接中断，正在重连...',
      showRetry: true,
    };
  }
  if (!input.ready && (!input.checking || input.error)) {
    const message = input.error || '本地 T3 Code 未连接。';
    return {
      tone: 'error',
      message,
      showRetry: true,
      ...(isConfigurationErrorMessage(message) ? { showSettings: true } : {}),
    };
  }
  if (!input.ready) return null;
  if (input.error) {
    return {
      tone: 'error',
      message: input.error,
      showRetry: input.connectionPhase === 'disconnected',
      ...(isConfigurationErrorMessage(input.error) ? { showSettings: true } : {}),
    };
  }
  if (input.threadError) {
    return {
      tone: 'error',
      message: input.threadError,
      showRetry: true,
      ...(isConfigurationErrorMessage(input.threadError) ? { showSettings: true } : {}),
    };
  }
  if (input.activity === 'verifying' || (!input.activity && input.hasUncertainDispatch && input.checking)) {
    return {
      tone: 'warning',
      message: '正在核对上一条消息，请稍候…',
      showRetry: false,
    };
  }
  if (input.activity === 'checking') {
    return {
      tone: 'warning',
      message: '正在读取会话，请稍候…',
      showRetry: false,
    };
  }
  if (input.hasUncertainDispatch) {
    return {
      tone: 'warning',
      message: '上一条消息发送状态待确认，请点重试向服务端核对（不会重复发送）。',
      showRetry: true,
    };
  }
  if (!input.supportsApprovals && (input.thread?.status === 'waiting' || (input.thread?.pendingRequestCount ?? 0) > 0)) {
    return {
      tone: 'warning',
      message: '等待处理，请在 T3 Code 中查看',
      showRetry: false,
      ...(input.safeLink ? { link: input.safeLink } : {}),
    };
  }
  if (input.thread?.status === 'failed') {
    return {
      tone: 'error',
      message: '任务失败，请在 T3 Code 中查看详情',
      showRetry: false,
      ...(input.safeLink ? { link: input.safeLink } : {}),
    };
  }
  return null;
}

/** Format an observed run duration in `耗时 MM:SS`. */
export function formatElapsedMs(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `耗时 ${minutes}:${seconds}`;
}

/** Format an ISO timestamp as a compact relative label for session rows. */
export function formatRelativeTime(iso?: string, nowMs = Date.now()): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffMs = nowMs - ts;
  if (diffMs < 60_000) return '刚刚';
  if (diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)} 分钟前`;
  if (diffMs < 86_400_000) return `${Math.floor(diffMs / 3_600_000)} 小时前`;
  if (diffMs < 172_800_000) return '昨天';
  if (diffMs < 7 * 86_400_000) return `${Math.floor(diffMs / 86_400_000)} 天前`;
  return iso.slice(0, 10);
}

const NOTE_STARTER_PROMPTS = [
  '总结当前笔记的要点',
  '找出当前笔记里的逻辑漏洞',
  '把选中的段落改写得更清晰',
  '基于当前笔记生成大纲',
] as const;

const GENERIC_STARTER_PROMPTS = [
  '解释一个概念或术语',
  '起草一份结构化大纲',
  '检查一段文字的逻辑漏洞',
  '列出解决这个问题的步骤',
] as const;

/** Context-aware starter prompts for the empty conversation state (filling only, never auto-send). */
export function starterPrompts(hasNote: boolean): string[] {
  return [...(hasNote ? NOTE_STARTER_PROMPTS : GENERIC_STARTER_PROMPTS)];
}
