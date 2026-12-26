import { describe, expect, it } from 'vitest';
import {
  LifecycleSupersededError,
  createLifecycleGeneration,
  createRequestLifecycle,
  createRequestToken,
  isCurrentGeneration,
  isCurrentRequest,
  reduceRequestLifecycle,
  type RequestLifecycleEvent,
} from '../src/t3/lifecycle';

describe('session lifecycle primitives', () => {
  it('creates monotonically increasing generations and rejects stale generations', () => {
    const first = createLifecycleGeneration(0);
    const second = createLifecycleGeneration(first);

    expect(first).toBe(1);
    expect(second).toBe(2);
    expect(isCurrentGeneration(second, second)).toBe(true);
    expect(isCurrentGeneration(second, first)).toBe(false);
  });

  it('matches request tokens by generation, thread, and request id', () => {
    const current = createRequestToken(4, 'thread-1', 'request-1', 'message-1');

    expect(isCurrentRequest(current, createRequestToken(4, 'thread-1', 'request-1', 'message-1'))).toBe(true);
    expect(isCurrentRequest(current, createRequestToken(3, 'thread-1', 'request-1', 'message-1'))).toBe(false);
    expect(isCurrentRequest(current, createRequestToken(4, 'thread-2', 'request-1', 'message-1'))).toBe(false);
    expect(isCurrentRequest(current, createRequestToken(4, 'thread-1', 'request-2', 'message-1'))).toBe(false);
    expect(isCurrentRequest(current, createRequestToken(4, 'thread-1', 'request-1', 'message-2'))).toBe(false);
  });

  it('reduces the request lifecycle and ignores events from a different token', () => {
    const token = createRequestToken(1, 'thread-1', 'request-1', 'message-1');
    const otherToken = createRequestToken(1, 'thread-1', 'request-2', 'message-2');
    let state = createRequestLifecycle(token);

    const send = (type: RequestLifecycleEvent['type'], eventToken = token) => {
      state = reduceRequestLifecycle(state, { type, token: eventToken });
    };

    send('sending');
    expect(state.status).toBe('sending');
    send('uncertain');
    expect(state.status).toBe('uncertain');
    send('sending');
    expect(state.status).toBe('sending');
    send('committed', otherToken);
    expect(state.status).toBe('sending');
    send('committed');
    expect(state.status).toBe('committed');
    send('failed');
    expect(state.status).toBe('committed');
  });

  it('keeps terminal transitions idempotent and exposes a superseded error', () => {
    const token = createRequestToken(1, undefined, 'request-1', 'message-1');
    const state = createRequestLifecycle(token);
    const committed = reduceRequestLifecycle(state, { type: 'committed', token });

    expect(reduceRequestLifecycle(committed, { type: 'committed', token })).toBe(committed);
    expect(new LifecycleSupersededError()).toBeInstanceOf(Error);
    expect(new LifecycleSupersededError().name).toBe('LifecycleSupersededError');
  });
});
