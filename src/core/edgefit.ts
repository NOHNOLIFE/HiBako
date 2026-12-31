export const sideFor = (key: number): number => 6 * key + 3 * 2 + 2 * 8,
  SIDE_MIN = sideFor(36);
export const BAR_H = 112,
  TOPBAR_H = 92,
  SIDE_GAP = 6;

export const STAGE_MIN = 300;
export const edgeHolds = (room: number, own: number, other = 0): boolean => room >= STAGE_MIN + own + other;
export const sideRoom = (min = SIDE_MIN): number => min + 2 * SIDE_GAP;

export interface SideRoom {
  docked: number;
  min?: number;
}
const ASIDE = 72;
export function sideWidth(want: number, room: number, { docked, min = SIDE_MIN }: SideRoom): number {
  const max = docked
    ? Math.min(room / 2, (room - STAGE_MIN) / docked - 2 * SIDE_GAP)
    : edgeHolds(room, sideRoom(min))
      ? room / 2
      : room - ASIDE;
  return Math.round(Math.min(room - 2 * SIDE_GAP, Math.max(min, Math.min(max, want))));
}
