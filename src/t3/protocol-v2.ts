import type {
  AccountQuotaSnapshot,
  AccountQuotaWindow,
  ContextUsageSnapshot,
  ModelOptionChoice,
  ModelOptionDescriptor,
  OlderSettledCount,
  OlderSettledInfo,
  OlderSettledPage,
  ProviderDescriptor,
  ProviderModelDescriptor,
  ProviderSkillDescriptor,
  ProviderSlashCommandDescriptor,
  ProviderWorkspaceSnapshot,
  RuntimeRequestItem,
  ThreadDetail,
  TokenUsageBreakdown,
  TokenUsageTotals,
  TurnItemSummary,
} from './backend';
import type { CliThread } from './cli';
import { record, redactSensitiveText } from './rpc';
import type { Message } from './transcript';

const REASONING_OPTION_ID_RE = /^(?:reasoningEffort|effort|thought_level|thinking)$/i;

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function tokenCount(value: unknown, limit = Number.MAX_SAFE_INTEGER): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= limit
    ? value
    : undefined;
}

function parseOptionDescriptor(raw: unknown): ModelOptionDescriptor | undefined {
  const row = record(raw);
  const id = str(row.id);
  const label = str(row.label) ?? id;
  if (!id || !label) return undefined;
  if (row.type === 'boolean') {
    return {
      id,
      type: 'boolean',
      label,
      ...(str(row.role) ? { role: str(row.role) } : {}),
      ...(typeof row.currentValue === 'boolean' ? { currentValue: row.currentValue } : {}),
    };
  }
  if (row.type === 'select') {
    const choices = (Array.isArray(row.options) ? row.options : []).flatMap((choice): ModelOptionChoice[] => {
      const c = record(choice);
      const cid = str(c.id);
      if (!cid) return [];
      return [{ id: cid, label: str(c.label) ?? cid, ...(c.isDefault === true ? { isDefault: true } : {}) }];
    });
    return {
      id,
      type: 'select',
      label,
      ...(str(row.role) ? { role: str(row.role) } : {}),
      ...(typeof row.currentValue === 'string' ? { currentValue: row.currentValue } : {}),
      options: choices,
    };
  }
  return undefined;
}

function parseUsageWindow(raw: unknown): AccountQuotaWindow | undefined {
  const w = record(raw);
  const id = str(w.id);
  const label = str(w.label) ?? id;
  const usedPercent = num(w.usedPercent);
  if (!id || !label || usedPercent === undefined) return undefined;
  const rawKind = w.kind;
  const kind = rawKind === 'session' || rawKind === 'weekly' || rawKind === 'monthly' ? rawKind : 'other';
  return {
    id,
    kind,
    label,
    usedPercent: Math.max(0, Math.min(100, usedPercent)),
    ...(str(w.resetsAt) ? { resetsAt: str(w.resetsAt) } : {}),
    ...(num(w.windowDurationMins) !== undefined ? { windowDurationMins: num(w.windowDurationMins) } : {}),
  };
}

export function parseProviderQuota(raw: unknown): AccountQuotaSnapshot {
  if (raw === null || raw === undefined) {
    return { status: 'unknown', windows: [] };
  }
  const q = record(raw);
  const checkedAt = str(q.checkedAt);
  const unavailable = record(q.unavailable);
  const reason = str(unavailable.reason);
  const windows = (Array.isArray(q.windows) ? q.windows : []).flatMap(w => {
    const parsed = parseUsageWindow(w);
    return parsed ? [parsed] : [];
  });
  if (windows.length > 0) {
    return { status: 'available', ...(checkedAt ? { checkedAt } : {}), windows };
  }
  if (reason) {
    return { status: 'unsupported', reason, ...(checkedAt ? { checkedAt } : {}), windows: [] };
  }
  return { status: 'unknown', ...(checkedAt ? { checkedAt } : {}), windows: [] };
}

function parseProviderModel(providerId: string, raw: unknown, providerDescriptors: unknown[]): ProviderModelDescriptor | undefined {
  const m = record(raw);
  const slug = str(m.slug);
  if (!slug) return undefined;
  const caps = record(m.capabilities);
  const rawDescriptors = Array.isArray(caps.optionDescriptors) ? caps.optionDescriptors : providerDescriptors;
  let reasoningOption: ModelOptionDescriptor | undefined;
  const extraOptions: ModelOptionDescriptor[] = [];

  for (const rawDesc of rawDescriptors) {
    const parsed = parseOptionDescriptor(rawDesc);
    if (!parsed) continue;
    const isReasoning = parsed.type === 'select'
      && (parsed.role === 'reasoning' || REASONING_OPTION_ID_RE.test(parsed.id));
    if (isReasoning && !reasoningOption) {
      reasoningOption = parsed;
    } else {
      extraOptions.push(parsed);
    }
  }

  return {
    providerId,
    slug,
    name: str(m.name) ?? slug,
    ...(str(m.shortName) ? { shortName: str(m.shortName) } : {}),
    ...(m.isDefault === true ? { isDefault: true } : {}),
    ...(m.isLegacy === true ? { isLegacy: true } : {}),
    ...(reasoningOption ? { reasoningOption } : {}),
    extraOptions,
  };
}

/** Parses `server.getConfig` (or `subscribeServerConfig` snapshot) providers into UI/backend descriptors. */
export function parseServerProviders(rawProviders: unknown): ProviderDescriptor[] {
  if (!Array.isArray(rawProviders)) return [];
  return rawProviders.flatMap((raw): ProviderDescriptor[] => {
    const p = record(raw);
    const instanceId = str(p.instanceId);
    if (!instanceId) return [];
    const providerDescriptors = Array.isArray(p.optionDescriptors) ? p.optionDescriptors : [];
    const models = (Array.isArray(p.models) ? p.models : []).flatMap(m => {
      const parsed = parseProviderModel(instanceId, m, providerDescriptors);
      return parsed ? [parsed] : [];
    });
    const rawStatus = p.status;
    const status = rawStatus === 'ready' || rawStatus === 'warning' || rawStatus === 'error' || rawStatus === 'disabled'
      ? rawStatus : 'disabled';
    const supportedRuntimeModes = Array.isArray(p.supportedRuntimeModes)
      ? p.supportedRuntimeModes.filter((m): m is string => typeof m === 'string')
      : [];
    const skills = (Array.isArray(p.skills) ? p.skills : []).flatMap((rawSkill): ProviderSkillDescriptor[] => {
      const skill = record(rawSkill);
      const name = str(skill.name);
      if (!name) return [];
      return [{
        name,
        ...(str(skill.description) ? { description: str(skill.description) } : {}),
        ...(str(skill.path) ? { path: str(skill.path) } : {}),
        ...(str(skill.scope) ? { scope: str(skill.scope) } : {}),
        enabled: skill.enabled !== false,
        userInvocable: skill.userInvocable !== false,
      }];
    });
    const slashCommands = (Array.isArray(p.slashCommands) ? p.slashCommands : []).flatMap(
      (rawCommand): ProviderSlashCommandDescriptor[] => {
        const command = record(rawCommand);
        const name = str(command.name);
        if (!name) return [];
        const input = record(command.input);
        return [{
          name,
          ...(str(command.description) ? { description: str(command.description) } : {}),
          ...(str(input.hint) ? { hint: str(input.hint) } : {}),
        }];
      },
    );
    const workspaceSnapshots = (Array.isArray(p.workspaceSnapshots) ? p.workspaceSnapshots : []).flatMap(
      (rawSnapshot): ProviderWorkspaceSnapshot[] => {
        const snapshot = record(rawSnapshot);
        const cwd = str(snapshot.cwd);
        if (!cwd) return [];
        return [{
          cwd,
          ...(str(snapshot.checkedAt) ? { checkedAt: str(snapshot.checkedAt) } : {}),
          skillCount: Array.isArray(snapshot.skills) ? snapshot.skills.length : 0,
          slashCommandCount: Array.isArray(snapshot.slashCommands) ? snapshot.slashCommands.length : 0,
        }];
      },
    );

    return [{
      instanceId,
      driver: str(p.driver) ?? instanceId,
      displayName: str(p.displayName) ?? instanceId,
      enabled: p.enabled === true,
      installed: p.installed === true,
      status,
      reportsContextWindow: p.reportsContextWindow === true,
      supportedRuntimeModes,
      showInteractionModeToggle: p.showInteractionModeToggle === true,
      models,
      skills,
      slashCommands,
      workspaceSnapshots,
      toolsExposed: false,
      mcpExposed: false,
      quota: parseProviderQuota(p.usageLimits),
    }];
  });
}

function parseThreadSelection(rawSel: unknown): { providerInstanceId?: string; model?: string } {
  const sel = record(rawSel);
  return {
    ...(str(sel.instanceId) ? { providerInstanceId: str(sel.instanceId) } : {}),
    ...(str(sel.model) ? { model: str(sel.model) } : {}),
  };
}

