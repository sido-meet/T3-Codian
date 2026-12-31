import { normalizeVaultPath } from '../context/context-pack';

export type EditProposalKind =
  | 'replace-selection'
  | 'insert-section'
  | 'complete-section'
  | 'create-note'
  | 'update-properties';

export interface NoteEditProposal {
  id: string;
  kind: EditProposalKind;
  path: string;
  anchor?: { type: 'heading' | 'block' | 'range'; value: string };
  before: string;
  after: string;
  properties?: Record<string, string | number | boolean | null | string[]>;
  /** For create-note: append a wikilink to this existing note after the new note is created. */
  linkFrom?: string;
  reason: string;
  risk: 'low' | 'medium' | 'high';
}

export interface PreparedEditProposal extends NoteEditProposal {
  baseRevision: { mtime: number; hash: string };
  /** Revision of the source note that will receive the optional create-note wikilink. */
  linkBaseRevision?: { mtime: number; hash: string };
  diff: DiffRow[];
  targetExists: boolean;
  selectionRange?: [number, number, number, number, string];
}

export interface DiffRow {
  type: 'same' | 'add' | 'remove';
  text: string;
}

const KINDS = new Set<EditProposalKind>([
  'replace-selection',
  'insert-section',
  'complete-section',
  'create-note',
  'update-properties',
]);
const LINE_BREAK = /\r\n|\n|\r/;
const MAX_BODY_LENGTH = 200_000;
const MAX_PROPERTY_LENGTH = 10_000;
const MAX_PROPERTY_ITEMS = 50;
const MAX_PROPERTY_ITEM_LENGTH = 500;

function stringValue(value: unknown, max = 200_000): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function sanitizePath(value: unknown): string | undefined {
  const path = typeof value === 'string' ? normalizeVaultPath(value.replace(/^ *\.\/+/, '')) : undefined;
  return path && /\.md$/i.test(path) ? path : undefined;
}

function sanitizeProperties(value: unknown): NoteEditProposal['properties'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const result: NonNullable<NoteEditProposal['properties']> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[\p{L}\p{M}\p{N}_. -]{1,80}$/u.test(key) || key !== key.trim()
      || ['__proto__', 'constructor', 'prototype'].includes(key)) return undefined;
    if (raw === null || (typeof raw === 'string' && raw.length <= MAX_PROPERTY_LENGTH) || typeof raw === 'boolean'
      || (typeof raw === 'number' && Number.isFinite(raw))) {
      result[key] = raw;
    } else if (Array.isArray(raw) && raw.length <= MAX_PROPERTY_ITEMS
      && raw.every(item => typeof item === 'string' && item.length <= MAX_PROPERTY_ITEM_LENGTH)) {
      result[key] = raw;
    } else return undefined;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function uniqueProposalId(raw: unknown, index: number, usedIds: Set<string>): string {
  const base = stringValue(raw, 120) || `edit-${index + 1}`;
  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }
  for (let suffix = 2; suffix < 10_000; suffix++) {
    const suffixText = `-${suffix}`;
    const candidate = `${base.slice(0, 120 - suffixText.length)}${suffixText}`;
    if (!usedIds.has(candidate)) {
      usedIds.add(candidate);
      return candidate;
    }
  }
  return `edit-${index + 1}-${usedIds.size + 1}`.slice(0, 120);
}

