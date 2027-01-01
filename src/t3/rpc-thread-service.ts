import { randomUUID } from 'node:crypto';
import {
  supportsThreadAction, threadActionConfirmed,
  type ApprovalResponseInput, type BackendModelSelection, type OlderSettledPage, type RuntimeRequestItem,
  type SendMessageInput, type ThreadAction,
} from './backend';
import type { CliThread } from './cli';
import { LifecycleSupersededError } from './lifecycle';
import { parseApprovalDiff, parseOlderSettledPage, parseThreadSnapshot } from './protocol-v2';
import { record, redactSensitiveText } from './rpc';
import type { RpcSubscriptions } from './rpc-subscriptions';
import type { RpcTransport } from './rpc-transport';

const PENDING_THREAD_IDENTITY_MESSAGE = '待确认消息属于另一 T3 服务或项目，已阻止重试。';

export class UncertainWriteError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'UncertainWriteError';
  }
}

interface PendingCreateThread {
  threadId: string;
  projectId: string;
  origin: string;
  environmentId: string;
  createCommitted: boolean;
}

function isTransportFailure(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.includes('连接') || msg.includes('发送') || msg.includes('超时') || msg.includes('中断');
}

function toWireModelSelection(sel: BackendModelSelection): Record<string, unknown> {
  return {
    instanceId: sel.instanceId,
    model: sel.model,
    ...(sel.options && sel.options.length > 0 ? { options: sel.options } : {}),
  };
}

export function buildMessageDispatchCommand(input: Omit<SendMessageInput, 'projectId'>, threadId: string) {
  return {
    type: 'message.dispatch',
    commandId: input.commandId,
    threadId,
    messageId: input.messageId,
    text: input.text,
    attachments: [],
    ...(input.modelSelection ? { modelSelection: toWireModelSelection(input.modelSelection) } : {}),
    dispatchMode: input.dispatchMode ?? { type: 'start_immediately' },
    ...(input.deliveryIntent ? { deliveryIntent: input.deliveryIntent } : {}),
    ...(input.explicitQueue ? { explicitQueue: true } : {}),
    createdBy: 'user',
    creationSource: 'web',
  };
}

export function buildThreadStopCommand(threadId: string, commandId: string, runId?: string) {
  return runId
    ? { type: 'run.interrupt', threadId, commandId, runId, holdQueue: true, reason: 'Interrupted' }
    : { type: 'thread.stop', threadId, commandId, reason: 'Stopped' };
}

/** Thread queries and idempotent commands share the same live connection and projection. */
export class RpcThreadService {
  private readonly pendingCreateThreads = new Map<string, PendingCreateThread>();
  private readonly randomId: () => string;

  readonly #transport: RpcTransport;
  readonly #streams: RpcSubscriptions;

  constructor(transport: RpcTransport, streams: RpcSubscriptions) {
    this.#transport = transport;
    this.#streams = streams;
    this.randomId = transport.options.randomId ?? randomUUID;
  }

  getConnectionIdentity() {
    return this.#transport.getConnectionIdentity(this.#streams.resolvedProjectId);
  }

