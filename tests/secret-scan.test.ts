import { describe, expect, it } from 'vitest';
import {
  fingerprintFinding,
  isPlaceholderValue,
  maskValue,
  scanText,
  selectPublishedRefs,
  selectViolations,
  shannonEntropy,
} from '../scripts/secretScanPolicy.mjs';

// Fixtures are assembled from fragments on purpose: a literal secret-shaped
// string in this file would both trip the scanner itself and risk ending up in
// the repository history that the scanner is meant to protect.
const FAKE_BASE_TOKEN = ['Qa7X', 'Zp2R', 'Km9T', 'Ve4L', 'Bn6W', 'Hc3Y', 'Ud8F'].join('');
const FAKE_APP_SECRET = ['Hn4K', 'Qs7D', 'Wv2M', 'Xc9P', 'Yt5R', 'Za1L'].join('');
const FAKE_TABLE_ID = ['tbl', 'Kx7Qm', 'Z2Pv', 'Rd4W'].join('');
const FAKE_VIEW_ID = ['vew', 'Qw3Rt', 'Yb8Ns'].join('');
const FAKE_RECORD_ID = ['rec', 'Mx5Lu', 'Zp7Dv'].join('');
const FAKE_FIELD_ID = ['fld', 'Kq9Zm', 'Wc3Yt'].join('');
const FAKE_AWS_KEY = ['AKIA', '1234567890ABCDEF'].join('');
const FAKE_GITHUB_TOKEN = ['ghp_', '0123456789abcdefghijklmnopqrstuvwxyz'].join('');
const FAKE_SLACK_TOKEN = ['xoxb-', '1234567890abcdef1234'].join('');
const FAKE_PRIVATE_KEY = ['-----BEGIN ', 'RSA PRIVATE KEY-----'].join('');

const ruleIds = (text: string) => scanText(text, 'sample.txt').map((finding) => finding.ruleId);

