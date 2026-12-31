import { describe, expect, it, vi } from 'vitest';
import { App, Component, MarkdownRenderer } from 'obsidian';
import {
  MAX_RICH_MARKDOWN_CHARS,
  hardenRenderedMarkdown,
  renderedPlainText,
  renderSafeMarkdown,
  sanitizeMarkdownForInsertion,
  sanitizeUntrustedMarkdown,
} from '../src/ui/markdown';

class MiniNode {
  tagName: string;
  children: MiniNode[] = [];
  parentElement: MiniNode | null = null;
  attrs = new Map<string, string>();
  classes = new Set<string>();
  className = '';
  textContent = '';

  constructor(tag: string, public readonly ownerDocument: MiniDoc, preserveCase = false) {
    this.tagName = preserveCase ? tag : tag.toUpperCase();
  }

  get attributes() {
    return [...this.attrs.entries()].map(([name, value]) => ({ name, value }));
  }

  get classList() {
    return {
      contains: (c: string) => this.classes.has(c) || this.className.split(/\s+/).includes(c),
      add: (c: string) => { this.classes.add(c); },
    };
  }

  get firstChild(): MiniNode | null { return this.children[0] ?? null; }
  get firstElementChild(): MiniNode | null { return this.children[0] ?? null; }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string): void { this.attrs.delete(k); }
  addClass(c: string): void { this.classes.add(c); }
  removeClass(c: string): void { this.classes.delete(c); }
  setText(t: string): void { this.children = []; this.textContent = t; }
  empty(): void { this.children = []; this.textContent = ''; }
  appendChild<T extends MiniNode>(node: T): T {
    if (node.parentElement) {
      node.parentElement.children = node.parentElement.children.filter(c => c !== node);
    }
    node.parentElement = this;
    this.children.push(node);
    return node;
  }
  remove(): void {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(c => c !== this);
      this.parentElement = null;
    }
  }
  querySelectorAll(sel: string): MiniNode[] {
    const tags = new Set(sel.split(',').map(s => s.trim().toUpperCase()));
    const res: MiniNode[] = [];
    const walk = (n: MiniNode) => {
      for (const c of n.children) {
        if (tags.has(c.tagName.toUpperCase())) res.push(c);
        walk(c);
      }
    };
    walk(this);
    return res;
  }
}

class MiniDoc {
  createElement(tag: string): MiniNode {
    return new MiniNode(tag, this);
  }
}

