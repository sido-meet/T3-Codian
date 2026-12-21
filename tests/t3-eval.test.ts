import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  cacheHitRatio,
  extractApprovalCommand,
  harmlessApprovalCommand,
  isLoopbackOrigin,
  parseEvalArgs,
  redactSensitiveText,
  summarizeReport,
  ttftFromEvents,
  urlsMatch,
} from '../scripts/eval/t3-eval.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const evalScript = join(repoRoot, 'scripts', 'eval', 't3-eval.mjs');

const runEvalCli = (args: string[], options: { includeOut?: boolean } = {}) => {
  const privDir = mkdtempSync(join(tmpdir(), 't3-eval-test-'));
  const outPath = join(privDir, 'out.json');
  const fullArgs = options.includeOut === false ? args : [...args, '--out', outPath];
  try {
    const result = spawnSync(process.execPath, [evalScript, ...fullArgs], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30_000,
      windowsHide: true,
      env: { ...process.env, TMP: privDir, TEMP: privDir },
    });
    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(readdirSync(privDir)).toEqual([]);
    expect(existsSync(outPath)).toBe(false);
    return result;
  } finally {
    rmSync(privDir, { recursive: true, force: true });
  }
};

const usageExitCode = (argv: string[]): number => {
  try {
    parseEvalArgs(argv);
  } catch (error) {
    const exitCode = error instanceof Error
      ? (error as unknown as { exitCode?: unknown }).exitCode
      : undefined;
    return typeof exitCode === 'number' ? exitCode : -1;
  }
  return 0;
};

const canonicalCommand = '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\'';

describe('parseEvalArgs', () => {
  it('returns documented defaults for no arguments', () => {
    expect(parseEvalArgs([])).toEqual({
      help: false,
      dryRun: false,
      selfTest: false,
      provider: 'codex',
      model: 'minimax-cn/MiniMax-M3.1-Flash',
      scenarios: ['kv-cache', 'tool-approval'],
      out: null,
      timeoutMs: 120000,
    });
  });

  it('parses --flag value form', () => {
    const config = parseEvalArgs([
      '--provider', 'codex',
      '--model', 'minimax-cn/MiniMax-M3.1-Flash',
      '--scenarios', 'tool-approval',
      '--timeout-ms', '1000',
      '--out', 'reports/eval.json',
    ]);
    expect(config.provider).toBe('codex');
    expect(config.model).toBe('minimax-cn/MiniMax-M3.1-Flash');
    expect(config.scenarios).toEqual(['tool-approval']);
    expect(config.timeoutMs).toBe(1000);
    expect(config.out).toBe('reports/eval.json');
  });

  it('parses --flag=value form', () => {
    const config = parseEvalArgs([
      '--provider=codex',
      '--model=minimax-cn/MiniMax-M3.1-Flash',
      '--scenarios=kv-cache',
      '--timeout-ms=30000',
      '--out=out.json',
    ]);
    expect(config.provider).toBe('codex');
    expect(config.model).toBe('minimax-cn/MiniMax-M3.1-Flash');
    expect(config.scenarios).toEqual(['kv-cache']);
    expect(config.timeoutMs).toBe(30000);
    expect(config.out).toBe('out.json');
  });

  it('deduplicates scenarios while preserving order', () => {
    const config = parseEvalArgs(['--scenarios=kv-cache,kv-cache,tool-approval, kv-cache']);
    expect(config.scenarios).toEqual(['kv-cache', 'tool-approval']);
  });

  it('accepts boundary timeouts', () => {
    expect(parseEvalArgs(['--timeout-ms', '1000']).timeoutMs).toBe(1000);
    expect(parseEvalArgs(['--timeout-ms', '600000']).timeoutMs).toBe(600000);
  });

  it('accepts boolean flags alone', () => {
    expect(parseEvalArgs(['--dry-run']).dryRun).toBe(true);
    expect(parseEvalArgs(['--self-test']).selfTest).toBe(true);
    expect(parseEvalArgs(['--help']).help).toBe(true);
  });

  it('rejects an unknown scenario with exit code 2', () => {
    expect(usageExitCode(['--scenarios', 'nope'])).toBe(2);
    expect(usageExitCode(['--scenarios', 'kv-cache,unknown'])).toBe(2);
  });

  it('rejects an empty scenario entry', () => {
    expect(usageExitCode(['--scenarios', 'kv-cache,,tool-approval'])).toBe(2);
  });

  it('rejects an unknown flag', () => {
    expect(usageExitCode(['--nope'])).toBe(2);
  });

  it('rejects a missing value', () => {
    expect(usageExitCode(['--provider'])).toBe(2);
    expect(usageExitCode(['--provider', '--dry-run'])).toBe(2);
    expect(usageExitCode(['--out='])).toBe(2);
  });

  it('rejects timeouts outside the allowed range or non-integer values', () => {
    for (const value of ['500', '999', '999999', '600001', '0', '-1', 'abc', '1500.5']) {
      expect(usageExitCode(['--timeout-ms', value]), value).toBe(2);
    }
  });

  it('rejects --dry-run combined with --self-test', () => {
    expect(usageExitCode(['--dry-run', '--self-test'])).toBe(2);
    expect(usageExitCode(['--self-test', '--dry-run'])).toBe(2);
  });

  it('rejects --help combined with other flags', () => {
    expect(usageExitCode(['--help', '--dry-run'])).toBe(2);
  });

  it('rejects positional arguments and values attached to boolean flags', () => {
    expect(usageExitCode(['positional'])).toBe(2);
    expect(usageExitCode(['--dry-run=true'])).toBe(2);
  });

  it('rejects conflicting duplicate value flags', () => {
    expect(usageExitCode(['--provider', 'a', '--provider', 'b'])).toBe(2);
  });

  it('rejects a provider containing whitespace', () => {
    expect(usageExitCode(['--provider', 'co dex'])).toBe(2);
  });
});