  async selectRemoteProject(projectId: string): Promise<void> {
    const previous = this.#streams.resolvedProjectId;
    await this.#streams.selectRemoteProject(projectId);
    if (previous !== this.#streams.resolvedProjectId) this.pendingCreateThreads.clear();
  }

  listThreads(projectId: string, expectedEpoch = this.#transport.epoch): Promise<CliThread[]> {
    return this.#streams.readThreads(projectId, expectedEpoch);
  }

  async loadOlderThreads(input: { before: string; threadId?: string; limit?: number }): Promise<OlderSettledPage> {
    const rpc = this.#transport.rpc;
    const projectId = this.#streams.resolvedProjectId;
    if (!rpc) throw new Error('T3 RPC 尚未建立连接。');
    if (!projectId) throw new Error('尚未解析当前 T3 项目，无法加载更早会话。');
    const epoch = this.#transport.epoch;
    const attempt = this.#transport.attempt;
    const prev = this.#streams.olderSettledInfo;
    let cursor = prev;
    const assertCurrent = () => {
      this.#transport.assertCurrent(epoch, attempt);
      if (rpc !== this.#transport.rpc || projectId !== this.#streams.resolvedProjectId || prev !== this.#streams.olderSettledInfo) {
        throw new LifecycleSupersededError();
      }
    };
    const read = async (settledAt: string, threadId: string | undefined, limit: number) => {
      const result = await rpc.request('orchestration.getOlderSettledThreads', {
        before: { settledAt, ...(threadId ? { threadId } : {}) },
        projectIds: [projectId],
        limit,
      }).result;
      return parseOlderSettledPage(result, projectId);
    };
    const limit = Math.max(1, Math.min(50, Math.floor(input.limit ?? 20)));
    const page = await read(input.before, input.threadId, limit);
    assertCurrent();
    if (prev) {
      const last = page.threads.at(-1);
      const before = last?.settledAt ?? prev.before;
      const threadId = last?.threadId ?? prev.threadId;
      // Failed count refreshes can fall back to an estimate only for the same cursor.
      const remaining = last ? await read(before, threadId, 0).catch(() => undefined) : undefined;
      assertCurrent();
      const counts = remaining?.counts ?? prev.counts.map(c => c.projectId === projectId
        ? { ...c, count: last ? Math.max(0, c.count - page.threads.length) : 0 }
        : c);
      cursor = {
        before, ...(threadId ? { threadId } : {}), counts,
        firstPageSequence: prev.firstPageSequence ?? page.snapshotSequence,
        asOfSequence: remaining?.snapshotSequence || page.snapshotSequence,
      };
    }
    this.#streams.applyPage(page, cursor);
    return page;
  }

  getPendingThreadIdForCommand(commandId: string): string | undefined {
    return this.pendingCreateThreads.get(commandId)?.threadId;
  }

  async inspectPendingWrite(
    threadId: string,
    messageId: string,
  ): Promise<'committed' | 'thread-only' | 'missing' | 'unknown'> {
    try {
      const res = await this.#transport.httpRequest(
        `/api/orchestration/threads/${encodeURIComponent(threadId)}/bounded?compactTurnItems=1&deferWork=1`,
        { isOrchestration: true },
      );
      if (res.status === 404) return 'missing';
      if (!res.ok) return 'unknown';
      const parsed = parseThreadSnapshot(res.body, threadId);
      return parsed.detail.messages.some(m => m.id === messageId) ? 'committed' : 'thread-only';
    } catch {
      return 'unknown';
    }
  }

  async hasMessageOnServer(threadId: string, messageId: string): Promise<boolean> {
    return (await this.inspectPendingWrite(threadId, messageId)) === 'committed';
  }

  private async dispatchCommand(
    command: Record<string, unknown>,
    markUncertainOnTransportError = false,
    expected?: { epoch: number; attempt: number },
  ): Promise<{ sequence?: number }> {
    if (expected) this.#transport.assertCurrent(expected.epoch, expected.attempt);
    const rpc = this.#transport.rpc;
    if (!rpc) {
      const msg = 'T3 WebSocket 连接已断开，无法执行写操作。';
      throw markUncertainOnTransportError ? new UncertainWriteError(msg) : new Error(msg);
    }
    try {
      const res = record(await rpc.request('orchestration.dispatchCommand', command).result);
      return typeof res.sequence === 'number' ? { sequence: res.sequence } : {};
    } catch (error) {
      const cleanMsg = redactSensitiveText(error instanceof Error ? error.message : 'T3 指令执行失败。');
      if (error instanceof Error) error.message = cleanMsg;
      if (markUncertainOnTransportError && isTransportFailure(error)) {
        throw new UncertainWriteError(cleanMsg || '发送状态未知，请勿自动重发。', { cause: error });
      }
      throw new Error(cleanMsg, { cause: error });
    }
  }

  private assertThreadWriteCurrent(
    threadId: string,
    activeRunId?: string,
    allowPendingCreate = false,
    requireSynchronizedDetail = true,
  ) {
    const projectId = this.#streams.resolvedProjectId;
    const detail = this.#transport.options.store?.getSnapshot().activeThreadDetails.get(threadId);
    const currentThread = this.#streams.currentThread(threadId);
    const pendingCreate = [...this.pendingCreateThreads.values()].find(pending => pending.threadId === threadId);
    const threadProjectId = detail?.thread.projectId ?? currentThread?.projectId;
    const strict = requireSynchronizedDetail || activeRunId !== undefined;

    if (!projectId) throw new Error('项目尚未同步，请稍后重试。');
    if (detail) {
      if ((!detail.synchronized && strict)
        || (threadProjectId !== projectId && (strict || threadProjectId !== undefined))) {
        throw new Error('会话尚未同步，请稍后重试。');
      }
    } else if (!currentThread && !(allowPendingCreate && pendingCreate?.projectId === projectId)) {
      throw new Error('会话已变化，请重试。');
    }
    if (activeRunId && (!detail || detail.activeRunId !== activeRunId)) {
      throw new Error('当前运行已变化，请等待会话同步后重试。');
    }
    return detail;
  }

