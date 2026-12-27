export type Axis = 'x' | 'y';
export interface Spot {
  readonly clientX: number;
  readonly clientY: number;
  readonly pointerType: string;
}

export const SLOP = 4,
  TOUCH_SLOP = 12,
  HOLD = 400,
  TWO_TAP = 500,
  RATIO = 1.6,
  FAR = 28;
export const slopOf = (type: string): number => (type === 'mouse' ? SLOP : TOUCH_SLOP);
export const strays = (from: Spot, to: Spot): boolean =>
  Math.max(Math.abs(to.clientX - from.clientX), Math.abs(to.clientY - from.clientY)) > slopOf(to.pointerType);

export function lockAxis(dx: number, dy: number, slop: number): Axis | null {
  const ax = Math.abs(dx),
    ay = Math.abs(dy);
  if (Math.max(ax, ay) <= slop) return null;
  if (ax >= RATIO * ay) return 'x';
  if (ay >= RATIO * ax) return 'y';
  return Math.max(ax, ay) >= FAR ? (ax >= ay ? 'x' : 'y') : null;
}