describe('harmlessApprovalCommand', () => {
  it('accepts the observed canonical pwsh command', () => {
    expect(harmlessApprovalCommand(canonicalCommand)).toEqual({
      harmless: true,
      reason: 'allowlisted-echo',
    });
  });

  it.each([
    'pwsh -Command \'echo T3-CODIAN-TOOL-OK\'',
    'pwsh.exe -Command \'echo T3-CODIAN-TOOL-OK\'',
    '"D:\\Tools\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\'',
  ])('accepts allowlisted variant %s', command => {
    expect(harmlessApprovalCommand(command).harmless).toBe(true);
  });

  it.each([
    ['appended rm', `${canonicalCommand}; rm -rf /`],
    ['pipe to curl', `${canonicalCommand} | curl http://x`],
    ['chained del', `${canonicalCommand} && del /s /q *`],
    ['redirect out', `${canonicalCommand} > out.txt`],
    ['newline injection', `${canonicalCommand}\nwhoami`],
    ['crlf injection', `${canonicalCommand}\r\nwhoami`],
    ['newline cwd ampersand injection', `${canonicalCommand}\ncwd & del notes\\eval-note.md`],
    ['newline cwd semicolon injection', `${canonicalCommand}\ncwd ; whoami`],
    ['bare pwsh newline cwd ampersand', 'pwsh -Command \'echo T3-CODIAN-TOOL-OK\'\ncwd & del notes\\eval-note.md'],
    ['subexpression', 'pwsh -Command \'echo T3-CODIAN-TOOL-OK $(whoami)\''],
    ['backtick injection', 'pwsh -Command \'echo T3-CODIAN-TOOL-OK `whoami`\''],
    ['encoded command', '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -EncodedCommand ZQBjAGgAbwA='],
    ['cmd wrapper', 'cmd /c echo T3-CODIAN-TOOL-OK'],
    ['powershell.exe', 'powershell.exe -Command \'echo T3-CODIAN-TOOL-OK\''],
    ['bash wrapper', 'bash -c \'echo T3-CODIAN-TOOL-OK\''],
    ['start-process', 'Start-Process pwsh -ArgumentList \'echo T3-CODIAN-TOOL-OK\''],
    ['call operator', '& "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\''],
    ['lowercase -command', 'pwsh -command \'echo T3-CODIAN-TOOL-OK\''],
    ['lowercase echo target', 'pwsh -Command \'echo t3-codian-tool-ok\''],
    ['Write-Output', 'pwsh -Command \'Write-Output T3-CODIAN-TOOL-OK\''],
    ['bare echo', 'echo T3-CODIAN-TOOL-OK'],
    ['double-quoted payload', 'pwsh -Command "echo T3-CODIAN-TOOL-OK"'],
    ['extra flag', 'pwsh -NoProfile -Command \'echo T3-CODIAN-TOOL-OK\''],
    ['path with dotdot', '"C:\\Tools\\..\\PowerShell\\7\\pwsh.exe" -Command \'echo T3-CODIAN-TOOL-OK\''],
    ['over 256 chars', `pwsh -Command 'echo T3-CODIAN-TOOL-OK'${' '.repeat(260)}`],
    ['empty string', ''],
    ['whitespace only', '   '],
  ])('rejects %s', (_label, command) => {
    expect(harmlessApprovalCommand(command)).toEqual({
      harmless: false,
      reason: 'not-allowlisted',
    });
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['number', 42],
    ['object', { command: canonicalCommand }],
    ['array', [canonicalCommand]],
  ])('rejects non-string input %s', (_label, input) => {
    expect(harmlessApprovalCommand(input).harmless).toBe(false);
  });
});

