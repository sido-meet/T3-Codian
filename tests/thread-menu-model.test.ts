import { describe, expect, it } from 'vitest';
import type { CliThread } from '../src/t3/cli';
import { buildThreadMenuItems } from '../src/ui/thread-menu-model';

const thread: CliThread = {
  threadId: 'thread-1',
  projectId: 'project-1',
  title: '研究会话',
  status: 'idle',
  latestRunCompletedAt: '2026-12-29T12:00:00Z',
};
const caps = { threadPinning: true, threadSnooze: true, threadSettlement: true, threadVisitedTracking: true };

describe('thread menu model', () => {
  it('chooses inverse actions from projected values and names the snooze duration before dispatch', () => {
    const items = buildThreadMenuItems(thread, caps, false);
    expect(items.map(item => item.id)).toEqual(['pin', 'snooze', 'settle', 'mark-unread']);
    expect(items.find(item => item.id === 'snooze')?.label).toContain('24 小时');
    expect(items.find(item => item.id === 'settle')?.label).toBe('标记为已完成');
    const organized = { ...thread, pinned: true, snoozed: true, settled: true, unread: true };
    expect(buildThreadMenuItems(organized, caps, false).map(item => item.id))
      .toEqual(['unpin', 'unsnooze', 'unsettle', 'visit']);
  });

  it('omits unadvertised operations, unavailable read state, archived targets and desktop-only actions', () => {
    expect(buildThreadMenuItems(thread, {}, false)).toEqual([]);
    const old = { ...thread, latestRunCompletedAt: undefined };
    expect(buildThreadMenuItems(old, { ...caps, threadSnooze: false }, false).map(item => item.id))
      .toEqual(['pin', 'settle']);
    expect(buildThreadMenuItems({ ...thread, archived: true }, caps, false)).toEqual([]);
    expect(buildThreadMenuItems({ ...thread, projectId: undefined }, caps, false)).toEqual([]);
  });

  it('prevents settling a live run and snoozing a pending approval while allowing pin and copy', () => {
    const disabled = (t: CliThread, busy = false) => buildThreadMenuItems(t, caps, busy)
      .filter(item => item.disabled).map(item => item.id);
    expect(disabled({ ...thread, status: 'running' })).toEqual(['settle']);
    expect(disabled({ ...thread, pendingRequestCount: 1 })).toEqual(['snooze', 'settle']);
    expect(disabled(thread, true)).toEqual(['pin', 'snooze', 'settle', 'mark-unread']);
  });

  it('offers snooze again when a cached deadline has passed without another shell update', () => {
    const cached = { ...thread, snoozed: true, snoozedUntil: new Date(Date.now() - 1000).toISOString() };
    expect(buildThreadMenuItems(cached, caps, false).map(item => item.id)).toContain('snooze');
  });
});
