import { MarkdownRenderer } from 'obsidian';
import type { App, Component } from 'obsidian';

export const MAX_RICH_MARKDOWN_CHARS = 40_000;

/** Chromium supplies block boundaries and code whitespace from the hardened render. */
export function renderedPlainText(body: HTMLElement): string {
  const controls = Array.from(body.querySelectorAll('button')).filter(button => !button.hidden);
  try {
    for (const button of controls) button.hidden = true;
    return body.innerText ?? body.textContent ?? '';
  } finally {
    for (const button of controls) button.hidden = false;
  }
}

const PASSIVE_CODE_LANGUAGES = new Set([
  'bash', 'c', 'cpp', 'cs', 'csharp', 'css', 'csv', 'diff', 'dockerfile',
  'go', 'graphql', 'html', 'http', 'ini', 'java', 'javascript', 'js',
  'json', 'jsonc', 'jsx', 'kotlin', 'latex', 'lua', 'makefile', 'markdown',
  'md', 'php', 'plaintext', 'powershell', 'pwsh', 'py', 'python', 'r',
  'regex', 'rs', 'ruby', 'rust', 'scss', 'sh', 'shell', 'sql', 'swift',
  'tex', 'text', 'toml', 'ts', 'tsx', 'txt', 'typescript', 'xml', 'yaml',
  'yml', 'zsh',
]);

const ALLOWED_LINK_SCHEMES = /^(?:https?:|mailto:)/i;
const DANGEROUS_ELEMENTS = 'script, iframe, object, embed, img, audio, video, style, form, link, picture, source, base, meta';
const DANGEROUS_TAG_SET = new Set(DANGEROUS_ELEMENTS.split(', ').map(s => s.toUpperCase()));

