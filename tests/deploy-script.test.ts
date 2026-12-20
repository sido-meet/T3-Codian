import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const deployScript = join(repoRoot, 'scripts', 'deploy-obsidian.ps1');
const rollbackScript = join(repoRoot, 'scripts', 'rollback-obsidian.ps1');

const scripts = [
  { name: 'deploy-obsidian.ps1', path: deployScript },
  { name: 'rollback-obsidian.ps1', path: rollbackScript },
] as const;

const pluginManifestVersion = (
  JSON.parse(readFileSync(join(repoRoot, 'manifest.json'), 'utf8')) as { version: string }
).version;

const ARTIFACTS = ['main.js', 'manifest.json', 'styles.css'] as const;
const FIXTURE_MAIN_JS = '// fixture main.js\n';

const DATA_SENTINEL = '{"sentinel":"keep-me","nested":{"a":1}}\n';
const EXISTING_FILES: Record<string, string> = {
  'main.js': '// old sentinel main.js\n',
  'manifest.json': '{"id":"t-three-codian","version":"0.0.1-old"}\n',
  'styles.css': '/* old sentinel styles */\n',
};

const ERROR_PREFERENCE = "$ErrorActionPreference = 'Stop'";
const VAULT_PATH_GUARD = '[string]::IsNullOrWhiteSpace($VaultPath)';

const SPAWN_LIMIT_MS = 30_000;
const DYNAMIC_TEST_TIMEOUT_MS = 90_000;

const readSource = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

const guardLineOf = (source: string): string => {
  const line = source.split('\n').find(candidate => candidate.includes(VAULT_PATH_GUARD));
  if (!line) throw new Error(`missing ${VAULT_PATH_GUARD} guard`);
  return line;
};

/**
 * Safety precondition for any dynamic test that runs a script without a real
 * `-VaultPath`. A script lacking the explicit guard would fall back to reading or
 * writing the user's real Obsidian vault, so this throws before any process spawn.
 */
const assertStaticSafetyForOmittedVaultPath = (source: string, scriptName: string): void => {
  const fail = (message: string): never => {
    throw new Error(`SAFETY: refusing to spawn ${scriptName} without -VaultPath: ${message}`);
  };
  if (source.includes('Obsidian-Vault')) fail('source contains an Obsidian-Vault literal');
  if (source.includes('E:\\')) fail('source contains an E:\\ literal');
  if (!source.includes("[string]$VaultPath = ''")) fail("source lacks [string]$VaultPath = ''");
  if (!source.includes(VAULT_PATH_GUARD)) fail('source lacks the blank -VaultPath guard');

  const errorPreferenceIndex = source.indexOf(ERROR_PREFERENCE);
  const guardIndex = source.indexOf(VAULT_PATH_GUARD);
  if (errorPreferenceIndex < 0) fail(`source lacks ${ERROR_PREFERENCE}`);
  if (guardIndex < errorPreferenceIndex) fail('guard runs before $ErrorActionPreference');
  if (source.slice(errorPreferenceIndex, guardIndex).includes('Join-Path')) {
    fail('a Join-Path executes before the guard');
  }
  const firstVaultJoin = source.indexOf('Join-Path $VaultPath');
  if (firstVaultJoin < 0) fail('source lacks Join-Path $VaultPath');
  if (guardIndex > firstVaultJoin) fail('guard runs after the first Join-Path $VaultPath');
};

const sha256OfFile = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

const fingerprintDir = (dir: string): Record<string, string> => {
  const names = readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
    .sort();
  const snapshot: Record<string, string> = {};
  for (const name of names) {
    snapshot[name] = sha256OfFile(join(dir, name));
  }
  return snapshot;
};

/**
 * Creates a throwaway working root containing:
 * - `fixture/`: a self-contained copy of the repository bootstrapping essentials
 *   (both scripts, manifest.json, styles.css, and a synthetic main.js) so dynamic
 *   tests never depend on the untracked, gitignored repo-root `main.js` (CI runs
 *   tests before `build`);
 * - `vault/`: an isolated Obsidian vault whose plugin folder is ready for edits;
 * - `backups/`: a temporary backup root (not created until a real run writes).
 */
type TempWorkspace = {
  root: string;
  fixtureRoot: string;
  deployScript: string;
  rollbackScript: string;
  vault: string;
  pluginDir: string;
  backupRoot: string;
};

