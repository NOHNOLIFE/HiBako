import type { Stage, WindowRect, WindowSize } from '../types/prefs.ts';
import { BAR_H, edgeHolds, SIDE_GAP, sideRoom, sideWidth, STAGE_MIN } from './edgefit.ts';

export interface ScreenLike {
  availLeft?: number;
  availTop?: number;
  availWidth?: number;
  availHeight?: number;
}
export interface DeckLastState {
  frame: WindowRect | null;
}
export interface PinParts {
  dock: boolean;
  list: boolean;
  left: boolean;
}
export interface SideWidths {
  list: number;
  left: number;
  min?: number;
}
export interface PinResizeInput {
  from: PinParts;
  to: PinParts;
  width: number;
  height?: number;
  sides: SideWidths;
  dock?: number;
}
export interface PinResizeDelta {
  dw: number;
  dh: number;
}

export const STAGES = {
    view: { width: 800, height: 1000 },
    audio: { width: 520, height: 520 },
    subs: { width: 1000, height: 520 },
  } satisfies Record<string, Stage>,
  VIDEO_LONG = 1000,
  VIDEO_ASPECT = 9 / 21,
  SMALL = 0.7;
export const smallStage = (s: Stage): Stage => ({
  ...s,
  width: Math.round(s.width * SMALL),
  height: Math.round(s.height * SMALL),
});
export function videoStage(video: WindowSize | null): Stage {
  const { width, height } = video && video.width > 0 && video.height > 0 ? video : { width: 16, height: 9 },
    short = Math.round(VIDEO_LONG * Math.max(VIDEO_ASPECT, Math.min(width, height) / Math.max(width, height)));
  return width >= height
    ? { width: VIDEO_LONG, height: short, ratio: true }
    : { width: short, height: VIDEO_LONG, ratio: true };
}
export const FRAME_MIN: WindowSize = { width: 200, height: 150 };
const num = (n: unknown): n is number | string =>
  (typeof n === 'number' || (typeof n === 'string' && n.trim() !== '')) && Number.isFinite(+n);
const positive = (n: unknown): n is number | string => num(n) && +n > 0;
export function screenArea(s: ScreenLike | null | undefined): WindowRect | null {
  if (!s || !positive(s.availWidth) || !positive(s.availHeight)) return null;
  return {
    x: num(s.availLeft) ? +s.availLeft : 0,
    y: num(s.availTop) ? +s.availTop : 0,
    width: +s.availWidth,
    height: +s.availHeight,
  };
}
export function fitRect(r: WindowRect, area: WindowRect | null = null): WindowRect {
  const fit = (n: number, lo: number, hi: number | undefined): number =>
    Math.round(Math.min(Math.max(lo, hi ?? Infinity), Math.max(lo, +n)));
  const width = fit(r.width, FRAME_MIN.width, area?.width),
    height = fit(r.height, FRAME_MIN.height, area?.height),
    at = (n: number, lo: number | undefined, size: number, room: number | undefined): number =>
      Math.round(area ? Math.min(Math.max(+n, lo!), lo! + Math.max(0, room! - size)) : +n);
  return {
    x: at(r.x, area?.x, width, area?.width),
    y: at(r.y, area?.y, height, area?.height),
    width,
    height,
  };
}
const ZOOMS = [1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 0.9, 0.8, 0.75, 2 / 3, 0.5, 1 / 3, 0.25],
  between = (n: number, z: number, max: number): boolean => n >= -z && n <= max + z;
export const CHROME_MAX: WindowSize = { width: 32, height: 80 };
export const pageZoom = (outer: WindowSize, inner: WindowSize): number =>
  ZOOMS.find(
    (z) =>
      between(outer.width - inner.width * z, z, CHROME_MAX.width) &&
      between(outer.height - inner.height * z, z, CHROME_MAX.height),
  ) ?? 1;
