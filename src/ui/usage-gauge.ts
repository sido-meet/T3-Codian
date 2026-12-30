const stops: [number, string][] = [
  [0, '#34D399'], [30, '#2DD4BF'], [50, '#60A5FA'],
  [70, '#FBBF24'], [85, '#FB923C'], [100, '#F87171'],
];

const ANIMATION_MS = 200;
const FALLBACK_MS = 260;

interface GaugeState {
  value: number;
  frame?: number;
  timer?: number;
  settled: boolean;
}

const gauges = new WeakMap<HTMLCanvasElement, GaugeState>();

/** Paint the same angular scale at every fill level, including the rounded tips. */
export function updateUsageGauge(canvas: HTMLCanvasElement, percent?: number): void {
  const hasReading = percent !== undefined && Number.isFinite(percent);
  const target = hasReading ? Math.max(0, Math.min(100, percent)) : 0;
  const label = hasReading ? String(target) : 'unknown';
  if (canvas.getAttribute('data-percent') === label) return;
  canvas.setAttribute('data-percent', label);
  const ctx = canvas.getContext?.('2d');
  const win = canvas.ownerDocument.defaultView;
  if (!ctx || !win) return;
  const state = gauges.get(canvas) ?? { value: target, settled: true };
  gauges.set(canvas, state);
  if (state.frame !== undefined) win.cancelAnimationFrame(state.frame);
  if (state.timer !== undefined) win.clearTimeout(state.timer);
  state.frame = undefined;
  state.timer = undefined;
  state.settled = false;

  ctx.setTransform(4, 0, 0, 4, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineWidth = 3;
  const gradient = ctx.createConicGradient(Math.PI, 13, 14);
  for (const [at, color] of stops) gradient.addColorStop(at / 200, color);
  gradient.addColorStop(0.55, '#F87171');
  gradient.addColorStop(0.95, '#34D399');

  const paint = (value: number): void => {
    ctx.clearRect(0, 0, 26, 16);
    ctx.beginPath();
    ctx.arc(13, 14, 11, Math.PI, 2 * Math.PI);
    ctx.strokeStyle = 'rgba(136, 136, 136, 0.32)';
    ctx.stroke();
    if (value > 0) {
      ctx.beginPath();
      ctx.arc(13, 14, 11, Math.PI, Math.PI * (1 + value / 100));
      ctx.strokeStyle = gradient;
      ctx.stroke();
    }
  };

  const from = state.value;
  const canAnimate = !canvas.ownerDocument.hidden
    && hasReading
    && from !== target
    && !win.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!canAnimate) {
    state.value = target;
    state.settled = true;
    paint(target);
    return;
  }

  const start = win.performance.now();
  const frame = (time: number): void => {
    const t = Math.min(1, Math.max(0, (time - start) / ANIMATION_MS));
    state.value = target + (from - target) * (1 - t) ** 3;
    paint(state.value);
    if (t < 1) {
      state.frame = win.requestAnimationFrame(frame);
      return;
    }
    state.frame = undefined;
    state.settled = true;
  };
  state.frame = win.requestAnimationFrame(frame);

  // An occluded or unfocused window may never deliver animation frames; settle on the real reading.
  state.timer = win.setTimeout(() => {
    if (state.settled) return;
    if (state.frame !== undefined) win.cancelAnimationFrame(state.frame);
    state.frame = undefined;
    state.value = target;
    state.settled = true;
    paint(target);
  }, FALLBACK_MS);
}
