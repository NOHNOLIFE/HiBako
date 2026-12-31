import type { TileBox, TileLayout } from './tilegrid.ts';
import type { FocusLook } from '../types/prefs.ts';

const BEND = { s: [0.5, 0.24], m: [0.32, 0.2], l: [0.18, 0.17] } as const,
  GROW = 1.3,
  WIDE = 0.4,
  RIM = 8;

export interface Lens {
  readonly scale: boolean;
  readonly len: number;
  readonly step: number;
  readonly focus: number;
  aim(scroll: number): void;
  x(v: number): number;
  at(x: number): number;
  box(b: TileBox): TileBox;
  point(x: number, y: number): { x: number; y: number };
  to(v: number): number;
}
export interface LensOptions extends Pick<FocusLook, 'bend'> {
  view: number;
  scale: boolean;
  mid: number;
}

export function lensRows(
  { width, height }: { width: number; height: number },
  { min, gap }: { min: number; gap: number },
  shape: number,
): number {
  const fit = (w: number): number => (height + gap) / (w * shape + gap);
  return Math.max(1, Math.round(fit(min * GROW)), Math.ceil(fit(width * WIDE)));
}

export function lens(L: TileLayout, { view, scale, mid, bend: level }: LensOptions): Lens {
  const [far, wide] = BEND[level],
    bend = view * wide,
    full = L.height,
    first = Math.min(L.h, full) / 2,
    len = full - 2 * first,
    step = L.m ? 0 : L.h + L.gap,
    slope = (u: number): number => far + (1 - far) / (1 + (u / bend) ** 2),
    out = (u: number): number => far * u + (1 - far) * bend * Math.atan(u / bend);
  let pos = first,
    focus = view / 2;
  function back(s: number): number {
    let u = s;
    for (let i = 0; i < 20; i++) {
      const d = (out(u) - s) / slope(u);
      u -= d;
      if (Math.abs(d) < 0.01) break;
    }
    return u;
  }
  const z: Lens = {
    scale,
    len,
    step,
    get focus() {
      return focus;
    },
    aim(scroll) {
      pos = first + Math.max(0, Math.min(len, scroll));
      const head = RIM + out(pos),
        tail = view - RIM - out(full - pos);
      focus = head < tail ? (head + tail) / 2 : Math.min(head, Math.max(tail, view / 2));
    },
    x: (v) => focus + out(v - pos),
    at: (x) => pos + back(x - focus),
    box(b) {
      const x = z.x(b.y),
        w = z.x(b.y + b.h) - x;
      if (!scale) return { x, y: b.x, w, h: b.w };
      const s = b.h ? w / b.h : slope(b.y - pos);
      return { x, y: mid + (b.x - mid) * s, w, h: b.w * s };
    },
    point(x, y) {
      const v = z.at(x);
      return { x: scale ? mid + (y - mid) / slope(v - pos) : y, y: v };
    },
    to(v) {
      const at = Math.max(0, Math.min(len, v - first));
      return step ? Math.round(at / step) * step : at;
    },
  };
  z.aim(0);
  return z;
}
