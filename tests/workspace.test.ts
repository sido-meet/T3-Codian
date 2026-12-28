import { expect, it } from 'vitest';
import { resolveAccessibleWorkspacePath, resolveWorkspacePath, workspacesOverlap } from '../src/t3/workspace';

it('keeps a readable workspace when Windows realpath cannot canonicalize it', async () => {
  const result = await resolveAccessibleWorkspacePath('E:\\Projects\\T3-Codian', {
    statFn: async () => ({ isDirectory: () => true }),
    realpathFn: async () => { throw Object.assign(new Error('access denied'), { code: 'EACCES' }); },
  });

  expect(result).toBe('E:\\Projects\\T3-Codian');
});

it('rejects a workspace that cannot be stat-ed or is not a directory', async () => {
  await expect(resolveAccessibleWorkspacePath('E:\\Projects\\missing', {
    statFn: async () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); },
    realpathFn: async path => path,
  })).rejects.toMatchObject({ code: 'ENOENT' });

  await expect(resolveAccessibleWorkspacePath('E:\\Projects\\file.txt', {
    statFn: async () => ({ isDirectory: () => false }),
    realpathFn: async path => path,
  })).rejects.toThrow('不是目录');
});

it('rejects a project equal to, above, or inside the Vault', () => {
  expect(workspacesOverlap('/home/sandbox', '/home/sandbox')).toBe(true);
  expect(workspacesOverlap('/home/sandbox', '/home')).toBe(true);
  expect(workspacesOverlap('/home/sandbox', '/home/sandbox/project')).toBe(true);
  expect(workspacesOverlap('/home/sandbox', '/home/sandbox-project')).toBe(false);
});

it('defaults to the current Vault and accepts an explicit project override', () => {
  expect(resolveWorkspacePath('', '/vault')).toBe('/vault');
  expect(resolveWorkspacePath('/different/project', '/vault')).toBe('/different/project');
});
