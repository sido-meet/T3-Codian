import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  acquireLock,
  buildClaudeArgs,
  buildPrompt,
  dayNumber,
  defaultState,
  evaluateGuard,
  evaluateRun,
  extractClaudeResult,
  normalizeState,
  recordRunResult,
  releaseLock,
  validateConfig,
} from '../scripts/autonomous-dev/policy.mjs';

// All dates are constructed in local time so the suite is timezone independent.
const dec20 = new Date(2026, 11, 20, 9, 0, 0);
const dec21 = new Date(2026, 11, 21, 9, 0, 0);

const config = { ...DEFAULT_CONFIG };
const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 't3c-autonomous-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('autonomous-dev plan calendar', () => {
  it('maps the plan window to day 1..100', () => {
    expect(dayNumber('2026-12-20', dec20)).toBe(1);
    expect(dayNumber('2026-12-20', dec21)).toBe(2);
    expect(dayNumber('2026-12-20', new Date(2027, 2, 29, 23, 59, 0))).toBe(100);
  });

  it('returns 0 before the start and 101 after day 100', () => {
    expect(dayNumber('2026-12-20', new Date(2026, 11, 19, 12, 0, 0))).toBe(0);
    expect(dayNumber('2026-12-20', new Date(2027, 2, 30, 0, 1, 0))).toBe(101);
  });
});

describe('evaluateRun', () => {
  it('allows a fresh run on day 1', () => {
    const result = evaluateRun({ config, state: defaultState(), now: dec20 });
    expect(result.allowed).toBe(true);
    expect(result.reason).toBe('ok');
    expect(result.day).toBe(1);
  });

  it('refuses before the start date and after day 100', () => {
    expect(evaluateRun({ config, state: defaultState(), now: new Date(2026, 11, 19, 9) }).reason).toBe('before-start');
    expect(evaluateRun({ config, state: defaultState(), now: new Date(2027, 2, 30, 9) }).reason).toBe('plan-complete');
  });

  it('honours pause, stop and the circuit breaker', () => {
    expect(evaluateRun({ config, state: { ...defaultState(), paused: true }, now: dec20 }).reason).toBe('paused');
    expect(evaluateRun({ config, state: { ...defaultState(), stopped: true }, now: dec20 }).reason).toBe('stopped');
    expect(evaluateRun({ config, state: { ...defaultState(), circuitBroken: true }, now: dec20 }).reason).toBe('circuit-open');
  });

  it('refuses while the backoff window is open and allows once it passed', () => {
    const state = { ...defaultState(), nextEligibleAt: new Date(dec20.getTime() + 10 * 60_000).toISOString() };
    expect(evaluateRun({ config, state, now: dec20 }).reason).toBe('backoff');
    expect(evaluateRun({ config, state, now: new Date(dec20.getTime() + 10 * 60_000) }).allowed).toBe(true);
  });

  it('enforces the daily run cap and resets it on a new day', () => {
    const state = { ...defaultState(), dateKey: '2026-12-20', runsToday: config.maxRunsPerDay };
    expect(evaluateRun({ config, state, now: dec20 }).reason).toBe('daily-run-limit');
    expect(evaluateRun({ config, state, now: dec21 }).allowed).toBe(true);
  });

  it('enforces the daily budget cap and resets it on a new day', () => {
    const state = { ...defaultState(), dateKey: '2026-12-20', costTodayUsd: config.maxDailyBudgetUsd };
    expect(evaluateRun({ config, state, now: dec20 }).reason).toBe('daily-budget');
    expect(evaluateRun({ config, state, now: dec21 }).allowed).toBe(true);
  });
});