const DANGEROUS_MATH = /\\(?:href|url|require|includegraphics|html\w*|style|class|cssId)(?![A-Za-z])/g;
// A line may be preceded by repeatable blockquote/list/task/footnote containers; a fence marker is optional.
const LINE_RE = /^((?:[ \t]*(?:>|(?:[-*+]|\d+[.)])(?:[ \t]*\[[ xX]\])?|\[\^[^\]\r\n]+\]:))*[ \t]*)(`{3,}|~{3,})?(.*)$/;
// Inside a code fence a `<` is usually a comparison or a generic type, so only genuinely active tags are escaped there.
const CODE_ACTIVE_TAG_RE = /<(?=\/?(?:script|iframe|object|embed|img|audio|video|source|picture|style|link|meta|base|form|svg|math|applet|frameset|noscript|marquee|template)\b)/gi;

interface SanitizeState {
  n: number;
  b: number;
}

function fenceInfo(info: string): [string, boolean] {
  const t = info.trim();
  if (t === '') return ['', false];
  const lower = t.toLowerCase();
  const lang = lower.split(/\s+/)[0];
  return lower === lang && PASSIVE_CODE_LANGUAGES.has(lang) ? [lang, false] : ['text', true];
}

function isEscaped(s: string, i: number): boolean {
  let n = 0;
  for (; s[--i] === '\\'; ) n++;
  return (n & 1) === 1;
}

/**
 * A fence is only guaranteed to stay a fence when it opens at the left margin (CommonMark allows up to
 * three leading spaces). List, quote, task and footnote containers change how Obsidian continues the
 * block, and an indented block (four spaces or a tab) is an indented code block rather than a fence at
 * all, so their content is neutralized as well instead of being trusted to stay inert.
 */
function isContainerPrefix(prefix: string): boolean {
  if (/\S/.test(prefix)) return true;
  return /(?:^|\s)\t/.test(prefix) || / {4}/.test(prefix);
}

function keepsContainer(line: string, openPrefix: string): boolean {
  const quotes = openPrefix.match(/>/g)?.length ?? 0;
  if (quotes > 0) {
    const linePrefix = LINE_RE.exec(line)?.[1] ?? '';
    return (linePrefix.match(/>/g)?.length ?? 0) >= quotes;
  }
  if (!/\S/.test(openPrefix)) {
    return line.trim() === '' || /^(?: {4}|\t)/.test(line);
  }
  return line.trim() === '' || /^(?: {2,}|\t)/.test(line);
}

interface LinkDestination {
  url: string;
  title?: string;
  wrapped: boolean;
}

function validLinkTitle(rest: string): string | undefined {
  const quote = rest[0];
  if (quote !== '"' && quote !== "'" && quote !== '(') return undefined;
  const close = quote === '(' ? ')' : quote;
  if (rest.length < 2 || rest[rest.length - 1] !== close) return undefined;
  for (let i = 1; i < rest.length - 1; i++) {
    const c = rest[i];
    if (c === '\\') { i++; continue; }
    if (c === '\n' || c === '\r' || c === close) return undefined;
  }
  return rest;
}

function parseLinkDestination(raw: string): LinkDestination | null {
  const s = raw.trim();
  if (s === '') return null;
  let url: string;
  let rest: string;
  let wrapped = false;
  if (s[0] === '<') {
    const close = s.indexOf('>');
    if (close < 0) return null;
    url = s.slice(1, close).replace(/ /g, '%20');
    rest = s.slice(close + 1).trim();
    wrapped = true;
  } else {
    let end = 0;
    let depth = 0;
    while (end < s.length) {
      const c = s[end];
      if (c === '\\') { end += 2; continue; }
      if (c === '(') depth++;
      else if (c === ')') {
        if (depth === 0) break;
        depth--;
      } else if (/\s/.test(c) && depth === 0) break;
      end++;
    }
    url = s.slice(0, end);
    if (url === '') return null;
    rest = s.slice(end).trim();
  }
  return { url, title: rest ? validLinkTitle(rest) : undefined, wrapped };
}

function isSafeUrl(url: string): boolean {
  if (!ALLOWED_LINK_SCHEMES.test(url)) return false;
  for (let i = 0; i < url.length; i++) {
    const code = url.charCodeAt(i);
    if (code <= 0x20 || (code >= 0x7f && code <= 0x9f)) return false;
  }
  return true;
}

function isSafeInternalHref(href: string): boolean {
  if (!href || href.startsWith('//')) return false;
  for (let i = 0; i < href.length; i++) {
    const code = href.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false;
  }
  return !/^[a-z][a-z0-9+.-]*:/i.test(href);
}

function bracketMatch(s: string): Int32Array {
  const match = new Int32Array(s.length).fill(-1);
  const stack: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 92) {
      i++;
    } else if (c === 91) {
      stack.push(i);
    } else if (c === 93) {
      const open = stack.pop();
      if (open !== undefined) match[open] = i;
    }
  }
  return match;
}

function matchParen(s: string, open: number, state: SanitizeState): number {
  let depth = 1;
  let quote = 0;
  let p = open + 1;
  while (p < s.length) {
    if (--state.b < 0) return -1;
    const c = s.charCodeAt(p);
    if (c === 92) {
      p += 2;
      continue;
    }
    if (quote) {
      if (c === quote) quote = 0;
    } else if (c === 34 || c === 39) {
      quote = c;
    } else if (c === 40) {
      depth++;
    } else if (c === 41 && --depth === 0) {
      return p + 1;
    }
    p++;
  }
  return -1;
}

function neutralizeImages(s: string, state: SanitizeState, depth: number): string {
  const match = bracketMatch(s);
  let out = '';
  let i = 0;
  while (i < s.length) {
    let b = i;
    while (s[b] === '\\') b++;
    if (s[b] === '!' && s[b + 1] === '[') {
      const open = b + 1;
      const close = match[open];
      if (close < 0) {
        out += '(blocked image)';
        state.n++;
        i = open + 1;
        continue;
      }
      let next = close + 1;
      if (s[next] === '(') {
        const p = matchParen(s, next, state);
        if (p > 0) next = p;
      } else if (s[next] === '[' && match[next] >= 0) {
        next = match[next] + 1;
      }
      let label = s.slice(open + 1, close);
      if (label.includes('![')) {
        label = depth < 6 ? neutralizeImages(label, state, depth + 1) : '';
      }
      out += `${label.trim() || 'image'} (blocked image)`;
      state.n++;
      i = next;
      continue;
    }
    out += s[i++];
  }
  return out;
}

function fixLabel(label: string, state: SanitizeState, depth: number): string {
  if (!label.includes('[')) return label;
  return depth < 6 ? neutralizeLinks(label, state, depth + 1) : (state.n++, '');
}

function neutralizeLinks(s: string, state: SanitizeState, depth: number): string {
  const match = bracketMatch(s);
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] !== '[') {
      out += s[i++];
      continue;
    }
    const close = match[i];
    if (close < 0 || s[close + 1] !== '(') {
      out += '[';
      i++;
      continue;
    }
    const label = s.slice(i + 1, close);
    const p = matchParen(s, close + 1, state);
    if (p < 0) {
      if (ALLOWED_LINK_SCHEMES.test(s.slice(close + 2, close + 42).trimStart())) {
        out += '[';
        i++;
        continue;
      }
      out += `[${fixLabel(label, state, depth)}]\\(`;
      state.n++;
      i = close + 2;
      continue;
    }
    const safeLabel = fixLabel(label, state, depth);
    const dest = parseLinkDestination(s.slice(close + 2, p - 1));
    if (dest && isSafeUrl(dest.url)) {
      out += `[${safeLabel}](${dest.url}${dest.title ? ` ${dest.title}` : ''})`;
    } else {
      out += `${safeLabel.trim() || 'link'} (blocked link)`;
      state.n++;
    }
    i = p;
  }
  return out;
}

function parseDefDest(text: string): LinkDestination | null {
  return parseLinkDestination(text.trim());
}

function neutralizeRefDefs(block: string, state: SanitizeState): string {
  const lines = block.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const prefix = LINE_RE.exec(lines[i])?.[1] ?? '';
    const rest = lines[i].slice(prefix.length);
    const def = /^\[((?:\\.|[^[\]\\])*)\]:(.*)$/.exec(rest);
    let label = def?.[1];
    let afterColon = def?.[2];
    let endIdx = i;
    if (!def && rest.startsWith('[') && !rest.startsWith('[^') && !rest.includes(']')) {
      const parts = [rest.slice(1)];
      for (let j = i + 1; j < lines.length; j++) {
        const nextRest = lines[j].slice((LINE_RE.exec(lines[j])?.[1] ?? '').length);
        if (nextRest.trim() === '') break;
        const m = /^((?:\\.|[^[\]\\])*)\]:(.*)$/.exec(nextRest);
        if (m) {
          parts.push(m[1]);
          label = parts.join(' ');
          afterColon = m[2];
          endIdx = j;
          break;
        }
        if (/[[\\\]]/.test(nextRest)) break;
        parts.push(nextRest);
      }
    }
    if (label === undefined || afterColon === undefined || label.startsWith('^')) continue;
    let dest = parseDefDest(afterColon);
    let next = false;
    let nextPrefix = '';
    if (!dest && endIdx + 1 < lines.length) {
      nextPrefix = LINE_RE.exec(lines[endIdx + 1])?.[1] ?? '';
      dest = parseDefDest(lines[endIdx + 1].slice(nextPrefix.length));
      next = dest !== null;
    }
    if (!dest) continue;
    if (isSafeUrl(dest.url)) {
      if (dest.wrapped) {
        const value = `${dest.url}${dest.title ? ` ${dest.title}` : ''}`;
        if (next) lines[endIdx + 1] = `${nextPrefix}${value}`;
        else if (endIdx === i) lines[i] = `${prefix}[${label}]: ${value}`;
      }
      i = endIdx;
      continue;
    }
    lines.splice(i, endIdx - i + 1, `(${label.trim()}: blocked link reference)`);
    state.n++;
  }
  return lines.join('\n');
}

function rewriteImagesAndLinks(s: string, state: SanitizeState, code: boolean): string {
  // Block wiki-style embeds (![[...]]) even when preceded by backslashes or repeated bangs.
  s = s.replace(/\\*!\[\[([^\]]*)\]\]/g, (_m, target: string) => {
    state.n++;
    return `(blocked embed: ${target.trim() || 'embed'})`;
  });
  s = s.replace(/\\*!\[\[/g, () => {
    state.n++;
    return '(blocked embed) [[';
  });
  s = neutralizeImages(s, state, 0);
  s = neutralizeLinks(s, state, 0);
  s = neutralizeRefDefs(s, state);
  if (code) {
    return s.replace(CODE_ACTIVE_TAG_RE, () => {
      state.n++;
      return '&lt;';
    });
  }
  return s.replace(/<([^<>\s]+)>|<(?=[/?!]?[a-zA-Z!])/g, (match, inner?: string) => {
    if (inner !== undefined && isSafeUrl(inner)) return match;
    state.n++;
    return inner !== undefined ? `&lt;${inner}>` : '&lt;';
  });
}

function transformPlain(chunk: string, insertion: boolean, state: SanitizeState, code: boolean): string {
  if (!insertion) return chunk;
  if (!code) {
    chunk = chunk.replace(/%(?=%)/g, () => {
      state.n++;
      return '% ';
    });
  }
  return chunk.replace(DANGEROUS_MATH, () => {
    state.n++;
    return '(blocked math)';
  });
}

function interruptsParagraph(line: string): boolean {
  const rest = line.replace(/^ {0,3}/, '');
  return /^(?:#{1,6}(?:[ \t]|$)|>|[-*+](?:[ \t]|$)|\d+[.)](?:[ \t]|$)|`{3,}|~{3,}|\[\^[^\]\r\n]+\]:)/.test(rest);
}

