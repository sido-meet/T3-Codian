import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fingerprintFinding,
  scanText,
  selectPublishedRefs,
  selectViolations,
  WARN,
} from './secretScanPolicy.mjs';

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const BASELINE_PATH = join(repoRoot, '.secret-scan-baseline.json');
const MAX_FILE_BYTES = 4 * 1024 * 1024;

const args = process.argv.slice(2);
const hasFlag = (flag) => args.includes(flag);
const flagValue = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

const options = {
  worktree: hasFlag('--worktree'),
  history: hasFlag('--history'),
  writeBaseline: hasFlag('--write-baseline'),
  strict: hasFlag('--strict'),
  json: hasFlag('--json'),
  showValues: hasFlag('--show-values'),
  baselinePath: flagValue('--baseline') ?? BASELINE_PATH,
};

if (!options.worktree && !options.history) {
  options.worktree = true;
  options.history = true;
}

const git = (...gitArgs) =>
  execFileSync('git', gitArgs, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });

const isBinary = (buffer) => buffer.includes(0);

/**
 * @param {string} path
 * @returns {boolean}
 */
const shouldSkipPath = (path) =>
  path === '.secret-scan-baseline.json' ||
  path.endsWith('.png') ||
  path.endsWith('.jpg') ||
  path.endsWith('.jpeg') ||
  path.endsWith('.gif') ||
  path.endsWith('.ico') ||
  path.endsWith('.woff') ||
  path.endsWith('.woff2') ||
  path.endsWith('.pdf') ||
  path.endsWith('.zip') ||
  path.endsWith('.mp4');

/**
 * @returns {Array<any>}
 */
const scanWorktree = () => {
  const files = git('ls-files', '-z').split('\0').filter(Boolean);
  /** @type {Array<any>} */
  const findings = [];
  for (const file of files) {
    if (shouldSkipPath(file)) continue;
    const absolute = join(repoRoot, file);
    if (!existsSync(absolute)) continue;
    let buffer;
    try {
      buffer = readFileSync(absolute);
    } catch {
      continue;
    }
    if (buffer.length > MAX_FILE_BYTES || isBinary(buffer)) continue;
    findings.push(...scanText(buffer.toString('utf8'), file));
  }
  return findings;
};

/**
 * Read blob contents in a single `git cat-file --batch` transaction.
 *
 * @param {string[]} objectIds
 * @returns {Map<string, string>}
 */
const readBlobs = (objectIds) => {
  /** @type {Map<string, string>} */
  const contents = new Map();
  const chunkSize = 200;
  for (let index = 0; index < objectIds.length; index += chunkSize) {
    const chunk = objectIds.slice(index, index + chunkSize);
    const result = spawnSync('git', ['cat-file', '--batch'], {
      cwd: repoRoot,
      input: Buffer.from(`${chunk.join('\n')}\n`, 'utf8'),
      maxBuffer: 256 * 1024 * 1024,
    });
    if (result.status !== 0) {
      throw new Error(`git cat-file --batch failed: ${result.stderr?.toString() ?? 'unknown error'}`);
    }
    const buffer = result.stdout;
    let cursor = 0;
    for (const id of chunk) {
      const headerEnd = buffer.indexOf(0x0a, cursor);
      if (headerEnd < 0) break;
      const header = buffer.subarray(cursor, headerEnd).toString('utf8');
      cursor = headerEnd + 1;
      const [, type, sizeText] = header.split(' ');
      const size = Number.parseInt(sizeText ?? '0', 10);
      if (type !== 'blob') {
        cursor += size + 1;
        continue;
      }
      const body = buffer.subarray(cursor, cursor + size);
      cursor += size + 1;
      if (body.length > 0 && body.includes(0)) continue;
      contents.set(id, body.toString('utf8'));
    }
  }
  return contents;
};

/**
 * @returns {Array<any>}
 */
