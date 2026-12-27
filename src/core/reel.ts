const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

export interface ReelShape {
  unit: number;
  rows: boolean;
  open?: boolean;
}
export interface ReelSpot {
  at: number;
  scale: number;
  opacity: number;
  dim: number;
  caption: number;
}
export const reachOf = (rows: boolean): number => (rows ? 8 : 5);
const BEND = 1.84,
  SHRINK = 0.42,
  PULL = 0.55;
const bend = (k: number): number => (k * k) / (k * k + BEND * BEND),
  drawn = (k: number, pull: number): number => k - pull * (k - BEND * Math.atan(k / BEND));
export function spot(u: number, { unit, rows, open }: ReelShape): ReelSpot {
  const a = Math.abs(u),
    span = unit * (rows ? 2.6 : 1),
    flat = unit * (rows ? 3 : open ? 2.1 : 1.02),
    shrink = open ? 0.9 : SHRINK,
    pull = open ? 0.82 : PULL,
    tail = unit * (rows ? 1.9 : 0.55),
    k = a / span,
    over = Math.max(0, a - flat);
  return {
    at:
      Math.sign(u) *
      (span * drawn(Math.min(a, flat) / span, pull) +
        (1 - pull * bend(flat / span)) * tail * (1 - Math.exp(-over / tail))),
    scale: 1 - shrink * bend(k),
    opacity: clamp((open ? 3.2 : reachOf(rows) - 0.4) - a / unit, 0, 1),
    dim: 0.75 * (1 - Math.exp((open ? -0.35 : -0.13) * k * k)),
    caption: clamp(1.6 - (a / unit) * 2.6, 0, 1),
  };
}
export function middles(sizes: readonly number[], gap: number): number[] {
  let sum = 0;
  return sizes.map((size) => {
    const mid = sum + size / 2;
    sum += size + gap;
    return mid;
  });
}
export function nearest(mid: readonly number[], x: number): number {
  let a = 0,
    b = mid.length - 1;
  while (a < b) {
    const m = (a + b) >> 1;
    if (mid[m] < x) a = m + 1;
    else b = m;
  }
  return a && x - mid[a - 1] < mid[a] - x ? a - 1 : a;
}
