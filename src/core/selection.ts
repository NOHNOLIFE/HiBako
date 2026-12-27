import { runAt, unfolded } from './fold.ts';
import { at } from './model.ts';

export type PickEventType = 'press' | 'play' | 'switch';
export interface SelectEvent<T> {
  type: string;
  player?: T | null;
  auto?: boolean;
  inView?: boolean;
}
export interface FocusLand {
  i: number;
  top: number;
  fix: number;
  sliding?: boolean;
  until?: number;
}
export interface FocusView {
  top?: number;
  fixed?: number;
  sliding?: boolean;
  now?: number;
}
export const FOCUS_MAX_SPEED = 750;
const FOCUS_EPS = 1;
export function pointerEligible(elTop: number, elBottom: number, viewTop: number, viewBottom: number): boolean {
  if (elBottom <= elTop || viewBottom <= viewTop) return false;
  const mid = (elTop + elBottom) / 2,
    viewMid = (viewTop + viewBottom) / 2;
  return (mid >= viewTop && mid <= viewBottom) || (elTop <= viewMid && viewMid <= elBottom);
}
export function focusKept(elTop: number, elBottom: number, viewTop: number, viewBottom: number): boolean {
  const h = elBottom - elTop,
    H = viewBottom - viewTop;
  if (h <= 0 || H <= 0) return false;
  if (h <= H) return elBottom > viewTop + FOCUS_EPS && elTop < viewBottom - FOCUS_EPS;
  const viewMid = (viewTop + viewBottom) / 2;
  return elTop <= viewMid && viewMid <= elBottom;
}
export function targetInView(
  elTop: number,
  elBottom: number,
  viewTop: number,
  viewBottom: number,
  pointY?: number | null,
): boolean {
  const h = elBottom - elTop,
    H = viewBottom - viewTop;
  if (h <= 0 || H <= 0) return false;
  if (h <= H) return elTop >= viewTop - FOCUS_EPS && elBottom <= viewBottom + FOCUS_EPS;
  if (pointY != null) {
    const pad = Math.min(80, H * 0.15);
    return pointY >= viewTop + pad && pointY <= viewBottom - pad;
  }
  const viewMid = (viewTop + viewBottom) / 2;
  return elTop <= viewMid && viewMid <= elBottom;
}
export function pickFocus(
  starts: readonly number[],
  viewTop: number,
  viewBottom: number,
  prevI: number,
  centerI: number,
  fold: FoldState | null = null,
): number {
  const n = starts.length - 1;
  if (n <= 0) return -1;
  const runs = fold?.runs;
  const hidden = (k: number) => starts[k + 1] <= starts[k] || !!(runs?.length && runAt(runs, k));
  const fallback = () => (runs?.length && centerI >= 0 ? unfolded(runs, fold!.n, centerI) : centerI);
  if (prevI < 0 || prevI >= n || viewBottom <= viewTop) return fallback();
  const down = (starts[prevI] + starts[prevI + 1]) / 2 <= (viewTop + viewBottom) / 2;
  if (down) {
    const start = Math.max(prevI + 1, at(starts as number[], viewTop).i);
    for (let j = start; j < n && starts[j] < viewBottom - FOCUS_EPS; j++)
      if (!hidden(j) && pointerEligible(starts[j], starts[j + 1], viewTop, viewBottom)) return j;
  } else {
    const start = Math.min(prevI - 1, at(starts as number[], viewBottom).i);
    for (let j = start; j >= 0 && starts[j + 1] > viewTop + FOCUS_EPS; j--)
      if (!hidden(j) && pointerEligible(starts[j], starts[j + 1], viewTop, viewBottom)) return j;
  }
  return fallback();
}
export interface FoldState {
  runs: [number, number][];
  n: number;
}
export interface FocusResult<L extends FocusLand = FocusLand> {
  i: number;
  land: L | null;
}
export type SpaceAction = 'toggle' | 'focus' | 'open' | 'start';
export interface SpaceActionInput {
  shift?: boolean;
  running?: boolean;
  playable?: boolean;
  doc?: boolean;
}
export interface PickState<T> {
  picked: Set<T>;
  anchor: T | null;
}