  private beginThreadWrite(
    threadId: string,
    activeRunId?: string,
    allowPendingCreate = false,
    requireSynchronizedDetail = true,
  ) {
    const epoch = this.#transport.epoch;
    const attempt = this.#transport.attempt;
    const detail = this.assertThreadWriteCurrent(threadId, activeRunId, allowPendingCreate, requireSynchronizedDetail);
    this.#transport.assertCurrent(epoch, attempt);
    return { epoch, attempt, detail };
  }

  async sendMessage(input: SendMessageInput): Promise<{ threadId: string; runId?: string; sequence?: number }> {
    const epoch = this.#transport.epoch;
    const attempt = this.#transport.attempt;
    const initialProject = this.#streams.resolvedProjectId;
    const assertCurrent = () => {
      this.#transport.assertCurrent(epoch, attempt);
      if (initialProject !== this.#streams.resolvedProjectId) throw new LifecycleSupersededError();
    };
    const projectId = input.projectId.trim() || initialProject;
    if (projectId && projectId !== initialProject) throw new Error(PENDING_THREAD_IDENTITY_MESSAGE);
    if (!projectId) {
      throw new Error(this.#transport.remote
        ? '远程 T3 Code 服务端未匹配到当前知识库项目；请在本地 T3 Code 中打开并添加当前知识库目录。'
        : '当前知识库目录尚未在 T3 Code 中添加为项目，请先在 T3 Code 中打开并添加当前知识库目录。');
    }

    let threadId = input.threadId?.trim();
    if (!threadId) {
      const existingPending = this.pendingCreateThreads.get(input.commandId);
      const currentIdentity = this.getConnectionIdentity();
      let createCommitted = false;
      if (existingPending) {
        if (!currentIdentity
          || existingPending.origin !== currentIdentity.origin
          || existingPending.environmentId !== currentIdentity.environmentId
          || existingPending.projectId !== currentIdentity.projectId
          || existingPending.projectId !== projectId) {
          throw new Error(PENDING_THREAD_IDENTITY_MESSAGE);
        }
        threadId = existingPending.threadId;
        createCommitted = existingPending.createCommitted;
      } else {
        threadId = this.randomId();
        if (!currentIdentity) throw new Error('尚未建立 T3 RPC 服务身份，无法创建会话。');
        this.pendingCreateThreads.set(input.commandId, {
          threadId,
          projectId,
          origin: currentIdentity.origin,
          environmentId: currentIdentity.environmentId,
          createCommitted: false,
        });
      }
      if (!createCommitted) {
        const fallbackModel = this.#transport.options.getSettings();
        const wireSel = input.modelSelection
          ? toWireModelSelection(input.modelSelection)
          : { instanceId: fallbackModel.provider, model: fallbackModel.model };
        const title = (input.title ?? input.text).trim().replace(/\s+/g, ' ').slice(0, 80) || '新会话';
        await this.dispatchCommand({
          type: 'thread.create',
          commandId: `${input.commandId}:create`,
          threadId,
          projectId,
          title,
          modelSelection: wireSel,
          runtimeMode: input.runtimeMode ?? 'approval-required',
          interactionMode: input.interactionMode ?? 'default',
          branch: null,
          worktreePath: null,
          createdBy: 'user',
          creationSource: 'web',
        }, true, { epoch, attempt });
        const pending = this.pendingCreateThreads.get(input.commandId);
        if (pending?.threadId === threadId) pending.createCommitted = true;
      }
      if (input.onThreadReady) {
        assertCurrent();
        try {
          await input.onThreadReady(threadId);
        } catch (error) {
          if (error instanceof LifecycleSupersededError) {
            this.pendingCreateThreads.delete(input.commandId);
            throw error;
          }
          // Best-effort pre-dispatch subscription; send() attaches if stream was not opened.
        }
      }
    }

    assertCurrent();
    const detail = this.#transport.options.store?.getSnapshot().activeThreadDetails.get(threadId);
    const mode = input.dispatchMode;
    const target = mode && 'targetRunId' in mode ? mode.targetRunId : input.expectedRunId;
    if (target && (!detail?.synchronized || detail.activeRunId !== target)) {
      throw new Error('当前运行已变化，请核对后重新发送。');
    }
    const result = await this.dispatchCommand(buildMessageDispatchCommand(input, threadId), true, { epoch, attempt });
    this.pendingCreateThreads.delete(input.commandId);
    return { threadId, ...(result.sequence !== undefined ? { sequence: result.sequence } : {}) };
  }

  async stopThread(threadId: string, commandId: string, activeRunId?: string): Promise<void> {
    const { epoch, attempt, detail } = this.beginThreadWrite(threadId, activeRunId, false, false);
    if (this.#transport.serverCapabilities.threadStop === true) {
      await this.dispatchCommand(buildThreadStopCommand(threadId, commandId), false, { epoch, attempt });
      return;
    }

    const runId = activeRunId ?? detail?.activeRunId;
    if (!runId) throw new Error('当前没有可中断的活动运行 ID。');
    if (this.#transport.serverCapabilities.threadForceStop === true) {
      const rpc = this.#transport.rpc;
      if (!rpc) throw new Error('T3 WebSocket 连接已断开，无法执行停止操作。');
      try {
        await rpc.request('orchestration.forceStopThread', { threadId, runId }).result;
      } catch (error) {
        const cleanMsg = redactSensitiveText(error instanceof Error ? error.message : 'T3 停止操作失败。');
        throw new Error(cleanMsg, { cause: error });
      }
      this.#transport.assertCurrent(epoch, attempt);
      return;
    }
    throw new Error('停止能力不可用。');
  }

  async setModelSelection(threadId: string, commandId: string, selection: BackendModelSelection): Promise<void> {
    const { epoch, attempt } = this.beginThreadWrite(threadId);
    await this.dispatchCommand({
      type: 'thread.model-selection.set',
      commandId,
      threadId,
      modelSelection: toWireModelSelection(selection),
    }, false, { epoch, attempt });
  }

  async setRuntimeMode(threadId: string, commandId: string, runtimeMode: string): Promise<void> {
    const { epoch, attempt } = this.beginThreadWrite(threadId);
    await this.dispatchCommand({
      type: 'thread.runtime-mode.set',
      commandId,
      threadId,
      runtimeMode,
    }, false, { epoch, attempt });
  }

  async setInteractionMode(threadId: string, commandId: string, mode: 'default' | 'plan'): Promise<void> {
    const { epoch, attempt } = this.beginThreadWrite(threadId);
    await this.dispatchCommand({
      type: 'thread.interaction-mode.set',
      commandId,
      threadId,
      interactionMode: mode,
    }, false, { epoch, attempt });
  }

  async manageThread(thread: CliThread, commandId: string, action: ThreadAction): Promise<void> {
    const { threadId, projectId } = thread;
    // The published list can still contain the previous project during asynchronous path resolution.
    if (!projectId || projectId !== this.#streams.resolvedProjectId || thread.archived
      || this.#streams.currentThread(threadId) !== thread) {
      throw new Error('会话已变化，请重试。');
    }
    if (!supportsThreadAction(this.#transport.capabilities, action.type)) throw new Error('当前 T3 服务不支持此会话操作。');
    const command: Record<string, unknown> = { type: `thread.${action.type}`, commandId, threadId };
    switch (action.type) {
      case 'snooze': {
        const wakeAt = Date.parse(action.snoozedUntil);
        if (!Number.isFinite(wakeAt) || wakeAt <= Date.now()) throw new Error('稍后处理时间必须晚于当前时间。');
        command.snoozedUntil = new Date(wakeAt).toISOString();
        break;
      }
      case 'unsnooze':
      case 'unsettle':
        command.reason = 'user';
        break;
      case 'settle':
        if (thread.latestRunId) command.expectedLatestRunId = thread.latestRunId;
        break;
      case 'visit':
      case 'mark-unread':
        if (!thread.latestRunCompletedAt) throw new Error('会话暂无已完成的回复。');
        if (action.type === 'visit') command.visitedAt = thread.latestRunCompletedAt;
        break;
    }
    const epoch = this.#transport.epoch;
    const attempt = this.#transport.attempt;
    const revision = this.#streams.projectRevision;
    const current = () => this.#transport.isCurrent(epoch, attempt) && revision === this.#streams.projectRevision;
    try {
      const { sequence } = await this.dispatchCommand(command, true, { epoch, attempt });
      const store = this.#transport.options.store;
      const projected = () => {
        if (!current()) return true;
        const row = this.#streams.currentThread(threadId, sequence);
        return (sequence !== undefined || row !== thread) && threadActionConfirmed(thread, row, action);
      };
      if (store && !projected()) {
        // The RPC receipt and shell stream can arrive in either order.
        await new Promise<void>((resolve, reject) => {
          const unsubscribe = store.subscribe(() => {
            if (!projected()) return;
            unsubscribe();
            this.#transport.clearTimer(timer);
            resolve();
          });
          const timer = this.#transport.setTimer(() => {
            unsubscribe();
            reject(new UncertainWriteError('T3 已接收，列表未同步。'));
          }, 5000);
        });
      }
    } catch (error) {
      if (!current()) throw new LifecycleSupersededError();
      throw error;
    }
    if (!current()) throw new LifecycleSupersededError();
  }

  async setThreadTag(threadId: string, commandId: string, tag: string, tagged: boolean): Promise<void> {
    const { epoch, attempt } = this.beginThreadWrite(threadId, undefined, true);
    const clean = tag.trim();
    const hasControlChar = [...clean].some(ch => {
      const code = ch.charCodeAt(0);
      return code < 0x20 || code === 0x7f;
    });
    if (!clean || clean.length > 64 || hasControlChar) {
      throw new Error('T3 会话标签必须为单行且不超过 64 字符。');
    }
    await this.dispatchCommand({
      type: 'thread.tag.set',
      commandId,
      threadId,
      tag: clean,
      tagged,
    }, false, { epoch, attempt });
  }

  private pendingApproval(threadId: string, requestId: string): RuntimeRequestItem | undefined {
    const detail = this.#transport.options.store?.getSnapshot().activeThreadDetails.get(threadId);
    if (!detail?.synchronized || detail.thread.threadId !== threadId || !this.#streams.resolvedProjectId
      || detail.thread.projectId !== this.#streams.resolvedProjectId) return;
    return detail.runtimeRequests.find(r => r.threadId === threadId && r.id === requestId && r.status === 'pending');
  }

  async loadApprovalDiff(request: RuntimeRequestItem): Promise<string | undefined> {
    const { rpc, epoch, attempt } = this.#transport;
    const { threadId, id, filePreview } = request;
    const project = this.#streams.resolvedProjectId;
    if (!rpc || !filePreview) return;
    const expected = JSON.stringify(request);
    const isCurrent = () => this.#streams.resolvedProjectId === project && this.#transport.isCurrent(epoch, attempt)
      && this.#transport.rpc === rpc && !rpc.isClosed && JSON.stringify(this.pendingApproval(threadId, id)) === expected;
    if (!isCurrent()) return;
    const result = await rpc.request('orchestration.getTurnItem', { threadId, itemId: filePreview.id }).result;
    if (isCurrent()) return parseApprovalDiff(result, threadId, filePreview);
  }

  async respondRuntimeRequest(input: ApprovalResponseInput): Promise<void> {
    const epoch = this.#transport.epoch;
    const attempt = this.#transport.attempt;
    const cachedReq = this.pendingApproval(input.threadId, input.requestId);
    if (!cachedReq) {
      throw new Error('审批请求已过期或尚未完成同步，请等待会话恢复后重试。');
    }
    const trimmedFeedback = input.feedback?.trim();
    const allowFeedback = Boolean(trimmedFeedback && cachedReq.supportsFeedback && input.decision === 'decline');
    this.#transport.assertCurrent(epoch, attempt);
    await this.dispatchCommand({
      type: 'runtime-request.respond',
      commandId: input.commandId,
      threadId: input.threadId,
      requestId: input.requestId,
      ...(input.decision ? { decision: input.decision } : {}),
      ...(allowFeedback ? { feedback: trimmedFeedback } : {}),
      ...(input.answers ? { answers: input.answers } : {}),
    }, false, { epoch, attempt });
  }
}