function sanitizeProseBlock(block: string, insertion: boolean, state: SanitizeState, code: boolean): string {
  // Protect inline code spans (`...`) and math ($...$ / $$...$$) with sentinels while rewriting prose.
  // Pick a border-free sentinel that never occurs in the block (grow as `\u0002` + `\u0001`*k if needed).
  let marker = '\u0002';
  for (let k = 1; block.includes(marker); k *= 2) marker = `\u0002${'\u0001'.repeat(k)}`;
  const spans: string[] = [];
  let out = '';
  let plainStart = 0;
  let i = 0;

  const addSpan = (span: string): void => {
    out += `${marker}${spans.length}${marker}`;
    spans.push(span);
  };
  const pushMath = (start: number, end: number): void => {
    out += transformPlain(block.slice(plainStart, start), insertion, state, code);
    let span = block.slice(start, end);
    if (insertion && span.match(DANGEROUS_MATH)) {
      span = '(blocked math)';
      state.n++;
    }
    addSpan(span);
    i = end;
    plainStart = end;
  };

  while (i < block.length) {
    const ch = block[i];
    if (ch === '`' && !isEscaped(block, i)) {
      let ticks = 0;
      while (block[i + ticks] === '`') ticks++;
      let j = i + ticks;
      let close = -1;
      while (j < block.length) {
        if (block[j] === '\n') {
          let k = j + 1;
          while (block[k] === ' ' || block[k] === '\t') k++;
          if (block[k] === '\n') break;
          const lineEnd = block.indexOf('\n', j + 1);
          if (interruptsParagraph(block.slice(j + 1, lineEnd < 0 ? block.length : lineEnd))) break;
          j++;
        } else if (block[j] === '`') {
          let run = 0;
          while (block[j + run] === '`') run++;
          if (run === ticks) {
            close = j;
            break;
          }
          j += run;
        } else {
          j++;
        }
      }
      if (close < 0) {
        i += ticks;
        continue;
      }
      out += transformPlain(block.slice(plainStart, i), insertion, state, code);
      const content = block.slice(i + ticks, close);
      let span = block.slice(i, close + ticks);
      const trimmedStart = content.trimStart();
      if (insertion && /^\$?=/.test(trimmedStart)) {
        const at = ticks + content.length - trimmedStart.length;
        span = `${span.slice(0, at)}\\${span.slice(at)}`;
        state.n++;
      }
      addSpan(span);
      i = close + ticks;
      plainStart = i;
      continue;
    }

    if (ch === '$' && !isEscaped(block, i)) {
      if (block[i + 1] === '$') {
        let search = i + 2;
        let close: number;
        while ((close = block.indexOf('$$', search)) >= 0) {
          if (!isEscaped(block, close)) break;
          search = close + 2;
        }
        if (close >= 0) {
          const inner = block.slice(i + 2, close);
          const lineStart = block.lastIndexOf('\n', i - 1) + 1;
          const multilineOk = !inner.includes('\n') || (!/\n[ \t]*\n/.test(inner) && /^[ \t]*$/.test(block.slice(lineStart, i)));
          if (multilineOk) {
            pushMath(i, close + 2);
            continue;
          }
        }
      } else {
        const next = block[i + 1];
        if (!/\s/.test(next)) {
          let close = -1;
          let j = i + 1;
          while (j < block.length && block[j] !== '\n') {
            if (block[j] === '$' && !isEscaped(block, j)) {
              const prev = block[j - 1];
              const after = block[j + 1];
              if (!/\s/.test(prev) && !/\d/.test(after)) {
                close = j;
                break;
              }
            }
            j++;
          }
          if (close >= 0) {
            pushMath(i, close + 1);
            continue;
          }
        }
      }
    }
    i++;
  }
  out += transformPlain(block.slice(plainStart), insertion, state, code);
  const work = rewriteImagesAndLinks(out, state, code);
  if (spans.length === 0) return work;
  return work.split(marker).map((part, idx) => ((idx & 1) === 0 ? part : spans[+part])).join('');
}

