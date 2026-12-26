import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';

type WorkspaceStat = { isDirectory: () => boolean };

export interface WorkspacePathDeps {
  statFn?: (path: string) => Promise<WorkspaceStat>;
  realpathFn?: (path: string) => Promise<string>;
}

export function workspacesOverlap(first: string, second: string): boolean {
  const contains = (parent: string, child: string) => {
    const tail = relative(parent, child);
    return !isAbsolute(tail) && tail !== '..' && !tail.startsWith('..' + sep);
  };
  return contains(first, second) || contains(second, first);
}

export function resolveWorkspacePath(configuredPath: string, vaultPath: string): string {
  return configuredPath || vaultPath;
}

/**
 * Verifies that a local workspace is an existing directory. Windows can fail
 * realpath on an otherwise readable drive or junction, so canonicalization is
 * best effort after the directory has passed stat.
 */
export async function resolveAccessibleWorkspacePath(
  workspacePath: string,
  deps: WorkspacePathDeps = {},
): Promise<string> {
  const trimmed = workspacePath.trim();
  const statFn = deps.statFn ?? stat;
  const realpathFn = deps.realpathFn ?? realpath;
  const info = await statFn(trimmed);
  if (!info.isDirectory()) throw new Error('工作区路径不是目录。');
  try {
    return await realpathFn(trimmed);
  } catch {
    // Preserve the caller's path spelling. This matters for Windows paths
    // when the fallback runs on another platform during tests or tooling.
    return trimmed;
  }
}
