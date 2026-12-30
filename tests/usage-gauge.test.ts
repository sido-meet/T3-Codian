import { afterEach, describe, expect, it, vi } from 'vitest';
import { updateUsageGauge } from '../src/ui/usage-gauge';

interface Stroke { style: unknown; start?: number; end?: number; }

interface FakeCanvas {
  el: HTMLCanvasElement;
  strokes: Stroke[];
  rafCallbacks: Map<number, FrameRequestCallback>;
  deliverFrame(time: number): void;
}

function createCanvas(options: { frames?: boolean } = {}): FakeCanvas {
  const strokes: Stroke[] = [];
  let lastArc: { start: number; end: number } | undefined;
  const attributes = new Map<string, string>();
  const rafCallbacks = new Map<number, FrameRequestCallback>();
  let rafId = 0;

  const gradient = { addColorStop: () => undefined };
  const ctx = {
    lineCap: '',
    lineWidth: 0,
    strokeStyle: '',
    setTransform: () => undefined,
    clearRect: () => undefined,
    beginPath: () => undefined,
    arc: (_x: number, _y: number, _r: number, start: number, end: number) => { lastArc = { start, end }; },
    stroke: () => { strokes.push({ style: ctx.strokeStyle, ...lastArc }); },
    createConicGradient: () => gradient,
  };

  const fakeWindow = {
    cancelAnimationFrame: (id: number) => { rafCallbacks.delete(id); },
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      rafId += 1;
      if (options.frames !== false) rafCallbacks.set(rafId, cb);
      return rafId;
    },
    setTimeout: (cb: () => void, ms: number) => globalThis.setTimeout(cb, ms) as unknown as number,
    clearTimeout: (id: number) => { globalThis.clearTimeout(id); },
    performance: { now: () => 0 },
    matchMedia: () => ({ matches: false }),
  };

  const el = {
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => { attributes.set(name, value); },
    getContext: () => ctx,
    ownerDocument: { hidden: false, defaultView: fakeWindow },
  } as unknown as HTMLCanvasElement;

  return {
    el,
    strokes,
    rafCallbacks,
    deliverFrame(time: number) {
      const pending = [...rafCallbacks.entries()];
      rafCallbacks.clear();
      for (const [, cb] of pending) cb(time);
    },
  };
}

const gradientStrokes = (canvas: FakeCanvas) => canvas.strokes.filter(stroke => typeof stroke.style === 'object' && stroke.style !== null);

describe('usage gauge', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('paints the gradient fill as soon as a percentage is known', () => {
    const canvas = createCanvas();
    updateUsageGauge(canvas.el, 76);

    const fill = gradientStrokes(canvas);
    expect(fill.length).toBeGreaterThan(0);
    const end = fill[fill.length - 1].end ?? 0;
    expect(end).toBeCloseTo(Math.PI * (1 + 0.76), 5);
  });

  it.each([NaN, Infinity, -Infinity])('clears a pending animation for an invalid reading (%s) and recovers', percent => {
    vi.useFakeTimers();
    const canvas = createCanvas();
    updateUsageGauge(canvas.el, 30);
    updateUsageGauge(canvas.el, 90);
    expect(canvas.rafCallbacks.size).toBe(1);

    updateUsageGauge(canvas.el, percent);
    expect(canvas.el.getAttribute('data-percent')).toBe('unknown');
    expect(canvas.rafCallbacks.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(canvas.strokes.at(-1)?.style).toBe('rgba(136, 136, 136, 0.32)');

    updateUsageGauge(canvas.el, 40);
    canvas.deliverFrame(300);
    expect(canvas.el.getAttribute('data-percent')).toBe('40');
    expect(gradientStrokes(canvas).at(-1)?.end).toBeCloseTo(Math.PI * 1.4, 5);
  });

  it('falls back to the final reading when animation frames never arrive', () => {
    vi.useFakeTimers();
    const canvas = createCanvas({ frames: false });
    updateUsageGauge(canvas.el, undefined);
    expect(gradientStrokes(canvas)).toHaveLength(0);

    updateUsageGauge(canvas.el, 76);
    vi.advanceTimersByTime(500);

    const fill = gradientStrokes(canvas);
    expect(fill.length).toBeGreaterThan(0);
    const end = fill[fill.length - 1].end ?? 0;
    expect(end).toBeCloseTo(Math.PI * (1 + 0.76), 5);
  });

  it('animates to the target reading when frames are delivered', () => {
    const canvas = createCanvas();
    updateUsageGauge(canvas.el, undefined);
    updateUsageGauge(canvas.el, 50);

    canvas.deliverFrame(100);
    const midway = gradientStrokes(canvas);
    expect(midway.length).toBeGreaterThan(0);
    expect(midway[midway.length - 1].end).toBeLessThan(Math.PI * 1.5);

    canvas.deliverFrame(400);
    const settled = gradientStrokes(canvas);
    expect(settled[settled.length - 1].end).toBeCloseTo(Math.PI * 1.5, 5);
  });
});
