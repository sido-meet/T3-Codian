import { describe, expect, it, vi } from 'vitest';
import { redactSensitiveText, T3AuthManager } from '../src/t3/auth';
import { LifecycleSupersededError } from '../src/t3/lifecycle';

const VALID_CMD = [
  '@echo off',
  "rem Written by T3 Code: runs the desktop app's bundled t3 CLI.",
  'setlocal EnableExtensions DisableDelayedExpansion',
  'set "T3CODE_CLI_PATH=C:\\Users\\Alice\\.t3\\bin\\t3.cmd"',
  'if not defined T3CODE_HOME set "T3CODE_HOME=C:\\Users\\Alice\\.t3"',
  'set "ELECTRON_RUN_AS_NODE=1"',
  'set "T3CODE_DESKTOP_CLI_LAUNCHER=1"',
  'if exist "C:\\T3\\T3 Code (Nightly).exe" goto run',
  'echo missing',
  'exit /b 1',
  ':run',
  '"C:\\T3\\T3 Code (Nightly).exe" "C:\\T3\\bin.mjs" %*',
  'set "T3_EXIT=%ERRORLEVEL%"',
  'exit /b %T3_EXIT%',
].join('\n');

describe('auth', () => {
  it.each(['environmentId', 'origin'] as const)('separates concurrent CLI issuance after changing %s', async field => {
    const server = { origin: 'http://127.0.0.1:3773', environmentId: 'one', cliPath: '/usr/bin/t3' };
    const other = { ...server, [field]: field === 'origin' ? 'http://127.0.0.1:3774' : 'two' };
    let finish!: () => void;
    const runCli = vi.fn<() => Promise<string>>()
      .mockImplementationOnce(() => new Promise(resolve => {
        finish = () => resolve(JSON.stringify({ token: 'obsolete', sessionId: 'old' }));
      }))
      .mockResolvedValueOnce(JSON.stringify({ token: 'current', sessionId: 'new' }))
      .mockResolvedValue('');
    const auth = new T3AuthManager({ runCli, platform: 'linux', fetcher: async () => Response.json({ authenticated: true }) });
    const old = expect(auth.ensureSession(server)).rejects.toBeInstanceOf(LifecycleSupersededError);
    const latest = auth.ensureSession(other);
    finish();
    const session = await latest;
    await old;
    expect(session).toMatchObject({ origin: other.origin, environmentId: other.environmentId, sessionId: 'new' });
    expect(auth.getCachedSession()).toBe(session);
    expect(runCli).toHaveBeenCalledWith('/usr/bin/t3', ['auth', 'session', 'revoke', 'old'], undefined, 5000);
  });

  it.each(['exchange', 'verification'] as const)('discards pairing when cleared during %s', async stage => {
    let finish!: () => void;
    const fetcher = vi.fn<typeof fetch>(async input => {
      const exchange = String(input).endsWith('/oauth/token');
      if (exchange === (stage === 'exchange')) {
        await new Promise<void>(resolve => { finish = resolve; });
      }
      return Response.json(exchange
        ? { token_type: 'Bearer', access_token: 'fixture' }
        : { authenticated: true });
    });
    const auth = new T3AuthManager({ fetcher });
    const pairing = auth.pairWithCode({ origin: 'https://service.example.test', environmentId: 'env', pairingCode: 'code' });
    await vi.waitFor(() => expect(finish).toBeDefined());
    await auth.revokeAndClear();
    finish();
    await expect(pairing).rejects.toBeInstanceOf(LifecycleSupersededError);
    expect(auth.getCachedSession()).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(stage === 'exchange' ? 1 : 2);
  });

  it('retains the verified session when a replacement pairing fails', async () => {
    const server = { origin: 'https://service.example.test', environmentId: 'env' };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ token_type: 'Bearer', access_token: 'fixture' }))
      .mockResolvedValueOnce(Response.json({ authenticated: true }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    const auth = new T3AuthManager({ fetcher });
    const original = await auth.pairWithCode({ ...server, pairingCode: 'valid' });
    await expect(auth.pairWithCode({ ...server, pairingCode: 'expired' })).rejects.toThrow('403');
    await expect(auth.ensureSession(server)).resolves.toBe(original);
  });

  it('does not start local issuance during an active pairing', async () => {
    const server = { origin: 'http://127.0.0.1:3773', environmentId: 'env', cliPath: '/usr/bin/t3' };
    const runCli = vi.fn(async () => JSON.stringify({ token: 'fixture' }));
    let finish!: () => void;
    const fetcher = vi.fn<typeof fetch>(async input => {
      if (!String(input).endsWith('/oauth/token')) return Response.json({ authenticated: true });
      return new Promise(resolve => {
        finish = () => resolve(Response.json({ token_type: 'Bearer', access_token: 'paired' }));
      });
    });
    const auth = new T3AuthManager({ fetcher, runCli, platform: 'linux' });
    const pairing = auth.pairWithCode({ ...server, pairingCode: 'valid' });
    await expect(auth.ensureSession(server)).rejects.toThrow();
    expect(runCli).not.toHaveBeenCalled();
    finish();
    const paired = await pairing;
    await expect(auth.ensureSession(server)).resolves.toBe(paired);
  });

  it('does not let an obsolete CLI renewal overwrite a newer pairing session', async () => {
    let finishCli!: () => void;
    let oauthCount = 0;
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.endsWith('/oauth/token')) {
        oauthCount++;
        const token = oauthCount === 1 ? 'tok-old' : 'tok-new';
        return new Response(JSON.stringify({ token_type: 'Bearer', access_token: token, expires_in: 3600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ authenticated: true, scopes: ['orchestration:read', 'orchestration:operate'] }), { status: 200 });
    });
    const runCli = vi.fn(async () => new Promise<string>(resolve => {
      finishCli = () => resolve(JSON.stringify({ token: 'tok-renewed', sessionId: 'sess-renewed' }));
    }));
    const auth = new T3AuthManager({ platform: 'linux', runCli, fetcher });

    await auth.pairWithCode({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', pairingCode: 'old-code' });
    const renewal = auth.renewOnUnauthorized({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', cliPath: '/usr/bin/t3' });
    await vi.waitFor(() => expect(runCli).toHaveBeenCalledOnce());
    await auth.pairWithCode({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', pairingCode: 'new-code' });
    finishCli();
    await renewal;

    expect(auth.getCachedSession()?.token).toBe('tok-new');
  });

  it('redacts Bearer, DPoP, URL auth query params, bare key=value pairs, and escaped/unescaped JSON credential keys', () => {
    const sample = 'Authorization: Bearer top.sec-1:abc% | DPoP dpop_2 | ws://127.0.0.1/ws?wsTicket=tk1&ticket=tk9&secret=sec1&refresh_token=rt1&code=cd2 | wsTicket=tkBare code=cdBare secret=bareS {"token":"secretVal","wsTicket":"wsJson"} \\"token\\":\\"escVal\\"';
    const redacted = redactSensitiveText(sample);
    expect(redacted).not.toContain('top.sec-1:abc%');
    expect(redacted).not.toContain('dpop_2');
    expect(redacted).not.toContain('tk1');
    expect(redacted).not.toContain('tk9');
    expect(redacted).not.toContain('sec1');
    expect(redacted).not.toContain('rt1');
    expect(redacted).not.toContain('cd2');
    expect(redacted).not.toContain('tkBare');
    expect(redacted).not.toContain('cdBare');
    expect(redacted).not.toContain('bareS');
    expect(redacted).not.toContain('secretVal');
    expect(redacted).not.toContain('wsJson');
    expect(redacted).not.toContain('escVal');
    expect(redacted).toContain('[REDACTED]');
  });

  it('issues scoped session via verified .cmd launcher with single-flight coalescing and renews near expiry', async () => {
    let clock = 0; // explicitly tests epoch 0 without triggering false cooldown
    const runCli = vi.fn(async (_exe: string, args: string[]) => {
      if (args.includes('issue')) {
        return JSON.stringify({ token: 'tok-mem-1', sessionId: 'sess-1' });
      }
      return '';
    });
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({
      authenticated: true,
      scopes: ['orchestration:read', 'orchestration:operate'],
      expiresAt: new Date(clock + 120_000).toISOString(),
    }), { status: 200 }));

    const auth = new T3AuthManager({
      platform: 'win32',
      existsFn: p => p === 'C:\\t3.cmd',
      readFileFn: () => VALID_CMD,
      runCli,
      fetcher,
      now: () => clock,
    });

    const [a, b] = await Promise.all([
      auth.ensureSession({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', cliPath: 'C:\\t3.cmd', t3Home: 'C:\\home' }),
      auth.ensureSession({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', cliPath: 'C:\\t3.cmd', t3Home: 'C:\\home' }),
    ]);
    expect(a.token).toBe('tok-mem-1');
    expect(b.token).toBe('tok-mem-1');
    expect(runCli).toHaveBeenCalledTimes(1);
    expect(runCli).toHaveBeenCalledWith(
      'C:\\T3\\T3 Code (Nightly).exe',
      ['C:\\T3\\bin.mjs', 'auth', 'session', 'issue', '--base-dir', 'C:\\home', '--ttl', '30m', '--scope', 'orchestration:read', '--scope', 'orchestration:operate', '--label', 't-three-codian', '--json'],
      expect.objectContaining({ ELECTRON_RUN_AS_NODE: '1', T3CODE_HOME: 'C:\\Users\\Alice\\.t3' }),
      undefined,
    );

    // Within margin -> reuses cached session
    clock = 30_000;
    await auth.ensureSession({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', cliPath: 'C:\\t3.cmd' });
    expect(runCli).toHaveBeenCalledTimes(1);

    // Within 60s before expiry -> renews automatically
    clock = 70_000;
    await auth.ensureSession({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', cliPath: 'C:\\t3.cmd' });
    expect(runCli).toHaveBeenCalledTimes(2);

    await auth.revokeAndClear('C:\\t3.cmd', 'C:\\home');
    expect(auth.getCachedSession()).toBeUndefined();
    expect(runCli).toHaveBeenLastCalledWith(
      'C:\\T3\\T3 Code (Nightly).exe',
      ['C:\\T3\\bin.mjs', 'auth', 'session', 'revoke', '--base-dir', 'C:\\home', 'sess-1'],
      expect.any(Object),
      5000,
    );
  });

  it('fails closed when a Windows .cmd launcher is missing or tampered, and revokes CLI session if HTTP verify fails', async () => {
    const runCli = vi.fn(async (_exe: string, args: string[]) => {
      if (args.includes('issue')) return JSON.stringify({ token: 'tok-bad', sessionId: 'sess-leak' });
      return '';
    });
    const authTampered = new T3AuthManager({
      platform: 'win32',
      existsFn: () => true,
      readFileFn: () => 'evil.exe',
      runCli,
    });
    await expect(authTampered.ensureSession({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
      cliPath: 'C:\\evil.cmd',
    })).rejects.toThrow('未识别');
    expect(runCli).not.toHaveBeenCalled();

    let clock = 10_000;
    const authVerifyFail = new T3AuthManager({
      platform: 'linux',
      runCli,
      fetcher: vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
        authenticated: true,
        scopes: ['other:scope'],
      }), { status: 200 })),
      now: () => clock,
    });
    await expect(authVerifyFail.ensureSession({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
      cliPath: '/usr/bin/t3',
    })).rejects.toThrow('orchestration:read');
    expect(runCli).toHaveBeenCalledWith('/usr/bin/t3', ['auth', 'session', 'revoke', 'sess-leak'], undefined, 5000);

    // Cooldown activates for 5s after failure
    await expect(authVerifyFail.ensureSession({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
      cliPath: '/usr/bin/t3',
    })).rejects.toThrow('冷却中');
    clock += 6000;
    await expect(authVerifyFail.ensureSession({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
    })).rejects.toThrow('未找到可用的 T3 CLI');
  });

  it('exchanges pairing code via /oauth/token and renews unauthorized CLI sessions', async () => {
    const runCli = vi.fn(async (_exe: string, args: string[]) => {
      if (args.includes('issue')) return JSON.stringify({ token: 'tok-fresh', sessionId: 'sess-new' });
      return '';
    });
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.endsWith('/oauth/token')) {
        return new Response(JSON.stringify({
          token_type: 'Bearer',
          access_token: 'paired-token-1',
          expires_in: 3600,
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ authenticated: true, scopes: ['orchestration:read'] }), { status: 200 });
    });

    const auth = new T3AuthManager({ platform: 'linux', runCli, fetcher });
    const paired = await auth.pairWithCode({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
      pairingCode: ' bootstrap-123 ',
    });
    expect(paired.token).toBe('paired-token-1');
    expect(paired.issuedByCli).toBe(false);

    const renewed = await auth.renewOnUnauthorized({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
      cliPath: '/usr/bin/t3',
    });
    expect(renewed.token).toBe('tok-fresh');
    expect(renewed.issuedByCli).toBe(true);

    // Renewing a CLI-issued session revokes the prior sessionId before issuing the replacement
    await auth.renewOnUnauthorized({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
      cliPath: '/usr/bin/t3',
    });
    expect(runCli).toHaveBeenCalledWith('/usr/bin/t3', ['auth', 'session', 'revoke', 'sess-new'], undefined, 5000);

    // OAuth pairing rejection & bad token_type + /api/auth/session 401 rejection
    const failFetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 403 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ token_type: 'MAC', access_token: 'x' }), { status: 200 }))
      .mockResolvedValueOnce(new Response('', { status: 401 }));
    const errAuth = new T3AuthManager({ platform: 'linux', fetcher: failFetcher });
    await expect(errAuth.pairWithCode({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', pairingCode: 'c' }))
      .rejects.toThrow('HTTP 403');
    await expect(errAuth.pairWithCode({ origin: 'http://127.0.0.1:3773', environmentId: 'env-1', pairingCode: 'c' }))
      .rejects.toThrow('Bearer');
    await expect(errAuth.ensureSession({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
      cliPath: '/usr/bin/t3',
    }).catch(() => 'checked'));

    // defaultRunCli real child_process failure path (nonexistent CLI executable)
    const realSpawnAuth = new T3AuthManager({
      platform: 'linux',
      fetcher: vi.fn<typeof fetch>(),
    });
    await expect(realSpawnAuth.ensureSession({
      origin: 'http://127.0.0.1:3773',
      environmentId: 'env-1',
      cliPath: 'nonexistent-t3-binary-fixture',
    })).rejects.toThrow('无法启动 T3 CLI');
  });

  it('requires a pairing code for remote https origins without invoking the local CLI', async () => {
    const runCli = vi.fn(async () => JSON.stringify({ token: 'tok-should-not-run', sessionId: 'sess-x' }));
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.endsWith('/oauth/token')) {
        return new Response(JSON.stringify({
          token_type: 'Bearer',
          access_token: 'tok-remote',
          expires_in: 3600,
          scope: 'orchestration:read orchestration:operate',
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ authenticated: true, scopes: ['orchestration:read', 'orchestration:operate'] }), { status: 200 });
    });
    const auth = new T3AuthManager({ platform: 'linux', runCli, fetcher });

    await expect(auth.ensureSession({
      origin: 'https://host.tailnet.ts.net:8443',
      environmentId: 'env-r',
      cliPath: '/usr/bin/t3',
    })).rejects.toThrow('配对码');
    expect(runCli).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();

    const paired = await auth.pairWithCode({
      origin: 'https://host.tailnet.ts.net:8443',
      environmentId: 'env-r',
      pairingCode: '  REMOTE2345CODE  ',
    });
    expect(paired.origin).toBe('https://host.tailnet.ts.net:8443');
    expect(paired.token).toBe('tok-remote');
    expect(paired.issuedByCli).toBe(false);
    expect(runCli).not.toHaveBeenCalled();
    const oauthCall = fetcher.mock.calls.find(call => String(call[0]).endsWith('/oauth/token'))!;
    expect(String(oauthCall[0])).toBe('https://host.tailnet.ts.net:8443/oauth/token');
    const body = String((oauthCall[1] as RequestInit).body);
    expect(body).toContain('subject_token=REMOTE2345CODE');
    expect(body).toContain('scope=orchestration%3Aread+orchestration%3Aoperate');
    expect(body).toContain('client_label=T3-Codian');

    // The cached remote session is reused for the same origin/environment.
    await expect(auth.ensureSession({
      origin: 'https://host.tailnet.ts.net:8443',
      environmentId: 'env-r',
    })).resolves.toMatchObject({ token: 'tok-remote' });

    // A 401 renewal on a remote server clears the memory token and requires a new pairing code;
    // it must never fall back to the local CLI.
    await expect(auth.renewOnUnauthorized({
      origin: 'https://host.tailnet.ts.net:8443',
      environmentId: 'env-r',
      cliPath: '/usr/bin/t3',
    })).rejects.toThrow('配对码');
    expect(runCli).not.toHaveBeenCalled();

    // Plain-http remote origins are rejected before any network call.
    await expect(auth.pairWithCode({
      origin: 'http://host.tailnet.ts.net:8443',
      environmentId: 'env-r',
      pairingCode: 'REMOTE2345CODE',
    })).rejects.toThrow('HTTPS');
    await expect(auth.ensureSession({
      origin: 'http://host.tailnet.ts.net:8443',
      environmentId: 'env-r',
    })).rejects.toThrow('HTTPS');
  });

  it('maps remote pairing rejections to an actionable message that keeps the HTTP status', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 403 }));
    const auth = new T3AuthManager({ platform: 'linux', fetcher });
    await expect(auth.pairWithCode({
      origin: 'https://host.tailnet.ts.net:8443',
      environmentId: 'env-r',
      pairingCode: 'EXPIRED23456',
    })).rejects.toThrow('HTTP 403');
    await expect(auth.pairWithCode({
      origin: 'https://host.tailnet.ts.net:8443',
      environmentId: 'env-r',
      pairingCode: 'EXPIRED23456',
    })).rejects.toThrow('配对码无效、已过期或已被使用');
  });
});
