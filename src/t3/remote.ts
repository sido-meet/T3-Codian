// Remote-aware server target helpers. Loopback keeps the existing local
// workflow; explicit remote servers must use HTTPS and pair with a one-time code.

export function isLoopbackHost(hostname: string): boolean {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
}

export function isLoopbackOrigin(value: string): boolean {
  try {
    return isLoopbackHost(new URL(value).hostname);
  } catch {
    return false;
  }
}

/**
 * Validates a T3 Code server origin: loopback http/https, or an explicit
 * https:// remote origin. Credentials, paths, queries and fragments are rejected.
 */
export function validateServerOrigin(value: string): string {
  const trimmed = value.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('T3 服务地址不是有效的 URL。');
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) {
    throw new Error('T3 服务地址必须是 http(s) URL。');
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('T3 服务地址只能包含 origin（不能含用户名、密码、路径、查询或片段）。');
  }
  if (isLoopbackHost(url.hostname)) return url.origin;
  if (url.protocol !== 'https:') {
    throw new Error('远程 T3 Code 服务必须使用 HTTPS（不支持明文 HTTP）。');
  }
  return url.origin;
}

/** Maps remote fetch failures to actionable, non-secret diagnostics. */
export function classifyRemoteConnectError(error: unknown): string {
  const candidate = error as {
    name?: string;
    message?: string;
    code?: string;
    cause?: { code?: string; message?: string };
  } | undefined;
  const name = String(candidate?.name ?? '').toLowerCase();
  const code = String(candidate?.code ?? candidate?.cause?.code ?? '').toUpperCase();
  const message = `${candidate?.message ?? ''} ${candidate?.cause?.message ?? ''}`.toLowerCase();
  if (name === 'aborterror' || name.includes('timeout') || /timeout|timed out/.test(message) || code === 'ETIMEDOUT') {
    return '连接远程 T3 Code 服务超时（请检查同 tailnet 连通、主机在线与端口）。';
  }
  if (
    /cert|self[ -]?signed|ssl|tls|unable to verify/.test(message)
    || /CERT|DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_VERIFY/.test(code)
  ) {
    return '远程 T3 Code 服务证书校验失败（请确认 HTTPS 证书受系统信任）。';
  }
  if (
    /enotfound|eai_again|err_name_not_resolved|getaddrinfo|dns/.test(message)
    || ['ENOTFOUND', 'EAI_AGAIN'].includes(code)
  ) {
    return '无法解析远程 T3 Code 主机名（请确认两台设备在同一 tailnet 或已双向共享，并启用 MagicDNS）。';
  }
  if (
    /econnrefused|ehostunreach|enetunreach|etimedout|fetch failed|network/.test(message)
    || ['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT'].includes(code)
  ) {
    return '无法连接远程 T3 Code 服务（请检查主机是否在线、Tailscale 端口映射与同 tailnet 连通）。';
  }
  return '无法连接远程 T3 Code 服务（请检查地址、同 tailnet 连通与 TLS 证书）。';
}

/** True only for a syntactically valid, non-loopback server URL. */
export function isRemoteServerUrl(value: string | undefined): boolean {
  const trimmed = value?.trim();
  if (!trimmed) return false;
  try {
    return !isLoopbackOrigin(validateServerOrigin(trimmed));
  } catch {
    return false;
  }
}

/**
 * Parses pairing input: a raw one-time code, a `t3 pair` URL
 * (`https://host:port/pair#token=<code>`) or an app link
 * (`t3code://pair?pairingUrl=...`). Pairing URLs must satisfy validateServerOrigin.
 */
export function parsePairingInput(raw: string): { origin?: string; code: string } {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('请输入配对码或配对 URL。');
  if (/^t3code:/i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new Error('配对链接格式无效。');
    }
    const inner = url.searchParams.get('pairingUrl');
    if (!inner) throw new Error('配对链接缺少 pairingUrl 参数。');
    return parsePairingUrl(inner);
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return parsePairingUrl(trimmed);
  }
  return { code: trimmed };
}

function parsePairingUrl(raw: string): { origin: string; code: string } {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('配对 URL 格式无效。');
  }
  if (url.username || url.password) {
    throw new Error('配对 URL 不能包含用户名或密码。');
  }
  const origin = validateServerOrigin(url.origin);
  const pathName = url.pathname.replace(/\/+$/, '');
  if (pathName !== '/pair') throw new Error('配对 URL 路径应为 /pair。');
  let hashCode = '';
  if (url.hash.startsWith('#token=')) {
    try {
      hashCode = decodeURIComponent(url.hash.slice('#token='.length));
    } catch {
      throw new Error('配对 URL 的 token 编码无效。');
    }
  }
  const queryCode = url.searchParams.get('token') ?? '';
  const code = (hashCode || queryCode).trim();
  if (!code) throw new Error('配对 URL 缺少 token。');
  return { origin, code };
}