export const PICKS: ReadonlySet<string> = new Set<PickEventType>(['press', 'play', 'switch']);
export function selectAfter<T>(sel: T | null, e: SelectEvent<T>): T | null {
  if (PICKS.has(e.type)) return e.player ?? sel;
  if (e.type === 'stop') return null;
  if (e.type === 'gone') return e.player === sel ? null : sel;
  if (!sel || !e.auto) return sel;
  if (e.type === 'book') return null;
  if (e.type === 'view') return e.inView ? sel : null;
  return sel;
}
export function focusAt<L extends FocusLand>(
  land: L | null,
  view: FocusView,
  center: number,
  fold: FoldState | null = null,
): FocusResult<L> {
  const shown = (r: FocusResult<L>): FocusResult<L> =>
    fold?.runs.length ? { ...r, i: unfolded(fold.runs, fold.n, r.i) } : r;
  if (land) {
    if (land.sliding && view.sliding) return shown({ i: land.i, land });
    if (land.until != null && view.sliding === undefined && view.now != null && view.now < land.until)
      return shown({ i: land.i, land });
    if (view.top != null && Math.abs(view.top - land.top) < 1) return shown({ i: land.i, land });
    if (view.top != null && view.fixed != null && view.fixed !== land.fix && Math.abs(view.top - view.fixed) < 1)
      return shown({ i: land.i, land: { ...land, top: view.top, fix: view.fixed } });
  }
  return shown({ i: center, land: null });
}
export function spaceAction({
  shift = false,
  running = false,
  playable = false,
  doc = false,
}: SpaceActionInput = {}): SpaceAction {
  if (shift || running) return 'toggle';
  if (playable) return 'focus';
  return doc ? 'open' : 'start';
}

export function pickRange<T>(order: readonly T[], from: T, to: T): T[] {
  const a = order.indexOf(from),
    b = order.indexOf(to);
  if (b < 0) return [];
  if (a < 0) return [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}
export function pickAt<T>(order: readonly T[], picked: Set<T>, anchor: T | null, id: T, shift = false): PickState<T> {
  if (!order.includes(id)) return { picked, anchor };
  const next = new Set(picked);
  if (shift && anchor != null) for (const x of pickRange(order, anchor, id)) next.add(x);
  else if (next.has(id)) next.delete(id);
  else next.add(id);
  return { picked: next, anchor: id };
}
export function keepPicked<T>(order: readonly T[], picked: Set<T>, anchor: T | null): PickState<T> {
  const here = new Set(order),
    next = new Set([...picked].filter((x) => here.has(x)));
  return {
    picked: next.size === picked.size ? picked : next,
    anchor: anchor != null && here.has(anchor) ? anchor : null,
  };
}
export const pickedIn = <T>(order: readonly T[], picked: ReadonlySet<T>): T[] => order.filter((x) => picked.has(x));
export function invertPicked<T>(order: readonly T[], picked: ReadonlySet<T>): Set<T> {
  const next = new Set(picked);
  for (const x of order) if (!next.delete(x)) next.add(x);
  return next;
}
export function toggleGroup<T>(group: readonly T[], picked: ReadonlySet<T>): Set<T> {
  const next = new Set(picked),
    off = group.every((x) => next.has(x));
  for (const x of group)
    if (off) next.delete(x);
    else next.add(x);
  return next;
}
export function dropPicked<T>(items: T[], sel: ReadonlySet<T>, at: number): T[] {
  const moving = items.filter((x) => sel.has(x)),
    rest = items.filter((x) => !sel.has(x)),
    to = items.slice(0, Math.max(0, at)).filter((x) => !sel.has(x)).length;
  rest.splice(to, 0, ...moving);
  return rest.every((x, i) => x === items[i]) ? items : rest;
}