function sanitizeProposal(raw: unknown, index: number, usedIds: Set<string>): NoteEditProposal | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const row = raw as Record<string, unknown>;
  const kind = typeof row.kind === 'string' && KINDS.has(row.kind as EditProposalKind)
    ? row.kind as EditProposalKind
    : undefined;
  const path = sanitizePath(row.path);
  if (!kind || !path) return undefined;
  if (typeof row.after === 'string' && row.after.length > MAX_BODY_LENGTH) return undefined;
  if (typeof row.before === 'string' && row.before.length > MAX_BODY_LENGTH) return undefined;
  const anchorRaw = row.anchor;
  if (anchorRaw && typeof anchorRaw === 'object' && !Array.isArray(anchorRaw)) {
    const rawAnchor = anchorRaw as Record<string, unknown>;
    const rawType = rawAnchor.type;
    if (rawAnchor.value !== undefined && typeof rawAnchor.value !== 'string') return undefined;
    if (typeof rawAnchor.value === 'string' && rawAnchor.value.length > 240) return undefined;
    if (rawType !== undefined && rawType !== 'heading' && rawType !== 'block' && rawType !== 'range') return undefined;
  }
  const anchor: NoteEditProposal['anchor'] | undefined = anchorRaw && typeof anchorRaw === 'object' && !Array.isArray(anchorRaw)
    ? (() => {
        const item = anchorRaw as Record<string, unknown>;
        const type = item.type === undefined
          ? 'heading'
          : item.type === 'block' || item.type === 'range' || item.type === 'heading'
            ? item.type
            : undefined;
        const value = stringValue(item.value, 240);
        return type && value ? { type, value } : undefined;
      })()
    : undefined;
  const properties = sanitizeProperties(row.properties);
  if ((kind === 'update-properties' || row.properties !== undefined) && !properties) return undefined;
  if ((kind === 'insert-section' || kind === 'complete-section')
    && (!anchor || (anchor.type !== 'heading' && anchor.type !== 'block'))) return undefined;
  const after = stringValue(row.after);
  if (kind !== 'update-properties' && !after && kind !== 'create-note') return undefined;
  const hasLinkFrom = Object.prototype.hasOwnProperty.call(row, 'linkFrom');
  const linkFrom = kind === 'create-note' && hasLinkFrom ? sanitizePath(row.linkFrom) : undefined;
  if (kind === 'create-note' && hasLinkFrom && !linkFrom) return undefined;
  if (linkFrom && linkFrom === path) return undefined;
  const reason = stringValue(row.reason, 500) || 'Agent 提议的知识编辑';
  const risk = row.risk === 'high' || row.risk === 'medium' ? row.risk : 'low';
  return {
    id: uniqueProposalId(row.id, index, usedIds),
    kind,
    path,
    ...(anchor ? { anchor } : {}),
    before: stringValue(row.before),
    after,
    ...(properties ? { properties } : {}),
    ...(linkFrom ? { linkFrom } : {}),
    reason,
    risk,
  };
}

