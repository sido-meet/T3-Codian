// Pure policy for the T3-Codian 100-day autonomous development scheduler.
// Everything here is deterministic and unit-testable; runner.mjs owns all I/O.

export const DAY_MS = 86_400_000;
const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

export const DEFAULT_CONFIG = {
  startDate: '2026-12-20',
  endDate: '2027-03-29',
  maxRunsPerDay: 4,
  minIntervalMinutes: 45,
  maxRuntimeMinutes: 90,
  maxBudgetUsdPerRun: 1.5,
  maxDailyBudgetUsd: 4,
  maxConsecutiveFailures: 3,
  backoffMinutes: [15, 60, 180],
  lockStaleMinutes: 120,
  claudeCommand: 'claude',
  model: '',
  allowedTools: [
    'Read',
    'Edit',
    'Write',
    'Glob',
    'Grep',
    'Agent',
    'SendMessage',
    'Skill',
    'TodoWrite',
    'WebFetch',
    'WebSearch',
    'Bash(npm run *)',
    'Bash(npm test*)',
    'Bash(npm audit*)',
    'Bash(npm ls*)',
    'Bash(npx vitest*)',
    'Bash(npx tsc*)',
    'Bash(npx eslint*)',
    'Bash(node scripts/*)',
    'Bash(git status*)',
    'Bash(git diff*)',
    'Bash(git log*)',
    'Bash(git show*)',
    'Bash(git branch*)',
    'Bash(git fetch*)',
    'Bash(git switch*)',
    'Bash(git checkout*)',
    'Bash(git add*)',
    'Bash(git commit*)',
    'Bash(git restore*)',
    'Bash(git rev-parse*)',
    'Bash(git ls-files*)',
    'Bash(git worktree*)',
    'Bash(gh issue view*)',
    'Bash(gh issue list*)',
    'Bash(gh pr view*)',
    'Bash(gh pr list*)',
    'Bash(gh release view*)',
    'Bash(gh release list*)',
    'Bash(gh run list*)',
    'Bash(gh run view*)',
    'Bash(ls*)',
    'Bash(mkdir*)',
  ],
};

