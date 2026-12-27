import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import type { PlayMode } from '../types/prefs.ts';
import type { FullMediaStop, PageSpan, PlayWatch, ReadEvent } from '../core/engine.ts';
import { snapsOf, pageKind, at } from '../core/model.ts';
import {
  travel,
  scrollSpeed,
  stopsOf,
  stopAt,
  cruise,
  seek,
  parked,
  leaving,
  restTime,
  EPS,
  watchPlayback,
  pageInterval,
  MAX_DT,
  WAIT,
} from '../core/engine.ts';

export type MediaRun = Ctx['media']['run'];
export function observe(ctx: Ctx, w: PlayWatch & { page: Page }, now: number) {
  const run = ctx.media.run,
    state = run.state(w.page),
    p = ctx.media.track();
  const time = p?.page === w.page && !p.el.seeking ? p.el.currentTime : undefined;
  const result = watchPlayback(w, now, state, time);
  if (result === 'timeout') run.pause();
  return result;
}
export interface ScrollGeometry {
  book: Book;
  H: number;
  lo: number;
  hi: number;
  mode: PlayMode;
  stops: readonly FullMediaStop[];
  pages: Book['pages'];
  fold: string | undefined;
}
export interface WalkerOptions {
  ended?: () => void;
  stopped?: () => void;
  progress?: (event: ReadEvent) => void;
}
export interface Walker {
  tick(now: number): void;
  ended(page: Page): void;
  first(instant?: boolean): void;
  top(instant?: boolean): void;
  stay(): void;
  goto(i: number): void;
  hold(i: number): void;
  readonly playing: Page | null;
  readonly arriving: number | null;
  reset(): void;
  halt(): void;
}
interface Parked extends PlayWatch {
  book: Book;
  i: number;
  page: Page;
  until: number;
  play: boolean;
}

export const QUIET = 250;

const layouts = new WeakMap<number[], ScrollGeometry>();
export function geometry(
  ctx: Ctx,
  book: Book | null = ctx.current,
  mode: PlayMode = ctx.transport.mode,
): ScrollGeometry | null {
  const starts = ctx.view.panes[0].starts,
    H = ctx.main.clientHeight;
  if (!book || !H || starts.length !== book.pages.length + 1) return null;
  const lo = H / 2,
    hi = Math.max(lo, ctx.view.height - H / 2),
    fold = ctx.view.folded?.sig,
    cached = layouts.get(starts);
  if (
    cached &&
    cached.book === book &&
    cached.pages === book.pages &&
    cached.H === H &&
    cached.hi === hi &&
    cached.mode === mode &&
    cached.fold === fold
  )
    return cached;
  const spans: PageSpan[] = [];
  if (mode !== 'comic')
    for (const i of snapsOf(book))
      if (!ctx.fold.hidden(i, book)) spans.push({ i, top: starts[i], bottom: starts[i + 1] });
  const geo = { book, H, lo, hi, mode, fold, pages: book.pages, stops: stopsOf(spans, lo, hi) };
  layouts.set(starts, geo);
  return geo;
}

