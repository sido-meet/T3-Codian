/**
 * Secret hygiene policy.
 *
 * Pure, dependency-free detection rules shared by the CLI scanner and the
 * Vitest suite. The scanner exists because a Lark/Feishu Base token and two
 * exported records were committed to this repository's history in commit
 * `eab8bb5`; removing the files from the index did not remove the blobs.
 *
 * Two classes of finding are reported:
 *
 - `block` — credentials and workspace identifiers that must never reach a
   public repository (Lark app secrets, cloud keys, Lark Base/wiki tokens,
   Lark table/view/record/field ids, absolute local paths).
 - `warn`  — suspicious but frequently legitimate shapes. They are reported
   and can be promoted to blocking with `--strict`.
 */

export const BLOCK = 'block';
export const WARN = 'warn';

const PLACEHOLDER_PATTERNS = [
  /^<.*>$/,
  /^\{\{.*\}\}$/,
  /^\$\{.*\}$/,
  /^\[.*\]$/,
  /^\(.*\)$/,
  /^os\.environ/i,
  /^process\.env/i,
  /^import\.meta\.env/i,
  /^secrets\./i,
  /^env\./i,
  /^<redacted>$/i,
  /^redacted$/i,
  /^dummy$/i,
  /^example$/i,
  /^placeholder$/i,
  /^sample$/i,
  /^changeme$/i,
  /^change_me$/i,
  /^todo$/i,
  /^none$/i,
  /^null$/i,
  /^true$/i,
  /^false$/i,
  /^your[-_]/i,
  /^your$/i,
  /^xxx+$/i,
  /^test[-_]/i,
  /^foo[-_]/i,
  /^abc123$/i,
  /^password$/i,
  /^secret$/i,
  /^token$/i,
];

/**
 * An absolute path whose user segment is already redacted, for example
 * `C:\\Users\\…\\` or `C:\\Users\\***\\`. The literal carries no operating
 * system account name, so it must not be reported as a disclosure.
 */
const REDACTED_USER_SEGMENT = /(?:Users|home)\\{1,2}(?:…|\.\.\.|\*{2,})/i;

const TOKEN_ASSIGNMENT_KEYS = [
  'secret',
  'client_secret',
  'app_secret',
  'appsecret',
  'password',
  'passwd',
  'pwd',
  'api_key',
  'apikey',
  'access_key',
  'private_key',
  'credential',
  'credentials',
  'token',
  'access_token',
  'refresh_token',
  'bearer_token',
  'session_token',
  'tenant_access_token',
  'user_access_token',
];

/**
 * @typedef {object} Rule
 * @property {string} id
 * @property {string} severity
 * @property {string} description
 * @property {RegExp} pattern
 * @property {number} [group] capture group holding the sensitive value
 * @property {string[]} [allowPrefixes] value prefixes that are not secrets
 * @property {number} [minEntropy] minimum Shannon entropy of the value
 * @property {(value: string) => boolean} [validate] extra value predicate
 * @property {(path: string) => boolean} [excludePaths] paths the rule does not apply to
 */

