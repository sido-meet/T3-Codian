import type { CliThread } from '../t3/cli';
import type { Message } from '../t3/transcript';

export const MAX_HISTORY_REPLIES = 100;
export const MAX_EXCERPT_CHARS = 120;

export interface HistoryReplyItem {
  id: string;
  threadId: string;
  threadTitle: string;
  provider?: string;
  model?: string;
  updatedAt?: string;
  text: string;
  excerpt: string;
  charCount: number;
}

/** Collapses whitespace into a compact single-line excerpt for list rows. */
export function buildReplyExcerpt(text: string, maxChars = MAX_EXCERPT_CHARS): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);
  if (chars.length <= maxChars) return flat;
  const limit = Math.max(0, maxChars - 1);
  return `${chars.slice(0, limit).join('').trimEnd()}…`;
}

function threadTimestamp(thread: CliThread): number {
  const raw = thread.updatedAt ?? thread.createdAt;
  const ts = raw ? Date.parse(raw) : Number.NaN;
  return Number.isNaN(ts) ? -Infinity : ts;
}

/**
 * Flattens non-empty assistant replies from non-archived threads.
 * Threads are ordered by most recent activity and replies newest-first within each thread.
 */
export function collectHistoryReplies(
  threads: readonly CliThread[],
  messagesByThread: ReadonlyMap<string, readonly Message[]>,
): HistoryReplyItem[] {
  const ordered = threads
    .filter(thread => !thread.archived)
    .map((thread, index) => ({ thread, index, ts: threadTimestamp(thread) }))
    .sort((a, b) => (b.ts === a.ts ? a.index - b.index : (b.ts > a.ts ? 1 : -1)));
  const items: HistoryReplyItem[] = [];
  for (const { thread } of ordered) {
    const messages = messagesByThread.get(thread.threadId) ?? [];
    for (let i = messages.length - 1; i >= 0; i--) {
      if (items.length >= MAX_HISTORY_REPLIES) return items;
      const message = messages[i];
      if (message.role !== 'assistant') continue;
      const parts: string[] = [];
      let id = '';
      let streaming = false;
      while (i >= 0 && messages[i].role === 'assistant') {
        const part = messages[i];
        if (part.streaming) streaming = true;
        if (part.text.trim()) {
          parts.unshift(part.text);
          if (!id) id = part.id;
        }
        i--;
      }
      i++;
      if (streaming || parts.length === 0) continue;
      const text = parts.join('\n\n');
      items.push({
        id: `${thread.threadId}:${id}`,
        threadId: thread.threadId,
        threadTitle: thread.title || thread.threadId,
        ...(thread.providerInstanceId ? { provider: thread.providerInstanceId } : {}),
        ...(thread.model ? { model: thread.model } : {}),
        ...(thread.updatedAt ? { updatedAt: thread.updatedAt } : {}),
        text,
        excerpt: buildReplyExcerpt(text),
        charCount: Array.from(text).length,
      });
    }
  }
  return items;
}

/** Case-insensitive multi-token filter across reply body, thread title, provider and model. */
export function filterHistoryReplies(items: readonly HistoryReplyItem[], query: string): HistoryReplyItem[] {
  const normalize = (value: string): string => value.normalize('NFKC').toLowerCase();
  const normalized = normalize(query.trim());
  if (!normalized) return [...items];
  const tokens = normalized.split(/\s+/);
  return items.filter(item => {
    const haystack = normalize([item.threadTitle, item.text, item.provider ?? '', item.model ?? ''].join(' '));
    return tokens.every(token => haystack.includes(token));
  });
}