describe('recordRunResult', () => {
  it('accumulates a successful run and schedules the next eligible time', () => {
    const next = recordRunResult(defaultState(), {
      config,
      now: dec20,
      outcome: { ok: true, status: 'success', costUsd: 0.25, exitCode: 0, durationMs: 1200 },
    });
    expect(next.dateKey).toBe('2026-12-20');
    expect(next.runsToday).toBe(1);
    expect(next.totalRuns).toBe(1);
    expect(next.costTodayUsd).toBeCloseTo(0.25);
    expect(next.totalCostUsd).toBeCloseTo(0.25);
    expect(next.consecutiveFailures).toBe(0);
    expect(next.lastStatus).toBe('success');
    expect(Date.parse(next.nextEligibleAt as string)).toBe(dec20.getTime() + config.minIntervalMinutes * 60_000);
    expect(next.history).toHaveLength(1);
  });

  it('backs off after failures and opens the circuit at the threshold', () => {
    const first = recordRunResult(defaultState(), {
      config,
      now: dec20,
      outcome: { ok: false, status: 'error', exitCode: 1, error: 'boom' },
    });
    expect(first.consecutiveFailures).toBe(1);
    expect(first.circuitBroken).toBe(false);
    expect(Date.parse(first.nextEligibleAt as string)).toBe(dec20.getTime() + config.backoffMinutes[0] * 60_000);

    const second = recordRunResult(first, {
      config,
      now: dec20,
      outcome: { ok: false, status: 'timeout', exitCode: null, error: 'timeout' },
    });
    expect(second.consecutiveFailures).toBe(2);
    expect(Date.parse(second.nextEligibleAt as string)).toBe(dec20.getTime() + config.backoffMinutes[1] * 60_000);

    const third = recordRunResult(second, {
      config,
      now: dec20,
      outcome: { ok: false, status: 'error', exitCode: 1, error: 'boom' },
    });
    expect(third.consecutiveFailures).toBe(3);
    expect(third.circuitBroken).toBe(true);
  });

  it('resets the failure streak on success', () => {
    const failed = recordRunResult(defaultState(), {
      config,
      now: dec20,
      outcome: { ok: false, status: 'error', exitCode: 1, error: 'boom' },
    });
    const recovered = recordRunResult(failed, {
      config,
      now: dec21,
      outcome: { ok: true, status: 'success', costUsd: 0.5, exitCode: 0, durationMs: 10 },
    });
    expect(recovered.consecutiveFailures).toBe(0);
    expect(recovered.runsToday).toBe(1);
    expect(recovered.costTodayUsd).toBeCloseTo(0.5);
    expect(recovered.totalRuns).toBe(2);
  });

  it('caps the history and normalizes malformed state', () => {
    let state = defaultState();
    for (let index = 0; index < 60; index += 1) {
      state = recordRunResult(state, {
        config,
        now: new Date(dec20.getTime() + index * 60_000),
        outcome: { ok: true, status: 'success', costUsd: 0, exitCode: 0, durationMs: 1 },
      });
    }
    expect(state.history).toHaveLength(50);
    expect(normalizeState(null).runsToday).toBe(0);
    expect(normalizeState({ runsToday: 2 }).runsToday).toBe(2);
    expect(Array.isArray(normalizeState({ history: 'bad' }).history)).toBe(true);
  });
});

describe('validateConfig', () => {
  it('accepts the default config', () => {
    expect(validateConfig(config)).toEqual([]);
  });

  it('rejects impossible dates, caps and empty tool lists', () => {
    expect(validateConfig({ ...config, endDate: '2026-12-19' }).length).toBeGreaterThan(0);
    expect(validateConfig({ ...config, startDate: 'not-a-date' }).length).toBeGreaterThan(0);
    expect(validateConfig({ ...config, maxRunsPerDay: 0 }).length).toBeGreaterThan(0);
    expect(validateConfig({ ...config, maxBudgetUsdPerRun: -1 }).length).toBeGreaterThan(0);
    expect(validateConfig({ ...config, allowedTools: [] }).length).toBeGreaterThan(0);
    expect(validateConfig({ ...config, maxConsecutiveFailures: 0 }).length).toBeGreaterThan(0);
  });
});

describe('buildClaudeArgs', () => {
  it('uses fail-closed permissions and clamps the budget to the daily remainder', () => {
    const args = buildClaudeArgs({ config, prompt: 'do the round', remainingDailyBudgetUsd: 0.6 });
    expect(args[0]).toBe('-p');
    expect(args).toContain('--output-format');
    expect(args[args.indexOf('--output-format') + 1]).toBe('json');
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk');
    expect(args[args.indexOf('--max-budget-usd') + 1]).toBe('0.60');
    expect(args.join(' ')).not.toContain('--dangerously-skip-permissions');
    expect(args.join(' ')).not.toContain('bypassPermissions');
    expect(args[args.length - 1]).toBe('do the round');
  });

  it('uses the per-run budget when the daily remainder is larger', () => {
    const args = buildClaudeArgs({ config, prompt: 'p', remainingDailyBudgetUsd: 99 });
    expect(args[args.indexOf('--max-budget-usd') + 1]).toBe(config.maxBudgetUsdPerRun.toFixed(2));
    const tools = args[args.indexOf('--allowedTools') + 1];
    expect(tools.split(',')).toEqual(config.allowedTools);
    expect(tools).toContain('Read');
  });

  it('adds an optional model override', () => {
    const args = buildClaudeArgs({ config: { ...config, model: 'sonnet' }, prompt: 'p', remainingDailyBudgetUsd: 1 });
    expect(args[args.indexOf('--model') + 1]).toBe('sonnet');
  });
});