function sanitizeCore(raw: string, insertion: boolean, state: SanitizeState): string {
  state.b = raw.length * 8 + 2048;
  const lines = raw.split(/\r\n?|\n/);
  const result: string[] = [];
  let prose: string[] = [];
  let fence: { c: string; l: number; p: string; s: boolean; op: string } | null = null;
  let fenceLines: string[] = [];

  const flush = (): void => {
    if (prose.length === 0) return;
    result.push(sanitizeProseBlock(prose.join('\n'), insertion, state, false));
    prose = [];
  };
  const flushFenceLines = (): void => {
    if (fenceLines.length === 0) return;
    result.push(sanitizeProseBlock(fenceLines.join('\n'), insertion, state, true));
    fenceLines = [];
  };

  for (const line of lines) {
    const mayBeFence = /[`~]{3}/.test(line);
    if (fence) {
      const fm = mayBeFence ? LINE_RE.exec(line) : null;
      if (fm && fm[2] && fm[3].trim() === '' && fm[2][0] === fence.c && fm[2].length >= fence.l && (fence.s || !isContainerPrefix(fm[1]))) {
        flush();
        flushFenceLines();
        result.push(line);
        fence = null;
        continue;
      }
      if (!fence.s) {
        result.push(line);
        continue;
      }
      const inContainer = keepsContainer(line, fence.op);
      if (fm && fm[2] && (fm[2][0] !== '`' || !fm[3].includes('`'))) {
        const [outInfo, changed] = fenceInfo(fm[3]);
        if (changed) {
          state.n++;
          const rewritten = `${fm[1]}${fm[2]}${outInfo}`;
          if (inContainer) {
            flush();
            fenceLines.push(rewritten);
          } else {
            flushFenceLines();
            prose.push(rewritten);
          }
          continue;
        }
      }
      if (inContainer) {
        flush();
        fenceLines.push(line);
      } else {
        flushFenceLines();
        prose.push(line);
      }
      continue;
    }

    const m = mayBeFence ? LINE_RE.exec(line) : null;
    if (m && m[2]) {
      const prefix = m[1];
      const marker = m[2];
      const info = m[3];
      if (marker[0] !== '`' || !info.includes('`')) {
        flush();
        fence = {
          c: marker[0],
          l: marker.length,
          s: isContainerPrefix(prefix),
          op: prefix,
          p: prefix
            .replace(/\[[ xX]\]\s*/g, '')
            .replace(/\[\^[^\]]+\]:\s*/g, '    ')
            .replace(/[^\s>]/g, ' '),
        };
        const [outInfo, changed] = fenceInfo(info);
        result.push(`${prefix}${marker}${outInfo}`);
        if (changed) state.n++;
        continue;
      }
    }
    prose.push(line);
  }
  flush();
  flushFenceLines();
  if (fence && insertion) {
    result.push(`${fence.p}${fence.c.repeat(fence.l)}`);
    state.n++;
  }
  return result.join('\n');
}

/**
 * Sanitizes untrusted AI Markdown before passing it to Obsidian's MarkdownRenderer:
 * - Blocks executable / third-party code fences (including inside blockquotes, lists, tasks, and footnotes) by rewriting to `text`.
 * - Neutralizes Vault embeds (`![[...]]`), inline/multiline/reference images, backslash escapes, raw HTML tags, and unsafe links.
 * - Falls back to inert plain text above 40,000 chars.
 */
export function sanitizeUntrustedMarkdown(raw: string): { markdown: string; inertFallback: boolean } {
  if (raw.length > MAX_RICH_MARKDOWN_CHARS) {
    return { markdown: raw, inertFallback: true };
  }
  return { markdown: sanitizeCore(raw, false, { n: 0, b: 0 }), inertFallback: false };
}

export interface MarkdownInsertionSanitization {
  text: string;
  neutralizedCount: number;
  inertFallback: boolean;
}

/**
 * Neutralizes untrusted AI/history Markdown before writing it into a user's note:
 * - Rejects replies above 40,000 chars (`inertFallback: true`, caller must not write `text`).
 * - Applies the shared sanitization core plus insertion-only defenses (`<%`, `%%`, inline Dataview code,
 *   dangerous math commands, leading frontmatter delimiter, unclosed fence closure) and reports event count.
 */
export function sanitizeMarkdownForInsertion(raw: string): MarkdownInsertionSanitization {
  if (raw.length > MAX_RICH_MARKDOWN_CHARS) {
    return { text: '', neutralizedCount: 0, inertFallback: true };
  }
  const state: SanitizeState = { n: 0, b: 0 };
  let text = sanitizeCore(raw, true, state);
  text = text.replace(/<%/g, () => {
    state.n++;
    return '&lt;%';
  });
  if (/^---[ \t]*(?:\n|$)/.test(text)) {
    text = `\\${text}`;
    state.n++;
  }
  return { text, neutralizedCount: state.n, inertFallback: false };
}

/** Defense-in-depth DOM hardening applied to staged MarkdownRenderer output before mounting. */
export function hardenRenderedMarkdown(container: HTMLElement): void {
  container.querySelectorAll(DANGEROUS_ELEMENTS).forEach(el => el.remove());

  const visit = (root: HTMLElement): void => {
    for (const attr of Array.from(root.attributes)) {
      if (/^on/i.test(attr.name)) root.removeAttribute(attr.name);
    }
    const tag = root.tagName.toUpperCase();
    if (DANGEROUS_TAG_SET.has(tag) || (tag === 'SVG' && !root.parentElement?.classList?.contains('copy-code-button'))) {
      root.remove();
      return;
    }
    if (tag === 'A') {
      const href = root.getAttribute('href')?.trim() ?? '';
      const internal = root.classList?.contains('internal-link') || root.classList?.contains('footnote-backref') || href.startsWith('#');
      if (isSafeUrl(href)) {
        root.setAttribute('target', '_blank');
        root.setAttribute('rel', 'noopener noreferrer');
      } else if (!(internal && isSafeInternalHref(href))) {
        root.removeAttribute('href');
        root.classList?.add('is-blocked-link');
      }
    }
    for (const child of Array.from(root.children)) {
      visit(child as HTMLElement);
    }
  };

  for (const child of Array.from(container.children)) {
    visit(child as HTMLElement);
  }
}

/**
 * Safely renders untrusted AI Markdown via Obsidian's native MarkdownRenderer into `container`
 * using offscreen staging + post-render DOM hardening, committing only if `shouldCommit` stays true.
 */
export async function renderSafeMarkdown(
  app: App,
  text: string,
  container: HTMLElement,
  component: Component,
  shouldCommit?: () => boolean,
): Promise<boolean> {
  const { markdown, inertFallback } = sanitizeUntrustedMarkdown(text);
  if (shouldCommit && !shouldCommit()) return false;
  if (inertFallback) {
    container.empty();
    container.addClass('t3c-msg-plain');
    container.setText(text);
    return true;
  }

  const stage = container.ownerDocument.createElement('div');
  try {
    await MarkdownRenderer.render(app, markdown, stage, '', component);
    if (shouldCommit && !shouldCommit()) return false;
    hardenRenderedMarkdown(stage);
    if (shouldCommit && !shouldCommit()) return false;
    container.empty();
    container.removeClass('t3c-msg-plain');
    while (true) {
      const next = (stage as unknown as { firstChild?: ChildNode | null }).firstChild ?? stage.firstElementChild;
      if (!next) break;
      container.appendChild(next);
    }
    return true;
  } catch {
    if (shouldCommit && !shouldCommit()) return false;
    container.empty();
    container.addClass('t3c-msg-plain');
    container.setText(text);
    return true;
  }
}