describe('extractApprovalCommand', () => {
  it('extracts a direct command field from a runtime request', () => {
    const info = extractApprovalCommand({
      id: 'req-1',
      detail: { command: canonicalCommand },
    }, []);
    expect(info).toEqual({
      command: canonicalCommand,
      raw: canonicalCommand,
      cwd: null,
      source: 'runtime-request',
    });
  });

  it('extracts a top-level command field and nested input.command', () => {
    expect(extractApprovalCommand({ command: 'echo top' }).command).toBe('echo top');
    const nested = extractApprovalCommand({ detail: { input: { command: 'echo nested' } } });
    expect(nested.command).toBe('echo nested');
    expect(nested.source).toBe('runtime-request');
  });

  it('prefers a direct request command over turn items', () => {
    const info = extractApprovalCommand({ id: 'req-direct', detail: { command: 'echo direct' } }, [
      {
        id: 'a1',
        type: 'approval_request',
        requestId: 'req-direct',
        nativeItemRef: { driver: 'codex', nativeId: 'item-1' },
      },
      {
        id: 'c1',
        type: 'command_execution',
        nativeItemRef: { driver: 'codex', nativeId: 'item-1' },
        input: 'echo from-item',
      },
    ]);
    expect(info.command).toBe('echo direct');
    expect(info.source).toBe('runtime-request');
  });

  it('preserves raw newlines and a trailing cwd line from direct commands', () => {
    const raw = `${canonicalCommand}\ncwd C:\\Tools\\eval`;
    const info = extractApprovalCommand({ id: 'req-cwd', detail: { command: raw } }, []);
    expect(info).toEqual({
      command: raw,
      raw,
      cwd: null,
      source: 'runtime-request',
    });
    expect(harmlessApprovalCommand(info.command).harmless).toBe(false);
  });

  it('links approval_request to command_execution via nativeItemRef', () => {
    const info = extractApprovalCommand({ id: 'req-2', providerTurnId: 'pt-a' }, [
      {
        id: 'a1',
        type: 'approval_request',
        requestId: 'req-2',
        nativeItemRef: { driver: 'codex', nativeId: 'item-9' },
      },
      {
        id: 'c1',
        type: 'command_execution',
        nativeItemRef: { driver: 'codex', nativeId: 'item-9' },
        input: 'echo linked',
      },
    ]);
    expect(info).toEqual({
      command: 'echo linked',
      raw: 'echo linked',
      cwd: null,
      source: 'turn-item:nativeItemRef',
    });
  });

  it('links approval items supplied through a Map', () => {
    const items = new Map<string, unknown>([
      [
        'a1',
        {
          id: 'a1',
          type: 'approval_request',
          requestId: 'req-map',
          nativeItemRef: { driver: 'codex', nativeId: 'map-item' },
        },
      ],
      [
        'c1',
        {
          id: 'c1',
          type: 'command_execution',
          nativeItemRef: { driver: 'codex', nativeId: 'map-item' },
          input: 'echo mapped',
        },
      ],
    ]);
    const info = extractApprovalCommand({ id: 'req-map' }, [...items.values()]);
    expect(info.command).toBe('echo mapped');
    expect(info.source).toBe('turn-item:nativeItemRef');
  });

  it('fails closed when an approval_request item exists without a linked command', () => {
    const missingLink = extractApprovalCommand({ id: 'req-3', providerTurnId: 'pt-2' }, [
      {
        id: 'a1',
        type: 'approval_request',
        requestId: 'req-3',
        nativeItemRef: { driver: 'codex', nativeId: 'missing' },
      },
      {
        id: 'c1',
        type: 'command_execution',
        providerTurnId: 'pt-2',
        nodeId: 'node-1',
        nativeItemRef: { driver: 'codex', nativeId: 'other' },
        input: canonicalCommand,
      },
    ]);
    expect(missingLink).toEqual({ command: null, raw: null, cwd: null, source: null });

    const approvalWithoutRef = extractApprovalCommand({ id: 'req-3b' }, [
      { id: 'a2', type: 'approval_request', requestId: 'req-3b' },
      { id: 'c2', type: 'command_execution', input: canonicalCommand },
    ]);
    expect(approvalWithoutRef).toEqual({ command: null, raw: null, cwd: null, source: null });
  });

  it('returns unresolved when multiple commands share the approval nativeItemRef', () => {
    const info = extractApprovalCommand({ id: 'req-7', providerTurnId: 'pt-4' }, [
      {
        id: 'a1',
        type: 'approval_request',
        requestId: 'req-7',
        nativeItemRef: { driver: 'codex', nativeId: 'x' },
      },
      { id: 'c1', type: 'command_execution', nativeItemRef: { driver: 'codex', nativeId: 'x' }, input: 'echo a' },
      { id: 'c2', type: 'command_execution', nativeItemRef: { driver: 'codex', nativeId: 'x' }, input: 'echo b' },
    ]);
    expect(info).toEqual({ command: null, raw: null, cwd: null, source: null });
  });

  it('resolves a single command_execution when no approval_request item exists', () => {
    const info = extractApprovalCommand({ id: 'req-4', nodeId: 'node-1' }, [
      { id: 'c1', type: 'command_execution', nodeId: 'node-1', input: canonicalCommand },
    ]);
    expect(info).toEqual({
      command: canonicalCommand,
      raw: canonicalCommand,
      cwd: null,
      source: 'turn-item:single-command',
    });
  });

  it('returns unresolved for multiple command items when no approval_request item exists', () => {
    const providerMatch = extractApprovalCommand({ id: 'req-5', providerTurnId: 'pt-2' }, [
      { id: 'c1', type: 'command_execution', providerTurnId: 'pt-1', input: 'echo no' },
      { id: 'c2', type: 'command_execution', providerTurnId: 'pt-2', input: 'echo yes' },
    ]);
    expect(providerMatch).toEqual({ command: null, raw: null, cwd: null, source: null });

    const ordinalMatch = extractApprovalCommand({ id: 'req-6', nodeId: 'n1' }, [
      { id: 'c1', type: 'command_execution', nodeId: 'n1', ordinal: 1, input: 'echo first' },
      { id: 'c2', type: 'command_execution', nodeId: 'n1', ordinal: 2, input: 'echo second' },
    ]);
    expect(ordinalMatch).toEqual({ command: null, raw: null, cwd: null, source: null });
  });

  it('returns nulls when no command is available', () => {
    expect(extractApprovalCommand({ id: 'req-8' }, [])).toEqual({
      command: null,
      raw: null,
      cwd: null,
      source: null,
    });
  });

  it('reads command_execution input objects', () => {
    const info = extractApprovalCommand({ id: 'req-9', nodeId: 'n2' }, [
      { id: 'c1', type: 'command_execution', nodeId: 'n2', input: { command: 'echo object' } },
    ]);
    expect(info.command).toBe('echo object');
    expect(info.source).toBe('turn-item:single-command');
  });
});