describe('extractClaudeResult', () => {
  it('parses the single result object', () => {
    const parsed = extractClaudeResult(
      '{"type":"result","subtype":"success","is_error":false,"total_cost_usd":0.42,"result":"done","num_turns":7,"session_id":"abc"}',
    );
    expect(parsed.parsed).toBe(true);
    expect(parsed.costUsd).toBeCloseTo(0.42);
    expect(parsed.isError).toBe(false);
    expect(parsed.text).toBe('done');
    expect(parsed.numTurns).toBe(7);
    expect(parsed.sessionId).toBe('abc');
  });

  it('parses the last result from an array stream', () => {
    const stdout = '[{"type":"system"},{"type":"result","is_error":false,"cost_usd":0.1,"result":"ok"}]\n';
    const parsed = extractClaudeResult(stdout);
    expect(parsed.parsed).toBe(true);
    expect(parsed.costUsd).toBeCloseTo(0.1);
    expect(parsed.text).toBe('ok');
  });

  it('treats unparseable output and error results as failures', () => {
    const garbage = extractClaudeResult('not json');
    expect(garbage.parsed).toBe(false);
    expect(garbage.isError).toBe(true);
    const errored = extractClaudeResult('{"type":"result","is_error":true,"result":"rate limited"}');
    expect(errored.parsed).toBe(true);
    expect(errored.isError).toBe(true);
    expect(errored.text).toBe('rate limited');
  });
});

describe('evaluateGuard', () => {
  const bash = (command: string) => evaluateGuard({ autonomous: true, toolName: 'Bash', toolInput: { command } });

  it('never blocks when the autonomous mode flag is off', () => {
    expect(evaluateGuard({ autonomous: false, toolName: 'Bash', toolInput: { command: 'git push origin main' } }).blocked).toBe(false);
  });

  it('blocks remote writes and publishes in autonomous mode', () => {
    expect(bash('git push origin feat/x').blocked).toBe(true);
    expect(bash('git -C . push --force').blocked).toBe(true);
    expect(bash('gh pr merge 67 --merge').blocked).toBe(true);
    expect(bash('gh release create 0.4.0').blocked).toBe(true);
    expect(bash('gh issue create --title x').blocked).toBe(true);
    expect(bash('npm publish').blocked).toBe(true);
    expect(bash('git tag 0.4.0').blocked).toBe(true);
    expect(bash('git reset --hard HEAD~1').blocked).toBe(true);
  });

  it('blocks bypassing permissions and touching the real vault', () => {
    expect(bash('claude --dangerously-skip-permissions -p hi').blocked).toBe(true);
    expect(bash('claude --permission-mode bypassPermissions').blocked).toBe(true);
    expect(bash('cat "E:\\Documents\\Obsidian-Vault\\note.md"').blocked).toBe(true);
    expect(bash('ls /e/Documents/Obsidian-Vault').blocked).toBe(true);
    expect(bash('cat E:/Documents/Obsidian-""Vault/note.md').blocked).toBe(true);
  });

  it('blocks read tools aimed at the real vault or outside the repository', () => {
    const read = (toolName: string, toolInput: Record<string, unknown>) =>
      evaluateGuard({ autonomous: true, toolName, toolInput, repoRoot: 'E:\\Projects\\T3-Codian' }).blocked;
    expect(read('Read', { file_path: 'E:\\Documents\\Obsidian-Vault\\note.md' })).toBe(true);
    expect(read('Glob', { path: 'E:/Documents/Obsidian-Vault', pattern: '**/*.md' })).toBe(true);
    expect(read('Glob', { pattern: 'E:/Documents/Obsidian-Vault/**' })).toBe(true);
    expect(read('Grep', { path: 'E:\\Documents\\Obsidian-Vault', pattern: 'x' })).toBe(true);
    expect(read('Glob', { path: 'E:\\Documents', pattern: '**/*.md' })).toBe(true);
    expect(read('Grep', { path: 'E:\\' })).toBe(true);
    expect(read('Read', { file_path: 'C:\\Users\\someone\\notes.md' })).toBe(true);
    expect(read('Read', { file_path: 'docs/autonomous-dev/STATE.md' })).toBe(false);
    expect(read('Read', { file_path: 'E:\\Projects\\T3-Codian\\CLAUDE.md' })).toBe(false);
    expect(read('Grep', { path: '.', pattern: 'Obsidian-Vault' })).toBe(false);
    expect(read('Glob', { pattern: '**/*.md' })).toBe(false);
  });

  it('blocks quote-spliced git commands, main-branch switches and boundary writes', () => {
    expect(bash('git p""ush origin feat/x').blocked).toBe(true);
    expect(bash('git -C . p""ush').blocked).toBe(true);
    expect(bash('git switch main').blocked).toBe(true);
    expect(bash('git checkout main').blocked).toBe(true);
    expect(bash('git branch -D main').blocked).toBe(true);
    expect(bash('node -e "fs.writeFileSync(\'.claude/settings.json\',\'x\')"').blocked).toBe(true);
    expect(bash("node -e \"fs.writeFileSync('.claude\\settings.json','x')\"").blocked).toBe(true);
    expect(bash('cat > scripts/autonomous-dev/policy.mjs').blocked).toBe(true);
    expect(bash('echo x >> scripts/autonomous-dev/policy.mjs').blocked).toBe(true);
    expect(bash('rm .claude/settings.json').blocked).toBe(true);
  });

  it('allows ordinary local development commands', () => {
    expect(bash('git status --short').blocked).toBe(false);
    expect(bash('git commit -m "docs: explain push flow"').blocked).toBe(false);
    expect(bash('git switch -c feat/round-2').blocked).toBe(false);
    expect(bash('git branch --list').blocked).toBe(false);
    expect(bash('npm run test:coverage').blocked).toBe(false);
    expect(bash('node scripts/autonomous-dev/runner.mjs status').blocked).toBe(false);
    expect(bash('gh pr view 67 --json title').blocked).toBe(false);
    expect(bash('gh api repos/sido-meet/T3-Codian').blocked).toBe(false);
  });

  it('guards file writes to the real vault and the safety boundary', () => {
    expect(
      evaluateGuard({ autonomous: true, toolName: 'Write', toolInput: { file_path: 'E:\\Documents\\Obsidian-Vault\\x.md' } }).blocked,
    ).toBe(true);
    expect(
      evaluateGuard({ autonomous: true, toolName: 'Edit', toolInput: { file_path: '.claude/settings.json' } }).blocked,
    ).toBe(true);
    expect(
      evaluateGuard({ autonomous: true, toolName: 'Edit', toolInput: { file_path: 'scripts/autonomous-dev/guard-hook.mjs' } }).blocked,
    ).toBe(true);
    expect(
      evaluateGuard({ autonomous: true, toolName: 'Edit', toolInput: { file_path: 'docs/autonomous-dev/STATE.md' } }).blocked,
    ).toBe(false);
  });
});

