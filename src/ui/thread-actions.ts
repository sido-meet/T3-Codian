import { supportsThreadAction, threadActionConfirmed, type SendMessageInput, type ThreadAction, type ThreadCapabilities } from '../t3/backend';
import type { CliThread } from '../t3/cli';
import { redactSensitiveText } from '../t3/rpc';
import { buildThreadMenuItems, type ThreadMenuItem } from './thread-menu-model';

interface ThreadActionResult {
  ok: boolean;
  error?: string;
}

type IsCurrent = () => boolean;

export type FollowUp = 'auto' | 'steer_active' | 'queue_after_active' | 'restart_active';

/** An explicit target must not be overridden by server-side delivery intent resolution. */
export function followUpDelivery(
  expectedRunId: string, type: FollowUp,
): Pick<SendMessageInput, 'expectedRunId' | 'dispatchMode' | 'deliveryIntent' | 'explicitQueue'> {
  if (type === 'auto') return { expectedRunId, deliveryIntent: 'auto', dispatchMode: { type: 'start_immediately' } };
  if (type === 'queue_after_active') return { expectedRunId, explicitQueue: true, dispatchMode: { type } };
  return { expectedRunId, dispatchMode: { type, targetRunId: expectedRunId } };
}

export function createThreadActionsController(input: {
  capabilities: () => ThreadCapabilities;
  manage: (thread: CliThread, action: ThreadAction) => Promise<void>;
  refresh: (threadId: string, current: IsCurrent, automatic: boolean) => Promise<CliThread | undefined>;
  changed?: () => void;
}) {
  const pending = new Map<string, IsCurrent>();
  const isPending = (id: string) => Boolean(pending.get(id)?.());
  const items = (thread: CliThread) => buildThreadMenuItems(thread, input.capabilities(), isPending(thread.threadId));

  async function execute(
    thread: CliThread, action: ThreadAction, current: IsCurrent = () => true, automatic = false,
  ): Promise<ThreadActionResult> {
    if (!current()) return { ok: false };
    if (thread.archived || !thread.projectId || !supportsThreadAction(input.capabilities(), action.type)) {
      return { ok: false, error: '当前连接不支持该会话操作。' };
    }
    const id = thread.threadId;
    if (isPending(id)) return { ok: false, error: '该会话操作正在执行。' };
    pending.set(id, current);
    try {
      input.changed?.();
      await input.manage(thread, action);
      if (!current()) return { ok: false };
      const projection = await input.refresh(id, current, automatic);
      if (!current()) return { ok: false };
      if (!threadActionConfirmed(thread, projection, action)) {
        return { ok: false, error: '会话操作已发送，但服务端投影尚未确认，请稍后重试。' };
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error: redactSensitiveText(error instanceof Error ? error.message : '会话操作失败。') };
    } finally {
      // A reconnect may already have started a new action for the same thread.
      if (pending.get(id) === current) pending.delete(id);
      if (current()) input.changed?.();
    }
  }

  function fromMenu(thread: CliThread, item: ThreadMenuItem, current: IsCurrent) {
    const action: ThreadAction = item.id === 'snooze'
      ? { type: 'snooze', snoozedUntil: new Date(Date.now() + 86_400_000).toISOString() }
      : { type: item.id };
    return execute(thread, action, current);
  }

  return { items, isPending, pendingIds: () => [...pending.keys()].filter(isPending), execute, fromMenu };
}
