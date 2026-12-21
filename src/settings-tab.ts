import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
import type ObsidianT3CodePlugin from './main';
import { redactSensitiveText } from './t3/auth';
import { isLoopbackOrigin, parsePairingInput, validateServerOrigin } from './t3/remote';

export class SettingsTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: ObsidianT3CodePlugin) { super(app, plugin); }

  display(): void {
    this.containerEl.empty();
    let {
      cliPath,
      projectPath,
      projectId,
      provider,
      model,
      modelPresets,
      serverUrl,
      backendPreference,
      allowVaultNonApproval,
    } = this.plugin.settings;
    let pairingCode = '';

    new Setting(this.containerEl)
      .setName('后端连接模式')
      .setDesc('默认优先通过 WebSocket RPC 连接本地 T3 Code Server；无服务或协议不兼容时自动降级为 CLI。')
      .addDropdown(dropdown => dropdown
        .addOption('auto', 'RPC 优先 + CLI 降级（推荐）')
        .addOption('cli', '仅使用 CLI 模式')
        .setValue(backendPreference)
        .onChange(value => {
          backendPreference = value === 'cli' ? 'cli' : 'auto';
        }));
    new Setting(this.containerEl)
      .setName('T3 服务地址（可选）')
      .setDesc('留空时自动读取本地 T3 Code 运行时；本机回环可填 http://127.0.0.1:3773；远程主机必须使用 https://（如 Tailscale Serve 地址），并在下方用配对 URL 或一次性配对码授权。')
      .addText(text => text.setPlaceholder('http://127.0.0.1:3773 或 https://<host>:8443').setValue(serverUrl).onChange(value => { serverUrl = value; }));
    new Setting(this.containerEl)
      .setName('T3 CLI 路径')
      .addText(text => text.setValue(cliPath).onChange(value => { cliPath = value; }));
    new Setting(this.containerEl)
      .setName('T3 项目目录')
      .setDesc('留空时使用当前知识库目录。请在 T3 Code 中注册该目录，并将项目默认运行权限设为「需要审批」。远程模式请另行填写「T3 项目 ID」（此目录仅用于本地上下文与编辑审阅）。')
      .addText(text => text.setValue(projectPath).onChange(value => { projectPath = value; }));
    new Setting(this.containerEl)
      .setName('T3 项目 ID')
      .setDesc('RPC 模式下留空将按目录自动匹配（远程 T3 Code 必须填写）；CLI 降级模式需填写项目 ID。')
      .addText(text => text.setValue(projectId).onChange(value => { projectId = value; }));
    new Setting(this.containerEl)
      .setName('允许在知识库目录使用非「需要审批」权限（高风险）')
      .setDesc('默认关闭：当 T3 项目目录与当前知识库重叠时，仅允许「需要审批」。开启后可自行选择自动接受编辑 / 自动 / 完全访问，Agent 可能未经逐项确认直接修改笔记。建议仅为独立代码目录或你信任的仓库开启。')
      .addToggle(toggle => toggle.setValue(allowVaultNonApproval).onChange(value => { allowVaultNonApproval = value; }));
    new Setting(this.containerEl)
      .setName('默认 Provider 实例 ID')
      .addText(text => text.setValue(provider).onChange(value => { provider = value; }));
    new Setting(this.containerEl)
      .setName('默认模型')
      .addText(text => text.setValue(model).onChange(value => { model = value; }));
    new Setting(this.containerEl)
      .setName('CLI 降级模型预设')
      .setDesc('仅在 CLI 降级模式下使用，每行填写 Provider 实例 ID | 模型 | 可选 CLI 参数，例如 codex | gpt-6-astra | reasoningEffort=high。')
      .addTextArea(text => text.setValue(modelPresets).onChange(value => { modelPresets = value; }));
    new Setting(this.containerEl).addButton(button => button.setButtonText('保存设置').onClick(async () => {
      try {
        const normalizedServerUrl = serverUrl.trim() ? validateServerOrigin(serverUrl) : '';
        if (normalizedServerUrl && !isLoopbackOrigin(normalizedServerUrl) && backendPreference === 'cli') {
          throw new Error('远程 T3 Code 地址必须使用 RPC 模式，请将「后端连接模式」设为「RPC 优先 + CLI 降级」。');
        }
        serverUrl = normalizedServerUrl;
        await this.plugin.updateSettings({
          cliPath: cliPath.trim(),
          projectPath: projectPath.trim(),
          projectId: projectId.trim(),
          provider,
          model,
          modelPresets,
          serverUrl,
          backendPreference,
          allowVaultNonApproval,
        });
        new Notice('T3-Codian 设置已保存。');
      } catch (error) {
        const msg = redactSensitiveText(error instanceof Error ? error.message : '无法保存设置。');
        new Notice(msg);
      }
    }));

    let pairingInput: { setValue(v: string): unknown } | undefined;
    new Setting(this.containerEl)
      .setName('手动一次性配对码（仅内存有效）')
      .setDesc('支持 12 位一次性配对码、t3 pair 生成的配对 URL 或 t3code://pair 链接（远程配对成功后保存 HTTPS 服务地址并切换到 RPC 模式）；凭据仅存内存，不会写入配置或 Vault。仅使用 CLI 模式下普通配对码无法切换 RPC（远程配对 URL 除外）。')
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
        let remotePairing: boolean;
        try {
          const parsed = parsePairingInput(rawInput);
          remotePairing = Boolean(parsed.origin && !isLoopbackOrigin(parsed.origin));
        } catch (error) {
          new Notice(redactSensitiveText(error instanceof Error ? error.message : '配对码或配对 URL 无效。'));
          return;
        }
        if ((backendPreference === 'cli' || this.plugin.settings.backendPreference === 'cli') && !remotePairing) {
          new Notice('当前为「仅使用 CLI 模式」，无法通过配对切换至 RPC 实时模式；请先切换为「RPC 优先 + CLI 降级」并保存后再配对。');
          return;
        }
        button.setDisabled(true);
        try {
          const result = await this.plugin.pairWithCode(rawInput);
          if (result.mode === 'rpc') {
            new Notice(remotePairing ? '配对成功，已保存远程服务地址并切换至 RPC 实时模式。' : '配对成功，已切换至 RPC 实时模式。');
            // Reload the form so locally captured serverUrl/backendPreference do not
            // overwrite the origin adopted during pairing when the user saves later.
            this.display();
            return;
          } else {
            const detail = result.fallbackReason ? `（${result.fallbackReason}）` : '';
            new Notice(`配对凭据已存入内存，但当前仍处于 CLI 降级模式${detail}。`);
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
