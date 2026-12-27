export const FLICK = 0.45,
  OPEN_AT = 0.35;

export function settles(visible: number, width: number, v: number): boolean {
  if (v >= FLICK) return visible > 0;
  if (v <= -FLICK) return false;
  return visible >= width * OPEN_AT;
}
export const cancelAt = (hot: number, start: number): number => Math.max(120, 2 * hot, start + 72);
export const cancelled = (away: number, far: number, was: boolean): boolean => away > far - (was ? 24 : 0);

export const rubber = (over: number, limit: number): number => (over <= 0 ? 0 : limit * (1 - 1 / (1 + over / limit)));
