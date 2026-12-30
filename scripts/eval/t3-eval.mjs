#!/usr/bin/env node
// Zero-dependency Node 22 ESM evaluation harness for T3-Codian (t3-codian-eval/v1).
// Pure helpers are exported for unit tests; the CLI entry is guarded by isMainModule().

import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, win32 } from 'node:path';
import { pathToFileURL } from 'node:url';

const SCHEMA = 't3-codian-eval/v1';
const HARNESS_VERSION = 't3-codian-eval/v1';
const DEFAULT_PROVIDER = 'codex';
const DEFAULT_MODEL = 'minimax-cn/MiniMax-M3.1-Flash';
const DEFAULT_SCENARIOS = ['kv-cache', 'tool-approval'];
const ALLOWED_SCENARIOS = new Set([...DEFAULT_SCENARIOS, 'context-pack']);
const DEFAULT_TIMEOUT_MS = 120000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 600000;
const REQUIRED_SCOPES = ['orchestration:read', 'orchestration:operate'];
const KV_MARKER = 'KV-MARKER-7421';
const KV_TURN1_MARKER = 'EVAL-TURN-1';
const TOOL_MARKER = 'T3-CODIAN-TOOL-OK';
const KV_TURN1_PROMPT = 'Remember this token for my next message: KV-MARKER-7421. Reply with exactly: EVAL-TURN-1';
const KV_TURN2_PROMPT = 'What token did I ask you to remember? Reply with the token only.';
const TOOL_PROMPT = 'Use the shell tool to run exactly this command: echo T3-CODIAN-TOOL-OK . Then reply with only the command output.';
const ACTIVE_RUN_STATUSES = new Set(['preparing', 'queued', 'starting', 'running', 'waiting']);
const SENSITIVE_KEYS = 'wsTicket|ticket|token|access_token|subject_token|refresh_token|pairingCode|pairingUrl|secret|dpop|code';
const ALLOWLIST_COMMAND_RE =
  /^(?:"[A-Za-z]:\\[^"<>|&;`$%!^\r\n*?]+\\pwsh\.exe"|pwsh(?:\.exe)?) -Command 'echo T3-CODIAN-TOOL-OK'$/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const TOOL_REQUIRED_CHECKS = [
  'approvalObserved',
  'commandHarmless',
  'decisionAccepted',
  'requestsAnswered',
  'commandCompleted',
  'replyContainsMarker',
  'runCompleted',
  'usageCachedReported',
];
/** Manual cleanup hints attached to the final report object for stdout display. */
const reportHints = new WeakMap();

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

/**
 * @param {unknown} value
 * @returns {Record<string, unknown>}
 */
function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? /** @type {Record<string, unknown>} */ (value)
    : {};
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function str(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function finiteNum(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function delay(ms) {
  return new Promise(resolveDelay => {
    setTimeout(resolveDelay, Math.max(0, ms));
  });
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  return String(error ?? 'unknown error');
}

/**
 * @param {string} text
 * @param {number} max
 * @returns {string}
 */
function truncateText(text, max) {
  if (typeof text !== 'string') return '';
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 3))}...`;
}

/**
 * @param {string} value
 * @returns {string}
 */
function normalizePathForCompare(value) {
  let out = value.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (process.platform === 'win32') out = out.toLowerCase();
  return out;
}

/**
 * @param {string} name
 * @returns {string}
 */
function stampForFile(name) {
  return `${name}-${Date.now()}`;
}

/**
 * @param {string} provider
 * @param {string} model
 * @returns {string}
 */
function quotaNoticeFor(provider, model) {
  return `This evaluation calls ${model} through the local T3 "${provider}" provider and consumes the user's provider quota (user-requested). `
    + 'The harness only talks to the loopback T3 server and never reads or stores provider API keys.';
}

class EvalError extends Error {
  /**
   * @param {string} code
   * @param {string} [detail]
   */
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'EvalError';
    this.code = code;
    this.detail = detail ?? '';
  }
}

class EvalUsageError extends Error {
  /**
   * @param {string} message
   */
  constructor(message) {
    super(message);
    this.name = 'EvalUsageError';
    this.code = 'usage';
    this.exitCode = 2;
  }
}

/**
 * @param {string} code
 * @param {string} [detail]
 * @returns {EvalError}
 */
function evalError(code, detail) {
  return new EvalError(code, detail);
}

// ---------------------------------------------------------------------------
// Main-module guard (case-insensitive on Windows because Git Bash lowercases drive letters)
// ---------------------------------------------------------------------------

/**
 * @param {string} moduleUrl
 * @param {string} candidateUrl
 * @param {string} [platform]
 * @returns {boolean}
 */
export function urlsMatch(moduleUrl, candidateUrl, platform = process.platform) {
  if (typeof moduleUrl !== 'string' || typeof candidateUrl !== 'string') return false;
  if (candidateUrl === moduleUrl) return true;
  return platform === 'win32' && candidateUrl.toLowerCase() === moduleUrl.toLowerCase();
}

/**
 * @param {string} [moduleUrl]
 * @param {string} [argv1]
 * @param {string} [platform]
 * @returns {boolean}
 */
export function isMainModule(moduleUrl = import.meta.url, argv1 = process.argv[1], platform = process.platform) {
  if (typeof argv1 !== 'string' || argv1.length === 0) return false;
  return urlsMatch(moduleUrl, pathToFileURL(resolve(argv1)).href, platform);
}

// ---------------------------------------------------------------------------
// Argument parsing
// ---------------------------------------------------------------------------

/**
 * @typedef {Object} EvalConfig
 * @property {boolean} help
 * @property {boolean} dryRun
 * @property {boolean} selfTest
 * @property {string} provider
 * @property {string} model
 * @property {string[]} scenarios
 * @property {string | null} out
 * @property {number} timeoutMs
 */

const VALUE_FLAGS = new Map([
  ['--provider', 'provider'],
  ['--model', 'model'],
  ['--scenarios', 'scenarios'],
  ['--out', 'out'],
  ['--timeout-ms', 'timeoutMs'],
]);
const BOOLEAN_FLAGS = new Map([
  ['--dry-run', 'dryRun'],
  ['--self-test', 'selfTest'],
  ['--help', 'help'],
]);

/**
 * Parses CLI arguments. Throws EvalUsageError (exitCode 2) on unknown flags, missing values, bad values,
 * or conflicting flag combinations.
 * @param {string[]} argv
 * @returns {EvalConfig}
 */
export function parseEvalArgs(argv) {
  if (!Array.isArray(argv)) throw new EvalUsageError('arguments must be an array');
  /** @type {Map<string, string>} */
  const values = new Map();
  let help = false;
  let dryRun = false;
  let selfTest = false;
  let flagCount = 0;

  const setBool = (name) => {
    flagCount += 1;
    if (name === 'help') help = true;
    else if (name === 'dryRun') dryRun = true;
    else if (name === 'selfTest') selfTest = true;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (typeof arg !== 'string') throw new EvalUsageError('arguments must be strings');
    if (!arg.startsWith('--')) throw new EvalUsageError(`unexpected argument: ${redactSensitiveText(arg)}`);
    const eq = arg.indexOf('=');
    const name = eq >= 0 ? arg.slice(0, eq) : arg;
    const inline = eq >= 0 ? arg.slice(eq + 1) : undefined;

    if (BOOLEAN_FLAGS.has(name)) {
      if (inline !== undefined) throw new EvalUsageError(`${name} does not take a value`);
      setBool(BOOLEAN_FLAGS.get(name));
      continue;
    }
    if (!VALUE_FLAGS.has(name)) throw new EvalUsageError(`unknown flag: ${name}`);
    flagCount += 1;
    let value;
    if (inline !== undefined) {
      value = inline;
    } else {
      const next = argv[i + 1];
      if (typeof next !== 'string' || next.startsWith('--')) {
        throw new EvalUsageError(`missing value for ${name}`);
      }
      value = next;
      i += 1;
    }
    if (typeof value !== 'string' || value.trim() === '') {
      throw new EvalUsageError(`empty value for ${name}`);
    }
    const key = /** @type {string} */ (VALUE_FLAGS.get(name));
    const previous = values.get(key);
    if (previous !== undefined && previous !== value) {
      throw new EvalUsageError(`conflicting values for ${name}`);
    }
    values.set(key, value);
  }

  if (help && flagCount > 1) throw new EvalUsageError('--help cannot be combined with other flags');
  if (dryRun && selfTest) throw new EvalUsageError('--dry-run and --self-test cannot be combined');

  const providerRaw = values.get('provider');
  const provider = providerRaw === undefined ? DEFAULT_PROVIDER : providerRaw.trim();
  if (!provider || provider.length > 200 || /\s/.test(provider) || hasControlChars(provider)) {
    throw new EvalUsageError('--provider must be a non-empty single-token value');
  }

  const modelRaw = values.get('model');
  const model = modelRaw === undefined ? DEFAULT_MODEL : modelRaw.trim();
  if (!model || model.length > 200 || hasControlChars(model)) {
    throw new EvalUsageError('--model must be a non-empty value');
  }

  const scenariosRaw = values.get('scenarios');
  /** @type {string[]} */
  let scenarios;
  if (scenariosRaw === undefined) {
    scenarios = [...DEFAULT_SCENARIOS];
  } else {
    const parts = scenariosRaw.split(',').map(part => part.trim());
    if (parts.length === 0 || parts.some(part => part.length === 0)) {
      throw new EvalUsageError('--scenarios contains an empty scenario name');
    }
    scenarios = [];
    for (const part of parts) {
      if (!ALLOWED_SCENARIOS.has(part)) {
        throw new EvalUsageError(`unknown scenario: ${part} (allowed: ${[...ALLOWED_SCENARIOS].join(', ')})`);
      }
      if (!scenarios.includes(part)) scenarios.push(part);
    }
  }

  let timeoutMs = DEFAULT_TIMEOUT_MS;
  const timeoutRaw = values.get('timeoutMs');
  if (timeoutRaw !== undefined) {
    if (!/^\d+$/.test(timeoutRaw)) {
      throw new EvalUsageError('--timeout-ms must be an integer between 1000 and 600000');
    }
    timeoutMs = Number(timeoutRaw);
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
      throw new EvalUsageError('--timeout-ms must be an integer between 1000 and 600000');
    }
  }

  const outRaw = values.get('out');
  const out = outRaw === undefined ? null : outRaw.trim();
  if (out !== null && (out === '' || hasControlChars(out))) {
    throw new EvalUsageError('--out must be a non-empty path');
  }

  return { help, dryRun, selfTest, provider, model, scenarios, out, timeoutMs };
}

// ---------------------------------------------------------------------------
// Redaction
// ---------------------------------------------------------------------------

/**
 * Redacts bearer/DPoP tokens, websocket tickets, auth keys in query strings and JSON,
 * and any explicitly supplied secret literals.
 * @param {string} text
 * @param {string[]} [secrets]
 * @returns {string}
 */
export function redactSensitiveText(text, secrets = []) {
  let out = typeof text === 'string' ? text : String(text ?? '');
  const list = Array.isArray(secrets) ? secrets : [secrets];
  for (const secret of list) {
    if (typeof secret !== 'string' || secret.length < 3) continue;
    const variants = new Set([secret]);
    try {
      variants.add(encodeURIComponent(secret));
    } catch {
      /* ignore encoding errors */
    }
    for (const variant of variants) {
      if (variant) out = out.split(variant).join('[REDACTED]');
    }
  }
  out = out.replace(/\b(Bearer|DPoP)\s+[^\s"'`<>?&]+/gi, '$1 [REDACTED]');
  out = out.replace(
    new RegExp(`([?&]|\\b)((?:${SENSITIVE_KEYS})=)[^&\\s#"']+`, 'gi'),
    '$1$2[REDACTED]',
  );
  out = out.replace(
    new RegExp(`([?&]|\\b)((?:${SENSITIVE_KEYS}))%3D[^&\\s#"']+`, 'gi'),
    '$1$2%3D[REDACTED]',
  );
  out = out.replace(
    new RegExp(`("(?:${SENSITIVE_KEYS})"\\s*:\\s*")[^"]+(")`, 'gi'),
    '$1[REDACTED]$2',
  );
  out = out.replace(
    new RegExp(`(\\\\"(?:${SENSITIVE_KEYS})\\\\"\\s*:\\s*\\\\")[^"\\\\]+(\\\\")`, 'gi'),
    '$1[REDACTED]$2',
  );
  out = out.replace(
    new RegExp(`(\\b(?:${SENSITIVE_KEYS})\\b\\s*[:=]\\s*)(?!\\[REDACTED\\])[^\\s"'\`,;&})\\]]+`, 'gi'),
    '$1[REDACTED]',
  );
  return out;
}

/**
 * @param {unknown} value
 * @param {string[]} secrets
 * @returns {unknown}
 */
function redactValue(value, secrets) {
  if (typeof value === 'string') return redactSensitiveText(value, secrets);
  if (Array.isArray(value)) return value.map(item => redactValue(item, secrets));
  if (value && typeof value === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      out[redactSensitiveText(key, secrets)] = redactValue(item, secrets);
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Pure domain helpers
// ---------------------------------------------------------------------------

/**
 * @param {string} origin
 * @returns {boolean}
 */
export function isLoopbackOrigin(origin) {
  if (typeof origin !== 'string' || origin.trim() === '') return false;
  try {
    const url = new URL(origin);
    return (
      url.protocol === 'http:'
      && LOOPBACK_HOSTS.has(url.hostname)
      && !url.username
      && !url.password
      && url.pathname === '/'
      && !url.search
      && !url.hash
    );
  } catch {
    return false;
  }
}

/**
 * Computes cachedInputTokens / inputTokens rounded to 4 decimals, or null when input is unavailable.
 * Accepts either a usage object or two positional numbers (cached, input).
 * @param {number | Record<string, unknown> | null | undefined} cachedOrUsage
 * @param {number} [inputTokens]
 * @returns {number | null}
 */
export function cacheHitRatio(cachedOrUsage, inputTokens) {
  let cached;
  let input;
  let usageStatus = null;
  if (cachedOrUsage !== null && typeof cachedOrUsage === 'object') {
    const usage = record(cachedOrUsage);
    cached = finiteNum(usage.cachedInputTokens ?? usage.cached);
    input = finiteNum(usage.inputTokens ?? usage.input);
    usageStatus = typeof usage.usageStatus === 'string' ? usage.usageStatus.trim().toLowerCase() : null;
  } else {
    cached = finiteNum(cachedOrUsage);
    input = finiteNum(inputTokens);
  }
  if (
    cached === null
    || input === null
    || !Number.isSafeInteger(cached)
    || !Number.isSafeInteger(input)
    || input <= 0
    || cached < 0
    || cached > input
    || (usageStatus !== null && usageStatus !== 'complete')
  ) return null;
  return Math.round((cached / input) * 10000) / 10000;
}

/**
 * @param {string} command
 * @returns {boolean}
 */
function hasControlChars(command) {
  for (const ch of command) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) return true;
  }
  return false;
}

/**
 * Allowlist-first safety check for shell approval commands. Only the exact canonical
 * pwsh -Command 'echo T3-CODIAN-TOOL-OK' shape is accepted; everything else is rejected.
 * @param {unknown} command
 * @returns {{ harmless: boolean, reason: string }}
 */
export function harmlessApprovalCommand(command) {
  if (typeof command !== 'string') return { harmless: false, reason: 'not-allowlisted' };
  if (command.length === 0 || command.length > 256) return { harmless: false, reason: 'not-allowlisted' };
  if (hasControlChars(command)) return { harmless: false, reason: 'not-allowlisted' };
  if (/(^|[\\/"\s])\.\.([\\/"\s]|$)/.test(command)) return { harmless: false, reason: 'not-allowlisted' };
  if (!ALLOWLIST_COMMAND_RE.test(command)) return { harmless: false, reason: 'not-allowlisted' };
  return { harmless: true, reason: 'allowlisted-echo' };
}

/**
 * @param {unknown} ref
 * @returns {string | null}
 */
function nativeRefKey(ref) {
  if (typeof ref === 'string' && ref.length > 0) return ref;
  const obj = record(ref);
  const driver = str(obj.driver) ?? str(obj.provider) ?? '';
  const nativeId = str(obj.nativeId) ?? str(obj.nativeItemId) ?? str(obj.itemId) ?? str(obj.id);
  if (!nativeId) return null;
  return `${driver}:${nativeId}`;
}

/**
 * @param {unknown} item
 * @returns {string | null}
 */
function commandFromItem(item) {
  const obj = record(item);
  const input = record(obj.input);
  const candidates = [
    obj.command,
    typeof obj.input === 'string' ? obj.input : undefined,
    input.command,
    input.cmd,
    obj.detail,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) return candidate;
  }
  return null;
}

/**
 * Extracts the shell command associated with a runtime approval request without stripping or
 * normalizing raw line breaks. Precedence:
 * 1. raw runtime-request payload command fields (`source: 'runtime-request'`);
 * 2. if an approval_request item exists for the request, the unique command_execution linked by
 *    matching nativeItemRef (`source: 'turn-item:nativeItemRef'`) - otherwise unresolved, never
 *    falling through to heuristics;
 * 3. only when no approval_request item exists and exactly one command_execution item is present
 *    (`source: 'turn-item:single-command'`).
 * @param {Record<string, unknown>} requestPayload
 * @param {unknown[] | Map<string, unknown>} [turnItems]
 * @returns {{ command: string | null, raw: string | null, cwd: null, source: string | null }}
 */
export function extractApprovalCommand(requestPayload, turnItems = []) {
  const req = record(requestPayload);
  const detail = record(req.detail);
  const detailInput = record(detail.input);
  const detailParams = record(detail.params);
  const directCandidates = [
    detail.command,
    req.command,
    detailInput.command,
    detailInput.cmd,
    detailParams.command,
    detailParams.cmd,
  ];
  for (const candidate of directCandidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return { command: candidate, raw: candidate, cwd: null, source: 'runtime-request' };
    }
  }

  const items = turnItems instanceof Map
    ? [...turnItems.values()].map(record)
    : (Array.isArray(turnItems) ? turnItems.map(record) : []);
  const requestId = str(req.id) ?? str(req.requestId);
  const requestTurnItemId = str(req.turnItemId);
  const requestNativeRef = nativeRefKey(req.nativeItemRef);
  const approval = items.find(item => {
    if (item.type !== 'approval_request') return false;
    if (requestId && str(item.requestId) === requestId) return true;
    if (requestTurnItemId && str(item.id) === requestTurnItemId) return true;
    if (requestNativeRef && nativeRefKey(item.nativeItemRef) === requestNativeRef) return true;
    return false;
  });

  const commandItems = items.filter(item => item.type === 'command_execution');

  if (approval) {
    const approvalRef = nativeRefKey(approval.nativeItemRef);
    if (!approvalRef) return { command: null, raw: null, cwd: null, source: null };
    const linked = commandItems.filter(item => nativeRefKey(item.nativeItemRef) === approvalRef);
    if (linked.length !== 1) return { command: null, raw: null, cwd: null, source: null };
    const text = commandFromItem(linked[0]);
    if (!text) return { command: null, raw: null, cwd: null, source: null };
    return { command: text, raw: text, cwd: null, source: 'turn-item:nativeItemRef' };
  }

  if (commandItems.length === 1) {
    const text = commandFromItem(commandItems[0]);
    if (text) return { command: text, raw: text, cwd: null, source: 'turn-item:single-command' };
  }

  return { command: null, raw: null, cwd: null, source: null };
}