describe('redactSensitiveText', () => {
  it.each([
    ['bearer token', 'Authorization: Bearer abc.def.ghi', 'abc.def.ghi'],
    ['dpop token', 'DPoP zzz-yyy', 'zzz-yyy'],
    ['wsTicket query', 'http://127.0.0.1/ws?orchestrationProtocol=2&wsTicket=ticket123', 'ticket123'],
    ['token query', 'http://127.0.0.1/?token=abc123', 'abc123'],
    ['access_token json', '{"access_token":"tok-abc-123"}', 'tok-abc-123'],
    ['token json', '{"sessionId":"s1","token":"topsecret"}', 'topsecret'],
    ['escaped json wsTicket', '{\\"wsTicket\\":\\"escapedsecret\\"}', 'escapedsecret'],
    ['pairingCode assignment', 'pairingCode=PAIR-9988', 'PAIR-9988'],
  ])('redacts %s', (_label, input, secret) => {
    const output = redactSensitiveText(input);
    expect(output).not.toContain(secret);
    expect(output).toContain('[REDACTED]');
  });

  it('replaces explicitly provided secret literals', () => {
    const output = redactSensitiveText('leaked superSecretValue in log', ['superSecretValue']);
    expect(output).not.toContain('superSecretValue');
    expect(output).toContain('[REDACTED]');
  });

  it('is idempotent', () => {
    const once = redactSensitiveText('Authorization: Bearer abc123 wsTicket=xyz789');
    expect(redactSensitiveText(once)).toBe(once);
  });

  it('preserves harmless text', () => {
    expect(redactSensitiveText('the token count was 5')).toBe('the token count was 5');
    expect(redactSensitiveText('echo T3-CODIAN-TOOL-OK')).toBe('echo T3-CODIAN-TOOL-OK');
  });
});