const scanHistory = () => {
  // Only published refs are scanned, so a local scan matches the one CI runs
  // against the remote history instead of tripping over tool-internal
  // snapshots of commits that were rewritten away.
  const refs = selectPublishedRefs(
    git('for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes', 'refs/tags')
      .split('\n')
      .filter(Boolean),
  );
  if (refs.length === 0) return [];
  const lines = git('rev-list', '--objects', ...refs).split('\n').filter(Boolean);
  /** @type {Map<string, string>} */
  const objectPaths = new Map();
  for (const line of lines) {
    const separator = line.indexOf(' ');
    if (separator < 0) continue;
    objectPaths.set(line.slice(0, separator), line.slice(separator + 1));
  }
  const blobIds = [...objectPaths.keys()];
  const contents = readBlobs(blobIds);
  /** @type {Array<any>} */
  const findings = [];
  for (const [id, text] of contents) {
    const path = objectPaths.get(id) ?? id;
    if (shouldSkipPath(path)) continue;
    findings.push(
      ...scanText(text, `history:${path}`).map((finding) => ({ ...finding, blob: id })),
    );
  }
  return findings;
};

/**
 * @returns {Set<string>}
 */
const loadBaseline = () => {
  if (!existsSync(options.baselinePath)) return new Set();
  try {
    const parsed = JSON.parse(readFileSync(options.baselinePath, 'utf8'));
    if (Array.isArray(parsed)) return new Set(parsed);
    const entries = parsed.entries ?? parsed.fingerprints ?? [];
    return new Set(
      entries.map((entry) => (typeof entry === 'string' ? entry : entry.fingerprint)),
    );
  } catch (error) {
    console.error(`[secret-scan] FAIL: cannot parse baseline ${options.baselinePath}: ${error.message}`);
    process.exit(1);
  }
};

const findings = [];
if (options.worktree) findings.push(...scanWorktree());
if (options.history) findings.push(...scanHistory());

if (options.writeBaseline) {
  const seen = new Map();
  for (const finding of findings) {
    const fingerprint = fingerprintFinding(finding);
    if (seen.has(fingerprint)) continue;
    seen.set(fingerprint, {
      fingerprint,
      ruleId: finding.ruleId,
      path: finding.path,
      severity: finding.severity,
      note: 'TODO: review and justify this accepted finding.',
    });
  }
  writeFileSync(
    options.baselinePath,
    `${JSON.stringify(
      {
        comment:
          'Accepted secret-scan findings. Every entry must be reviewed by a human; never baseline a finding that is a real credential.',
        entries: [...seen.values()].sort((left, right) =>
          left.fingerprint.localeCompare(right.fingerprint),
        ),
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  console.log(
    `[secret-scan] baseline written to ${relative(repoRoot, options.baselinePath)} (${seen.size} entries).`,
  );
  process.exit(0);
}

const baseline = loadBaseline();
const violations = selectViolations(findings, baseline, { strict: options.strict });

if (options.json) {
  console.log(
    JSON.stringify(
      {
        scanned: { worktree: options.worktree, history: options.history },
        findings: findings.map((finding) => ({
          ruleId: finding.ruleId,
          severity: finding.severity,
          path: finding.path,
          line: finding.line,
          blob: finding.blob ?? null,
          fingerprint: fingerprintFinding(finding),
          value: options.showValues ? finding.match : finding.masked,
        })),
        violations: violations.length,
      },
      null,
      2,
    ),
  );
} else {
  const byRule = new Map();
  for (const finding of violations) {
    const key = `${finding.severity}|${finding.ruleId}`;
    if (!byRule.has(key)) byRule.set(key, []);
    byRule.get(key).push(finding);
  }
  for (const [, group] of [...byRule.entries()].sort()) {
    for (const finding of group) {
      const location = finding.blob ? `${finding.path} (blob ${finding.blob.slice(0, 10)})` : finding.path;
      const value = options.showValues ? finding.match : finding.masked;
      console.error(
        `[secret-scan] ${finding.severity.toUpperCase()} ${finding.ruleId}: ${finding.description}`,
      );
      console.error(`           at ${location}:${finding.line} -> ${value}`);
      console.error(`           fingerprint ${fingerprintFinding(finding)}`);
    }
  }
  const warns = findings.filter((finding) => finding.severity === WARN).length;
  console.log(
    `[secret-scan] scanned ${options.worktree ? 'worktree' : ''}${options.worktree && options.history ? '+' : ''}${options.history ? 'history' : ''}: ${findings.length} finding(s), ${violations.length} violation(s), ${warns} warning(s).`,
  );
}

if (violations.length > 0) {
  console.error(
    '[secret-scan] FAIL: unaccepted secret findings detected. Remove the secret, or rotate it and add an explicit baseline entry after review.',
  );
  process.exit(1);
}

if (!options.json) {
  console.log('[secret-scan] OK: no unaccepted secret findings.');
}