export function parseEditProposals(markdown: string): NoteEditProposal[] {
  if (!/t3c-edit/i.test(markdown)) return [];
  const proposals: NoteEditProposal[] = [];
  const rawLines = markdownLines(markdown);
  const lines = maskedCommentLines(rawLines, ignoredMarkdownLines(rawLines));
  const usedIds = new Set<string>();
  let fenceLength = 0;
  let buffer: string[] | undefined;
  let ordinaryFence: { marker: '`' | '~'; length: number } | undefined;
  const parseBlock = (raw: string): void => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    for (const row of rows) {
      const proposal = sanitizeProposal(row, proposals.length, usedIds);
      if (proposal) proposals.push(proposal);
      if (proposals.length >= 8) return;
    }
  };
  for (const line of lines) {
    if (buffer === undefined) {
      if (ordinaryFence) {
        const closing = new RegExp(`^\\s{0,3}${ordinaryFence.marker}{${ordinaryFence.length},}\\s*$`);
        if (closing.test(line)) ordinaryFence = undefined;
        continue;
      }
      const opening = line.match(/^\s{0,3}(`{3,})t3c-edit(?![A-Za-z0-9_-]).*$/i);
      if (opening) {
        fenceLength = opening[1].length;
        buffer = [];
        continue;
      }
      const fencedBlock = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fencedBlock) {
        ordinaryFence = { marker: fencedBlock[1][0] as '`' | '~', length: fencedBlock[1].length };
      }
      continue;
    }
    const closing = line.match(/^\s{0,3}(`{3,})\s*$/);
    if (closing && closing[1].length >= fenceLength) {
      parseBlock(buffer.join('\n'));
      buffer = undefined;
      if (proposals.length >= 8) return proposals;
      continue;
    }
    buffer.push(line);
  }
  return proposals;
}

export function hasEditProposals(markdown: string): boolean {
  return parseEditProposals(markdown).length > 0;
}

/** Small line diff, intentionally dependency-free to stay inside the plugin bundle budget. */
export function lineDiff(before: string, after: string): DiffRow[] {
  const left = before.split(LINE_BREAK);
  const right = after.split(LINE_BREAK);
  const rows: DiffRow[] = [];
  let prefix = 0;
  while (prefix < left.length && prefix < right.length && left[prefix] === right[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < left.length - prefix
    && suffix < right.length - prefix
    && left[left.length - 1 - suffix] === right[right.length - 1 - suffix]
  ) suffix++;
  for (let index = 0; index < prefix; index++) rows.push({ type: 'same', text: left[index] });
  for (let index = prefix; index < left.length - suffix; index++) rows.push({ type: 'remove', text: left[index] });
  for (let index = prefix; index < right.length - suffix; index++) rows.push({ type: 'add', text: right[index] });
  for (let index = left.length - suffix; index < left.length; index++) rows.push({ type: 'same', text: left[index] });
  return rows;
}

export function contentHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

interface MarkdownLine {
  text: string;
  start: number;
  end: number;
}

function markdownLines(markdown: string): MarkdownLine[] {
  const lines: MarkdownLine[] = [];
  const lineBreak = /\r\n|\n|\r/g;
  let start = 0;
  let match: RegExpExecArray | null;
  while ((match = lineBreak.exec(markdown)) !== null) {
    lines.push({ text: markdown.slice(start, match.index), start, end: match.index + match[0].length });
    start = match.index + match[0].length;
  }
  lines.push({ text: markdown.slice(start), start, end: markdown.length });
  return lines;
}

/**
 * Marks frontmatter and fenced-code lines so Markdown-looking text inside them
 * cannot be mistaken for a real heading or block anchor.
 */
type ProtectedLine = 'Properties' | '代码块' | undefined;

function ignoredMarkdownLines(lines: MarkdownLine[]): ProtectedLine[] {
  const ignored = new Array<ProtectedLine>(lines.length);
  let inFrontmatter = lines.length > 0 && /^\uFEFF?---[ \t]*$/.test(lines[0].text);
  let fence: { marker: string; length: number } | undefined;
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index].text;
    if (inFrontmatter) {
      ignored[index] = 'Properties';
      if (index > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(text)) inFrontmatter = false;
      continue;
    }
    if (fence) {
      ignored[index] = '代码块';
      const closing = new RegExp(`^\\s{0,3}${fence.marker}{${fence.length},}\\s*$`);
      if (closing.test(text)) {
        fence = undefined;
      }
      continue;
    }
    const opening = text.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (opening) {
      fence = { marker: opening[1][0], length: opening[1].length };
      ignored[index] = '代码块';
    }
  }
  return ignored;
}

function maskedCommentLines(lines: MarkdownLine[], ignored: ProtectedLine[]): string[] {
  const masked = lines.map(line => line.text);
  let comment: 'obsidian' | 'html' | undefined;
  for (let index = 0; index < lines.length; index++) {
    if (ignored[index]) {
      if (comment || ignored[index] === 'Properties') masked[index] = '';
      continue;
    }
    const text = lines[index].text;
    let cursor = 0;
    let output = '';
    while (cursor < text.length) {
      if (comment === 'obsidian') {
        const close = text.indexOf('%%', cursor);
        if (close < 0) {
          output += ' '.repeat(text.length - cursor);
          cursor = text.length;
        } else {
          output += ' '.repeat(close + 2 - cursor);
          cursor = close + 2;
          comment = undefined;
        }
        continue;
      }
      if (comment === 'html') {
        const close = text.indexOf('-->', cursor);
        if (close < 0) {
          output += ' '.repeat(text.length - cursor);
          cursor = text.length;
        } else {
          output += ' '.repeat(close + 3 - cursor);
          cursor = close + 3;
          comment = undefined;
        }
        continue;
      }
      const obsidian = text.indexOf('%%', cursor);
      const html = text.indexOf('<!--', cursor);
      if (obsidian < 0 && html < 0) {
        output += text.slice(cursor);
        break;
      }
      const start = obsidian < 0 ? html : html < 0 ? obsidian : Math.min(obsidian, html);
      output += text.slice(cursor, start);
      if (start === obsidian) {
        output += '  ';
        cursor = start + 2;
        comment = 'obsidian';
      } else {
        output += '    ';
        cursor = start + 4;
        comment = 'html';
      }
    }
    masked[index] = output;
  }
  return masked;
}

export function protectedInsertionArea(markdown: string, { line, ch }: { line: number; ch: number }): string | undefined {
  const lines = markdownLines(markdown).slice(0, line + 1);
  const current = lines[line];
  if (!current) return;
  const ignored = ignoredMarkdownLines(lines);
  if (ignored[line]) return ignored[line];
  const text = current.text;
  for (const match of text.matchAll(/\[\[[^\]]*\]\]|\]\([^)]*\)/g)) {
    if (ch > match.index && ch < match.index + match[0].length) return '链接';
  }
  // Probe the insertion point even on an empty line inside a multiline comment.
  current.text = text.slice(0, ch) + 'x' + text.slice(ch);
  if (maskedCommentLines(lines, ignored)[line][ch] === ' ') return '注释';
}

export function sectionBounds(markdown: string, heading: string): { start: number; end: number } | undefined {
  const lines = markdownLines(markdown);
  const ignored = ignoredMarkdownLines(lines);
  const visible = maskedCommentLines(lines, ignored);
  const wanted = heading.trim().replace(/^#+\s*/, '').toLocaleLowerCase();
  let startLine = -1;
  let level = 0;
  let end = markdown.length;
  for (let index = 0; index < lines.length; index++) {
    if (ignored[index]) continue;
    const match = visible[index].match(/^\s{0,3}(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/);
    const underline = !match && !ignored[index + 1] && /^ {0,3}[^\s>]/.test(visible[index])
      ? visible[index + 1]?.match(/^ {0,3}(=+|-+)\s*$/) : undefined;
    if (!match && !underline) continue;
    const title = (match?.[2] ?? visible[index]).trim().toLocaleLowerCase();
    const headingLevel = match ? match[1].length : underline?.[1][0] === '=' ? 1 : 2;
    if (startLine < 0) {
      if (title !== wanted) continue;
      startLine = index;
      level = headingLevel;
      continue;
    }
    if (title === wanted) {
      throw new Error(`锚点不唯一：heading「${heading}」。`);
    }
    if (end === markdown.length && headingLevel <= level) end = lines[index].start;
  }
  return startLine >= 0 ? { start: lines[startLine].start, end } : undefined;
}

export function blockBounds(markdown: string, block: string): { start: number; end: number } | undefined {
  const lines = markdownLines(markdown);
  const ignored = ignoredMarkdownLines(lines);
  const visible = maskedCommentLines(lines, ignored);
  const wanted = block.trim().replace(/^\^/, '');
  if (!wanted) return undefined;
  let markerLine = -1;
  for (let index = 0; index < lines.length; index++) {
    if (ignored[index]) continue;
    const match = visible[index].match(/(?:^|\s)\^([^\s]+)\s*$/);
    if (match?.[1] === wanted) {
      if (markerLine >= 0) throw new Error(`锚点不唯一：block「${block}」。`);
      markerLine = index;
    }
  }
  if (markerLine < 0) return undefined;
  let startLine = markerLine;
  while (startLine > 0) {
    if (ignored[startLine - 1]) break;
    const previous = visible[startLine - 1];
    if (!previous.trim() || /^#{1,6}\s+/.test(previous)) break;
    startLine--;
  }
  return { start: lines[startLine].start, end: lines[markerLine].end };
}

function newlineFor(markdown: string): string {
  if (markdown.includes('\r\n')) return '\r\n';
  if (markdown.includes('\r')) return '\r';
  return '\n';
}

function withoutTrailingBreaks(value: string): string {
  return value.replace(/(?:\r\n|\n|\r)+$/, '');
}

function withoutLeadingBreaks(value: string): string {
  return value.replace(/^(?:\r\n|\n|\r)+/, '');
}

function trailingBreaks(value: string): string {
  const match = value.match(/(?:\r\n|\n|\r)+$/);
  return match?.[0] ?? '';
}

function leadingBreaks(value: string): string {
  const match = value.match(/^(?:\r\n|\n|\r)+/);
  return match?.[0] ?? '';
}

function paragraphText(value: string): string {
  return value.trim().replace(/\r\n?/g, '\n').replace(/\n(?:[ \t]*\n)+/g, '\n\n');
}

function normalizeNewlines(value: string, newline: string): string {
  return value.replace(/\r\n|\n|\r/g, newline);
}

function appendAfterBounds(markdown: string, bounds: { start: number; end: number }, addition: string): string {
  const newline = newlineFor(markdown);
  const originalHead = markdown.slice(0, bounds.end);
  const headBreaks = trailingBreaks(originalHead);
  const head = withoutTrailingBreaks(originalHead);
  const tail = markdown.slice(bounds.end);
  const tailBreaks = leadingBreaks(tail);
  const normalized = normalizeNewlines(
    withoutTrailingBreaks(withoutLeadingBreaks(addition)),
    newline,
  );
  if (!normalized.trim()) throw new Error('编辑内容不能为空。');
  let output = `${head}${newline}${newline}${normalized}`;
  if (tail) {
    output += `${tailBreaks ? `${newline}${tailBreaks}` : `${newline}${newline}`}${withoutLeadingBreaks(tail)}`;
  } else if (headBreaks) {
    output += headBreaks;
  } else if (/(?:\r\n|\n|\r)$/.test(markdown)) {
    output += newline;
  }
  return output;
}

export function applySectionEdit(markdown: string, proposal: NoteEditProposal): string {
  if (!proposal.anchor || (proposal.anchor.type !== 'heading' && proposal.anchor.type !== 'block')) {
    throw new Error('section 编辑缺少 heading 或 block anchor。');
  }
  const bounds = proposal.anchor.type === 'heading'
    ? sectionBounds(markdown, proposal.anchor.value)
    : blockBounds(markdown, proposal.anchor.value);
  if (!bounds) {
    throw new Error(`未找到 ${proposal.anchor.type}「${proposal.anchor.value}」。`);
  }
  const addition = paragraphText(proposal.after);
  if (!addition) throw new Error('编辑内容不能为空。');
  // A replay must match whole paragraphs. Block inserts land immediately after the anchor.
  const scope = paragraphText(markdown.slice(bounds.start, bounds.end));
  const body = proposal.anchor.type === 'heading'
    ? scope.replace(/^[^\n]*\n(?: {0,3}(?:=+|-+)[ \t]*\n)?/, '').trimStart()
    : scope;
  const following = paragraphText(markdown.slice(bounds.end));
  if (('\n\n' + body + '\n\n').includes('\n\n' + addition + '\n\n')
    || (following + '\n\n').startsWith(addition + '\n\n')) {
    throw new Error('该内容已存在，拒绝重复写入。');
  }
  return appendAfterBounds(markdown, bounds, proposal.after);
}