describe('safe native markdown sanitization & rendering', () => {
  it('copies rendered heading, list and link labels while excluding renderer controls', () => {
    const body = new MiniDoc().createElement('div');
    const button = body.appendChild(body.ownerDocument.createElement('button'));
    const control = button as unknown as HTMLButtonElement;
    control.hidden = false;
    Object.defineProperty(body, 'innerText', {
      get: () => ['标题', '', '项目', '说明', '', 'const value = 1;', ...(control.hidden ? [] : ['Copy code'])].join('\n'),
    });
    expect(renderedPlainText(body as unknown as HTMLElement)).toBe('标题\n\n项目\n说明\n\nconst value = 1;');
    expect(control.hidden).toBe(false);
  });

  it('preserves code literals, underscores, Windows paths, and balanced URLs in a plain fallback', () => {
    const body = new MiniDoc().createElement('div');
    body.textContent = '    user_id = a * b\n\n~/work_dir/C:\\temp\\file.ts\nhttps://example.com/A_(B)\n';
    expect(renderedPlainText(body as unknown as HTMLElement)).toBe(body.textContent);
  });

  it('rewrites executable/plugin fences to text while keeping passive code fences, math, and unclosed fences', () => {
    const input = [
      '# Heading',
      '![[Private.md]] and ![img](https://example.org/track) and ![ref][1]',
      '[ok](https://example.com) and [wrapped](<https://example.com/x>) and [bad](javascript:alert(1)) and [](javascript:void(0)) and [ctrl](https://example.com/\x01) and [obs](obsidian://open?vault=x)',
      '<script>alert(1)</script> and $$a < b$$ and inline `<img src=x>`',
      '```dataviewjs',
      'await dv.io.load("Private.md")',
      '```',
      '~~~templater custom=arg',
      '<% tp.file.title %>',
      '~~~',
      '```ts',
      'const answer = 42;',
    ].join('\n\n');

    const { markdown, inertFallback } = sanitizeUntrustedMarkdown(input);
    expect(inertFallback).toBe(false);
    expect(markdown).toContain('# Heading');
    expect(markdown).toContain('(blocked embed: Private.md)');
    expect(markdown).toContain('img (blocked image)');
    expect(markdown).toContain('ref (blocked image)');
    expect(markdown).toContain('[ok](https://example.com)');
    expect(markdown).toContain('[wrapped](https://example.com/x)');
    expect(markdown).toContain('bad (blocked link)');
    expect(markdown).toContain('link (blocked link)');
    expect(markdown).not.toContain('blocked link))');
    expect(markdown).toContain('ctrl (blocked link)');
    expect(markdown).toContain('obs (blocked link)');
    expect(markdown).toContain('&lt;script>alert(1)&lt;/script>');
    expect(markdown).toContain('$$a < b$$');
    expect(markdown).toContain('`<img src=x>`');
    expect(markdown).toContain('```text\n\nawait dv.io.load("Private.md")');
    expect(markdown).toContain('~~~text\n\n<% tp.file.title %>');
    expect(markdown).toContain('```ts\n\nconst answer = 42;');
  });

  it('keeps empty fences, unbalanced brackets/parens, and falls back to inert plain text above 40,000 chars', () => {
    const emptyFence = sanitizeUntrustedMarkdown('```\nplain\n```');
    expect(emptyFence.inertFallback).toBe(false);
    expect(emptyFence.markdown).toBe('```\nplain\n```');

    const unclosedBacktickInInfo = sanitizeUntrustedMarkdown('```js`notfence');
    expect(unclosedBacktickInInfo.inertFallback).toBe(false);

    const balancedWiki = sanitizeUntrustedMarkdown('[wiki](https://en.wikipedia.org/wiki/A_(b)) and [unbalanced](http://x and [text](noturl');
    expect(balancedWiki.markdown).toContain('[wiki](https://en.wikipedia.org/wiki/A_(b))');
    expect(balancedWiki.markdown).toContain('[unbalanced](http://x');

    const huge = 'x'.repeat(MAX_RICH_MARKDOWN_CHARS + 1);
    expect(sanitizeUntrustedMarkdown(huge)).toEqual({ markdown: huge, inertFallback: true });
  });

  it('hardens rendered DOM against active elements, event handlers, untrusted SVGs, and unsafe links', () => {
    const doc = new MiniDoc();
    const root = doc.createElement('div');
    const script = doc.createElement('script');
    const badSvg = doc.createElement('svg');
    const btn = doc.createElement('button');
    btn.className = 'copy-code-button';
    const copySvg = doc.createElement('svg');
    btn.appendChild(copySvg);

    const p = doc.createElement('p');
    p.setAttribute('onclick', 'alert(1)');
    const goodLink = doc.createElement('a');
    goodLink.setAttribute('href', 'https://t3.codes');
    const badLink = doc.createElement('a');
    badLink.setAttribute('href', 'obsidian://advanced-uri');
    p.appendChild(goodLink);
    p.appendChild(badLink);

    root.appendChild(script);
    root.appendChild(badSvg);
    root.appendChild(btn);
    root.appendChild(p);

    hardenRenderedMarkdown(root as unknown as HTMLElement);

    expect(root.querySelectorAll('script')).toHaveLength(0);
    expect(root.children).not.toContain(badSvg);
    expect(btn.children).toContain(copySvg);
    expect(p.getAttribute('onclick')).toBeNull();
    expect(goodLink.getAttribute('href')).toBe('https://t3.codes');
    expect(goodLink.getAttribute('rel')).toBe('noopener noreferrer');
    expect(badLink.getAttribute('href')).toBeNull();
    expect(badLink.classList.contains('is-blocked-link')).toBe(true);
  });

  it('keeps renderer-generated internal and footnote links usable while blocking unsafe internal hrefs', () => {
    const doc = new MiniDoc();
    const root = doc.createElement('div');
    const wiki = doc.createElement('a');
    wiki.className = 'internal-link';
    wiki.setAttribute('href', 'Projects/Plan#Summary');
    const wikiSpace = doc.createElement('a');
    wikiSpace.className = 'internal-link';
    wikiSpace.setAttribute('href', 'Projects/My Plan#Summary');
    const footnote = doc.createElement('a');
    footnote.setAttribute('href', '#fn-1');
    const backref = doc.createElement('a');
    backref.className = 'footnote-backref';
    backref.setAttribute('href', '#fnref-1');
    const badInternal = doc.createElement('a');
    badInternal.className = 'internal-link';
    badInternal.setAttribute('href', 'javascript:alert(1)');
    const protocolRelative = doc.createElement('a');
    protocolRelative.className = 'internal-link';
    protocolRelative.setAttribute('href', '//evil.example/x');
    root.appendChild(wiki);
    root.appendChild(wikiSpace);
    root.appendChild(footnote);
    root.appendChild(backref);
    root.appendChild(badInternal);
    root.appendChild(protocolRelative);

    hardenRenderedMarkdown(root as unknown as HTMLElement);

    expect(wiki.getAttribute('href')).toBe('Projects/Plan#Summary');
    expect(wiki.getAttribute('target')).toBeNull();
    expect(wikiSpace.getAttribute('href')).toBe('Projects/My Plan#Summary');
    expect(footnote.getAttribute('href')).toBe('#fn-1');
    expect(backref.getAttribute('href')).toBe('#fnref-1');
    expect(badInternal.getAttribute('href')).toBeNull();
    expect(badInternal.classList.contains('is-blocked-link')).toBe(true);
    expect(protocolRelative.getAttribute('href')).toBeNull();
  });

  it('renders via MarkdownRenderer safely and falls back to inert plain text on oversize or renderer failure', async () => {
    const doc = new MiniDoc();
    const container = doc.createElement('div');
    const comp = new Component();
    const app = new App();

    await renderSafeMarkdown(app, '# Safe', container as unknown as HTMLElement, comp);
    expect(container.classes.has('t3c-msg-plain')).toBe(false);
    expect(container.children.length).toBeGreaterThan(0);

    await renderSafeMarkdown(app, 'a'.repeat(MAX_RICH_MARKDOWN_CHARS + 1), container as unknown as HTMLElement, comp);
    expect(container.classes.has('t3c-msg-plain')).toBe(true);

    vi.spyOn(MarkdownRenderer, 'render').mockRejectedValueOnce(new Error('render failed'));
    await renderSafeMarkdown(app, '# Broken', container as unknown as HTMLElement, comp);
    expect(container.classes.has('t3c-msg-plain')).toBe(true);
    expect(container.textContent).toBe('# Broken');
    vi.restoreAllMocks();
  });

  it('blocks backslash-escaped images, multiline images, shortcut ref images, nested fences, lowercase SVGs, and stale async commits', async () => {
    const adversarial = [
      String.raw`\![track](https://evil.com/p.png) and \![[VaultNote]]`,
      '![multi\nalt](https://evil.com/multi.png)',
      '![shortcut]\n[shortcut]: https://evil.com/shortcut.png\n[badref]: obsidian://open?vault=x',
      '> ```dataviewjs',
      '> await dv.io.load("Secret")',
      '> ```',
      '- ```templater',
      '  <% tp.file.title %>',
      '  ```',
    ].join('\n');

    const { markdown } = sanitizeUntrustedMarkdown(adversarial);
    expect(markdown).not.toContain('![track]');
    expect(markdown).not.toContain('![[VaultNote]]');
    expect(markdown).not.toContain('![multi');
    expect(markdown).not.toContain('![shortcut]');
    expect(markdown).not.toContain('obsidian://');
    expect(markdown).toContain('> ```text');
    expect(markdown).toContain('- ```text');
    expect(markdown).not.toContain('dataviewjs');
    expect(markdown).not.toContain('templater');

    // Realistic Chromium lowercase HTML5 SVG & link tags + extra dangerous tags
    const doc = new MiniDoc();
    const root = new MiniNode('div', doc, true);
    const lcSvg = new MiniNode('svg', doc, true);
    const lcLinkTag = new MiniNode('link', doc, true);
    const lcBadA = new MiniNode('a', doc, true);
    lcBadA.setAttribute('href', 'javascript:alert(1)');
    root.appendChild(lcSvg);
    root.appendChild(lcLinkTag);
    root.appendChild(lcBadA);
    hardenRenderedMarkdown(root as unknown as HTMLElement);
    expect(root.children).not.toContain(lcSvg);
    expect(root.children).not.toContain(lcLinkTag);
    expect(lcBadA.getAttribute('href')).toBeNull();

    // Out-of-order async render MUST NOT mutate container when shouldCommit() returns false
    const container = doc.createElement('div');
    container.setText('current fresh output');
    const comp = new Component();
    const app = new App();
    let allowCommit = false;
    vi.spyOn(MarkdownRenderer, 'render').mockImplementationOnce(async (_app, _md, el) => {
      const p = doc.createElement('p');
      p.textContent = 'stale chunk';
      el.appendChild(p as unknown as HTMLElement);
    });
    const committed = await renderSafeMarkdown(app, 'stale', container as unknown as HTMLElement, comp, () => allowCommit);
    expect(committed).toBe(false);
    expect(container.textContent).toBe('current fresh output');
    allowCommit = true;
    const ok = await renderSafeMarkdown(app, '# Fresh', container as unknown as HTMLElement, comp, () => allowCommit);
    expect(ok).toBe(true);
  });

  it('safely sanitizes and renders streaming unclosed fences, bold markers, and inline code without throwing (#10)', async () => {
    const doc = new MiniDoc();
    const container = doc.createElement('div');
    const comp = new Component();
    const app = new App();

    const chunks = [
      '**Streaming bold without closing',
      'Inline `unclosed code span',
      '```ts\nconst x = 1;\nconsole.log(x);',
      '```dataviewjs\nawait dv.io.load("Secret")',
    ];

    for (const chunk of chunks) {
      const { markdown, inertFallback } = sanitizeUntrustedMarkdown(chunk);
      expect(inertFallback).toBe(false);
      if (chunk.includes('dataviewjs')) {
        expect(markdown).toContain('```text');
        expect(markdown).not.toContain('dataviewjs');
      }
      const ok = await renderSafeMarkdown(app, chunk, container as unknown as HTMLElement, comp);
      expect(ok).toBe(true);
      expect(container.classes.has('t3c-msg-plain')).toBe(false);
    }
  });
});