/** Normalizes an Orchestrator v2 shell/projection thread record into `CliThread`. */
export function parseV2Thread(raw: unknown): CliThread | undefined {
  const t = record(raw);
  const threadId = str(t.id) ?? str(t.threadId);
  if (!threadId) return undefined;
  const sel = parseThreadSelection(t.modelSelection);
  const pendingReq = record(t.pendingRuntimeRequest);
  const pendingStatus = str(pendingReq.status);
  const pendingRequestId = pendingStatus === undefined || pendingStatus === 'pending' ? str(pendingReq.id) : undefined;
  const closedRequestId = pendingStatus === 'resolved' || pendingStatus === 'cancelled' ? str(pendingReq.id) : undefined;
  const settledAt = t.settledOverride === 'active' ? undefined : str(t.settledAt);
  const settled = Boolean(settledAt) || t.settledOverride === 'settled';
  const pinned = Boolean(t.pinnedAt);
  const snoozedUntil = t.snoozedUntil === null
    ? undefined
    : str(t.snoozedUntil) ?? str(t.snoozedAt);
  const snoozed = Boolean(snoozedUntil && Date.parse(snoozedUntil) > Date.now());
  const archived = Boolean(t.archivedAt);
  const status = str(t.status) ?? 'idle';
  const latestRunId = str(t.latestRunId);
  const completed = str(t.latestRunCompletedAt);
  const completedAt = Date.parse(completed ?? '');
  const canMarkUnread = Number.isFinite(completedAt) && status !== 'cancelled' && status !== 'interrupted';
  const tags = Array.isArray(t.tags)
    ? t.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 20)
    : [];

  return {
    threadId,
    title: str(t.title) ?? '未命名会话',
    status,
    ...(str(t.projectId) ? { projectId: str(t.projectId) } : {}),
    ...(str(t.providerInstanceId) ?? sel.providerInstanceId
      ? { providerInstanceId: str(t.providerInstanceId) ?? sel.providerInstanceId }
      : {}),
    ...(sel.model ?? str(t.model) ? { model: sel.model ?? str(t.model) } : {}),
    ...(str(t.runtimeMode) ? { runtimeMode: str(t.runtimeMode) } : {}),
    ...(str(t.interactionMode) ? { interactionMode: str(t.interactionMode) } : {}),
    ...(str(t.link) ? { link: str(t.link) } : {}),
    ...(latestRunId ? { latestRunId } : {}),
    ...(canMarkUnread ? {
      latestRunCompletedAt: completed,
      unread: completedAt > Date.parse(str(t.lastVisitedAt) ?? ''),
    } : {}),
    settled,
    ...(settledAt ? { settledAt } : {}),
    pinned,
    snoozed,
    snoozedUntil: snoozed ? snoozedUntil : undefined,
    archived,
    ...(tags.length > 0 ? { tags } : {}),
    ...(pendingRequestId ? { pendingRequestCount: 1, pendingRequestId }
      : t.pendingRuntimeRequest === null ? { pendingRequestId: null } : {}),
    ...(closedRequestId ? { closedRequestId } : {}),
    ...(str(t.createdAt) ? { createdAt: str(t.createdAt) } : {}),
    ...(str(t.updatedAt) ? { updatedAt: str(t.updatedAt) } : {}),
  };
}

function parseOlderSettledCounts(raw: unknown): OlderSettledCount[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(entry => {
    const row = record(entry);
    const projectId = str(row.projectId);
    const count = num(row.count);
    if (!projectId || count === undefined) return [];
    return [{ projectId, count: Math.max(0, Math.floor(count)) }];
  });
}

export function parseOlderSettledInfo(raw: unknown): OlderSettledInfo | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const row = record(raw);
  const before = str(row.before);
  const asOfSequence = num(row.asOfSequence);
  if (!before || asOfSequence === undefined) return undefined;
  return { before, asOfSequence, counts: parseOlderSettledCounts(row.counts) };
}

export function parseOlderSettledPage(raw: unknown, projectId?: string): OlderSettledPage {
  const obj = record(raw);
  const threads = (Array.isArray(obj.threads) ? obj.threads : []).flatMap(rawThread => {
    if (record(rawThread).deletedAt) return [];
    const parsed = parseV2Thread(rawThread);
    if (!parsed) return [];
    if (projectId && parsed.projectId && parsed.projectId !== projectId) return [];
    return [parsed];
  });
  return {
    snapshotSequence: num(obj.snapshotSequence) ?? 0,
    threads,
    counts: parseOlderSettledCounts(obj.counts),
  };
}

export function parseShellSnapshot(raw: unknown): {
  resumable: boolean;
  snapshotSequence: number;
  projects: Array<{ id: string; title: string; workspaceRoot: string }>;
  threads: CliThread[];
  olderSettled?: OlderSettledInfo;
} {
  const obj = record(raw);
  if (obj.resumable === true) {
    return { resumable: true, snapshotSequence: 0, projects: [], threads: [] };
  }
  const snapshotSequence = num(obj.snapshotSequence) ?? 0;
  const projects = (Array.isArray(obj.projects) ? obj.projects : []).flatMap(rawProj => {
    const p = record(rawProj);
    const id = str(p.id);
    const workspaceRoot = str(p.workspaceRoot);
    if (!id || !workspaceRoot || p.deletedAt || p.archivedAt) return [];
    return [{ id, title: str(p.title) ?? id, workspaceRoot }];
  });
  const threads = (Array.isArray(obj.threads) ? obj.threads : []).flatMap(rawThread => {
    if (record(rawThread).deletedAt) return [];
    const parsed = parseV2Thread(rawThread);
    return parsed ? [parsed] : [];
  });
  const olderSettled = parseOlderSettledInfo(obj.olderSettled);
  return { resumable: false, snapshotSequence, projects, threads, ...(olderSettled ? { olderSettled } : {}) };
}

function buildContextSnapshot(
  raw: Record<string, unknown>,
  source: 'providerTurn' | 'providerThread' | 'contextTransfer',
): ContextUsageSnapshot | undefined {
  const usedTokens = tokenCount(raw.usedTokens);
  if (usedTokens === undefined) return undefined;
  const maxTokens = tokenCount(raw.maxTokens);
  const inputTokens = tokenCount(raw.inputTokens);
  const outputTokens = tokenCount(raw.outputTokens);
  const cachedInputTokens = tokenCount(raw.cachedInputTokens, inputTokens);
  const reasoningOutputTokens = tokenCount(raw.reasoningOutputTokens, outputTokens);
  const percent = maxTokens !== undefined && maxTokens > 0
    ? Math.max(0, Math.min(100, (usedTokens / maxTokens) * 100))
    : undefined;
  return {
    status: 'available',
    usedTokens,
    ...(maxTokens !== undefined ? { maxTokens } : {}),
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(reasoningOutputTokens !== undefined ? { reasoningOutputTokens } : {}),
    ...(percent !== undefined ? { percent } : {}),
    source,
    ...(str(raw.updatedAt) ? { updatedAt: str(raw.updatedAt) } : {}),
  };
}

const TURN_USAGE_FIELDS = [
  'inputTokens',
  'cachedInputTokens',
  'outputTokens',
  'reasoningTokens',
  'cacheCreationTokens',
] as const;

function parseUsageStatus(raw: unknown): string | undefined {
  if (raw == null) return undefined;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return 'unknown';
}

