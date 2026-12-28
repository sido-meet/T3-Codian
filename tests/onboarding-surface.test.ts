import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoUrl = (relativePath: string): URL => new URL(`../${relativePath}`, import.meta.url);

const readText = (relativePath: string): string =>
  readFileSync(repoUrl(relativePath), 'utf8').replace(/\r\n/g, '\n');

const readJson = <T>(relativePath: string): T =>
  JSON.parse(readFileSync(repoUrl(relativePath), 'utf8')) as T;

const manifest = readJson<{ version: string }>('manifest.json');
const packageJson = readJson<{ scripts: Record<string, string> }>('package.json');

const GATES = ['typecheck', 'lint', 'lint:obsidian', 'test:coverage', 'build'] as const;

const ACTIVE_DOCS = [
  'CONTRIBUTING.md',
  'SECURITY.md',
  'docs/TESTING.md',
  'docs/WORKFLOW.md',
  '.github/ISSUE_TEMPLATE/bug_report.yml',
  '.github/ISSUE_TEMPLATE/feature_request.yml',
  '.github/PULL_REQUEST_TEMPLATE.md',
] as const;

const CJK_PATTERN = /[\u4e00-\u9fff]/;
const DRIVE_LETTER_PATTERN = /(^|[^A-Za-z0-9])[A-Za-z]:[\\/]/m;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A trailing colon/word/dash means e.g. "npm run lint" must not be satisfied by
// "npm run lint:obsidian".
const gateCommandPattern = (gate: string): RegExp =>
  new RegExp(`npm run ${escapeRegExp(gate)}(?![\\w:-])`);

describe('active documentation hygiene', () => {
  it.each(ACTIVE_DOCS)('%s contains no file:/// links, drive-letter paths, or home paths', file => {
    const text = readText(file);
    expect(text).not.toContain('file:///');
    expect(text).not.toMatch(DRIVE_LETTER_PATTERN);
    expect(text).not.toContain('~/');
  });

  it('links AGENTS.md and STATUS.md with repository-relative paths from docs/', () => {
    expect(readText('docs/TESTING.md')).toContain('](../AGENTS.md)');
    expect(readText('docs/WORKFLOW.md')).toContain('](STATUS.md)');
    expect(existsSync(fileURLToPath(repoUrl('AGENTS.md')))).toBe(true);
    expect(existsSync(fileURLToPath(repoUrl('docs/STATUS.md')))).toBe(true);
  });
});

describe('CI gate consistency', () => {
  it('declares all five quality gates in package.json scripts', () => {
    for (const gate of GATES) {
      expect(packageJson.scripts[gate], gate).toBeTypeOf('string');
    }
  });

  it.each([
    'CONTRIBUTING.md',
    '.github/PULL_REQUEST_TEMPLATE.md',
    '.github/workflows/ci.yml',
  ])('%s mentions every CI gate as npm run <name>', file => {
    const text = readText(file);
    for (const gate of GATES) {
      expect(text, `${file} must mention npm run ${gate}`).toMatch(gateCommandPattern(gate));
    }
  });

  it.each(['CONTRIBUTING.md', '.github/PULL_REQUEST_TEMPLATE.md'])(
    '%s does not use npm test in place of the coverage gate',
    file => {
      expect(readText(file)).not.toContain('npm test');
    },
  );
});

