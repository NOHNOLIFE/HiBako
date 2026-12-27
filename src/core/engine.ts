import { point } from './model.ts';
import type { PlayMode } from '../types/prefs.ts';

export type GlideKind = 'jump' | 'hop' | 'slide';
export interface SlideState {
  y: number;
  v: number;
}
export interface PageSpan {
  i: number;
  top: number;
  bottom: number;
}
export interface MediaStop {
  i: number;
  at: number;
  top?: number;
  bottom?: number;
}
export interface FullMediaStop extends MediaStop {
  top: number;
  bottom: number;
}
export type PageAction = 'play' | 'show' | null;
export type PageStep = { type: 'play' | 'show'; i: number } | { type: 'end' };
export interface ChainedStep {
  type: 'play';
  i: number;
  to: number;
}
export type CruiseStep = { type: 'end' } | { type: 'scroll'; to: number };
export type SeekStep = { type: 'end' } | { type: 'land'; i: number; to: number };
export type StrideStep = CruiseStep | SeekStep;
export interface CruiseInput {
  c: number;
  d?: number;
  dir?: number;
  lo?: number;
  hi?: number;
}
export interface WalkInput extends CruiseInput {
  stops?: readonly MediaStop[];
  leave?: number | null;
}
export interface SeekInput {
  c: number;
  dir?: number;
  stops?: readonly MediaStop[];
  leave?: number | null;
}
export interface StrideInput extends WalkInput {
  mode?: PlayMode;
}
export interface TapStopInput {
  mode: PlayMode;
  stops: readonly MediaStop[];
  from: number;
  c: number;
  viewTop: number;
  viewBottom: number;
  dir: number;
}

export const BASE = 200,
  MAX_DT = 100;
export const scrollSpeed = (rate: number): number => rate * BASE;
export const holdSpeed = (rate: number): number => scrollSpeed(rate) * 3;
export const travel = (speed: number, dt: number): number => (speed * Math.min(MAX_DT, Math.max(0, dt || 0))) / 1000;

export const TURN_MS = 200;
export const turnSpan = (size: number) => Math.max(size - 64, size / 2);
export function turnClock(start: number, interval = TURN_MS) {
  let next = start + interval;
  return (now: number) => {
    if (now < next) return false;
    next = Math.max(next + interval, now + interval / 2);
    return true;
  };
}
export const SLIDE_FAR = 2;
export const glidePlan = (dist: number, viewH: number, far = true): GlideKind =>
  !(dist >= 1) || !(viewH > 0) ? 'jump' : far && dist > SLIDE_FAR * viewH ? 'hop' : 'slide';
export function approach(to: number, dir: number, viewH: number): SlideState {
  const d = (dir * viewH) / 2;
  return { y: to - d, v: d / 80 };
}

export function slideStep(y: number, v: number, to: number, dt: number, span = 0): SlideState {
  const dir = Math.sign(to - y);
  let d = Math.abs(to - y),
    u = Math.max(0, v * dir);
  for (let left = Math.min(dt, MAX_DT); left > 0 && d > 0.08; left -= 4) {
    const ms = Math.min(4, left);
    const target = span ? Math.max(span, d - span * 0.4) / TURN_MS : Math.sqrt(d) * 0.166;
    const accel = span ? (target - u) / 53 : Math.min(0.017 + u * 0.009, (target - u) / 92);
    const f = Math.max(0, Math.min(1, ((span ? 118 : 148) - d / u) / 75));
    const brake = (-0.57 * u * u) / d;
    const next = Math.max(0, u + ms * (accel + f * f * (3 - 2 * f) * (brake - accel)));
    d -= ((u + next) * ms) / 2;
    u = next;
  }
  return d <= 0.08 ? { y: to, v: 0 } : { y: to - dir * d, v: dir * u };
}
export const slideDone = (y: number, v: number, to: number): boolean => y === to && v === 0;