/** @type {Rule[]} */
export const RULES = [
  {
    id: 'lark-app-secret',
    severity: BLOCK,
    description: 'Lark/Feishu app secret assignment',
    pattern: /(?:LARK_)?APP_?SECRET\s*[:=]\s*["']?([A-Za-z0-9]{24,64})/gi,
    group: 1,
    allowPrefixes: ['your', 'xxx'],
  },
  {
    id: 'generic-credential-assignment',
    severity: BLOCK,
    description: 'Credential-like assignment with a non-placeholder value',
    pattern: new RegExp(
      `(?<![\\w-])["']?(?:${TOKEN_ASSIGNMENT_KEYS.join('|')})["']?\\s*[:=]\\s*["']([^"'\\s]{12,})["']`,
      'gi',
    ),
    group: 1,
    minEntropy: 3.5,
    allowPrefixes: ['your', 'xxx', 'example', 'sample', 'dummy', 'changeme', 'replace'],
  },
  {
    id: 'lark-base-token',
    severity: BLOCK,
    description: 'Lark/Feishu Base token (app_token) assignment',
    pattern: /["']?base_?token["']?\s*[:=]\s*["']([A-Za-z0-9]{16,48})["']/gi,
    group: 1,
  },
  {
    id: 'lark-app-token',
    severity: BLOCK,
    description: 'Lark/Feishu app_token assignment',
    pattern: /["']?app_?token["']?\s*[:=]\s*["']([A-Za-z0-9]{16,48})["']/gi,
    group: 1,
  },
  {
    id: 'lark-base-url',
    severity: BLOCK,
    description: 'Lark/Feishu Base URL containing a Base token',
    pattern: /my\.feishu\.cn\/base\/([A-Za-z0-9]{16,48})/g,
    group: 1,
  },
  {
    id: 'lark-wiki-url',
    severity: BLOCK,
    description: 'Lark/Feishu wiki URL containing a wiki node token',
    pattern: /my\.feishu\.cn\/wiki\/([A-Za-z0-9]{16,48})/g,
    group: 1,
  },
  {
    id: 'lark-resource-id',
    severity: BLOCK,
    description: 'Lark/Feishu table, view, record or field identifier',
    pattern: /\b((?:tbl|vew|rec|fld)[A-Za-z0-9]{7,24})\b/g,
    group: 1,
    // Lark identifiers mix upper case letters and digits; English words such as
    // "reconciliation" or "recording" never do.
    validate: (value) => /[A-Z]/.test(value) && /\d/.test(value),
  },
  {
    id: 'private-key',
    severity: BLOCK,
    description: 'PEM private key block',
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g,
  },
  {
    id: 'aws-access-key',
    severity: BLOCK,
    description: 'AWS access key id',
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
  },
  {
    id: 'github-token',
    severity: BLOCK,
    description: 'GitHub personal access / app token',
    pattern: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,
  },
  {
    id: 'slack-token',
    severity: BLOCK,
    description: 'Slack token',
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  },
  {
    id: 'openai-key',
    severity: BLOCK,
    description: 'OpenAI style API key',
    pattern: /\bsk-[A-Za-z0-9]{32,}\b/g,
  },
  {
    id: 'google-api-key',
    severity: BLOCK,
    description: 'Google API key',
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    id: 'jwt',
    severity: BLOCK,
    description: 'JSON Web Token',
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  },
  {
    id: 'bearer-token',
    severity: BLOCK,
    description: 'Authorization bearer token',
    pattern: /\bBearer\s+([A-Za-z0-9._-]{24,})\b/g,
    group: 1,
    allowPrefixes: ['your', 'xxx', 'example', 'redacted'],
  },
  {
    id: 'local-absolute-path',
    severity: BLOCK,
    description: 'Absolute user profile path that leaks the operating system account',
    pattern: /[A-Za-z]:\\{1,2}(?:Users|home)\\{1,2}[^\s"'<>|]{3,}/g,
    // A user segment that is already redacted (`C:\\Users\\…\\`, `C:\\Users\\***\\`)
    // carries no account name, so it is not a disclosure.
    validate: (value) => !REDACTED_USER_SEGMENT.test(value),
    // Unit tests need representative absolute paths; the fixtures use synthetic
    // user names on purpose, so they are not a disclosure surface.
    excludePaths: (path) => path.startsWith('tests/'),
  },
  {
    id: 'local-project-path',
    severity: WARN,
    description: 'Absolute project path that leaks the local workspace layout',
    pattern: /[A-Za-z]:\\{1,2}(?:Projects|dev|workspace|workdir)\\{1,2}[^\s"'<>|]{3,}/g,
    excludePaths: (path) => path.startsWith('tests/'),
  },
  {
    id: 'lark-device-authorization-url',
    severity: WARN,
    description: 'Lark device authorization URL (short-lived device code)',
    pattern: /accounts\.feishu\.cn\/oauth\/v1\/device\/verify\?([^\s"'<>]+)/g,
    group: 1,
  },
];

/**
 * Ref namespaces that stand for published repository history.
 *
 * Tool-internal refs (for example the `refs/t3/*` checkpoint snapshots of a
 * local editor) are excluded on purpose: they are never published, and they
 * can keep commits that were rewritten away reachable inside a local clone,
 * which would make a local scan disagree with the scan CI runs against the
 * remote history.
 */
export const PUBLISHED_REF_PREFIXES = ['refs/heads/', 'refs/remotes/', 'refs/tags/'];

/**
 * @param {string[]} refs
 * @returns {string[]}
 */
export function selectPublishedRefs(refs) {
  return refs.filter((ref) => PUBLISHED_REF_PREFIXES.some((prefix) => ref.startsWith(prefix)));
}

/**
 * @param {string} value
 * @returns {boolean}
 */
export function isPlaceholderValue(value) {
  if (!value) return true;
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * @param {string} value
 * @returns {number}
 */
export function shannonEntropy(value) {
  if (!value) return 0;
  const counts = new Map();
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const probability = count / value.length;
    entropy -= probability * Math.log2(probability);
  }
  return entropy;
}

/**
 * @param {string} value
 * @param {Rule} rule
 * @returns {boolean}
 */
function isSuppressedByRule(value, rule) {
  if (!value) return true;
  if (isPlaceholderValue(value)) return true;
  const lower = value.toLowerCase();
  if (rule.allowPrefixes?.some((prefix) => lower.startsWith(prefix.toLowerCase()))) return true;
  if (rule.minEntropy !== undefined && shannonEntropy(value) < rule.minEntropy) return true;
  if (new Set(value).size <= 2) return true;
  if (rule.validate && !rule.validate(value)) return true;
  return false;
}

/**
 * @param {string} value
 * @returns {string}
 */
export function maskValue(value) {
  if (!value) return '<empty>';
  const visible = value.slice(0, 3);
  return `${visible}${'*'.repeat(Math.max(4, Math.min(value.length - visible.length, 12)))} (len ${value.length})`;
}

/**
 * @param {string} text
 * @param {string} path
 * @returns {Array<{ruleId: string, severity: string, description: string, path: string, line: number, column: number, match: string, masked: string}>}
 */
export function scanText(text, path = '<text>') {
  /** @type {Array<any>} */
  const findings = [];
  if (typeof text !== 'string' || text.length === 0) return findings;

  for (const rule of RULES) {
    // History findings are prefixed with "history:" so they can be told apart
    // from working tree findings; path based exemptions use the plain path.
    const plainPath = path.startsWith('history:') ? path.slice('history:'.length) : path;
    if (rule.excludePaths?.(plainPath)) continue;
    const pattern = new RegExp(rule.pattern.source, rule.pattern.flags);
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match[0].length === 0) {
        pattern.lastIndex += 1;
        continue;
      }
      const raw = rule.group ? (match[rule.group] ?? match[0]) : match[0];
      if (isSuppressedByRule(raw, rule)) {
        pattern.lastIndex += Math.max(1, match[0].length);
        continue;
      }
      const upto = text.slice(0, match.index);
      const line = upto.split('\n').length;
      const column = match.index - (upto.lastIndexOf('\n') + 1) + 1;
      findings.push({
        ruleId: rule.id,
        severity: rule.severity,
        description: rule.description,
        path,
        line,
        column,
        match: match[0],
        masked: maskValue(raw),
      });
    }
  }

  return findings;
}

/**
 * Stable identity of a finding so accepted exceptions can be baselined.
 *
 * @param {{ruleId: string, path: string, match: string}} finding
 * @returns {string}
 */
export function fingerprintFinding(finding) {
  // History findings carry a "history:" prefix; the same secret at the same
  // path must resolve to the same fingerprint so one baseline entry covers both.
  const normalizedPath = finding.path.startsWith('history:')
    ? finding.path.slice('history:'.length)
    : finding.path;
  const normalized = `${finding.ruleId} ${normalizedPath} ${finding.match}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < normalized.length; index += 1) {
    hash ^= normalized.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * @param {Array<any>} findings
 * @param {Iterable<string>} baseline
 * @param {{strict?: boolean}} [options]
 * @returns {Array<any>}
 */
export function selectViolations(findings, baseline = [], options = {}) {
  const accepted = new Set(baseline);
  return findings.filter((finding) => {
    if (accepted.has(fingerprintFinding(finding))) return false;
    if (finding.severity === WARN && !options.strict) return false;
    return true;
  });
}

/**
 * @param {Array<any>} findings
 * @returns {string[]} fingerprints of every finding
 */
export function buildBaseline(findings) {
  return [...new Set(findings.map((finding) => fingerprintFinding(finding)))].sort();
}