function parseTurnTokenUsage(raw: unknown): TokenUsageBreakdown['latestTurn'] {
  const rec = record(raw);
  if (rec.localCommand === true || (rec.usageScope !== undefined && rec.usageScope !== 'main_agent')) {
    return undefined;
  }
  const inputTokens = tokenCount(rec.inputTokens);
  const outputTokens = tokenCount(rec.outputTokens);
  const cachedInputTokens = tokenCount(rec.cachedInputTokens, inputTokens);
  const cacheCreationTokens = tokenCount(rec.cacheCreationTokens, inputTokens);
  const reasoningTokens = tokenCount(rec.reasoningTokens, outputTokens);
  // Reads and writes are disjoint parts of input. An inconsistent pair cannot yield a reliable hit rate.
  const validCache = inputTokens === undefined || (cachedInputTokens ?? 0) + (cacheCreationTokens ?? 0) <= inputTokens;
  const parsed: NonNullable<TokenUsageBreakdown['latestTurn']> = {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(validCache && cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
    ...(validCache && cacheCreationTokens !== undefined ? { cacheCreationTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
  };
  const usageStatus = parseUsageStatus(rec.usageStatus);
  const hasNumber = TURN_USAGE_FIELDS.some(key => parsed[key] !== undefined);
  if (!hasNumber && (usageStatus === undefined || usageStatus === 'complete' || usageStatus === 'unknown')) {
    return undefined;
  }
  if (usageStatus !== undefined) parsed.usageStatus = usageStatus;
  if (Array.isArray(rec.models)) {
    const models = rec.models.filter((m): m is string => typeof m === 'string' && m.length > 0);
    if (models.length > 0) parsed.models = models;
  }
  return parsed;
}

function sumSessionTurnUsage(turns: unknown[], providerThreadId: string | undefined): TokenUsageBreakdown['session'] {
  const totals: TokenUsageTotals = {};
  const seenIds = new Set<string>();
  let count = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = record(turns[i]);
    if (str(turn.providerThreadId) !== providerThreadId) continue;
    const id = str(turn.id);
    if (id) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
    }
    const entry = parseTurnTokenUsage(turn.turnTokenUsage);
    if (!entry) continue;
    // Explicitly complete v2 reports require both counters. Legacy reports can omit the status.
    if (entry.usageStatus !== undefined
      && (entry.usageStatus !== 'complete' || entry.inputTokens === undefined || entry.outputTokens === undefined)) continue;
    for (const key of TURN_USAGE_FIELDS) {
      // Once a counter is unknown in any included turn it stays unknown for the whole session.
      const previous = count === 0 ? 0 : totals[key];
      const value = entry[key];
      if (previous === undefined || value === undefined || !Number.isSafeInteger(previous + value)) {
        delete totals[key];
      } else {
        totals[key] = previous + value;
      }
    }
    count++;
  }
  if (count === 0) return undefined;
  return { ...totals, turns: count };
}

function usageTime(usage: unknown): number {
  const timestamp = Date.parse(str(record(usage).updatedAt) ?? '');
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function findLatestTurnSnapshot(turns: unknown[], filterPtId?: string): ContextUsageSnapshot | undefined {
  let latestEntry: { snap: ContextUsageSnapshot; turn: Record<string, unknown> } | undefined;
  let latestUpdatedMs = -Infinity;
  for (const rawTurn of turns) {
    const turn = record(rawTurn);
    if (filterPtId && str(turn.providerThreadId) !== filterPtId) continue;
    if (!turn.tokenUsage) continue;
    const snap = buildContextSnapshot(record(turn.tokenUsage), 'providerTurn');
    if (!snap) continue;
    const orderKey = usageTime(snap);
    if (orderKey >= latestUpdatedMs) {
      latestUpdatedMs = orderKey;
      latestEntry = { snap, turn };
    }
  }
  if (!latestEntry) return undefined;
  const { snap, turn } = latestEntry;
  const latestTurn = parseTurnTokenUsage(turn.turnTokenUsage);
  const session = sumSessionTurnUsage(turns, str(turn.providerThreadId));
  if (!latestTurn && !session) return snap;
  return {
    ...snap,
    usageBreakdown: {
      ...(latestTurn ? { latestTurn } : {}),
      ...(session ? { session } : {}),
    },
  };
}

function upsertProviderTurn(rawTurns: unknown, payload: Record<string, unknown>): unknown[] {
  const turns: unknown[] = Array.isArray(rawTurns) ? rawTurns.slice() : [];
  const id = str(payload.id);
  const providerThreadId = str(payload.providerThreadId);
  let index = turns.length;
  // Session aggregation also uses the last occurrence of a turn within its provider thread.
  for (let i = turns.length - 1; id && i >= 0; i--) {
    const turn = record(turns[i]);
    if (str(turn.id) === id && str(turn.providerThreadId) === providerThreadId) {
      index = i;
      break;
    }
  }
  const previous = record(turns[index]);
  const previousUsage = record(previous.tokenUsage);
  const incomingUsage = record(payload.tokenUsage);
  const keepWindow = tokenCount(previousUsage.usedTokens) !== undefined
    && (tokenCount(incomingUsage.usedTokens) === undefined || usageTime(previousUsage) > usageTime(incomingUsage));
  turns[index] = {
    ...previous,
    ...payload,
    ...(keepWindow ? { tokenUsage: previous.tokenUsage } : {}),
    ...(payload.turnTokenUsage == null && previous.turnTokenUsage != null ? { turnTokenUsage: previous.turnTokenUsage } : {}),
  };
  return turns;
}

function findProviderThreadSnapshot(
  providerThreads: unknown[],
  activePtId?: string,
): ContextUsageSnapshot | undefined {
  for (let i = providerThreads.length - 1; i >= 0; i--) {
    const pt = record(providerThreads[i]);
    if (activePtId && str(pt.id) !== activePtId) continue;
    if (pt.contextUsage) {
      const snap = buildContextSnapshot(record(pt.contextUsage), 'providerThread');
      if (snap) return snap;
    }
  }
  return undefined;
}

function findMatchingContextTransferSnapshot(
  transfers: unknown[],
  thread: Record<string, unknown>,
): ContextUsageSnapshot | undefined {
  const forkedFrom = record(thread.forkedFrom);
  const threadId = str(thread.id);
  const modelSelection = record(thread.modelSelection);
  const providerInstanceId = str(modelSelection.instanceId);
  if (forkedFrom.type !== 'run' || !threadId || !str(forkedFrom.threadId) || !str(forkedFrom.runId) || !providerInstanceId) {
    return undefined;
  }
  for (let i = transfers.length - 1; i >= 0; i--) {
    const transfer = record(transfers[i]);
    const resolution = record(transfer.resolution);
    if (
      transfer.type !== 'fork'
      || str(transfer.targetThreadId) !== threadId
      || str(transfer.sourceThreadId) !== str(forkedFrom.threadId)
      || str(record(transfer.sourcePoint).runId) !== str(forkedFrom.runId)
      || str(transfer.sourceProviderInstanceId) !== providerInstanceId
      || (transfer.status !== 'pending' && resolution.strategy !== 'native_fork')
      || !transfer.sourceTokenUsage
    ) continue;
    const snap = buildContextSnapshot(record(transfer.sourceTokenUsage), 'contextTransfer');
    if (snap) return snap;
  }
  return undefined;
}

function rows(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function rolledBackRunIds(projection: Record<string, unknown>): Set<string> {
  const ids = new Set<string>();
  for (const rawRun of rows(projection.runs)) {
    const run = record(rawRun);
    const id = str(run.id);
    if (id && run.status === 'rolled_back') ids.add(id);
  }
  return ids;
}

/** Audit rows survive a rewind. Only remove data with a known owner in the undone run. */
function visibleRunData(projection: Record<string, unknown>) {
  const hiddenRuns = rolledBackRunIds(projection);
  const nodes = rows(projection.nodes);
  const turns = rows(projection.providerTurns);
  const providers = rows(projection.providerThreads);
  const requests = rows(projection.runtimeRequests);
  if (!hiddenRuns.size && !nodes.some(node => record(node).status === 'rolled_back')) {
    return { hiddenRuns, turns, providers, requests, hasRollback: false };
  }

  const hiddenAttempts = new Set<string>();
  const hiddenNodes = new Set<string>();
  const hiddenTurns = new Set<string>();
  const affectedProviders = new Set<string>();
  const runs = rawRuns(projection);
  for (const run of runs) {
    if (run.status !== 'rolled_back') continue;
    const attempt = str(run.activeAttemptId);
    const root = str(run.rootNodeId);
    const providerId = str(run.providerThreadId);
    if (attempt) hiddenAttempts.add(attempt);
    if (root) hiddenNodes.add(root);
    if (providerId) affectedProviders.add(providerId);
  }
  for (const raw of rows(projection.attempts)) {
    const attempt = record(raw);
    const id = str(attempt.id);
    if (id && hiddenRuns.has(str(attempt.runId) ?? '')) hiddenAttempts.add(id);
  }
  for (const raw of nodes) {
    const node = record(raw);
    const id = str(node.id);
    if (id && (node.status === 'rolled_back' || hiddenRuns.has(str(node.runId) ?? '')
      || hiddenNodes.has(str(node.rootNodeId) ?? ''))) hiddenNodes.add(id);
  }

  const hidden = (row: Record<string, unknown>) =>
    hiddenRuns.has(str(row.runId) ?? '')
    || hiddenAttempts.has(str(row.runAttemptId) ?? '')
    || hiddenNodes.has(str(row.nodeId) ?? '');
  const keptTurns = turns.filter(raw => {
    const turn = record(raw);
    if (!hidden(turn)) return true;
    const id = str(turn.id);
    const providerId = str(turn.providerThreadId);
    if (id) hiddenTurns.add(id);
    if (providerId) affectedProviders.add(providerId);
    return false;
  });
  // Native turn IDs can collide across providers. A shared ID alone cannot identify an undone request.
  for (const raw of keptTurns) hiddenTurns.delete(str(record(raw).id) ?? '');
  // Checkpoint rollback resets lastRunOrdinal and may copy the old window. Trust
  // the provider fallback again once a subsequent run owns the reading.
  const keptProviders = providers.filter(raw => {
    const provider = record(raw);
    if (hidden(provider) || hiddenNodes.has(str(provider.ownerNodeId) ?? '')) return false;
    const id = str(provider.id);
    if (!id || !affectedProviders.has(id)) return true;
    const ordinal = num(provider.lastRunOrdinal);
    if (ordinal === undefined) return false;
    return runs.some(run => run.ordinal === ordinal && run.providerThreadId === id && run.status !== 'rolled_back')
      && !runs.some(run => run.providerThreadId === id && run.status === 'rolled_back' && (num(run.ordinal) ?? 0) >= ordinal);
  });
  const hiddenRequests = new Set<string>();
  if (requests.length) {
    const items = mergeVisibleTurnItems(projection, str(record(projection.thread).id) ?? '', rows(projection.turnItems));
    for (const raw of items) {
      const item = record(raw);
      const id = str(item.requestId);
      if (id && hidden(item)) hiddenRequests.add(id);
    }
  }
  const keptRequests = requests.filter(raw => {
    const request = record(raw);
    return !hidden(request) && !hiddenRequests.has(str(request.id) ?? '')
      && !hiddenTurns.has(str(request.providerTurnId) ?? '');
  });
  return { hiddenRuns, turns: keptTurns, providers: keptProviders, requests: keptRequests, hasRollback: true };
}

export function extractContextUsage(projectionRaw: unknown): ContextUsageSnapshot {
  const projection = record(projectionRaw);
  return contextUsageForRuns(projection, visibleRunData(projection));
}

/** Prefer the active provider's own readings before falling back to a previous provider turn. */
function contextUsageForRuns(
  proj: Record<string, unknown>,
  { turns, providers, hiddenRuns }: ReturnType<typeof visibleRunData>,
): ContextUsageSnapshot {
  const thread = record(proj.thread);
  const activePtId = str(thread.activeProviderThreadId);
  // Older snapshots omit providerThreadId on every turn. Mixed histories require an exact match.
  const scopedId = activePtId && turns.some(turn => str(record(turn).providerThreadId)) ? activePtId : undefined;
  const latestTurn = findLatestTurnSnapshot(turns, scopedId);
  if (latestTurn) return latestTurn;

  const providerThread = findProviderThreadSnapshot(providers, activePtId);
  if (activePtId && providerThread) return providerThread;
  const transfers = Array.isArray(proj.contextTransfers) ? proj.contextTransfers : [];
  const transfer = findMatchingContextTransferSnapshot(transfers, thread);
  if (transfer) return transfer;
  if (providerThread) return providerThread;

  const items = Array.isArray(proj.turnItems) ? proj.turnItems : [];
  const compaction = findLatestCompactionSnapshot(items, activePtId, hiddenRuns);
  if (compaction) return compaction;
  if (Array.isArray(proj.visibleTurnItems) && proj.visibleTurnItems.length > 0) {
    const mergedItems = mergeVisibleTurnItems(proj, str(thread.id) ?? '', items);
    const visibleCompaction = findLatestCompactionSnapshot(
      mergedItems,
      activePtId,
      hiddenRuns,
    );
    if (visibleCompaction) return visibleCompaction;
  }

  const fallback = scopedId ? findLatestTurnSnapshot(turns) : undefined;
  return fallback ?? { status: 'unknown' };
}

function findLatestCompactionSnapshot(
  items: unknown[],
  activePtId?: string,
  rolledBackIds?: ReadonlySet<string>,
): ContextUsageSnapshot | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = record(items[i]);
    if (item.type !== 'compaction') continue;
    if (activePtId && str(item.providerThreadId) && str(item.providerThreadId) !== activePtId) continue;
    const runId = str(item.runId);
    if (runId && rolledBackIds?.has(runId)) continue;
    const afterTokens = tokenCount(item.afterTokenCount);
    if (afterTokens !== undefined) {
      return { status: 'available', usedTokens: afterTokens, source: 'compaction' };
    }
  }
  return undefined;
}

function parseV2Message(raw: unknown): Message | undefined {
  const m = record(raw);
  const id = str(m.id);
  if (!id || (m.role !== 'user' && m.role !== 'assistant') || typeof m.text !== 'string') return undefined;
  return {
    id,
    role: m.role,
    text: m.text,
    streaming: m.streaming === true,
  };
}

const ACTIVE_RUN_STATUSES = new Set(['preparing', 'queued', 'starting', 'running', 'waiting']);
const INTERRUPTIBLE_RUN_STATUSES = new Set(['preparing', 'starting', 'running']);
const ACTIVE_ITEM_STATUSES = new Set(['running', 'in_progress', 'streaming', 'pending', 'starting', 'preparing']);
const TERMINAL_ITEM_STATUSES = new Set(['completed', 'done', 'interrupted', 'failed', 'cancelled']);

function parseAssistantTurnItemMessage(
  raw: unknown,
  runStatuses?: ReadonlyMap<string, string>,
  hasAnyActiveRun?: boolean,
): Message | undefined {
  const item = record(raw);
  if (item.type !== 'assistant_message') return undefined;
  if (item.textOmitted === true) return undefined;
  const id = str(item.messageId) ?? str(item.id);
  if (!id || typeof item.text !== 'string') return undefined;

  let streaming: boolean;
  if (typeof item.streaming === 'boolean') {
    streaming = item.streaming;
  } else {
    const itemStatus = str(item.status)?.toLowerCase();
    const runId = str(item.runId);
    const runStatus = runId ? runStatuses?.get(runId) : undefined;
    if (itemStatus && TERMINAL_ITEM_STATUSES.has(itemStatus)) {
      streaming = false;
    } else if (itemStatus && ACTIVE_ITEM_STATUSES.has(itemStatus)) {
      streaming = true;
    } else if (runStatus !== undefined) {
      streaming = ACTIVE_RUN_STATUSES.has(runStatus);
    } else {
      streaming = hasAnyActiveRun ?? true;
    }
  }

  return {
    id,
    role: 'assistant',
    text: item.text,
    streaming,
  };
}

function mergeAssistantTurnItemMessage(messages: readonly Message[], streamMsg: Message): Message[] {
  const existing = messages.find(m => m.id === streamMsg.id);
  if (existing && !existing.streaming) {
    return [...messages];
  }
  return upsertById(messages, streamMsg);
}

const MAX_TURN_ITEM_BODY_CHARS = 4000;

function serializeTurnItemValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() ? value : undefined;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return undefined;
  try {
    const text = JSON.stringify(value);
    return text && text !== '{}' && text !== '[]' ? text : undefined;
  } catch {
    return undefined;
  }
}

