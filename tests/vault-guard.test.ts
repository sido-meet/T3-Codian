import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VaultSafetyGuard } from '../src/t3/vault-guard';

describe('VaultSafetyGuard', () => {
  it('rejects edit targets outside the Vault, including symlinked/junctioned escapes', async () => {
    const root = mkdtempSync(join(tmpdir(), 't3-vault-edit-'));
    try {
      const vault = join(root, 'vault');
      const outside = join(root, 'outside');
      const link = join(vault, 'escape');
      mkdirSync(vault, { recursive: true });
      mkdirSync(outside, { recursive: true });
      symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
      const guard = new VaultSafetyGuard();
      await expect(guard.assertInsideVault(vault, join(vault, 'Notes', 'new.md'))).resolves.toContain('new.md');
      await expect(guard.assertInsideVault(vault, join(vault, '..', 'secret.md'))).rejects.toThrow('Vault');
      await expect(guard.assertInsideVault(vault, join(link, 'secret.md'))).rejects.toThrow('Vault');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