/** @param {Date} date */
export function toDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** @param {string} key */
function parseDateKey(key) {
  const match = DATE_KEY.exec(String(key ?? ''));
  if (!match) {
    throw new Error(`Invalid date key: ${String(key)}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const stamp = Date.UTC(year, month - 1, day);
  const check = new Date(stamp);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new Error(`Invalid date key: ${key}`);
  }
  return stamp;
}

/**
 * 1-based plan day for the local calendar day of `now` (0 before start, >100 after day 100).
 * @param {string} startDateKey
 * @param {Date} now
 */
export function dayNumber(startDateKey, now) {
  const start = parseDateKey(startDateKey);
  const today = parseDateKey(toDateKey(now));
  return Math.floor((today - start) / DAY_MS) + 1;
}

/** @returns {Record<string, any>} */
export function defaultState() {
  return {
    version: 1,
    dateKey: '',
    runsToday: 0,
    costTodayUsd: 0,
    totalRuns: 0,
    totalCostUsd: 0,
    consecutiveFailures: 0,
    circuitBroken: false,
    paused: false,
    stopped: false,
    nextEligibleAt: null,
    lastRunAt: null,
    lastStatus: null,
    lastExitCode: null,
    lastError: null,
    lastTaskId: null,
    lastDurationMs: null,
    completedTaskIds: [],
    history: [],
  };
}

/** @param {unknown} raw */
export function normalizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const source = /** @type {Record<string, any>} */ (raw);
  const merged = { ...base, ...source };
  if (!Array.isArray(merged.history)) merged.history = [];
  if (!Array.isArray(merged.completedTaskIds)) merged.completedTaskIds = [];
  if (typeof merged.runsToday !== 'number' || !Number.isFinite(merged.runsToday)) merged.runsToday = 0;
  if (typeof merged.consecutiveFailures !== 'number' || !Number.isFinite(merged.consecutiveFailures)) {
    merged.consecutiveFailures = 0;
  }
  const numericKeys = ['costTodayUsd', 'totalRuns', 'totalCostUsd'];
  for (const key of numericKeys) {
    if (typeof merged[key] !== 'number' || !Number.isFinite(merged[key])) merged[key] = 0;
  }
  return merged;
}

/**
 * @param {Record<string, any>} config
 * @returns {string[]} one message per problem; empty means valid
 */
export function validateConfig(config) {
  const problems = [];
  if (!config || typeof config !== 'object') return ['config must be an object'];

  for (const key of ['startDate', 'endDate']) {
    try {
      parseDateKey(config[key]);
    } catch {
      problems.push(`${key} must be a valid YYYY-MM-DD date`);
    }
  }
  if (problems.length === 0 && String(config.endDate) < String(config.startDate)) {
    problems.push('endDate must not be earlier than startDate');
  }
  const positive = [
    'maxRunsPerDay',
    'minIntervalMinutes',
    'maxRuntimeMinutes',
    'maxBudgetUsdPerRun',
    'maxDailyBudgetUsd',
    'maxConsecutiveFailures',
    'lockStaleMinutes',
  ];
  for (const key of positive) {
    if (typeof config[key] !== 'number' || !Number.isFinite(config[key]) || config[key] <= 0) {
      problems.push(`${key} must be a positive number`);
    }
  }
  if (!Array.isArray(config.allowedTools) || config.allowedTools.length === 0) {
    problems.push('allowedTools must list at least one tool');
  }
  if (
    !Array.isArray(config.backoffMinutes) ||
    config.backoffMinutes.length === 0 ||
    config.backoffMinutes.some((/** @type {unknown} */ value) => typeof value !== 'number' || value < 0)
  ) {
    problems.push('backoffMinutes must be a non-empty list of non-negative numbers');
  }
  if (typeof config.claudeCommand !== 'string' || config.claudeCommand.trim() === '') {
    problems.push('claudeCommand must be a non-empty string');
  }
  return problems;
}

/**
 * @param {{ config: Record<string, any>, state: Record<string, any>, now: Date }} input
 * @returns {{ allowed: boolean, reason: string, day: number }}
 */
export function evaluateRun({ config, state, now }) {
  const day = dayNumber(config.startDate, now);
  const deny = (/** @type {string} */ reason) => ({ allowed: false, reason, day });

  if (state.stopped) return deny('stopped');
  if (state.paused) return deny('paused');
  if (state.circuitBroken) return deny('circuit-open');
  if (day < 1) return deny('before-start');
  if (day > 100 || toDateKey(now) > String(config.endDate)) return deny('plan-complete');

  const todayKey = toDateKey(now);
  const runsToday = state.dateKey === todayKey ? state.runsToday : 0;
  const costToday = state.dateKey === todayKey ? state.costTodayUsd : 0;

  if (state.nextEligibleAt && now.getTime() < Date.parse(state.nextEligibleAt)) return deny('backoff');
  if (runsToday >= config.maxRunsPerDay) return deny('daily-run-limit');
  if (costToday >= config.maxDailyBudgetUsd) return deny('daily-budget');
  return { allowed: true, reason: 'ok', day };
}

/**
 * @param {Record<string, any>} state
 * @param {{
 *   config: Record<string, any>,
 *   now: Date,
 *   outcome: { ok: boolean, status?: string, costUsd?: number, exitCode?: number|null, durationMs?: number|null, error?: string|null, taskId?: string|null },
 * }} input
 */
export function recordRunResult(state, { config, now, outcome }) {
  const next = normalizeState(state);
  const todayKey = toDateKey(now);
  if (next.dateKey !== todayKey) {
    next.dateKey = todayKey;
    next.runsToday = 0;
    next.costTodayUsd = 0;
  }

  const costUsd = Number.isFinite(outcome.costUsd) ? Math.max(0, Number(outcome.costUsd)) : 0;
  next.runsToday += 1;
  next.totalRuns += 1;
  next.costTodayUsd = Number((next.costTodayUsd + costUsd).toFixed(6));
  next.totalCostUsd = Number((next.totalCostUsd + costUsd).toFixed(6));
  next.lastRunAt = now.toISOString();
  next.lastStatus = outcome.status ?? (outcome.ok ? 'success' : 'error');
  next.lastExitCode = outcome.exitCode ?? null;
  next.lastDurationMs = outcome.durationMs ?? null;
  next.lastError = outcome.ok ? null : (outcome.error ?? 'unknown error');
  if (outcome.taskId) next.lastTaskId = outcome.taskId;

  if (outcome.ok) {
    next.consecutiveFailures = 0;
    next.nextEligibleAt = new Date(now.getTime() + config.minIntervalMinutes * 60_000).toISOString();
  } else {
    next.consecutiveFailures += 1;
    const backoffList = config.backoffMinutes;
    const backoffIndex = Math.min(next.consecutiveFailures - 1, backoffList.length - 1);
    const backoff = backoffList[backoffIndex] ?? 15;
    next.nextEligibleAt = new Date(now.getTime() + backoff * 60_000).toISOString();
    if (next.consecutiveFailures >= config.maxConsecutiveFailures) {
      next.circuitBroken = true;
    }
  }

  next.history = [
    ...next.history,
    {
      at: now.toISOString(),
      ok: Boolean(outcome.ok),
      status: next.lastStatus,
      costUsd,
      exitCode: next.lastExitCode,
      durationMs: next.lastDurationMs,
      error: next.lastError,
    },
  ].slice(-50);

  return next;
}

/**
 * Build the non-interactive Claude Code invocation. Permissions stay fail-closed
 * (`dontAsk` + explicit allowlist); bypass modes are never emitted.
 *
 * @param {{ config: Record<string, any>, prompt: string, remainingDailyBudgetUsd: number }} input
 * @returns {string[]}
 */
export function buildClaudeArgs({ config, prompt, remainingDailyBudgetUsd }) {
  const budget = Math.max(0, Math.min(config.maxBudgetUsdPerRun, remainingDailyBudgetUsd));
  const args = [
    '-p',
    '--output-format',
    'json',
    '--permission-mode',
    'dontAsk',
    '--max-budget-usd',
    budget.toFixed(2),
    '--allowedTools',
    config.allowedTools.join(','),
  ];
  if (config.model) {
    args.push('--model', config.model);
  }
  args.push(prompt);
  return args;
}

/**
 * @param {string} stdout
 * @returns {{ parsed: boolean, costUsd: number, isError: boolean, text: string, numTurns: number|null, sessionId: string|null }}
 */
export function extractClaudeResult(stdout) {
  const empty = { parsed: false, costUsd: 0, isError: true, text: '', numTurns: null, sessionId: null };
  const trimmed = String(stdout ?? '').trim();
  if (!trimmed) return { ...empty, text: 'empty output' };

  let payload;
  try {
    payload = JSON.parse(trimmed);
  } catch {
    return { ...empty, text: 'unparseable claude output' };
  }

  let result = payload;
  if (Array.isArray(payload)) {
    for (let index = payload.length - 1; index >= 0; index -= 1) {
      const entry = payload[index];
      if (entry && typeof entry === 'object' && entry.type === 'result') {
        result = entry;
        break;
      }
    }
    if (Array.isArray(result)) {
      result = payload[payload.length - 1];
    }
  }
  if (!result || typeof result !== 'object') {
    return { ...empty, text: 'claude output had no result object' };
  }

  const cost = Number(result.total_cost_usd ?? result.cost_usd ?? 0);
  return {
    parsed: true,
    costUsd: Number.isFinite(cost) ? cost : 0,
    isError: result.is_error === true || result.subtype === 'error',
    text: typeof result.result === 'string' ? result.result : '',
    numTurns: typeof result.num_turns === 'number' ? result.num_turns : null,
    sessionId: typeof result.session_id === 'string' ? result.session_id : null,
  };
}

const VAULT_MARKER = /obsidian-vault\b/i;
const BOUNDARY_FILES = [
  '.claude/settings.json',
  '.claude/settings.local.json',
  'scripts/autonomous-dev/config.json',
  'scripts/autonomous-dev/policy.mjs',
  'scripts/autonomous-dev/runner.mjs',
  'scripts/autonomous-dev/guard-hook.mjs',
];

function stripQuotesLower(value) {
  return String(value ?? '').replace(/['"]/g, '').toLowerCase();
}

function splitSegments(command) {
  return stripQuotesLower(command)
    .split(/&&|\|\||[;|\n]/)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

function findGitSubcommand(tokens) {
  const gitIndex = tokens.findIndex((token) => token === 'git' || /[\\/]git(?:\.exe)?$/.test(token));
  if (gitIndex === -1) return null;
  let index = gitIndex + 1;
  while (index < tokens.length) {
    const token = tokens[index];
    // `-c` / `-C` take one value argument; other flags before the subcommand take none.
    if (token === '-c') {
      index += 2;
      continue;
    }
    if (token.startsWith('-')) {
      index += 1;
      continue;
    }
    return { subcommand: token, rest: tokens.slice(index + 1) };
  }
  return null;
}

function normalizeSlashLower(value) {
  return String(value ?? '').replace(/\\/g, '/').toLowerCase();
}

function isAbsolutePath(value) {
  return /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('/') || value.startsWith('\\\\');
}

/**
 * Guard hook policy. Only enforced when autonomous mode is active.
 *
 * @param {{ autonomous: boolean, toolName: string, toolInput: Record<string, any> | undefined, repoRoot?: string }} input
 * @returns {{ blocked: boolean, reason: string }}
 */
export function evaluateGuard({ autonomous, toolName, toolInput, repoRoot = '' }) {
  if (!autonomous) return { blocked: false, reason: '' };
  const input = toolInput ?? {};

  if (toolName === 'Read' || toolName === 'Glob' || toolName === 'Grep') {
    const candidates = toolName === 'Glob'
      ? [input.path, input.pattern]
      : toolName === 'Grep'
        ? [input.path]
        : [input.file_path ?? input.path];
    const normalizedRoot = repoRoot ? normalizeSlashLower(repoRoot).replace(/\/+$/, '') : '';
    for (const candidate of candidates) {
      if (typeof candidate !== 'string' || candidate.trim() === '') continue;
      if (VAULT_MARKER.test(candidate) || VAULT_MARKER.test(normalizeSlashLower(candidate))) {
        return { blocked: true, reason: 'autonomous runs must never read the real Obsidian vault' };
      }
      if (isAbsolutePath(candidate)) {
        const normalizedPath = normalizeSlashLower(candidate);
        if (!normalizedRoot || !(normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}/`))) {
          return { blocked: true, reason: 'autonomous runs may only read files inside the repository' };
        }
      }
    }
    return { blocked: false, reason: '' };
  }

  if (toolName === 'Bash') {
    const command = String(input.command ?? '');
    const collapsed = stripQuotesLower(command);

    if (VAULT_MARKER.test(command) || VAULT_MARKER.test(collapsed)) {
      return { blocked: true, reason: 'autonomous runs must never access the real Obsidian vault (E:\\Documents\\Obsidian-Vault)' };
    }
    if (/--dangerously-skip-permissions|--allow-dangerously-skip-permissions|bypasspermissions/.test(collapsed)) {
      return { blocked: true, reason: 'autonomous runs must not bypass permission checks' };
    }

    for (const segment of splitSegments(command)) {
      const segTokens = segment.split(/\s+/).filter(Boolean);

      const git = findGitSubcommand(segTokens);
      if (git) {
        const { subcommand, rest } = git;
        if (subcommand === 'push') {
          return { blocked: true, reason: 'git push requires explicit user authorization' };
        }
        if (subcommand === 'tag') {
          return { blocked: true, reason: 'tagging a release requires explicit user authorization' };
        }
        if (subcommand === 'reset' && rest.includes('--hard')) {
          return { blocked: true, reason: 'destructive git commands are blocked in autonomous runs' };
        }
        if (subcommand === 'clean' && rest.some((token) => /^-[a-z]*f[a-z]*$/.test(token))) {
          return { blocked: true, reason: 'destructive git commands are blocked in autonomous runs' };
        }
        if ((subcommand === 'switch' || subcommand === 'checkout') && rest.some((token) => token === 'main')) {
          return { blocked: true, reason: 'switching to the main branch is blocked in autonomous runs' };
        }
        if (subcommand === 'branch' && rest.some((token) => ['-d', '-m', '--delete', '--move'].includes(token))) {
          return { blocked: true, reason: 'deleting or renaming branches is blocked in autonomous runs' };
        }
      }

      const ghIndex = segTokens.findIndex((token) => token === 'gh' || /[\\/]gh(?:\.exe)?$/.test(token));
      if (ghIndex !== -1) {
        const area = segTokens[ghIndex + 1];
        const action = segTokens[ghIndex + 2];
        if (area === 'pr' && ['merge', 'create', 'comment', 'edit', 'close', 'reopen', 'review'].includes(action)) {
          return { blocked: true, reason: 'writing to GitHub pull requests requires explicit user authorization' };
        }
        if ((area === 'issue' || area === 'release')
          && ['create', 'comment', 'edit', 'close', 'reopen', 'delete', 'upload'].includes(action)) {
          return { blocked: true, reason: 'writing to GitHub issues or releases requires explicit user authorization' };
        }
        if (area === 'api') {
          const apiTokens = segTokens.slice(ghIndex + 2);
          const methodFlag = apiTokens.some((token, index) => (token === '-x' || token === '--method')
            && ['post', 'put', 'patch', 'delete'].includes(apiTokens[index + 1] ?? ''));
          const methodInline = apiTokens.some((token) => /^--method=(post|put|patch|delete)$/.test(token));
          if (methodFlag || methodInline) {
            return { blocked: true, reason: 'mutating GitHub API calls require explicit user authorization' };
          }
        }
      }

      const pkgIndex = segTokens.findIndex((token) => token === 'npm' || token === 'pnpm' || token === 'yarn'
        || /[\\/](npm|pnpm|yarn)(?:\.cmd|\.exe)?$/.test(token));
      if (pkgIndex !== -1 && segTokens[pkgIndex + 1] === 'publish') {
        return { blocked: true, reason: 'publishing packages requires explicit user authorization' };
      }
    }

    const boundaryNormalized = normalizeSlashLower(command);
    const touchesBoundary = BOUNDARY_FILES.some((boundary) => boundaryNormalized.includes(boundary));
    if (touchesBoundary
      && /(>|>>|\btee\b|\bsed\b[^;&|]*\s-i\b|\brm\b|\bdel\b|\bmv\b|\bcp\b|\btouch\b|set-content|out-file|add-content|remove-item|move-item|copy-item|writefile|writefilesync|unlink)/.test(collapsed)) {
      return { blocked: true, reason: 'modifying the autonomous-dev safety boundary requires explicit user authorization' };
    }
    return { blocked: false, reason: '' };
  }

  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(toolName)) {
    const rawPath = String(input.file_path ?? input.path ?? input.notebook_path ?? '');
    if (VAULT_MARKER.test(rawPath)) {
      return { blocked: true, reason: 'autonomous runs must never write to the real Obsidian vault' };
    }
    const normalized = rawPath.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
    for (const boundary of BOUNDARY_FILES) {
      if (normalized === boundary || normalized.endsWith(`/${boundary}`)) {
        return { blocked: true, reason: `modifying the autonomous-dev safety boundary (${boundary}) requires explicit user authorization` };
      }
    }
  }

  return { blocked: false, reason: '' };
}

