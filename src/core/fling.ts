export interface PointerSample {
  t: number;
  x: number;
  y: number;
}
export interface Point2D {
  x: number;
  y: number;
}
export interface GlideStep {
  d: number;
  v: number;
}
export interface SteadyState {
  v: number;
  raw: number;
  rate: number;
  t: number;
}

export const SPAN = 100,
  REST = 60,
  TAU = 325,
  KNEE = 6,
  FRICTION = 0.001,
  START = 0.15,
  END = 0.02,
  MAX = 32;
const clamp = (v: number): number => Math.max(-MAX, Math.min(MAX, v));
export const LAG_MAX = 12;
export function resample(samples: readonly PointerSample[], t: number): Point2D {
  const n = samples.length,
    last = samples[n - 1];
  if (n < 2) return last;
  const k = Math.max(0, n - 5),
    gap = (last.t - samples[k].t) / (n - 1 - k),
    at = t - Math.min(LAG_MAX, gap);
  if (!(gap > 0) || at >= last.t) return last;
  let i = n - 2;
  while (i > 0 && samples[i].t > at) i--;
  const a = samples[i],
    b = samples[i + 1];
  if (at <= a.t || !(b.t > a.t)) return a;
  const f = (at - a.t) / (b.t - a.t);
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}
export function velocity(samples: readonly PointerSample[], now: number): Point2D {
  const last = samples.at(-1);
  if (!last || now - last.t > REST) return { x: 0, y: 0 };
  let i = samples.findIndex((s) => last.t - s.t <= SPAN);
  if (last.t - samples[i].t < 8 && i > 0) i--;
  const first = samples[i],
    dt = last.t - first.t;
  if (dt <= 0) return { x: 0, y: 0 };
  return { x: clamp((last.x - first.x) / dt), y: clamp((last.y - first.y) / dt) };
}
export function glide(v: number, dt: number): GlideStep {
  dt = Math.max(0, dt);
  const s = Math.sign(v),
    a = Math.abs(v);
  let d = 0,
    left = dt,
    u = a;
  if (u > KNEE) {
    const acc = KNEE / TAU + FRICTION,
      t1 = (u - KNEE) / acc;
    if (left <= t1) return { d: s * (u * left - (acc * left * left) / 2), v: s * (u - acc * left) };
    d = (u * u - KNEE * KNEE) / (2 * acc);
    left -= t1;
    u = KNEE;
  }
  const c = FRICTION * TAU,
    run = Math.min(left, TAU * Math.log(1 + u / c)),
    k = Math.exp(-run / TAU);
  return { d: s * (d + (u + c) * TAU * (1 - k) - c * run), v: s * Math.max(0, (u + c) * k - c) };
}
export const reach = (v: number): number => (Math.abs(v) < START ? 0 : glide(v, 1e9).d);
export function launch(d: number): number {
  let lo = 0,
    hi = 2 * MAX;
  for (let i = 0; i < 40; i++) {
    const v = (lo + hi) / 2;
    if (glide(v, 1e9).d < Math.abs(d)) lo = v;
    else hi = v;
  }
  return Math.sign(d) * hi;
}
const STEADY_MIN = 1.2,
  STEADY_BETA = 0.01,
  STEADY_RATE = 2;
const blend = (hz: number, dt: number): number => 1 / (1 + 1000 / (2 * Math.PI * hz) / dt);
export function steady(state: SteadyState | null, v: number, t: number): SteadyState {
  if (!state) return { v, raw: v, rate: 0, t };
  const dt = t - state.t;
  if (!(dt > 0)) return state;
  const rate = state.rate + blend(STEADY_RATE, dt) * (((v - state.raw) / dt) * 1000 - state.rate),
    a = blend(STEADY_MIN + STEADY_BETA * Math.abs(rate), dt);
  return { v: state.v + a * (v - state.v), raw: v, rate, t };
}
export function stack(prev: number, v: number): number {
  if (!prev || Math.abs(v) < START || Math.sign(prev) !== Math.sign(v)) return v;
  return clamp(prev + v);
}
