import { describe, expect, it } from 'vitest';
import type { CliThread } from '../src/t3/cli';
import type { Message } from '../src/t3/transcript';
import {
  MAX_EXCERPT_CHARS,
  buildReplyExcerpt,
  collectHistoryReplies,
  filterHistoryReplies,
} from '../src/ui/history-replies';
import { sanitizeMarkdownForInsertion } from '../src/ui/markdown';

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
  it('offers a streaming reply for insertion only after it is complete', () => {
    const partial = { ...msg('m2', 'assistant', 'Draft'), streaming: true };
    const messages = new Map([['th-1', [msg('m1', 'assistant', 'Earlier'), msg('q', 'user', 'Question'), partial]]]);

    expect(collectHistoryReplies([thread()], messages).map(item => item.text)).toEqual(['Earlier']);
    partial.streaming = false;
    partial.text = 'Draft complete';
    expect(collectHistoryReplies([thread()], messages).map(item => item.text)).toEqual(['Draft complete', 'Earlier']);
  });

  it('keeps significant Markdown whitespace for history copy and insertion', () => {
    const text = '    code\n    next  \n';
    const messages = new Map([['th-1', [msg('a', 'assistant', text), msg('b', 'assistant', ' \n\t')]]]);
    const items = collectHistoryReplies([thread()], messages);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ text, charCount: text.length, excerpt: 'code next' });
    expect(sanitizeMarkdownForInsertion(items[0].text).text).toBe(text);
  });

  it('applies the history insertion limit to the full reply including indentation', () => {
    const text = '    ' + 'x'.repeat(39_997);
    const [item] = collectHistoryReplies([thread()], new Map([['th-1', [msg('a', 'assistant', text)]]]));

    expect(sanitizeMarkdownForInsertion(item.text).inertFallback).toBe(true);
  });

  it('builds compact single-line excerpts capped at the configured length', () => {
    expect(buildReplyExcerpt('  hello\n\n  world  ')).toBe('hello world');
    const long = 'a'.repeat(MAX_EXCERPT_CHARS + 40);
    const excerpt = buildReplyExcerpt(long);
    expect(excerpt.length).toBeLessThanOrEqual(MAX_EXCERPT_CHARS);
    expect(excerpt.endsWith('…')).toBe(true);
    expect(buildReplyExcerpt('')).toBe('');
  });

  it('counts and excerpts replies by Unicode code points without splitting astral characters', () => {
    const atBoundary = 'a'.repeat(MAX_EXCERPT_CHARS - 2) + '😀z';
    expect(Array.from(atBoundary)).toHaveLength(MAX_EXCERPT_CHARS);
    expect(buildReplyExcerpt(atBoundary)).toBe(atBoundary);
    const [item] = collectHistoryReplies(
      [thread()],
      new Map([['th-1', [msg('a', 'assistant', '😀')]]]),
    );
    expect(item.charCount).toBe(1);
  });

  it('collects only non-empty assistant replies across non-archived threads, newest first', () => {
    const threads = [
      thread({ threadId: 'old', title: '旧会话', updatedAt: '2026-12-01T00:00:00Z' }),
      thread({ threadId: 'new', title: '新会话', providerInstanceId: 'claudeAgent', model: 'claude-sonnet-4-6', updatedAt: '2026-12-17T09:00:00Z' }),
      thread({ threadId: 'archived', title: '已归档', archived: true, updatedAt: '2026-12-18T00:00:00Z' }),
      thread({ threadId: 'missing', title: '无消息', updatedAt: '2026-12-16T00:00:00Z' }),
    ];
    const messages = new Map<string, Message[]>([
      ['old', [msg('m1', 'user', '问'), msg('m2', 'assistant', '旧回复一'), msg('u2', 'user', '追问'), msg('m3', 'assistant', '旧回复二')]],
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

  it('keeps a multi-part assistant reply together in history instead of splitting its paragraphs', () => {
    const messages = new Map<string, Message[]>([
      ['th-1', [
        msg('u1', 'user', '问'),
        msg('a1', 'assistant', '第一段'),
        msg('a2', 'assistant', '第二段'),
        msg('u2', 'user', '追问'),
        msg('a3', 'assistant', '第三段'),
      ]],
    ]);
    const items = collectHistoryReplies([thread()], messages);
    expect(items.map(item => item.id)).toEqual(['th-1:a3', 'th-1:a2']);
    expect(items.map(item => item.text)).toEqual(['第三段', '第一段\n\n第二段']);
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

  it('matches history replies and queries across Unicode normalization forms and full-width input', () => {
    const items = collectHistoryReplies(
      [thread({ title: 'Cafe\u0301 计划' })],
      new Map<string, Message[]>([['th-1', [msg('a', 'assistant', 'Use ＡＰＩ safely')]]]),
    );
    expect(filterHistoryReplies(items, 'CAFÉ').map(item => item.id)).toEqual(['th-1:a']);
    expect(filterHistoryReplies(items, 'api').map(item => item.id)).toEqual(['th-1:a']);
  });

  it('caps total collected replies', () => {
    const many: Message[] = Array.from({ length: 150 }, (_, i) => [
      msg(`u${i}`, 'user', `问 ${i}`),
      msg(`m${i}`, 'assistant', `回复 ${i}`),
    ]).flat();
    const items = collectHistoryReplies([thread()], new Map([['th-1', many]]));
    expect(items).toHaveLength(100);
    expect(items[0]!.text).toBe('回复 149');
  });
});