describe('markdown relative links', () => {
  const LINK_FILES = [
    'CONTRIBUTING.md',
    'SECURITY.md',
    'README.md',
    'README.zh-CN.md',
    '.github/PULL_REQUEST_TEMPLATE.md',
  ] as const;

  it.each(LINK_FILES)('%s has no broken relative links', file => {
    const fileUrl = repoUrl(file);
    const text = readText(file);
    const links = [...text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)].map(match =>
      match[1].trim().split(/\s+/)[0],
    );
    for (const link of links) {
      if (/^(https?:\/\/|mailto:|#)/i.test(link)) continue;
      const target = link.split('#')[0];
      if (!target) continue;
      const resolved = new URL(target, fileUrl);
      expect(existsSync(fileURLToPath(resolved)), `${file} -> ${link}`).toBe(true);
    }
  });
});

describe('CONTRIBUTING.md contract', () => {
  const text = readText('CONTRIBUTING.md');

  it('documents branch prefixes, commit conventions, and release workflow', () => {
    for (const prefix of ['feat/', 'fix/', 'refactor/', 'docs/', 'chore/']) {
      expect(text, prefix).toContain(prefix);
    }
    expect(text).toContain('<type>(<scope>):');
    for (const type of ['feat', 'fix', 'docs', 'refactor', 'test', 'chore']) {
      expect(text, `commit type ${type}`).toContain(`\`${type}\``);
    }
    for (const fragment of [
      'verify-bundle.mjs x.y.z',
      'release-notes.mjs x.y.z',
      'git tag -a x.y.z',
      'git push origin x.y.z',
      'Unreleased',
      'Not published',
      '160000',
      'git ls-files -s',
      '288 KiB',
      'docs/STATUS.md',
      'AGENTS.md',
      'SECURITY.md',
      'docs/adr/README.md',
    ]) {
      expect(text, fragment).toContain(fragment);
    }
  });

  it('is written in English (no CJK characters)', () => {
    expect(text).not.toMatch(CJK_PATTERN);
  });
});

type IssueBlock = { type: string; id: string | null; text: string };

const parseIssueBlocks = (yaml: string): IssueBlock[] => {
  const lines = yaml.split('\n');
  const starts: Array<{ index: number; type: string }> = [];
  lines.forEach((line, index) => {
    const match = /^ {2}- type: (\w+)\s*$/.exec(line);
    if (match) starts.push({ index, type: match[1] });
  });
  return starts.map((start, position) => {
    const end = position + 1 < starts.length ? starts[position + 1].index : lines.length;
    const blockText = lines.slice(start.index, end).join('\n');
    const idMatch = /^ {4}id: (.+?)\s*$/m.exec(blockText);
    return { type: start.type, id: idMatch ? idMatch[1] : null, text: blockText };
  });
};

const ALLOWED_ISSUE_TYPES = new Set(['markdown', 'textarea', 'input', 'dropdown', 'checkboxes']);

const assertIssueFormShape = (yaml: string, label: string): IssueBlock[] => {
  for (const field of ['name', 'description', 'title', 'labels', 'body']) {
    expect(yaml, `${label} missing top-level ${field}:`).toMatch(new RegExp(`^${field}:`, 'm'));
  }
  const blocks = parseIssueBlocks(yaml);
  expect(blocks.length, `${label} body blocks`).toBeGreaterThan(0);

  for (const block of blocks) {
    expect(ALLOWED_ISSUE_TYPES.has(block.type), `${label} type ${block.type}`).toBe(true);
    if (block.type === 'markdown') {
      expect(block.text, `${label} markdown value`).toContain('value:');
    } else {
      expect(block.id, `${label} ${block.type} block needs an id`).toBeTruthy();
    }
    if (block.type === 'textarea' || block.type === 'input') {
      expect(block.text, `${label} ${block.id ?? ''} validations`).toContain('validations:');
      expect(block.text, `${label} ${block.id ?? ''} required boolean`).toMatch(
        /^ {6}required: (true|false)\s*$/m,
      );
    }
    if (block.type === 'checkboxes') {
      expect(block.text, `${label} ${block.id ?? ''} options`).toContain('options:');
      expect(block.text, `${label} ${block.id ?? ''} option label`).toMatch(/^\s+- label: .+$/m);
    }
  }

  const ids = blocks
    .filter(block => block.id !== null)
    .map(block => block.id as string);
  expect(new Set(ids).size, `${label} duplicate block ids`).toBe(ids.length);
  return blocks;
};

const findBlock = (blocks: IssueBlock[], id: string): IssueBlock => {
  const block = blocks.find(candidate => candidate.id === id);
  if (!block) throw new Error(`missing issue form block: ${id}`);
  return block;
};

describe('bug report issue form', () => {
  const yaml = readText('.github/ISSUE_TEMPLATE/bug_report.yml');
  const blocks = assertIssueFormShape(yaml, 'bug_report.yml');

  it('uses current version placeholders, labels, and security guidance', () => {
    expect(yaml).toMatch(/^labels: \["type:bug"\]\s*$/m);
    expect(findBlock(blocks, 'obsidian-version').text).toContain('placeholder: "1.15.1"');
    const t3Block = findBlock(blocks, 't3code-version');
    expect(t3Block.text).toContain('placeholder: "0.1.18-nightly.20261219.6491"');
    expect(t3Block.text).toContain('t3 --version');
    // Keep the plugin-version placeholder in sync with manifest.json on every release.
    expect(findBlock(blocks, 'plugin-version').text).toContain(
      `placeholder: "${manifest.version}"`,
    );
    expect(yaml).toContain('SECURITY.md');
  });

  it('drops obsolete version placeholders', () => {
    for (const old of ['1.8.10', '0.6.2', '0.1.0']) {
      expect(yaml, old).not.toContain(old);
    }
  });

  it('is written in English (no CJK characters)', () => {
    expect(yaml).not.toMatch(CJK_PATTERN);
  });
});

describe('feature request issue form', () => {
  const yaml = readText('.github/ISSUE_TEMPLATE/feature_request.yml');
  const blocks = assertIssueFormShape(yaml, 'feature_request.yml');

  it('makes the PRD reference optional and requires problem and proposal', () => {
    const prd = findBlock(blocks, 'prd-reference');
    expect(prd.text).toContain('required: false');
    expect(prd.text).not.toContain('required: true');
    expect(findBlock(blocks, 'problem').text).toContain('required: true');
    expect(findBlock(blocks, 'proposal').text).toContain('required: true');
    expect(findBlock(blocks, 'milestone')).toBeDefined();
    expect(yaml).not.toContain('MVP v0.1');
  });

  it('is written in English (no CJK characters)', () => {
    expect(yaml).not.toMatch(CJK_PATTERN);
  });
});

describe('pull request template contract', () => {
  const text = readText('.github/PULL_REQUEST_TEMPLATE.md');

  it('requires the five gates and key review/safety checklist items', () => {
    for (const gate of GATES) {
      expect(text, gate).toMatch(gateCommandPattern(gate));
    }
    expect(text).toMatch(/TDD/);
    expect(text).toMatch(/independent review/i);
    expect(text).toContain('docs/STATUS.md');
    expect(text).toMatch(/write to a vault/i);
    expect(text).toContain('AI agents must not merge pull requests');
    expect(text).not.toContain('npm test');
  });

  it('is written in English (no CJK characters)', () => {
    expect(text).not.toMatch(CJK_PATTERN);
  });
});

describe('SECURITY.md contract', () => {
  const text = readText('SECURITY.md');

  it('documents reporting channels, scope, and secret-handling without fabricated promises', () => {
    expect(text).toContain('sido-meet');
    expect(text).toContain('https://github.com/sido-meet');
    expect(text).toMatch(/private vulnerability reporting[^.\n]*not enabled/i);
    expect(text).toContain('pingdotgg/t3code');
    expect(text).toContain(`\`${manifest.version}\``);
    for (const fragment of [
      'pairing code',
      'token',
      'symlink',
      'http://',
      'cwd',
      'sanitiz',
      'deploy-obsidian.ps1',
      'rollback-obsidian.ps1',
      'real vault content',
      'isolated test vault',
      'no bug bounty',
    ]) {
      expect(text, fragment).toContain(fragment);
    }
    expect(text).not.toMatch(/SLA/);
    expect(text).not.toMatch(EMAIL_PATTERN);
    expect(text).not.toMatch(CJK_PATTERN);
  });
});

const extractHeadings = (text: string): string[] =>
  [...text.matchAll(/^(#{1,3}) /gm)].map(match => match[1]);

const extractCodeBlocks = (text: string): string[] =>
  [...text.matchAll(/```[^\n]*\n[\s\S]*?```/g)].map(match => match[0]);

const sectionBetween = (text: string, heading: string): string => {
  const start = text.indexOf(heading);
  if (start < 0) return '';
  const rest = text.slice(start + heading.length);
  const next = rest.search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next);
};

const tableDataRows = (section: string): string[] => {
  const tableLines = section
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.startsWith('|'));
  const withoutSeparator = tableLines.filter(line => !/^\|\s*-{3,}/.test(line));
  return withoutSeparator.slice(1);
};

describe('README English/Chinese symmetry', () => {
  const en = readText('README.md');
  const zh = readText('README.zh-CN.md');

  it('has identical heading level sequences for the bilingual Bridge docs', () => {
    const enHeadings = extractHeadings(en);
    const zhHeadings = extractHeadings(zh);
    expect(enHeadings).toEqual(zhHeadings);
    expect(enHeadings).toHaveLength(28);
    expect(enHeadings.filter(level => level === '#')).toHaveLength(1);
    expect(enHeadings.filter(level => level === '##')).toHaveLength(15);
    expect(enHeadings.filter(level => level === '###')).toHaveLength(12);
  });

  it('has byte-for-byte identical fenced code blocks', () => {
    const enBlocks = extractCodeBlocks(en);
    const zhBlocks = extractCodeBlocks(zh);
    expect(enBlocks.length).toBeGreaterThan(0);
    expect(enBlocks).toEqual(zhBlocks);
  });

  it('keeps the Configuration and Troubleshooting tables aligned', () => {
    expect(tableDataRows(sectionBetween(en, '## Configuration'))).toHaveLength(7);
    expect(tableDataRows(sectionBetween(zh, '## 配置'))).toHaveLength(7);
    expect(tableDataRows(sectionBetween(en, '## Troubleshooting'))).toHaveLength(7);
    expect(tableDataRows(sectionBetween(zh, '## 常见问题'))).toHaveLength(7);
  });

  it('documents the current seven-setting RPC-only onboarding surface', () => {
    for (const [label, text] of [['README.md', en], ['README.zh-CN.md', zh]] as const) {
      for (const setting of [
        '连接方式',
        'T3 服务地址（可选）',
        'T3 CLI 路径',
        '默认 Provider 实例 ID',
        '默认模型',
        '本地模型预设',
        '手动一次性配对码（仅内存有效）',
      ]) {
        expect(text, `${label} missing ${setting}`).toContain(setting);
      }
      for (const obsolete of ['后端连接模式', 'T3 项目目录', 'T3 项目 ID', 'CLI 降级模型预设', '允许在知识库目录使用非「需要审批」权限（高风险）']) {
        expect(text, `${label} still documents ${obsolete}`).not.toContain(obsolete);
      }
    }
  });

  it('documents the community listing, self-check, first-run checklist, and account disclosure', () => {
    for (const [label, text] of [
      ['README.md', en],
      ['README.zh-CN.md', zh],
    ] as const) {
      expect(text, `${label} community directory URL`).toContain(
        'https://community.obsidian.md/plugins/t-three-codian',
      );
      expect(text, `${label} self-check snippet`).toContain(
        'Select-Object serverVersion, orchestrationProtocolVersion',
      );
      expect(text, `${label} -VaultPath example`).toContain(
        "-VaultPath 'C:\\path\\to\\test-vault'",
      );
      expect(text, `${label} SECURITY.md link`).toContain('](SECURITY.md)');
      expect(text, `${label} lint:obsidian gate`).toContain('lint:obsidian');
    }

    for (const heading of ['Community plugins', 'BRAT', 'Manual install', 'From source']) {
      expect(en, `EN heading ${heading}`).toMatch(new RegExp(`^### .*${heading}`, 'm'));
    }
    for (const heading of ['社区插件', 'BRAT', '手动安装', '从源码构建']) {
      expect(zh, `ZH heading ${heading}`).toMatch(new RegExp(`^### .*${heading}`, 'm'));
    }

    expect(en).toMatch(/^### .*self-check/m);
    expect(en).toContain('### First-run checklist');
    expect(zh).toContain('### 开始之前：T3 Code 自检');
    expect(zh).toContain('### 安装后自检清单');
    expect(en).toContain('Account required');
    expect(zh).toContain('需要账号');
  });

  it('removes stale directory-listing claims and local paths', () => {
    for (const [label, text] of [
      ['README.md', en],
      ['README.zh-CN.md', zh],
    ] as const) {
      for (const forbidden of [
        '3425',
        '3773',
        'not listed',
        '尚未上架',
        '未上架',
        'file:///',
        'E:\\Documents',
      ]) {
        expect(text, `${label} must not contain ${forbidden}`).not.toContain(forbidden);
      }
    }
  });
});

describe('CHANGELOG 0.4.0 section', () => {
  const changelog = readText('CHANGELOG.md');
  const match = /^## \[0\.4\.0\][^\n]*([\s\S]*?)(?=^## \[)/m.exec(changelog);
  const section = match ? match[1] : '';

  it('records the deployment guard, community listing, SECURITY.md, and five gates', () => {
    expect(section).not.toBe('');
    expect(section).toContain('-VaultPath');
    expect(section).toContain('deploy-obsidian.ps1');
    expect(section).toContain('rollback-obsidian.ps1');
    expect(section).toMatch(/Community Plugins/i);
    expect(section).toContain('SECURITY.md');
    for (const gate of GATES) {
      expect(section, gate).toContain(gate);
    }
  });
});

describe('CHANGELOG 0.4.1 section', () => {
  const changelog = readText('CHANGELOG.md');
  const match = /^## \[0\.4\.1\][^\n]*([\s\S]*?)(?=^## \[)/m.exec(changelog);
  const section = match ? match[1] : '';

  it('records the compact composer, path-first references, Vault binding, icons, and the gauge fix', () => {
    expect(section).not.toBe('');
    expect(section).toContain('Compact composer');
    expect(section).toContain('Path-first note references');
    expect(section).toContain('Single context gauge');
    expect(section).toContain('Vault-native binding');
    expect(section).toContain('Custom plugin and agent icons');
    expect(section).toContain('requestAnimationFrame');
  });

  it('keeps the 0.4.1 section publishable instead of an unreleased placeholder', () => {
    expect(section).toMatch(/^### /m);
    expect(section).not.toMatch(/unreleased|not published/i);
  });
});
