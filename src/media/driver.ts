import type { Book, Page, Seconds } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaHud, MediaPlayer, MediaRunApi, MediaState, PlayOrigin, PressFrom } from './types.ts';
import { avOf, pageKind, pageList } from '../core/model.ts';
import { hasMediaPage } from '../core/mediasource.ts';
import { stepIn } from '../core/sections.ts';
import { clipOf } from '../core/timeline.ts';

interface PlayRequest {
  book: Book;
  page: Page;
  time: Seconds;
  by: PlayOrigin;
  activity: number;
}

export function install(ctx: Ctx, S: MediaState): void {
  const { main } = ctx,
    { players } = S;
  const viewOf = (): Ctx['view'] => ctx.view;
  const head = (page: Page): Seconds => clipOf(page)?.a ?? 0;
  let queued: PlayRequest | null = null;
  const candidates = (book: Book): number[] => avOf(book).filter((i) => S.playable(book.pages[i]));
  function finished(p: MediaPlayer, failed: boolean): void {
    if (p.by === 'user' || p.by === 'auto') return S.proceed(p, failed);
    if (p.by === 'scroll' && p.book === ctx.current) ctx.engine.ended(p.page);
  }
  function claim(p: MediaPlayer): void {
    const q = queued;
    if (!q || q.page !== p.page || q.book !== p.book) return;
    if (
      q.book !== ctx.current ||
      q.activity !== ctx.view.activity ||
      !hasMediaPage(ctx.books, q.book, q.page) ||
      ctx.doc?.on ||
      p.state === 'failed' ||
      !S.playable(q.page)
    ) {
      queued = null;
      return;
    }
    if (p.state !== 'ready' || !S.inView(p)) return;
    queued = null;
    if (q.by === 'walk' || q.by === 'auto') {
      if (!S.autoplayOn() || S.pick() !== p || ctx.transport.running || run.busy()) return;
      if (q.by === 'auto' && (p.userPaused || p.done)) return;
    }
    const continuing = on(p) && p.by === q.by;
    p.by = q.by;
    S.select(p, q.by === 'scroll' ? 'switch' : 'play');
    if (continuing || S.track !== p) return;
    if (Math.abs(p.el.currentTime - q.time) > 0.001) S.selfSeek(p, q.time);
    S.start(p, { hop: q.by === 'scroll' });
  }
  function cancelAuto(): void {
    S.cancelAuto();
    if (queued?.by === 'auto' || queued?.by === 'walk') queued = null;
  }
  S.manual = () => {
    S.cancelAuto();
    queued = null;
  };
  ctx.on('select', S.manual);
  ctx.on('media', (key) => {
    if (key === 'track') cancelAuto();
    if (key === 'focus' && queued && queued.by !== 'scroll' && S.focusFile()?.page !== queued.page) cancelAuto();
  });
  ctx.on('transport', (key) => {
    if (key === 'mode' || key === 'single' || key === 'running') cancelAuto();
  });
  document.addEventListener('visibilitychange', cancelAuto);
  const on = (p: MediaPlayer): boolean => (p.state === 'ready' && !p.el.paused) || p.wantPlay;
  const playerOf = (el: Element | null | undefined): MediaPlayer | null => S.playerOf(el?.closest?.('.page') ?? null);
  const pause = (p: MediaPlayer): void => {
    if (p.by !== 'scroll') S.manual();
    if (p.wantPlay) p.wantPlay = false;
    else if (p.state === 'ready' && !p.el.paused) p.el.pause();
    p.userPaused = true;
  };

  function pauseScroll(): void {
    if (queued?.by === 'scroll') queued = null;
    for (const p of S.all()) if (p.by === 'scroll' && on(p)) pause(p);
  }
  S.changed = () => later();

  function press(p: MediaPlayer, from: PressFrom = 'bar'): void {
    S.manual();
    const i = from === 'page' && p.book === ctx.current && S.hosted(p) ? pageList(p.book).indexOf(p.page) : -1;
    if (i >= 0) S.land(i);
    if (p.state === 'failed') return;
    const tr = ctx.transport;
    if (tr.running && p === S.track && p.by === 'scroll') {
      if (on(p)) pause(p);
      tr.stop();
      return;
    }
    if (tr.running && p !== S.track) tr.stop();
    if (on(p)) {
      pause(p);
      return;
    }
    if (from === 'page') ctx.media.queue.opening(p);
    p.by = 'user';
    S.select(p, 'press');
    S.ensure(p);
    S.start(p);
    if (i >= 0 && p.kind === 'video' && !ctx.view.single)
      ctx.motion.to({ i, f: 0.5 }, { focus: i, keepInView: true, owner: 'media' });
  }

  function playerAt(page: Page): MediaPlayer | undefined {
    for (const p of players.values()) if (p.page === page && p.book === ctx.current) return p;
  }
  const run: MediaRunApi = {
    playable: (page) => S.playable(page),
    autoplays: (page) => S.autoplayOn() && pageKind(page) === 'video',
    first() {
      const p = S.pick();
      return p && !(p === S.track && p.done) ? p.page : null;
    },
    play(page, by = 'scroll', fresh = false) {
      queued = null;
      S.cancelAuto();
      const book = ctx.current,
        activity = ctx.view.activity;
      if (!book || activity == null || !hasMediaPage(ctx.books, book, page) || !S.playable(page)) return;
      const p = playerAt(page);
      const time =
        (fresh && ctx.fold.on) || p?.done ? head(page) : p?.state === 'ready' ? p.el.currentTime : S.resume(book, page);
      queued = { book, page, time, by, activity };
      if (p) claim(p);
    },
    busy: () => S.track?.kind === 'audio' && S.track.by === 'user' && on(S.track),
    state(page) {
      const p = playerAt(page);
      if (p?.state === 'failed' || !S.playable(page)) {
        if (queued?.page === page) queued = null;
        return 'failed';
      }
      if (queued?.page === page) {
        if (queued.activity === ctx.view.activity && queued.book === ctx.current) return 'wait';
        queued = null;
        return 'away';
      }
      if (!p || !S.inView(p)) return 'away';
      if (p.userPaused) return 'paused';
      if (p.wantPlay || p.state === 'loading') return 'wait';
      if (p.state === 'ready' && !p.el.paused) return 'playing';
      if (p.done) return 'done';
      if (p.state === 'ready' && p.el.ended) return 'wait';
      return 'paused';
    },
    pause: pauseScroll,
    handover() {
      const p = S.track;
      if (p?.by !== 'scroll' || !on(p)) return;
      ctx.media.queue.opening(p);
      p.by = 'user';
      S.start(p);
    },
  };

  let marked: MediaPlayer | null = null,
    markedPage: Page | null = null,
    frame = 0;
  function mark() {
    const tg = S.focusFile(),
      p = S.here(),
      page = tg?.page ?? null;
    if (p === marked && page === markedPage) return;
    marked = p;
    markedPage = page;
    ctx.emit('media', 'current');
  }
  function later() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        mark();
      });
  }
  main.addEventListener('scroll', later, { passive: true });

  function applyRate(p: MediaPlayer): void {
    p.el.defaultPlaybackRate = p.el.playbackRate = ctx.transport.speed(p.kind);
  }

  S.notify = (p, type) => {
    if (p.by === 'user' && (type === 'play' || type === 'pause')) cancelAuto();
    if (type === 'play') {
      S.select(p, 'play', { stay: true });
      later();
      ctx.emit('media', 'state');
    } else if (type === 'pause' || type === 'ended' || type === 'emptied') {
      later();
      ctx.emit('media', 'state');
    } else if (type === 'time' || type === 'durationchange') {
      if (p === marked || p === S.track) ctx.emit('media', 'time');
    } else if (type === 'meta') {
      applyRate(p);
      claim(p);
    }
  };
  ctx.on('transport', (key) => {
    if (key === 'playRate' || key === 'boost') for (const p of S.all()) applyRate(p);
  });
  ctx.on('select', () => later());

  function target(d: number): number | null {
    const book = ctx.current;
    if (!book) return null;
    const list = candidates(book).filter((i) => !ctx.fold.hidden(i)),
      cur = S.focusFile()?.i ?? viewOf().position()?.i ?? 0;
    return stepIn(list, cur, d);
  }
  const queueMode = (): boolean => !ctx.transport.running && !!S.track;
  function step(d: number): void {
    if (queueMode()) return ctx.media.queue.step(d);
    const book = ctx.current,
      i = target(d);
    if (i == null || !book) return;
    if (ctx.transport.running) return ctx.engine.goto(i);
    ctx.motion.to({ i, f: 0.5 }, { focus: i, cue: true, keepInView: true, owner: 'media' });
  }

  const bar = {
    press: (x: MediaPlayer | Element | null | undefined, from: PressFrom = 'bar'): void => {
      const p = x && 'el' in x && x.el instanceof HTMLMediaElement ? x : playerOf(x instanceof Element ? x : null);
      if (p) press(p, from);
    },
    get volume() {
      return S.volume;
    },
    get muted() {
      return S.muted || !S.volume;
    },
    setVolume: (v: unknown, hud: MediaHud | null = null) => S.setVolume(v, hud),
    stepVolume: (d: number, hud: MediaHud | null = null) => S.stepVolume(d, hud),
    setMuted: (b: boolean) => S.setMuted(b),
    volIcon: () => S.volIcon(),
    step,
    canStep: (d: number) => (queueMode() ? ctx.media.queue.canStep(d) : target(d) != null),
    hasMedia: (book: Book | null | undefined) => !!book && avOf(book).length > 0,
    hasTrack: () => !!S.track,
    run,
  };
  Object.defineProperties(ctx.media, Object.getOwnPropertyDescriptors(bar));
  Object.assign(S, { press, mark: later, markNow: mark, on, pause, finished, claim });
}