/**
 * @param {string} lockPath
 * @param {{ now?: Date, pid?: number, staleMinutes?: number, isAlive?: (pid: number) => boolean }} [options]
 * @returns {{ acquired: boolean, stale: boolean, holder?: Record<string, any> }}
 */
export function acquireLock(lockPath, options = {}) {
  const now = options.now ?? new Date();
  const pid = options.pid ?? process.pid;
  const staleMinutes = options.staleMinutes ?? DEFAULT_CONFIG.lockStaleMinutes;
  const isAlive = options.isAlive ?? isProcessAlive;
  const payload = JSON.stringify({ pid, startedAt: now.toISOString() });

  try {
    const fd = openSyncExclusive(lockPath);
    writeSyncAndClose(fd, payload);
    return { acquired: true, stale: false };
  } catch (error) {
    if (/** @type {any} */ (error).code !== 'EEXIST') throw error;
  }

  let holder;
  try {
    holder = JSON.parse(readFileSafe(lockPath));
  } catch {
    holder = null;
  }
  const startedAt = holder?.startedAt ? Date.parse(holder.startedAt) : Number.NaN;
  const old = !holder || !Number.isFinite(startedAt) || now.getTime() - startedAt > staleMinutes * 60_000;
  const dead = !holder?.pid || !isAlive(Number(holder.pid));
  if (!old && !dead) {
    return { acquired: false, stale: false, holder };
  }

  try {
    unlinkSafe(lockPath);
  } catch {
    // Another process may have removed it first.
  }
  try {
    const fd = openSyncExclusive(lockPath);
    writeSyncAndClose(fd, payload);
    return { acquired: true, stale: true, holder };
  } catch (error) {
    if (/** @type {any} */ (error).code === 'EEXIST') {
      return { acquired: false, stale: false, holder };
    }
    throw error;
  }
}