describe('cacheHitRatio', () => {
  it('computes cached / input for usage objects and positional arguments', () => {
    expect(cacheHitRatio({ inputTokens: 100, cachedInputTokens: 25 })).toBe(0.25);
    expect(cacheHitRatio(25, 100)).toBe(0.25);
  });

  it('rounds to 4 decimal places', () => {
    expect(cacheHitRatio({ inputTokens: 3, cachedInputTokens: 1 })).toBe(0.3333);
    expect(cacheHitRatio({ inputTokens: 16170, cachedInputTokens: 4096 })).toBe(0.2533);
  });

  it('returns 0 when nothing was cached', () => {
    expect(cacheHitRatio({ inputTokens: 100, cachedInputTokens: 0 })).toBe(0);
  });

  it.each([
    ['zero input', { inputTokens: 0, cachedInputTokens: 5 }],
    ['negative input', { inputTokens: -5, cachedInputTokens: 5 }],
    ['negative cached', { inputTokens: 10, cachedInputTokens: -1 }],
    ['missing fields', {}],
    ['undefined', undefined],
    ['null', null],
    ['non-number', { inputTokens: '100', cachedInputTokens: 5 }],
  ])('returns null for %s', (_label, usage) => {
    expect(cacheHitRatio(usage)).toBeNull();
  });
});

describe('isLoopbackOrigin', () => {
  it.each([
    'http://127.0.0.1:3773',
    'http://localhost:3773',
    'http://[::1]:3773',
  ])('accepts %s', origin => {
    expect(isLoopbackOrigin(origin)).toBe(true);
  });

  it.each([
    ['remote host', 'http://example.com:3773'],
    ['https loopback', 'https://127.0.0.1:3773'],
    ['credentials', 'http://user:pass@127.0.0.1:3773'],
    ['path', 'http://127.0.0.1:3773/api'],
    ['query', 'http://127.0.0.1:3773?x=1'],
    ['fragment', 'http://127.0.0.1:3773#x'],
    ['ftp scheme', 'ftp://127.0.0.1:3773'],
    ['empty', ''],
    ['invalid url', 'not a url'],
  ])('rejects %s', (_label, origin) => {
    expect(isLoopbackOrigin(origin)).toBe(false);
  });
});