function capTurnItemBody(text?: string): string | undefined {
  if (text === undefined) return undefined;
  return text.length > MAX_TURN_ITEM_BODY_CHARS
    ? `${text.slice(0, MAX_TURN_ITEM_BODY_CHARS)}\n…（已截断）`
    : text;
}

function fileAction(operation: unknown): string {
  return operation === 'delete' ? '删除' : operation === 'add' ? '新增' : '修改';
}

function fileChangeSummary(item: Record<string, unknown>, fileName: string): string {
  const changes = rows(item.changes);
  let description = fileName;
  if (changes.length) {
    const paths = changes.map(raw => {
      const { oldPath, operation, path } = record(raw);
      const from = str(oldPath);
      const to = str(path) ?? fileName;
      return from ? `${from} → ${to}` : `${fileAction(operation)} ${to}`;
    });
    // Codex can supply one diff for a whole list of changed paths.
    if (changes.length > 1) {
      paths.unshift(`共 ${changes.length} 个文件，差异可能只含首个文件。请在 T3 Code 核对全部改动。`);
    }
    description = capTurnItemBody(paths.join('\n'))!;
  }
  const additions = num(item.additions);
  const deletions = num(item.deletions);
  return [
    description,
    additions !== undefined ? `+${additions}` : undefined,
    deletions !== undefined ? `-${deletions}` : undefined,
  ].filter(Boolean).join(' · ');
}

function parseTurnItem(raw: unknown): TurnItemSummary | undefined {
  const item = record(raw);
  const id = str(item.id);
  const type = str(item.type);
  if (!id || !type) return undefined;
  const fileName = type === 'file_change' ? str(item.fileName) : undefined;
  const fileChangeDetail = fileName ? fileChangeSummary(item, fileName) : undefined;
  const failure = record(item.failure);
  const diagnosticDetail = type === 'error'
    ? (str(failure.message) ?? str(item.message))
    : type === 'system_notice'
      ? str(item.message)
      : undefined;
  const title = fileName ?? str(item.title) ?? str(item.toolName) ?? str(item.description)
    ?? (type === 'approval_request' ? str(item.prompt) : undefined);
  const detail = fileChangeDetail ?? diagnosticDetail
    ?? str(item.command) ?? serializeTurnItemValue(item.input) ?? str(item.description)
    ?? (type === 'approval_request' ? (str(item.reason) ?? str(item.prompt)) : undefined);
  const rawBody = serializeTurnItemValue(item.output) ?? serializeTurnItemValue(item.text)
    ?? (type === 'file_change' ? serializeTurnItemValue(item.diffStr) : undefined)
    ?? (item.outputOmitted === true ? '（服务端已省略输出）' : undefined);
  const body = capTurnItemBody(rawBody);
  const nativeRef = record(item.nativeItemRef);
  const driver = str(nativeRef.driver);
  const nativeId = str(nativeRef.nativeId);
  return {
    id,
    type,
    ...(fileName && str(item.updatedAt) ? { updatedAt: str(item.updatedAt) } : {}),
    ...(str(item.runId) ? { runId: str(item.runId) } : {}),
    ...(str(item.nodeId) ? { nodeId: str(item.nodeId) } : {}),
    ...(str(item.providerThreadId) ? { providerThreadId: str(item.providerThreadId) } : {}),
    ...(str(item.providerTurnId) ? { providerTurnId: str(item.providerTurnId) } : {}),
    ...(nativeRef.strength === 'strong' && driver && nativeId ? { nativeItemRef: { driver, nativeId } } : {}),
    ...(typeof item.ordinal === 'number' && Number.isFinite(item.ordinal) ? { ordinal: item.ordinal } : {}),
    ...(title ? { title } : {}),
    ...(str(item.status) ? { status: str(item.status) } : {}),
    ...(detail ? { detail } : {}),
    ...(body ? { body } : {}),
    ...(str(item.requestId) ? { requestId: str(item.requestId) } : {}),
  };
}

export function parseApprovalDiff(result: unknown, threadId: string, file: TurnItemSummary): string | undefined {
  const { diffStr, oldStr, newStr, ...summary } = record(record(result).item);
  if (summary.threadId !== threadId || summary.type !== 'file_change' || summary.fileName !== file.title) return;
  // getTurnItem reads the current item. Match the original projected metadata,
  // including the version, provider and run, before exposing any file content.
  if (JSON.stringify(parseTurnItem(summary)) !== JSON.stringify(file)) return;
  const sections: string[] = [];
  if (typeof oldStr === 'string') sections.push(`修改前\n${oldStr}`);
  if (typeof newStr === 'string') sections.push(`修改后\n${newStr}`);
  const body = typeof diffStr === 'string' && diffStr.trim() ? diffStr : sections.join('\n\n');
  return body ? capTurnItemBody(redactSensitiveText(body)) : undefined;
}

function parseRuntimeRequest(raw: unknown, threadId: string): RuntimeRequestItem | undefined {
  const req = record(raw);
  const id = str(req.id);
  const kind = str(req.kind) ?? 'command';
  const status = str(req.status);
  if (!id || !status) return undefined;
  const cap = record(req.responseCapability);
  const detail = record(req.detail);
  const detailText = str(detail.description) ?? str(detail.prompt);
  const input = record(detail.input);
  const params = record(detail.params);
  const commandCandidates = [
    detail.command,
    req.command,
    input.command,
    input.cmd,
    params.command,
    params.cmd,
  ];
  const command = commandCandidates.map(str).find(Boolean)
    ?? (Object.keys(input).length > 0 ? summarizeRuntimeValue(input) : undefined);
  const toolName = str(detail.toolName) ?? str(detail.tool) ?? str(req.toolName)
    ?? str(detail.name) ?? str(req.title) ?? kind;
  const cwd = str(detail.cwd) ?? str(detail.workingDirectory) ?? str(detail.workspaceRoot)
    ?? str(input.cwd) ?? str(params.cwd);
  const operation = inferRuntimeOperation(kind, toolName, command);
  const risk = inferRuntimeRisk(operation, kind);
  const supportsFeedback = cap.type === 'live' && cap.supportsFeedback === true;
  return {
    id,
    threadId,
    ...(str(req.runId) ? { runId: str(req.runId) } : {}),
    ...(str(req.nodeId) ? { nodeId: str(req.nodeId) } : {}),
    ...(str(req.providerTurnId) ? { providerTurnId: str(req.providerTurnId) } : {}),
    kind,
    status,
    ...(str(req.title) ?? str(detail.title) ? { title: str(req.title) ?? str(detail.title) } : {}),
    ...(toolName ? { toolName } : {}),
    ...(command ? { command } : {}),
    ...(detailText ? { detail: detailText } : {}),
    ...(cwd ? { cwd } : {}),
    operation,
    risk,
    ...(str(detail.turnItemId) ?? str(req.turnItemId)
      ? { turnItemId: str(detail.turnItemId) ?? str(req.turnItemId) }
      : {}),
    supportsFeedback,
    ...(str(req.decision) ? { decision: str(req.decision) } : {}),
    ...(str(req.createdAt) ? { createdAt: str(req.createdAt) } : {}),
  };
}