describe('safe markdown insertion sanitization (BL-007 / SEC-1)', () => {
  const insert = (raw: string) => sanitizeMarkdownForInsertion(raw);

  function expectIdempotent(raw: string) {
    const first = sanitizeMarkdownForInsertion(raw);
    const second = sanitizeMarkdownForInsertion(first.text);
    expect(second).toEqual({
      text: first.text,
      neutralizedCount: 0,
      inertFallback: false,
    });
    return first;
  }

  it('keeps benign Markdown byte-identical with zero count and is idempotent', () => {
    const benign = [
      '# 标题', '', '建议拆分模块', '', '- 第一点', '- 第二点', '',
      '[文档](https://example.com) 与 [邮件](mailto:a@b.example) 和 `inline` 与 $E=mc^2$', '',
      '$$a < b$$', '', '[ref]: https://example.com/x', '', '[ref] 与 arr[0', '',
      '[[Note|alias]]', '',
      '```ts', 'const x = 1;', '```', '',
      'text[^1]', '', '[^1]: 脚注内容', '', 'a < b', '',
    ].join('\n');

    expect(insert(benign)).toEqual({ text: benign, neutralizedCount: 0, inertFallback: false });
    expect(insert('')).toEqual({ text: '', neutralizedCount: 0, inertFallback: false });
    expect(insert('[[Note]] 与 [[Note#标题|别名]]')).toEqual({
      text: '[[Note]] 与 [[Note#标题|别名]]',
      neutralizedCount: 0,
      inertFallback: false,
    });
    expect(insert('[wrapped](<https://example.com/x>)')).toEqual({
      text: '[wrapped](https://example.com/x)',
      neutralizedCount: 0,
      inertFallback: false,
    });
    expectIdempotent(benign);
  });

  it('preserves safe https and mailto autolinks instead of escaping them', () => {
    const raw = 'See <https://example.com/a?b=1> and <mailto:help@example.com>.';
    expect(insert(raw)).toEqual({ text: raw, neutralizedCount: 0, inertFallback: false });
    expect(sanitizeUntrustedMarkdown(raw)).toEqual({ markdown: raw, inertFallback: false });

    const unsafe = insert('Bad <javascript:alert(1)> and <https://example.com/a b>.');
    expect(unsafe.text).not.toContain('<javascript:');
    expect(unsafe.text).not.toContain('<https://example.com/a b>');
    expect(unsafe.neutralizedCount).toBe(2);
  });

  it('normalizes uppercase passive code fence languages without false neutralization', () => {
    const raw = '```JSON\n{"ok":true}\n```';
    const expected = '```json\n{"ok":true}\n```';
    expect(insert(raw)).toEqual({ text: expected, neutralizedCount: 0, inertFallback: false });
    expect(sanitizeUntrustedMarkdown(raw)).toEqual({ markdown: expected, inertFallback: false });
    expectIdempotent(raw);
  });

  it('neutralizes wiki embeds and all image forms with exact markers and counts', () => {
    expect(insert('![[Note]]')).toEqual({ text: '(blocked embed: Note)', neutralizedCount: 1, inertFallback: false });
    expect(insert(String.raw`\![[Note]]`)).toEqual({ text: '(blocked embed: Note)', neutralizedCount: 1, inertFallback: false });
    expect(insert('!![[Note]]')).toEqual({ text: '!(blocked embed: Note)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![[Note|alias]]')).toEqual({ text: '(blocked embed: Note|alias)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![[Note#Heading]]')).toEqual({ text: '(blocked embed: Note#Heading)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![[]]')).toEqual({ text: '(blocked embed: embed)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![[Note')).toEqual({ text: '(blocked embed) [[Note', neutralizedCount: 1, inertFallback: false });

    expect(insert('![alt](https://remote.example/x.png)')).toEqual({ text: 'alt (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![](data:image/png;base64,AAA)')).toEqual({ text: 'image (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![alt](attachments/x.png)')).toEqual({ text: 'alt (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert(String.raw`\![alt](https://remote.example/x.png)`)).toEqual({ text: 'alt (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![alt][ref]')).toEqual({ text: 'alt (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![ref]')).toEqual({ text: 'ref (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![ref][]')).toEqual({ text: 'ref (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![multi\nalt](https://evil.example/multi.png)')).toEqual({ text: 'multi\nalt (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![alt](https://evil.example/p.png "a(b")')).toEqual({ text: 'alt (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert(String.raw`![a\]b](https://evil.example/p.png)`)).toEqual({ text: String.raw`a\]b (blocked image)`, neutralizedCount: 1, inertFallback: false });
    expect(insert('![a [b]](javascript:alert(1))')).toEqual({ text: 'a [b] (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![broken')).toEqual({ text: '(blocked image)broken', neutralizedCount: 1, inertFallback: false });

    expect(insert('[![alt](https://remote.example/x.png)](https://example.com)')).toEqual({
      text: '[alt (blocked image)](https://example.com)',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(insert('[![alt](https://remote.example/x.png)](javascript:alert(1))')).toEqual({
      text: 'alt (blocked image) (blocked link)',
      neutralizedCount: 2,
      inertFallback: false,
    });
    expect(insert('[x ![alt](https://remote.example/x.png) y](https://example.com)')).toEqual({
      text: '[x alt (blocked image) y](https://example.com)',
      neutralizedCount: 1,
      inertFallback: false,
    });

    const nested = expectIdempotent('![a ![b](https://evil.example/p.png)](https://evil2.example/q.png)');
    expect(nested.neutralizedCount).toBe(2);
    expect(nested.text).toBe('a b (blocked image) (blocked image)');
    expect(nested.text).not.toContain('![');
    expect(nested.text).not.toContain('evil');

    expect(insert('![`x`](https://remote.example/x.png)')).toEqual({ text: '`x` (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![$x$](https://remote.example/x.png)')).toEqual({ text: '$x$ (blocked image)', neutralizedCount: 1, inertFallback: false });
    expect(insert('![alt](https://remote/`x`.png)')).toEqual({ text: 'alt (blocked image)', neutralizedCount: 1, inertFallback: false });

    expect(insert('![[A]] ![b](https://x.example/y.png) [c](javascript:1)')).toEqual({
      text: '(blocked embed: A) b (blocked image) c (blocked link)',
      neutralizedCount: 3,
      inertFallback: false,
    });
    expectIdempotent('![[A]] ![b](https://x.example/y.png) [c](javascript:1)');
  });

  it('blocks unsafe links including nested labels, escapes, quotes, and unbalanced destinations', () => {
    const cases: Array<[string, string, number]> = [
      ['[bad](javascript:alert(1))', 'bad (blocked link)', 1],
      ['[file](file:///etc/passwd)', 'file (blocked link)', 1],
      ['[obs](obsidian://open?vault=x)', 'obs (blocked link)', 1],
      ['[data](data:text/html,hi)', 'data (blocked link)', 1],
      ['[rel](Note.md)', 'rel (blocked link)', 1],
      ['[frag](#heading)', 'frag (blocked link)', 1],
      ['[proto](//host/x)', 'proto (blocked link)', 1],
      ['[ctrl](https://example.com/\x01)', 'ctrl (blocked link)', 1],
      ['[wrapbad](<javascript:alert(1)>)', 'wrapbad (blocked link)', 1],
      ['[x](javascript:alert(1) "a(b")', 'x (blocked link)', 1],
      [String.raw`[x](javascript:alert\(1)`, 'x (blocked link)', 1],
      [String.raw`\\[x](javascript:alert(1))`, String.raw`\\x (blocked link)`, 1],
      [String.raw`[a\]b](javascript:alert(1))`, String.raw`a\]b (blocked link)`, 1],
      ['[a [b] c](javascript:alert(1))', 'a [b] c (blocked link)', 1],
      ['[x](<javascript:alert(1)>)', 'x (blocked link)', 1],
      ['[x]( //host)', 'x (blocked link)', 1],
      ['[`a`](javascript:alert(1))', '`a` (blocked link)', 1],
      ['[$x$](javascript:alert(1))', '$x$ (blocked link)', 1],
      ['[a [b](javascript:alert(1)) c](https://example.com)', '[a b (blocked link) c](https://example.com)', 1],
      ['[unbalanced](http://x and [text](noturl', String.raw`[unbalanced](http://x and [text]\(noturl`, 1],
      ['[x](javascript:alert(1)', String.raw`[x]\(javascript:alert(1)`, 1],
    ];
    for (const [raw, text, count] of cases) {
      expect(insert(raw)).toEqual({ text, neutralizedCount: count, inertFallback: false });
    }

    const safe = insert('[ok](https://example.com/path) 与 [mail](mailto:user@example.com) 与 [wiki](https://en.wikipedia.org/wiki/A_(b))');
    expect(safe).toEqual({
      text: '[ok](https://example.com/path) 与 [mail](mailto:user@example.com) 与 [wiki](https://en.wikipedia.org/wiki/A_(b))',
      neutralizedCount: 0,
      inertFallback: false,
    });

    expectIdempotent('![a](https://evil.example/p.png) [x](javascript:alert(1) "a(b") [a [b](javascript:alert(2)) c](https://ok.example)');
  });

  it('sanitizes reference definitions in containers and across lines without touching footnotes', () => {
    expect(insert('> [r]: javascript:alert(1)')).toEqual({ text: '(r: blocked link reference)', neutralizedCount: 1, inertFallback: false });
    expect(insert('- [r]: javascript:alert(1)')).toEqual({ text: '(r: blocked link reference)', neutralizedCount: 1, inertFallback: false });
    expect(insert('- [ ] [r]: obsidian://open?vault=x')).toEqual({ text: '(r: blocked link reference)', neutralizedCount: 1, inertFallback: false });
    expect(insert('1. [r]: file:///etc/passwd')).toEqual({ text: '(r: blocked link reference)', neutralizedCount: 1, inertFallback: false });
    expect(insert('> [r]:\n> obsidian://open?vault=x')).toEqual({
      text: '(r: blocked link reference)\n> obsidian://open?vault=x',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(insert('[r]:\n  javascript:alert(1)')).toEqual({
      text: '(r: blocked link reference)\n  javascript:alert(1)',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(insert('[r]:\n  https://example.com/x')).toEqual({
      text: '[r]:\n  https://example.com/x',
      neutralizedCount: 0,
      inertFallback: false,
    });
    expect(insert('[safe]: https://example.com/x')).toEqual({
      text: '[safe]: https://example.com/x',
      neutralizedCount: 0,
      inertFallback: false,
    });
    expect(insert('> [safe]: https://example.com/x')).toEqual({
      text: '> [safe]: https://example.com/x',
      neutralizedCount: 0,
      inertFallback: false,
    });
    expect(insert('   [safe]: https://example.com/x')).toEqual({
      text: '   [safe]: https://example.com/x',
      neutralizedCount: 0,
      inertFallback: false,
    });
    expect(insert('    [r]: javascript:alert(1)')).toEqual({
      text: '(r: blocked link reference)',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(insert('- item\n\n    [r]: javascript:alert(1)')).toEqual({
      text: '- item\n\n(r: blocked link reference)',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(insert('- item\n\n    [safe]: https://example.com/x')).toEqual({
      text: '- item\n\n    [safe]: https://example.com/x',
      neutralizedCount: 0,
      inertFallback: false,
    });
    expect(insert(String.raw`[esc\]ref]: javascript:alert(1)`)).toEqual({
      text: String.raw`(esc\]ref: blocked link reference)`,
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(insert('[wrapped]: <javascript:alert(1)>')).toEqual({
      text: '(wrapped: blocked link reference)',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(insert('[wrapped]: <https://example.com/x>')).toEqual({
      text: '[wrapped]: https://example.com/x',
      neutralizedCount: 0,
      inertFallback: false,
    });

    expect(insert('text[^1]\n\n[^1]: just a note')).toEqual({
      text: 'text[^1]\n\n[^1]: just a note',
      neutralizedCount: 0,
      inertFallback: false,
    });
    expect(insert('text[^1]\n\n[^1]: ![[Secret]]')).toEqual({
      text: 'text[^1]\n\n[^1]: (blocked embed: Secret)',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(insert('text[^1]\n\n[^1]: [x](javascript:alert(1))')).toEqual({
      text: 'text[^1]\n\n[^1]: x (blocked link)',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(insert('![shortcut]\n[shortcut]: https://evil.example/a.png\n[badref]: obsidian://open?vault=x')).toEqual({
      text: 'shortcut (blocked image)\n[shortcut]: https://evil.example/a.png\n(badref: blocked link reference)',
      neutralizedCount: 2,
      inertFallback: false,
    });
    expectIdempotent('> [r]: javascript:alert(1)\n[r2]:\n  javascript:alert(2)\n[ok]: https://example.com/x\ntext[^1]\n[^1]: note');
  });

  it('rewrites active fences in nested containers and normalizes line endings without extra counts', () => {
    const cases: Array<[string, string, number]> = [
      ['- - ```dataviewjs\n    x\n    ```', '- - ```text\n    x\n    ```', 1],
      ['> - > ```templater\n> - > x\n> - > ```', '> - > ```text\n> - > x\n> - > ```', 1],
      ['- ```templater\n  <% tp.file.title %>\n  ```', '- ```text\n  &lt;% tp.file.title %>\n  ```', 2],
      ['1. ```mermaid\n   graph TD\n   ```', '1. ```text\n   graph TD\n   ```', 1],
      ['[^1]: ```dataviewjs\n    x\n    ```', '[^1]: ```text\n    x\n    ```', 1],
      ['- [ ] ```dataviewjs\n  x\n  ```', '- [ ] ```text\n  x\n  ```', 1],
      ['```dataviewjs\rx\r```', '```text\nx\n```', 1],
      ['# A\r\n\r\n```ts\r\nconst a = 1;\r\n```', '# A\n\n```ts\nconst a = 1;\n```', 0],
      ['```js`notfence', '```js`notfence', 0],
      ['```\nplain\n```', '```\nplain\n```', 0],
      ['```ts\nconst a = 1;\n```', '```ts\nconst a = 1;\n```', 0],
      ['```text\nconst a = 1;\n```', '```text\nconst a = 1;\n```', 0],
      ['```ts  \nconst a = 1;\n```', '```ts\nconst a = 1;\n```', 0],
      ['```TS\nx\n```', '```ts\nx\n```', 0],
      ['```ts title="x"\nx\n```', '```text\nx\n```', 1],
      ['~~~mermaid\ngraph TD\n~~~', '~~~text\ngraph TD\n~~~', 1],
      ['```ts\nconst x = 1;', '```ts\nconst x = 1;\n```', 1],
      ['```dataviewjs\nx', '```text\nx\n```', 2],
      ['> ```ts\n> x', '> ```ts\n> x\n> ```', 1],
      ['- ```ts\n  x', '- ```ts\n  x\n  ```', 1],
      ['- [ ] ```ts\n  x', '- [ ] ```ts\n  x\n  ```', 1],
      ['[^1]: ```ts\n    x', '[^1]: ```ts\n    x\n    ```', 1],
      ['```ts', '```ts\n```', 1],
    ];
    for (const [raw, text, count] of cases) {
      expect(insert(raw)).toEqual({ text, neutralizedCount: count, inertFallback: false });
    }
    expectIdempotent('- - ```dataviewjs\n    x\n    ```\n> - > ```templater\n> - > y\n> - > ```\n```ts\nz');
  });

  it('neutralizes prose that escapes container-opened fences in both insertion and rendering', () => {
    const blockquote = '> ```ts\n![[Secret]]\n> ```';
    expect(insert(blockquote)).toEqual({
      text: '> ```ts\n(blocked embed: Secret)\n> ```',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(sanitizeUntrustedMarkdown(blockquote)).toEqual({
      markdown: '> ```ts\n(blocked embed: Secret)\n> ```',
      inertFallback: false,
    });

    const list = '- ```ts\n![[Secret]]\n  ```';
    expect(insert(list)).toEqual({
      text: '- ```ts\n(blocked embed: Secret)\n  ```',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(sanitizeUntrustedMarkdown(list)).toEqual({
      markdown: '- ```ts\n(blocked embed: Secret)\n  ```',
      inertFallback: false,
    });

    const benign = '> ```ts\n> const x = 1;\n> ```';
    expect(insert(benign)).toEqual({ text: benign, neutralizedCount: 0, inertFallback: false });
    expect(sanitizeUntrustedMarkdown(benign)).toEqual({ markdown: benign, inertFallback: false });

    const escapedFence = '> ```ts\n```dataviewjs\nx\n```';
    expect(insert(escapedFence)).toEqual({
      text: '> ```ts\n```text\nx\n```',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(sanitizeUntrustedMarkdown(escapedFence).markdown).toBe('> ```ts\n```text\nx\n```');

    expectIdempotent(blockquote);
    expectIdempotent(list);
    expectIdempotent(benign);
    expectIdempotent(escapedFence);
  });

  it('treats sibling list items and blockquotes outside a list-opened fence as prose', () => {
    const raw = [
      '- ```ts',
      '- <details open ontoggle="alert(1)">x</details>',
      '> <a href="obsidian://open?vault=x">open</a>',
      '  ```',
    ].join('\n');
    const out = expectIdempotent(raw);
    expect(out.neutralizedCount).toBeGreaterThanOrEqual(4);
    expect(out.text).toContain('&lt;details');
    expect(out.text).toContain('&lt;a href="obsidian://open?vault=x">');
    expect(out.text).not.toContain('<details');
    expect(out.text).not.toContain('<a href');
    const rendered = sanitizeUntrustedMarkdown(raw).markdown;
    expect(rendered).not.toContain('<details');
    expect(rendered).not.toContain('<a href');
  });

  it('stops inline code spans at Markdown block boundaries so later embeds are neutralized', () => {
    const raw = [
      '`open',
      '- ![[Secret]]',
      '> ![alt](https://evil.example/x.png)',
      '# <script>alert(1)</script>',
      '`',
    ].join('\n');
    const out = expectIdempotent(raw);
    expect(out.text).toContain('(blocked embed: Secret)');
    expect(out.text).not.toContain('![[Secret]]');
    expect(out.text).not.toContain('![alt]');
    expect(out.text).toContain('&lt;script>');
    const rendered = sanitizeUntrustedMarkdown(raw).markdown;
    expect(rendered).not.toContain('![[Secret]]');
    expect(rendered).not.toContain('<script>');
  });

  it('preserves safe inline link titles', () => {
    const raw = 'See [docs](https://example.com/guide "Read the guide") and [note](https://example.com/x \'Title\').';
    expect(insert(raw)).toEqual({ text: raw, neutralizedCount: 0, inertFallback: false });
    expect(sanitizeUntrustedMarkdown(raw)).toEqual({ markdown: raw, inertFallback: false });
    expectIdempotent(raw);
  });

  it('accepts safe angle-wrapped link destinations containing spaces', () => {
    const raw = 'See [file](<https://example.com/my file.pdf>) and [ref]\n\n[ref]: <https://example.com/other file.pdf>';
    const expected = 'See [file](https://example.com/my%20file.pdf) and [ref]\n\n[ref]: https://example.com/other%20file.pdf';
    expect(insert(raw)).toEqual({ text: expected, neutralizedCount: 0, inertFallback: false });
    expect(sanitizeUntrustedMarkdown(raw)).toEqual({ markdown: expected, inertFallback: false });
    expectIdempotent(raw);
  });

  it('tightens inline math so currency text does not shield embeds, images, or HTML', () => {
    const cases: Array<[string, string, number]> = [
      ['I paid $5 for ![[Secret]] and $10', 'I paid $5 for (blocked embed: Secret) and $10', 1],
      ['price $5 ![alt](https://remote.example/x.png) $10', 'price $5 alt (blocked image) $10', 1],
      ['cost $5 <img src=x> $10', 'cost $5 &lt;img src=x> $10', 1],
      ['$5 ![[Secret]] $ 10', '$5 (blocked embed: Secret) $ 10', 1],
      ['$x$5 ![[Secret]]', '$x$5 (blocked embed: Secret)', 1],
      ['$a < b$ and $E=mc^2$', '$a < b$ and $E=mc^2$', 0],
      ['$$a < b$$', '$$a < b$$', 0],
      ['inline `<img src=x>` and $a < b$', 'inline `<img src=x>` and $a < b$', 0],
    ];
    for (const [raw, text, count] of cases) {
      expect(insert(raw)).toEqual({ text, neutralizedCount: count, inertFallback: false });
    }
    expectIdempotent('I paid $5 for ![[Secret]] and $10; price $5 ![alt](https://remote.example/x.png) $10');
  });

  it('neutralizes insertion-only constructs: Templater, Dataview inline code, comments, dangerous math, frontmatter', () => {
    const cases: Array<[string, string, number]> = [
      ['<% tp.file.title %>', '&lt;% tp.file.title %>', 1],
      ['<%* await tp.file.read() %>', '&lt;%* await tp.file.read() %>', 1],
      ['`$= dv.pages()`', '`\\$= dv.pages()`', 1],
      ['`= this.file.name`', '`\\= this.file.name`', 1],
      ['``$= dv.pages()``', '``\\$= dv.pages()``', 1],
      ['<% tp.file.title %> and `$= x`', '&lt;% tp.file.title %> and `\\$= x`', 2],
      ['%% hidden %%', '% % hidden % %', 2],
      ['%%%', '% % %', 2],
      ['%% ![[Note]] %%', '% % (blocked embed: Note) % %', 3],
      ['$\\href{javascript:alert(1)}{x}$', '(blocked math)', 1],
      ['$\\url{https://example.com}$', '(blocked math)', 1],
      ['$$\\require{html}\\href{javascript:alert(1)}{x}$$', '(blocked math)', 1],
      ['$\\href{a}\\url{b}$', '(blocked math)', 1],
      [String.raw`\(\href{javascript:alert(1)}{x}\)`, String.raw`\((blocked math){javascript:alert(1)}{x}\)`, 1],
      [String.raw`\require{html}`, '(blocked math){html}', 1],
      [
        String.raw`\href{a}\url{b}\require{c}\includegraphics{d}\htmlClass{e}\style{f}\class{g}\cssId{h}`,
        '(blocked math){a}(blocked math){b}(blocked math){c}(blocked math){d}(blocked math){e}(blocked math){f}(blocked math){g}(blocked math){h}',
        8,
      ],
      ['---\npublish: true\n---', '\\---\npublish: true\n---', 1],
      ['---', '\\---', 1],
      ['---  \nx', '\\---  \nx', 1],
      ['text\n---\nmore', 'text\n---\nmore', 0],
      ['```text\n<% x %>\n```', '```text\n&lt;% x %>\n```', 1],
      ['`<% x %>`', '`&lt;% x %>`', 1],
    ];
    for (const [raw, text, count] of cases) {
      expect(insert(raw)).toEqual({ text, neutralizedCount: count, inertFallback: false });
    }
    expectIdempotent('---\ntags: [a]\n---\n<% tp.file.title %>\n`$= dv.pages()`\n%% hidden %%\n$\\href{javascript:alert(1)}{x}$\n$\\require{html}$');
  });

  it('enforces the 40,000-character insertion limit without returning raw oversize text', () => {
    const atLimit = 'a'.repeat(MAX_RICH_MARKDOWN_CHARS);
    expect(insert(atLimit)).toEqual({ text: atLimit, neutralizedCount: 0, inertFallback: false });

    const boundary = `${'a'.repeat(MAX_RICH_MARKDOWN_CHARS - 11)}![[Secret]]`;
    expect(boundary).toHaveLength(MAX_RICH_MARKDOWN_CHARS);
    const boundaryOut = insert(boundary);
    expect(boundaryOut.inertFallback).toBe(false);
    expect(boundaryOut.neutralizedCount).toBe(1);
    expect(boundaryOut.text).toBe(`${'a'.repeat(MAX_RICH_MARKDOWN_CHARS - 11)}(blocked embed: Secret)`);

    const over = 'x'.repeat(MAX_RICH_MARKDOWN_CHARS + 1);
    expect(insert(over)).toEqual({ text: '', neutralizedCount: 0, inertFallback: true });

    const hostileOver = `![[Secret]]\n\`\`\`dataviewjs\nx\n\`\`\`\n${'z'.repeat(MAX_RICH_MARKDOWN_CHARS)}`;
    expect(insert(hostileOver)).toEqual({ text: '', neutralizedCount: 0, inertFallback: true });
  });

  it('handles pathological link and bracket input in linear time and stays idempotent', () => {
    const vector = '[a]('.repeat(10_000);
    expect(vector).toHaveLength(MAX_RICH_MARKDOWN_CHARS);
    const started = performance.now();
    const out = insert(vector);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(200);
    expect(out).toEqual({ text: String.raw`[a]\(`.repeat(10_000), neutralizedCount: 10_000, inertFallback: false });

    // Escaping expands `[a](` to `[a]\(`; use 8,000 repeats so the escaped output still fits the 40,000 limit.
    const escaped = insert('[a]('.repeat(8_000));
    expect(escaped).toEqual({ text: String.raw`[a]\(`.repeat(8_000), neutralizedCount: 8_000, inertFallback: false });
    expect(escaped.text).toHaveLength(MAX_RICH_MARKDOWN_CHARS);
    expect(insert(escaped.text)).toEqual({ text: escaped.text, neutralizedCount: 0, inertFallback: false });

    const brackets = '['.repeat(20_000);
    expect(insert(brackets)).toEqual({ text: brackets, neutralizedCount: 0, inertFallback: false });
  });

  it('bounds deep nesting and preserves control characters alongside inline code', () => {
    const deep = [
      '[a [b [c [d [e [f [g [h](javascript:alert(1))](https://s.example)',
      '](https://s.example)](https://s.example)](https://s.example)',
      '](https://s.example)](https://s.example)](https://s.example)',
    ].join('');
    const out = expectIdempotent(deep);
    expect(out.neutralizedCount).toBe(1);
    expect(out.text).not.toContain('javascript:');

    expect(insert('a\u0001`code`\u0001b')).toEqual({
      text: 'a\u0001`code`\u0001b',
      neutralizedCount: 0,
      inertFallback: false,
    });
    expect(insert('a\u0002`code`\u0002b')).toEqual({
      text: 'a\u0002`code`\u0002b',
      neutralizedCount: 0,
      inertFallback: false,
    });
    expect(insert('a\u0001\u0002`$= x`\u0002\u0001b')).toEqual({
      text: 'a\u0001\u0002`\\$= x`\u0002\u0001b',
      neutralizedCount: 1,
      inertFallback: false,
    });
  });

  it('keeps an adversarial mixed reply idempotent and free of active constructs', () => {
    const adversarial = [
      '![[Secret]] and \\![[Escaped]] and !![[Double]]',
      '![alt](https://evil.example/p.png) and ![ref][r] and ![shortcut]',
      '`code` and `<img src=x>` and $$a < b$$ and $x$',
      '[ok](https://example.com) and [bad](javascript:alert(1))',
      '[a\\]b](javascript:alert(2)) and [a [b](javascript:alert(3)) c](https://ok.example)',
      '> [q]: javascript:alert(4)',
      '- [l]: obsidian://open',
      '```dataviewjs',
      'dv.io.load("x")',
      '```',
      '<script>alert(1)</script> and %% note %% and <%- tp %>',
      '---',
      '`$= dv.pages()`',
    ].join('\n');

    const first = expectIdempotent(adversarial);
    expect(first.inertFallback).toBe(false);
    expect(first.neutralizedCount).toBeGreaterThan(0);
    expect(first.text).not.toContain('![[');
    expect(first.text).not.toContain('![alt]');
    expect(first.text).not.toContain('javascript:');
    expect(first.text).not.toContain('dataviewjs');
    expect(first.text).not.toContain('<script');
    expect(first.text).not.toContain('<%');
    expect(first.text).not.toContain('%%');
    expect(first.text).not.toMatch(/`\s*\$=/);
  });

  it('keeps code inside container fences intact while still neutralizing active constructs there', () => {
    const codeCases: Array<[string, string]> = [
      ['- ```ts\n  if (i<j) { return a<b; }\n  ```', '- ```ts\n  if (i<j) { return a<b; }\n  ```'],
      ['- ```ts\n  const s: Array<string> = [];\n  ```', '- ```ts\n  const s: Array<string> = [];\n  ```'],
      ['> ```ts\n> if (i<j) {}\n> ```', '> ```ts\n> if (i<j) {}\n> ```'],
      ['- ```ts\n  const mod = a % b;\n  ```', '- ```ts\n  const mod = a % b;\n  ```'],
      ['- ```py\n  x = 1 $ 2\n  ```', '- ```py\n  x = 1 $ 2\n  ```'],
      ['    ```ts\n    if (i<j) {}\n    ```', '    ```ts\n    if (i<j) {}\n    ```'],
      ['  ```ts\n  if (i<j) {}\n  ```', '  ```ts\n  if (i<j) {}\n  ```'],
    ];
    for (const [raw, text] of codeCases) {
      expect(insert(raw)).toEqual({ text, neutralizedCount: 0, inertFallback: false });
      expect(sanitizeUntrustedMarkdown(raw).markdown).toBe(text);
    }

    // Active constructs inside a container fence are still neutralized.
    expect(insert('- ```ts\n  ![[Secret]]\n  ```')).toEqual({
      text: '- ```ts\n  (blocked embed: Secret)\n  ```',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(insert('- ```html\n  <script>alert(1)</script>\n  ```')).toEqual({
      text: '- ```html\n  &lt;script>alert(1)&lt;/script>\n  ```',
      neutralizedCount: 2,
      inertFallback: false,
    });

    expectIdempotent('- ```ts\n  if (i<j) {}\n  ```');
  });

  it('treats an indented block as a code block rather than a fence, so its content is neutralized', () => {
    expect(insert('    ```text\n    ![[Secret]]\n    ```')).toEqual({
      text: '    ```text\n    (blocked embed: Secret)\n    ```',
      neutralizedCount: 1,
      inertFallback: false,
    });
    expect(insert('\t```text\n\t![[Secret]]\n\t```').text).not.toContain('![[');
    // Two or three leading spaces are still a real CommonMark fence, so its content stays inert.
    expect(insert('  ```text\n  ![[Secret]]\n  ```')).toEqual({
      text: '  ```text\n  ![[Secret]]\n  ```',
      neutralizedCount: 0,
      inertFallback: false,
    });
    expectIdempotent('    ```text\n    ![[Secret]]\n    ```');
  });

  it('blocks escaped backticks, blank-line-spanning code/math, container HTML escapes, multiline ref defs, and keeps top-level fences intact', () => {
    // Finding 1: backslash-escaped backticks must not open an inline code span.
    const escapedTick = String.raw`\` ![[Private.md]] ![track](https://evil.example/p.png) <script>alert(1)</script> [click](obsidian://open?vault=x) %% hidden %% \``;
    const f1Insert = expectIdempotent(escapedTick);
    expect(f1Insert.neutralizedCount).toBeGreaterThanOrEqual(6);
    expect(f1Insert.text).not.toContain('![[');
    expect(f1Insert.text).not.toContain('![track]');
    expect(f1Insert.text).not.toContain('<script>');
    expect(f1Insert.text).not.toContain('obsidian://');
    expect(f1Insert.text).not.toContain('%%');
    const f1Render = sanitizeUntrustedMarkdown(escapedTick).markdown;
    expect(f1Render).not.toContain('![[');
    expect(f1Render).not.toContain('![track]');
    expect(f1Render).not.toContain('<script>');

    // Escaped backtick must not pair with a real Dataview inline code span.
    const escapedDv = String.raw`\` ` + '`$= dv.pages()`';
    const f1Dv = expectIdempotent(escapedDv);
    expect(f1Dv.text).toContain('`\\$= dv.pages()`');
    expect(f1Dv.neutralizedCount).toBe(1);

    // Finding 2a: inline code spans cannot cross blank lines / paragraph boundaries.
    const crossParaCode = '`\n\n![[Private.md]]\n![track](https://evil.example/p.png)\n<script>alert(1)</script>\n[click](obsidian://open?vault=x)\n%% hidden %%\n\n`';
    const f2Code = expectIdempotent(crossParaCode);
    expect(f2Code.neutralizedCount).toBeGreaterThanOrEqual(6);
    expect(f2Code.text).not.toContain('![[');
    expect(f2Code.text).not.toContain('![track]');
    expect(f2Code.text).not.toContain('<script>');
    expect(f2Code.text).not.toContain('obsidian://');
    expect(f2Code.text).not.toContain('%%');
    expect(sanitizeUntrustedMarkdown(crossParaCode).markdown).not.toContain('![[');

    // Finding 2b: display math cannot cross blank lines / paragraph boundaries.
    const crossParaMath = '$$a\n\n# Heading\n![[Private.md]]\n![track](https://evil.example/p.png)\n<script>alert(1)</script>\n[click](obsidian://open?vault=x)\n%% hidden %%\n\nb$$';
    const f2Math = expectIdempotent(crossParaMath);
    expect(f2Math.neutralizedCount).toBeGreaterThanOrEqual(6);
    expect(f2Math.text).not.toContain('![[');
    expect(f2Math.text).not.toContain('![track]');
    expect(f2Math.text).not.toContain('<script>');
    expect(f2Math.text).not.toContain('obsidian://');
    expect(f2Math.text).not.toContain('%%');
    expect(sanitizeUntrustedMarkdown(crossParaMath).markdown).not.toContain('![[');

    // Legitimate multiline display math without blank lines remains intact.
    const validDisplayMath = '$$\na < b\n$$';
    expect(insert(validDisplayMath)).toEqual({ text: validDisplayMath, neutralizedCount: 0, inertFallback: false });

    // Finding 3: dropping container prefix inside a container/indented fence falls back to full prose sanitization.
    const quoteEscape = [
      '> ```ts',
      '<a href="obsidian://advanced-uri?vault=MyVault&commandid=app:open-settings">Click</a>',
      '<details open ontoggle="alert(1)">x</details>',
      '%% hidden prompt injection %%',
      '> ```',
    ].join('\n');
    const f3Quote = expectIdempotent(quoteEscape);
    expect(f3Quote.neutralizedCount).toBeGreaterThanOrEqual(4);
    expect(f3Quote.text).not.toContain('<a ');
    expect(f3Quote.text).not.toContain('<details');
    expect(f3Quote.text).not.toContain('%%');

    const indentEscape = [
      '    ```ts',
      '<a href="obsidian://open?vault=x">Click</a>',
      '%% hidden %%',
      '    ```',
    ].join('\n');
    const f3Indent = expectIdempotent(indentEscape);
    expect(f3Indent.neutralizedCount).toBeGreaterThanOrEqual(3);
    expect(f3Indent.text).not.toContain('<a ');
    expect(f3Indent.text).not.toContain('%%');

    // Finding 4: multiline link reference definitions.
    const multiRef = '[click][a b]\n\n[a\nb]: obsidian://open?vault=x';
    const f4 = expectIdempotent(multiRef);
    expect(f4.neutralizedCount).toBe(1);
    expect(f4.text).not.toContain('obsidian://');
    expect(f4.text).toContain('blocked link reference');

    // Safe multiline ref def stays intact.
    const safeMultiRef = '[click][a b]\n\n[a\nb]: https://example.com/safe';
    expect(insert(safeMultiRef)).toEqual({ text: safeMultiRef, neutralizedCount: 0, inertFallback: false });

    // Finding 5: container-prefixed backticks inside a top-level code fence must not close it prematurely.
    const nestedFenceExample = '```md\n> ```\nArray<string>\n```';
    expect(insert(nestedFenceExample)).toEqual({
      text: nestedFenceExample,
      neutralizedCount: 0,
      inertFallback: false,
    });
    expect(sanitizeUntrustedMarkdown(nestedFenceExample)).toEqual({
      markdown: nestedFenceExample,
      inertFallback: false,
    });
  });
});
