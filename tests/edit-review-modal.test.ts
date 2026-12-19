import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { PreparedEditProposal } from '../src/editing/proposals';
import { EditReviewModal } from '../src/ui/edit-review-modal';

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

  constructor(readonly tagName: string) {}

  empty(): void {
    for (const child of this.children) child.parent = null;
    this.children.length = 0;
  }

  addClass(cls: string): void {
    for (const part of cls.split(/\s+/).filter(Boolean)) this.classes.add(part);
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
  callbacks: { apply: (proposal: PreparedEditProposal) => Promise<void>; reject: (proposal: PreparedEditProposal) => void },
  options: { getBlockedReason?: () => string | undefined } = {},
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
