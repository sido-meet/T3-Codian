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

describe('SettingsTab pairing feedback (#19)', () => {
  beforeEach(() => {
    MockSetting.records = [];
    MockNotice.messages = [];
  });

  it('refuses misleading RPC-connected notice in CLI-only mode and clears pairing input without persisting secrets', async () => {
    const { plugin, tab, saveDataSpy } = setupTab({ backendPreference: 'cli' });
    const pairSpy = vi.spyOn(plugin, 'pairWithCode').mockResolvedValue(undefined as never);

    tab.display();
    const pairingSetting = MockSetting.records.find(r => r.name.includes('配对码'));
    expect(pairingSetting).toBeDefined();
    expect(pairingSetting!.desc).toContain('仅使用 CLI 模式');

    const input = pairingSetting!.textInputs[0]!;
    const button = pairingSetting!.buttons[0]!;
    input.triggerChange('secret-test-code');
    await button.triggerClick();

    expect(pairSpy).not.toHaveBeenCalled();
    expect(input.value).toBe('');
    expect(MockNotice.messages.some(m => m.includes('已切换至 RPC'))).toBe(false);
    expect(MockNotice.messages.some(m => m.includes('仅使用 CLI 模式'))).toBe(true);
    expect(saveDataSpy).not.toHaveBeenCalled();
  });

  it('defaults the Vault non-approval opt-in to off and persists an explicit opt-in', async () => {
    const { plugin, tab, saveDataSpy } = setupTab();
    tab.display();
    const safetySetting = MockSetting.records.find(record => record.name.includes('非「需要审批」'))!;
    expect(safetySetting).toBeDefined();
    expect(safetySetting.desc).toContain('默认关闭');
    expect(safetySetting.toggles[0]!.value).toBe(false);

    safetySetting.toggles[0]!.triggerChange(true);
    const saveSetting = MockSetting.records.find(record => record.buttons.some(button => button.text === '保存设置'))!;
    await saveSetting.buttons[0]!.triggerClick();
    expect(plugin.settings.allowVaultNonApproval).toBe(true);
    expect(saveDataSpy).toHaveBeenCalled();
    expect(MockNotice.messages.at(-1)).toBe('T3-Codian 设置已保存。');
  });

  it('reports RPC connected vs CLI fallback honestly in auto mode without persisting pairing codes', async () => {
    const { plugin, tab, saveDataSpy } = setupTab({ backendPreference: 'auto' });
    const pairSpy = vi.spyOn(plugin, 'pairWithCode');

    // Case 1: auto mode, pairing succeeds and RPC connects
    pairSpy.mockResolvedValueOnce({ mode: 'rpc' } as never);
    tab.display();
    let pairingSetting = MockSetting.records.find(r => r.name.includes('配对码'))!;
    pairingSetting.textInputs[0]!.triggerChange('code-rpc-ok');
    await pairingSetting.buttons[0]!.triggerClick();

    expect(pairSpy).toHaveBeenCalledWith('code-rpc-ok');
    expect(pairingSetting.textInputs[0]!.value).toBe('');
    expect(MockNotice.messages.at(-1)).toBe('配对成功，已切换至 RPC 实时模式。');
    expect(saveDataSpy).not.toHaveBeenCalled();

    // Case 2: auto mode, token exchange succeeds but RPC unavailable -> CLI fallback notice
    pairSpy.mockResolvedValueOnce({ mode: 'cli', fallbackReason: 'WebSocket 不可达' } as never);
    pairingSetting = MockSetting.records.find(r => r.name.includes('配对码'))!;
    pairingSetting.textInputs[0]!.triggerChange('code-cli-fallback');
    await pairingSetting.buttons[0]!.triggerClick();

    expect(pairingSetting.textInputs[0]!.value).toBe('');
    expect(MockNotice.messages.at(-1)).not.toContain('已切换至 RPC');
    expect(MockNotice.messages.at(-1)).toContain('CLI 降级模式');
    expect(MockNotice.messages.at(-1)).toContain('WebSocket 不可达');
    expect(saveDataSpy).not.toHaveBeenCalled();
  });

  it('adopts paired remote origins and requires RPC mode for remote https server URLs', async () => {
    const { plugin, saveDataSpy } = setupTab({ backendPreference: 'cli', serverUrl: '' });
    await plugin.adoptPairedServer('https://host.tailnet.ts.net:8443');
    expect(plugin.settings.serverUrl).toBe('https://host.tailnet.ts.net:8443');
    expect(plugin.settings.backendPreference).toBe('auto');
    expect(saveDataSpy).toHaveBeenCalled();

    const auto = setupTab({ backendPreference: 'auto' });
    auto.tab.display();
    const urlSetting = MockSetting.records.find(r => r.name.includes('T3 服务地址'))!;
    const saveSetting = MockSetting.records.find(r => r.buttons.some(b => b.text === '保存设置'))!;
    urlSetting.textInputs[0]!.triggerChange('http://host.tailnet.ts.net:8443');
    await saveSetting.buttons[0]!.triggerClick();
    expect(auto.plugin.settings.serverUrl).toBe('');
    expect(MockNotice.messages.at(-1)).toContain('HTTPS');

    urlSetting.textInputs[0]!.triggerChange('https://host.tailnet.ts.net:8443');
    await saveSetting.buttons[0]!.triggerClick();
    expect(auto.plugin.settings.serverUrl).toBe('https://host.tailnet.ts.net:8443');
    expect(MockNotice.messages.at(-1)).toBe('T3-Codian 设置已保存。');

    const cli = setupTab({ backendPreference: 'cli' });
    cli.tab.display();
    const cliUrl = MockSetting.records.find(r => r.name.includes('T3 服务地址'))!;
    const cliSave = MockSetting.records.find(r => r.buttons.some(b => b.text === '保存设置'))!;
    cliUrl.textInputs[0]!.triggerChange('https://host.tailnet.ts.net:8443');
    await cliSave.buttons[0]!.triggerClick();
    expect(cli.plugin.settings.serverUrl).toBe('');
    expect(MockNotice.messages.at(-1)).toContain('必须使用 RPC 模式');
  });

  it('accepts remote pairing URLs in CLI-only mode and rejects insecure ones before calling the plugin', async () => {
    const { plugin, tab } = setupTab({ backendPreference: 'cli' });
    const pairSpy = vi.spyOn(plugin, 'pairWithCode').mockImplementation(async () => {
      await plugin.adoptPairedServer('https://host.tailnet.ts.net:8443');
      return { mode: 'rpc' } as never;
    });
    tab.display();
    let pairingSetting = MockSetting.records.find(r => r.name.includes('配对码'))!;
    pairingSetting.textInputs[0]!.triggerChange('https://host.tailnet.ts.net:8443/pair#token=PAIRCODE2345');
    await pairingSetting.buttons[0]!.triggerClick();
    expect(pairSpy).toHaveBeenCalledWith('https://host.tailnet.ts.net:8443/pair#token=PAIRCODE2345');
    expect(MockNotice.messages.at(-1)).toContain('已保存远程服务地址并切换至 RPC');

    // The form reloads after pairing so a later save keeps the adopted origin instead of stale fields.
    expect(plugin.settings.serverUrl).toBe('https://host.tailnet.ts.net:8443');
    expect(plugin.settings.backendPreference).toBe('auto');
    const refreshedUrl = MockSetting.records.filter(r => r.name.includes('T3 服务地址')).at(-1)!;
    expect(refreshedUrl.textInputs[0]!.value).toBe('https://host.tailnet.ts.net:8443');

    pairSpy.mockClear();
    pairingSetting = MockSetting.records.filter(r => r.name.includes('配对码')).at(-1)!;
    pairingSetting.textInputs[0]!.triggerChange('http://host.tailnet.ts.net:8443/pair#token=PAIRCODE2345');
    await pairingSetting.buttons[0]!.triggerClick();
    expect(pairSpy).not.toHaveBeenCalled();
    expect(MockNotice.messages.at(-1)).toContain('HTTPS');
  });
});
