#!/usr/bin/env node
// SessionStart hook: show a compact snapshot of the autonomous-dev state so a
// fresh session can resume from the persisted checkpoint instead of memory.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '..', '..');
const statePath = join(repoRoot, 'docs', 'autonomous-dev', 'STATE.md');
if (!existsSync(statePath)) {
  process.exit(0);
}

const lines = readFileSync(statePath, 'utf8').split(/\r?\n/);
const snapshot = lines.slice(0, 22).join('\n').trim();
if (snapshot) {
  console.log('[autonomous-dev] STATE.md snapshot (read the file for full state, BACKLOG and next steps):');
  console.log(snapshot);
}
process.exit(0);
