import { describe, expect, it } from 'vitest';
import type { CliThread } from '../src/t3/cli';
import type { Message } from '../src/t3/transcript';
import {
  MAX_EXCERPT_CHARS,
  buildReplyExcerpt,
  collectHistoryReplies,
  filterHistoryReplies,
} from '../src/ui/history-replies';

function thread(overrides: Partial<CliThread> = {}): CliThread {
  return {
    threadId: 'th-1',
    projectId: 'proj-1',
    title: '会话一',
    status: 'completed',
    runtimeMode: 'approval-required',
    interactionMode: 'default',
    archived: false,
    settled: true,
    pinned: false,
    snoozed: false,
    providerInstanceId: 'codex',
    model: 'gpt-5.4',
    updatedAt: '2026-12-17T10:00:00Z',
    ...overrides,
  };
}

function msg(id: string, role: Message['role'], text: string): Message {
  return { id, role, text, streaming: false };
}

describe('history replies module', () => {
  it('builds compact single-line excerpts capped at the configured length', () => {
    expect(buildReplyExcerpt('  hello\n\n  world  ')).toBe('hello world');
    const long = 'a'.repeat(MAX_EXCERPT_CHARS + 40);
    const excerpt = buildReplyExcerpt(long);
    expect(excerpt.length).toBeLessThanOrEqual(MAX_EXCERPT_CHARS);
    expect(excerpt.endsWith('…')).toBe(true);
    expect(buildReplyExcerpt('')).toBe('');
  });

  it('collects only non-empty assistant replies across non-archived threads, newest first', () => {
    const threads = [
      thread({ threadId: 'old', title: '旧会话', updatedAt: '2026-12-01T00:00:00Z' }),
      thread({ threadId: 'new', title: '新会话', providerInstanceId: 'claudeAgent', model: 'claude-sonnet-4-6', updatedAt: '2026-12-17T09:00:00Z' }),
      thread({ threadId: 'archived', title: '已归档', archived: true, updatedAt: '2026-12-18T00:00:00Z' }),
      thread({ threadId: 'missing', title: '无消息', updatedAt: '2026-12-16T00:00:00Z' }),
    ];
    const messages = new Map<string, Message[]>([
      ['old', [msg('m1', 'user', '问'), msg('m2', 'assistant', '旧回复一'), msg('m3', 'assistant', '旧回复二')]],
      ['new', [msg('n1', 'assistant', '新回复'), msg('n2', 'assistant', '   ')]],
      ['archived', [msg('a1', 'assistant', '归档回复')]],
    ]);
    const items = collectHistoryReplies(threads, messages);
    expect(items.map(item => item.id)).toEqual(['new:n1', 'old:m3', 'old:m2']);
    expect(items[0]).toMatchObject({
      threadId: 'new',
      threadTitle: '新会话',
      provider: 'claudeAgent',
      model: 'claude-sonnet-4-6',
      text: '新回复',
      excerpt: '新回复',
    });
    expect(items[0]!.charCount).toBe(3);
  });

  it('filters replies by every whitespace-separated token across title, body and model', () => {
    const items = collectHistoryReplies(
      [thread({ threadId: 't1', title: '架构评审', providerInstanceId: 'codex', model: 'gpt-5.4' }), thread({ threadId: 't2', title: '周报', providerInstanceId: 'other', model: 'local' })],
      new Map<string, Message[]>([
        ['t1', [msg('a', 'assistant', '建议拆分模块并补充测试')]],
        ['t2', [msg('b', 'assistant', '本周完成交互优化')]],
      ]),
    );
    expect(filterHistoryReplies(items, '')).toHaveLength(2);
    expect(filterHistoryReplies(items, '拆分').map(i => i.id)).toEqual(['t1:a']);
    expect(filterHistoryReplies(items, '架构 测试').map(i => i.id)).toEqual(['t1:a']);
    expect(filterHistoryReplies(items, 'CODEX').map(i => i.id)).toEqual(['t1:a']);
    expect(filterHistoryReplies(items, '不存在')).toEqual([]);
  });

  it('caps total collected replies', () => {
    const many: Message[] = Array.from({ length: 150 }, (_, i) => msg(`m${i}`, 'assistant', `回复 ${i}`));
    const items = collectHistoryReplies([thread()], new Map([['th-1', many]]));
    expect(items).toHaveLength(100);
    expect(items[0]!.text).toBe('回复 149');
  });
});