function projectRuntimeRequests(
  rawProjection: Record<string, unknown>,
  run: Pick<ThreadDetail, 'thread' | 'activeRunId' | 'latestRunId'>,
  turnItems: TurnItemSummary[],
  visible: ReturnType<typeof visibleRunData>,
) {
  const { thread } = run;
  const runtimeRequests: RuntimeRequestItem[] = [];
  if (!Array.isArray(rawProjection.runtimeRequests)) {
    // Legacy snapshots only have a summary. Drop it from the accumulator too,
    // otherwise the next metadata patch can resurrect a withdrawn request.
    const rawThread = record(rawProjection.thread);
    const owner = str(record(rawThread.pendingRuntimeRequest).runId) ?? run.activeRunId;
    // A waiting run can own the summary without being interruptible. A later
    // queued run that was rolled back must not consume that approval.
    const withdrawn = owner
      ? visible.hiddenRuns.has(owner)
      : visible.hiddenRuns.has(run.latestRunId ?? '') && !rows(rawProjection.runs).some(row => record(row).status === 'waiting');
    if (!thread.pendingRequestId || !withdrawn) {
      return { rawProjection, thread, runtimeRequests };
    }
    const cleaned = { ...rawThread };
    delete cleaned.pendingRuntimeRequest;
    return {
      rawProjection: { ...rawProjection, thread: cleaned },
      thread: { ...thread, pendingRequestCount: undefined, pendingRequestId: undefined },
      runtimeRequests,
    };
  }

  let pending = 0;
  let pendingRequestId: string | undefined;
  for (const raw of visible.requests) {
    const request = record(raw);
    if (record(request.responseCapability).type === 'not_resumable') continue;
    if (request.kind === 'user_input') {
      if (request.status === 'pending') {
        pending++;
        pendingRequestId ??= str(request.id);
      }
      continue;
    }
    if (request.kind === 'auth_refresh' || request.kind === 'dynamic_tool_call') continue;
    const parsed = parseRuntimeRequest(request, thread.threadId);
    if (!parsed) continue;
    if (parsed.status === 'pending') {
      pending++;
      pendingRequestId ??= parsed.id;
    }
    const ref = record(request.nativeRequestRef);
    runtimeRequests.push(attachRuntimeContext(parsed, turnItems, ref.driver === 'codex' && ref.strength === 'strong'));
  }
  // Explicitly clear the previous badge when this detail is merged into the shell.
  return { rawProjection, thread: { ...thread, pendingRequestCount: pending || undefined, pendingRequestId }, runtimeRequests };
}

function summarizeRuntimeValue(value: Record<string, unknown>): string {
  const keys = Object.keys(value).slice(0, 8);
  if (keys.length === 0) return '';
  return keys.map(key => `${key}=${shortRuntimeValue(value[key])}`).join(' ');
}

function shortRuntimeValue(value: unknown): string {
  if (typeof value === 'string') return value.length > 240 ? value.slice(0, 240) + '…' : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return `[${value.length} items]`;
  if (value && typeof value === 'object') return '{…}';
  return '—';
}

function inferRuntimeOperation(
  kind: string,
  toolName: string,
  command?: string,
): RuntimeRequestItem['operation'] {
  const probe = `${kind} ${toolName} ${command ?? ''}`.toLocaleLowerCase();
  if (/(write|edit|patch|delete|remove|rename|move|create|mkdir|rmdir|change)/.test(probe)) return 'write';
  if (/(network|http|fetch|curl|wget|download|upload)/.test(probe)) return 'network';
  if (/(read|list|get|search|find|grep|glob|cat|head|tail|stat)/.test(probe)) return 'read';
  if (/(exec|command|shell|terminal|run|spawn)/.test(probe)) return 'execute';
  return 'other';
}

function inferRuntimeRisk(
  operation: RuntimeRequestItem['operation'],
  kind: string,
): RuntimeRequestItem['risk'] {
  if (operation === 'write' || /(delete|remove|force|full)/i.test(kind)) return 'high';
  if (operation === 'execute' || operation === 'network') return 'medium';
  return 'low';
}

function approvalTarget(
  request: RuntimeRequestItem,
  approval: TurnItemSummary | undefined,
  turnItems: TurnItemSummary[],
): TurnItemSummary | undefined {
  const fileChange = /^file[-_]change$/.test(request.kind);
  if (!fileChange && (request.kind !== 'command' || request.command)) return;
  const type = fileChange ? 'file_change' : 'command_execution';
  const runId = request.runId ?? approval?.runId;
  const providerTurnId = request.providerTurnId ?? approval?.providerTurnId;
  const nodeId = request.nodeId ?? approval?.nodeId;
  const targetId = request.turnItemId !== approval?.id ? request.turnItemId : undefined;
  const native = approval?.nativeItemRef;
  if (approval?.providerTurnId && approval.providerTurnId !== providerTurnId) return;
  let selected: TurnItemSummary | undefined;
  let unlinked: TurnItemSummary | undefined;
  let active = 0;
  let matches = 0;
  for (const item of turnItems) {
    if (item.type !== type) continue;
    if (targetId && item.id !== targetId) continue;
    if (item.requestId && item.requestId !== request.id) continue;
    if (runId && (native || item.runId) && item.runId !== runId) continue;
    if (approval?.providerThreadId && (native || item.providerThreadId) && item.providerThreadId !== approval.providerThreadId) continue;
    if (providerTurnId && (native || item.providerTurnId) && item.providerTurnId !== providerTurnId) continue;
    // Codex uses separate nodes. A strong identity must name exactly one tool.
    if (native) {
      if (item.nativeItemRef?.driver !== native.driver || item.nativeItemRef.nativeId !== native.nativeId) continue;
      if (selected) return;
      selected = item;
      continue;
    }
    if (targetId || item.requestId === request.id) return item;
    if (nodeId && item.nodeId && item.nodeId !== nodeId) continue;
    if (approval?.ordinal !== undefined && item.ordinal !== undefined && item.ordinal > approval.ordinal) continue;
    if ((providerTurnId && item.providerTurnId === providerTurnId) || (nodeId && item.nodeId === nodeId)) {
      matches++;
      if ((item.ordinal ?? 0) >= (selected?.ordinal ?? 0)) selected = item;
    } else if (!approval && item.status && ACTIVE_ITEM_STATUSES.has(item.status)) {
      active++;
      unlinked = item;
    }
  }
  if (fileChange && matches > 1) return;
  // Before an approval item arrives, some providers expose only one live tool.
  return selected ?? (active === 1 ? unlinked : undefined);
}

function attachRuntimeContext(
  request: RuntimeRequestItem,
  turnItems: TurnItemSummary[],
  codexRequest: boolean,
): RuntimeRequestItem {
  const approval = turnItems.find(item => item.type === 'approval_request'
    && (!request.runId || !item.runId || item.runId === request.runId)
    && (item.requestId === request.id || (!item.requestId && item.id === request.turnItemId)));
  // Codex may deliver the runtime request before its approval node. Its
  // nativeRequestRef can identify the approval itself instead of the tool.
  const target = codexRequest && !approval && !request.turnItemId
    ? undefined : approvalTarget(request, approval, turnItems);
  if (!approval && !target && !request.command) return request;
  const fileItem = target?.type === 'file_change' ? target : undefined;
  let command = request.command ?? target?.detail ?? target?.title;
  let cwd = request.cwd;
  if (!request.command && command) {
    const cwdMatch = command.match(/\r?\n(cwd\s+[^\r\n]+)$/i);
    if (cwdMatch) {
      const cwdValue = cwdMatch[1]
        .replace(/^cwd\s+/i, '')
        .replace(/\s+·\s+.*$/, '')
        .trim();
      command = command.slice(0, cwdMatch.index).trim();
      if (cwdValue) cwd = cwdValue;
    }
  }
  const toolName = request.toolName || approval?.title || fileItem?.title || request.kind;
  const rawTitle = approval?.title ?? request.title;
  let title = rawTitle && rawTitle !== command && !rawTitle.includes('\ncwd ')
    ? rawTitle
    : undefined;
  const detailCandidate = fileItem?.body ?? request.detail ?? approval?.detail ?? approval?.body;
  let detail = detailCandidate && detailCandidate !== command
    && !detailCandidate.startsWith(`${command ?? ''}\ncwd `)
    ? detailCandidate
    : undefined;
  // An extra prompt line may authorize a different directory. Match the
  // entire prompt and allow only the line counts from fileChangeSummary.
  if (fileItem?.title && title && command) {
    const action = ['add', 'delete', 'update'].find(verb => title === `${verb} ${fileItem.title}`);
    const summary = action && `${fileAction(action)} ${fileItem.title}`;
    if (summary && command.startsWith(summary) && /^(?: · \+\d+)?(?: · -\d+)?$/.test(command.slice(summary.length))) {
      if (detail === title) detail = undefined;
      title = command;
    }
  }
  const operation = command
    ? inferRuntimeOperation(request.kind, toolName, command)
    : request.operation;
  const turnItemId = target?.id ?? approval?.id;
  return {
    ...request,
    ...(title !== request.title ? { title } : {}),
    ...(command ? { command } : {}),
    ...(cwd ? { cwd } : {}),
    ...(detail !== request.detail ? { detail } : {}),
    ...(turnItemId ? { turnItemId } : {}),
    ...(fileItem?.updatedAt && !fileItem.body && request.status === 'pending' ? { filePreview: fileItem } : {}),
    ...(operation ? { operation } : {}),
    risk: command ? inferRuntimeRisk(operation, request.kind) : request.risk,
  };
}

