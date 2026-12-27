import type { CropRect } from '../types/imagejob.ts';

export const MAX_RATIO = 21 / 9;
export const isLong = (w: number, h: number): boolean => Math.max(w, h) > Math.min(w, h) * MAX_RATIO + 1;
export const shownRatio = (r: number): number => Math.min(MAX_RATIO, Math.max(1 / MAX_RATIO, r));
export const thumbScale = (w: number, h: number, size: number): number =>
  Math.min(1, Math.max(size / w, (size * 4) / 3 / h));
export function ratioCrop(w: number, h: number, x = 0, y = 0): CropRect | null {
  if (!(w > 0 && h > 0) || !isLong(w, h)) return null;
  const cw = Math.min(w, Math.round(h * MAX_RATIO)),
    ch = Math.min(h, Math.round(w * MAX_RATIO)),
    from = (center: number, full: number, part: number) =>
      Math.round(Math.min(full - part, Math.max(0, center * full - part / 2)));
  return { x: from(x, w, cw), y: from(y, h, ch), w: cw, h: ch };
}