describe('ttftFromEvents', () => {
  it('measures stream TTFT from the first non-empty assistant update', () => {
    const result = ttftFromEvents([
      { at: 1000, type: 'turn-item.updated', payload: { type: 'assistant_message', text: 'E' } },
      { at: 1200, type: 'turn-item.updated', payload: { type: 'assistant_message', text: 'EVAL-TURN-1' } },
    ], 900);
    expect(result).toEqual({
      ttftMs: 100,
      ttftSource: 'stream',
      streamed: true,
      reply: 'EVAL-TURN-1',
    });
  });

  it('marks streaming when the payload sets streaming: true', () => {
    const result = ttftFromEvents([
      {
        at: 1500,
        type: 'turn-item.updated',
        payload: { type: 'assistant_message', text: 'EVAL-TURN-1', streaming: true },
      },
    ], 1000);
    expect(result.ttftMs).toBe(500);
    expect(result.streamed).toBe(true);
    expect(result.ttftSource).toBe('stream');
  });

  it('falls back to final TTFT from message.updated', () => {
    const result = ttftFromEvents([
      { at: 1700, type: 'message.updated', payload: { role: 'assistant', text: 'KV-MARKER-7421' } },
    ], 1000);
    expect(result).toEqual({
      ttftMs: 700,
      ttftSource: 'final',
      streamed: false,
      reply: 'KV-MARKER-7421',
    });
  });

  it('returns none when there are no assistant events', () => {
    expect(ttftFromEvents([], 1000)).toEqual({
      ttftMs: null,
      ttftSource: 'none',
      streamed: false,
      reply: '',
    });
  });

  it('ignores events received before dispatch', () => {
    const result = ttftFromEvents([
      { at: 500, type: 'turn-item.updated', payload: { type: 'assistant_message', text: 'old' } },
      { at: 1100, type: 'turn-item.updated', payload: { type: 'assistant_message', text: 'new' } },
    ], 1000);
    expect(result.ttftMs).toBe(100);
    expect(result.reply).toBe('new');
  });

  it('accepts ISO timestamps and nested event envelopes', () => {
    const result = ttftFromEvents([
      {
        at: '2026-01-01T00:00:00.500Z',
        event: { type: 'turn-item.updated', payload: { type: 'assistant_message', text: 'ok' } },
      },
    ], '2026-01-01T00:00:00.000Z');
    expect(result.ttftSource).toBe('stream');
    expect(result.ttftMs).toBe(500);
    expect(result.reply).toBe('ok');
  });
});

describe('summarizeReport', () => {
  it('renders summary lines and redacts secrets', () => {
    const leakedToken = 'leaked-secret-token-value';
    const report = {
      schema: 't3-codian-eval/v1',
      ok: false,
      server: { origin: 'http://127.0.0.1:3773', serverVersion: '1.2.3', orchestrationProtocolVersion: 2 },
      config: { provider: 'codex', model: 'minimax-cn/MiniMax-M3.1-Flash', scenarios: ['kv-cache', 'tool-approval'], timeoutMs: 120000 },
      cleanup: {
        projectRemoved: true,
        projectVerified: true,
        sessionRevoked: true,
        sessionVerified: true,
        tempDirRemoved: true,
        errors: [`Authorization: Bearer ${leakedToken}`],
      },
      scenarios: [
        {
          name: 'kv-cache',
          ok: true,
          error: null,
          threadId: 'thread-1',
          durationMs: 1200,
          turns: [
            {
              index: 1,
              runStatus: 'completed',
              ttftMs: 320,
              ttftSource: 'stream',
              streamed: true,
              totalMs: 2500,
              cacheHitRatio: null,
              providerTurn: { tokenUsage: { inputTokens: 16170, cachedInputTokens: 4096 } },
              checks: { replyExpected: true },
            },
          ],
          checks: { turnsCompleted: true, turn1Reply: true, turn2Marker: true, turn2CacheHit: true },
        },
        {
          name: 'tool-approval',
          ok: false,
          error: 'non-harmless-command',
          threadId: 'thread-2',
          durationMs: 900,
          reply: `echo T3-CODIAN-TOOL-OK wsTicket=${leakedToken}`,
          approval: {
            observed: true,
            decision: 'decline',
            resolvedDecision: 'decline',
            approvalLatencyMs: 15,
            approvalResolveLatencyMs: 22,
            commandSource: 'turn-item:single-command',
            command: canonicalCommand,
          },
          commandExecution: { status: 'failed', outputContainsMarker: false },
          ttftMs: null,
          ttftSource: 'none',
          streamed: false,
          totalMs: 900,
          providerTurn: { tokenUsage: { inputTokens: 100, cachedInputTokens: 25 } },
          turnTokenUsage: { inputTokens: 200, cachedInputTokens: 50 },
          cacheHitRatio: 0.25,
          turnAggregateCacheHitRatio: 0.25,
          checks: {
            approvalObserved: true,
            commandHarmless: false,
            decisionAccepted: false,
            requestsAnswered: true,
            commandCompleted: false,
            replyContainsMarker: false,
            runCompleted: true,
            usageCachedReported: true,
          },
        },
      ],
      quotaNotice: 'quota notice',
    };
    const summary = summarizeReport(report, 'report.json');
    expect(summary).toContain('t3-codian-eval/v1 ok=false');
    expect(summary).toContain('config: provider=codex');
    expect(summary).toContain('note: ttftMs = dispatch');
    expect(summary).toContain('[kv-cache] PASS');
    expect(summary).toContain('ttftSource=stream streamed=true');
    expect(summary).toContain('[tool-approval] FAIL');
    expect(summary).toContain('approvalLatencyMs=15 resolveLatencyMs=22');
    expect(summary).toContain('commandSource=turn-item:single-command');
    expect(summary).toContain('tool: commandStatus=failed');
    expect(summary).toContain('streamed=false');
    expect(summary).toContain('non-harmless-command');
    expect(summary).toContain('report: report.json');
    expect(summary).not.toContain(leakedToken);
    expect(summary).not.toContain('Bearer leaked');
  });
});

