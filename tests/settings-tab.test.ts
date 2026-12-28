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
});
