#!/usr/bin/env node
// PreToolUse guard for unattended autonomous-dev runs. Active only when the
// runner sets T3_CODIAN_AUTONOMOUS=1 so normal interactive sessions are untouched.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateGuard } from './policy.mjs';

if (process.env.T3_CODIAN_AUTONOMOUS !== '1') {
  process.exit(0);
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

let raw = '';
try {
  raw = readFileSync(0, 'utf8');
} catch {
  process.stderr.write('[autonomous-dev guard] blocked: could not read hook payload\n');
  process.exit(2);
}

let payload = {};
try {
  if (!raw.trim()) throw new Error('empty payload');
  payload = JSON.parse(raw);
} catch {
  process.stderr.write('[autonomous-dev guard] blocked: invalid hook payload\n');
  process.exit(2);
}

const toolName = String(payload.tool_name ?? payload.toolName ?? '');
const toolInput = payload.tool_input ?? payload.toolInput ?? {};
const verdict = evaluateGuard({ autonomous: true, toolName, toolInput, repoRoot });
if (verdict.blocked) {
  process.stderr.write(`[autonomous-dev guard] blocked ${toolName}: ${verdict.reason}\n`);
  process.exit(2);
}
process.exit(0);
