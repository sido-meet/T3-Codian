import { describe, expect, it, vi } from 'vitest';
import type { CliThread } from '../src/t3/cli';
import { createThreadActionsController } from '../src/ui/thread-actions';

const thread: CliThread = {
  threadId: 'thread-1',
  projectId: 'project-1',
  title: 'Thread',
  status: 'idle',
};

describe('thread-actions', () => {
  it('checks project, thread and run before confirming the updated projection', async () => {
    const target = { ...thread, latestRunId: 'first' };
    for (const other of [{ projectId: 'elsewhere' }, { threadId: 'wrong' }, { latestRunId: 'second' }]) {
      const controller = createThreadActionsController({
        capabilities: () => ({ threadSettlement: true }),
        manage: async () => undefined,
        refresh: async () => ({ ...target, ...other, settled: true }),
      });
      const result = await controller.execute(target, { type: 'settle' });
      expect(result.ok).toBe(false);
    }
  });

  it('redacts server errors before returning them to the menu', async () => {
    const controller = createThreadActionsController({
      capabilities: () => ({ threadPinning: true }),
      manage: async () => { throw new Error('Authorization: Bearer test-private-value'); },
      refresh: async () => undefined,
    });
    const result = await controller.execute(thread, { type: 'pin' });
    expect(result.ok).toBe(false);
    expect(result.error).not.toContain('test-private-value');
  });

  it('rejects unsupported actions before calling the backend', async () => {
    const manage = vi.fn(async () => undefined);
    const controller = createThreadActionsController({ capabilities: () => ({}), manage, refresh: async () => undefined });

    const result = await controller.execute(thread, { type: 'pin' });

    expect(result).toEqual({ ok: false, error: '当前连接不支持该会话操作。' });
    expect(manage).not.toHaveBeenCalled();
  });

  it('serializes a pending action and confirms the refreshed projection', async () => {
    const manage = vi.fn(async () => undefined);
    const refresh = vi.fn(async () => ({ ...thread, pinned: true }));
    const controller = createThreadActionsController({
      manage,
      refresh,
      capabilities: () => ({ threadPinning: true }),
    });

    const first = controller.execute(thread, { type: 'pin' });
    const second = controller.execute(thread, { type: 'pin' });
    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(secondResult).toEqual({ ok: false, error: '该会话操作正在执行。' });
    expect(firstResult).toEqual({ ok: true });
    expect(manage).toHaveBeenCalledTimes(1);
  });

  it('returns a recoverable error and clears pending state when the backend fails', async () => {
    const controller = createThreadActionsController({
      capabilities: () => ({ threadPinning: true }),
      manage: async () => { throw new Error('server unavailable'); },
      refresh: async () => thread,
    });

    await expect(controller.execute(thread, { type: 'pin' })).resolves.toEqual({
      ok: false,
      error: 'server unavailable',
    });
    expect(controller.isPending(thread.threadId)).toBe(false);
  });

  it('does not treat a partial projection as confirmation for reverse actions', async () => {
    const manage = vi.fn(async () => undefined);
    const controller = createThreadActionsController({
      capabilities: () => ({ threadPinning: true }),
      manage,
      refresh: async () => ({ threadId: thread.threadId, projectId: thread.projectId, title: thread.title, status: 'idle' }),
    });

    await expect(controller.execute({ ...thread, pinned: true }, { type: 'unpin' })).resolves.toEqual({
      ok: false,
      error: '会话操作已发送，但服务端投影尚未确认，请稍后重试。',
    });
    expect(manage).toHaveBeenCalledTimes(1);
  });
});
