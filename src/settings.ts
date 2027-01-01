import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ModelSelection } from './t3/cli';

export interface Settings {
  cliPath: string;
  provider: string;
  model: string;
  modelPresets: string;
  includeNote: boolean;
  serverUrl: string;
}

const defaultCliPath = process.platform === 'win32' ? join(homedir(), '.t3', 'bin', 't3.cmd') : 't3';
const modelNamePattern = /^[a-zA-Z0-9][a-zA-Z0-9._:/@-]*$/;
const modelOptionPattern = /^[a-zA-Z][a-zA-Z0-9_-]*=[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

function parseModelPresetLine(line: string): ModelSelection | undefined {
  const [provider, model, option, extra] = line.split('|').map(part => part.trim());
  if (extra !== undefined || !modelNamePattern.test(provider ?? '') || !modelNamePattern.test(model ?? '') ||
      (option && !modelOptionPattern.test(option))) return undefined;
  return { provider, model, ...(option ? { option } : {}) };
}

export function normalizeSettings(value: unknown): Settings {
  const saved = value as Partial<Settings> | null | undefined;
  return {
    cliPath: (typeof saved?.cliPath === 'string' && saved.cliPath.trim()) || defaultCliPath,
    provider: (typeof saved?.provider === 'string' && saved.provider.trim()) || 'codex',
    model: (typeof saved?.model === 'string' && saved.model.trim()) || 'gpt-6-astra',
    modelPresets: typeof saved?.modelPresets === 'string' ? saved.modelPresets : '',
    includeNote: saved?.includeNote !== false,
    serverUrl: typeof saved?.serverUrl === 'string' ? saved.serverUrl.trim() : '',
  };
}

/** Validates the default model fields and preset lines before they are persisted. */
export function modelSettingsError(provider: string, model: string, modelPresets: string): string | undefined {
  if (!provider) return '请填写默认 Provider 实例 ID。';
  if (!modelNamePattern.test(provider)) return '默认 Provider 实例 ID 格式无效。';
  if (!model) return '请填写默认模型。';
  if (!modelNamePattern.test(model)) return '默认模型格式无效。';
  const invalidLines: number[] = [];
  modelPresets.split(/\r?\n/).forEach((line, index) => {
    if (line.trim() && !parseModelPresetLine(line)) invalidLines.push(index + 1);
  });
  if (invalidLines.length > 0) {
    return `本地模型预设第 ${invalidLines.join('、')} 行格式无效，请按 Provider | 模型 | 可选 参数=值 填写。`;
  }
  return undefined;
}

export function configuredModels(settings: Pick<Settings, 'provider' | 'model' | 'modelPresets'>): ModelSelection[] {
  const selections: ModelSelection[] = [{ provider: settings.provider, model: settings.model }];
  for (const line of settings.modelPresets.split(/\r?\n/)) {
    const selection = parseModelPresetLine(line);
    if (!selection) continue;
    if (!selections.some(item => item.provider === selection.provider && item.model === selection.model &&
        item.option === selection.option)) {
      selections.push(selection);
    }
  }
  return selections;
}
