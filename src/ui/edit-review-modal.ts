import { Modal, Notice, setIcon } from 'obsidian';
import type { App } from 'obsidian';
import type { PreparedEditProposal } from '../editing/proposals';

export interface EditReviewCallbacks {
  apply: (proposal: PreparedEditProposal) => Promise<void>;
  reject: (proposal: PreparedEditProposal) => void;
  fail?: (proposal: PreparedEditProposal, error: unknown) => void;
}

export interface EditReviewOptions {
  /** Returns a human-readable reason when writes must be blocked (for example, T3 Code is offline). */
  getBlockedReason?: () => string | undefined;
}

export class EditReviewModal extends Modal {
  private applied = new Set<string>();
  private rejected = new Set<string>();

  constructor(
    app: App,
    private readonly proposals: PreparedEditProposal[],
    private readonly callbacks: EditReviewCallbacks,
    private readonly options: EditReviewOptions = {},
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, titleEl } = this;
    titleEl.setText(`审阅 Agent 编辑提案（${this.proposals.length}）`);
    contentEl.empty();
    contentEl.addClass('t3c-edit-review');
    contentEl.createEl('p', {
      cls: 't3c-edit-review-intro',
      text: '所有写入都需要逐项批准。文件在生成提案后发生变化时会中止，不会覆盖你的修改。',
    });
    const blocked = this.options.getBlockedReason?.();
    if (blocked) {
      contentEl.createEl('p', { cls: 't3c-edit-review-blocked', text: blocked });
    }
    for (const proposal of this.proposals) this.renderProposal(contentEl, proposal);
    const footer = contentEl.createDiv({ cls: 't3c-edit-review-footer' });
    const close = footer.createEl('button', { text: '关闭', attr: { type: 'button' } });
    close.onclick = () => this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private renderProposal(parent: HTMLElement, proposal: PreparedEditProposal): void {
    const card = parent.createDiv({ cls: 't3c-edit-proposal', attr: { 'data-proposal-id': proposal.id } });
    const head = card.createDiv({ cls: 't3c-edit-proposal-head' });
    const title = head.createDiv({ cls: 't3c-edit-proposal-title' });
    setIcon(title.createSpan({ cls: 't3c-edit-proposal-ico' }), proposal.risk === 'high' ? 'shield-alert' : 'file-pen-line');
    title.createSpan({ text: `${proposal.kind} · ${proposal.path}` });
    const risk = head.createSpan({ cls: `t3c-edit-risk is-${proposal.risk}`, text: `风险 ${proposal.risk}` });
    risk.title = proposal.reason;
    card.createEl('p', { cls: 't3c-edit-reason', text: proposal.reason });
    if (proposal.kind === 'update-properties') {
      const props = card.createDiv({ cls: 't3c-edit-properties' });
      for (const [key, value] of Object.entries(proposal.properties ?? {})) {
        props.createEl('code', { text: `${key}: ${JSON.stringify(value)}` });
      }
    }
    if (proposal.kind === 'create-note' && proposal.linkFrom) {
      card.createEl('p', {
        cls: 't3c-edit-reason',
        text: `创建后会在「${proposal.linkFrom}」末尾追加 [[${proposal.path.replace(/\.md$/i, '')}]]。`,
      });
    }
    const diff = card.createDiv({ cls: 't3c-edit-diff', attr: { role: 'group', 'aria-label': '编辑差异' } });
    const acceptButtonRef: { current?: HTMLButtonElement } = {};
    for (const row of proposal.diff.slice(0, 240)) {
      const line = diff.createDiv({ cls: `t3c-edit-diff-row is-${row.type}` });
      line.createSpan({ cls: 't3c-edit-diff-sign', text: row.type === 'add' ? '+' : row.type === 'remove' ? '−' : ' ' });
      line.createSpan({ cls: 't3c-edit-diff-text', text: row.text || ' ' });
    }
    if (proposal.diff.length > 240) {
      const expand = diff.createEl('button', {
        cls: 't3c-edit-diff-more',
        text: `仅显示前 240 行，共 ${proposal.diff.length} 行差异。展开完整 Diff 后才能写入。`,
        attr: { type: 'button' },
      });
      expand.onclick = () => {
        for (const row of proposal.diff.slice(240)) {
          const line = diff.createDiv({ cls: `t3c-edit-diff-row is-${row.type}` });
          line.createSpan({ cls: 't3c-edit-diff-sign', text: row.type === 'add' ? '+' : row.type === 'remove' ? '−' : ' ' });
          line.createSpan({ cls: 't3c-edit-diff-text', text: row.text || ' ' });
        }
        expand.remove();
        if (
          acceptButtonRef.current
          && !this.applied.has(proposal.id)
          && !this.rejected.has(proposal.id)
          && !this.options.getBlockedReason?.()
        ) {
          acceptButtonRef.current.disabled = false;
        }
      };
    }
    const actions = card.createDiv({ cls: 't3c-edit-proposal-actions' });
    const status = actions.createSpan({ cls: 't3c-edit-status', text: '等待审批' });
    const accept = actions.createEl('button', { cls: 'mod-cta', text: '接受写入', attr: { type: 'button' } });
    acceptButtonRef.current = accept;
    if (proposal.diff.length > 240) accept.disabled = true;
    const reject = actions.createEl('button', { text: '拒绝', attr: { type: 'button' } });
    accept.onclick = () => {
      void this.apply(card, status, accept, reject, proposal);
    };
    reject.onclick = () => {
      if (this.applied.has(proposal.id) || this.rejected.has(proposal.id)) return;
      this.rejected.add(proposal.id);
      status.setText('已拒绝');
      status.addClass('is-rejected');
      this.callbacks.reject(proposal);
      accept.disabled = true;
      reject.disabled = true;
    };
  }

  private async apply(
    card: HTMLElement,
    status: HTMLElement,
    accept: HTMLButtonElement,
    reject: HTMLButtonElement,
    proposal: PreparedEditProposal,
  ): Promise<void> {
    if (this.applied.has(proposal.id) || this.rejected.has(proposal.id)) return;
    accept.disabled = true;
    reject.disabled = true;
    status.setText('写入中…');
    try {
      const blocked = this.options.getBlockedReason?.();
      if (blocked) throw new Error(blocked);
      await this.callbacks.apply(proposal);
      this.applied.add(proposal.id);
      card.addClass('is-applied');
      const followUp = proposal.kind === 'replace-selection'
        ? '可在编辑器中 Ctrl+Z 撤销选区替换'
        : proposal.kind === 'create-note'
          ? '可在文件列表中删除新笔记'
          : '写入已完成，请检查 Diff 与文件版本历史';
      status.setText(`已写入 · ${followUp}`);
      status.addClass('is-applied');
      new Notice(`已应用编辑：${proposal.path}`);
    } catch (error) {
      this.callbacks.fail?.(proposal, error);
      accept.disabled = false;
      reject.disabled = false;
      status.setText(error instanceof Error ? error.message : '写入失败');
      status.addClass('is-failed');
      new Notice(error instanceof Error ? error.message : '编辑写入失败。');
    }
  }
}