/**
 * Bounded snapshots may omit local timeline rows from `turnItems` and keep them
 * only in `visibleTurnItems`. Restore those rows before parsing so approval
 * correlation and turn-item history survive reconnects.
 */
function mergeVisibleTurnItems(
  rawProjection: Record<string, unknown>,
  threadId: string,
  turnItems: unknown[],
): unknown[] {
  const visible = Array.isArray(rawProjection.visibleTurnItems) ? rawProjection.visibleTurnItems : [];
  const byId = new Map<string, unknown>();
  for (const item of turnItems) {
    const id = str(record(item).id);
    if (id) byId.set(id, item);
  }
  for (const row of visible) {
    const entry = record(row);
    if (entry.visibility !== 'local' && str(entry.sourceThreadId) !== threadId) continue;
    const item = record(entry.item);
    const id = str(item.id);
    if (!id || byId.has(id)) continue;
    byId.set(id, item);
  }
  return [...byId.values()];
}

type RawRun = Record<string, unknown>;

interface RunProjection {
  thread: CliThread;
  activeRunId?: string;
  latestRunId?: string;
  runIds: string[];
}

function rawRuns(rawProjection: Record<string, unknown>): RawRun[] {
  return (Array.isArray(rawProjection.runs) ? rawProjection.runs : []).map(run => record(run));
}

function runOrdinal(run: RawRun, index: number): number {
  return num(run.ordinal) ?? index + 1;
}

function isRunOutlivedBeforeStart(run: RawRun, runs: RawRun[], index: number): boolean {
  if (str(run.status) !== 'cancelled' || str(run.startedAt)) return false;
  const completed = str(run.completedAt);
  const cancelledAt = Date.parse(completed ?? '');
  if (!completed || !Number.isFinite(cancelledAt)) return false;
  const ordinal = runOrdinal(run, index);
  return runs.some((earlier, earlierIndex) => {
    if (earlierIndex === index || runOrdinal(earlier, earlierIndex) >= ordinal) return false;
    if (str(earlier.status) === 'queued') return false;
    const earlierCompleted = str(earlier.completedAt);
    if (earlierCompleted) {
      const earlierCompletedAt = Date.parse(earlierCompleted);
      if (Number.isFinite(earlierCompletedAt) && earlierCompletedAt < cancelledAt) return false;
    }
    return true;
  });
}

function latestUnheldRun(runs: RawRun[]): RawRun | undefined {
  let latest: { run: RawRun; ordinal: number } | undefined;
  runs.forEach((run, index) => {
    if (run.status === 'queued' && run.queueHeld === true) return;
    if (isRunOutlivedBeforeStart(run, runs, index)) return;
    const ordinal = runOrdinal(run, index);
    if (!latest || ordinal > latest.ordinal) latest = { run, ordinal };
  });
  return latest?.run;
}

function activeRun(runs: RawRun[]): RawRun | undefined {
  let active: { run: RawRun; ordinal: number } | undefined;
  runs.forEach((run, index) => {
    const status = str(run.status);
    if (!status || !INTERRUPTIBLE_RUN_STATUSES.has(status)) return;
    const ordinal = runOrdinal(run, index);
    if (!active || ordinal > active.ordinal) active = { run, ordinal };
  });
  return active?.run;
}

function applyRunProjection(
  baseThread: CliThread,
  rawThread: Record<string, unknown>,
  runs: RawRun[],
): RunProjection {
  const runIds = runs.flatMap(run => {
    const id = str(run.id);
    return id ? [id] : [];
  });
  if (runs.length === 0) {
    const latestRunId = str(rawThread.latestRunId) ?? baseThread.latestRunId;
    const activeRunId = str(rawThread.activeRunId);
    const thread: CliThread = { ...baseThread };
    if (latestRunId) thread.latestRunId = latestRunId;
    else delete thread.latestRunId;
    return {
      thread,
      ...(activeRunId ? { activeRunId } : {}),
      ...(latestRunId ? { latestRunId } : {}),
      runIds,
    };
  }

  const latest = latestUnheldRun(runs);
  const active = activeRun(runs);
  const latestRunId = str(latest?.id);
  const activeRunId = str(active?.id);
  const status = str(latest?.status) ?? 'idle';
  const completed = str(latest?.completedAt);
  const completedAt = Date.parse(completed ?? '');
  const visitedAt = Date.parse(str(rawThread.lastVisitedAt) ?? '');
  const canMarkUnread = Boolean(
    completed
    && Number.isFinite(completedAt)
    && status !== 'cancelled'
    && status !== 'interrupted',
  );
  const thread: CliThread = { ...baseThread, status };
  if (latestRunId) thread.latestRunId = latestRunId;
  else delete thread.latestRunId;
  if (canMarkUnread && completed) {
    thread.latestRunCompletedAt = completed;
    thread.unread = Number.isFinite(visitedAt) ? completedAt > visitedAt : false;
  } else {
    delete thread.latestRunCompletedAt;
    delete thread.unread;
  }
  return {
    thread,
    ...(activeRunId ? { activeRunId } : {}),
    ...(latestRunId ? { latestRunId } : {}),
    runIds,
  };
}

function hiddenMessageIdsForRolledBack(rawProjection: Record<string, unknown>): Set<string> {
  const hiddenRuns = rolledBackRunIds(rawProjection);
  const ids = new Set<string>();
  if (hiddenRuns.size === 0) return ids;
  const addItem = (rawItem: unknown) => {
    const item = record(rawItem);
    const runId = str(item.runId);
    if (!runId || !hiddenRuns.has(runId)) return;
    const messageId = str(item.messageId) ?? str(item.id);
    if (messageId) ids.add(messageId);
  };
  if (Array.isArray(rawProjection.turnItems)) {
    for (const item of rawProjection.turnItems) addItem(item);
  }
  if (Array.isArray(rawProjection.visibleTurnItems)) {
    for (const row of rawProjection.visibleTurnItems) addItem(record(row).item);
  }
  if (Array.isArray(rawProjection.messages)) {
    for (const rawMessage of rawProjection.messages) {
      const message = record(rawMessage);
      const runId = str(message.runId);
      const messageId = str(message.id);
      if (runId && hiddenRuns.has(runId) && messageId) ids.add(messageId);
    }
  }
  return ids;
}

function filterRawMessagesForRolledBack(
  rawProjection: Record<string, unknown>,
  rawMessages: unknown[],
): unknown[] {
  const hiddenRuns = rolledBackRunIds(rawProjection);
  if (hiddenRuns.size === 0) return rawMessages;
  const hiddenIds = hiddenMessageIdsForRolledBack(rawProjection);
  return rawMessages.filter(rawMessage => {
    const message = record(rawMessage);
    const runId = str(message.runId);
    const messageId = str(message.id);
    if (runId && hiddenRuns.has(runId)) return false;
    return !messageId || !hiddenIds.has(messageId);
  });
}

function filterRawTurnItemsForRolledBack(
  rawProjection: Record<string, unknown>,
  rawTurnItems: unknown[],
): unknown[] {
  const hiddenRuns = rolledBackRunIds(rawProjection);
  if (hiddenRuns.size === 0) return rawTurnItems;
  return rawTurnItems.filter(rawItem => {
    const runId = str(record(rawItem).runId);
    return !runId || !hiddenRuns.has(runId);
  });
}

/** Parses `/api/orchestration/threads/:id/bounded` or WS `subscribeThread` snapshot payload. */
export function parseThreadSnapshot(raw: unknown, fallbackThreadId?: string): {
  detail: ThreadDetail;
  rawProjection: Record<string, unknown>;
} {
  const outer = record(raw);
  const rawProjection = outer.projection ? record(outer.projection) : outer;
  const rawThread = record(rawProjection.thread);
  const baseThread = parseV2Thread(rawProjection.thread) ?? {
    threadId: fallbackThreadId ?? 'unknown',
    title: '未命名会话',
    status: 'idle',
  };
  const runs = rawRuns(rawProjection);
  const runProjection = applyRunProjection(baseThread, rawThread, runs);
  const thread = runProjection.thread;
  const rawMessages = Array.isArray(rawProjection.messages) ? rawProjection.messages : [];
  let messages = filterRawMessagesForRolledBack(rawProjection, rawMessages).flatMap(m => {
    const parsed = parseV2Message(m);
    return parsed ? [parsed] : [];
  });
  const runStatuses = new Map<string, string>();
  for (const run of runs) {
    const id = str(run.id);
    const status = str(run.status);
    if (id && status) runStatuses.set(id, status);
  }
  const activeRunId = runProjection.activeRunId;
  const snapshotHasActiveRun = Boolean(activeRunId || ACTIVE_RUN_STATUSES.has(thread.status));

  const items = rows(rawProjection.turnItems);
  const mergedItems = mergeVisibleTurnItems(rawProjection, thread.threadId, items);
  const rawTurnItems = filterRawTurnItemsForRolledBack(rawProjection, mergedItems);
  for (const rawTi of rawTurnItems) {
    const streamMsg = parseAssistantTurnItemMessage(rawTi, runStatuses, snapshotHasActiveRun);
    if (!streamMsg) continue;
    const existing = messages.find(m => m.id === streamMsg.id);
    if (!existing || (existing.streaming && streamMsg.text.length > existing.text.length)) {
      messages = upsertById(messages, streamMsg);
    }
  }
  const turnItems = rawTurnItems.flatMap(item => {
    const owner = str(record(item).threadId);
    if (owner && owner !== thread.threadId) return [];
    const parsed = parseTurnItem(item);
    return parsed ? [parsed] : [];
  });
  const visible = visibleRunData(rawProjection);
  const requests = projectRuntimeRequests(rawProjection, runProjection, turnItems, visible);
  const latestRunId = runProjection.latestRunId;

  return {
    rawProjection: requests.rawProjection,
    detail: {
      thread: requests.thread,
      runtimeRequests: requests.runtimeRequests,
      messages,
      turnItems,
      contextUsage: contextUsageForRuns(rawProjection, visible),
      ...(activeRunId ? { activeRunId } : {}),
      ...(latestRunId ? { latestRunId } : {}),
      runIds: runProjection.runIds,
      lastSequence: num(outer.snapshotSequence) ?? 0,
      synchronized: false,
    },
  };
}