export function pageTarget(starts: number[], h: number, max: number, single: boolean, pos: { i: number; f?: number }) {
  const { i, f } = pos;
  const top = single ? starts[i] : point(starts, { i, f: f ?? 0 }) - h / 2;
  return { top: clamp(top, 0, max), keep: single ? f : undefined };
}

export const EPS = 1;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const stopsOf = (pages: readonly PageSpan[], lo: number, hi: number): FullMediaStop[] =>
  pages
    .map((p) => ({ i: p.i, at: clamp((p.top + p.bottom) / 2, lo, hi), top: p.top, bottom: p.bottom }))
    .sort((a, b) => a.at - b.at || a.i - b.i);
const entry = (s: MediaStop, dir: number): number =>
  dir > 0 ? Math.min(s.top ?? s.at, s.at) : Math.max(s.bottom ?? s.at, s.at);
export type StopIndex = readonly MediaStop[];
function bound(stops: StopIndex, key: keyof MediaStop, value: number, dir = 1): number {
  let lo = 0,
    hi = stops.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1,
      s = stops[mid],
      v = s[key] ?? s.at;
    if (dir > 0 ? v < value : v <= value) lo = mid + 1;
    else hi = mid;
  }
  return dir > 0 ? lo : lo - 1;
}
export function stopAt(stops: StopIndex, i: number): MediaStop | undefined {
  const s = stops[bound(stops, 'i', i)];
  return s?.i === i ? s : undefined;
}
function candidate(stops: StopIndex, c: number, dir: number, leave: number | null, walk: boolean): number {
  const edge = c - dir * EPS;
  let k = bound(stops, 'at', edge, dir);
  if (walk) {
    const key = dir > 0 ? 'bottom' : 'top',
      s = stops[k];
    if (s && dir * (s[key] ?? s.at) < dir * edge) k = bound(stops, key, edge, dir);
  }
  const s = stops[k];
  if (s && leave != null && dir * (s.i - leave) <= 0) {
    const j = bound(stops, 'i', leave),
      l = stops[j];
    if (l?.i === leave && Math.abs(s.at - l.at) <= EPS) return j + dir;
  }
  return k;
}
export function entering(stops: StopIndex, c: number, d = 0, dir = 1, skip?: ReadonlySet<number>): MediaStop | null {
  let k = candidate(stops, c, dir, null, false);
  while (stops[k] && skip?.has(stops[k].i)) k += dir;
  const s = stops[k];
  return s && dir * (entry(s, dir) - c) <= d + EPS ? s : null;
}
export const PAGE_MS = 5000;
export const pageInterval = (rate: number): number => PAGE_MS / (rate > 0 ? rate : 1);
export function pageAction(mode: PlayMode, image: boolean, playable: boolean, hidden: boolean): PageAction {
  if (hidden) return null;
  if (mode === 'comic') return image ? 'show' : null;
  if (playable) return 'play';
  return mode === 'media' ? null : 'show';
}
export function pageAfter(n: number, i: number, action: (j: number) => PageAction): PageStep {
  for (let j = Math.max(-1, i) + 1; j < n; j++) {
    const type = action(j);
    if (type) return { type, i: j };
  }
  return { type: 'end' };
}

export function chained(
  stops: readonly MediaStop[],
  i: number,
  skip?: ReadonlySet<number>,
  dir = 1,
): ChainedStep | null {
  const s = stopAt(stops, i + dir);
  return s && !skip?.has(s.i) ? { type: 'play', i: s.i, to: s.at } : null;
}

export function beside(stops: readonly MediaStop[], i: number, c: number, dir = 1): SeekStep | null {
  const k = bound(stops, 'i', i + dir, dir),
    j = bound(stops, 'at', c - dir * EPS, dir),
    s = stops[dir > 0 ? Math.max(k, j) : Math.min(k, j)];
  return s && Math.abs(s.at - c) <= EPS ? { type: 'land', i: s.i, to: s.at } : null;
}

