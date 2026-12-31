import { div, span } from './dom';
import { Modal, Notice, setIcon } from 'obsidian';
import type { App } from 'obsidian';
import type { PreparedEditProposal } from '../editing/proposals';

export interface EditReviewCallbacks {
  apply: (proposal: PreparedEditProposal) => Promise<void>;
  reject: (proposal: PreparedEditProposal) => void;
  fail?: (proposal: PreparedEditProposal, error: unknown) => void;
  prepareAgain?: (proposal: PreparedEditProposal) => Promise<PreparedEditProposal>;
}

export interface EditReviewOptions {
  /** Returns a human-readable reason when writes must be blocked (for example, T3 Code is offline). */
  getBlockedReason?: () => string | undefined;
  /** Returns a human-readable reason when the review no longer belongs to the active tab/session. */
  getStaleReason?: () => string | undefined;
}

export class EditReviewModal extends Modal {
  private applied = new Set<string>();
  private rejected = new Set<string>();
  private writingPaths = new Set<string>();
  private readonly pathWriteEpoch = new Map<string, number>();
  private readonly reviewControls = new Set<HTMLButtonElement>();
  private readonly reviewStatuses = new Set<HTMLElement>();
  private blockedNotice?: HTMLElement;
  private staleNotice?: HTMLElement;
  private staleReason?: string;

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
    this.reviewControls.clear();
    this.reviewStatuses.clear();
    this.staleNotice = undefined;
    this.staleReason = undefined;
    contentEl.addClass('t3c-edit-review');
    contentEl.createEl('p', {
      cls: 't3c-edit-review-intro',
      text: '所有写入都需要逐项批准。文件在生成提案后发生变化时会中止，不会覆盖你的修改。',
    });
    const blocked = this.options.getBlockedReason?.();
    if (blocked) {
      this.blockedNotice = contentEl.createEl('p', { cls: 't3c-edit-review-blocked', text: blocked });
    }
    for (const proposal of this.proposals) this.renderProposal(contentEl, proposal);
    const footer = div(contentEl, 't3c-edit-review-footer');
    const close = footer.createEl('button', { text: '关闭', attr: { type: 'button' } });
    close.onclick = () => this.close();
  }

  onClose(): void {
    this.contentEl.empty();
    this.reviewControls.clear();
    this.reviewStatuses.clear();
    this.staleNotice = undefined;
    this.staleReason = undefined;
  }

  private renderProposal(parent: HTMLElement, proposal: PreparedEditProposal): void {
    const card = parent.createDiv({ cls: 't3c-edit-proposal', attr: { 'data-proposal-id': proposal.id } });
    const head = div(card, 't3c-edit-proposal-head');
    const title = div(head, 't3c-edit-proposal-title');
    setIcon(span(title, 't3c-edit-proposal-ico'), proposal.risk === 'high' ? 'shield-alert' : 'file-pen-line');
    title.createSpan({ text: `${proposal.kind} · ${proposal.path}` });
    const risk = span(head, `t3c-edit-risk is-${proposal.risk}`, `风险 ${proposal.risk}`);
    risk.title = proposal.reason;
    card.createEl('p', { cls: 't3c-edit-reason', text: proposal.reason });
    if (proposal.kind === 'update-properties') {
      const props = div(card, 't3c-edit-properties');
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
    const actions = div(card, 't3c-edit-proposal-actions');
    const status = span(actions, 't3c-edit-status', '等待审批');
    const accept = actions.createEl('button', { cls: 'mod-cta', text: '接受写入', attr: { type: 'button' } });
    const reject = actions.createEl('button', { text: '拒绝', attr: { type: 'button' } });
    this.reviewStatuses.add(status);
    this.reviewControls.add(accept);
    this.reviewControls.add(reject);
    let refresh: HTMLButtonElement | undefined;
    let currentProposal = proposal;
    let preparedAtEpoch = this.proposalWriteEpoch(proposal);
    const renderDiff = (): void => {
      diff.empty();
      accept.disabled = currentProposal.diff.length > 240;
      for (const row of currentProposal.diff.slice(0, 240)) {
        const line = div(diff, `t3c-edit-diff-row is-${row.type}`);
        span(line, 't3c-edit-diff-sign', row.type === 'add' ? '+' : row.type === 'remove' ? '−' : ' ');
        span(line, 't3c-edit-diff-text', row.text || ' ');
      }
      if (currentProposal.diff.length > 240) {
        const expand = diff.createEl('button', {
          cls: 't3c-edit-diff-more',
          text: `仅显示前 240 行，共 ${currentProposal.diff.length} 行差异。展开完整 Diff 后才能写入。`,
          attr: { type: 'button' },
        });
        this.reviewControls.add(expand);
        expand.onclick = () => {
          if (reject.disabled || this.markStale()) return;
          for (const row of currentProposal.diff.slice(240)) {
            const line = div(diff, `t3c-edit-diff-row is-${row.type}`);
            span(line, 't3c-edit-diff-sign', row.type === 'add' ? '+' : row.type === 'remove' ? '−' : ' ');
            span(line, 't3c-edit-diff-text', row.text || ' ');
          }
          expand.remove();
          accept.disabled = false;
        };
      }
    };
    renderDiff();
    const createRefreshButton = (): HTMLButtonElement | undefined => {
      const prepareAgain = this.callbacks.prepareAgain;
      if (!prepareAgain) return;
      if (refresh) return refresh;
      const button = actions.createEl('button', { text: '刷新差异', attr: { type: 'button' } });
      refresh = button;
      this.reviewControls.add(button);
      button.onclick = () => {
        if (button.disabled || this.markStale()) return;
        if (this.isWriting(currentProposal)) {
          status.setText('同一笔记正在写入，请稍后刷新差异。');
          return;
        }
        const readEpoch = this.proposalWriteEpoch(currentProposal);
        button.disabled = true;
        accept.disabled = true;
        reject.disabled = true;
        status.setText('重新读取中…');
        void (async () => {
          try {
            const fresh = await prepareAgain(currentProposal);
            if (this.markStale()) return;
            if (this.isWriting(fresh) || this.proposalWriteEpoch(fresh) !== readEpoch) {
              throw new Error('读取期间笔记已更新，请重新刷新差异。');
            }
            currentProposal = fresh;
            preparedAtEpoch = readEpoch;
            renderDiff();
            status.removeClass('is-failed');
            status.setText('等待审批');
          } catch (error) {
            if (this.markStale()) return;
            status.setText(error instanceof Error ? error.message : '刷新差异失败');
            status.addClass('is-failed');
          }
          reject.disabled = false;
          button.disabled = false;
        })();
      };
      return refresh;
    };
    accept.onclick = () => {
      void this.apply(card, status, accept, reject, currentProposal, preparedAtEpoch, refresh, createRefreshButton);
    };
    reject.onclick = () => {
      if (reject.disabled || this.applied.has(currentProposal.id) || this.rejected.has(currentProposal.id)) return;
      if (this.markStale()) return;
      this.rejected.add(currentProposal.id);
      if (refresh) refresh.disabled = true;
      status.removeClass('is-failed');
      status.setText('已拒绝');
      status.addClass('is-rejected');
      this.callbacks.reject(currentProposal);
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
    preparedAtEpoch: number,
    refresh?: HTMLButtonElement,
    showRefresh?: () => HTMLButtonElement | undefined,
  ): Promise<void> {
    if (accept.disabled || this.applied.has(proposal.id) || this.rejected.has(proposal.id)) return;
    if (this.markStale()) return;
    if (this.isWriting(proposal) || this.proposalWriteEpoch(proposal) > preparedAtEpoch) {
      status.setText('同一笔记的另一项提案刚已写入，请刷新差异。');
      status.addClass('is-failed');
      const retryButton = refresh ?? showRefresh?.();
      accept.disabled = Boolean(retryButton);
      reject.disabled = false;
      return;
    }
    accept.disabled = true;
    reject.disabled = true;
    if (refresh) refresh.disabled = true;
    this.writingPaths.add(proposal.path);
    if (proposal.linkFrom) this.writingPaths.add(proposal.linkFrom);
    status.setText('写入中…');
    status.removeClass('is-failed');
    try {
      const blocked = this.options.getBlockedReason?.();
      if (blocked) throw new Error(blocked);
      this.blockedNotice?.remove();
      this.blockedNotice = undefined;
      await this.callbacks.apply(proposal);
      this.applied.add(proposal.id);
      this.markProposalWritten(proposal);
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
      if (this.markStale()) return;
      this.callbacks.fail?.(proposal, error);
      const retryButton = refresh ?? showRefresh?.();
      if (retryButton) retryButton.disabled = false;
      accept.disabled = Boolean(retryButton);
      reject.disabled = false;
      status.setText(error instanceof Error ? error.message : '写入失败');
      status.addClass('is-failed');
      new Notice(error instanceof Error ? error.message : '编辑写入失败。');
    } finally {
      this.writingPaths.delete(proposal.path);
      if (proposal.linkFrom) this.writingPaths.delete(proposal.linkFrom);
    }
  }

  private isWriting(proposal: PreparedEditProposal): boolean {
    return this.writingPaths.has(proposal.path) || Boolean(proposal.linkFrom && this.writingPaths.has(proposal.linkFrom));
  }

  private proposalWriteEpoch(proposal: PreparedEditProposal): number {
    return Math.max(this.pathWriteEpoch.get(proposal.path) ?? 0, proposal.linkFrom
      ? this.pathWriteEpoch.get(proposal.linkFrom) ?? 0
      : 0);
  }

  private markProposalWritten(proposal: PreparedEditProposal): void {
    for (const path of [proposal.path, proposal.linkFrom]) {
      if (!path) continue;
      this.pathWriteEpoch.set(path, this.applied.size);
    }
  }

  private markStale(): boolean {
    const reason = this.staleReason ?? this.options.getStaleReason?.();
    if (!reason) return false;
    this.staleReason = reason;
    if (!this.staleNotice) {
      this.staleNotice = this.contentEl.createEl('p', {
        cls: 't3c-edit-review-stale',
        text: reason,
      });
    } else {
      this.staleNotice.setText(reason);
    }
    for (const status of this.reviewStatuses) {
      if (status.classList.contains('is-applied') || status.classList.contains('is-rejected')) continue;
      status.setText(reason);
      status.addClass('is-failed');
    }
    for (const control of this.reviewControls) control.disabled = true;
    return true;
  }
}
