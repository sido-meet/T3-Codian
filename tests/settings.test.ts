import { describe, expect, it } from 'vitest';
import { configuredModels, modelSettingsError, normalizeSettings } from '../src/settings';

describe('settings model validation', () => {
  it('accepts valid identifiers and preset lines while ignoring blank lines', () => {
    expect(modelSettingsError(
      'codex',
      'minimax-cn/MiniMax-M3.1-Flash',
      'codex | gpt-5.4 | reasoningEffort=high\n\nclaude | sonnet',
    )).toBeUndefined();
    expect(configuredModels({
      provider: 'codex',
      model: 'gpt-6-astra',
      modelPresets: 'codex | gpt-5.4 | reasoningEffort=high\n\nclaude | sonnet',
    })).toEqual([
      { provider: 'codex', model: 'gpt-6-astra' },
      { provider: 'codex', model: 'gpt-5.4', option: 'reasoningEffort=high' },
      { provider: 'claude', model: 'sonnet' },
    ]);
  });

  it('accepts provider-owned model identifiers that contain an at-sign', () => {
    expect(modelSettingsError(
      'codex',
      'vendor/model@2026.12',
      'codex | vendor/model@2026.12',
    )).toBeUndefined();
    expect(configuredModels({
      provider: 'codex',
      model: 'vendor/model@2026.12',
      modelPresets: 'codex | vendor/model@2026.12',
    })).toEqual([{ provider: 'codex', model: 'vendor/model@2026.12' }]);
  });

  it('flags every malformed preset line by its 1-based line number', () => {
    const message = modelSettingsError(
      'codex',
      'gpt-6-astra',
      'codex | gpt-5.4\nbroken\nclaude | sonnet | effort=high\nbad | model | option with space',
    );
    expect(message).toContain('第 2、4 行');
  });

  it('reports blank or malformed default identifiers and keeps normalization defaults', () => {
    expect(modelSettingsError('', 'gpt-6-astra', '')).toContain('Provider');
    expect(modelSettingsError('bad provider', 'gpt-6-astra', '')).toContain('Provider');
    expect(modelSettingsError('codex', '', '')).toContain('默认模型');
    expect(modelSettingsError('codex', 'bad model', '')).toContain('默认模型');
    expect(normalizeSettings({ provider: '  ', model: '  ' })).toMatchObject({
      provider: 'codex',
      model: 'gpt-6-astra',
    });
  });
});
