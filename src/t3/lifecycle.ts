export type RequestStatus = 'idle' | 'sending' | 'uncertain' | 'committed' | 'cancelled' | 'failed';

export interface RequestToken {
  generation: number;
  threadId?: string;
  requestId: string;
  messageId: string;
}

export interface RequestLifecycleState {
  token: RequestToken;
  status: RequestStatus;
}

export type RequestLifecycleEvent = {
  type: Exclude<RequestStatus, 'idle'>;
  token: RequestToken;
};

export class LifecycleSupersededError extends Error {
  constructor(message = '生命周期操作已被更新的操作替代。', options?: ErrorOptions) {
    super(message, options);
    this.name = 'LifecycleSupersededError';
  }
}

export function createLifecycleGeneration(previous: number): number {
  return previous + 1;
}

export function isCurrentGeneration(current: number, candidate: number): boolean {
  return current === candidate;
}

export function createRequestToken(
  generation: number,
  threadId: string | undefined,
  requestId: string,
  messageId: string,
): RequestToken {
  return { generation, ...(threadId ? { threadId } : {}), requestId, messageId };
}

export function isCurrentRequest(current: RequestToken, candidate: RequestToken): boolean {
  return current.generation === candidate.generation
    && current.threadId === candidate.threadId
    && current.requestId === candidate.requestId
    && current.messageId === candidate.messageId;
}

export function createRequestLifecycle(token: RequestToken): RequestLifecycleState {
  return { token, status: 'idle' };
}

function canTransition(from: RequestStatus, to: RequestStatus): boolean {
  if (from === 'idle') return to === 'sending';
  if (from === 'sending') return to === 'committed' || to === 'uncertain' || to === 'cancelled' || to === 'failed';
  if (from === 'uncertain') return to === 'sending' || to === 'committed' || to === 'cancelled' || to === 'failed';
  return false;
}

export function reduceRequestLifecycle(
  state: RequestLifecycleState,
  event: RequestLifecycleEvent,
): RequestLifecycleState {
  if (!isCurrentRequest(state.token, event.token) || !canTransition(state.status, event.type)) return state;
  return { ...state, status: event.type };
}
