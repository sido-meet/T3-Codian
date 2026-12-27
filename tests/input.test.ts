import { describe, expect, it } from 'vitest';
import { configuredModels, normalizeSettings } from '../src/settings';
import { composePrompt } from '../src/context';
import { parseContextEnvelope } from '../src/context/context-pack';

describe('MVP input boundaries', () => {
  it('preserves note preferences when migrating from the paired backend', () => {
    const settings = normalizeSettings({ origin: 'http://localhost:1234/', includeNote: true });
    expect(settings.cliPath).toMatch(/t3(?:\.cmd)?$/);
    expect(settings.includeNote).toBe(true);
  });

  it('normalizes the configured cliPath and ignores legacy workspace binding fields', () => {
    expect(normalizeSettings({ cliPath: ' /opt/t3 ', projectPath: ' /data/Project A ', projectId: 'old-proj', allowVaultNonApproval: true }))
      .toEqual({
        cliPath: '/opt/t3',
        provider: 'codex',
        model: 'gpt-6-astra',
        modelPresets: '',
        includeNote: true,
        serverUrl: '',
      });
  });

  it('drops the removed backend preference during settings migration', () => {
    const normalized = normalizeSettings({ backendPreference: 'cli', modelPresets: 'codex | old-model' });
    expect(normalized).not.toHaveProperty('backendPreference');
    expect(normalized.modelPresets).toBe('codex | old-model');
  });
  it('includes the selection ahead of the full note', () => {
    const parsed = parseContextEnvelope(composePrompt('Summarize', {
      path: 'Draft.md',
      selection: 'Chosen',
      body: 'Private remainder',
    }));
    expect(parsed.prompt).toBe('Summarize');
    expect(parsed.items).toEqual([expect.objectContaining({
      kind: 'selection',
      path: 'Draft.md',
      status: 'included',
      chars: 6,
    })]);
  });

  it('leaves the prompt alone when no note is selected for inclusion', () => {
    expect(composePrompt('Summarize')).toBe('Summarize');
  });

  it('limits long note text and marks truncation', () => {
    const prompt = composePrompt('Question', { path: 'x.md', selection: '', body: 'x'.repeat(8001) });
    const parsed = parseContextEnvelope(prompt);
    expect(parsed.prompt).toBe('Question');
    expect(parsed.items[0]).toEqual(expect.objectContaining({ status: 'truncated', chars: 8000 }));
    expect(prompt).not.toContain('x'.repeat(8001));
  });
});

it('groups configured presets without inventing model support', () => {
  expect(configuredModels({
    provider: 'codex', model: 'gpt-base',
    modelPresets: 'codex | gpt-base\nclaude-work | sonnet | effort=high\nclaude-work | sonnet | effort=high\nbroken\nclaude-work | opus | --bad',
  })).toEqual([
    { provider: 'codex', model: 'gpt-base' },
    { provider: 'claude-work', model: 'sonnet', option: 'effort=high' },
  ]);
});

it('preserves active legacy data.json fields while dropping deprecated workspace binding fields', () => {
  const legacyData = {
    cliPath: 'C:\\Users\\<user>\\.t3\\bin\\t3.cmd',
    projectPath: '',
    provider: 'codex',
    model: 'minimax-cn/MiniMax-M3.1-Flash',
    includeNote: true,
    projectId: 'fc56c689-08d7-4d91-b13d-a58d330f3625',
  };
  expect(normalizeSettings(legacyData)).toEqual({
    cliPath: 'C:\\Users\\<user>\\.t3\\bin\\t3.cmd',
    provider: 'codex',
    model: 'minimax-cn/MiniMax-M3.1-Flash',
    modelPresets: '',
    includeNote: true,
    serverUrl: '',
  });
});
