#!/usr/bin/env node
// Controlled non-interactive runner for the T3-Codian 100-day autonomous
// development plan. All policy decisions come from ./policy.mjs (unit-tested);
// this file only owns I/O, locking, process supervision and logs.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_CONFIG,
  acquireLock,
  buildClaudeArgs,
  buildPrompt,
  dayNumber,
  evaluateRun,
  extractClaudeResult,
  normalizeState,
  recordRunResult,
  releaseLock,
  toDateKey,
  validateConfig,
} from './policy.mjs';

const scriptDir = dirname(fileURLToPath(import.meta.url));
// Git Bash on Windows reports the drive letter in lowercase (`e:\...`), which
// makes vitest's v8 coverage record the same file twice and breaks per-file
// thresholds. Normalize to the uppercase drive letter for every child process.
const normalizePathCasing = (value) =>
  process.platform === 'win32' ? value.replace(/^[a-z]:/, (match) => match.toUpperCase()) : value;
const repoRoot = normalizePathCasing(resolve(scriptDir, '..', '..'));
const argv = process.argv.slice(2);
const command = argv[0] ?? 'status';
const flags = new Set(argv.filter((value) => value.startsWith('--')));
const flagValue = (name) => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
};

const workDir = normalizePathCasing(resolve(flagValue('--work-dir') ?? process.env.AUTONOMOUS_DEV_DIR ?? join(repoRoot, '.autonomous-dev')));
const configPath = normalizePathCasing(resolve(flagValue('--config') ?? process.env.AUTONOMOUS_DEV_CONFIG ?? join(scriptDir, 'config.json')));
const paths = {
  state: join(workDir, 'state.json'),
  lock: join(workDir, 'runner.lock'),
  pause: join(workDir, 'PAUSE'),
  stop: join(workDir, 'STOP'),
  logs: join(workDir, 'logs'),
};

function ensureDirs() {
  mkdirSync(workDir, { recursive: true });
  mkdirSync(paths.logs, { recursive: true });
}

function loadConfig() {
  let fileConfig = {};
  if (existsSync(configPath)) {
    fileConfig = JSON.parse(readFileSync(configPath, 'utf8'));
  }
  const config = { ...DEFAULT_CONFIG, ...fileConfig };
  const problems = validateConfig(config);
  if (problems.length > 0) {
    console.error(`[runner] invalid config at ${configPath}:\n - ${problems.join('\n - ')}`);
    process.exit(2);
  }
  return config;
}

function readState() {
  let raw = null;
  if (existsSync(paths.state)) {
    try {
      raw = JSON.parse(readFileSync(paths.state, 'utf8'));
    } catch {
      raw = null;
    }
  }
  const state = normalizeState(raw);
  state.paused = existsSync(paths.pause);
  state.stopped = existsSync(paths.stop);
  return state;
}

function saveState(state) {
  ensureDirs();
  const temp = `${paths.state}.tmp`;
  writeFileSync(temp, JSON.stringify(state, null, 2), 'utf8');
  renameSync(temp, paths.state);
}

function gitBranch() {
  const result = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : '(unknown)';
}

function killTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
  }
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // The process may already have exited.
  }
}

function runClaude(config, claudeArgs, timeoutMs) {
  return new Promise((resolvePromise) => {
    let settled = false;
    let timer;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolvePromise(value);
    };

    let child;
    try {
      child = spawn(config.claudeCommand, claudeArgs, {
        cwd: repoRoot,
        env: { ...process.env, T3_CODIAN_AUTONOMOUS: '1' },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      });
    } catch (error) {
      finish({ exitCode: null, timedOut: false, spawnError: String(error?.message ?? error), stdout: '', stderr: '', parsed: extractClaudeResult('') });
      return;
    }

    const captureLimit = 4 * 1024 * 1024;
    const append = (current, chunk) => {
      const next = current + chunk;
      return next.length > captureLimit ? next.slice(-captureLimit) : next;
    };
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let spawnError = null;

    child.stdout.on('data', (chunk) => {
      stdout = append(stdout, String(chunk));
    });
    child.stderr.on('data', (chunk) => {
      stderr = append(stderr, String(chunk));
    });
    child.on('error', (error) => {
      spawnError = error.message;
      finish({ exitCode: null, timedOut, spawnError, stdout, stderr, parsed: extractClaudeResult(stdout) });
    });
    timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeoutMs);
    child.on('close', (code) => {
      finish({ exitCode: code, timedOut, spawnError, stdout, stderr, parsed: extractClaudeResult(stdout) });
    });
  });
}

