import { App, Notice, Setting, type PluginManifest } from 'obsidian';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ObsidianT3CodePlugin from '../src/main';
import { normalizeSettings, type Settings } from '../src/settings';
import { SettingsTab } from '../src/settings-tab';
import type { Notice as MockNoticeType, Setting as MockSettingType } from './__mocks__/obsidian';

const MockSetting = Setting as unknown as typeof MockSettingType;
const MockNotice = Notice as unknown as typeof MockNoticeType;

const manifest: PluginManifest = {
  id: 't-three-codian',
  name: 'T3-Codian',
  version: '0.1.0',
  minAppVersion: '1.7.2',
  description: 'Chat with local T3 Code agents and reference your notes.',
  author: 'T3-Codian Team',
  isDesktopOnly: true,
};

function setupTab(initial: Partial<Settings> = {}) {
  MockSetting.records = [];
  MockNotice.messages = [];
  const app = new App();
  const plugin = new ObsidianT3CodePlugin(app, manifest);
  plugin.settings = normalizeSettings(initial);
  const saveDataSpy = vi.spyOn(plugin, 'saveData').mockResolvedValue(undefined);
  const tab = new SettingsTab(app, plugin);
  return { app, plugin, tab, saveDataSpy };
}

describe('SettingsTab RPC-only bridge', () => {
  beforeEach(() => {
    MockSetting.records = [];
    MockNotice.messages = [];
  });

  it('describes the RPC bridge and keeps CLI only for discovery and authentication', () => {
    const { tab } = setupTab();
    tab.display();
    const connection = MockSetting.records.find(record => record.name === '连接方式');
    expect(connection?.desc).toContain('只通过 WebSocket RPC');
    expect(MockSetting.records.some(record => record.name === '后端连接模式')).toBe(false);
    expect(MockSetting.records.some(record => record.name.includes('CLI 降级'))).toBe(false);
  });

  it('pairs through RPC, clears the one-time input, and never persists the pairing secret', async () => {
    const { plugin, tab, saveDataSpy } = setupTab();
    const pairSpy = vi.spyOn(plugin, 'pairWithCode').mockResolvedValue({ mode: 'rpc' });
    tab.display();
    const pairingSetting = MockSetting.records.find(record => record.name.includes('配对码'))!;
    pairingSetting.textInputs[0]!.triggerChange('secret-test-code');
    await pairingSetting.buttons[0]!.triggerClick();

    expect(pairSpy).toHaveBeenCalledWith('secret-test-code');
    expect(pairingSetting.textInputs[0]!.value).toBe('');
    expect(MockNotice.messages.at(-1)).toBe('配对成功，已连接 T3 Code。');
    expect(saveDataSpy).not.toHaveBeenCalled();
  });

  it('adopts a remote pairing origin without creating a backend mode setting', async () => {
    const { plugin, saveDataSpy } = setupTab();
    await plugin.adoptPairedServer('https://host.tailnet.ts.net:8443');
    expect(plugin.settings.serverUrl).toBe('https://host.tailnet.ts.net:8443');
    expect('backendPreference' in plugin.settings).toBe(false);
    expect(saveDataSpy).toHaveBeenCalled();
  });

  it('accepts HTTPS remote service URLs and rejects insecure remote URLs', async () => {
    const { plugin, tab } = setupTab();
    tab.display();
    const urlSetting = MockSetting.records.find(record => record.name.includes('T3 服务地址'))!;
    const saveSetting = MockSetting.records.find(record => record.buttons.some(button => button.text === '保存设置'))!;

    urlSetting.textInputs[0]!.triggerChange('http://host.tailnet.ts.net:8443');
    await saveSetting.buttons[0]!.triggerClick();
    expect(plugin.settings.serverUrl).toBe('');
    expect(MockNotice.messages.at(-1)).toContain('HTTPS');

    urlSetting.textInputs[0]!.triggerChange('https://host.tailnet.ts.net:8443');
    await saveSetting.buttons[0]!.triggerClick();
    expect(plugin.settings.serverUrl).toBe('https://host.tailnet.ts.net:8443');
    expect(MockNotice.messages.at(-1)).toBe('T3-Codian 设置已保存。');
  });

  it('rejects insecure pairing URLs before invoking the plugin', async () => {
    const { plugin, tab } = setupTab();
    const pairSpy = vi.spyOn(plugin, 'pairWithCode').mockResolvedValue({ mode: 'rpc' });
    tab.display();
    const pairingSetting = MockSetting.records.find(record => record.name.includes('配对码'))!;
    pairingSetting.textInputs[0]!.triggerChange('http://host.tailnet.ts.net:8443/pair#token=PAIRCODE2345');
    await pairingSetting.buttons[0]!.triggerClick();
    expect(pairSpy).not.toHaveBeenCalled();
    expect(MockNotice.messages.at(-1)).toContain('HTTPS');
  });

  it('keeps the adopted remote origin in the form after a failed pairing so saving cannot revert it', async () => {
    const { plugin, tab } = setupTab();
    vi.spyOn(plugin, 'pairWithCode').mockImplementation(async () => {
      await plugin.adoptPairedServer('https://host.tailnet.ts.net:8443');
      throw new Error('配对码无效或已过期。');
    });
    tab.display();
    const urlSetting = MockSetting.records.find(record => record.name.includes('T3 服务地址'))!;
    const pairingSetting = MockSetting.records.find(record => record.name.includes('配对码'))!;
    const saveSetting = MockSetting.records.find(record => record.buttons.some(button => button.text === '保存设置'))!;
    pairingSetting.textInputs[0]!.triggerChange('https://host.tailnet.ts.net:8443/pair#token=one-time');
    await pairingSetting.buttons[0]!.triggerClick();
    expect(plugin.settings.serverUrl).toBe('https://host.tailnet.ts.net:8443');
    expect(urlSetting.textInputs[0]!.value).toBe('https://host.tailnet.ts.net:8443');
    expect(MockNotice.messages.at(-1)).toContain('配对码无效');

    await saveSetting.buttons[0]!.triggerClick();
    expect(plugin.settings.serverUrl).toBe('https://host.tailnet.ts.net:8443');
  });

  it('keeps unrelated unsaved settings edits when pairing succeeds', async () => {
    const { plugin, tab } = setupTab();
    vi.spyOn(plugin, 'pairWithCode').mockImplementation(async () => {
      await plugin.adoptPairedServer('https://host.tailnet.ts.net:8443');
      return { mode: 'rpc' };
    });
    tab.display();
    const modelSetting = MockSetting.records.find(record => record.name === '默认模型')!;
    const pairingSetting = MockSetting.records.find(record => record.name.includes('配对码'))!;
    modelSetting.textInputs[0]!.triggerChange('minimax-cn/MiniMax-M3.1-Flash');
    pairingSetting.textInputs[0]!.triggerChange('https://host.tailnet.ts.net:8443/pair#token=one-time');
    await pairingSetting.buttons[0]!.triggerClick();

    const modelFields = MockSetting.records.filter(record => record.name === '默认模型');
    expect(modelFields).toHaveLength(1);
    expect(modelFields[0]!.textInputs[0]!.value).toBe('minimax-cn/MiniMax-M3.1-Flash');
    expect(plugin.settings.serverUrl).toBe('https://host.tailnet.ts.net:8443');
    expect(MockNotice.messages.at(-1)).toBe('配对成功，已保存远程服务地址并连接 T3 Code。');
  });

  it('pairs a one-time code against the server address entered in the form', async () => {
    const { plugin, tab } = setupTab();
    let pairedOrigin = '';
    vi.spyOn(plugin, 'pairWithCode').mockImplementation(async () => {
      pairedOrigin = plugin.settings.serverUrl;
      return { mode: 'rpc' };
    });
    tab.display();
    const urlSetting = MockSetting.records.find(record => record.name.includes('T3 服务地址'))!;
    const pairingSetting = MockSetting.records.find(record => record.name.includes('配对码'))!;
    urlSetting.textInputs[0]!.triggerChange(' https://host.tailnet.ts.net:8443/ ');
    pairingSetting.textInputs[0]!.triggerChange('12charpaircode');
    await pairingSetting.buttons[0]!.triggerClick();

    expect(pairedOrigin).toBe('https://host.tailnet.ts.net:8443');
    expect(plugin.settings.serverUrl).toBe('https://host.tailnet.ts.net:8443');
    expect(urlSetting.textInputs[0]!.value).toBe('https://host.tailnet.ts.net:8443');
  });

  it('rejects an empty or malformed default provider and model with a clear notice', async () => {
    const { plugin, tab, saveDataSpy } = setupTab();
    tab.display();
    const providerSetting = MockSetting.records.find(record => record.name.includes('Provider'))!;
    const modelSetting = MockSetting.records.find(record => record.name === '默认模型')!;
    const saveSetting = MockSetting.records.find(record => record.buttons.some(button => button.text === '保存设置'))!;

    modelSetting.textInputs[0]!.triggerChange('   ');
    await saveSetting.buttons[0]!.triggerClick();
    expect(saveDataSpy).not.toHaveBeenCalled();
    expect(MockNotice.messages.at(-1)).toContain('默认模型');

    modelSetting.textInputs[0]!.triggerChange('bad model');
    await saveSetting.buttons[0]!.triggerClick();
    expect(saveDataSpy).not.toHaveBeenCalled();
    expect(MockNotice.messages.at(-1)).toContain('默认模型');

    providerSetting.textInputs[0]!.triggerChange('');
    modelSetting.textInputs[0]!.triggerChange('gpt-5.4');
    await saveSetting.buttons[0]!.triggerClick();
    expect(saveDataSpy).not.toHaveBeenCalled();
    expect(MockNotice.messages.at(-1)).toContain('Provider');
    expect(plugin.settings.model).toBe('gpt-6-astra');
  });

  it('rejects malformed local model preset lines with their line numbers', async () => {
    const { plugin, tab, saveDataSpy } = setupTab({
      modelPresets: 'codex | gpt-5.4\nbroken line\nclaude | sonnet | bad option',
    });
    tab.display();
    const saveSetting = MockSetting.records.find(record => record.buttons.some(button => button.text === '保存设置'))!;
    await saveSetting.buttons[0]!.triggerClick();
    expect(saveDataSpy).not.toHaveBeenCalled();
    expect(plugin.settings.modelPresets).toBe('codex | gpt-5.4\nbroken line\nclaude | sonnet | bad option');
    expect(MockNotice.messages.at(-1)).toContain('第 2、3 行');
  });

  it('saves provider-owned model identifiers that contain an at-sign', async () => {
    const { plugin, tab, saveDataSpy } = setupTab({
      modelPresets: 'codex | vendor/model@2026.12',
    });
    tab.display();
    const modelSetting = MockSetting.records.find(record => record.name === '默认模型')!;
    const saveSetting = MockSetting.records.find(record => record.buttons.some(button => button.text === '保存设置'))!;
    modelSetting.textInputs[0]!.triggerChange('vendor/model@2026.12');
    await saveSetting.buttons[0]!.triggerClick();

    expect(saveDataSpy).toHaveBeenCalledTimes(1);
    expect(plugin.settings.model).toBe('vendor/model@2026.12');
    expect(MockNotice.messages.at(-1)).toBe('T3-Codian 设置已保存。');
  });

  it('shows the normalized values that were actually saved in the form', async () => {
    const { plugin, tab } = setupTab();
    tab.display();
    const urlSetting = MockSetting.records.find(record => record.name.includes('T3 服务地址'))!;
    const cliSetting = MockSetting.records.find(record => record.name === 'T3 CLI 路径')!;
    const providerSetting = MockSetting.records.find(record => record.name.includes('Provider'))!;
    const modelSetting = MockSetting.records.find(record => record.name === '默认模型')!;
    const saveSetting = MockSetting.records.find(record => record.buttons.some(button => button.text === '保存设置'))!;
    urlSetting.textInputs[0]!.triggerChange('  https://host.tailnet.ts.net:8443/ ');
    cliSetting.textInputs[0]!.triggerChange('  /opt/t3  ');
    providerSetting.textInputs[0]!.triggerChange('  codex  ');
    modelSetting.textInputs[0]!.triggerChange('  gpt-5.4  ');
    await saveSetting.buttons[0]!.triggerClick();

    expect(plugin.settings).toMatchObject({
      serverUrl: 'https://host.tailnet.ts.net:8443',
      cliPath: '/opt/t3',
      provider: 'codex',
      model: 'gpt-5.4',
    });
    expect(urlSetting.textInputs[0]!.value).toBe('https://host.tailnet.ts.net:8443');
    expect(cliSetting.textInputs[0]!.value).toBe('/opt/t3');
    expect(providerSetting.textInputs[0]!.value).toBe('codex');
    expect(modelSetting.textInputs[0]!.value).toBe('gpt-5.4');
  });
});
