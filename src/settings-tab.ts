import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
import type ObsidianT3CodePlugin from './main';
import { modelSettingsError } from './settings';
import { redactSensitiveText } from './t3/auth';
import { isLoopbackOrigin, parsePairingInput, validateServerOrigin } from './t3/remote';

type TextInput = { setValue(value: string): unknown };

export class SettingsTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: ObsidianT3CodePlugin) { super(app, plugin); }

  display(): void {
    this.containerEl.empty();
    let {
      cliPath,
      provider,
      model,
      modelPresets,
      serverUrl,
    } = this.plugin.settings;
    let pairingCode = '';
    let cliPathInput: TextInput | undefined;
    let providerInput: TextInput | undefined;
    let modelInput: TextInput | undefined;
    let serverUrlInput: TextInput | undefined;
    const setServerUrl = (value: string) => {
      serverUrl = value;
      serverUrlInput?.setValue(value);
    };
    const loadSavedFormValues = () => {
      const saved = this.plugin.settings;
      cliPath = saved.cliPath;
      provider = saved.provider;
      model = saved.model;
      modelPresets = saved.modelPresets;
      serverUrl = saved.serverUrl;
      cliPathInput?.setValue(cliPath);
      providerInput?.setValue(provider);
      modelInput?.setValue(model);
      serverUrlInput?.setValue(serverUrl);
    };

    new Setting(this.containerEl)
      .setName('连接方式')
      .setDesc('T3-Codian 只通过 WebSocket RPC 连接已经运行的 T3 Code。CLI 仅用于本机服务发现和短期鉴权。');
    new Setting(this.containerEl)
      .setName('T3 服务地址（可选）')
      .setDesc('留空时自动读取本地 T3 Code 运行时；本机回环可填 http://127.0.0.1:3773；远程主机必须使用 https://（如 Tailscale Serve 地址），并在下方用配对 URL 或一次性配对码授权。')
      .addText(text => {
        serverUrlInput = text;
        text.setPlaceholder('http://127.0.0.1:3773 或 https://<host>:8443').setValue(serverUrl).onChange(value => { serverUrl = value; });
      });
    new Setting(this.containerEl)
      .setName('T3 CLI 路径')
      .addText(text => {
        cliPathInput = text;
        text.setValue(cliPath).onChange(value => { cliPath = value; });
      });
    new Setting(this.containerEl)
      .setName('默认 Provider 实例 ID')
      .addText(text => {
        providerInput = text;
        text.setValue(provider).onChange(value => { provider = value; });
      });
    new Setting(this.containerEl)
      .setName('默认模型')
      .addText(text => {
        modelInput = text;
        text.setValue(model).onChange(value => { model = value; });
      });
    new Setting(this.containerEl)
      .setName('本地模型预设')
      .setDesc('连接前用于显示默认模型的可选预设，每行填写 Provider 实例 ID | 模型 | 可选参数。')
      .addTextArea(text => text.setValue(modelPresets).onChange(value => { modelPresets = value; }));
    new Setting(this.containerEl).addButton(button => button.setButtonText('保存设置').onClick(async () => {
      try {
        const normalizedServerUrl = serverUrl.trim() ? validateServerOrigin(serverUrl) : '';
        const nextCliPath = cliPath.trim();
        const nextProvider = provider.trim();
        const nextModel = model.trim();
        const modelError = modelSettingsError(nextProvider, nextModel, modelPresets);
        if (modelError) {
          new Notice(modelError);
          return;
        }
        await this.plugin.updateSettings({
          cliPath: nextCliPath,
          provider: nextProvider,
          model: nextModel,
          modelPresets,
          serverUrl: normalizedServerUrl,
        });
        loadSavedFormValues();
        new Notice('T3-Codian 设置已保存。');
      } catch (error) {
        const msg = redactSensitiveText(error instanceof Error ? error.message : '无法保存设置。');
        new Notice(msg);
      }
    }));

    let pairingInput: { setValue(v: string): unknown } | undefined;
    new Setting(this.containerEl)
      .setName('手动一次性配对码（仅内存有效）')
      .setDesc('支持 12 位一次性配对码、t3 pair 生成的配对 URL 或 t3code://pair 链接。远程配对成功后保存 HTTPS 服务地址，凭据仅存内存，不会写入配置或 Vault。')
      .addText(text => {
        pairingInput = text;
        text.inputEl.type = 'password';
        text.setPlaceholder('粘贴配对码或配对 URL').onChange(value => { pairingCode = value; });
      })
      .addButton(button => button.setButtonText('配对连接').onClick(async () => {
        const rawInput = pairingCode.trim();
        pairingCode = '';
        pairingInput?.setValue('');
        if (!rawInput) {
          new Notice('请先输入一次性配对码。');
          return;
        }
        let parsed: ReturnType<typeof parsePairingInput>;
        let remotePairing: boolean;
        try {
          parsed = parsePairingInput(rawInput);
          remotePairing = Boolean(parsed.origin && !isLoopbackOrigin(parsed.origin));
        } catch (error) {
          new Notice(redactSensitiveText(error instanceof Error ? error.message : '配对码或配对 URL 无效。'));
          return;
        }
        button.setDisabled(true);
        try {
          if (parsed.origin) {
            // Adopt the parsed origin in the form before pairing so a concurrent
            // save cannot write back a stale address and a failed attempt stays visible.
            setServerUrl(parsed.origin);
          } else {
            const typedServerUrl = serverUrl.trim();
            if (typedServerUrl && typedServerUrl !== this.plugin.settings.serverUrl) {
              const normalized = validateServerOrigin(typedServerUrl);
              await this.plugin.adoptPairedServer(normalized);
              setServerUrl(normalized);
            }
          }
          const result = await this.plugin.pairWithCode(rawInput);
          if (result.mode === 'rpc') {
            // Keep unsaved edits in other fields; only the server origin is
            // owned by the pairing attempt.
            setServerUrl(this.plugin.settings.serverUrl);
            new Notice(remotePairing ? '配对成功，已保存远程服务地址并连接 T3 Code。' : '配对成功，已连接 T3 Code。');
            return;
          }
        } catch (error) {
          const msg = redactSensitiveText(error instanceof Error ? error.message : '配对失败。');
          new Notice(msg);
        } finally {
          button.setDisabled(false);
        }
      }));
  }
}