export const DWELL = 600;
export const REST = 1000;
export const restTime = (rate: number): number => REST / (rate > 0 ? rate : 1);
export const WAIT = 30000;

export type ReadEvent = 'display' | 'move' | 'play' | 'done' | 'wait' | 'timeout' | 'failed' | 'skip' | 'restart';
export class ReadingProgress {
  private empty = 0;
  private advanced = false;

  note(event: ReadEvent): void {
    if (event === 'display' || event === 'move' || event === 'play' || event === 'done') {
      this.advanced = true;
      this.empty = 0;
    }
  }
  exhausted(books: number): boolean {
    if (!this.advanced) this.empty++;
    this.advanced = false;
    return this.empty > 2 + books;
  }
}

export interface PlayWatch {
  since: number;
  sample?: number;
}
export type WatchState = 'wait' | 'playing' | 'done' | 'failed' | 'away' | 'paused';
export function watchPlayback(w: PlayWatch, now: number, state: WatchState, time?: number) {
  if (state !== 'wait' && state !== 'playing') return state;
  if (state === 'playing' && time != null) {
    const prev = w.sample;
    w.sample = time;
    if (prev != null && time > prev) {
      w.since = now;
      return 'play';
    }
  } else w.sample = undefined;
  return now - w.since < WAIT ? 'wait' : 'timeout';
}
export function parked(stops: readonly MediaStop[], c: number, last: number | null = null): number | null {
  const l = last == null ? null : stopAt(stops, last);
  if (l && Math.abs(l.at - c) <= EPS) return l.i;
  const s = stops[candidate(stops, c, 1, null, true)];
  return s && Math.abs(s.at - c) <= EPS && (s.top ?? s.at) <= c + EPS ? s.i : null;
}
export function cruise({ c, d = 0, dir = 1, lo = 0, hi = Infinity }: CruiseInput): CruiseStep {
  const to = clamp(c + dir * d, lo, hi);
  return Math.abs(to - c) < 1e-9 && (dir > 0 ? c >= hi - 0.5 : c <= lo + 0.5)
    ? { type: 'end' }
    : { type: 'scroll', to };
}
export function walk({ c, d = 0, dir = 1, lo = 0, hi = Infinity, stops = [], leave = null }: WalkInput): StrideStep {
  const s = stops[candidate(stops, c, dir, leave, true)];
  if (s && dir * (entry(s, dir) - c) <= d + EPS) return { type: 'land', i: s.i, to: s.at };
  return cruise({ c, d, dir, lo, hi });
}
export function seek({ c, dir = 1, stops = [], leave = null }: SeekInput): SeekStep {
  const s = stops[candidate(stops, c, dir, leave, false)];
  return s ? { type: 'land', i: s.i, to: s.at } : { type: 'end' };
}
export function stride(a: StrideInput): StrideStep {
  if (a.mode === 'comic') return cruise(a);
  if (a.mode === 'media') return seek(a);
  return walk(a);
}
export const leaving = (stops: StopIndex, leave: number | null | undefined, c: number): boolean => {
  const s = leave == null ? null : stopAt(stops, leave);
  return !!s && entry(s, 1) - EPS <= c && c <= entry(s, -1) + EPS;
};
export function tapStop({
  mode,
  stops,
  from,
  c,
  viewTop,
  viewBottom,
  dir,
}: TapStopInput): { type: 'land'; i: number; to: number } | null {
  if (mode === 'comic' || !stops.length) return null;
  const near = beside(stops, from, c, dir);
  if (near?.type === 'land') return near;
  const s = stops[bound(stops, 'i', from + dir, dir)];
  if (!s) return null;
  if (mode === 'media' || (s.i === from + dir && stopAt(stops, from))) return { type: 'land', i: s.i, to: s.at };
  const top = s.top ?? s.at,
    bottom = s.bottom ?? s.at;
  return bottom > viewTop + EPS && top < viewBottom - EPS ? { type: 'land', i: s.i, to: s.at } : null;
}