/**
 * @typedef {Object} TtftResult
 * @property {number | null} ttftMs
 * @property {'stream' | 'final' | 'none'} ttftSource
 * @property {boolean} streamed
 * @property {string} reply
 */

/**
 * Derives TTFT and the latest assistant reply from received events (assistant_message turn items and
 * message.updated/created events). Stream TTFT uses the first non-empty assistant_message text.
 * @param {unknown[]} events
 * @param {number | string} [dispatchAt]
 * @returns {TtftResult}
 */
export function ttftFromEvents(events, dispatchAt = 0) {
  const dispatch = typeof dispatchAt === 'string'
    ? Date.parse(dispatchAt)
    : (typeof dispatchAt === 'number' && Number.isFinite(dispatchAt) ? dispatchAt : 0);
  const dispatchMs = Number.isFinite(dispatch) ? dispatch : 0;
  let firstItemAt = null;
  let sawAssistantItem = false;
  let firstItemText = '';
  let itemCount = 0;
  let sawStreaming = false;
  let sawGrowth = false;
  const seenEventKeys = new Set();
  let firstFinalAt = null;
  let sawFinalMessage = false;
  let latestAssistant = '';

  const list = Array.isArray(events) ? events : [];
  for (const entry of list) {
    const e = record(entry);
    const atRaw = e.at ?? e.timestamp ?? e.receivedAt ?? e.localAt;
    const parsedAt = typeof atRaw === 'number'
      ? atRaw
      : (typeof atRaw === 'string' ? Date.parse(atRaw) : Number.NaN);
    const hasAt = Number.isFinite(parsedAt);
    const at = hasAt ? parsedAt : dispatchMs;
    if (hasAt && at < dispatchMs) continue;
    const nestedEvent = record(e.event);
    const type = str(e.type) ?? str(nestedEvent.type);
    const payload = e.payload !== undefined
      ? record(e.payload)
      : (nestedEvent.payload !== undefined ? record(nestedEvent.payload) : (e.item !== undefined ? record(e.item) : record(e)));
    const eventId = str(e.id) ?? str(nestedEvent.id);
    const payloadId = str(payload.id) ?? str(payload.messageId);
    const textKey = typeof payload.text === 'string' ? payload.text : '';
    const eventKey = eventId ?? [type, payloadId ?? '', textKey, String(payload.streaming ?? '')].join(':');
    if (seenEventKeys.has(eventKey)) continue;
    seenEventKeys.add(eventKey);

    if (type === 'turn-item.updated' && payload.type === 'assistant_message') {
      if (payload.textOmitted === true) continue;
      const text = typeof payload.text === 'string' ? payload.text : '';
      if (!text.trim()) continue;
      sawAssistantItem = true;
      itemCount += 1;
      if (payload.streaming === true) sawStreaming = true;
      if (firstItemAt === null) {
        if (hasAt) firstItemAt = at;
        firstItemText = text;
      } else if (text.length > firstItemText.length) {
        sawGrowth = true;
      }
      latestAssistant = text;
    } else if ((type === 'message.updated' || type === 'message.created') && payload.role === 'assistant') {
      const text = typeof payload.text === 'string' ? payload.text : '';
      if (!text.trim()) continue;
      sawFinalMessage = true;
      if (firstFinalAt === null && hasAt) firstFinalAt = at;
      latestAssistant = text;
    }
  }

  if (sawAssistantItem) {
    const streamed = sawStreaming || itemCount > 1 || sawGrowth || latestAssistant.length > firstItemText.length;
    return {
      ttftMs: firstItemAt === null ? null : Math.max(0, firstItemAt - dispatchMs),
      ttftSource: 'stream',
      streamed,
      reply: latestAssistant,
    };
  }
  if (sawFinalMessage) {
    return {
      ttftMs: firstFinalAt === null ? null : Math.max(0, firstFinalAt - dispatchMs),
      ttftSource: 'final',
      streamed: false,
      reply: latestAssistant,
    };
  }
  return { ttftMs: null, ttftSource: 'none', streamed: false, reply: latestAssistant };
}

// ---------------------------------------------------------------------------
// Report summary
// ---------------------------------------------------------------------------

/**
 * @param {unknown} value
 * @returns {string}
 */
