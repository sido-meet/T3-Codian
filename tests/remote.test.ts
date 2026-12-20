import { describe, expect, it } from 'vitest';
import {
  classifyRemoteConnectError,
  isLoopbackOrigin,
  parsePairingInput,
  validateServerOrigin,
} from '../src/t3/remote';

describe('server origin validation', () => {
  it('accepts loopback http/https origins', () => {
    expect(validateServerOrigin('http://127.0.0.1:3773')).toBe('http://127.0.0.1:3773');
    expect(validateServerOrigin('https://localhost:8443/')).toBe('https://localhost:8443');
    expect(validateServerOrigin('http://[::1]:3773')).toBe('http://[::1]:3773');
    expect(isLoopbackOrigin('http://127.0.0.1:3773')).toBe(true);
    expect(isLoopbackOrigin('https://example.com')).toBe(false);
  });

  it('accepts explicit https remote origins', () => {
    expect(validateServerOrigin('https://host.tailnet.ts.net:8443')).toBe('https://host.tailnet.ts.net:8443');
    expect(validateServerOrigin('https://t3.example.com/')).toBe('https://t3.example.com');
    expect(isLoopbackOrigin('https://host.tailnet.ts.net:8443')).toBe(false);
  });

  it('rejects plain http, credentials, paths, queries, fragments, and non-http schemes', () => {
    expect(() => validateServerOrigin('http://192.168.1.2:3773')).toThrow('HTTPS');
    expect(() => validateServerOrigin('http://host.tailnet.ts.net:8443')).toThrow('HTTPS');
    expect(() => validateServerOrigin('https://user:pass@host.example')).toThrow('origin');
    expect(() => validateServerOrigin('https://host.example/subpath')).toThrow('origin');
    expect(() => validateServerOrigin('https://host.example/?a=1')).toThrow('origin');
    expect(() => validateServerOrigin('https://host.example/#frag')).toThrow('origin');
    expect(() => validateServerOrigin('ws://127.0.0.1:3773')).toThrow();
    expect(() => validateServerOrigin('not a url')).toThrow();
  });
});

describe('pairing input parsing', () => {
  it('passes raw 12-character codes through unchanged', () => {
    expect(parsePairingInput('  ABCD2345EFGH  ')).toEqual({ code: 'ABCD2345EFGH' });
    expect(parsePairingInput('legacy-short-code')).toEqual({ code: 'legacy-short-code' });
  });

  it('extracts origin and code from pairing URLs and t3code app links', () => {
    const pairingUrl = 'https://host.tailnet.ts.net:8443/pair#token=ABCD2345EFGH';
    expect(parsePairingInput(pairingUrl)).toEqual({
      origin: 'https://host.tailnet.ts.net:8443',
      code: 'ABCD2345EFGH',
    });
    expect(parsePairingInput('http://127.0.0.1:3773/pair#token=ABCD2345EFGH')).toEqual({
      origin: 'http://127.0.0.1:3773',
      code: 'ABCD2345EFGH',
    });
    expect(parsePairingInput(`t3code://pair?pairingUrl=${encodeURIComponent(pairingUrl)}`)).toEqual({
      origin: 'https://host.tailnet.ts.net:8443',
      code: 'ABCD2345EFGH',
    });
    expect(parsePairingInput('https://host.example/pair?token=ABCD2345EFGH')).toEqual({
      origin: 'https://host.example',
      code: 'ABCD2345EFGH',
    });
  });

  it('rejects remote plain-http pairing URLs and malformed pairing links', () => {
    expect(() => parsePairingInput('http://host.tailnet.ts.net:8443/pair#token=ABCD2345EFGH')).toThrow('HTTPS');
    expect(() => parsePairingInput('https://host.example/pair')).toThrow('token');
    expect(() => parsePairingInput('https://host.example/pair#token=%')).toThrow('token');
    expect(() => parsePairingInput('t3code://pair?foo=bar')).toThrow();
    expect(() => parsePairingInput('   ')).toThrow('配对码');
  });
});

describe('remote connect error classification', () => {
  it('distinguishes DNS, TLS, timeout, and network failures', () => {
    expect(classifyRemoteConnectError(Object.assign(new Error('x'), { name: 'TimeoutError' }))).toContain('超时');
    expect(classifyRemoteConnectError(Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' }))).toContain('超时');
    expect(classifyRemoteConnectError(new Error('unable to verify the first certificate'))).toContain('证书校验失败');
    expect(classifyRemoteConnectError(Object.assign(new Error('x'), { cause: { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' } })))
      .toContain('证书校验失败');
    expect(classifyRemoteConnectError(Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } }))).toContain('解析远程 T3 Code 主机名');
    expect(classifyRemoteConnectError(new Error('fetch failed'))).toContain('无法连接远程 T3 Code 服务');
    expect(classifyRemoteConnectError(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))).toContain('Tailscale 端口映射');
    expect(classifyRemoteConnectError(new Error('mystery failure'))).toContain('TLS 证书');
  });
});
