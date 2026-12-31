import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { PreparedEditProposal } from '../src/editing/proposals';
import { EditReviewModal, type EditReviewCallbacks, type EditReviewOptions } from '../src/ui/edit-review-modal';

interface CreateOptions {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string>;
}

class FakeElement {
  readonly children: FakeElement[] = [];
  readonly classes = new Set<string>();
  private readonly attributes = new Map<string, string>();
  parent: FakeElement | null = null;
  text = '';
  title = '';
  disabled = false;
  removed = false;
  onclick: (() => void) | null = null;

  get classList(): DOMTokenList {
    return {
      contains: (cls: string) => this.classes.has(cls),
    } as unknown as DOMTokenList;
  }

  constructor(readonly tagName: string) {}

  empty(): void {
    for (const child of this.children) child.parent = null;
    this.children.length = 0;
  }

  addClass(cls: string): void {
    for (const part of cls.split(/\s+/).filter(Boolean)) this.classes.add(part);
  }

  removeClass(cls: string): void {
    this.classes.delete(cls);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  setText(text: string): void {
    this.text = text;
  }

  remove(): void {
    this.removed = true;
    const index = this.parent?.children.indexOf(this) ?? -1;
    if (index >= 0) this.parent!.children.splice(index, 1);
  }

  createEl(tag: string, options?: CreateOptions | string): FakeElement {
    const child = new FakeElement(tag);
    if (typeof options === 'string') {
      child.text = options;
    } else if (options) {
      if (options.text !== undefined) child.text = options.text;
      if (options.cls) {
        for (const cls of Array.isArray(options.cls) ? options.cls : [options.cls]) {
          for (const part of cls.split(/\s+/).filter(Boolean)) child.classes.add(part);
        }
      }
    }
    child.parent = this;
    this.children.push(child);
    return child;
  }

  createDiv(options?: CreateOptions): FakeElement {
    return this.createEl('div', options);
  }

  createSpan(options?: CreateOptions): FakeElement {
    return this.createEl('span', options);
  }
}

function allElements(root: FakeElement): FakeElement[] {
  return [root, ...root.children.flatMap(allElements)];
}

function byText(root: FakeElement, text: string): FakeElement | undefined {
  return allElements(root).find(element => element.text === text);
}

function proposal(id: string, diffLength = 1): PreparedEditProposal {
  return {
    id,
    kind: 'insert-section',
    path: 'Notes/A.md',
    anchor: { type: 'heading', value: 'Method' },
    before: 'old',
    after: 'new',
    reason: 'test',
    risk: 'low',
    baseRevision: { mtime: 1, hash: 'hash' },
    diff: Array.from({ length: diffLength }, (_, index) => ({ type: 'add' as const, text: `line ${index}` })),
    targetExists: true,
  };
}

function openModal(
  proposals: PreparedEditProposal[],
  callbacks: EditReviewCallbacks,
  options: EditReviewOptions = {},
): FakeElement {
  const modal = new EditReviewModal({} as App, proposals, callbacks, options);
  const content = new FakeElement('div');
  Object.defineProperty(modal, 'contentEl', { value: content as unknown as HTMLElement });
  Object.defineProperty(modal, 'titleEl', { value: new FakeElement('h2') as unknown as HTMLElement });
  modal.open();
  return content;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('EditReviewModal write gates', () => {
  it('R2 refreshes the next same-note diff and requires explicit approval again', async () => {
    const first = proposal('负责人');
    const second = proposal('交付期限');
    const fresh = { ...second, before: '新负责人', diff: [{ type: 'add' as const, text: '最新差异' }] };
    const prepareAgain = vi.fn(async () => fresh);
    const apply = vi.fn(async (_input: PreparedEditProposal) => undefined);
    const content = openModal([first, second], { apply, reject: vi.fn(), prepareAgain });
    const buttons = allElements(content).filter(el => el.text === '接受写入');
    buttons[0]!.onclick!();
    buttons[1]!.onclick!();
    await flush();
    expect(apply).toHaveBeenCalledTimes(1);
    const refresh = byText(content, '刷新差异');
    expect(refresh).toBeDefined();
    refresh!.onclick!();
    await flush();
    expect(prepareAgain).toHaveBeenCalledWith(expect.objectContaining({ id: second.id }));
    expect(byText(content, '最新差异')).toBeDefined();
    expect(apply).toHaveBeenCalledTimes(1);
    allElements(content).find(el => el.text === '接受写入' && !el.disabled)!.onclick!();
    await flush();
    expect(apply).toHaveBeenLastCalledWith(fresh);
  });

  it('R2 blocks a later same-note approval before writing after the first proposal succeeds', async () => {
    const first = proposal('first');
    const second = proposal('second');
    const fresh = { ...second, before: 'new', diff: [{ type: 'add' as const, text: '最新差异' }] };
    const prepareAgain = vi.fn(async () => fresh);
    const apply = vi.fn(async () => undefined);
    const content = openModal([first, second], { apply, reject: vi.fn(), prepareAgain });
    const accepts = allElements(content).filter(el => el.text === '接受写入');

    accepts[0]!.onclick!();
    await flush();
    accepts[1]!.onclick!();
    await flush();

    expect(apply).toHaveBeenCalledTimes(1);
    expect(byText(content, '刷新差异')).toBeDefined();
    expect(allElements(content).filter(element => element.classes.has('t3c-edit-status'))[1]!.text)
      .toContain('请刷新差异');

    byText(content, '刷新差异')!.onclick!();
    await flush();
    allElements(content).find(el => el.text === '接受写入' && !el.disabled)!.onclick!();
    await flush();
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenLastCalledWith(fresh);
  });

  it('R2 keeps reviewed cards blocked if a linked source cannot be refreshed', async () => {
    const first = proposal('first');
    const linked = { ...proposal('new'), kind: 'create-note' as const, linkFrom: first.path, path: 'New.md' };
    const prepareAgain = vi.fn(async () => { throw new Error('来源已被移动'); });
    let attempts = 0;
    const apply = vi.fn(async () => {
      attempts++;
      if (attempts === 2) throw new Error('文件已变化');
    });
    const content = openModal([first, linked], { apply, reject: vi.fn(), prepareAgain });
    const accepts = allElements(content).filter(el => el.text === '接受写入');
    accepts[0]!.onclick!();
    await flush();
    accepts[1]!.onclick!();
    await flush();
    const refresh = byText(content, '刷新差异');
    expect(refresh).toBeDefined();
    refresh!.onclick!();
    await flush();
    expect(byText(content, '来源已被移动')).toBeDefined();
    expect(byText(content, '刷新差异')!.disabled).toBe(false);
    expect(accepts[1]!.disabled).toBe(true);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('R2 locks the source note while creating a linked note, including during a diff refresh', async () => {
    const edit = proposal('edit');
    const linked = { ...proposal('new'), kind: 'create-note' as const, path: 'New.md', linkFrom: edit.path };
    let finish!: () => void;
    const apply = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const prepareAgain = vi.fn(async () => edit);
    const content = openModal([linked, edit], { apply, reject: vi.fn(), prepareAgain });
    const accepts = allElements(content).filter(el => el.text === '接受写入');
    accepts[0]!.onclick!();
    accepts[1]!.onclick!();
    expect(apply).toHaveBeenCalledOnce();
    const refresh = byText(content, '刷新差异')!;
    refresh.onclick!();
    expect(prepareAgain).not.toHaveBeenCalled();
    finish();
    await flush();
    refresh.onclick!();
    await flush();
    expect(prepareAgain).toHaveBeenCalledOnce();
    expect(accepts[1]!.disabled).toBe(false);
  });

  it('R2 keeps all stale review controls disabled when the source changes during refresh', async () => {
    let stale: string | undefined = undefined;
    let finish!: (value: PreparedEditProposal) => void;
    const prepareAgain = vi.fn(() => new Promise<PreparedEditProposal>(resolve => { finish = resolve; }));
    const apply = vi.fn(async () => { throw new Error('需要重新读取'); });
    const reject = vi.fn();
    const content = openModal([proposal('first')], { apply, reject, prepareAgain }, { getStaleReason: () => stale });
    const accept = byText(content, '接受写入')!;
    const deny = byText(content, '拒绝')!;
    accept.onclick!();
    await flush();
    const refresh = byText(content, '刷新差异')!;
    refresh.onclick!();
    expect([accept, deny, refresh].every(button => button.disabled)).toBe(true);
    refresh.onclick!();
    deny.onclick!();
    expect(prepareAgain).toHaveBeenCalledOnce();
    expect(reject).not.toHaveBeenCalled();
    stale = '会话已切换';
    finish(proposal('first'));
    await flush();
    expect(byText(content, stale)).toBeDefined();
    expect([accept, deny, refresh].every(button => button.disabled)).toBe(true);
    expect(apply).toHaveBeenCalledOnce();
  });

  it('R2 keeps the modal stale after the active context becomes valid again', async () => {
    let stale: string | undefined = undefined;
    let finish!: (value: PreparedEditProposal) => void;
    const prepareAgain = vi.fn(() => new Promise<PreparedEditProposal>(resolve => { finish = resolve; }));
    const content = openModal([proposal('first'), proposal('second')], {
      apply: vi.fn(async () => { throw new Error('需要重新读取'); }),
      reject: vi.fn(),
      prepareAgain,
    }, { getStaleReason: () => stale });
    const accept = byText(content, '接受写入')!;
    accept.onclick!();
    await flush();
    const refresh = byText(content, '刷新差异')!;
    refresh.onclick!();
    stale = '当前标签已切换';
    const secondAccept = allElements(content).filter(element => element.text === '接受写入')[1]!;
    secondAccept.onclick!();
    stale = undefined;
    finish(proposal('first'));
    await flush();

    expect(accept.disabled).toBe(true);
    expect(refresh.disabled).toBe(true);
    expect(byText(content, '当前标签已切换')).toBeDefined();
  });

  it('R2 preserves completed proposal status while disabling the remaining review', async () => {
    let stale: string | undefined = undefined;
    const apply = vi.fn(async () => undefined);
    const content = openModal([proposal('done'), proposal('pending')], {
      apply,
      reject: vi.fn(),
    }, { getStaleReason: () => stale });
    const accepts = allElements(content).filter(element => element.text === '接受写入');
    accepts[0]!.onclick!();
    await flush();
    const firstStatus = allElements(content).filter(element => element.classes.has('t3c-edit-status'))[0]!;
    stale = '当前会话已切换';
    accepts[1]!.onclick!();

    expect(firstStatus.text).toContain('已写入');
    expect(firstStatus.classes.has('is-applied')).toBe(true);
    expect(firstStatus.classes.has('is-failed')).toBe(false);
    expect(byText(content, stale)).toBeDefined();
  });

  it('R2 disables every proposal card when the review session becomes stale', async () => {
    let stale: string | undefined = undefined;
    const apply = vi.fn(async () => { throw new Error('需要重新读取'); });
    const prepareAgain = vi.fn(async (item: PreparedEditProposal) => item);
    const content = openModal(
      [proposal('first'), proposal('second')],
      { apply, reject: vi.fn(), prepareAgain },
      { getStaleReason: () => stale },
    );
    const accepts = allElements(content).filter(element => element.text === '接受写入');
    const rejects = allElements(content).filter(element => element.text === '拒绝');

    accepts[0]!.onclick!();
    accepts[1]!.onclick!();
    await flush();
    const refreshes = allElements(content).filter(element => element.text === '刷新差异');
    expect(refreshes).toHaveLength(2);

    stale = '当前标签已切换';
    refreshes[0]!.onclick!();

    expect(byText(content, stale)).toBeDefined();
    expect([...accepts, ...rejects, ...refreshes].every(button => button.disabled)).toBe(true);
  });

  it('R2 disables a long-diff expand control when another card makes the review stale', async () => {
    let stale: string | undefined = undefined;
    const apply = vi.fn(async () => undefined);
    const content = openModal(
      [proposal('long', 241), proposal('trigger')],
      { apply, reject: vi.fn() },
      { getStaleReason: () => stale },
    );
    const expand = allElements(content).find(element => element.text.startsWith('仅显示前 240 行'))!;
    const triggerAccept = allElements(content).filter(element => element.text === '接受写入')[1]!;

    stale = '当前会话已切换';
    triggerAccept.onclick!();

    expect(expand.disabled).toBe(true);
    expect(byText(content, stale)).toBeDefined();
  });

  it('R2 cannot refresh a proposal while writing it or after a final decision', async () => {
    const item = proposal('first');
    const prepareAgain = vi.fn(async () => item);
    const apply = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('已修改'));
    const content = openModal([item], { apply, reject: vi.fn(), prepareAgain });
    const accept = byText(content, '接受写入')!;
    accept.onclick!();
    await flush();
    const refresh = byText(content, '刷新差异')!;
    refresh.onclick!();
    await flush();
    accept.onclick!();
    expect(refresh.disabled).toBe(true);
    refresh.onclick!();
    await flush();
    expect(prepareAgain).toHaveBeenCalledOnce();
    expect(refresh.disabled).toBe(true);
    expect(accept.disabled).toBe(true);
  });

  it('R2 permits a retry after expanding offline and reconnecting', async () => {
    let offline = true;
    const apply = vi.fn(async () => undefined);
    const content = openModal([proposal('reconnect', 245)], { apply, reject: vi.fn() },
      { getBlockedReason: () => offline ? '连接中断' : undefined });
    const accept = byText(content, '接受写入')!;
    allElements(content).find(el => el.text.startsWith('仅显示前 240 行'))!.onclick!();
    expect(accept.disabled).toBe(false);
    accept.onclick!();
    await flush();
    expect(apply).not.toHaveBeenCalled();
    offline = false;
    accept.onclick!();
    await flush();
    expect(apply).toHaveBeenCalledOnce();
    expect(allElements(content).some(el => el.classes.has('t3c-edit-review-blocked'))).toBe(false);
  });

  it('R2 clears the failure style when a second approval succeeds', async () => {
    const apply = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('磁盘忙'));
    const content = openModal([proposal('retry')], { apply, reject: vi.fn() });
    const accept = byText(content, '接受写入')!;
    const status = allElements(content).find(el => el.classes.has('t3c-edit-status'))!;
    accept.onclick!();
    await flush();
    expect(status.classes.has('is-failed')).toBe(true);
    accept.onclick!();
    await flush();
    expect(status.classes.has('is-applied')).toBe(true);
    expect(status.classes.has('is-failed')).toBe(false);
  });

  it('requires expanding diffs longer than 240 lines before accepting', () => {
    const content = openModal([proposal('long', 241)], {
      apply: vi.fn(async () => undefined),
      reject: vi.fn(),
    });
    const accept = byText(content, '接受写入')!;
    expect(accept.disabled).toBe(true);
    const expand = allElements(content).find(element => element.text.startsWith('仅显示前 240 行'))!;
    expand.onclick!();
    expect(expand.removed).toBe(true);
    expect(accept.disabled).toBe(false);
    expect(allElements(content).filter(element => element.classes.has('t3c-edit-diff-row'))).toHaveLength(241);
  });

  it('does not accept when writes are blocked and reports the reason', async () => {
    const apply = vi.fn(async () => undefined);
    const content = openModal([proposal('blocked', 2)], {
      apply,
      reject: vi.fn(),
    }, {
      getBlockedReason: () => 'T3 已离线',
    });
    const accept = byText(content, '接受写入')!;
    accept.onclick!();
    await flush();
    expect(apply).not.toHaveBeenCalled();
    expect(accept.disabled).toBe(false);
    const status = allElements(content).find(element => element.classes.has('t3c-edit-status'))!;
    expect(status.text).toBe('T3 已离线');
  });

  it('restores controls after apply failure, allows retry, and applies only once', async () => {
    let attempts = 0;
    const apply = vi.fn(async () => {
      attempts++;
      if (attempts === 1) throw new Error('磁盘已满');
    });
    const content = openModal([proposal('retry', 2)], { apply, reject: vi.fn() });
    const accept = byText(content, '接受写入')!;
    const reject = byText(content, '拒绝')!;
    const status = allElements(content).find(element => element.classes.has('t3c-edit-status'))!;

    accept.onclick!();
    await flush();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(accept.disabled).toBe(false);
    expect(reject.disabled).toBe(false);
    expect(status.text).toBe('磁盘已满');

    accept.onclick!();
    await flush();
    expect(apply).toHaveBeenCalledTimes(2);
    expect(accept.disabled).toBe(true);
    expect(status.text).toContain('已写入');

    accept.onclick!();
    await flush();
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it('calls reject only once and disables both actions', () => {
    const reject = vi.fn();
    const content = openModal([proposal('reject', 2)], {
      apply: vi.fn(async () => undefined),
      reject,
    });
    const rejectButton = byText(content, '拒绝')!;
    rejectButton.onclick!();
    rejectButton.onclick!();
    expect(reject).toHaveBeenCalledTimes(1);
    expect(rejectButton.disabled).toBe(true);
    expect(byText(content, '接受写入')!.disabled).toBe(true);
  });
});