async function commandRun(config) {
  const dryRun = flags.has('--dry-run');
  ensureDirs();
  const now = new Date();
  // Dry-run is read-only: it must not take or reclaim the run lock.
  const lock = dryRun ? null : acquireLock(paths.lock, { now, staleMinutes: config.lockStaleMinutes });
  if (lock && !lock.acquired) {
    console.log(`[runner] another run is active (pid ${lock.holder?.pid ?? '?'} since ${lock.holder?.startedAt ?? '?'}); exiting without changes.`);
    return 2;
  }

  try {
    const state = readState();
    const decision = evaluateRun({ config, state, now });
    const todayKey = toDateKey(now);
    const runsToday = state.dateKey === todayKey ? state.runsToday : 0;
    const costToday = state.dateKey === todayKey ? state.costTodayUsd : 0;
    const remaining = Math.max(0, config.maxDailyBudgetUsd - costToday);
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    const logBase = join(paths.logs, `run-${stamp}`);

    const promptTemplate = readFileSync(join(scriptDir, 'prompt.md'), 'utf8');
    const prompt = buildPrompt({
      template: promptTemplate,
      day: decision.day,
      now,
      maxRuntimeMinutes: config.maxRuntimeMinutes,
      runIndex: runsToday + 1,
    });
    const claudeArgs = buildClaudeArgs({ config, prompt, remainingDailyBudgetUsd: remaining });

    if (dryRun) {
      let activeLock = null;
      if (existsSync(paths.lock)) {
        try {
          activeLock = JSON.parse(readFileSync(paths.lock, 'utf8'));
        } catch {
          activeLock = { invalid: true };
        }
      }
      const summary = {
        mode: 'dry-run',
        at: now.toISOString(),
        day: decision.day,
        date: todayKey,
        decision,
        runsToday,
        costTodayUsd: costToday,
        remainingDailyBudgetUsd: remaining,
        claudeCommand: config.claudeCommand,
        argsWithoutPrompt: claudeArgs.slice(0, -1),
        promptPreview: prompt.slice(0, 400),
        lock: activeLock ? { status: 'present (dry-run does not take or reclaim the lock)', holder: activeLock } : 'none',
        paused: existsSync(paths.pause),
        stopped: existsSync(paths.stop),
      };
      writeFileSync(`${logBase}-dry-run.json`, JSON.stringify(summary, null, 2), 'utf8');
      console.log(JSON.stringify(summary, null, 2));
      return 0;
    }

    if (!decision.allowed) {
      const summary = { at: now.toISOString(), skipped: true, reason: decision.reason, day: decision.day };
      writeFileSync(`${logBase}-skipped.json`, JSON.stringify(summary, null, 2), 'utf8');
      console.log(`[runner] skipped: ${decision.reason} (day ${decision.day})`);
      return 0;
    }
    if (remaining < 0.05) {
      const summary = { at: now.toISOString(), skipped: true, reason: 'daily-budget-exhausted' };
      writeFileSync(`${logBase}-skipped.json`, JSON.stringify(summary, null, 2), 'utf8');
      console.log('[runner] skipped: daily budget exhausted');
      return 0;
    }

    const effectiveBudget = Math.min(config.maxBudgetUsdPerRun, remaining);
    console.log(`[runner] starting round: day ${decision.day}, attempt ${runsToday + 1}, budget $${effectiveBudget.toFixed(2)}`);
    const startedAt = Date.now();
    const result = await runClaude(config, claudeArgs, config.maxRuntimeMinutes * 60_000);
    const durationMs = Date.now() - startedAt;
    const ok = !result.timedOut && result.spawnError === null && result.exitCode === 0 && !result.parsed.isError;
    const status = result.timedOut ? 'timeout' : ok ? 'success' : 'error';
    const errorText = result.timedOut
      ? `timed out after ${config.maxRuntimeMinutes} minutes`
      : (result.spawnError ?? (ok ? null : (result.parsed.text || result.stderr.slice(-1000) || 'claude exited with an error')));
    // If Claude could not report its cost (unparseable output on exit 0,
    // timeout, or non-zero exit), charge the full effective budget so an
    // unknown cost can never silently bypass the cap. Spawn failures cost 0.
    const costKnown = result.parsed.parsed;
    const chargedCost = costKnown ? result.parsed.costUsd : (result.spawnError === null ? effectiveBudget : 0);

    const nextState = recordRunResult(state, {
      config,
      now: new Date(),
      outcome: {
        ok,
        status,
        costUsd: chargedCost,
        exitCode: result.exitCode,
        durationMs,
        error: errorText,
        taskId: null,
      },
    });
    saveState(nextState);

    writeFileSync(`${logBase}.log`, `${result.stdout}\n--- STDERR ---\n${result.stderr}\n`, 'utf8');
    writeFileSync(
      `${logBase}.json`,
      JSON.stringify(
        {
          at: now.toISOString(),
          day: decision.day,
          ok,
          status,
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          durationMs,
          costUsd: chargedCost,
          costKnown,
          numTurns: result.parsed.numTurns,
          sessionId: result.parsed.sessionId,
          text: result.parsed.text.slice(0, 4000),
          stderrTail: result.stderr.slice(-2000),
          consecutiveFailures: nextState.consecutiveFailures,
          circuitBroken: nextState.circuitBroken,
          nextEligibleAt: nextState.nextEligibleAt,
        },
        null,
        2,
      ),
      'utf8',
    );

    console.log(`[runner] round finished: status=${status} exit=${result.exitCode} cost=$${chargedCost.toFixed(4)}${costKnown ? '' : ' (estimated)'} duration=${Math.round(durationMs / 1000)}s failures=${nextState.consecutiveFailures}/${config.maxConsecutiveFailures}${nextState.circuitBroken ? ' CIRCUIT-OPEN' : ''}`);
    if (result.parsed.text) {
      console.log('[runner] claude summary:\n' + result.parsed.text.slice(-2000));
    }
    return ok ? 0 : 1;
  } finally {
    if (lock) releaseLock(paths.lock, process.pid);
  }
}