describe('run lock', () => {
  it('rejects a second instance while the holder is alive and releases on request', () => {
    const dir = makeTempDir();
    const lockPath = join(dir, 'runner.lock');
    const first = acquireLock(lockPath, { now: dec20, pid: 111, isAlive: () => true });
    expect(first.acquired).toBe(true);
    const second = acquireLock(lockPath, { now: dec20, pid: 222, isAlive: () => true });
    expect(second.acquired).toBe(false);
    expect(second.holder?.pid).toBe(111);
    releaseLock(lockPath, 222);
    expect(existsSync(lockPath)).toBe(true);
    releaseLock(lockPath, 111);
    expect(existsSync(lockPath)).toBe(false);
  });

  it('reclaims a stale lock from a dead or old holder', () => {
    const dir = makeTempDir();
    const lockPath = join(dir, 'runner.lock');
    acquireLock(lockPath, { now: dec20, pid: 111, isAlive: () => true });
    const reclaimed = acquireLock(lockPath, { now: dec20, pid: 333, isAlive: () => false });
    expect(reclaimed.acquired).toBe(true);
    expect(reclaimed.stale).toBe(true);
    const parsed = JSON.parse(readFileSync(lockPath, 'utf8'));
    expect(parsed.pid).toBe(333);
  });

  it('reclaims a lock file with invalid content', () => {
    const dir = makeTempDir();
    const lockPath = join(dir, 'runner.lock');
    writeFileSync(lockPath, 'not json', 'utf8');
    const result = acquireLock(lockPath, { now: dec20, pid: 444, isAlive: () => true });
    expect(result.acquired).toBe(true);
    expect(result.stale).toBe(true);
  });
});

describe('buildPrompt', () => {
  it('fills the day, date and runtime placeholders', () => {
    const template = 'Day {{DAY}} on {{DATE}}. Runtime {{MAX_RUNTIME_MINUTES}}m. Attempt {{RUN_INDEX}}.';
    const prompt = buildPrompt({ template, day: 3, now: dec20, maxRuntimeMinutes: 90, runIndex: 2 });
    expect(prompt).toBe('Day 3 on 2026-12-20. Runtime 90m. Attempt 2.');
    expect(prompt).not.toContain('{{');
  });
});
