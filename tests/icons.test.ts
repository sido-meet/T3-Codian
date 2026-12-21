import { describe, expect, it } from 'vitest';
import { registeredIcons } from './__mocks__/obsidian';
import {
  PLUGIN_ICON_ID,
  PLUGIN_ICON_SVG,
  registerPluginIcon,
  renderAgentIcon,
  resolveAgentIcon,
} from '../src/ui/icons';

interface MiniEl {
  tagName: string;
  attrs: Record<string, string>;
  children: MiniEl[];
  textContent: string;
  ownerDocument: MiniDoc;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  appendChild(child: MiniEl): MiniEl;
  empty(): void;
  createSpan(opts?: { cls?: string; text?: string; attr?: Record<string, string> }): MiniEl;
}

interface MiniDoc {
  createElementNS(ns: string, tag: string): MiniEl;
}

function makeMiniEl(tag: string, doc: MiniDoc): MiniEl {
  const el: MiniEl = {
    tagName: tag,
    attrs: {},
    children: [],
    textContent: '',
    ownerDocument: doc,
    setAttribute(name, value) { this.attrs[name] = value; },
    getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; },
    removeAttribute(name) { delete this.attrs[name]; },
    appendChild(child) { this.children.push(child); return child; },
    empty() { this.children.length = 0; this.textContent = ''; },
    createSpan(opts) {
      const span = makeMiniEl('span', doc);
      if (opts?.cls) span.setAttribute('class', opts.cls);
      if (opts?.text) span.textContent = opts.text;
      if (opts?.attr) {
        for (const [k, v] of Object.entries(opts.attr)) span.setAttribute(k, v);
      }
      this.appendChild(span);
      return span;
    },
  };
  return el;
}

function createHost(): MiniEl {
  const doc: MiniDoc = {
    createElementNS: (_ns, tag) => makeMiniEl(tag, doc),
  };
  return makeMiniEl('span', doc);
}

describe('custom plugin and Agent brand icons', () => {
  it('registers the Option B geometric T3 plugin icon using currentColor paths', () => {
    registerPluginIcon();
    expect(registeredIcons.get(PLUGIN_ICON_ID)).toBe(PLUGIN_ICON_SVG);
    expect(PLUGIN_ICON_SVG).toContain('currentColor');
    expect(PLUGIN_ICON_SVG).not.toContain('<svg');
  });

  it('resolves known Agent brands with driver precedence over provider id and falls back to letter badge', () => {
    expect(resolveAgentIcon({ provider: 'codex' })).toEqual({ brand: 'codex' });
    expect(resolveAgentIcon({ provider: 'my-custom', driver: 'openai-codex' })).toEqual({ brand: 'codex' });
    expect(resolveAgentIcon({ provider: 'claudeAgent' })).toEqual({ brand: 'claude' });
    expect(resolveAgentIcon({ provider: 'work-bot', driver: 'anthropic' })).toEqual({ brand: 'claude' });
    expect(resolveAgentIcon({ provider: 'antigravity-claude', driver: 'antigravity' })).toEqual({ brand: 'antigravity' });
    expect(resolveAgentIcon({ provider: 'claude-work', driver: 'codex' })).toEqual({ brand: 'codex' });
    expect(resolveAgentIcon({ provider: 'gemini-cli' })).toEqual({ brand: 'gemini' });
    expect(resolveAgentIcon({ provider: 'minimax-m2', displayName: 'MiniMax' })).toEqual({ brand: 'custom', letter: 'M' });
    expect(resolveAgentIcon({ provider: 'opencode', displayName: '---' })).toEqual({ brand: 'custom', letter: 'O' });
    expect(resolveAgentIcon({ provider: 'custom', displayName: '智谱' })).toEqual({ brand: 'custom', letter: '智' });
    expect(resolveAgentIcon({ provider: '' })).toEqual({ brand: 'custom', letter: 'A' });
  });

  it('renders brand-colored SVG icons with unique matching gradient ids, clears prior content, and supports letter badge fallback', () => {
    const codexHost = createHost();
    codexHost.setAttribute('data-icon', 'cpu');
    renderAgentIcon(codexHost as unknown as HTMLElement, { provider: 'codex' });
    expect(codexHost.getAttribute('data-icon')).toBeNull();
    expect(codexHost.getAttribute('data-agent-brand')).toBe('codex');
    expect(codexHost.children).toHaveLength(1);
    expect(codexHost.children[0]?.tagName).toBe('svg');
    expect(codexHost.children[0]?.getAttribute('fill')).toBe('currentColor');

    // Re-rendering onto the same host replaces prior icon cleanly
    renderAgentIcon(codexHost as unknown as HTMLElement, { provider: 'claudeAgent' });
    expect(codexHost.getAttribute('data-agent-brand')).toBe('claude');
    expect(codexHost.children).toHaveLength(1);
    expect(codexHost.children[0]?.getAttribute('fill')).toBe('#D97757');

    const agHost1 = createHost();
    const agHost2 = createHost();
    renderAgentIcon(agHost1 as unknown as HTMLElement, { provider: 'antigravity' });
    renderAgentIcon(agHost2 as unknown as HTMLElement, { provider: 'antigravity' });
    const grad1 = agHost1.children[0]?.children[0]?.children[0]?.getAttribute('id');
    const pathFill1 = agHost1.children[0]?.children[1]?.getAttribute('fill');
    const grad2 = agHost2.children[0]?.children[0]?.children[0]?.getAttribute('id');
    expect(grad1).toBeTruthy();
    expect(grad2).toBeTruthy();
    expect(grad1).not.toBe(grad2);
    expect(pathFill1).toBe(`url(#${grad1})`);

    const geminiHost = createHost();
    renderAgentIcon(geminiHost as unknown as HTMLElement, { provider: 'gemini' });
    const gmGrad = geminiHost.children[0]?.children[0]?.children[0]?.getAttribute('id');
    expect(geminiHost.getAttribute('data-agent-brand')).toBe('gemini');
    expect(gmGrad).toBeTruthy();
    expect(geminiHost.children[0]?.children[1]?.getAttribute('fill')).toBe(`url(#${gmGrad})`);

    const customHost = createHost();
    renderAgentIcon(customHost as unknown as HTMLElement, { provider: 'minimax', displayName: 'MiniMax' });
    expect(customHost.getAttribute('data-agent-brand')).toBe('custom');
    expect(customHost.children[0]?.tagName).toBe('span');
    expect(customHost.children[0]?.getAttribute('class')).toBe('t3c-agent-letter');
    expect(customHost.children[0]?.textContent).toBe('M');
  });
});
