import { div, span } from './dom';
import { Modal } from 'obsidian';
import type { App } from 'obsidian';
import type { EditAuditEntry } from '../main';

export class EditAuditModal extends Modal {
  constructor(app: App, private readonly entries: EditAuditEntry[]) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText('T3-Codian 编辑审计');
    this.contentEl.empty();
    this.contentEl.addClass('t3c-edit-audit');
    if (this.entries.length === 0) {
      this.contentEl.createEl('p', { text: '还没有编辑提案记录。' });
      return;
    }
    this.contentEl.createEl('p', {
      cls: 't3c-cap-muted',
      text: '仅记录提案 ID、路径、操作、时间、结果与可撤销标记；不保存正文或密钥。',
    });
    for (const entry of this.entries) {
      const row = div(this.contentEl, 't3c-edit-audit-row');
      span(row, 't3c-edit-audit-result', entry.result);
      span(row, 't3c-edit-audit-path', `${entry.kind} · ${entry.path}`);
      span(row, 't3c-cap-muted', `${entry.approvedAt} · ${entry.proposalId}${entry.undoable ? ' · 可撤销' : ''}`);
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