describe('secret scan policy', () => {
  it('detects a Lark Base token assignment', () => {
    const findings = scanText(`{"base_token": "${FAKE_BASE_TOKEN}"}`, 't.manifest.json');
    expect(findings.map((finding) => finding.ruleId)).toContain('lark-base-token');
  });

  it('detects a Lark app secret assignment', () => {
    const findings = scanText(`LARK_APP_SECRET=${FAKE_APP_SECRET}`, '.env');
    expect(findings.map((finding) => finding.ruleId)).toContain('lark-app-secret');
  });

  it('detects Lark table, view, record and field identifiers', () => {
    const findings = scanText(
      `${FAKE_TABLE_ID} ${FAKE_VIEW_ID} ${FAKE_RECORD_ID} ${FAKE_FIELD_ID}`,
      'config/base.json',
    );
    const identifiers = findings.filter((finding) => finding.ruleId === 'lark-resource-id');
    expect(identifiers).toHaveLength(4);
  });

  it('does not flag ordinary English words that share the Lark prefix', () => {
    expect(ruleIds('const reconciliation = reconcile(recover(record))')).toEqual([]);
    expect(ruleIds('field and fields are recorded in the template')).toEqual([]);
  });

  it('does not flag npm integrity hashes in a lockfile', () => {
    const lockfile = `"integrity": "sha512-EA2IFarS4cN0mZ2qRk9pL7xYv1B6cD8eF0gH2iJ4kL6mN8pQ0rS2tU4vW6xY8zA0="`;
    expect(ruleIds(lockfile)).toEqual([]);
  });

  it('does not flag placeholder values', () => {
    expect(isPlaceholderValue('your_app_secret_here')).toBe(true);
    expect(isPlaceholderValue('<redacted>')).toBe(true);
    expect(isPlaceholderValue('process.env.LARK_APP_SECRET')).toBe(true);
    expect(isPlaceholderValue('os.environ["LARK_APP_SECRET"]')).toBe(true);
    expect(isPlaceholderValue('FAKE_BASE_TOKEN')).toBe(false);
  });

  it('detects cloud and forge credentials', () => {
    expect(ruleIds(FAKE_AWS_KEY)).toContain('aws-access-key');
    expect(ruleIds(FAKE_GITHUB_TOKEN)).toContain('github-token');
    expect(ruleIds(FAKE_SLACK_TOKEN)).toContain('slack-token');
    expect(ruleIds(FAKE_PRIVATE_KEY)).toContain('private-key');
  });

  it('detects an absolute user profile path that leaks the account name', () => {
    const findings = scanText('"record_file": "C:\\Users\\tester\\records.ndjson"', 'manifest.json');
    expect(findings.map((finding) => finding.ruleId)).toContain('local-absolute-path');
  });

  it('does not flag an absolute path whose user segment is already redacted', () => {
    expect(ruleIds('"record_file": "C:\\Users\\…\\Obsidian"')).toEqual([]);
  });

  it('reports an absolute project path as a warning only', () => {
    const findings = scanText('"record_file": "E:\\Projects\\workspace\\records.ndjson"', 'manifest.json');
    expect(findings.map((finding) => finding.ruleId)).toContain('local-project-path');
    expect(findings[0].severity).toBe('warn');
  });

  it('detects the exported Lark manifest shape that caused the incident', () => {
    const manifest = JSON.stringify({
      manifest_version: 'v1',
      base_token: FAKE_BASE_TOKEN,
      table_id: FAKE_TABLE_ID,
      record_file: 'E:\\Projects\\workspace\\records.ndjson',
    });
    const findings = scanText(manifest, 't.manifest.json');
    const ids = findings.map((finding) => finding.ruleId);
    expect(ids).toContain('lark-base-token');
    expect(ids).toContain('lark-resource-id');
    expect(ids).toContain('local-project-path');
  });

  it('masks matched values so secrets are not echoed to CI logs', () => {
    const masked = maskValue(FAKE_BASE_TOKEN);
    expect(masked).not.toContain(FAKE_BASE_TOKEN);
    expect(masked).toContain(`len ${FAKE_BASE_TOKEN.length}`);
  });

  it('computes a stable fingerprint per rule and path', () => {
    const [finding] = scanText(`{"base_token": "${FAKE_BASE_TOKEN}"}`, 't.manifest.json');
    expect(fingerprintFinding(finding)).toBe(fingerprintFinding({ ...finding }));
    expect(fingerprintFinding(finding)).toHaveLength(8);
  });

  it('honours the reviewed baseline and still reports new findings', () => {
    const findings = scanText(`{"base_token": "${FAKE_BASE_TOKEN}"}`, 't.manifest.json');
    const accepted = [fingerprintFinding(findings[0])];
    expect(selectViolations(findings, accepted)).toHaveLength(0);
    expect(selectViolations(findings, [])).toHaveLength(1);
  });

  it('only blocks warnings when strict mode is enabled', () => {
    const findings = scanText(
      'https://accounts.feishu.cn/oauth/v1/device/verify?flow_id=abc&user_code=XYZ',
      'notes.md',
    );
    expect(findings[0].severity).toBe('warn');
    expect(selectViolations(findings, [])).toHaveLength(0);
    expect(selectViolations(findings, [], { strict: true })).toHaveLength(1);
  });

  it('scans only published history refs and ignores tool-internal snapshots', () => {
    expect(
      selectPublishedRefs([
        'refs/heads/main',
        'refs/remotes/origin/main',
        'refs/tags/0.4.1',
        'refs/t3/orchestration-v2/checkpoints/abc/ordinal/0',
        'refs/bisect/bad',
      ]),
    ).toEqual(['refs/heads/main', 'refs/remotes/origin/main', 'refs/tags/0.4.1']);
  });

  it('scores entropy so short dictionary words are not treated as secrets', () => {
    expect(shannonEntropy('aaaaaaaa')).toBeLessThan(1);
    expect(shannonEntropy(FAKE_BASE_TOKEN)).toBeGreaterThan(3.5);
  });
});