function isQueuedProviderThreadPlaceholder(raw: Record<string, unknown>): boolean {
  return (
    raw.status === 'not_loaded'
    && raw.firstRunOrdinal === null
    && raw.nativeThreadRef === null
    && raw.providerSessionId === null
  );
}

function upsertById<T extends { id: string }>(list: readonly T[], item: T): T[] {
  const idx = list.findIndex(existing => existing.id === item.id);
  if (idx < 0) return [...list, item];
  const copy = [...list];
  copy[idx] = item;
  return copy;
}

function upsertRawEntity(
  list: unknown[],
  id: string,
  payload: Record<string, unknown>,
): Record<string, unknown>[] {
  const existing = list.map(row => record(row));
  const idx = existing.findIndex(row => str(row.id) === id);
  if (idx < 0) return [...existing, payload];
  const copy = [...existing];
  copy[idx] = { ...existing[idx], ...payload };
  return copy;
}

export interface ThreadStreamAccumulator {
  detail?: ThreadDetail;
  rawProjection: Record<string, unknown>;
  seenEventIds: Set<string>;
  /** A message or tool update advances lastSequence without renewing any approval. */
  requestSequences?: Map<string, number>;
}

export interface ApprovalClearance {
  through: number;
  /** Retain withdrawn identities so a later title update cannot reissue them. */
  closed?: Set<string>;
}

/** Apply an explicit shell clearance to both the detail and its replay source. */
export function reconcilePendingRequests(acc: ThreadStreamAccumulator, clear?: ApprovalClearance, shell?: CliThread): void {
  const { detail, rawProjection } = acc;
  if (!detail?.thread.pendingRequestCount) {
    acc.requestSequences = undefined;
    return;
  }
  const rawThread = record(rawProjection.thread);
  const legacy = !Array.isArray(rawProjection.runtimeRequests);
  const requests = legacy ? [rawThread.pendingRuntimeRequest] : rows(rawProjection.runtimeRequests);
  const sequences = new Map<string, number>();
  const retained = requests.filter(raw => {
    const request = record(raw);
    const id = str(request.id);
    if (!id || (!legacy && request.status !== 'pending')) return true;
    const sequence = acc.requestSequences?.get(id) ?? detail.lastSequence;
    if (clear && (sequence <= clear.through || clear.closed?.has(id))) {
      (clear.closed ??= new Set()).add(id);
      return false;
    }
    sequences.set(id, sequence);
    return true;
  });
  acc.requestSequences = sequences;
  if (retained.length === requests.length) return;
  const cleaned: Record<string, unknown> = legacy
    ? { ...rawProjection, thread: { ...rawThread, pendingRuntimeRequest: null } }
    : { ...rawProjection, runtimeRequests: retained };
  const thread = { ...detail.thread, pendingRequestCount: undefined, pendingRequestId: undefined };
  const next = projectRuntimeRequests(cleaned, { ...detail, thread }, detail.turnItems, visibleRunData(cleaned));
  let activeRunId = detail.activeRunId;
  // The shell status belongs to its latest run. Keep later metadata patches
  // from projecting that same run's obsolete waiting state back onto the tab.
  if (!next.thread.pendingRequestCount && next.thread.status === 'waiting' && shell
    && shell.latestRunId === detail.latestRunId && shell.status !== 'waiting') {
    next.thread.status = shell.status;
    const runs = rawRuns(cleaned);
    if (runs.length) {
      const updated = runs.map(run => run.id === detail.latestRunId ? { ...run, status: shell.status } : run);
      next.rawProjection.runs = updated;
      activeRunId = str(activeRun(updated)?.id);
    } else {
      next.rawProjection.thread = { ...record(cleaned.thread), status: shell.status };
    }
  }
  acc.rawProjection = next.rawProjection;
  acc.detail = { ...detail, activeRunId, thread: next.thread, runtimeRequests: next.runtimeRequests };
}

/**
 * Reduces a single `orchestration.subscribeThread` chunk item (`snapshot`, `event`, `unknown-event`, `synchronized`)
 * with sequence deduplication, gap detection, and forward-compatible cursor advancement.
 */