const createTempWorkspace = (): TempWorkspace => {
  const root = mkdtempSync(join(tmpdir(), 't3-deploy-'));
  const fixtureRoot = join(root, 'fixture');
  const fixtureScripts = join(fixtureRoot, 'scripts');
  mkdirSync(fixtureScripts, { recursive: true });
  const fixtureDeployScript = join(fixtureScripts, 'deploy-obsidian.ps1');
  const fixtureRollbackScript = join(fixtureScripts, 'rollback-obsidian.ps1');
  copyFileSync(deployScript, fixtureDeployScript);
  copyFileSync(rollbackScript, fixtureRollbackScript);
  for (const name of ['manifest.json', 'styles.css'] as const) {
    copyFileSync(join(repoRoot, name), join(fixtureRoot, name));
  }
  writeFileSync(join(fixtureRoot, 'main.js'), FIXTURE_MAIN_JS, 'utf8');

  const vault = join(root, 'vault');
  const pluginDir = join(vault, '.obsidian', 'plugins', 't-three-codian');
  mkdirSync(pluginDir, { recursive: true });
  return {
    root,
    fixtureRoot,
    deployScript: fixtureDeployScript,
    rollbackScript: fixtureRollbackScript,
    vault,
    pluginDir,
    backupRoot: join(root, 'backups'),
  };
};

const seedExistingPlugin = (pluginDir: string): void => {
  for (const [name, content] of Object.entries(EXISTING_FILES)) {
    writeFileSync(join(pluginDir, name), content, 'utf8');
  }
  writeFileSync(join(pluginDir, 'data.json'), DATA_SENTINEL, 'utf8');
};

const writeSyntheticBackup = (vault: string, pluginDir: string, backupRoot: string): string => {
  const name = 't-three-codian-20261220-000000-000';
  const backupDir = join(backupRoot, name);
  mkdirSync(backupDir, { recursive: true });
  const files: Array<{ name: string; bytes: number; sha256: string }> = [];
  for (const file of ['main.js', 'manifest.json', 'styles.css', 'data.json']) {
    const content = EXISTING_FILES[file] ?? DATA_SENTINEL;
    const dest = join(backupDir, file);
    writeFileSync(dest, content, 'utf8');
    files.push({ name: file, bytes: Buffer.byteLength(content), sha256: sha256OfFile(dest) });
  }
  const manifest = {
    createdAt: new Date().toISOString(),
    vaultPath: vault,
    sourcePluginDir: pluginDir,
    targetVersion: pluginManifestVersion,
    files,
  };
  writeFileSync(join(backupDir, 'backup-manifest.json'), JSON.stringify(manifest), 'utf8');
  return backupDir;
};

const detectPwsh = (): boolean => {
  const result = spawnSync('pwsh', ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.Major'], {
    encoding: 'utf8',
    timeout: 15_000,
  });
  return result.status === 0 && /\d+/.test(result.stdout.trim());
};

// The scripts target Windows paths (e.g. `.obsidian\plugins\...` and
// `%LOCALAPPDATA%`), so the dynamic suite only runs on Windows with pwsh.
const canRunDynamic = process.platform === 'win32' && detectPwsh();