export function walker(ctx: Ctx, { ended = () => {}, stopped = () => {}, progress = () => {} }: WalkerOptions): Walker {
  const own = 'auto',
    motion = ctx.motion,
    run = (): MediaRun => ctx.media.run;
  let prev: number | null = null,
    quiet = 0,
    moves: number | null = null,
    leave: number | null = null,
    passed: number | null = null,
    on: Parked | null = null,
    arriving: number | null = null,
    shifted = false,
    still = 0;

  function settle(book: Book, i: number): void {
    const now = performance.now();
    arriving = null;
    if (book !== ctx.current) return;
    const page = book.pages[i],
      play = ctx.transport.mode !== 'comic' && run().playable(page),
      wait = play ? 0 : restTime(ctx.transport.scrollRate);
    passed = i;
    on = { book, i, page, since: now, until: now + wait, play };
    shifted = false;
    leave = null;
    if (play) run().play(page, 'scroll', true);
  }
  function park(book: Book, i: number): void {
    passed = i;
    ctx.media.land(i);
    settle(book, i);
  }
  function reach(geo: ScrollGeometry, r: { i: number; to: number }, now = performance.now(), keepInView = false): void {
    const book = geo.book;
    let live = true;
    motion.to(keepInView ? { i: r.i, f: 0.5 } : r.to - geo.H / 2, {
      focus: r.i,
      keepInView,
      owner: own,
      now,
      done: () => settle(book, r.i),
      cancel: (why) => {
        live = false;
        if (arriving === r.i) arriving = null;
        if (why !== 'taken') quiet = performance.now() + QUIET;
      },
    });
    if (live && motion.sliding && motion.owner === own) arriving = r.i;
  }
  function depart(geo: ScrollGeometry, i: number, now: number): void {
    on = null;
    passed = i;
    leave = i;
    const c = motion.here().y + geo.H / 2;
    if (geo.mode === 'media') {
      const r = seek({ c, dir: 1, stops: geo.stops, leave: i });
      if (r.type === 'land') return reach(geo, r, now, true);
      return ended();
    }
    const here = geo.stops.find((s) => s.i > i && s.at <= c + EPS);
    if (here) park(geo.book, here.i);
  }
  function watch(now: number, book: Book): void {
    if (!on) return;
    const s = observe(ctx, on, now);
    if (s === 'play') return progress(s);
    if (s === 'wait') return;
    if (s === 'paused') return stopped();
    after(s, now, book);
  }
  function after(s: 'done' | 'failed' | 'timeout' | 'away', now: number, book: Book | null): void {
    if (!on) return;
    progress(s === 'away' ? 'skip' : s);
    if (s === 'done' && ctx.transport.loop === 'file') {
      on.since = now;
      on.sample = undefined;
      return run().play(on.page, 'scroll');
    }
    const i = on.i;
    on = null;
    if (s === 'away' || book !== ctx.current) return;
    const geo = geometry(ctx, book);
    if (geo) depart(geo, i, now);
  }
  function imageAt(book: Book, center: number) {
    const i = at(ctx.view.panes[0].starts, center).i;
    return pageKind(book.pages[i]) === 'image' && !ctx.fold.hidden(i, book) ? ctx.view.display(i) : 'failed';
  }
  function initPassed(geo: ScrollGeometry, c: number): number {
    const fI = ctx.media.focus()?.i ?? -1;
    let p = -1;
    for (const s of geo.stops) if (s.at < c - EPS || (s.at <= c + EPS && s.i < fI)) p = s.i;
    return p;
  }
  function tick(now: number): void {
    const dt = prev == null ? 0 : now - prev;
    prev = now;
    const book = ctx.current;
    if (!book || arriving != null) return;
    const h = motion.here();
    if (moves != null && h.moves !== moves) {
      quiet = now + QUIET;
      passed = null;
      if (on) shifted = true;
    }
    moves = h.moves;
    if (motion.sliding && motion.owner !== own) {
      quiet = now + QUIET;
      passed = null;
      return;
    }
    if (on?.play) return watch(now, book);
    const geo = geometry(ctx, book);
    if (!geo) return;
    const c = h.y + geo.H / 2;
    const { boost } = ctx.transport;
    if (on) {
      on.until -= dt * (boost - 1);
      if (now < on.until) return;
      const f = ctx.media.focus()?.i ?? null,
        i = shifted || f !== on.i ? parked(geo.stops, c, f) : on.i;
      if (i === on.i && !shifted && pageKind(on.page) === 'doc') progress('display');
      on = null;
      if (i != null) return depart(geo, i, now);
      passed = null;
    }
    if (now < quiet) return;
    if (leave != null && !leaving(geo.stops, leave, c)) leave = null;
    if (geo.mode === 'media') {
      const r = seek({ c, dir: 1, stops: geo.stops, leave });
      if (r.type === 'land') return reach(geo, r, now, true);
      return ended();
    }
    if (geo.mode === 'mixed' && passed == null) passed = initPassed(geo, c);
    const distance = travel(scrollSpeed(ctx.transport.speed('scroll')), dt);
    if (ctx.view.fit === 'auto') {
      const s = ctx.view.panes[0].starts,
        i = at(s, c).i,
        local = ctx.view.local(i);
      if (local && local.left > 0) {
        const mid = Math.min(geo.hi, Math.max(geo.lo, (s[i] + s[i + 1]) / 2));
        if (c >= mid - EPS) {
          if (ctx.view.pan(i, distance * local.dir)) progress('move');
          return;
        }
        if (c + distance >= mid) {
          motion.cruise(mid - geo.H / 2, now, own);
          moves = motion.here().moves;
          return;
        }
      }
    }
    if (geo.mode === 'mixed') {
      const next = geo.stops.find((s) => s.i > passed! && s.at >= c - EPS);
      if (next && next.at <= c + distance + EPS) {
        const before = ctx.view.top;
        if (next.at > c + 1e-6) {
          motion.cruise(next.at - geo.H / 2, now, own);
          moves = motion.here().moves;
        }
        if (ctx.view.top > before && imageAt(book, c) === 'shown') progress('move');
        park(book, next.i);
        return;
      }
    }
    const r = cruise({ c, d: distance, dir: 1, lo: geo.lo, hi: geo.hi });
    if (r.type === 'scroll') {
      const before = ctx.view.top;
      motion.cruise(r.to - geo.H / 2, now, own);
      moves = motion.here().moves;
      if (ctx.view.top > before && imageAt(book, c) === 'shown') progress('move');
      return;
    }
    if (geo.mode === 'mixed') {
      const tail = geo.stops.find((s) => s.i > passed!);
      if (tail) return park(book, tail.i);
    }
    if (geo.lo === geo.hi && !geo.stops.length) {
      const state = imageAt(book, c);
      still += Math.min(MAX_DT, Math.max(0, dt)) * (state === 'wait' ? 1 : boost);
      if (state === 'wait' && still < WAIT) return;
      if (state === 'shown') {
        if (still < pageInterval(ctx.transport.scrollRate)) return;
        progress('display');
      }
    }
    ended();
  }
  function go(y: number): void {
    let live = true;
    const off = (): void => {
      live = false;
      if (arriving === -1) arriving = null;
    };
    motion.to(y, {
      owner: own,
      done: off,
      cancel: (why) => {
        off();
        if (why !== 'taken') quiet = performance.now() + QUIET;
      },
    });
    if (live && motion.sliding) arriving = -1;
  }
  return {
    tick,
    ended(page) {
      if (!on?.play || on.page !== page) return;
      const state = run().state(page);
      if (state === 'failed' || state === 'done') after(state, performance.now(), ctx.current);
    },
    first(instant = false) {
      const geo = geometry(ctx);
      if (!geo) return;
      const r = seek({ c: -Infinity, dir: 1, stops: geo.stops });
      if (r.type !== 'land') return;
      if (instant) {
        motion.to(r.to - geo.H / 2, { owner: own, instant: true });
        return park(geo.book, r.i);
      }
      reach(geo, r, performance.now(), true);
    },
    top(instant = false) {
      passed = -1;
      if (instant) motion.to(0, { owner: own, instant: true });
      const geo = geometry(ctx),
        s = geo?.stops[0];
      if (geo && s && s.at <= geo.lo + EPS) {
        if (instant || Math.abs(motion.here().y) <= EPS) park(geo.book, s.i);
        else reach(geo, { i: s.i, to: s.at });
      } else if (!instant) go(0);
    },
    stay() {
      const geo = geometry(ctx),
        f = ctx.media.focus();
      if (!geo || !f || run().playable(f.page)) return;
      const s = stopAt(geo.stops, f.i);
      if (s && Math.abs(s.at - motion.here().y - geo.H / 2) <= EPS) park(geo.book, s.i);
    },
    goto(i) {
      const geo = geometry(ctx);
      if (!geo) return;
      const s = stopAt(geo.stops, i),
        to =
          s?.at ??
          Math.min(geo.hi, Math.max(geo.lo, (ctx.view.panes[0].starts[i] + ctx.view.panes[0].starts[i + 1]) / 2));
      on = null;
      leave = null;
      passed = i;
      reach(geo, { i, to }, performance.now(), true);
    },
    hold(i) {
      const book = ctx.current;
      if (!book) return;
      passed = i;
      on = { book, i, page: book.pages[i], since: performance.now(), until: 0, play: true };
      run().play(on.page, 'scroll');
    },
    get playing() {
      return on?.play ? on.page : null;
    },
    get arriving() {
      return arriving;
    },
    reset() {
      on = null;
      arriving = null;
      leave = null;
      passed = null;
      moves = null;
      prev = null;
      quiet = still = 0;
    },
    halt() {
      if (arriving != null) motion.stop(own);
      arriving = null;
      on = null;
    },
  };
}
