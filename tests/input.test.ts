import { describe, expect, it } from 'vitest';
import { configuredModels, normalizeSettings } from '../src/settings';
import { composePrompt } from '../src/context';
import { parseContextEnvelope } from '../src/context/context-pack';

describe('MVP input boundaries', () => {
  it('preserves note preferences when migrating from the paired backend', () => {
    const settings = normalizeSettings({ origin: 'http://localhost:1234/', includeNote: true });
    expect(settings.cliPath).toMatch(/t3(?:\.cmd)?$/);
    expect(settings.projectPath).toBe('');
    expect(settings.includeNote).toBe(true);
  });

  it('normalizes the configured paths without changing spaces in folder names', () => {
    expect(normalizeSettings({ cliPath: ' /opt/t3 ', projectPath: ' /data/Project A ' }))
      .toEqual({
        cliPath: '/opt/t3',
        projectPath: '/data/Project A',
        projectId: '',
        provider: 'codex',
        model: 'gpt-6-astra',
        modelPresets: '',
        includeNote: false,
        serverUrl: '',
        backendPreference: 'auto',
        allowVaultNonApproval: false,
      });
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

it('preserves all legacy V1/pre-RPC data.json fields losslessly when migrating settings', () => {
  const legacyData = {
    cliPath: 'C:\\Users\\Administrator\\.t3\\bin\\t3.cmd',
    projectPath: '',
    provider: 'codex',
    model: 'minimax-cn/MiniMax-M3.1-Flash',
    includeNote: true,
    projectId: 'fc56c689-08d7-4d91-b13d-a58d330f3625',
  };
  expect(normalizeSettings(legacyData)).toEqual({
    cliPath: 'C:\\Users\\Administrator\\.t3\\bin\\t3.cmd',
    projectPath: '',
    projectId: 'fc56c689-08d7-4d91-b13d-a58d330f3625',
    provider: 'codex',
    model: 'minimax-cn/MiniMax-M3.1-Flash',
    modelPresets: '',
    includeNote: true,
    serverUrl: '',
    backendPreference: 'auto',
    allowVaultNonApproval: false,
  });
});
