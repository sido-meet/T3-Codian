import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installBundledKnowledgeSkills } from '../src/skills/install';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe('bundled knowledge skills', () => {
  it('installs independent SKILL.md files inside the workspace and is idempotent', async () => {
    const root = await mkdtemp(join(tmpdir(), 't3c-skills-'));
    roots.push(root);
    const first = await installBundledKnowledgeSkills(root);
    const second = await installBundledKnowledgeSkills(root);
    expect(first).toHaveLength(3);
    expect(second).toEqual(first);
    const literature = await readFile(join(root, '.agents', 'skills', 'literature-review', 'SKILL.md'), 'utf8');
    expect(literature).toContain('name: literature-review');
    expect(literature).toContain('t3c-edit');
    expect(literature).toContain('Do not scan the whole Vault');
  });

  it('refuses a skill directory that resolves outside the workspace', async () => {
    const root = await mkdtemp(join(tmpdir(), 't3c-skills-'));
    const outside = await mkdtemp(join(tmpdir(), 't3c-skills-outside-'));
    roots.push(root, outside);
    await mkdir(join(root, '.agents', 'skills'), { recursive: true });
    try {
      await symlink(outside, join(root, '.agents', 'skills', 'literature-review'), process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM' || (error as NodeJS.ErrnoException).code === 'EACCES') return;
      throw error;
    }
    await expect(installBundledKnowledgeSkills(root)).rejects.toThrow(/符号链接目录|工作区外/);
  });

  it('checks the .agents ancestor before creating nested skill directories', async () => {
    const root = await mkdtemp(join(tmpdir(), 't3c-skills-'));
    const outside = await mkdtemp(join(tmpdir(), 't3c-skills-outside-'));
    roots.push(root, outside);
    try {
      await symlink(outside, join(root, '.agents'), process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM' || (error as NodeJS.ErrnoException).code === 'EACCES') return;
      throw error;
    }
    await expect(installBundledKnowledgeSkills(root)).rejects.toThrow('符号链接目录');
    expect(await readdir(outside)).toEqual([]);
  });

  it('checks the skills ancestor before creating a skill directory through a junction', async () => {
    const root = await mkdtemp(join(tmpdir(), 't3c-skills-'));
    const outside = await mkdtemp(join(tmpdir(), 't3c-skills-outside-'));
    roots.push(root, outside);
    await mkdir(join(root, '.agents'), { recursive: true });
    try {
      await symlink(outside, join(root, '.agents', 'skills'), process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM' || (error as NodeJS.ErrnoException).code === 'EACCES') return;
      throw error;
    }
    await expect(installBundledKnowledgeSkills(root)).rejects.toThrow('符号链接目录');
    expect(await readdir(outside)).toEqual([]);
  });

  it('refuses to overwrite a SKILL.md symlink pointing outside the workspace', async () => {
    const root = await mkdtemp(join(tmpdir(), 't3c-skills-'));
    const outside = await mkdtemp(join(tmpdir(), 't3c-skills-outside-'));
    roots.push(root, outside);
    const skillDir = join(root, '.agents', 'skills', 'literature-review');
    await mkdir(skillDir, { recursive: true });
    const outsideFile = join(outside, 'SKILL.md');
    await writeFile(outsideFile, 'outside', 'utf8');
    try {
      await symlink(outsideFile, join(skillDir, 'SKILL.md'), 'file');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM' || (error as NodeJS.ErrnoException).code === 'EACCES') return;
      throw error;
    }
    await expect(installBundledKnowledgeSkills(root)).rejects.toThrow('符号链接');
    expect(await readFile(outsideFile, 'utf8')).toBe('outside');
  });
});