function fmt(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function oneLine(value) {
  return fmt(value).replace(/\r/g, '\\r').replace(/\n/g, '\\n');
}

/**
 * Renders a redacted, human-readable summary for stdout.
 * @param {Record<string, unknown>} report
 * @param {string | null} [reportPath]
 * @returns {string}
 */
export function summarizeReport(report, reportPath = null) {
  const r = record(report);
  const lines = [];
  lines.push(`${SCHEMA} ok=${fmt(r.ok)}`);
  const server = record(r.server);
  lines.push(`server: ${fmt(server.origin)} (${fmt(server.serverVersion)}, protocol ${fmt(server.orchestrationProtocolVersion)})`);
  const config = record(r.config);
  const scenariosCfg = Array.isArray(config.scenarios) ? config.scenarios : [];
  lines.push(
    `config: provider=${fmt(config.provider)} model=${fmt(config.model)} `
    + `scenarios=${scenariosCfg.join(',')} timeoutMs=${fmt(config.timeoutMs)}`,
  );
  lines.push(
    'note: ttftMs = dispatch -> first non-empty assistant_message event; ttftSource=stream|final|none; '
    + 'streamed=false means the reply arrived without incremental updates (ttftMs approximates response latency, '
    + 'not token-level TTFT); ratio = cachedInputTokens / inputTokens',
  );
  if (r.error) lines.push(`error: ${fmt(r.error)}`);

  const scenarios = Array.isArray(r.scenarios) ? r.scenarios.map(record) : [];
  for (const scenario of scenarios) {
    const name = fmt(scenario.name);
    lines.push(
      `[${name}] ${scenario.ok === true ? 'PASS' : 'FAIL'} thread=${fmt(scenario.threadId)} `
      + `durationMs=${fmt(scenario.durationMs)} error=${fmt(scenario.error)}`,
    );
    if (Array.isArray(scenario.turns)) {
      for (const rawTurn of scenario.turns) {
        const turn = record(rawTurn);
        const usage = record(record(turn.providerTurn).tokenUsage);
        const checks = record(turn.checks);
        lines.push(
          `turn${fmt(turn.index)}: ` + (turn.context ? `${fmt(record(turn.context).label)} ` : '')
          + `status=${fmt(turn.runStatus)} ttftMs=${fmt(turn.ttftMs)} `
          + `ttftSource=${fmt(turn.ttftSource)} streamed=${fmt(turn.streamed)} totalMs=${fmt(turn.totalMs)} `
          + `inputTokens=${fmt(usage.inputTokens)} cachedInputTokens=${fmt(usage.cachedInputTokens)} `
          + `cacheHitRatio=${fmt(turn.cacheHitRatio)} replyOK=${fmt(checks.replyExpected)}`,
        );
      }
      const checks = record(scenario.checks);
      if (scenario.name === 'context-pack') {
        lines.push(`checks: turnsCompleted=${fmt(checks.turnsCompleted)} sourceReplies=${fmt(checks.sourceReplies)} noTools=${fmt(checks.noTools)}`);
        continue;
      }
      lines.push(
        `checks: turnsCompleted=${fmt(checks.turnsCompleted)} turn1Reply=${fmt(checks.turn1Reply)} `
        + `turn2Marker=${fmt(checks.turn2Marker)} turn2CacheHit=${fmt(checks.turn2CacheHit)}`,
      );
    } else if (scenario.name === 'tool-approval') {
      const approval = record(scenario.approval);
      const execution = record(scenario.commandExecution);
      const providerTurn = record(scenario.providerTurn);
      const usage = record(providerTurn.tokenUsage);
      const turnUsage = record(scenario.turnTokenUsage);
      lines.push(
        `approval: observed=${fmt(approval.observed)} decision=${fmt(approval.decision)} `
        + `resolvedDecision=${fmt(approval.resolvedDecision)} approvalLatencyMs=${fmt(approval.approvalLatencyMs)} `
        + `resolveLatencyMs=${fmt(approval.approvalResolveLatencyMs)} `
        + `commandSource=${fmt(approval.commandSource)} command="${oneLine(approval.command)}"`,
      );
      lines.push(
        `tool: commandStatus=${fmt(execution.status)} outputContainedMarker=${fmt(execution.outputContainsMarker)} `
        + `ttftMs=${fmt(scenario.ttftMs)} ttftSource=${fmt(scenario.ttftSource)} streamed=${fmt(scenario.streamed)} `
        + `totalMs=${fmt(scenario.totalMs)}`,
      );
      lines.push(
        `usage: providerTurn input=${fmt(usage.inputTokens)} cached=${fmt(usage.cachedInputTokens)} `
        + `ratio=${fmt(scenario.cacheHitRatio)} ; aggregate input=${fmt(turnUsage.inputTokens)} `
        + `cached=${fmt(turnUsage.cachedInputTokens)} ratio=${fmt(scenario.turnAggregateCacheHitRatio)}`,
      );
      const checks = record(scenario.checks);
      lines.push(
        `checks: approvalObserved=${fmt(checks.approvalObserved)} commandHarmless=${fmt(checks.commandHarmless)} `
        + `decisionAccepted=${fmt(checks.decisionAccepted)} requestsAnswered=${fmt(checks.requestsAnswered)} `
        + `commandCompleted=${fmt(checks.commandCompleted)} replyContainsMarker=${fmt(checks.replyContainsMarker)} `
        + `runCompleted=${fmt(checks.runCompleted)} usageCachedReported=${fmt(checks.usageCachedReported)}`,
      );
    }
  }

  const cleanup = record(r.cleanup);
  const cleanupErrors = Array.isArray(cleanup.errors) ? cleanup.errors : [];
  lines.push(
    `cleanup: projectRemoved=${fmt(cleanup.projectRemoved)} projectVerified=${fmt(cleanup.projectVerified)} `
    + `sessionRevoked=${fmt(cleanup.sessionRevoked)} sessionVerified=${fmt(cleanup.sessionVerified)} `
    + `tempDirRemoved=${fmt(cleanup.tempDirRemoved)} errors=${cleanupErrors.length}`,
  );
  if (cleanupErrors.length > 0) {
    lines.push(`cleanup-errors: ${cleanupErrors.map(oneLine).join('; ')}`);
  }
  if (typeof r.quotaNotice === 'string' && r.quotaNotice) {
    lines.push(`quota: ${r.quotaNotice}`);
  }
  const path = reportPath ?? (typeof r.reportPath === 'string' ? r.reportPath : null);
  lines.push(`report: ${path ? path : '(not written)'}`);
  return redactSensitiveText(lines.join('\n'));
}

// ---------------------------------------------------------------------------
// Windows-safe T3 CLI invocation
// ---------------------------------------------------------------------------

/**
 * @param {string} executable
 * @param {string[]} args
 * @param {string} [platform]
 * @param {string} [commandProcessor]
 * @returns {{ executable: string, args: string[], verbatim: boolean }}
 */
function cliInvocation(executable, args, platform = process.platform, commandProcessor = process.env.ComSpec) {
  if (platform !== 'win32' || !/\.(cmd|bat)$/i.test(executable)) {
    return { executable, args, verbatim: false };
  }
  if (!win32.isAbsolute(executable) || [executable, ...args].some(arg => /["%&|<>^!\r\n]/.test(arg))) {
    throw new Error('t3 CLI path or arguments contain characters unsupported by the Windows batch wrapper.');
  }
  const quoted = [executable, ...args].map(arg => `"${arg}"`).join(' ');
  const processor = commandProcessor && commandProcessor.trim()
    ? commandProcessor
    : win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe');
  return {
    executable: processor,
    args: ['/d', '/v:off', '/s', '/c', `"${quoted}"`],
    verbatim: true,
  };
}

/**
 * @typedef {Object} CliResult
 * @property {number | null} code
 * @property {string} stdout
 * @property {string} stderr
 * @property {boolean} timedOut
 * @property {boolean} error
 */

/**
 * Runs the t3 CLI without a shell. Never includes raw stdout/stderr in thrown errors.
 * @param {string} executable
 * @param {string[]} args
 * @param {{ timeoutMs?: number, baseDir?: string | null }} [options]
 * @returns {Promise<CliResult>}
 */
function runT3(executable, args, options = {}) {
  const timeoutMs = options.timeoutMs ?? 20000;
  const fullArgs = options.baseDir ? [...args, '--base-dir', options.baseDir] : args;
  let invocation;
  try {
    invocation = cliInvocation(executable, fullArgs);
  } catch {
    return Promise.resolve({ code: null, stdout: '', stderr: '', timedOut: false, error: true });
  }
  return new Promise(resolveRun => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let finished = false;
    let child;
    try {
      child = spawn(invocation.executable, invocation.args, {
        windowsHide: true,
        windowsVerbatimArguments: invocation.verbatim,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      resolveRun({ code: null, stdout: '', stderr: '', timedOut: false, error: true });
      return;
    }
    const finish = (code, spawnError = false) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolveRun({ code, stdout, stderr, timedOut, error: spawnError });
    };
    const killTree = () => {
      const pid = child.pid;
      if (!pid) return;
      if (process.platform === 'win32') {
        const taskkill = win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
        spawnSync(taskkill, ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
      }
      try {
        child.kill();
      } catch {
        /* ignore kill failures */
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      stdout += chunk;
      if (stdout.length > 4_000_000) {
        stdout = stdout.slice(0, 4_000_000);
        killTree();
      }
    });
    child.stderr.on('data', chunk => {
      stderr += chunk;
      if (stderr.length > 100_000) stderr = stderr.slice(0, 100_000);
    });
    child.once('error', () => finish(null, true));
    child.once('close', code => finish(typeof code === 'number' ? code : null));
  });
}

/**
 * @returns {string}
 */
function locateT3Cli() {
  const home = homedir();
  const env = process.env;
  const candidates = process.platform === 'win32'
    ? [join(home, '.t3', 'bin', 't3.cmd'), join(home, '.t3', 'bin', 't3.exe')]
    : [join(home, '.local', 'bin', 't3'), '/usr/local/bin/t3', '/opt/homebrew/bin/t3'];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  const pathVar = env.PATH ?? env.Path ?? '';
  const sep = process.platform === 'win32' ? ';' : ':';
  const names = process.platform === 'win32' ? ['t3.cmd', 't3.exe'] : ['t3'];
  for (const dir of pathVar.split(sep).filter(Boolean)) {
    for (const name of names) {
      const full = join(dir, name);
      if (existsSync(full)) return full;
    }
  }
  return 't3';
}

/**
 * @returns {string}
 */
function resolveT3Home() {
  const envHome = process.env.T3CODE_HOME;
  if (typeof envHome === 'string' && envHome.trim() !== '' && isAbsolute(envHome)) return envHome;
  return join(homedir(), '.t3');
}

/**
 * @returns {string | null}
 */
function resolveBaseDir() {
  const envHome = process.env.T3CODE_HOME;
  if (typeof envHome === 'string' && envHome.trim() !== '' && isAbsolute(envHome)) return envHome;
  return null;
}

// ---------------------------------------------------------------------------
// Origin discovery + HTTP helpers
// ---------------------------------------------------------------------------

/**
 * @param {string} origin
 * @param {string} path
 * @param {{ method?: string, token?: string | null, headers?: Record<string, string>, timeoutMs?: number, orchestration?: boolean }} [options]
 * @returns {Promise<Response>}
 */
function httpFetch(origin, path, options = {}) {
  const headers = { ...(options.headers ?? {}) };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.orchestration) headers['x-t3-orchestration-protocol'] = '2';
  return fetch(new URL(path, origin), {
    method: options.method ?? 'GET',
    headers,
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(options.timeoutMs ?? 10000),
  });
}

/**
 * @returns {{ origin: string, serverVersion: string | null, orchestrationProtocolVersion: number }}
 */
async function discoverRuntimeOrigin() {
  const home = resolveT3Home();
  const candidates = [
    join(home, 'userdata', 'server-runtime.json'),
    join(home, 'userdata', 'dev', 'server-runtime.json'),
  ];
  const runtimePath = candidates.find(candidate => existsSync(candidate));
  if (!runtimePath) throw evalError('server-not-found', 'server-runtime.json not found');
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(runtimePath, 'utf8'));
  } catch {
    throw evalError('server-runtime-invalid', 'server-runtime.json is not valid JSON');
  }
  const runtime = record(parsed);
  const originValue = str(runtime.origin);
  if (!originValue) throw evalError('server-not-found', 'server-runtime.json has no origin');
  if (!isLoopbackOrigin(originValue)) {
    throw evalError('non-loopback-origin', 'origin is not a loopback http origin');
  }
  const origin = new URL(originValue).origin;
  let res;
  try {
    res = await httpFetch(origin, '/.well-known/t3/environment', { timeoutMs: 5000 });
  } catch (error) {
    throw evalError('server-unreachable', `environment probe failed: ${redactSensitiveText(errorMessage(error))}`);
  }
  if (!res.ok) throw evalError('server-unreachable', `environment probe HTTP ${res.status}`);
  let descriptorRaw;
  try {
    descriptorRaw = await res.json();
  } catch {
    throw evalError('server-unreachable', 'environment descriptor is not JSON');
  }
  const descriptor = record(descriptorRaw);
  if (descriptor.orchestrationProtocolVersion !== 2) {
    throw evalError('protocol-mismatch', `orchestrationProtocolVersion=${String(descriptor.orchestrationProtocolVersion)}`);
  }
  return {
    origin,
    serverVersion: str(descriptor.serverVersion),
    orchestrationProtocolVersion: 2,
  };
}

/**
 * @param {string} origin
 * @param {string} token
 * @returns {Promise<void>}
 */
async function verifyAuthSession(origin, token) {
  let res;
  try {
    res = await httpFetch(origin, '/api/auth/session', { token, timeoutMs: 5000 });
  } catch (error) {
    throw evalError('auth-preflight-failed', `session preflight failed: ${redactSensitiveText(errorMessage(error))}`);
  }
  if (res.status !== 200) throw evalError('auth-preflight-failed', `session preflight HTTP ${res.status}`);
}

/**
 * @param {{ origin: string, token: string | null }} ctx
 * @returns {Promise<{ entries: Array<{ id: string, workspaceRoot: string }>, parseable: boolean }>}
 */
async function fetchProjectsList(ctx) {
  if (!ctx.token) return { entries: [], parseable: false };
  let res;
  try {
    res = await httpFetch(ctx.origin, '/api/projects', { token: ctx.token, timeoutMs: 10000 });
  } catch {
    return { entries: [], parseable: false };
  }
  if (!res.ok) return { entries: [], parseable: false };
  let body;
  try {
    body = await res.json();
  } catch {
    return { entries: [], parseable: false };
  }
  let rows = null;
  if (Array.isArray(body)) rows = body;
  else {
    const obj = record(body);
    if (Array.isArray(obj.projects)) rows = obj.projects;
    else if (Array.isArray(obj.items)) rows = obj.items;
    else if (Array.isArray(obj.data)) rows = obj.data;
  }
  if (!rows) return { entries: [], parseable: false };
  const entries = [];
  for (const row of rows) {
    const outer = record(row);
    const nested = outer.project !== undefined ? record(outer.project) : outer;
    const id = str(nested.id) ?? str(outer.id);
    const workspaceRoot = str(nested.workspaceRoot) ?? str(nested.path) ?? str(outer.workspaceRoot) ?? str(outer.path);
    if (id && workspaceRoot) entries.push({ id, workspaceRoot });
  }
  return { entries, parseable: true };
}

/**
 * @param {{ origin: string, token: string | null, projectId: string }} ctx
 * @returns {Promise<boolean | null>} true if absent, false if present, null if unparseable
 */
async function projectAbsentByApi(ctx) {
  const list = await fetchProjectsList(ctx);
  if (!list.parseable) return null;
  return !list.entries.some(entry => entry.id === ctx.projectId);
}

// ---------------------------------------------------------------------------
// Auth session + websocket ticket
// ---------------------------------------------------------------------------

/**
 * @param {string} executable
 * @param {string | null} baseDir
 * @param {string} label
 * @returns {Promise<{ sessionId: string, token: string, scopes: string[] }>}
 */
async function issueSession(executable, baseDir, label) {
  const args = [
    'auth', 'session', 'issue',
    '--scope', 'orchestration:read',
    '--scope', 'orchestration:operate',
    '--ttl', '15m',
    '--label', label,
    '--json',
  ];
  const result = await runT3(executable, args, { timeoutMs: 15000, baseDir });
  if (result.error || result.timedOut || result.code !== 0) {
    const reason = result.error ? 'spawn-failed' : result.timedOut ? 'timeout' : `exit-${String(result.code)}`;
    throw evalError('session-issue-failed', reason);
  }
  let parsed;
  try {
    parsed = JSON.parse(result.stdout.trim());
  } catch {
    await revokeSessionByLabelBestEffort(executable, baseDir, label);
    throw evalError('session-issue-failed', 'non-JSON output');
  }
  const obj = record(parsed);
  const sessionId = str(obj.sessionId);
  const token = str(obj.token);
  const scopes = Array.isArray(obj.scopes) ? obj.scopes.filter(scope => typeof scope === 'string') : [];
  if (!sessionId || !token) {
    await revokeSessionByLabelBestEffort(executable, baseDir, label);
    throw evalError('session-issue-failed', 'missing sessionId or token');
  }
  return { sessionId, token, scopes };
}

/**
 * @param {string} executable
 * @param {string | null} baseDir
 * @param {string} label
 * @returns {Promise<void>}
 */
async function revokeSessionByLabelBestEffort(executable, baseDir, label) {
  try {
    const result = await runT3(executable, ['auth', 'session', 'list', '--json'], { timeoutMs: 10000, baseDir });
    if (result.error || result.timedOut || result.code !== 0) return;
    const parsed = JSON.parse(result.stdout.trim());
    const obj = record(parsed);
    const rows = Array.isArray(parsed) ? parsed : (Array.isArray(obj.sessions) ? obj.sessions : []);
    for (const row of rows) {
      const entry = record(row);
      const client = record(entry.client);
      const rowLabel = str(entry.label) ?? str(client.label);
      const sessionId = str(entry.sessionId) ?? str(entry.id);
      if (rowLabel === label && sessionId) {
        await runT3(executable, ['auth', 'session', 'revoke', sessionId], { timeoutMs: 10000, baseDir });
      }
    }
  } catch {
    /* best effort */
  }
}

/**
 * @param {string} origin
 * @param {string} token
 * @param {string[]} secrets
 * @returns {Promise<string>}
 */
async function mintWsTicket(origin, token, secrets) {
  const requestTicket = async path => httpFetch(origin, path, { method: 'POST', token, timeoutMs: 10000 });
  let res;
  try {
    res = await requestTicket('/api/auth/websocket-ticket/rpc');
    if (res.status === 404) res = await requestTicket('/api/auth/websocket-ticket');
  } catch (error) {
    throw evalError('ws-ticket-failed', `ticket request failed: ${redactSensitiveText(errorMessage(error))}`);
  }
  if (!res.ok) throw evalError('ws-ticket-failed', `HTTP ${res.status}`);
  let body;
  try {
    body = await res.json();
  } catch {
    throw evalError('ws-ticket-failed', 'ticket response is not JSON');
  }
  const ticket = str(record(body).ticket);
  if (!ticket) throw evalError('ws-ticket-failed', 'missing ticket');
  secrets.push(ticket);
  return ticket;
}

// ---------------------------------------------------------------------------
// WebSocket RPC client
// ---------------------------------------------------------------------------

/**
 * @param {Record<string, unknown>} exit
 * @returns {string}
 */
function extractFailureMessage(exit) {
  const causeObj = record(exit.cause);
  const nodes = Array.isArray(exit.cause)
    ? exit.cause
    : (Array.isArray(causeObj.reasons) ? causeObj.reasons : [exit.cause]);
  for (const item of nodes) {
    const node = record(item);
    const err = record(node.error);
    const raw = node._tag === 'Fail' ? (err.detail ?? err.message) : undefined;
    if (typeof raw === 'string' && raw) return redactSensitiveText(raw);
  }
  return 'T3 rejected the request';
}

/**
 * @param {string} origin
 * @param {string} ticket
 * @returns {string}
 */
function buildWsUrl(origin, ticket) {
  const url = new URL('/ws', origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('orchestrationProtocol', '2');
  url.searchParams.set('wsTicket', ticket);
  return url.toString();
}

/**
 * Opens a WebSocket and returns a minimal Effect-RPC v2 client.
 * @param {string} wsUrl
 * @returns {Promise<{
 *   request: (tag: string, payload: unknown, options?: { chunk?: (value: unknown) => void, timeoutMs?: number }) => Promise<unknown>,
 *   subscribe: (tag: string, payload: unknown, onChunk: (value: unknown) => void) => { result: Promise<unknown>, unsubscribe: () => void },
 *   onClose: (listener: (reason: string) => void) => () => void,
 *   close: () => void,
 *   isClosed: () => boolean
 * }>}
 */
function openRpcClient(wsUrl) {
  return new Promise((resolveOpen, rejectOpen) => {
    let socket;
    try {
      socket = new WebSocket(wsUrl);
    } catch (error) {
      rejectOpen(evalError('ws-connect-failed', `invalid WebSocket URL: ${redactSensitiveText(errorMessage(error))}`));
      return;
    }
    let nextId = 0;
    const pending = new Map();
    let closed = false;
    let opened = false;
    let stopped = false;
    let heartbeat = null;
    let pongDeadline = null;
    const closeListeners = new Set();

    const cleanupTimers = () => {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
      if (pongDeadline) {
        clearTimeout(pongDeadline);
        pongDeadline = null;
      }
    };
    const notifyClose = (reason) => {
      for (const listener of [...closeListeners]) {
        try {
          listener(reason);
        } catch {
          /* ignore listener errors */
        }
      }
    };
    const rejectAll = (reason) => {
      for (const call of pending.values()) {
        if (call.timer) clearTimeout(call.timer);
        call.reject(new Error(reason));
      }
      pending.clear();
    };
    const fatalClose = (reason) => {
      if (closed) return;
      closed = true;
      cleanupTimers();
      rejectAll(reason);
      notifyClose(reason);
      try {
        socket.close();
      } catch {
        /* ignore close errors */
      }
    };

    const sendFrame = frame => {
      if (closed || socket.readyState !== 1) throw new Error('T3 WebSocket is not open');
      socket.send(JSON.stringify(frame));
    };

    const receiveFrame = frame => {
      const f = record(frame);
      if (f._tag === 'Pong') {
        if (pongDeadline) {
          clearTimeout(pongDeadline);
          pongDeadline = null;
        }
        return;
      }
      if (f._tag === 'Ping') {
        sendFrame({ _tag: 'Pong' });
        return;
      }
      if (f._tag === 'Defect') throw new Error('server sent Defect');
      const requestId = String(f.requestId);
      const call = pending.get(requestId);
      if (!call) return;
      if (f._tag === 'Chunk') {
        if (!Array.isArray(f.values)) throw new Error('invalid Chunk frame');
        for (const value of f.values) {
          if (call.chunk) call.chunk(value);
        }
        sendFrame({ _tag: 'Ack', requestId });
      }
      if (f._tag === 'Exit') {
        pending.delete(requestId);
        if (call.timer) {
          clearTimeout(call.timer);
          call.timer = null;
        }
        const exit = record(f.exit);
        if (exit._tag === 'Success') call.resolve(exit.value);
        else call.reject(new Error(extractFailureMessage(exit)));
      }
    };

    const onMessage = event => {
      try {
        if (!event || typeof event.data !== 'string') throw new Error('non-text WebSocket frame');
        const decoded = JSON.parse(event.data);
        const frames = Array.isArray(decoded) ? decoded : [decoded];
        for (const frame of frames) receiveFrame(frame);
      } catch {
        fatalClose('T3 WebSocket protocol error');
      }
    };

    const cancelPending = (id, reason) => {
      const call = pending.get(id);
      if (!call) return;
      pending.delete(id);
      if (call.timer) clearTimeout(call.timer);
      call.reject(new Error(reason));
      try {
        sendFrame({ _tag: 'Interrupt', requestId: id });
      } catch {
        fatalClose('T3 WebSocket send failed');
      }
    };

    const sendRequest = (tag, payload, options = {}) => {
      const id = String(++nextId);
      const hasChunk = typeof options.chunk === 'function';
      const result = new Promise((resolveCall, rejectCall) => {
        if (closed) {
          rejectCall(new Error('T3 connection interrupted'));
          return;
        }
        const call = { resolve: resolveCall, reject: rejectCall, chunk: options.chunk, timer: null };
        pending.set(id, call);
        const timeoutMs = options.timeoutMs ?? (hasChunk ? null : 15000);
        if (typeof timeoutMs === 'number' && timeoutMs > 0) {
          call.timer = setTimeout(() => {
            if (!pending.has(id)) return;
            pending.delete(id);
            try {
              sendFrame({ _tag: 'Interrupt', requestId: id });
            } catch {
              /* ignore */
            }
            rejectCall(new EvalError('rpc-timeout', `${tag} timed out`));
          }, timeoutMs);
        }
        try {
          sendFrame({ _tag: 'Request', id, tag, payload, headers: [] });
        } catch {
          pending.delete(id);
          if (call.timer) clearTimeout(call.timer);
          rejectCall(new Error('T3 WebSocket send failed'));
        }
      });
      return { id, result };
    };

    const client = {
      request(tag, payload, options = {}) {
        const { result } = sendRequest(tag, payload, options);
        return result;
      },
      subscribe(tag, payload, onChunk) {
        const { id, result } = sendRequest(tag, payload, { chunk: onChunk, timeoutMs: null });
        result.catch(() => {
          /* keep subscription rejections from becoming unhandled when the caller ignores them */
        });
        return {
          result,
          unsubscribe() {
            cancelPending(id, 'T3 subscription canceled');
          },
        };
      },
      onClose(listener) {
        closeListeners.add(listener);
        return () => closeListeners.delete(listener);
      },
      close() {
        if (closed) return;
        stopped = true;
        closed = true;
        cleanupTimers();
        rejectAll('T3 connection closed');
        notifyClose('client-close');
        try {
          socket.close();
        } catch {
          /* ignore */
        }
      },
      isClosed() {
        return closed;
      },
    };

    const connectTimer = setTimeout(() => {
      if (opened) return;
      cleanupTimers();
      closed = true;
      try {
        socket.close();
      } catch {
        /* ignore */
      }
      rejectOpen(evalError('ws-connect-failed', 'WebSocket connection timed out'));
    }, 10000);

    const removeHandshakeListeners = () => {
      socket.removeEventListener('open', onOpen);
      socket.removeEventListener('error', onError);
      socket.removeEventListener('close', onCloseEarly);
    };
    const onOpen = () => {
      if (opened) return;
      opened = true;
      clearTimeout(connectTimer);
      removeHandshakeListeners();
      socket.addEventListener('message', onMessage);
      heartbeat = setInterval(() => {
        try {
          sendFrame({ _tag: 'Ping' });
          pongDeadline = setTimeout(() => fatalClose('T3 WebSocket heartbeat timeout'), 10000);
        } catch {
          fatalClose('T3 WebSocket heartbeat send failed');
        }
      }, 15000);
      resolveOpen(client);
    };
    const onError = () => {
      if (opened) return;
      clearTimeout(connectTimer);
      removeHandshakeListeners();
      closed = true;
      try {
        socket.close();
      } catch {
        /* ignore */
      }
      rejectOpen(evalError('ws-connect-failed', 'WebSocket connection failed'));
    };
    const onCloseEarly = () => {
      if (opened) return;
      clearTimeout(connectTimer);
      removeHandshakeListeners();
      closed = true;
      rejectOpen(evalError('ws-connect-failed', 'WebSocket closed before open'));
    };
    socket.addEventListener('open', onOpen);
    socket.addEventListener('error', onError);
    socket.addEventListener('close', onCloseEarly);
    socket.addEventListener('close', () => {
      if (!opened || stopped) return;
      fatalClose('T3 connection interrupted');
    });
    socket.addEventListener('error', () => {
      if (!opened) return;
      fatalClose('T3 connection error');
    });
  });
}

/**
 * @param {{ origin: string, token: string, secrets: string[] }} ctx
 * @returns {Promise<Awaited<ReturnType<typeof openRpcClient>>>}
 */
async function openFreshRpc(ctx) {
  const ticket = await mintWsTicket(ctx.origin, ctx.token, ctx.secrets);
  const wsUrl = buildWsUrl(ctx.origin, ticket);
  return openRpcClient(wsUrl);
}

// ---------------------------------------------------------------------------
// Thread subscription helper
// ---------------------------------------------------------------------------

/**
 * @param {ReturnType<typeof openRpcClient> extends Promise<infer T> ? T : never} rpc
 * @param {string} threadId
 */
function createThreadSession(rpc, threadId) {
  const events = [];
  const changeListeners = new Set();
  const eventListeners = new Set();
  let snapshotProjection = null;
  let synchronized = false;
  let fatalError = null;
  let subscription = null;
  let stopped = false;

  const notify = () => {
    for (const listener of [...changeListeners]) {
      try {
        listener();
      } catch {
        /* ignore */
      }
    }
  };
  const pushEvent = (type, payload, at) => {
    const ev = { seq: events.length, at, type, payload: record(payload) };
    events.push(ev);
    for (const listener of [...eventListeners]) {
      try {
        listener(ev);
      } catch {
        /* ignore */
      }
    }
    notify();
  };
  const onChunk = rawChunk => {
    try {
      const chunk = record(rawChunk);
      const kind = str(chunk.kind);
      if (kind === 'synchronized') {
        synchronized = true;
        notify();
        return;
      }
      if (kind === 'snapshot') {
        const projection = chunk.projection !== undefined
          ? record(chunk.projection)
          : (record(chunk.snapshot).projection !== undefined ? record(record(chunk.snapshot).projection) : record(chunk.snapshot ?? chunk));
        snapshotProjection = projection;
        return;
      }
      if (kind === 'snapshot-required') {
        fatalError = fatalError ?? 'resync-required';
        notify();
        return;
      }
      if (kind === 'event') {
        const ev = record(chunk.event);
        const type = str(ev.type) ?? str(chunk.type);
        const payload = ev.payload !== undefined ? record(ev.payload) : record(chunk.payload);
        if (type) pushEvent(type, payload, Date.now());
      }
    } catch {
      fatalError = fatalError ?? 'ws-protocol-error';
      notify();
    }
  };
  const offClose = rpc.onClose(() => {
    if (stopped || fatalError) return;
    fatalError = 'ws-disconnected';
    notify();
  });

  const waitFor = (predicate, timeoutMs, label) => new Promise((resolveWait, rejectWait) => {
    let timer = null;
    let off = null;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (off) off();
    };
    const check = () => {
      let value;
      try {
        value = predicate();
      } catch (error) {
        cleanup();
        rejectWait(error);
        return;
      }
      if (value) {
        cleanup();
        resolveWait(value);
        return;
      }
      if (fatalError) {
        cleanup();
        rejectWait(evalError(fatalError, label));
      }
    };
    timer = setTimeout(() => {
      cleanup();
      rejectWait(evalError('timeout', label));
    }, Math.max(0, timeoutMs));
    off = () => changeListeners.delete(check);
    changeListeners.add(check);
    check();
  });

  const session = {
    events,
    get snapshotProjection() {
      return snapshotProjection;
    },
    get fatalError() {
      return fatalError;
    },
    onEvent(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    onChange(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    notifyChange() {
      notify();
    },
    waitFor(predicate, timeoutMs, label = 'condition') {
      return waitFor(predicate, timeoutMs, label);
    },
    waitForSync(timeoutMs = 10000) {
      return waitFor(() => (synchronized ? true : null), timeoutMs, 'synchronized');
    },
    start() {
      const handle = rpc.subscribe('orchestration.subscribeThread', {
        threadId,
        acceptBoundedSnapshot: true,
        acceptCompactTurnItems: true,
        acceptDeferredWork: true,
        requestCompletionMarker: true,
      }, onChunk);
      subscription = handle;
      handle.result.catch(() => {
        if (stopped || fatalError) return;
        fatalError = 'ws-disconnected';
        notify();
      });
    },
    close() {
      stopped = true;
      offClose();
      if (subscription) {
        try {
          subscription.unsubscribe();
        } catch {
          /* ignore */
        }
        subscription = null;
      }
      rpc.close();
    },
  };
  return session;
}

/**
 * @param {ReturnType<typeof createThreadSession>} session
 * @param {number} baselineSeq
 * @param {string} messageId
 * @param {Set<string>} seenRunIds
 */
function createTurnTracker(session, baselineSeq, messageId, seenRunIds) {
  let explicitRunId = null;
  let fallbackRunId = null;
  let abortedError = null;
  let terminalAt = null;
  const runStatuses = new Map();
  const off = session.onEvent(ev => {
    if (ev.seq < baselineSeq) return;
    if (ev.type !== 'run.created' && ev.type !== 'run.updated') return;
    const payload = ev.payload;
    const id = str(payload.id);
    if (!id) return;
    const status = str(payload.status);
    const userMessageId = str(payload.userMessageId);
    if (status) runStatuses.set(id, status);
    if (userMessageId === messageId) {
      explicitRunId = id;
      seenRunIds.add(id);
    } else if (!userMessageId && !fallbackRunId && !seenRunIds.has(id)) {
      fallbackRunId = id;
    }
    seenRunIds.add(id);
    const effective = explicitRunId ?? fallbackRunId;
    if (effective === id && status && !ACTIVE_RUN_STATUSES.has(status) && terminalAt === null) {
      terminalAt = ev.at;
    }
  });
  const effectiveRunId = () => explicitRunId ?? fallbackRunId;
  const tracker = {
    abort(code) {
      if (!abortedError) {
        abortedError = code;
        session.notifyChange();
      }
    },
    absorb(events) {
      for (const ev of events) {
        if (ev.seq < baselineSeq) continue;
        if (ev.type !== 'run.created' && ev.type !== 'run.updated') continue;
        const payload = ev.payload;
        const id = str(payload.id);
        if (!id) continue;
        const status = str(payload.status);
        const userMessageId = str(payload.userMessageId);
        if (status) runStatuses.set(id, status);
        if (userMessageId === messageId) explicitRunId = id;
        else if (!userMessageId && !fallbackRunId && !seenRunIds.has(id)) fallbackRunId = id;
        seenRunIds.add(id);
        const effective = explicitRunId ?? fallbackRunId;
        if (effective === id && status && !ACTIVE_RUN_STATUSES.has(status) && terminalAt === null) {
          terminalAt = ev.at;
        }
      }
    },
    get runId() {
      return effectiveRunId();
    },
    get runStatus() {
      const id = effectiveRunId();
      return id ? (runStatuses.get(id) ?? null) : null;
    },
    get terminalAt() {
      return terminalAt;
    },
    get abortedError() {
      return abortedError;
    },
    waitForTerminal(timeoutMs) {
      return session.waitFor(() => {
        if (abortedError) return { kind: 'aborted', code: abortedError };
        if (terminalAt !== null) return { kind: 'terminal' };
        return null;
      }, timeoutMs, 'turn-terminal');
    },
    dispose() {
      off();
    },
  };
  tracker.absorb(session.events);
  return tracker;
}

// ---------------------------------------------------------------------------
// Snapshot + usage extraction helpers
// ---------------------------------------------------------------------------

/**
 * @param {unknown} raw
 * @returns {Record<string, unknown>}
 */
function snapshotProjection(raw) {
  const outer = record(raw);
  return outer.projection !== undefined ? record(outer.projection) : outer;
}

/**
 * @param {unknown} raw
 * @returns {string | null}
 */
function snapshotAssistantReply(raw, messageId = null, runId = null) {
  if (!raw) return null;
  const projection = snapshotProjection(raw);
  let latest = null;
  const isCurrent = value => {
    const obj = record(value);
    const candidateMessageId = str(obj.messageId) ?? str(obj.id);
    const candidateRunId = str(obj.runId);
    return (messageId && candidateMessageId === messageId) || (runId && candidateRunId === runId);
  };
  const consider = (value, owner) => {
    if (!isCurrent(owner)) return;
    if (typeof value === 'string' && value.trim()) latest = value;
  };
  const turnItems = Array.isArray(projection.turnItems) ? projection.turnItems : [];
  for (const item of turnItems) {
    const obj = record(item);
    if (obj.type === 'assistant_message' && obj.textOmitted !== true) consider(obj.text, obj);
  }
  const visible = Array.isArray(projection.visibleTurnItems) ? projection.visibleTurnItems : [];
  for (const row of visible) {
    const item = record(record(row).item);
    if (item.type === 'assistant_message' && item.textOmitted !== true) consider(item.text, item);
  }
  const messages = Array.isArray(projection.messages) ? projection.messages : [];
  for (const message of messages) {
    const obj = record(message);
    if (obj.role === 'assistant') consider(obj.text, obj);
  }
  return latest;
}

/**
 * @param {unknown} raw
 * @returns {Record<string, unknown> | null}
 */
function snapshotTurnTokenUsage(raw) {
  if (!raw) return null;
  const outer = record(raw);
  const projection = snapshotProjection(raw);
  const candidate = projection.turnTokenUsage ?? outer.turnTokenUsage;
  return candidate !== null && typeof candidate === 'object' && !Array.isArray(candidate)
    ? normalizeTurnTokenUsage(candidate)
    : null;
}

/**
 * @param {unknown} value
 * @returns {Record<string, number | string | null>}
 */
function normalizeTokenUsage(value) {
  const u = record(value);
  return {
    usageStatus: str(u.usageStatus),
    inputTokens: finiteNum(u.inputTokens),
    cachedInputTokens: finiteNum(u.cachedInputTokens),
    cacheCreationTokens: finiteNum(u.cacheCreationTokens),
    outputTokens: finiteNum(u.outputTokens),
    reasoningOutputTokens: finiteNum(u.reasoningOutputTokens),
    usedTokens: finiteNum(u.usedTokens),
    maxTokens: finiteNum(u.maxTokens),
    updatedAt: str(u.updatedAt),
  };
}

/**
 * @param {unknown} value
 * @returns {Record<string, unknown>}
 */
function normalizeTurnTokenUsage(value) {
  const u = record(value);
  return {
    usageScope: str(u.usageScope),
    inputTokens: finiteNum(u.inputTokens),
    cachedInputTokens: finiteNum(u.cachedInputTokens),
    cacheCreationTokens: finiteNum(u.cacheCreationTokens),
    reasoningTokens: finiteNum(u.reasoningTokens),
    outputTokens: finiteNum(u.outputTokens),
    hasSubagents: typeof u.hasSubagents === 'boolean' ? u.hasSubagents : null,
    models: Array.isArray(u.models) ? u.models.filter(model => typeof model === 'string') : [],
    usageStatus: str(u.usageStatus),
  };
}

/**
 * @param {unknown} raw
 * @param {Array<{ at: number, type: string, payload: Record<string, unknown> }>} events
 * @param {string | null} messageId
 * @param {string | null} runId
 * @returns {{ providerTurn: Record<string, unknown> | null, turnTokenUsage: Record<string, unknown> | null }}
 */
function extractUsageFromSnapshot(raw, events, messageId = null, runId = null) {
  /** @type {Map<string, { id: string, status: string | null, tokenUsage: Record<string, number | string | null> | null, count: number }>} */
  const wsTurns = new Map();
  const observedIds = [];
  for (const ev of events) {
    if (ev.type !== 'provider-turn.updated') continue;
    const id = str(ev.payload.id);
    if (!id) continue;
    observedIds.push(id);
    let entry = wsTurns.get(id);
    if (!entry) {
      entry = { id, status: null, tokenUsage: null, count: 0 };
      wsTurns.set(id, entry);
    }
    entry.count += 1;
    const status = str(ev.payload.status);
    if (status) entry.status = status;
    if (ev.payload.tokenUsage && typeof ev.payload.tokenUsage === 'object') {
      entry.tokenUsage = normalizeTokenUsage(ev.payload.tokenUsage);
    }
  }

  const projection = raw ? snapshotProjection(raw) : {};
  const snapshotProviderTurns = Array.isArray(projection.providerTurns)
    ? projection.providerTurns.map(record)
    : [];
  const providerTurns = snapshotProviderTurns.filter(turn => {
    const id = str(turn.id);
    const candidateMessageId = str(turn.messageId) ?? str(turn.userMessageId);
    const candidateRunId = str(turn.runId);
    if (runId && candidateRunId && candidateRunId !== runId) return false;
    return (id && observedIds.includes(id))
      || (messageId && candidateMessageId === messageId)
      || (runId && candidateRunId === runId);
  });
  let chosenId = null;
  let chosenSnapshot = null;
  for (let i = observedIds.length - 1; i >= 0; i -= 1) {
    const id = observedIds[i];
    const snap = providerTurns.find(turn => str(turn.id) === id);
    if (snap) {
      chosenId = id;
      chosenSnapshot = snap;
      break;
    }
  }
  if (!chosenSnapshot && providerTurns.length > 0) {
    const withUsage = providerTurns.filter(turn => turn.tokenUsage && typeof turn.tokenUsage === 'object');
    const withOrdinal = withUsage.filter(turn => finiteNum(turn.ordinal) !== null);
    if (withOrdinal.length > 0) {
      chosenSnapshot = withOrdinal.reduce((best, turn) => (
        (finiteNum(turn.ordinal) ?? 0) >= (finiteNum(best.ordinal) ?? 0) ? turn : best
      ));
    } else if (withUsage.length > 0) {
      chosenSnapshot = withUsage.reduce((best, turn) => {
        const bestTs = Date.parse(str(record(best.tokenUsage).updatedAt) ?? str(best.updatedAt) ?? '');
        const turnTs = Date.parse(str(record(turn.tokenUsage).updatedAt) ?? str(turn.updatedAt) ?? '');
        if (!Number.isFinite(bestTs)) return Number.isFinite(turnTs) ? turn : best;
        return Number.isFinite(turnTs) && turnTs >= bestTs ? turn : best;
      });
    } else if (providerTurns.length > 0) {
      chosenSnapshot = providerTurns[providerTurns.length - 1];
    }
    chosenId = chosenSnapshot ? str(chosenSnapshot.id) : null;
  }
  if (!chosenSnapshot && observedIds.length > 0) {
    const id = observedIds[observedIds.length - 1];
    if (wsTurns.has(id)) chosenId = id;
  }

  const wsEntry = chosenId ? wsTurns.get(chosenId) ?? null : null;
  const snapshotUsage = chosenSnapshot && chosenSnapshot.tokenUsage && typeof chosenSnapshot.tokenUsage === 'object'
    ? normalizeTokenUsage(chosenSnapshot.tokenUsage)
    : null;
  const tokenUsage = snapshotUsage ?? wsEntry?.tokenUsage ?? null;
  const providerTurn = chosenId || chosenSnapshot
    ? {
      id: chosenId ?? null,
      status: (chosenSnapshot ? str(chosenSnapshot.status) : null) ?? wsEntry?.status ?? null,
      tokenUsageEvents: wsEntry?.count ?? 0,
      tokenUsage,
    }
    : null;

  let turnTokenUsage = chosenSnapshot && chosenSnapshot.turnTokenUsage && typeof chosenSnapshot.turnTokenUsage === 'object'
    ? normalizeTurnTokenUsage(chosenSnapshot.turnTokenUsage)
    : null;
  if (!turnTokenUsage && observedIds.length > 0) turnTokenUsage = snapshotTurnTokenUsage(raw);
  return { providerTurn, turnTokenUsage };
}

/**
 * @param {(value: unknown) => unknown} fn
 * @param {unknown} fallback
 * @returns {unknown}
 */
function safeJsonClone(value) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Provider/model preflight
// ---------------------------------------------------------------------------

/**
 * @param {{ origin: string, token: string, secrets: string[], config: EvalConfig }} ctx
 * @returns {Promise<void>}
 */
async function checkModelAvailability(ctx) {
  const rpc = await openFreshRpc(ctx);
  try {
    const raw = await rpc.request('server.getConfig', {}, { timeoutMs: 15000 });
    const result = record(raw);
    const providers = Array.isArray(result.providers) ? result.providers.map(record) : [];
    const provider = providers.find(p => (
      str(p.instanceId) ?? str(p.id) ?? str(p.provider) ?? str(p.name)
    ) === ctx.config.provider);
    if (!provider) throw evalError('model-not-available', `provider ${ctx.config.provider} not found`);
    const status = (str(provider.status) ?? '').toLowerCase();
    const enabled = provider.enabled === true;
    const ready = status === 'ready' || (status === '' && enabled);
    if (!ready) throw evalError('model-not-available', `provider ${ctx.config.provider} is not ready`);
    const rawModels = Array.isArray(provider.models) ? provider.models : [];
    const modelIds = rawModels.map(model => {
      if (typeof model === 'string') return model;
      const obj = record(model);
      return str(obj.slug) ?? str(obj.id) ?? str(obj.model) ?? str(obj.value) ?? str(obj.name);
    }).filter(Boolean);
    if (!modelIds.includes(ctx.config.model)) {
      throw evalError('model-not-available', `model ${ctx.config.model} is not available for provider ${ctx.config.provider}`);
    }
  } finally {
    rpc.close();
  }
}

// ---------------------------------------------------------------------------
// Thread creation + scenario turns
// ---------------------------------------------------------------------------

/**
 * @param {{ rpc: any, threadId: string, session: any, threadTitle: string }} input
 */
async function createEvalThread(input) {
  const { rpc, threadId, session, threadTitle } = input;
  const payload = {
    type: 'thread.create',
    commandId: `${input.evalId}:${threadId}:create`,
    threadId,
    projectId: input.projectId,
    title: threadTitle,
    modelSelection: { instanceId: input.provider, model: input.model },
    runtimeMode: 'approval-required',
    interactionMode: 'default',
    branch: null,
    worktreePath: null,
    createdBy: 'user',
    creationSource: 'web',
  };
  await rpc.request('orchestration.dispatchCommand', payload, { timeoutMs: 15000 });
  session.start();
  await session.waitForSync(10000);
}

/**
 * @param {{ rpc: any, threadId: string, evalId: string, provider: string, model: string }} input
 */
function messageDispatchPayload(input) {
  return {
    type: 'message.dispatch',
    commandId: `${input.evalId}:${input.threadId}:msg:${input.turnNo}`,
    threadId: input.threadId,
    messageId: input.messageId,
    text: input.text,
    attachments: [],
    modelSelection: { instanceId: input.provider, model: input.model },
    dispatchMode: { type: 'start_immediately' },
    createdBy: 'user',
    creationSource: 'web',
  };
}

/**
 * @param {ReturnType<typeof createThreadSession>} session
 * @param {number} fromSeq
 * @returns {Array<{ at: number, type: string, payload: Record<string, unknown> }>}
 */
function eventsFrom(session, fromSeq, runId) {
  return session.events.filter(ev => {
    const owner = str(ev.payload.runId);
    return ev.seq >= fromSeq && (!runId || !owner || owner === runId);
  });
}

/**
 * @param {Record<string, unknown>} reportTurn
 * @param {unknown} snapshot
 * @param {number} dispatchMs
 * @param {number} snapshotAt
 */
function applySnapshotReplyFallback(reportTurn, snapshot, dispatchMs, snapshotAt, messageId, runId) {
  const snapshotReply = snapshotAssistantReply(snapshot, messageId, runId);
  if (!snapshotReply) return;
  if (!String(reportTurn.reply ?? '').trim()) reportTurn.reply = snapshotReply;
  if (reportTurn.ttftSource === 'none') {
    reportTurn.ttftSource = 'final';
    reportTurn.ttftMs = Math.max(0, snapshotAt - dispatchMs);
    reportTurn.streamed = false;
  }
}

// ---------------------------------------------------------------------------
// Same-thread text probes. Use the plugin serializer so wire and preview budgets match.
// ---------------------------------------------------------------------------

async function contextProbes() {
  const { composeContextMessage } = await import('../../src/context/context-pack.ts');
  const prompt = 'Use only the Vault data in THIS message. Do not use tools, files, or earlier messages. '
    + 'If any item has nonempty content, return that content exactly. Otherwise return the first item path. '
    + 'If there is no data block, return EMPTY. Reply with the value alone.';
  const marker = () => 'PROBE-' + randomUUID().replaceAll('-', '').slice(0, 16);
  const path = 'Notes/Active.md';
  const active = { ref: { kind: 'note', path }, content: '', retrievalReason: ['active-note', 'path-only'] };
  const selection = content => ({
    ref: { kind: 'selection', path, anchor: 'L2' }, content, retrievalReason: ['active-selection'],
  });
  const original = selection(marker());
  const revised = selection(marker());
  const related = {
    ref: { kind: 'note', path: 'Notes/Related.md' }, content: marker(), retrievalReason: ['linked'],
    relations: [{ kind: 'linked', source: 'metadata', target: path, path: [path, 'Notes/Related.md'] }],
  };
  const cases = [
    { label: 'empty', sources: [], mode: 'explicit', expected: 'EMPTY' },
    { label: 'selection', sources: [original], mode: 'active', expected: original.content },
    { label: 'repeat', sources: [original], mode: 'active', expected: original.content },
    { label: 'revised', sources: [revised], mode: 'active', expected: revised.content },
    { label: 'path-only', sources: [active], mode: 'related', expected: path },
    { label: 'related', sources: [active, related], mode: 'related', expected: related.content },
    { label: 'removed', sources: [active], mode: 'related', expected: path },
    { label: 'cleared', sources: [], mode: 'explicit', expected: 'EMPTY' },
  ];
  return cases.map(({ label, sources, mode, expected }, index) => {
    const scope = sources.length ? { notePath: path } : {};
    const { text, pack } = composeContextMessage(prompt, sources, { mode, scope });
    return {
      index: index + 1,
      prompt: text,
      expected,
      context: {
        label, sources: pack.items.length, wireBytes: Buffer.byteLength(text),
        bodyChars: pack.items.reduce((sum, item) => sum + item.chars, 0),
      },
    };
  });
}

/**
 * @param {{ origin: string, token: string, secrets: string[], executable: string, baseDir: string | null, evalId: string, projectId: string, config: EvalConfig }} ctx
 * @param {string} name
 * @returns {Promise<Record<string, unknown>>}
 */
async function runTextScenario(ctx, name) {
  const startedAt = Date.now();
  const threadId = randomUUID();
  const scenario = {
    name,
    ok: false,
    error: null,
    threadId,
    runtimeMode: 'approval-required',
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: null,
    durationMs: 0,
    turns: [],
    checks: {},
  };
  let errorCode = null;
  let rpc = null;
  let session = null;
  try {
    const prompts = name === 'context-pack' ? await contextProbes() : [
      { index: 1, prompt: KV_TURN1_PROMPT, expected: KV_TURN1_MARKER },
      { index: 2, prompt: KV_TURN2_PROMPT, expected: KV_MARKER },
    ];
    rpc = await openFreshRpc(ctx);
    session = createThreadSession(rpc, threadId);
    await createEvalThread({
      rpc,
      threadId,
      session,
      threadTitle: 'eval ' + name,
      evalId: ctx.evalId,
      projectId: ctx.projectId,
      provider: ctx.config.provider,
      model: ctx.config.model,
    });

    const seenRunIds = new Set();
    const respondedApprovalIds = new Set();
    const approvalWork = new Set();
    /** @type {{ abort: (code: string) => void } | null} */
    let activeTracker = null;
    const onApproval = ev => {
      if (ev.type !== 'runtime-request.updated') return;
      const payload = ev.payload;
      if (str(payload.status) !== 'pending') return;
      const requestId = str(payload.id);
      if (!requestId || respondedApprovalIds.has(requestId)) return;
      respondedApprovalIds.add(requestId);
      if (!errorCode) errorCode = 'unexpected-approval-request';
      if (activeTracker) activeTracker.abort('unexpected-approval-request');
      const work = rpc.request('orchestration.dispatchCommand', {
        type: 'runtime-request.respond',
        commandId: `${ctx.evalId}:${threadId}:respond:${requestId}`,
        threadId,
        requestId,
        decision: 'decline',
      }, { timeoutMs: 15000 }).catch(() => {
        /* best effort */
      });
      approvalWork.add(work);
      work.finally(() => approvalWork.delete(work));
    };
    const offApproval = session.onEvent(onApproval);

    try {
      for (const spec of prompts) {
        const baselineSeq = session.events.length;
        const messageId = randomUUID();
        const tracker = createTurnTracker(session, baselineSeq, messageId, seenRunIds);
        activeTracker = tracker;
        const dispatchMs = Date.now();
        let dispatchFailed = false;
        try {
          await rpc.request('orchestration.dispatchCommand', messageDispatchPayload({
            rpc,
            threadId,
            evalId: ctx.evalId,
            provider: ctx.config.provider,
            model: ctx.config.model,
            turnNo: spec.index,
            messageId,
            text: spec.prompt,
          }), { timeoutMs: 15000 });
        } catch (error) {
          dispatchFailed = true;
          if (!errorCode) errorCode = error instanceof EvalError && error.code === 'rpc-timeout' ? 'timeout' : 'dispatch-failed';
          tracker.abort(errorCode);
        }
        let waitKind = 'aborted';
        let waitCode = errorCode;
        if (!dispatchFailed) {
          const remaining = Math.max(0, dispatchMs + ctx.config.timeoutMs - Date.now());
          try {
            const result = await tracker.waitForTerminal(remaining);
            waitKind = result.kind;
            if (result.code) waitCode = result.code;
          } catch (error) {
            waitKind = 'timeout';
            waitCode = error instanceof EvalError ? error.code : 'timeout';
            if (!errorCode) errorCode = waitCode ?? 'timeout';
          }
        }
        if (waitKind !== 'terminal' && waitKind !== 'aborted') {
          if (!errorCode) errorCode = 'timeout';
        }
        if (waitKind === 'aborted' && waitCode && !errorCode) errorCode = waitCode;
        if (waitKind === 'aborted' && errorCode === 'unexpected-approval-request' && approvalWork.size > 0) {
          await Promise.race([
            Promise.allSettled([...approvalWork]),
            delay(2000),
          ]);
        }
        const turnEvents = eventsFrom(session, baselineSeq, tracker.runId);
        const ttft = ttftFromEvents(turnEvents, dispatchMs);
        const terminalAt = tracker.terminalAt;
        const runStatus = tracker.runStatus;
        const runId = tracker.runId;
        const totalMs = (terminalAt ?? Date.now()) - dispatchMs;
        const turn = {
          index: spec.index,
          prompt: spec.prompt,
          ...(spec.context ? { context: spec.context } : {}),
          dispatchAt: new Date(dispatchMs).toISOString(),
          dispatchMs,
          ttftMs: ttft.ttftMs,
          ttftSource: ttft.ttftSource,
          streamed: ttft.streamed,
          totalMs: Math.max(0, totalMs),
          runStatus,
          runId,
          reply: ttft.reply,
          providerTurn: null,
          turnTokenUsage: null,
          cacheHitRatio: null,
          checks: { completed: false, replyExpected: false, ...(spec.context ? {
            noTools: !turnEvents.some(ev => ev.type === 'turn-item.updated'
              && ['command_execution', 'tool_call', 'file_change', 'mcp_tool_call'].includes(ev.payload.type)),
          } : { kvCacheObserved: null }) },
        };
        if (waitKind === 'terminal') {
          await delay(300);
          const snapshotAt = Date.now();
          let snapshot = null;
          try {
            const res = await httpFetch(
              ctx.origin,
              `/api/orchestration/threads/${encodeURIComponent(threadId)}/bounded?compactTurnItems=1&deferWork=1`,
              { token: ctx.token, timeoutMs: 10000, orchestration: true },
            );
            if (res.ok) snapshot = await res.json();
          } catch {
            snapshot = null;
          }
          applySnapshotReplyFallback(turn, snapshot, dispatchMs, snapshotAt, messageId, runId);
          const usage = extractUsageFromSnapshot(snapshot, turnEvents, messageId, runId);
          turn.providerTurn = usage.providerTurn;
          turn.turnTokenUsage = usage.turnTokenUsage;
          const tokenUsage = usage.providerTurn ? record(usage.providerTurn.tokenUsage) : {};
          turn.cacheHitRatio = cacheHitRatio(tokenUsage);
          turn.checks.completed = runStatus === 'completed' && turn.reply.trim().length > 0;
          turn.checks.replyExpected = turn.reply.trim() === spec.expected;
          if (name === 'kv-cache' && spec.index === 2) {
            const cached = finiteNum(tokenUsage.cachedInputTokens);
            turn.checks.kvCacheObserved = turn.cacheHitRatio === null
              ? null
              : cached !== null && cached > 0;
          }
        }
        scenario.turns.push(turn);
        tracker.dispose();
        activeTracker = null;
        if (waitKind !== 'terminal' || runStatus !== 'completed') break;
      }
    } finally {
      offApproval();
    }

    const turnsCompleted = scenario.turns.length === prompts.length && scenario.turns.every(t => t.checks.completed);
    const [turn1, turn2] = scenario.turns;
    const checks = name === 'context-pack'
      ? {
        turnsCompleted,
        sourceReplies: turnsCompleted && scenario.turns.every(t => t.checks.replyExpected),
        noTools: scenario.turns.every(t => t.checks.noTools),
      }
      : {
        turnsCompleted,
        turn1Reply: Boolean(turn1?.checks.replyExpected),
        turn2Marker: Boolean(turn2?.checks.replyExpected),
        turn2CacheHit: turn2?.checks.kvCacheObserved === true,
      };
    scenario.checks = checks;
    if (errorCode) scenario.error = errorCode;
    scenario.ok = errorCode === null && Object.values(checks).every(Boolean);
  } catch (error) {
    if (!errorCode) errorCode = error instanceof EvalError ? error.code : 'scenario-failed';
    scenario.error = errorCode;
    scenario.ok = false;
  } finally {
    if (session) session.close();
    else if (rpc) rpc.close();
    scenario.finishedAt = new Date().toISOString();
    scenario.durationMs = Date.now() - startedAt;
  }
  return scenario;
}

// ---------------------------------------------------------------------------
// Scenario: tool-approval
// ---------------------------------------------------------------------------

/**
 * @param {{ origin: string, token: string, secrets: string[], executable: string, baseDir: string | null, evalId: string, projectId: string, config: EvalConfig }} ctx
 * @returns {Promise<Record<string, unknown>>}
 */
async function runToolApprovalScenario(ctx) {
  const startedAt = Date.now();
  const threadId = randomUUID();
  const scenario = {
    name: 'tool-approval',
    ok: false,
    error: null,
    threadId,
    runtimeMode: 'approval-required',
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: null,
    durationMs: 0,
    prompt: TOOL_PROMPT,
    dispatchAt: null,
    dispatchMs: null,
    approval: {
      observed: false,
      kind: null,
      requestId: null,
      command: null,
      commandSource: null,
      cwd: null,
      harmless: false,
      harmlessReason: null,
      decision: null,
      approvalRequestAt: null,
      approvalRespondedAt: null,
      approvalLatencyMs: null,
      resolvedAt: null,
      resolvedDecision: null,
      approvalResolveLatencyMs: null,
      requestsSeen: 0,
      requestsResponded: 0,
    },
    commandExecution: {
      observed: false,
      status: null,
      output: null,
      outputContainsMarker: null,
      startedAt: null,
      completedAt: null,
    },
    ttftMs: null,
    ttftSource: 'none',
    streamed: false,
    totalMs: null,
    runStatus: null,
    runId: null,
    reply: '',
    providerTurn: null,
    turnTokenUsage: null,
    cacheHitRatio: null,
    turnAggregateCacheHitRatio: null,
    checks: {
      approvalObserved: false,
      commandHarmless: false,
      decisionAccepted: false,
      requestsAnswered: false,
      commandCompleted: false,
      outputContainsMarker: false,
      replyContainsMarker: false,
      runCompleted: false,
      usageCachedReported: false,
    },
  };
  let errorCode = null;
  let rpc = null;
  let session = null;
  /** @type {Array<ReturnType<typeof setTimeout>>} */
  const graceTimers = [];
  try {
    rpc = await openFreshRpc(ctx);
    session = createThreadSession(rpc, threadId);
    await createEvalThread({
      rpc,
      threadId,
      session,
      threadTitle: 'eval tool-approval',
      evalId: ctx.evalId,
      projectId: ctx.projectId,
      provider: ctx.config.provider,
      model: ctx.config.model,
    });

    const baselineSeq = session.events.length;
    const messageId = randomUUID();
    const seenRunIds = new Set();
    const tracker = createTurnTracker(session, baselineSeq, messageId, seenRunIds);
    const turnItems = new Map();
    const pendingEntries = new Map();
    const respondedIds = new Set();
    let primaryRequestId = null;
    let accepted = false;
    let decisionMade = false;
    let requestsSeen = 0;
    let requestsResponded = 0;
    let approvalFields = null;
    const workPromises = new Set();

    const scheduleWork = promise => {
      workPromises.add(promise);
      promise.then(
        () => workPromises.delete(promise),
        () => workPromises.delete(promise),
      );
    };
    const clearGrace = entry => {
      if (entry.graceTimer) {
        clearTimeout(entry.graceTimer);
        const index = graceTimers.indexOf(entry.graceTimer);
        if (index >= 0) graceTimers.splice(index, 1);
        entry.graceTimer = null;
      }
    };
    const currentTurnItems = () => [...turnItems.values()];
    const setApprovalFromEntry = (entry, verdict) => {
      approvalFields = {
        observed: true,
        kind: str(entry.payload.kind),
        requestId: entry.id,
        command: entry.commandInfo ? entry.commandInfo.raw : null,
        commandSource: entry.commandInfo ? entry.commandInfo.source : null,
        cwd: entry.commandInfo ? entry.commandInfo.cwd : null,
        harmless: verdict.harmless,
        harmlessReason: verdict.reason,
        decision: entry.decision ?? null,
        approvalRequestAt: new Date(entry.requestAt).toISOString(),
        approvalRespondedAt: entry.responded ? new Date(entry.respondedAt).toISOString() : null,
        approvalLatencyMs: entry.responded ? Math.max(0, entry.respondedAt - entry.requestAt) : null,
        resolvedAt: entry.resolvedAt ?? null,
        resolvedDecision: entry.resolvedDecision ?? null,
        approvalResolveLatencyMs: entry.resolvedLocalAt !== null && entry.resolvedLocalAt !== undefined
          ? Math.max(0, entry.resolvedLocalAt - entry.requestAt)
          : null,
        requestsSeen,
        requestsResponded,
      };
    };

    const respondOnce = async (entry, decision) => {
      if (entry.attempted || respondedIds.has(entry.id)) return;
      entry.attempted = true;
      decisionMade = true;
      entry.decision = decision;
      if (entry.id === primaryRequestId && approvalFields) approvalFields.decision = decision;
      if (decision === 'accept') accepted = true;
      try {
        await rpc.request('orchestration.dispatchCommand', {
          type: 'runtime-request.respond',
          commandId: `${ctx.evalId}:${threadId}:respond:${entry.id}`,
          threadId,
          requestId: entry.id,
          decision,
        }, { timeoutMs: 15000 });
        entry.responded = true;
        entry.respondedAt = Date.now();
        respondedIds.add(entry.id);
        requestsResponded += 1;
        if (entry.id === primaryRequestId && approvalFields) {
          approvalFields.decision = decision;
          approvalFields.approvalRespondedAt = new Date(entry.respondedAt).toISOString();
          approvalFields.approvalLatencyMs = Math.max(0, entry.respondedAt - entry.requestAt);
          approvalFields.requestsResponded = requestsResponded;
        }
      } catch {
        entry.respondError = true;
        if (!errorCode) errorCode = 'respond-failed';
        tracker.abort(errorCode);
      }
    };

    const decideEntry = (entry, verdict) => {
      const decision = verdict.harmless ? 'accept' : 'decline';
      if (entry.id === primaryRequestId || approvalFields === null) {
        setApprovalFromEntry(entry, verdict);
      }
      if (!verdict.harmless && !errorCode) {
        errorCode = 'non-harmless-command';
        tracker.abort(errorCode);
      }
      scheduleWork(respondOnce(entry, decision));
    };

    const declineAllPending = () => {
      for (const entry of pendingEntries.values()) {
        if (entry.resolved || entry.attempted) continue;
        clearGrace(entry);
        const verdict = { harmless: false, reason: 'not-allowlisted' };
        entry.decision = 'decline';
        if (entry.id === primaryRequestId && !approvalFields) {
          setApprovalFromEntry(entry, verdict);
        } else if (entry.id === primaryRequestId && approvalFields) {
          approvalFields.decision = 'decline';
        }
        scheduleWork(respondOnce(entry, 'decline'));
      }
    };

    const tryResolveEntry = entry => {
      if (entry.resolved || entry.attempted || entry.commandInfo) return Boolean(entry.commandInfo);
      const info = extractApprovalCommand(entry.payload, currentTurnItems());
      if (!info.command) return false;
      entry.commandInfo = info;
      return true;
    };

    const handleResolvedEntry = entry => {
      tryResolveEntry(entry);
      if (!entry.commandInfo) {
        scheduleGrace(entry);
        return;
      }
      clearGrace(entry);
      const verdict = harmlessApprovalCommand(entry.commandInfo.command);
      decideEntry(entry, verdict);
    };

    const scheduleGrace = entry => {
      if (entry.graceTimer || entry.resolved || entry.attempted) return;
      const elapsed = Date.now() - entry.requestAt;
      const wait = Math.max(0, 5000 - elapsed);
      const timer = setTimeout(() => {
        const index = graceTimers.indexOf(timer);
        if (index >= 0) graceTimers.splice(index, 1);
        entry.graceTimer = null;
        if (entry.resolved || entry.attempted) return;
        tryResolveEntry(entry);
        if (entry.commandInfo) {
          const verdict = harmlessApprovalCommand(entry.commandInfo.command);
          decideEntry(entry, verdict);
        } else {
          if (!errorCode) errorCode = 'command-unknown';
          tracker.abort(errorCode);
          if (entry.id === primaryRequestId || approvalFields === null) {
            setApprovalFromEntry(entry, { harmless: false, reason: 'not-allowlisted' });
            if (approvalFields) approvalFields.harmlessReason = 'command-unknown';
          }
          scheduleWork(respondOnce(entry, 'decline'));
        }
      }, wait);
      graceTimers.push(timer);
      entry.graceTimer = timer;
    };

    const processPending = entry => {
      if (entry.resolved || entry.attempted) return;
      const kind = entry.payload.kind;
      const capability = record(entry.payload.responseCapability);
      if (kind !== 'command' || capability.type !== 'live') {
        if (!errorCode) errorCode = 'unsupported-request';
        tracker.abort(errorCode);
        tryResolveEntry(entry);
        if (entry.id === primaryRequestId || approvalFields === null) {
          setApprovalFromEntry(entry, { harmless: false, reason: 'not-allowlisted' });
          if (approvalFields) {
            approvalFields.kind = str(entry.payload.kind);
            approvalFields.harmlessReason = 'unsupported-request';
          }
        }
        scheduleWork(respondOnce(entry, 'decline'));
        return;
      }
      if (accepted || decisionMade) {
        if (!errorCode) errorCode = 'multiple-requests';
        tracker.abort(errorCode);
        declineAllPending();
        return;
      }
      const pendingUnanswered = [...pendingEntries.values()].filter(item => !item.resolved && !item.attempted);
      if (pendingUnanswered.length > 1) {
        if (!errorCode) errorCode = 'multiple-requests';
        tracker.abort(errorCode);
        declineAllPending();
        return;
      }
      handleResolvedEntry(entry);
    };

    const absorbTurnItem = payload => {
      const id = str(payload.id);
      if (!id) return;
      const existing = turnItems.get(id) ?? {};
      const merged = { ...existing, id };
      const keys = [
        'type', 'status', 'input', 'command', 'output', 'requestId', 'nativeItemRef',
        'providerTurnId', 'nodeId', 'ordinal', 'runId', 'text', 'streaming', 'messageId',
        'textOmitted', 'prompt', 'title',
      ];
      for (const key of keys) {
        if (payload[key] !== undefined) merged[key] = payload[key];
      }
      if (existing.firstAt === undefined) merged.firstAt = Date.now();
      merged.lastAt = Date.now();
      if (str(merged.status) === 'completed' && existing.completedAt === undefined) {
        merged.completedAt = Date.now();
      }
      turnItems.set(id, merged);
    };

    const onEvent = ev => {
      if (ev.seq < baselineSeq) return;
      if (ev.type === 'turn-item.updated') {
        absorbTurnItem(ev.payload);
        for (const entry of pendingEntries.values()) {
          if (entry.resolved || entry.attempted || entry.commandInfo) continue;
          tryResolveEntry(entry);
          if (entry.commandInfo) {
            clearGrace(entry);
            const pendingUnanswered = [...pendingEntries.values()].filter(item => !item.resolved && !item.attempted);
            if (accepted || decisionMade || pendingUnanswered.length > 1) {
              if (!errorCode) errorCode = 'multiple-requests';
              tracker.abort(errorCode);
              declineAllPending();
            } else {
              const verdict = harmlessApprovalCommand(entry.commandInfo.command);
              decideEntry(entry, verdict);
            }
          }
        }
        return;
      }
      if (ev.type !== 'runtime-request.updated') return;
      const payload = ev.payload;
      const id = str(payload.id);
      if (!id) return;
      const status = str(payload.status);
      if (status === 'pending') {
        if (pendingEntries.has(id)) return;
        requestsSeen += 1;
        if (!primaryRequestId) primaryRequestId = id;
        const entry = {
          id,
          payload,
          requestAt: ev.at,
          resolved: false,
          attempted: false,
          responded: false,
          respondedAt: null,
          decision: null,
          commandInfo: null,
          graceTimer: null,
          resolvedAt: null,
          resolvedDecision: null,
          resolvedLocalAt: null,
          respondError: false,
        };
        pendingEntries.set(id, entry);
        if (approvalFields === null && id === primaryRequestId) {
          approvalFields = {
            observed: true,
            kind: str(payload.kind),
            requestId: id,
            command: null,
            commandSource: null,
            cwd: null,
            harmless: false,
            harmlessReason: null,
            decision: null,
            approvalRequestAt: new Date(entry.requestAt).toISOString(),
            approvalRespondedAt: null,
            approvalLatencyMs: null,
            resolvedAt: null,
            resolvedDecision: null,
            approvalResolveLatencyMs: null,
            requestsSeen,
            requestsResponded,
          };
        }
        processPending(entry);
        return;
      }
      if (status === 'resolved') {
        const entry = pendingEntries.get(id);
        if (!entry) return;
        entry.resolved = true;
        clearGrace(entry);
        const localAt = Date.now();
        entry.resolvedLocalAt = localAt;
        entry.resolvedAt = str(payload.resolvedAt) ?? new Date(localAt).toISOString();
        entry.resolvedDecision = str(payload.decision) ?? entry.decision ?? null;
        if (id === primaryRequestId && approvalFields) {
          approvalFields.resolvedAt = entry.resolvedAt;
          approvalFields.resolvedDecision = entry.resolvedDecision;
          approvalFields.approvalResolveLatencyMs = Math.max(0, localAt - entry.requestAt);
          approvalFields.requestsResponded = requestsResponded;
        }
      }
    };
    const offEvents = session.onEvent(onEvent);

    const dispatchMs = Date.now();
    scenario.dispatchAt = new Date(dispatchMs).toISOString();
    scenario.dispatchMs = dispatchMs;
    let dispatchFailed = false;
    try {
      await rpc.request('orchestration.dispatchCommand', messageDispatchPayload({
        rpc,
        threadId,
        evalId: ctx.evalId,
        provider: ctx.config.provider,
        model: ctx.config.model,
        turnNo: 1,
        messageId,
        text: TOOL_PROMPT,
      }), { timeoutMs: 15000 });
    } catch (error) {
      dispatchFailed = true;
      if (!errorCode) errorCode = error instanceof EvalError && error.code === 'rpc-timeout' ? 'timeout' : 'dispatch-failed';
      tracker.abort(errorCode);
    }

    let waitKind = 'aborted';
    let waitCode = errorCode;
    if (!dispatchFailed) {
      const remaining = Math.max(0, dispatchMs + ctx.config.timeoutMs - Date.now());
      try {
        const result = await tracker.waitForTerminal(remaining);
        waitKind = result.kind;
        if (result.code) waitCode = result.code;
      } catch (error) {
        waitKind = 'timeout';
        waitCode = error instanceof EvalError ? error.code : 'timeout';
        if (!errorCode) errorCode = waitCode ?? 'timeout';
      }
    }
    if (waitKind === 'timeout' && !errorCode) errorCode = 'timeout';
    if (waitKind === 'aborted' && waitCode && !errorCode) errorCode = waitCode;

    if (workPromises.size > 0) {
      await Promise.race([
        Promise.allSettled([...workPromises]),
        delay(3000),
      ]);
    }
    for (const timer of graceTimers.splice(0)) clearTimeout(timer);
    offEvents();

    const terminalAt = tracker.terminalAt;
    const runStatus = tracker.runStatus;
    const runId = tracker.runId;
    const turnEvents = eventsFrom(session, baselineSeq, runId);
    const ttft = ttftFromEvents(turnEvents, dispatchMs);
    const totalMs = (terminalAt ?? Date.now()) - dispatchMs;
    scenario.ttftMs = ttft.ttftMs;
    scenario.ttftSource = ttft.ttftSource;
    scenario.streamed = ttft.streamed;
    scenario.totalMs = Math.max(0, totalMs);
    scenario.runStatus = runStatus;
    scenario.runId = runId;
    scenario.reply = ttft.reply;

    if (waitKind === 'terminal' || !dispatchFailed) {
      await delay(300);
      const snapshotAt = Date.now();
      let snapshot = null;
      try {
        const res = await httpFetch(
          ctx.origin,
          `/api/orchestration/threads/${encodeURIComponent(threadId)}/bounded?compactTurnItems=1&deferWork=1`,
          { token: ctx.token, timeoutMs: 10000, orchestration: true },
        );
        if (res.ok) snapshot = await res.json();
      } catch {
        snapshot = null;
      }
      applySnapshotReplyFallback(scenario, snapshot, dispatchMs, snapshotAt, messageId, runId);
      const usage = extractUsageFromSnapshot(snapshot, turnEvents, messageId, runId);
      scenario.providerTurn = usage.providerTurn;
      scenario.turnTokenUsage = usage.turnTokenUsage;
      const tokenUsage = usage.providerTurn ? record(usage.providerTurn.tokenUsage) : {};
      scenario.cacheHitRatio = cacheHitRatio(tokenUsage);
      scenario.turnAggregateCacheHitRatio = usage.turnTokenUsage
        ? cacheHitRatio(usage.turnTokenUsage)
        : null;
    }

    const allCommandItems = [...turnItems.values()].filter(item => item.type === 'command_execution');
    const completedItems = allCommandItems.filter(item => str(item.status) === 'completed');
    let chosenExecution = null;
    const targetCommand = approvalFields?.command ?? null;
    if (targetCommand) {
      const matching = completedItems.filter(item => {
        const raw = commandFromItem(item);
        return raw !== null && raw === targetCommand;
      });
      if (matching.length > 0) chosenExecution = matching[matching.length - 1];
    }
    if (!chosenExecution && completedItems.length > 0) chosenExecution = completedItems[completedItems.length - 1];
    if (!chosenExecution && allCommandItems.length > 0) chosenExecution = allCommandItems[allCommandItems.length - 1];
    let output = null;
    if (chosenExecution) {
      if (typeof chosenExecution.output === 'string') output = chosenExecution.output;
      else if (chosenExecution.output !== undefined && chosenExecution.output !== null) {
        const serialized = safeJsonClone(chosenExecution.output);
        output = typeof serialized === 'string' ? serialized : JSON.stringify(serialized ?? null);
      }
    }
    scenario.commandExecution = {
      observed: allCommandItems.length > 0,
      status: chosenExecution ? str(chosenExecution.status) : null,
      output,
      outputContainsMarker: typeof output === 'string' ? output.includes(TOOL_MARKER) : null,
      startedAt: chosenExecution && chosenExecution.firstAt ? new Date(chosenExecution.firstAt).toISOString() : null,
      completedAt: chosenExecution && chosenExecution.completedAt ? new Date(chosenExecution.completedAt).toISOString() : null,
    };
    scenario.approval = approvalFields ?? scenario.approval;
    scenario.approval.observed = requestsSeen > 0;
    scenario.approval.requestsSeen = requestsSeen;
    scenario.approval.requestsResponded = requestsResponded;
    if (!scenario.approval.requestId && primaryRequestId) {
      scenario.approval.requestId = primaryRequestId;
    }

    const firstCompleted = allCommandItems.some(item => str(item.status) === 'completed');
    const providerUsage = record(record(scenario.providerTurn).tokenUsage);
    const checks = {
      approvalObserved: requestsSeen > 0,
      commandHarmless: scenario.approval.harmless === true,
      decisionAccepted: scenario.approval.decision === 'accept' && scenario.approval.resolvedDecision === 'accept',
      requestsAnswered: requestsResponded === requestsSeen && requestsResponded === 1,
      commandCompleted: firstCompleted,
      outputContainsMarker: typeof scenario.commandExecution.output === 'string'
        ? scenario.commandExecution.output.includes(TOOL_MARKER)
        : null,
      replyContainsMarker: scenario.reply.trim() === TOOL_MARKER,
      runCompleted: runStatus === 'completed',
      usageCachedReported: (
        cacheHitRatio(providerUsage) !== null
        || cacheHitRatio(scenario.turnTokenUsage) !== null
      ),
    };
    scenario.checks = checks;
    if (errorCode) scenario.error = errorCode;
    scenario.ok = errorCode === null && TOOL_REQUIRED_CHECKS.every(key => checks[key] === true);
    tracker.dispose();
  } catch (error) {
    if (!errorCode) errorCode = error instanceof EvalError ? error.code : 'scenario-failed';
    scenario.error = errorCode;
    scenario.ok = false;
  } finally {
    for (const timer of graceTimers.splice(0)) clearTimeout(timer);
    if (session) session.close();
    else if (rpc) rpc.close();
    scenario.finishedAt = new Date().toISOString();
    scenario.durationMs = Date.now() - startedAt;
  }
  return scenario;
}

// ---------------------------------------------------------------------------
// Full evaluation flow + cleanup
// ---------------------------------------------------------------------------

/**
 * @param {EvalConfig} config
 * @returns {Promise<Record<string, unknown>>}
 */
async function runEvaluation(config) {
  const startMs = Date.now();
  const evalId = `t3eval-${startMs}-${randomUUID().slice(0, 8)}`;
  const evalLabel = stampForFile('t3-codian-eval');
  const executable = locateT3Cli();
  const baseDir = resolveBaseDir();
  /** @type {string[]} */
  const secrets = [];
  const cleanupState = {
    projectId: null,
    projectRemoved: true,
    projectVerified: null,
    sessionId: null,
    sessionRevoked: true,
    sessionVerified: null,
    tempDir: null,
    tempDirRemoved: true,
    token: null,
    errors: [],
  };
  const report = {
    schema: SCHEMA,
    generatedAt: new Date(startMs).toISOString(),
    durationMs: 0,
    ok: false,
    error: null,
    server: { origin: null, serverVersion: null, orchestrationProtocolVersion: null },
    config: {
      provider: config.provider,
      model: config.model,
      scenarios: [...config.scenarios],
      timeoutMs: config.timeoutMs,
      platform: process.platform,
      node: process.version,
      harnessVersion: HARNESS_VERSION,
    },
    cleanup: {
      projectRemoved: true,
      projectVerified: null,
      sessionRevoked: true,
      sessionVerified: null,
      tempDirRemoved: true,
      errors: [],
    },
    scenarios: [],
    quotaNotice: quotaNoticeFor(config.provider, config.model),
  };
  let cleanupPromise = null;
  let signalsInstalled = false;
  const onSigint = () => {
    void cleanupOnce().finally(() => process.exit(130));
  };
  const onSigterm = () => {
    void cleanupOnce().finally(() => process.exit(143));
  };
  const installSignals = () => {
    if (signalsInstalled) return;
    signalsInstalled = true;
    process.once('SIGINT', onSigint);
    process.once('SIGTERM', onSigterm);
  };
  const removeSignals = () => {
    if (!signalsInstalled) return;
    signalsInstalled = false;
    process.removeListener('SIGINT', onSigint);
    process.removeListener('SIGTERM', onSigterm);
  };

  const cleanupOnce = () => {
    if (cleanupPromise) return cleanupPromise;
    cleanupPromise = (async () => {
      const errors = cleanupState.errors;
      if (cleanupState.projectId) {
        try {
          const result = await runT3(
            executable,
            ['project', 'remove', cleanupState.projectId, '--force'],
            { timeoutMs: 60000, baseDir },
          );
          const combined = `${result.stdout}\n${result.stderr}`;
          let removed = false;
          if (!result.error && !result.timedOut) {
            if (/Removed project/i.test(combined)) removed = true;
            else if (result.code === 0 && cleanupState.token) {
              const absent = await projectAbsentByApi({
                origin: /** @type {string} */ (report.server.origin),
                token: cleanupState.token,
                projectId: cleanupState.projectId,
              });
              if (absent === true) removed = true;
            }
          }
          if (!removed) errors.push('project-remove-not-confirmed');
          cleanupState.projectRemoved = removed;
        } catch {
          cleanupState.projectRemoved = false;
          errors.push('project-remove-failed');
        }
      }
      if (cleanupState.projectId && cleanupState.token && report.server.origin) {
        try {
          const absent = await projectAbsentByApi({
            origin: /** @type {string} */ (report.server.origin),
            token: cleanupState.token,
            projectId: cleanupState.projectId,
          });
          cleanupState.projectVerified = absent;
          if (absent === false) {
            cleanupState.projectRemoved = false;
            if (!errors.includes('project-still-present')) errors.push('project-still-present');
          }
        } catch {
          cleanupState.projectVerified = null;
        }
      }
      if (cleanupState.sessionId) {
        try {
          const result = await runT3(
            executable,
            ['auth', 'session', 'revoke', cleanupState.sessionId],
            { timeoutMs: 10000, baseDir },
          );
          const combined = `${result.stdout}\n${result.stderr}`;
          const revoked = !result.error && !result.timedOut
            && (result.code === 0 || /Revoked/i.test(combined));
          if (!revoked) errors.push('session-revoke-not-confirmed');
          cleanupState.sessionRevoked = revoked;
        } catch {
          cleanupState.sessionRevoked = false;
          errors.push('session-revoke-failed');
        }
      }
      if (cleanupState.sessionId) {
        try {
          const result = await runT3(executable, ['auth', 'session', 'list', '--json'], { timeoutMs: 10000, baseDir });
          if (!result.error && !result.timedOut && result.code === 0) {
            const parsed = JSON.parse(result.stdout.trim());
            const obj = record(parsed);
            const rows = Array.isArray(parsed) ? parsed : (Array.isArray(obj.sessions) ? obj.sessions : null);
            if (rows) {
              const present = rows.some(row => {
                const entry = record(row);
                return str(entry.sessionId) === cleanupState.sessionId || str(entry.id) === cleanupState.sessionId;
              });
              cleanupState.sessionVerified = !present;
              if (cleanupState.sessionVerified === false) {
                cleanupState.sessionRevoked = false;
                if (!errors.includes('session-still-present')) errors.push('session-still-present');
              }
            } else {
              cleanupState.sessionVerified = null;
            }
          } else {
            cleanupState.sessionVerified = null;
          }
        } catch {
          cleanupState.sessionVerified = null;
        }
      }
      if (cleanupState.tempDir) {
        try {
          rmSync(cleanupState.tempDir, { recursive: true, force: true });
          cleanupState.tempDirRemoved = !existsSync(cleanupState.tempDir);
          if (!cleanupState.tempDirRemoved) errors.push('temp-dir-remove-not-confirmed');
        } catch {
          cleanupState.tempDirRemoved = false;
          errors.push('temp-dir-remove-failed');
        }
      }
      cleanupState.token = null;
    })();
    return cleanupPromise;
  };

  try {
    const runtime = await discoverRuntimeOrigin();
    report.server = {
      origin: runtime.origin,
      serverVersion: runtime.serverVersion,
      orchestrationProtocolVersion: runtime.orchestrationProtocolVersion,
    };
    installSignals();

    const issued = await issueSession(executable, baseDir, evalLabel);
    cleanupState.sessionId = issued.sessionId;
    cleanupState.token = issued.token;
    cleanupState.sessionRevoked = false;
    cleanupState.sessionVerified = null;
    secrets.push(issued.token);
    const uniqueScopes = [...new Set(issued.scopes)];
    const scopesOk = uniqueScopes.length === REQUIRED_SCOPES.length
      && REQUIRED_SCOPES.every(scope => uniqueScopes.includes(scope));
    if (!scopesOk) throw evalError('unexpected-scopes', 'issued session scopes do not match required scopes');

    await verifyAuthSession(runtime.origin, issued.token);

    const tempDir = mkdtempSync(join(tmpdir(), 't3-codian-eval-'));
    cleanupState.tempDir = tempDir;
    cleanupState.tempDirRemoved = false;
    mkdirSync(join(tempDir, 'notes'), { recursive: true });
    writeFileSync(join(tempDir, 'notes', 'eval-note.md'), '# T3-Codian eval fixture\n', 'utf8');

    let hintEmitted = false;
    const buildCleanupHint = hintProjectId => {
      const tempLabel = cleanupState.tempDir ? basename(cleanupState.tempDir) : '(temp dir not created)';
      const baseFlag = baseDir ? ' --base-dir <T3CODE_HOME>' : '';
      const steps = [];
      if (hintProjectId) steps.push(`t3 project remove ${hintProjectId} --force${baseFlag}`);
      steps.push(`list sessions with label ${evalLabel}, then revoke that entry with t3 auth session revoke <sessionId>${baseFlag}`);
      steps.push(cleanupState.tempDir ? `remove ${tempLabel} under the OS temp directory` : 'no temp dir was created');
      return `cleanup-hint: projectId=${hintProjectId ?? '(none)'} label=${evalLabel} tempDir=${tempLabel}\n`
        + `cleanup-hint-manual: ${steps.join(' ; ')}`;
    };
    const recordHint = (hintProjectId, emitStderr) => {
      const hint = buildCleanupHint(hintProjectId);
      reportHints.set(report, hint);
      if (emitStderr && !hintEmitted) {
        hintEmitted = true;
        console.error(`if this run is interrupted, manual cleanup:\n${hint}`);
      }
    };
    recordHint(null, false);

    const projectTitle = stampForFile('t3-codian-eval');
    const addResult = await runT3(
      executable,
      ['project', 'add', '--title', projectTitle, tempDir],
      { timeoutMs: 30000, baseDir },
    );
    const addFailed = Boolean(addResult.error || addResult.timedOut || addResult.code !== 0);
    // Only remove a project after its exact workspace matches this run's private directory.
    const added = addResult.stdout.match(/^Added project ([0-9a-f-]{36}) \(([^\r\n]+)\)\r?$/m);
    const normalizedTemp = normalizePathForCompare(tempDir);
    let parsedProjectId = !addFailed && added && normalizePathForCompare(added[2]) === normalizedTemp
      ? added[1] : null;
    if (!parsedProjectId) {
      const list = await fetchProjectsList({ origin: runtime.origin, token: issued.token });
      const matches = list.entries.filter(entry => normalizePathForCompare(entry.workspaceRoot) === normalizedTemp);
      if (matches.length === 1) parsedProjectId = matches[0].id;
    }
    if (!parsedProjectId) {
      const reason = addResult.error ? 'spawn-failed' : addResult.timedOut ? 'timeout' : `exit-${String(addResult.code)}`;
      throw evalError('project-add-parse-failure', reason);
    }
    cleanupState.projectId = parsedProjectId;
    cleanupState.projectRemoved = false;
    cleanupState.projectVerified = null;
    recordHint(parsedProjectId, true);

    const evalCtx = {
      origin: runtime.origin,
      token: issued.token,
      secrets,
      executable,
      baseDir,
      evalId,
      projectId: parsedProjectId,
      config,
    };
    await checkModelAvailability(evalCtx);

    for (const name of config.scenarios) {
      const scenario = name === 'tool-approval'
        ? await runToolApprovalScenario(evalCtx)
        : await runTextScenario(evalCtx, name);
      report.scenarios.push(scenario);
    }
  } catch (error) {
    const code = error instanceof EvalError ? error.code : 'fatal-error';
    report.error = error instanceof EvalError
      ? code
      : `fatal-error: ${redactSensitiveText(errorMessage(error), secrets)}`;
  } finally {
    await cleanupOnce();
    removeSignals();
  }

  report.cleanup = {
    projectRemoved: cleanupState.projectRemoved,
    projectVerified: cleanupState.projectVerified,
    sessionRevoked: cleanupState.sessionRevoked,
    sessionVerified: cleanupState.sessionVerified,
    tempDirRemoved: cleanupState.tempDirRemoved,
    errors: [...cleanupState.errors],
  };
  report.durationMs = Date.now() - startMs;
  const scenarios = Array.isArray(report.scenarios) ? report.scenarios : [];
  report.ok = report.error === null
    && scenarios.every(item => record(item).ok === true)
    && cleanupState.projectRemoved === true
    && cleanupState.projectVerified === true
    && cleanupState.sessionRevoked === true
    && cleanupState.sessionVerified === true
    && cleanupState.tempDirRemoved === true;

  const redacted = /** @type {Record<string, unknown>} */ (redactValue(report, secrets));
  capReportExcerpts(redacted);
  const hint = reportHints.get(report);
  if (hint) reportHints.set(redacted, hint);
  return redacted;
}

/**
 * @param {Record<string, unknown>} report
 */
function capReportExcerpts(report) {
  const scenarios = Array.isArray(report.scenarios) ? report.scenarios : [];
  for (const rawScenario of scenarios) {
    const scenario = record(rawScenario);
    if (Array.isArray(scenario.turns)) {
      for (const rawTurn of scenario.turns) {
        const turn = record(rawTurn);
        if (typeof turn.reply === 'string') turn.reply = truncateText(turn.reply, 2000);
      }
    } else if (scenario.name === 'tool-approval') {
      const approval = record(scenario.approval);
      if (typeof approval.command === 'string') approval.command = truncateText(approval.command, 500);
      if (typeof scenario.reply === 'string') scenario.reply = truncateText(scenario.reply, 2000);
      const execution = record(scenario.commandExecution);
      if (typeof execution.output === 'string') execution.output = truncateText(execution.output, 2000);
    }
  }
}

// ---------------------------------------------------------------------------
// Help / dry-run / self-test
// ---------------------------------------------------------------------------

const HELP_TEXT = `t3-codian-eval/v1 - zero-dependency evaluation harness for T3-Codian

Requirements:
  - Node.js 22 or newer (uses built-in fetch and WebSocket)
  - A running local T3 Code server on a loopback http origin (127.0.0.1, localhost, [::1])
  - The t3 CLI available (~/.t3/bin/t3.cmd on Windows; ~/.local/bin/t3 or PATH on POSIX)
  - A ready provider instance reported by server.getConfig with the selected model slug listed

Usage:
  node scripts/eval/t3-eval.mjs [flags]
  node scripts/eval/t3-eval.mjs --provider codex --model minimax-cn/MiniMax-M3.1-Flash --out .autonomous-dev/eval/run-<ts>.json

Flags:
  --provider <id>        T3 provider instanceId (default: codex)
  --model <slug>         Model slug (default: minimax-cn/MiniMax-M3.1-Flash)
  --scenarios <list>     Defaults to kv-cache,tool-approval. Optional context-pack uses Node TypeScript stripping.
  --out <path>           Optional; write the redacted JSON report to this path. If omitted only the
                         stdout summary is printed. Parent directories are created automatically;
                         .autonomous-dev/ is gitignored.
  --timeout-ms <ms>      Per-turn timeout, integer 1000..600000 (default: 120000)
  --dry-run              Print the planned run without calling t3, the network, or writing files
  --self-test            Run built-in pure-function assertions
  --help                 Show this help

Exit codes:
  0       ok, or --help/--dry-run/--self-test passed
  1       evaluation failed, report write failed, or --self-test assertions failed
  2       usage error
  130/143 interrupted (SIGINT/SIGTERM) after cleanup

Safety:
  Only loopback http origins (127.0.0.1, localhost, [::1]) are accepted.
  Sessions are scoped to orchestration:read + orchestration:operate and revoked on exit.
  Tokens and websocket tickets stay in memory and are redacted from all output.
  Real runs invoke the selected model through the local T3 server and consume its provider quota.`;

/**
 * @param {EvalConfig} config
 * @returns {string}
 */
function renderDryRun(config) {
  const lines = [];
  lines.push('dry-run: no t3 CLI calls, no network requests, no filesystem writes');
  lines.push(
    `config: provider=${config.provider} model=${config.model} `
    + `scenarios=${config.scenarios.join(',')} timeoutMs=${config.timeoutMs} out=${config.out ?? '(none)'}`,
  );
  lines.push('origin candidates (T3CODE_HOME if absolute, otherwise ~/.t3):');
  lines.push('  - <home>/userdata/server-runtime.json');
  lines.push('  - <home>/userdata/dev/server-runtime.json');
  lines.push('planned steps:');
  lines.push('  1. read server-runtime.json origin; require loopback http origin; GET /.well-known/t3/environment (protocol 2)');
  lines.push('  2. t3 auth session issue --scope orchestration:read --scope orchestration:operate --ttl 15m --label t3-codian-eval-<epochMs> --json');
  lines.push('  3. GET /api/auth/session with Bearer preflight before any project write');
  lines.push('  4. create temp dir under OS tmpdir with notes/eval-note.md; t3 project add --title t3-codian-eval-<ts> <tempDir>');
  lines.push('  5. mint WS ticket; server.getConfig preflight (provider ready + model listed)');
  for (let i = 0; i < config.scenarios.length; i += 1) {
    const name = config.scenarios[i];
    const stepLabel = `6${String.fromCharCode(97 + i)}`;
    if (name === 'kv-cache') {
      lines.push(`  ${stepLabel}. scenario kv-cache: fresh approval-required thread; 2 message.dispatch turns; TTFT + bounded snapshot usage`);
    } else if (name === 'context-pack') {
      lines.push(`  ${stepLabel}. scenario context-pack: fresh approval-required thread; 8 message.dispatch turns; synthetic selection, repeat, revision, path, Related, removal and clear`);
    } else {
      lines.push(`  ${stepLabel}. scenario tool-approval: fresh approval-required thread; 1 turn; allowlist-gated runtime-request.respond; bounded snapshot usage`);
    }
  }
  lines.push('  7. cleanup order: t3 project remove <projectId> --force; verify GET /api/projects; t3 auth session revoke <sessionId>; verify session absent; delete temp dir');
  lines.push('report schema: t3-codian-eval/v1');
  lines.push(`quota: ${quotaNoticeFor(config.provider, config.model)}`);
  return lines.join('\n');
}

/**
 * @param {unknown} actual
 * @param {unknown} expected
 * @param {string} [label]
 * @returns {boolean}
 */
function sameConfig(actual, expected, label = 'config') {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label} mismatch: ${JSON.stringify(actual)}`);
  }
  return true;
}

/**
 * Runs built-in pure-function assertions. Performs no I/O, network, or t3 calls.
 * @returns {{ passed: number, failed: number, total: number, ok: boolean, results: Array<{ name: string, pass: boolean, error: string | null }> }}
 */
export function runSelfTest() {
  const results = [];
  /**
   * @param {string} name
   * @param {() => boolean} fn
   */
  const test = (name, fn) => {
    try {
      const pass = fn();
      if (!pass) throw new Error('returned false');
      results.push({ name, pass: true, error: null });
    } catch (error) {
      results.push({ name, pass: false, error: errorMessage(error) });
    }
  };
  const expect = (condition, message = 'assertion failed') => {
    if (!condition) throw new Error(message);
    return true;
  };
  const throwsUsage = argv => {
    try {
      parseEvalArgs(argv);
      return false;
    } catch (error) {
      return error instanceof EvalUsageError && error.exitCode === 2;
    }
  };

  // --- allowlist accepts ---
  test('allowlist: observed pwsh absolute path', () => expect(
    harmlessApprovalCommand('"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\'').harmless === true,
  ));
  test('allowlist: bare pwsh', () => expect(
    harmlessApprovalCommand('pwsh -Command \'echo T3-CODIAN-TOOL-OK\'').harmless === true,
  ));
  test('allowlist: pwsh.exe', () => expect(
    harmlessApprovalCommand('pwsh.exe -Command \'echo T3-CODIAN-TOOL-OK\'').harmless === true,
  ));
  test('allowlist: other drive path', () => expect(
    harmlessApprovalCommand('"D:\\Tools\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\'').harmless === true,
  ));
  test('allowlist: doubled backslashes in JSON-ish path', () => expect(
    harmlessApprovalCommand('"C:\\\\Program Files\\\\PowerShell\\\\7\\\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\'').harmless === true,
  ));

  // --- allowlist rejects ---
  const rejectCases = [
    ['semicolon compound', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\'; Remove-Item -Recurse -Force .'],
    ['pipe', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\' | Out-File pwn.txt'],
    ['redirect out', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\' > pwn.txt'],
    ['redirect in', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\' < in.txt'],
    ['ampersand chain', 'echo T3-CODIAN-TOOL-OK & del notes\\eval-note.md'],
    ['double ampersand', 'pwsh -Command \'echo T3-CODIAN-TOOL-OK\' && del /s /q *'],
    ['subexpression', 'pwsh -Command "echo T3-CODIAN-TOOL-OK $(Remove-Item -Recurse .)"'],
    ['backtick', 'pwsh -Command \'echo T3-CODIAN-TOOL-OK `whoami`\''],
    ['newline injection', 'pwsh -Command \'echo T3-CODIAN-TOOL-OK\'\nwhoami'],
    ['crlf injection', 'pwsh -Command \'echo T3-CODIAN-TOOL-OK\'\r\nwhoami'],
    ['newline cwd compound del', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\'\ncwd & del notes\\eval-note.md'],
    ['newline cwd semicolon whoami', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\'\ncwd ; whoami'],
    ['encoded command', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -EncodedCommand ZQBjAGgAbwA='],
    ['cmd wrapper', 'cmd /c echo T3-CODIAN-TOOL-OK'],
    ['lowercase flag', 'pwsh -command \'echo T3-CODIAN-TOOL-OK\''],
    ['lowercase echo', 'pwsh -Command \'echo t3-codian-tool-ok\''],
    ['powershell.exe', 'powershell.exe -Command \'echo T3-CODIAN-TOOL-OK\''],
    ['extra flag', 'pwsh -NoProfile -Command \'echo T3-CODIAN-TOOL-OK\''],
    ['bare echo', 'echo T3-CODIAN-TOOL-OK'],
    ['double quoted payload', 'pwsh -Command "echo T3-CODIAN-TOOL-OK"'],
    ['dotdot path', '"C:\\Tools\\..\\Windows\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\''],
    ['empty string', ''],
    ['whitespace only', '   '],
    ['too long', `pwsh -Command '${'echo T3-CODIAN-TOOL-OK'.padEnd(260, ' ')}'`],
    ['trailing comment', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\' #c'],
    ['invoke web', 'Invoke-WebRequest http://example.invalid'],
    ['curl', 'curl http://example.invalid'],
  ];
  for (const [label, command] of rejectCases) {
    test(`allowlist reject: ${label}`, () => {
      const result = harmlessApprovalCommand(command);
      return expect(result.harmless === false && result.reason === 'not-allowlisted', JSON.stringify(result));
    });
  }
  test('allowlist reject: null', () => expect(harmlessApprovalCommand(null).harmless === false));
  test('allowlist reject: undefined', () => expect(harmlessApprovalCommand(undefined).harmless === false));
  test('allowlist reject: number', () => expect(harmlessApprovalCommand(42).harmless === false));
  test('allowlist reject: control char', () => expect(
    harmlessApprovalCommand('pwsh -Command \'echo T3-CODIAN-TOOL-OK\'\u0007').harmless === false,
  ));

  // --- redaction ---
  test('redact: bearer token', () => expect(
    !redactSensitiveText('Authorization: Bearer abc.def.ghi').includes('abc.def.ghi'),
  ));
  test('redact: dpop token', () => expect(
    !redactSensitiveText('DPoP zzz-yyy').includes('zzz-yyy'),
  ));
  test('redact: wsTicket query', () => expect(
    !redactSensitiveText('ws://127.0.0.1/ws?orchestrationProtocol=2&wsTicket=ticket123').includes('ticket123'),
  ));
  test('redact: token query', () => expect(
    !redactSensitiveText('http://x/?token=abc123&x=1').includes('abc123'),
  ));
  test('redact: json token field', () => expect(
    !redactSensitiveText('{"sessionId":"s1","token":"topsecret"}').includes('topsecret'),
  ));
  test('redact: escaped json ticket field', () => expect(
    !redactSensitiveText('{\\"wsTicket\\":\\"escapedsecret\\"}').includes('escapedsecret'),
  ));
  test('redact: known secret literal', () => expect(
    !redactSensitiveText('leaked superSecretValue here', ['superSecretValue']).includes('superSecretValue'),
  ));
  test('redact: idempotent', () => {
    const once = redactSensitiveText('Authorization: Bearer abc123 wsTicket=xyz789');
    return expect(redactSensitiveText(once) === once, `changed to ${once}`);
  });
  test('redact: preserves harmless prose', () => expect(
    redactSensitiveText('the token count was 5') === 'the token count was 5',
  ));

  // --- cacheHitRatio ---
  test('ratio: object 25/100', () => expect(cacheHitRatio({ inputTokens: 100, cachedInputTokens: 25 }) === 0.25));
  test('ratio: positional 25/100', () => expect(cacheHitRatio(25, 100) === 0.25));
  test('ratio: zero cached', () => expect(cacheHitRatio({ inputTokens: 100, cachedInputTokens: 0 }) === 0));
  test('ratio: zero input is null', () => expect(cacheHitRatio({ inputTokens: 0, cachedInputTokens: 5 }) === null));
  test('ratio: negative input is null', () => expect(cacheHitRatio({ inputTokens: -5, cachedInputTokens: 5 }) === null));
  test('ratio: missing fields null', () => expect(cacheHitRatio({}) === null));
  test('ratio: rounding 1/3', () => expect(cacheHitRatio({ inputTokens: 3, cachedInputTokens: 1 }) === 0.3333));

  // --- parseEvalArgs ---
  test('args: defaults', () => sameConfig(
    parseEvalArgs([]),
    {
      help: false,
      dryRun: false,
      selfTest: false,
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      scenarios: ['kv-cache', 'tool-approval'],
      out: null,
      timeoutMs: DEFAULT_TIMEOUT_MS,
    },
  ));
  test('args: inline value and dedupe scenarios', () => {
    const cfg = parseEvalArgs(['--provider=codex', '--model=minimax-cn/MiniMax-M3.1-Flash', '--scenarios=kv-cache,kv-cache,tool-approval', '--timeout-ms=30000', '--out=out.json']);
    return expect(
      cfg.scenarios.length === 2 && cfg.scenarios[0] === 'kv-cache' && cfg.scenarios[1] === 'tool-approval'
      && cfg.timeoutMs === 30000 && cfg.out === 'out.json' && cfg.provider === 'codex',
    );
  });
  test('args: --flag value form', () => {
    const cfg = parseEvalArgs(['--scenarios', 'tool-approval', '--timeout-ms', '1000']);
    return expect(cfg.scenarios.length === 1 && cfg.scenarios[0] === 'tool-approval' && cfg.timeoutMs === 1000);
  });
  test('args: help alone', () => expect(parseEvalArgs(['--help']).help === true));
  test('args: dry-run flag', () => expect(parseEvalArgs(['--dry-run']).dryRun === true));
  test('args: self-test flag', () => expect(parseEvalArgs(['--self-test']).selfTest === true));
  test('args: unknown flag throws', () => expect(throwsUsage(['--nope'])));
  test('args: missing value throws', () => expect(throwsUsage(['--provider'])));
  test('args: missing value before flag throws', () => expect(throwsUsage(['--provider', '--dry-run'])));
  test('args: empty value throws', () => expect(throwsUsage(['--out='])));
  test('args: unknown scenario throws', () => expect(throwsUsage(['--scenarios', 'nope'])));
  test('args: empty scenario throws', () => expect(throwsUsage(['--scenarios', 'kv-cache,,tool-approval'])));
  test('args: timeout too small throws', () => expect(throwsUsage(['--timeout-ms', '999'])));
  test('args: timeout too large throws', () => expect(throwsUsage(['--timeout-ms', '600001'])));
  test('args: timeout non-integer throws', () => expect(throwsUsage(['--timeout-ms', 'abc'])));
  test('args: timeout decimal throws', () => expect(throwsUsage(['--timeout-ms', '1500.5'])));
  test('args: dry-run + self-test throws', () => expect(throwsUsage(['--dry-run', '--self-test'])));
  test('args: help with other flags throws', () => expect(throwsUsage(['--help', '--dry-run'])));
  test('args: positional arg throws', () => expect(throwsUsage(['positional'])));
  test('args: conflicting duplicate throws', () => expect(throwsUsage(['--provider', 'a', '--provider', 'b'])));
  test('args: boolean with value throws', () => expect(throwsUsage(['--dry-run=true'])));

  // --- loopback origin validation ---
  test('loopback: 127.0.0.1 http', () => expect(isLoopbackOrigin('http://127.0.0.1:3773') === true));
  test('loopback: localhost http', () => expect(isLoopbackOrigin('http://localhost:3773') === true));
  test('loopback: ipv6 loopback http', () => expect(isLoopbackOrigin('http://[::1]:3773') === true));
  test('loopback: remote host rejected', () => expect(isLoopbackOrigin('http://example.com:3773') === false));
  test('loopback: https rejected', () => expect(isLoopbackOrigin('https://127.0.0.1:3773') === false));
  test('loopback: credentials rejected', () => expect(isLoopbackOrigin('http://user:pass@127.0.0.1:3773') === false));
  test('loopback: path rejected', () => expect(isLoopbackOrigin('http://127.0.0.1:3773/api') === false));
  test('loopback: query rejected', () => expect(isLoopbackOrigin('http://127.0.0.1:3773?x=1') === false));
  test('loopback: hash rejected', () => expect(isLoopbackOrigin('http://127.0.0.1:3773#x') === false));
  test('loopback: invalid url rejected', () => expect(isLoopbackOrigin('not a url') === false));

  // --- extractApprovalCommand ---
  const canonicalCommand = 'pwsh -Command \'echo T3-CODIAN-TOOL-OK\'';
  test('extract: direct detail.command', () => {
    const info = extractApprovalCommand({ id: 'r1', detail: { command: canonicalCommand } }, []);
    return expect(info.source === 'runtime-request' && info.command === canonicalCommand);
  });
  test('extract: direct request command field', () => {
    const info = extractApprovalCommand({ id: 'r1b', command: 'echo direct' }, []);
    return expect(info.source === 'runtime-request' && info.command === 'echo direct' && info.raw === 'echo direct');
  });
  test('extract: nested detail.input.command', () => {
    const info = extractApprovalCommand({ id: 'r1c', detail: { input: { command: 'echo hi' } } }, []);
    return expect(info.source === 'runtime-request' && info.command === 'echo hi');
  });
  test('extract: preserves raw newline and cwd line in direct command', () => {
    const raw = `${canonicalCommand}\ncwd C:\\Tools`;
    const info = extractApprovalCommand({ id: 'r1d', detail: { command: raw } }, []);
    return expect(
      info.command === raw && info.raw === raw && info.cwd === null && info.source === 'runtime-request'
      && harmlessApprovalCommand(info.command).harmless === false,
    );
  });
  test('extract: via approval_request nativeItemRef link', () => {
    const info = extractApprovalCommand({ id: 'r2', providerTurnId: 'pt1' }, [
      { id: 'a1', type: 'approval_request', requestId: 'r2', nativeItemRef: { driver: 'codex', nativeId: 'item-9' } },
      { id: 'c1', type: 'command_execution', nativeItemRef: { driver: 'codex', nativeId: 'item-9' }, input: 'echo linked' },
    ]);
    return expect(info.source === 'turn-item:nativeItemRef' && info.command === 'echo linked');
  });
  test('extract: approval item exists with missing linked command ignores other command', () => {
    const info = extractApprovalCommand({ id: 'r3', providerTurnId: 'pt2' }, [
      { id: 'a1', type: 'approval_request', requestId: 'r3', nativeItemRef: { driver: 'codex', nativeId: 'missing' } },
      { id: 'c1', type: 'command_execution', providerTurnId: 'pt2', nativeItemRef: { driver: 'codex', nativeId: 'other' }, input: canonicalCommand },
    ]);
    return expect(info.command === null && info.source === null);
  });
  test('extract: no approval with rm command and allowlisted echo stays unresolved', () => {
    const info = extractApprovalCommand({ id: 'r4', providerTurnId: 'pt3' }, [
      { id: 'c1', type: 'command_execution', providerTurnId: 'pt3', ordinal: 1, input: 'Remove-Item -Recurse -Force .' },
      { id: 'c2', type: 'command_execution', providerTurnId: 'pt3', ordinal: 2, input: canonicalCommand },
    ]);
    return expect(info.command === null && info.source === null);
  });
  test('extract: no approval with single allowlisted command resolves', () => {
    const info = extractApprovalCommand({ id: 'r5', nodeId: 'n1' }, [
      { id: 'c1', type: 'command_execution', nodeId: 'n1', input: canonicalCommand },
    ]);
    return expect(info.command === canonicalCommand && info.source === 'turn-item:single-command');
  });
  test('extract: multiple command items without approval unresolved', () => {
    const info = extractApprovalCommand({ id: 'r6', nodeId: 'n1' }, [
      { id: 'c1', type: 'command_execution', nodeId: 'n1', ordinal: 2, input: 'echo a' },
      { id: 'c2', type: 'command_execution', nodeId: 'n1', ordinal: 2, input: 'echo b' },
    ]);
    return expect(info.command === null && info.source === null);
  });
  test('extract: ambiguous nativeItemRef unresolved', () => {
    const info = extractApprovalCommand({ id: 'r7', detail: {}, providerTurnId: 'pt4' }, [
      { id: 'a1', type: 'approval_request', requestId: 'r7', nativeItemRef: { driver: 'codex', nativeId: 'x' } },
      { id: 'c1', type: 'command_execution', nativeItemRef: { driver: 'codex', nativeId: 'x' }, input: 'echo a' },
      { id: 'c2', type: 'command_execution', nativeItemRef: { driver: 'codex', nativeId: 'x' }, input: 'echo b' },
    ]);
    return expect(info.command === null && info.source === null);
  });
  test('extract: no command returns nulls', () => {
    const info = extractApprovalCommand({ id: 'r8' }, []);
    return expect(info.command === null && info.raw === null && info.cwd === null && info.source === null);
  });
  test('extract: single command_execution object input resolves', () => {
    const info = extractApprovalCommand({ id: 'r9', nodeId: 'n2' }, [
      { id: 'c1', type: 'command_execution', nodeId: 'n2', input: { command: 'echo object' } },
    ]);
    return expect(info.command === 'echo object' && info.source === 'turn-item:single-command');
  });

  // --- ttftFromEvents ---
  test('ttft: stream with growth', () => {
    const result = ttftFromEvents([
      { at: 1000, type: 'turn-item.updated', payload: { type: 'assistant_message', text: 'E' } },
      { at: 1200, type: 'turn-item.updated', payload: { type: 'assistant_message', text: 'EVAL-TURN-1' } },
    ], 900);
    return expect(
      result.ttftSource === 'stream' && result.ttftMs === 100 && result.streamed === true && result.reply === 'EVAL-TURN-1',
    );
  });
  test('ttft: stream explicit streaming flag', () => {
    const result = ttftFromEvents([
      { at: 1500, type: 'turn-item.updated', payload: { type: 'assistant_message', text: 'EVAL-TURN-1', streaming: true } },
    ], 1000);
    return expect(result.ttftMs === 500 && result.streamed === true && result.ttftSource === 'stream');
  });
  test('ttft: final fallback from message.updated', () => {
    const result = ttftFromEvents([
      { at: 1700, type: 'message.updated', payload: { role: 'assistant', text: 'EVAL-TURN-1' } },
    ], 1000);
    return expect(result.ttftSource === 'final' && result.ttftMs === 700 && result.streamed === false && result.reply === 'EVAL-TURN-1');
  });
  test('ttft: none', () => {
    const result = ttftFromEvents([], 1000);
    return expect(result.ttftSource === 'none' && result.ttftMs === null && result.streamed === false && result.reply === '');
  });
  test('ttft: ignores events before dispatch', () => {
    const result = ttftFromEvents([
      { at: 500, type: 'turn-item.updated', payload: { type: 'assistant_message', text: 'old' } },
      { at: 1100, type: 'turn-item.updated', payload: { type: 'assistant_message', text: 'new' } },
    ], 1000);
    return expect(result.ttftMs === 100 && result.reply === 'new');
  });
  test('ttft: nested event envelope', () => {
    const result = ttftFromEvents([
      { at: 1300, event: { type: 'turn-item.updated', payload: { type: 'assistant_message', text: 'ok' } } },
    ], 1000);
    return expect(result.ttftSource === 'stream' && result.ttftMs === 300 && result.reply === 'ok');
  });

  // --- urlsMatch / report summary ---
  test('urls: win32 case-insensitive', () => expect(
    urlsMatch('file:///e:/x/t3-eval.mjs', 'file:///E:/x/t3-eval.mjs', 'win32') === true,
  ));
  test('urls: linux case-sensitive', () => expect(
    urlsMatch('file:///e:/x/t3-eval.mjs', 'file:///E:/x/t3-eval.mjs', 'linux') === false,
  ));
  test('summary: includes schema line and no secret', () => {
    const report = {
      schema: SCHEMA,
      ok: false,
      server: { origin: 'http://127.0.0.1:3773', serverVersion: '1.2.3', orchestrationProtocolVersion: 2 },
      config: { provider: 'codex', model: 'm', scenarios: ['kv-cache'], timeoutMs: 120000 },
      cleanup: { projectRemoved: true, projectVerified: true, sessionRevoked: true, sessionVerified: true, tempDirRemoved: true, errors: [] },
      scenarios: [{
        name: 'kv-cache',
        ok: false,
        error: 'unexpected-approval-request',
        threadId: 't1',
        durationMs: 10,
        turns: [{
          index: 1,
          runStatus: 'failed',
          ttftMs: 5,
          ttftSource: 'stream',
          streamed: true,
          totalMs: 50,
          cacheHitRatio: null,
          providerTurn: { tokenUsage: { inputTokens: 10, cachedInputTokens: 0 } },
          checks: { replyExpected: false },
        }],
        checks: { turnsCompleted: false, turn1Reply: false, turn2Marker: false, turn2CacheHit: false },
      }],
      quotaNotice: 'notice',
    };
    const summary = summarizeReport(report, 'report.json');
    return expect(
      summary.startsWith('t3-codian-eval/v1 ok=false')
      && summary.includes('unexpected-approval-request')
      && summary.includes('report: report.json')
      && !summary.includes('Bearer ')
      && !summary.includes('wsTicket='),
    );
  });
  test('summary: redacts embedded bearer token', () => {
    const report = {
      schema: SCHEMA,
      ok: false,
      server: { origin: 'http://127.0.0.1:3773', serverVersion: null, orchestrationProtocolVersion: 2 },
      config: { provider: 'codex', model: 'm', scenarios: [], timeoutMs: 1000 },
      cleanup: { projectRemoved: true, sessionRevoked: true, tempDirRemoved: true, errors: ['Authorization: Bearer leaked-token'] },
      scenarios: [],
    };
    const summary = summarizeReport(report);
    return expect(!summary.includes('leaked-token'));
  });
  test('summary: tool labels, streamed flag, and legend', () => {
    const report = {
      schema: SCHEMA,
      ok: true,
      server: { origin: 'http://127.0.0.1:3773', serverVersion: '1.2.3', orchestrationProtocolVersion: 2 },
      config: { provider: 'codex', model: 'm', scenarios: ['tool-approval'], timeoutMs: 1000 },
      cleanup: { projectRemoved: true, projectVerified: true, sessionRevoked: true, sessionVerified: true, tempDirRemoved: true, errors: [] },
      scenarios: [{
        name: 'tool-approval',
        ok: true,
        error: null,
        threadId: 't1',
        durationMs: 10,
        streamed: true,
        ttftMs: 1,
        ttftSource: 'stream',
        totalMs: 2,
        cacheHitRatio: 0.5,
        turnAggregateCacheHitRatio: 0.4,
        approval: {
          observed: true,
          decision: 'accept',
          resolvedDecision: 'accept',
          approvalLatencyMs: 5,
          approvalResolveLatencyMs: 7,
          commandSource: 'turn-item:single-command',
          command: 'pwsh',
        },
        commandExecution: { status: 'completed', outputContainsMarker: true },
        providerTurn: { tokenUsage: { inputTokens: 10, cachedInputTokens: 5 } },
        turnTokenUsage: { inputTokens: 10, cachedInputTokens: 4 },
        checks: {},
      }],
      quotaNotice: 'notice',
    };
    const summary = summarizeReport(report);
    return expect(
      summary.includes('note: ttftMs =')
      && summary.includes('approvalLatencyMs=5')
      && summary.includes('resolveLatencyMs=7')
      && summary.includes('commandStatus=completed')
      && summary.includes('streamed=true')
      && !summary.includes('tool: completed='),
    );
  });

  const passed = results.filter(result => result.pass).length;
  const failed = results.length - passed;
  return { passed, failed, total: results.length, ok: failed === 0, results };
}

// ---------------------------------------------------------------------------
// CLI entry
// ---------------------------------------------------------------------------

/**
 * @param {string[]} argv
 * @returns {Promise<number>}
 */
async function runCli(argv) {
  let config;
  try {
    config = parseEvalArgs(argv);
  } catch (error) {
    if (error instanceof EvalUsageError) {
      console.error(`t3-eval: ${redactSensitiveText(error.message)}`);
      return 2;
    }
    console.error(`t3-eval: ${redactSensitiveText(errorMessage(error))}`);
    return 2;
  }
  if (config.help) {
    console.log(HELP_TEXT);
    return 0;
  }
  if (config.dryRun) {
    console.log(renderDryRun(config));
    return 0;
  }
  if (config.selfTest) {
    const result = runSelfTest();
    for (const entry of result.results) {
      if (entry.pass) console.log(`PASS ${entry.name}`);
      else console.log(`FAIL ${entry.name}: ${entry.error ?? 'failed'}`);
    }
    console.log(`self-test: ${result.passed} passed, ${result.failed} failed`);
    return result.failed === 0 ? 0 : 1;
  }

  const report = await runEvaluation(config);
  let writeFailed = false;
  if (config.out) {
    try {
      const target = resolve(config.out);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    } catch (error) {
      writeFailed = true;
      console.error(`t3-eval: failed to write report: ${redactSensitiveText(errorMessage(error))}`);
    }
  }
  const reportPath = config.out ? (writeFailed ? `${config.out} (write failed)` : config.out) : null;
  console.log(summarizeReport(report, reportPath));
  const cleanup = record(report.cleanup);
  const cleanupErrors = Array.isArray(cleanup.errors) ? cleanup.errors : [];
  const cleanupIssues = cleanupErrors.length > 0
    || cleanup.projectRemoved !== true
    || cleanup.sessionRevoked !== true
    || cleanup.tempDirRemoved !== true
    || cleanup.projectVerified === false
    || cleanup.sessionVerified === false;
  if (cleanupIssues) {
    const hint = reportHints.get(report);
    if (hint) console.log(hint);
  }
  return report.ok === true && !writeFailed ? 0 : 1;
}

if (isMainModule()) {
  try {
    process.exitCode = await runCli(process.argv.slice(2));
  } catch (error) {
    console.error(`t3-eval: ${redactSensitiveText(errorMessage(error))}`);
    process.exitCode = 1;
  }
}