/** @param {string} lockPath @param {number} pid */
export function releaseLock(lockPath, pid) {
  try {
    const holder = JSON.parse(readFileSafe(lockPath));
    if (holder?.pid && Number(holder.pid) !== pid) return false;
  } catch {
    return false;
  }
  try {
    unlinkSafe(lockPath);
    return true;
  } catch {
    return false;
  }
}

/** @param {number} pid */
export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return /** @type {any} */ (error).code === 'EPERM';
  }
}

/**
 * @param {{ template: string, day: number, now: Date, maxRuntimeMinutes: number, runIndex: number }} input
 */
export function buildPrompt({ template, day, now, maxRuntimeMinutes, runIndex }) {
  return String(template)
    .replaceAll('{{DAY}}', String(day))
    .replaceAll('{{DATE}}', toDateKey(now))
    .replaceAll('{{MAX_RUNTIME_MINUTES}}', String(maxRuntimeMinutes))
    .replaceAll('{{RUN_INDEX}}', String(runIndex));
}

// The fs helpers are imported lazily through these thin functions so the pure
// imports at the top of the module stay easy to mock in tests.
import {
  closeSync as _closeSync,
  openSync as _openSync,
  readFileSync as _readFileSync,
  unlinkSync as _unlinkSync,
  writeSync as _writeSync,
} from 'node:fs';

/** @param {string} path */
function openSyncExclusive(path) {
  return _openSync(path, 'wx');
}
/** @param {number} fd @param {string} data */
function writeSyncAndClose(fd, data) {
  try {
    _writeSync(fd, data, null, 'utf8');
  } finally {
    _closeSync(fd);
  }
}
/** @param {string} path */
function readFileSafe(path) {
  return _readFileSync(path, 'utf8');
}
/** @param {string} path */
function unlinkSafe(path) {
  _unlinkSync(path);
}