const normalizePwshOutput = (raw: string): string =>
  raw
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;]*m/g, '')
    // Join PowerShell's wrapped error lines (continuation prefix is "     | ").
    .replace(/\r?\n\s*\|\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

type RunResult = { status: number | null; output: string; error: Error | undefined };

const runPwshScript = (scriptPath: string, args: string[], cwd?: string): RunResult => {
  const result = spawnSync('pwsh', ['-NoProfile', '-File', scriptPath, ...args], {
    encoding: 'utf8',
    timeout: SPAWN_LIMIT_MS,
    cwd,
  });
  return {
    status: result.status,
    output: normalizePwshOutput(`${result.stdout ?? ''}${result.stderr ?? ''}`),
    error: result.error,
  };
};

const assertGuardFailure = (result: RunResult, label: string): void => {
  expect(result.error, label).toBeUndefined();
  expect(result.status, `${label}: expected non-zero exit (${result.output})`).not.toBe(0);
  for (const fragment of [
    'Missing required -VaultPath',
    '-VaultPath <path-to-vault>',
    'test vault',
    'real Obsidian vault',
  ]) {
    expect(result.output, `${label} must print "${fragment}"`).toContain(fragment);
  }
  expect(result.output, label).not.toContain('DRY RUN');
};

describe('Obsidian deploy/rollback script static safety contract', () => {
  it.each(scripts)('$name has no default vault path and avoids PS7-only/unsafe helpers', ({ path }) => {
    const source = readSource(path);
    expect(source).not.toContain('Obsidian-Vault');
    expect(source).not.toContain('E:\\');
    expect(source).toContain("[string]$VaultPath = ''");
    expect(source).not.toContain('GetFullPath');
    expect(source).not.toContain('-AllowRealVault');
    expect(source).not.toContain('-AsArray');
    expect(source).not.toContain('??');
  });

  it.each(scripts)('$name guards blank -VaultPath after ErrorActionPreference and before the first vault Join-Path', ({ path }) => {
    const source = readSource(path);
    const guardLine = guardLineOf(source);
    for (const fragment of [
      'Missing required -VaultPath',
      '-VaultPath <path-to-vault>',
      'test vault',
      'real Obsidian vault',
    ]) {
      expect(guardLine).toContain(fragment);
    }

    const errorPreferenceIndex = source.indexOf(ERROR_PREFERENCE);
    const guardIndex = source.indexOf(VAULT_PATH_GUARD);
    // The first Join-Path in the file is the `$BackupRoot` parameter default (evaluated
    // before `$ErrorActionPreference` and unrelated to the vault). The guard must precede
    // every Join-Path in the executable body and the first Join-Path that uses the vault.
    const firstVaultJoin = source.indexOf('Join-Path $VaultPath');
    expect(errorPreferenceIndex).toBeGreaterThanOrEqual(0);
    expect(guardIndex).toBeGreaterThan(errorPreferenceIndex);
    expect(source.slice(errorPreferenceIndex, guardIndex)).not.toContain('Join-Path');
    expect(firstVaultJoin).toBeGreaterThan(guardIndex);
  });

  it.each(scripts)('$name places comment-based help before [CmdletBinding()]', ({ path }) => {
    const source = readSource(path);
    const cmdletIndex = source.indexOf('[CmdletBinding()]');
    expect(cmdletIndex).toBeGreaterThan(0);
    for (const keyword of ['.SYNOPSIS', '.DESCRIPTION', '.PARAMETER', '.EXAMPLE', '.NOTES']) {
      const keywordIndex = source.indexOf(keyword);
      expect(keywordIndex, `missing ${keyword}`).toBeGreaterThanOrEqual(0);
      expect(keywordIndex, `${keyword} must precede [CmdletBinding()]`).toBeLessThan(cmdletIndex);
    }
  });

  it.each(scripts)('$name is pure ASCII without a BOM', ({ path }) => {
    const source = readFileSync(path);
    expect(source.every(byte => byte <= 0x7f)).toBe(true);
  });

  it.each(scripts)('$name dry-run output keeps the warning and target-vault lines', ({ path }) => {
    const source = readSource(path);
    for (const fragment of [
      'DRY RUN (zero writes performed)',
      'WARNING',
      'test vault',
      'real Obsidian vault',
      'Target vault',
    ]) {
      expect(source).toContain(fragment);
    }
    const warningLine = source.split('\n').find(line => line.includes('WARNING:'));
    expect(warningLine).toBeDefined();
    expect(warningLine).toContain('test vault');
    expect(warningLine).toContain('real Obsidian vault');
  });

  it('rollback-obsidian.ps1 guards a blank -BackupDir with IsNullOrWhiteSpace', () => {
    const source = readSource(rollbackScript);
    expect(source).toContain('[string]::IsNullOrWhiteSpace($BackupDir)');
    expect(source).toContain('Specify -BackupDir');
  });
});

describe('Obsidian deploy/rollback script dynamic behavior (Windows pwsh, fixture repo)', () => {
  it.skipIf(!canRunDynamic)(
    'rejects omitted, empty, and whitespace -VaultPath before touching any vault',
    () => {
      const workspace = createTempWorkspace();
      const { root, deployScript: fixtureDeploy, rollbackScript: fixtureRollback, backupRoot } =
        workspace;
      try {
        const scriptsToRun = [
          { name: 'deploy-obsidian.ps1', path: fixtureDeploy },
          { name: 'rollback-obsidian.ps1', path: fixtureRollback },
        ];
        // SAFETY PRECONDITION: verify both scripts carry the static guard before spawning
        // them without a vault path. A script without the guard could read or write the
        // user's real vault, so throw here without spawning anything if any check fails.
        for (const { name, path } of scriptsToRun) {
          assertStaticSafetyForOmittedVaultPath(readSource(path), name);
        }

        for (const { name, path } of scriptsToRun) {
          const invocations: string[][] = [
            ['-DryRun', '-BackupRoot', backupRoot],
            ['-VaultPath', '', '-DryRun', '-BackupRoot', backupRoot],
            ['-VaultPath', '   ', '-DryRun', '-BackupRoot', backupRoot],
          ];
          for (const args of invocations) {
            const label = `${name} ${args.join(' ')}`;
            assertGuardFailure(runPwshScript(path, args), label);
          }
        }
        expect(existsSync(backupRoot)).toBe(false);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    DYNAMIC_TEST_TIMEOUT_MS,
  );

  it.skipIf(!canRunDynamic)(
    'deploy -DryRun performs zero writes and prints the warning',
    () => {
      const { root, deployScript: fixtureDeploy, vault, pluginDir, backupRoot } =
        createTempWorkspace();
      try {
        seedExistingPlugin(pluginDir);
        const before = fingerprintDir(pluginDir);
        const result = runPwshScript(fixtureDeploy, [
          '-VaultPath',
          vault,
          '-BackupRoot',
          backupRoot,
          '-DryRun',
        ]);
        expect(result.error).toBeUndefined();
        expect(result.status, result.output).toBe(0);
        expect(result.output).toContain('DRY RUN (zero writes performed)');
        expect(result.output).toContain('WARNING');
        expect(result.output).toContain('test vault');
        expect(result.output).toContain('Target vault');
        expect(result.output).toContain('Target plugin dir');
        expect(result.output).not.toContain('DEPLOY SUCCEEDED');
        expect(existsSync(backupRoot)).toBe(false);
        expect(fingerprintDir(pluginDir)).toEqual(before);
        expect(readFileSync(join(pluginDir, 'data.json'), 'utf8')).toBe(DATA_SENTINEL);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    DYNAMIC_TEST_TIMEOUT_MS,
  );

  it.skipIf(!canRunDynamic)(
    'deploy copies fixture artifacts, preserves data.json, and backs up existing files',
    () => {
      const {
        root,
        fixtureRoot,
        deployScript: fixtureDeploy,
        vault,
        pluginDir,
        backupRoot,
      } = createTempWorkspace();
      try {
        seedExistingPlugin(pluginDir);
        const oldSnapshot = fingerprintDir(pluginDir);
        const result = runPwshScript(fixtureDeploy, [
          '-VaultPath',
          vault,
          '-BackupRoot',
          backupRoot,
        ]);
        expect(result.error).toBeUndefined();
        expect(result.status, result.output).toBe(0);
        expect(result.output).toContain('DEPLOY SUCCEEDED');

        for (const artifact of ARTIFACTS) {
          expect(sha256OfFile(join(pluginDir, artifact))).toBe(
            sha256OfFile(join(fixtureRoot, artifact)),
          );
        }
        expect(sha256OfFile(join(pluginDir, 'main.js'))).toBe(
          sha256OfFile(join(fixtureRoot, 'main.js')),
        );
        expect(readFileSync(join(pluginDir, 'data.json'), 'utf8')).toBe(DATA_SENTINEL);

        const backupDirs = readdirSync(backupRoot, { withFileTypes: true }).filter(entry =>
          entry.isDirectory(),
        );
        expect(backupDirs).toHaveLength(1);
        const backupDir = join(backupRoot, backupDirs[0].name);
        for (const name of ['main.js', 'manifest.json', 'styles.css', 'data.json']) {
          expect(sha256OfFile(join(backupDir, name))).toBe(oldSnapshot[name]);
        }
        const backupManifestPath = join(backupDir, 'backup-manifest.json');
        expect(existsSync(backupManifestPath)).toBe(true);
        const backupManifest = JSON.parse(
          readFileSync(backupManifestPath, 'utf8').replace(/^\uFEFF/, ''),
        ) as {
          vaultPath: string;
          targetVersion: string;
          files: Array<{ name: string; sha256: string }>;
        };
        const fixtureManifest = JSON.parse(
          readFileSync(join(fixtureRoot, 'manifest.json'), 'utf8'),
        ) as { version: string };
        expect(backupManifest.vaultPath).toBe(vault);
        expect(backupManifest.targetVersion).toBe(fixtureManifest.version);
        expect(backupManifest.files.map(entry => entry.name).sort()).toEqual([
          'data.json',
          'main.js',
          'manifest.json',
          'styles.css',
        ]);
        for (const entry of backupManifest.files) {
          expect(entry.sha256).toBe(oldSnapshot[entry.name]);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    DYNAMIC_TEST_TIMEOUT_MS,
  );

  it.skipIf(!canRunDynamic)(
    'rollback -Latest restores the pre-deploy files after a deploy',
    () => {
      const {
        root,
        fixtureRoot,
        deployScript: fixtureDeploy,
        rollbackScript: fixtureRollback,
        vault,
        pluginDir,
        backupRoot,
      } = createTempWorkspace();
      try {
        seedExistingPlugin(pluginDir);
        const oldSnapshot = fingerprintDir(pluginDir);
        const deployResult = runPwshScript(fixtureDeploy, [
          '-VaultPath',
          vault,
          '-BackupRoot',
          backupRoot,
        ]);
        expect(deployResult.error).toBeUndefined();
        expect(deployResult.status, deployResult.output).toBe(0);
        expect(sha256OfFile(join(pluginDir, 'main.js'))).not.toBe(oldSnapshot['main.js']);
        expect(sha256OfFile(join(pluginDir, 'main.js'))).toBe(
          sha256OfFile(join(fixtureRoot, 'main.js')),
        );

        // Tamper with the deployed artifact so the restore is observable.
        writeFileSync(join(pluginDir, 'main.js'), '// tampered after deploy\n', 'utf8');

        const rollbackResult = runPwshScript(fixtureRollback, [
          '-VaultPath',
          vault,
          '-BackupRoot',
          backupRoot,
          '-Latest',
        ]);
        expect(rollbackResult.error).toBeUndefined();
        expect(rollbackResult.status, rollbackResult.output).toBe(0);
        expect(rollbackResult.output).toContain('ROLLBACK SUCCEEDED');
        expect(fingerprintDir(pluginDir)).toEqual(oldSnapshot);
        expect(readFileSync(join(pluginDir, 'data.json'), 'utf8')).toBe(DATA_SENTINEL);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    DYNAMIC_TEST_TIMEOUT_MS,
  );

  it.skipIf(!canRunDynamic)(
    'rollback -DryRun validates the backup and writes nothing',
    () => {
      const {
        root,
        rollbackScript: fixtureRollback,
        vault,
        pluginDir,
        backupRoot,
      } = createTempWorkspace();
      try {
        seedExistingPlugin(pluginDir);
        // Make the target differ from the backup so any write would change the fingerprint.
        writeFileSync(join(pluginDir, 'main.js'), '// current deployed main.js\n', 'utf8');
        const before = fingerprintDir(pluginDir);
        const backupDir = writeSyntheticBackup(vault, pluginDir, backupRoot);
        const backupBefore = fingerprintDir(backupDir);

        const result = runPwshScript(fixtureRollback, [
          '-VaultPath',
          vault,
          '-BackupRoot',
          backupRoot,
          '-Latest',
          '-DryRun',
        ]);
        expect(result.error).toBeUndefined();
        expect(result.status, result.output).toBe(0);
        expect(result.output).toContain('DRY RUN (zero writes performed)');
        expect(result.output).toContain('WARNING');
        expect(result.output).toContain('test vault');
        expect(result.output).toContain('Target vault');
        expect(result.output).not.toContain('ROLLBACK SUCCEEDED');
        expect(fingerprintDir(pluginDir)).toEqual(before);
        expect(fingerprintDir(backupDir)).toEqual(backupBefore);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    DYNAMIC_TEST_TIMEOUT_MS,
  );

  it.skipIf(!canRunDynamic)(
    'deploy -DryRun resolves a relative -VaultPath from the current location',
    () => {
      const { root, deployScript: fixtureDeploy, vault, pluginDir, backupRoot } =
        createTempWorkspace();
      try {
        seedExistingPlugin(pluginDir);
        const before = fingerprintDir(pluginDir);
        const result = runPwshScript(
          fixtureDeploy,
          ['-VaultPath', 'vault', '-BackupRoot', backupRoot, '-DryRun'],
          root,
        );
        expect(result.error).toBeUndefined();
        expect(result.status, result.output).toBe(0);
        expect(result.output).toContain('DRY RUN (zero writes performed)');
        expect(result.output).toMatch(/Target vault\s*:\s*vault\b/);
        expect(result.output).toMatch(
          /Target plugin dir\s*:\s*vault[\\/]\.obsidian[\\/]plugins[\\/]t-three-codian/,
        );
        expect(existsSync(backupRoot)).toBe(false);
        expect(fingerprintDir(pluginDir)).toEqual(before);
        expect(vault).toBe(join(root, 'vault'));
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    DYNAMIC_TEST_TIMEOUT_MS,
  );

  it.skipIf(!canRunDynamic)(
    'rollback rejects a whitespace -BackupDir when -Latest is not given',
    () => {
      const { root, rollbackScript: fixtureRollback, vault, backupRoot } = createTempWorkspace();
      try {
        const result = runPwshScript(fixtureRollback, [
          '-VaultPath',
          vault,
          '-BackupRoot',
          backupRoot,
          '-BackupDir',
          '   ',
        ]);
        expect(result.error).toBeUndefined();
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toContain('Specify -BackupDir');
        expect(result.output).not.toContain('Backup manifest missing');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    DYNAMIC_TEST_TIMEOUT_MS,
  );
});