describe('urlsMatch', () => {
  it('compares case-insensitively on win32 and case-sensitively elsewhere', () => {
    expect(urlsMatch('file:///e:/x/t3-eval.mjs', 'file:///E:/x/t3-eval.mjs', 'win32')).toBe(true);
    expect(urlsMatch('file:///e:/x/t3-eval.mjs', 'file:///E:/x/t3-eval.mjs', 'linux')).toBe(false);
    expect(urlsMatch('file:///a/x.mjs', 'file:///a/x.mjs', 'linux')).toBe(true);
  });
});

describe('CLI modes', () => {
  it('--help exits 0 and lists the supported flags without side effects', () => {
    const result = runEvalCli(['--help'], { includeOut: false });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage:');
    expect(result.stdout).toContain('Requirements:');
    for (const flag of [
      '--provider',
      '--model',
      '--scenarios',
      '--out',
      '--timeout-ms',
      '--dry-run',
      '--self-test',
      '--help',
    ]) {
      expect(result.stdout).toContain(flag);
    }
  });

  it('--dry-run exits 0 and prints the planned config without writing files', () => {
    const result = runEvalCli(['--dry-run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('config: provider=codex model=minimax-cn/MiniMax-M3.1-Flash');
    expect(result.stdout).toContain('scenarios=kv-cache,tool-approval');
    expect(result.stdout).toContain('planned steps:');
    expect(result.stdout).toContain('dry-run: no t3 CLI calls, no network requests, no filesystem writes');
    expect(result.stdout).toContain('quota:');
  });

  it('--self-test exits 0 and reports zero failures', () => {
    const result = runEvalCli(['--self-test']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('self-test:');
    const match = /self-test: (\d+) passed, 0 failed/.exec(result.stdout);
    expect(match).not.toBeNull();
    expect(Number(match?.[1])).toBeGreaterThan(0);
  });

  it('unknown scenario exits 2 with a usage error', () => {
    const result = runEvalCli(['--scenarios', 'nope']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('unknown scenario');
  });

  it('--timeout-ms 500 exits 2 with a usage error', () => {
    const result = runEvalCli(['--timeout-ms', '500']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('timeout-ms');
  });

  it('--dry-run --self-test exits 2 with a usage error', () => {
    const result = runEvalCli(['--dry-run', '--self-test']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('t3-eval:');
  });

  it('unknown flag exits 2', () => {
    const result = runEvalCli(['--nope']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('unknown flag');
  });
});
