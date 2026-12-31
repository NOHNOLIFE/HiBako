import type { CropRect } from '../types/imagejob.ts';

export const MAX_RATIO = 21 / 9,
  SHOT_RATIO = 16 / 9;
export const isLong = (w: number, h: number, max = MAX_RATIO): boolean => Math.max(w, h) > Math.min(w, h) * max + 1;
export const shownRatio = (r: number): number => Math.min(MAX_RATIO, Math.max(1 / MAX_RATIO, r));
export const thumbScale = (w: number, h: number, size: number): number =>
  Math.min(1, Math.max(size / w, (size * 4) / 3 / h));
export function ratioCrop(w: number, h: number, x = 0, y = 0, max = SHOT_RATIO): CropRect | null {
  if (!(w > 0 && h > 0) || !isLong(w, h, max)) return null;
  const cw = Math.min(w, Math.round(h * max)),
    ch = Math.min(h, Math.round(w * max)),
    from = (center: number, full: number, part: number) =>
      Math.round(Math.min(full - part, Math.max(0, center * full - part / 2)));
  return { x: from(x, w, cw), y: from(y, h, ch), w: cw, h: ch };
}
