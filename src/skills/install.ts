import { randomUUID } from 'node:crypto';
import { lstat, mkdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { BUNDLED_SKILL_MARKDOWN } from './skill-content.generated';

function isWithinRoot(root: string, target: string): boolean {
  const rel = relative(root, target);
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel);
}

async function ensureDirectoryUnderRoot(root: string, parts: string[]): Promise<string> {
  let current = root;
  for (const part of parts) {
    const next = join(current, part);
    let stat;
    try {
      stat = await lstat(next);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      try {
        await mkdir(next);
      } catch (mkdirError) {
        if ((mkdirError as NodeJS.ErrnoException).code !== 'EEXIST') throw mkdirError;
      }
      stat = await lstat(next);
    }
    if (stat.isSymbolicLink()) {
      throw new Error(`拒绝写入符号链接目录：${next}`);
    }
    if (!stat.isDirectory()) {
      throw new Error(`拒绝写入非目录路径：${next}`);
    }
    const real = await realpath(next);
    if (!isWithinRoot(root, real)) {
      throw new Error(`拒绝写入工作区外路径：${next}`);
    }
    const verified = await lstat(real);
    if (verified.isSymbolicLink() || !verified.isDirectory()) {
      throw new Error(`拒绝写入已被替换的 Skill 目录：${next}`);
    }
    current = real;
  }
  return current;
}

/** Reports which bundled knowledge skills already have a SKILL.md in the workspace (read-only). */
export async function installedBundledKnowledgeSkillIds(workspaceRoot: string): Promise<string[]> {
  if (!workspaceRoot.trim() || !isAbsolute(workspaceRoot)) return [];
  const installed: string[] = [];
  for (const id of Object.keys(BUNDLED_SKILL_MARKDOWN)) {
    try {
      const stat = await lstat(join(workspaceRoot, '.agents', 'skills', id, 'SKILL.md'));
      if (stat.isFile() && !stat.isSymbolicLink()) installed.push(id);
    } catch {
      // Missing or inaccessible files are simply reported as not installed.
    }
  }
  return installed;
}

export async function installBundledKnowledgeSkills(workspaceRoot: string): Promise<string[]> {
  if (!workspaceRoot.trim() || !isAbsolute(workspaceRoot)) {
    throw new Error('T3 工作区必须是绝对路径。');
  }
  const root = await realpath(workspaceRoot);
  const written: string[] = [];
  for (const [id, content] of Object.entries(BUNDLED_SKILL_MARKDOWN)) {
    // Create and validate each ancestor in order. A recursive mkdir before the
    // realpath check could create directories outside the workspace when
    // `.agents` or `.agents/skills` is already a junction/symlink.
    const realSkillDir = await ensureDirectoryUnderRoot(root, ['.agents', 'skills', id]);
    const target = resolve(realSkillDir, 'SKILL.md');
    const rel = relative(root, target);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      throw new Error(`拒绝写入工作区外路径：${target}`);
    }
    const temp = resolve(realSkillDir, `.SKILL.md.${randomUUID()}.tmp`);
    try {
      try {
        const existing = await lstat(target);
        if (existing.isSymbolicLink()) {
          throw new Error(`拒绝写入符号链接文件：${target}`);
        }
        if (!existing.isFile()) {
          throw new Error(`拒绝覆盖非文件路径：${target}`);
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      // Write a new directory entry and rename it over the target. Rename
      // replaces a symlink instead of following it, closing the lstat/write gap.
      await writeFile(temp, content, { encoding: 'utf8', flag: 'wx' });
      await rename(temp, target);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
    written.push(target);
  }
  return written;
}
