import { realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { workspacesOverlap } from './workspace';

export interface VaultGuardContext {
  vaultPath: string;
  projectWorkspacePath: string;
}

export interface VaultGuardDeps {
  realpathFn?: (targetPath: string) => Promise<string>;
}

/**
 * Resolves real filesystem paths (following symlinks/junctions) so security boundaries
 * against the active Obsidian Vault cannot be bypassed through aliased project folders.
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

  async isOverlapping(vaultPath: string, projectWorkspacePath: string): Promise<boolean> {
    const [normVault, normProject] = await Promise.all([
      this.normalizePath(vaultPath),
      this.normalizePath(projectWorkspacePath),
    ]);
    if (!normVault || !normProject) return false;
    return workspacesOverlap(normVault, normProject);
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

  async assertCanSend(ctx: VaultGuardContext, runtimeMode?: string): Promise<void> {
    if (!(await this.isOverlapping(ctx.vaultPath, ctx.projectWorkspacePath))) return;
    if (runtimeMode !== 'approval-required') {
      throw new Error('知识库目录安全保护：当项目目录与当前知识库重叠时，仅允许在「需要审批 (approval-required)」模式下发送消息。');
    }
  }

  async assertCanSetRuntimeMode(ctx: VaultGuardContext, runtimeMode: string): Promise<void> {
    if (!(await this.isOverlapping(ctx.vaultPath, ctx.projectWorkspacePath))) return;
    if (runtimeMode !== 'approval-required') {
      throw new Error('知识库目录安全保护：禁止将与当前知识库重叠的会话权限切换为非「需要审批」模式。');
    }
  }
}
