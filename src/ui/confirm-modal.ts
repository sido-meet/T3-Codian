import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';

export interface ConfirmModalOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
}

export function confirmWithModal(app: App, options: ConfirmModalOptions): Promise<boolean> {
  return new Promise(resolve => {
    try {
      new ConfirmModal(app, options, resolve).open();
    } catch (error) {
      resolve(false);
      throw error;
    }
  });
}

class ConfirmModal extends Modal {
  private settled = false;

  constructor(
    app: App,
    private readonly options: ConfirmModalOptions,
    private readonly resolveResult: (value: boolean) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText(this.options.title);
    this.contentEl.empty();
    this.contentEl.createEl('p', { cls: 't3c-confirm-text', text: this.options.message });
    new Setting(this.contentEl)
      .addButton(button => button
        .setButtonText(this.options.cancelText ?? '取消')
        .onClick(() => this.finish(false)))
      .addButton(button => button
        .setCta()
        .setButtonText(this.options.confirmText ?? '继续')
        .onClick(() => this.finish(true)));
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.settled) {
      this.settled = true;
      this.resolveResult(false);
    }
  }

  private finish(value: boolean): void {
    if (this.settled) return;
    this.settled = true;
    this.resolveResult(value);
    this.close();
  }
}