function commandStatus(config) {
  const now = new Date();
  const state = readState();
  const decision = evaluateRun({ config, state, now });
  const todayKey = toDateKey(now);
  let lock = null;
  if (existsSync(paths.lock)) {
    try {
      lock = JSON.parse(readFileSync(paths.lock, 'utf8'));
    } catch {
      lock = { invalid: true };
    }
  }
  const summary = {
    at: now.toISOString(),
    day: dayNumber(config.startDate, now),
    date: todayKey,
    branch: gitBranch(),
    decision,
    runsToday: state.dateKey === todayKey ? state.runsToday : 0,
    maxRunsPerDay: config.maxRunsPerDay,
    costTodayUsd: state.dateKey === todayKey ? state.costTodayUsd : 0,
    maxDailyBudgetUsd: config.maxDailyBudgetUsd,
    totalRuns: state.totalRuns,
    totalCostUsd: state.totalCostUsd,
    consecutiveFailures: state.consecutiveFailures,
    maxConsecutiveFailures: config.maxConsecutiveFailures,
    circuitBroken: state.circuitBroken,
    paused: existsSync(paths.pause),
    stopped: existsSync(paths.stop),
    nextEligibleAt: state.nextEligibleAt,
    lastRunAt: state.lastRunAt,
    lastStatus: state.lastStatus,
    lastError: state.lastError,
    lock,
    workDir,
  };
  console.log(JSON.stringify(summary, null, 2));
  return 0;
}

function commandMarker(action, config) {
  if (!['pause', 'resume', 'stop', 'unstop', 'reset-circuit'].includes(action)) {
    console.error(`[runner] unknown command: ${command}`);
    console.error('Usage: node scripts/autonomous-dev/runner.mjs <status|pause|resume|stop|unstop|reset-circuit|run [--dry-run]>');
    return 2;
  }
  ensureDirs();
  // Emergency pause/stop markers must be writable even while a round holds
  // the lock (a round can run for up to 90 minutes). The marker file is the
  // source of truth on the next readState(); state.json is updated if we can
  // take the lock without disturbing an active run.
  if (action === 'pause' || action === 'stop') {
    writeFileSync(action === 'pause' ? paths.pause : paths.stop, new Date().toISOString(), 'utf8');
    const lock = acquireLock(paths.lock, { now: new Date(), staleMinutes: config.lockStaleMinutes });
    if (lock.acquired) {
      try {
        const state = readState();
        saveState({ ...state, ...(action === 'pause' ? { paused: true } : { stopped: true }) });
      } finally {
        releaseLock(paths.lock, process.pid);
      }
      console.log(action === 'pause'
        ? '[runner] paused. Resume with: node scripts/autonomous-dev/runner.mjs resume'
        : '[runner] stopped. Clear with: node scripts/autonomous-dev/runner.mjs unstop');
    } else {
      console.log(`[runner] ${action} marker written; an active round holds the lock, and state.json will reflect the marker on the next read.`);
    }
    return 0;
  }
  const lock = acquireLock(paths.lock, { now: new Date(), staleMinutes: config.lockStaleMinutes });
  if (!lock.acquired) {
    console.error('[runner] another run is active; refusing to change markers or state.');
    return 2;
  }
  try {
    const state = readState();
    if (action === 'resume') {
      if (existsSync(paths.pause)) rmSync(paths.pause);
      saveState({ ...state, paused: existsSync(paths.stop) });
      console.log('[runner] pause cleared.');
      return 0;
    }
    if (action === 'unstop') {
      if (existsSync(paths.stop)) rmSync(paths.stop);
      saveState({ ...state, stopped: false });
      console.log('[runner] stop marker cleared.');
      return 0;
    }
    // reset-circuit
    if (existsSync(paths.pause)) rmSync(paths.pause);
    if (existsSync(paths.stop)) rmSync(paths.stop);
    saveState({ ...state, circuitBroken: false, consecutiveFailures: 0, nextEligibleAt: null, paused: false, stopped: false });
    console.log('[runner] circuit breaker and failure streak reset.');
    return 0;
  } finally {
    releaseLock(paths.lock, process.pid);
  }
}

const config = loadConfig();
let code;
if (command === 'run') {
  code = await commandRun(config);
} else if (command === 'status') {
  code = commandStatus(config);
} else {
  code = commandMarker(command, config);
}
process.exit(code);
