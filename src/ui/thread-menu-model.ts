import { supportsThreadAction, type ThreadAction, type ThreadCapabilities } from '../t3/backend';
import type { CliThread } from '../t3/cli';
import { ACTIVE_THREAD_STATUSES, threadWakeTime } from './sidebar-model';

export interface ThreadMenuItem {
  id: ThreadAction['type'];
  label: string;
  icon: string;
  disabled?: boolean;
}

export function buildThreadMenuItems(
  thread: CliThread,
  caps: ThreadCapabilities,
  pending: boolean,
): ThreadMenuItem[] {
  if (thread.archived) return [];
  const items: ThreadMenuItem[] = [];
  const add = (id: ThreadAction['type'], label: string, icon: string, blocked = false) => {
    if (thread.projectId && supportsThreadAction(caps, id)) {
      items.push({ id, label, icon, disabled: pending || blocked });
    }
  };
  const waiting = Boolean(thread.pendingRequestCount);
  if (thread.pinned) add('unpin', '取消置顶', 'pin-off');
  else add('pin', '置顶', 'pin');
  if (thread.snoozedUntil ? threadWakeTime(thread) : thread.snoozed) add('unsnooze', '立即唤醒', 'alarm-clock');
  else add('snooze', '稍后处理（24 小时）', 'clock', waiting);
  if (thread.settled) add('unsettle', '重新打开', 'rotate-ccw');
  else add('settle', '标记为已完成', 'circle-check', waiting || ACTIVE_THREAD_STATUSES.has(thread.status));
  if (thread.latestRunCompletedAt) {
    if (thread.unread) add('visit', '标记已读', 'mail-open');
    else add('mark-unread', '标记未读', 'mail');
  }
  return items;
}