function centred(size: WindowSize, cur: WindowRect, area: WindowRect | null): WindowRect {
  const { width, height } = fitRect({ ...cur, width: size.width, height: size.height }, area),
    x = +cur.x + Math.trunc((cur.width - width) / 2),
    y = +cur.y + Math.trunc((cur.height - height) / 2);
  return fitRect({ x, y, width, height }, area);
}
export function windowRect(
  stage: Stage,
  extra: WindowSize,
  chrome: WindowSize,
  cur: WindowRect,
  area: WindowRect | null = null,
): WindowRect {
  const x = extra.width + chrome.width,
    y = extra.height + chrome.height,
    k =
      area && stage.ratio
        ? Math.max(0, Math.min(1, (area.width - x) / stage.width, (area.height - y) / stage.height))
        : 1;
  return centred({ width: Math.round(stage.width * k) + x, height: Math.round(stage.height * k) + y }, cur, area);
}
interface RawRect {
  x: number | string;
  y: number | string;
  width: number | string;
  height: number | string;
}
const isRect = (v: unknown): v is RawRect => {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return [r.x, r.y].every(num) && [r.width, r.height].every(positive);
};
const copy = ({ x, y, width, height }: RawRect): WindowRect => ({ x: +x, y: +y, width: +width, height: +height });
export const lastState = (v: unknown): DeckLastState | null => {
  if (!v || typeof v !== 'object') return null;
  const { frame } = v as { frame?: unknown };
  return { frame: isRect(frame) ? copy(frame) : null };
};
export const usableRect = (r: unknown): boolean =>
  isRect(r) && +r.x > -30000 && +r.y > -30000 && +r.width >= FRAME_MIN.width && +r.height >= FRAME_MIN.height;
const SLACK = 2;
const RECT_KEYS: readonly (keyof WindowRect)[] = ['x', 'y', 'width', 'height'];
export const nearRect = (a: WindowRect, b: WindowRect): boolean =>
  RECT_KEYS.every((k) => Math.abs(a[k] - b[k]) <= SLACK);
export const sameRect = (a: WindowRect | null | undefined, b: WindowRect | null | undefined): boolean =>
  !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
export const maximized = (cur: WindowRect, area: WindowRect | null | undefined): boolean =>
  !!area && cur.width >= area.width - 8 && cur.height >= area.height - 8;
export const pinParts = (dock: unknown, list: unknown, left: unknown): PinParts => ({
  dock: dock !== false,
  list: list === true,
  left: left === true,
});
export function dockedWidth(
  { list, left }: Pick<PinParts, 'list' | 'left'>,
  sides: SideWidths,
  room = Infinity,
): number {
  const own = sideRoom(sides.min),
    on: number[] = [];
  if (list && edgeHolds(room, own)) on.push(sides.list);
  if (left && edgeHolds(room, own, list ? own : 0)) on.push(sides.left);
  return on.reduce((sum, w) => sum + sideWidth(w, room, { docked: on.length, min: sides.min }) + 2 * SIDE_GAP, 0);
}
export function pinResize({ from, to, width, height = Infinity, sides, dock = 0 }: PinResizeInput): PinResizeDelta {
  const own = sideRoom(sides.min),
    delta = (grow: boolean, change: number, need: number): number =>
      grow ? Math.max(change, need) : Math.min(0, Math.max(change, need)),
    moved = from.list !== to.list || from.left !== to.left;
  return {
    dw: moved
      ? delta(
          (to.list && !from.list) || (to.left && !from.left),
          dockedWidth(to, sides) - dockedWidth(from, sides, width),
          STAGE_MIN + own * (+to.list + +to.left) - width,
        )
      : 0,
    dh:
      from.dock === to.dock
        ? 0
        : to.dock
          ? delta(true, dock, STAGE_MIN + BAR_H - height)
          : edgeHolds(height, BAR_H)
            ? -dock
            : 0,
  };
}
