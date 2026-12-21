import { realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';

export interface VaultGuardDeps {
  realpathFn?: (targetPath: string) => Promise<string>;
}

/**
 * Resolves real filesystem paths (following symlinks/junctions) so edit operations
 * cannot escape the active Obsidian Vault through aliased paths.
 */
export class VaultSafetyGuard {
  constructor(private readonly deps: VaultGuardDeps = {}) {}

  private async normalizePath(targetPath: string): Promise<string> {
    const trimmed = targetPath.trim();
    if (!trimmed) return '';
    const abs = resolve(trimmed);
    const rf = this.deps.realpathFn ?? realpath;
    const missingSegments: string[] = [];
    let probe = abs;
    while (true) {
      try {
        const real = await rf(probe);
        return missingSegments.length > 0 ? resolve(real, ...missingSegments.reverse()) : real;
      } catch {
        const parent = dirname(probe);
        if (parent === probe) return abs;
        missingSegments.push(basename(probe));
        probe = parent;
      }
    }
  }

  /** Resolves symlinks/junctions and rejects paths whose canonical target leaves the Vault. */
  async assertInsideVault(vaultPath: string, targetPath: string): Promise<string> {
    const [normVault, normTarget] = await Promise.all([
      this.normalizePath(vaultPath),
      this.normalizePath(targetPath),
    ]);
    if (!normVault || !normTarget) throw new Error('无法解析目标路径。');
    const rel = relative(normVault, normTarget);
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.split(/[\\/]/).includes('..'))) {
      return normTarget;
    }
    throw new Error('编辑目标必须位于当前 Vault 内，已阻止符号链接/junction 或越界路径。');
  }
}