export function reduceThreadStreamItem(
  acc: ThreadStreamAccumulator,
  rawItem: unknown,
  fallbackThreadId: string,
): { acc: ThreadStreamAccumulator; detail?: ThreadDetail; resyncRequired: boolean } {
  const item = record(rawItem);
  const kind = str(item.kind);

  if (kind === 'snapshot') {
    const parsed = parseThreadSnapshot(item, fallbackThreadId);
    if (acc.detail && parsed.detail.lastSequence < acc.detail.lastSequence) {
      return { acc, resyncRequired: false };
    }
    acc.rawProjection = parsed.rawProjection;
    acc.detail = { ...parsed.detail, synchronized: false };
    acc.requestSequences = undefined;
    acc.seenEventIds.clear();
    return { acc, detail: acc.detail, resyncRequired: false };
  }

  if (kind === 'snapshot-required') {
    return { acc, resyncRequired: true };
  }

  if (!acc.detail) {
    return { acc, resyncRequired: false };
  }

  if (kind === 'synchronized') {
    acc.detail = { ...acc.detail, synchronized: true };
    return { acc, detail: acc.detail, resyncRequired: false };
  }

  const seq = num(item.sequence);
  if (seq !== undefined && seq <= acc.detail.lastSequence) {
    return { acc, resyncRequired: false };
  }

  if (kind === 'unknown-event') {
    if (seq !== undefined) acc.detail = { ...acc.detail, lastSequence: seq };
    return { acc, detail: acc.detail, resyncRequired: false };
  }

  if (kind !== 'event') {
    return { acc, resyncRequired: false };
  }

  const ev = record(item.event);
  const eventId = str(ev.id);
  if (eventId) {
    if (acc.seenEventIds.has(eventId)) return { acc, resyncRequired: false };
    acc.seenEventIds.add(eventId);
  }

  const evType = str(ev.type) ?? '';
  const payload = record(ev.payload);
  let updateRequests = false;
  let updateUsage = false;
  let updateOwnership = false;
  let nextDetail: ThreadDetail = {
    ...acc.detail,
    ...(seq !== undefined ? { lastSequence: seq } : {}),
  };

  if (evType === 'message.updated' || evType === 'message.created') {
    const messageId = str(payload.id);
    if (messageId) {
      const rawMessages = Array.isArray(acc.rawProjection.messages)
        ? acc.rawProjection.messages
        : [];
      acc.rawProjection = {
        ...acc.rawProjection,
        messages: upsertRawEntity(rawMessages, messageId, payload),
      };
    }
    const msg = parseV2Message(payload);
    if (msg) {
      const hiddenRuns = rolledBackRunIds(acc.rawProjection);
      const storedMessage = Array.isArray(acc.rawProjection.messages)
        ? acc.rawProjection.messages
          .map(row => record(row))
          .find(row => str(row.id) === msg.id)
        : undefined;
      const runId = str(payload.runId) ?? str(storedMessage?.runId);
      const hidden = Boolean(
        (runId && hiddenRuns.has(runId))
        || hiddenMessageIdsForRolledBack(acc.rawProjection).has(msg.id),
      );
      if (!hidden) {
        nextDetail = { ...nextDetail, messages: upsertById(nextDetail.messages, msg) };
      }
    }
  } else if (evType === 'turn-item.updated') {
    const payloadId = str(payload.id);
    let updatedItem = payload;
    if (payloadId) {
      const turnItems = rows(acc.rawProjection.turnItems).slice();
      const index = turnItems.findIndex(item => record(item).id === payloadId);
      // A bounded snapshot can keep the original fields only in visibleTurnItems.
      const base = index >= 0 ? turnItems[index]
        : mergeVisibleTurnItems(acc.rawProjection, nextDetail.thread.threadId, []).find(item => record(item).id === payloadId);
      const prior = record(base);
      updatedItem = { ...prior, ...payload };
      if (updatedItem.type === 'file_change' && !('diffStr' in payload)
        && (payload.type === 'file_change' || (payload.updatedAt && payload.updatedAt !== prior.updatedAt))) {
        delete updatedItem.diffStr;
      }
      if (updatedItem.threadId && updatedItem.threadId !== nextDetail.thread.threadId) {
        acc.detail = nextDetail;
        return { acc, detail: nextDetail, resyncRequired: false };
      }
      turnItems[index >= 0 ? index : turnItems.length] = updatedItem;
      acc.rawProjection = { ...acc.rawProjection, turnItems };
      updateUsage = updatedItem.type === 'compaction';
    }
    const ti = parseTurnItem(updatedItem);
    const runStatuses = new Map<string, string>();
    if (Array.isArray(acc.rawProjection.runs)) {
      for (const r of acc.rawProjection.runs) {
        const rr = record(r);
        const rid = str(rr.id);
        const rstatus = str(rr.status);
        if (rid && rstatus) runStatuses.set(rid, rstatus);
      }
    }
    const hiddenRuns = rolledBackRunIds(acc.rawProjection);
    const hiddenIds = hiddenMessageIdsForRolledBack(acc.rawProjection);
    const tiHidden = Boolean(ti?.runId && hiddenRuns.has(ti.runId));
    // Rebuild from wire requests instead of enriching the already rendered
    // command or diff, which may belong to a previous version of the item.
    updateRequests = Boolean(ti?.requestId)
      || (nextDetail.runtimeRequests.length > 0
        && (ti?.type === 'command_execution' || ti?.type === 'file_change' || ti?.type === 'approval_request'));
    let nextTurnItems = nextDetail.turnItems;
    if (ti && !tiHidden) nextTurnItems = upsertById(nextTurnItems, ti);
    if (hiddenRuns.size > 0) {
      nextTurnItems = nextTurnItems.filter(item => !item.runId || !hiddenRuns.has(item.runId));
    }
    let nextMessages = nextDetail.messages;
    const hasAnyActiveRun = Boolean(nextDetail.activeRunId || ACTIVE_RUN_STATUSES.has(nextDetail.thread.status));
    const streamMsg = parseAssistantTurnItemMessage(payload, runStatuses, hasAnyActiveRun);
    if (streamMsg && !tiHidden && !hiddenIds.has(streamMsg.id)) {
      nextMessages = mergeAssistantTurnItemMessage(nextMessages, streamMsg);
    }
    if (nextTurnItems !== nextDetail.turnItems || nextMessages !== nextDetail.messages) {
      nextDetail = {
        ...nextDetail,
        ...(nextMessages !== nextDetail.messages ? { messages: nextMessages } : {}),
        ...(nextTurnItems !== nextDetail.turnItems ? { turnItems: nextTurnItems } : {}),
      };
    }
  } else if (evType === 'runtime-request.updated' || evType === 'node.updated' || evType === 'node.created'
    || evType === 'run-attempt.created' || evType === 'run-attempt.updated') {
    const id = str(payload.id);
    if (id) {
      const key = evType === 'runtime-request.updated' ? 'runtimeRequests'
        : evType.startsWith('node.') ? 'nodes' : 'attempts';
      acc.rawProjection = {
        ...acc.rawProjection,
        [key]: upsertRawEntity(rows(acc.rawProjection[key]), id, payload),
      };
      updateRequests = key === 'runtimeRequests';
      updateOwnership = !updateRequests;
    }
  } else if (evType === 'run.created' || evType === 'run.updated') {
    const runId = str(payload.id);
    if (runId) {
      const runs = upsertRawEntity(rawRuns(acc.rawProjection), runId, payload);
      acc.rawProjection = {
        ...acc.rawProjection,
        runs,
      };
      const mergedRun = runs.find(run => str(run.id) === runId);
      const runStatus = str(mergedRun?.status) ?? str(payload.status);
      const runProjection = applyRunProjection(
        nextDetail.thread,
        record(acc.rawProjection.thread),
        runs,
      );
      const isActiveRun = Boolean(runStatus && ACTIVE_RUN_STATUSES.has(runStatus));
      const clearedActiveRun = Boolean(
        runStatus
        && !isActiveRun
        && (!nextDetail.activeRunId || nextDetail.activeRunId === runId),
      );
      let nextMessages = nextDetail.messages;
      if (runStatus && !isActiveRun) {
        const messageIdsForRun = new Set<string>();
        const rawTurnItems = Array.isArray(acc.rawProjection.turnItems) ? acc.rawProjection.turnItems : [];
        for (const rawTi of rawTurnItems) {
          const ti = record(rawTi);
          if (str(ti.runId) === runId) {
            const mid = str(ti.messageId) ?? str(ti.id);
            if (mid) messageIdsForRun.add(mid);
          }
        }
        const rawMessages = Array.isArray(acc.rawProjection.messages)
          ? acc.rawProjection.messages
          : [];
        for (const rawMessage of rawMessages) {
          const message = record(rawMessage);
          const mid = str(message.id);
          if (mid && str(message.runId) === runId) messageIdsForRun.add(mid);
        }
        if (messageIdsForRun.size > 0 || clearedActiveRun) {
          let changed = false;
          const finalized = nextMessages.map(message => {
            if (message.streaming && (messageIdsForRun.has(message.id) || clearedActiveRun)) {
              changed = true;
              return { ...message, streaming: false };
            }
            return message;
          });
          if (changed) nextMessages = finalized;
        }
      }
      const hiddenRuns = rolledBackRunIds(acc.rawProjection);
      let nextTurnItems = nextDetail.turnItems;
      if (hiddenRuns.size > 0) {
        const hiddenIds = hiddenMessageIdsForRolledBack(acc.rawProjection);
        nextMessages = nextMessages.filter(message => !hiddenIds.has(message.id));
        nextTurnItems = nextTurnItems.filter(item => !item.runId || !hiddenRuns.has(item.runId));
      }
      nextDetail = {
        ...nextDetail,
        thread: runProjection.thread,
        messages: nextMessages,
        turnItems: nextTurnItems,
        runIds: runProjection.runIds,
        latestRunId: runProjection.latestRunId,
        activeRunId: runProjection.activeRunId,
      };
      updateOwnership = runStatus === 'rolled_back';
    }
  } else if (evType === 'provider-turn.updated') {
    const providerTurns = upsertProviderTurn(acc.rawProjection.providerTurns, payload);
    acc.rawProjection = { ...acc.rawProjection, providerTurns };
    updateUsage = true;
    updateOwnership = true;
  } else if (evType === 'provider-thread.updated') {
    const id = str(payload.id);
    const existing = Array.isArray(acc.rawProjection.providerThreads)
      ? acc.rawProjection.providerThreads.map(t => record(t))
      : [];
    const prevPt = id ? existing.find(t => str(t.id) === id) : undefined;
    // Provider-thread snapshots carry their timestamp on the thread, outside contextUsage.
    const incomingTime = usageTime(payload);
    if (prevPt && incomingTime !== 0 && incomingTime < usageTime(prevPt)) {
      acc.detail = nextDetail;
      return { acc, detail: nextDetail, resyncRequired: false };
    }
    const missingContext = tokenCount(record(payload.contextUsage).usedTokens) === undefined;
    const mergedPayload = {
      ...prevPt,
      ...payload,
      ...(missingContext && prevPt?.contextUsage != null ? { contextUsage: prevPt.contextUsage } : {}),
      ...(payload.tokenUsage == null && prevPt?.tokenUsage != null ? { tokenUsage: prevPt.tokenUsage } : {}),
    };
    const nextPts = id ? upsertById(existing as Array<{ id: string }>, mergedPayload as { id: string }) : [...existing, mergedPayload];
    const nextThread = id && str(payload.appThreadId) === nextDetail.thread.threadId && !isQueuedProviderThreadPlaceholder(payload)
      ? { ...record(acc.rawProjection.thread), activeProviderThreadId: id }
      : acc.rawProjection.thread;
    acc.rawProjection = {
      ...acc.rawProjection,
      ...(nextThread ? { thread: nextThread } : {}),
      providerThreads: nextPts,
    };
    updateUsage = true;
  } else if (evType === 'context-transfer.created' || evType === 'context-transfer.updated') {
    const id = str(payload.id);
    const existingTransfers = Array.isArray(acc.rawProjection.contextTransfers)
      ? acc.rawProjection.contextTransfers.map(item => record(item))
      : [];
    const nextTransfers = id
      ? upsertById(existingTransfers as Array<{ id: string }>, payload as { id: string })
      : [...existingTransfers, payload];
    acc.rawProjection = { ...acc.rawProjection, contextTransfers: nextTransfers };
    updateUsage = true;
  } else if (evType.startsWith('thread.')) {
    const prevRawThread = record(acc.rawProjection.thread);
    const mergedRawThread = { ...prevRawThread, ...payload };
    const updated = parseV2Thread(mergedRawThread);
    if (updated) {
      const usageSourceChanged = prevRawThread.activeProviderThreadId !== mergedRawThread.activeProviderThreadId
        || record(prevRawThread.modelSelection).instanceId !== record(mergedRawThread.modelSelection).instanceId
        || prevRawThread.forkedFrom !== mergedRawThread.forkedFrom;
      const runs = rawRuns(acc.rawProjection);
      const runProjection = applyRunProjection(updated, mergedRawThread, runs);
      acc.rawProjection = { ...acc.rawProjection, thread: mergedRawThread };
      nextDetail = {
        ...nextDetail,
        thread: runProjection.thread,
        runIds: runProjection.runIds,
        latestRunId: runProjection.latestRunId,
        activeRunId: runProjection.activeRunId,
      };
      updateRequests = true;
      updateUsage = usageSourceChanged;
    }
  }

  if (updateRequests || updateUsage || updateOwnership) {
    const visible = visibleRunData(acc.rawProjection);
    const rollbackChanged = updateOwnership && visible.hasRollback;
    if (updateRequests || rollbackChanged) {
      const requests = projectRuntimeRequests(acc.rawProjection, nextDetail, nextDetail.turnItems, visible);
      acc.rawProjection = requests.rawProjection;
      nextDetail.thread = requests.thread;
      nextDetail.runtimeRequests = requests.runtimeRequests;
    }
    if (updateUsage || rollbackChanged) nextDetail.contextUsage = contextUsageForRuns(acc.rawProjection, visible);
  }

  acc.detail = nextDetail;
  return { acc, detail: nextDetail, resyncRequired: false };
}
