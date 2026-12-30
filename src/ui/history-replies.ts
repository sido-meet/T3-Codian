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
  if (flat.length <= maxChars) return flat;
  const limit = Math.max(0, maxChars - 1);
  return `${flat.slice(0, limit).trimEnd()}…`;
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
      if (message.streaming) continue;
      const text = message.text;
      if (!text.trim()) continue;
      items.push({
        id: `${thread.threadId}:${message.id}`,
        threadId: thread.threadId,
        threadTitle: thread.title || thread.threadId,
        ...(thread.providerInstanceId ? { provider: thread.providerInstanceId } : {}),
        ...(thread.model ? { model: thread.model } : {}),
        ...(thread.updatedAt ? { updatedAt: thread.updatedAt } : {}),
        text,
        excerpt: buildReplyExcerpt(text),
        charCount: text.length,
      });
    }
  }
  return items;
}

/** Case-insensitive multi-token filter across reply body, thread title, provider and model. */
export function filterHistoryReplies(items: readonly HistoryReplyItem[], query: string): HistoryReplyItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...items];
  const tokens = normalized.split(/\s+/);
  return items.filter(item => {
    const haystack = [item.threadTitle, item.text, item.provider ?? '', item.model ?? ''].join(' ').toLowerCase();
    return tokens.every(token => haystack.includes(token));
  });
}
