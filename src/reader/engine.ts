import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import type { PlayMode } from '../types/prefs.ts';
import type { MediaRun, Walker } from './autoscroll.ts';
import {
  scrollSpeed,
  travel,
  MAX_DT,
  pageInterval,
  restTime,
  pageAction,
  pageAfter,
  ReadingProgress,
  WAIT,
} from '../core/engine.ts';
import { planBook } from '../core/reading.ts';
import { pageKind, pageList } from '../core/model.ts';
import { stop as stopFling } from '../ui/dragscroll.ts';
import { walker, observe } from './autoscroll.ts';
import { navigating } from './keys.ts';
import { panning } from './pan.ts';

interface SinglePlaying {
  i: number;
  page: Page;
  since: number;
  sample?: number;
}

export function install(ctx: Ctx): void {
  const M = (): MediaRun => ctx.media.run;
  let mode: PlayMode | null = null,
    walk: Walker | null = null,
    frame = 0,
    prev: number | null = null,
    own: Book | null = null,
    progress = new ReadingProgress(),
    waiting = 0,
    flat: boolean | null = null,
    cur: number | null = null,
    elapsed = 0,
    playing: SinglePlaying | null = null;
  const crossPlan = (list: Book[], book: Book) =>
    planBook(list, book, 1, (b) => (fits(b) ? b : null), { order: (l) => ctx.shelves.order(l), includeCurrent: true });
  const fits = (book: Book | null | undefined): boolean => !!book?.pages.length && ctx.fold.fits(book);

  function tick(now: number): void {
    step(now);
    if (!mode) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(tick);
  }
  function step(now: number): void {
    const dt = prev == null ? 0 : now - prev;
    prev = now;
    const book = ctx.current;
    if (!book || !walk) return finish();
    const single = !!ctx.single.active;
    if (single !== flat) {
      if (flat != null) {
        if (single) walk.halt();
        walk.reset();
        playing = null;
        progress = new ReadingProgress();
      }
      flat = single;
      cur = null;
      elapsed = 0;
    }
    if (ctx.view.activity == null || navigating() || panning()) return;
    if (single) return paged(now, dt, book);
    walk.tick(now);
  }
  function action(book: Book, i: number) {
    const page = book.pages[i];
    return pageAction(mode ?? 'mixed', pageKind(page) === 'image', M().playable(page), ctx.fold.hidden(i, book));
  }
  function paged(now: number, dt: number, book: Book): void {
    const i = ctx.single.index();
    if (i < 0) return ended(book);
    if (playing && i === playing.i && playing.page === book.pages[i]) return watchPage(book, now);
    playing = null;
    if (cur !== i) {
      const auto = cur == null,
        kind = action(book, i);
      cur = i;
      elapsed = waiting = 0;
      if (kind === 'play') return playPage(book, i);
      if (!kind && auto) advance(book);
      return;
    }
    const kind = pageKind(book.pages[i]),
      image = kind === 'image',
      state = ctx.view.display(i),
      step = Math.min(MAX_DT, Math.max(0, dt));
    if (state === 'wait') {
      waiting += step;
      if (waiting >= WAIT) advance(book);
      return;
    }
    if (state === 'failed') return advance(book);
    elapsed += step * ctx.transport.boost;
    const rate = ctx.transport.scrollRate;
    const local = ctx.view.local(i);
    if (local && local.left > 0) {
      if (step) ctx.view.pan(i, travel(scrollSpeed(ctx.transport.speed('scroll')), step) * local.dir);
      elapsed = 0;
      return;
    }
    if (elapsed < (image || mode !== 'mixed' ? pageInterval(rate) : restTime(rate) * ctx.view.groupSize(i))) return;
    if ((image || kind === 'doc') && action(book, i) === 'show') progress.note('display');
    advance(book);
  }
  function advance(book: Book): void {
    let last = ctx.view.groupEnd(cur ?? -1);
    if (cur != null) {
      for (let i = cur + 1; i <= last; i++) {
        if (!ctx.fold.hidden(i, book) && ctx.view.local(i)) {
          last = i - 1;
          break;
        }
      }
    }
    const r = pageAfter(book.pages.length, last, (i) => action(book, i));
    if (r.type === 'end') return ended(book);
    ctx.single.go(r.i);
    cur = r.i;
    elapsed = waiting = 0;
    if (r.type === 'play') playPage(book, r.i);
  }
  function playPage(book: Book, i: number): void {
    playing = { i, page: book.pages[i], since: performance.now() };
    M().play(playing.page, 'scroll', true);
  }
  function watchPage(book: Book, now: number): void {
    if (!playing) return;
    const s = observe(ctx, playing, now);
    if (s === 'paused') return finish();
    progress.note(s === 'away' ? 'skip' : s);
    if (s === 'play' || s === 'wait') return;
    if (s === 'done' && ctx.transport.loop === 'file') {
      playing.since = now;
      playing.sample = undefined;
      return M().play(playing.page, 'scroll');
    }
    cur = playing.i;
    playing = null;
    advance(book);
  }
  function ended(book: Book | null): void {
    if (!book || !walk) return finish();
    const tr = ctx.transport,
      cross = tr.loop === 'books';
    const list = cross ? ctx.readingList(book) : [];
    if (progress.exhausted(list.length)) return finish();
    if (!cross) return restart();
    const to = crossPlan(list, book);
    if ((!to || to === book) && ctx.fold.on && list.some((b) => b !== book)) {
      ctx.fold.none();
      return finish();
    }
    if (!to) return finish();
    if (to === book) return restart();
    own = to;
    const owner = walk;
    walk.reset();
    ctx.select(to, { auto: true });
    queueMicrotask(() => {
      if (ctx.current !== to || !mode || walk !== owner) return;
      if (ctx.single.active) firstPage();
      else if (mode === 'media') walk?.first(true);
      else walk?.top(true);
    });
  }
  function firstPage(): void {
    const book = ctx.current;
    if (!book) return;
    const r = pageAfter(book.pages.length, -1, (i) => action(book, i));
    cur = null;
    ctx.single.go(r.type === 'end' ? 0 : r.i);
  }
  function restart(): void {
    stopFling();
    cur = null;
    if (ctx.single.active) return firstPage();
    if (!walk) return;
    walk.reset();
    if (mode === 'media') walk.first();
    else walk.top();
  }

  function begin(name: PlayMode): boolean {
    const book = ctx.current;
    if (!book?.pages.length) return false;
    const was = mode;
    mode = name;
    if (!fits(book) && !(ctx.transport.loop === 'books' && crossPlan(ctx.readingList(book), book))) {
      mode = was;
      return false;
    }
    cancelAnimationFrame(frame);
    stopFling();
    walk?.halt();
    prev = null;
    progress = new ReadingProgress();
    playing = null;
    flat = null;
    cur = null;
    walk = walker(ctx, {
      ended: () => ended(ctx.current),
      stopped: finish,
      progress: (event) => progress.note(event),
    });
    if (name !== 'comic' && !ctx.single.active) {
      const page = M().first();
      if (page) walk.hold(pageList(book).indexOf(page));
      else walk.stay();
    }
    frame = requestAnimationFrame(tick);
    return true;
  }
  function halt(): void {
    cancelAnimationFrame(frame);
    frame = 0;
    if (walk?.playing || playing) M().pause();
    walk?.halt();
    mode = null;
    own = null;
    playing = null;
  }
  function finish(): void {
    const m = mode;
    halt();
    if (m) ctx.transport.report(m, false);
  }
  for (const name of ['comic', 'mixed', 'media'] as const)
    ctx.transport.drive(name, { start: () => begin(name), stop: halt });
  ctx.engine = {
    ended(page) {
      if (mode && !ctx.single.active && ctx.view.activity != null) walk?.ended(page);
    },
    goto(i) {
      if (!mode) return;
      if (ctx.single.active) ctx.motion.to({ i, f: 0.5 }, { focus: i });
      else walk?.goto(i);
    },
  };

  ctx.on('select', (book) => {
    if (!mode) return;
    if (book === own) {
      own = null;
      return;
    }
    own = null;
    playing = null;
    cur = null;
    progress = new ReadingProgress();
    walk?.halt();
    walk?.reset();
    if (!fits(book)) finish();
  });
  for (const event of ['reading', 'shelves'] as const)
    ctx.on(event, () => {
      if (mode) progress = new ReadingProgress();
    });
  ctx.on('transport', (key) => {
    if (mode && key === 'loop') progress = new ReadingProgress();
  });
  document.addEventListener('visibilitychange', () => {
    prev = null;
  });
}
