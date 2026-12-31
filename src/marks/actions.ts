import type { Book, Bookmark, Seconds } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { Here } from '../core/recent.ts';
import type { HerePos, MarkItem, MarkPos, MarkRef, MediaTargetPos } from './types.ts';
import type { CropAt, MarksShared, MediaPlayer } from './bookmarks.ts';
import { at, point, pageKind, clipEnd, CARD_H } from '../core/model.ts';
import { recent } from '../core/recent.ts';
import { pageNumber } from '../core/pageindex.ts';
import { markTarget, resolveMark } from '../core/markcommands.ts';
import type { MarkTarget } from '../core/markcommands.ts';
import { isMedia, markIndex, cached } from './list.ts';
import { addMark, dropMark } from './commands.ts';
import { clipRect, fitRect, hideCue, showCue } from '../ui/cue.ts';
import type { CueWhere } from '../ui/cue.ts';
import type { FileRef } from '../types/panes.ts';
import { say, sayKey } from '../ui/dom.ts';
import { isMarkKey, markKey } from '../ui/markkey.ts';
import { getLook } from '../ui/viewmode.ts';

const NEAR = 2;
export function install(ctx: Ctx, S: MarksShared): void {
  const { main, view, t, fmt } = ctx;
  const playerApi = (): { time(p: MediaPlayer): number } => ctx.player.api;
  function starts(): number[] | null {
    const s = view.panes[0].starts,
      b = ctx.current;
    return b?.pages.length && s.length === b.pages.length + 1 ? s : null;
  }
  function here(): HerePos | null {
    const s = starts(),
      book = ctx.current;
    if (!s || !book) return null;
    if (view.single) {
      const a = view.anchor(),
        i = a ? pageNumber(book, a.name) : -1;
      return i < 0 || !a ? null : { i, f: a.f, x: a.x, page: a.name, h: view.stripH(book.pages[i]) };
    }
    const mid = at(s, view.top + main.clientHeight / 2),
      f = ctx.media.focus();
    const i = f?.book === book && f.kind === 'image' ? f.i : mid.i;
    const posF = i === mid.i ? mid.f : 0.5;
    return { i, f: posF, x: view.anchor()?.x, page: book.pages[i].name, h: s[i + 1] - s[i] };
  }
  S.aim = null;
  function aimAt(e?: MouseEvent): CueWhere | null {
    S.aim = null;
    const book = ctx.current,
      s = starts(),
      node = e?.target instanceof Element ? e.target.closest<HTMLElement>('.page[data-n]') : null,
      i = Number(node?.dataset.n ?? 0) - 1;
    const hit = !!e && !!node && !!s && !!book?.pages[i] && !ctx.fold.hidden(i, book);
    if (hit) {
      if (view.single) view.selected = i;
      ctx.media.land(i);
    }
    const p = target(),
      where = spotHere();
    if (hit && p && !p.player && !view.single && pageKind(book.pages[i]) === 'image' && !view.local(i)) {
      const r = (node.querySelector(':scope > :is(img, canvas)') ?? node).getBoundingClientRect();
      p.f = Math.min(1, Math.max(0, (e.clientY - r.top) / (r.height || 1)));
      S.aim = { ...p, i, page: book.pages[i].name, h: s[i + 1] - s[i] };
      return spotHere();
    }
    S.aim = p;
    return where;
  }
  function target(player?: MediaPlayer | null): HerePos | (MediaTargetPos & { player: MediaPlayer }) | null {
    if (player === undefined && S.aim) {
      if (!S.aim.player) return S.aim;
      player = S.aim.player as MediaPlayer;
    }
    const p = player === undefined ? (ctx.media.here() as MediaPlayer | null) : player,
      book = player ? player.book : ctx.current;
    if (!book || ctx.books.get(book.id) !== book) return null;
    if (p && p.book === book) {
      if (p.state === 'failed') return null;
      const i = pageNumber(book, p.page.name);
      if (book.pages[i] === p.page)
        return { i, page: p.page.name, t: Math.round((playerApi().time(p) || 0) * 1000) / 1000, player: p };
    }
    if (player) return null;
    const h = here(),
      f = ctx.media.focus();
    if (f?.book === book && f.kind === 'doc') return { i: f.i, f: 0.5, page: f.page.name, h: CARD_H };
    return h && pageKind(book.pages[h.i]) === 'image' && (!f || f.kind === 'image') ? h : null;
  }
  function spotOf({ i, at: p }: { i: number; at?: CropAt }): DOMRect | null {
    const page = ctx.current?.pages[i],
      node = view.panes[0].slots.get(i);
    if (!page || !node) return null;
    const img = pageKind(page) === 'image' ? node.querySelector<HTMLElement>(':scope > :is(img, canvas)') : null;
    let r = (img ?? node.querySelector('.mv-card, video') ?? node).getBoundingClientRect();
    if (img && page.w && page.h) {
      r = fitRect(r, page.w, page.h);
      const c = p && S.cropAt(page, p),
        k = r.width / page.w;
      if (c) r = new DOMRect(r.left + c.x * k, r.top + c.y * k, c.w * k, c.h * k);
    }
    return clipRect(r, main.getBoundingClientRect());
  }
  function spotAt(book: Book, i: number, at?: CropAt): CueWhere {
    const page = book.pages[i];
    return () => (ctx.deck.on ? ctx.deck.spot({ book, page }) : book === ctx.current ? spotOf({ i, at }) : null);
  }
  function spotHere(player?: MediaPlayer): CueWhere | null {
    const p = target(player),
      book = p?.player?.book ?? ctx.current;
    return p && book && spotAt(book, p.i, p.player || pageKind(book.pages[p.i]) !== 'image' ? undefined : p);
  }
  function spotFile({ book, page }: FileRef): CueWhere | null {
    const i = pageNumber(book, page.name);
    return i < 0 ? null : spotAt(book, i);
  }
  function mediaNow(): { i: number; t: Seconds } | null {
    const p = ctx.media.here() as MediaPlayer | null,
      b = ctx.current;
    if (!p || !b || p.book !== b) return null;
    const i = pageNumber(b, p.page.name);
    return b.pages[i] !== p.page ? null : { i, t: playerApi().time(p) || 0 };
  }
  function cursor(): ((x: MarkItem) => number) | null {
    const s = starts();
    if (!s) return null;
    const y = (ctx.motion.goal ?? view.top) + main.clientHeight / 2,
      m = mediaNow(),
      page = view.single ? ctx.view.selected : at(s, y).i;
    return (x) => {
      if (m && x.i === m.i && isMedia(x.bm)) return x.bm.t > m.t + 0.5 ? 1 : x.bm.t < m.t - 0.5 ? -1 : 0;
      const local = x.i === page && ctx.view.local(page);
      if (local) {
        const a = view.anchor();
        const diff = (('x' in x.bm ? x.bm.x : undefined) ?? x.bm.f ?? 0) - (a?.x ?? a?.f ?? 0);
        return Math.abs(diff) < 0.001 ? 0 : Math.sign(diff) * local.dir;
      }
      if (view.single) return Math.sign(x.i - page);
      const py = point(s, { i: x.i, f: x.bm.f ?? 0.5 });
      return py > y + 2 ? 1 : py < y - 2 ? -1 : 0;
    };
  }
  S.last = null;
  function seat(i: number, m: MarkPos | Bookmark): number {
    const book = ctx.current;
    const seek = book && isMedia(m) ? () => ctx.media.goto(book, book.pages[i], m.t) : null;
    const pending = view.folded?.hide[i];
    const y = ctx.motion.to(
      { i, f: m.f ?? 0.5, x: 'x' in m ? m.x : undefined },
      { focus: i, cue: true, keepInView: true, owner: 'mark', done: pending ? seek : null },
    );
    if (!pending) seek?.();
    return y ?? view.top;
  }
  function go(x: MarkItem): void {
    const y = seat(x.i, x.bm);
    S.last =
      ctx.current && !view.local(x.i)
        ? { ...markTarget(ctx.current, x.bm), top: y, t: isMedia(x.bm) ? x.bm.t : null }
        : null;
    ctx.lists.changed('left', 'jump');
  }
  const repeat = (book: Book): boolean =>
    !!S.last &&
    S.last.book === book &&
    (!view.single || view.anchor()?.name === S.last.page) &&
    !!resolveMark(ctx.books, S.last) &&
    !!markIndex(book).entry(S.last.id) &&
    Math.abs((ctx.motion.goal ?? view.top) - S.last.top) < 2 &&
    (S.last.t == null || Math.abs((mediaNow()?.t ?? S.last.t) - S.last.t) < 1.5);
  function goTo(book: Book, x: MarkItem): void {
    const target = markTarget(book, x.bm);
    if (!resolveMark(ctx.books, target)) return;
    if (book !== ctx.current) ctx.select(book);
    const live = markIndex(book).entry(target.id);
    if (ctx.current === book && live && live.i >= 0 && starts()) go(live);
  }
  function step(order: Book[], d: 1 | -1, empty: string): void {
    const book = ctx.current;
    if (!book) return;
    const books = order.includes(book) ? order : [book],
      rank = new Map(books.map((b, i) => [b, i])),
      flat = books.flatMap((b) => S.shown(b).flatMap((x) => (x.i < 0 ? [] : [{ ...x, book: b }])));
    if (!flat.length) {
      const all = books.flatMap((b) => markIndex(b).items);
      say(t(all.some((x) => x.i >= 0) ? 'bmAllHidden' : all.length ? 'bmAllGone' : empty));
      return;
    }
    if (!starts()) return;
    let k = repeat(book) && S.last ? flat.findIndex((x) => x.book === book && x.bm.id === S.last!.id) : -1;
    if (k >= 0) k += d;
    else {
      const r = rank.get(book)!,
        c = cursor()!;
      k =
        d > 0
          ? flat.findIndex((x) => rank.get(x.book)! > r || (x.book === book && c(x) > 0))
          : flat.findLastIndex((x) => rank.get(x.book)! < r || (x.book === book && c(x) < 0));
    }
    const wrap = k < 0 || k >= flat.length;
    if (wrap) k = d > 0 ? 0 : flat.length - 1;
    const x = flat[k],
      moved = x.book !== book;
    goTo(x.book, x);
    say(
      wrap
        ? t(d > 0 ? 'bmWrap' : 'bmWrapBack')
        : fmt('bmN', { n: k + 1, m: flat.length }) + (moved ? ' · ' + clipEnd(ctx.title(x.book)) : ''),
    );
  }
  async function add(player?: MediaPlayer): Promise<boolean> {
    const book = player ? player.book : ctx.current,
      p = target(player);
    hideCue();
    if (!book || ctx.books.get(book.id) !== book || !p) return false;
    const doc = pageKind(book.pages[p.i]) === 'doc';
    const close = p.player
      ? (b: Bookmark) => b.page === p.page && isMedia(b) && Math.abs(b.t - p.t) < NEAR
      : (b: Bookmark) =>
          b.page === p.page &&
          b.f != null &&
          (doc ||
            (p.x != null
              ? Math.abs((b.x ?? 0) - p.x) * (ctx.view.local(p.i)?.max ?? 1) < main.clientWidth / 2
              : Math.abs(b.f - p.f) * p.h < main.clientHeight / 2));
    const old = markIndex(book).byPage.get(p.page)?.find(close),
      image = !p.player && !doc;
    if (old) {
      const at = image ? { ...p, f: old.f ?? p.f, x: 'x' in old ? old.x : p.x } : undefined;
      showCue(spotAt(book, p.i, at), { flash: true });
      sayKey('bmExists');
      return false;
    }
    const bm: Bookmark = p.player
        ? { id: crypto.randomUUID(), page: p.page, t: p.t, created: Date.now(), name: S.fresh(book, p.page) }
        : { id: crypto.randomUUID(), page: p.page, f: p.f, ...(p.x != null && { x: p.x }), created: Date.now() },
      page = book.pages[p.i];
    if (!(await addMark(ctx, book, bm))) return false;
    const at = image ? p : undefined;
    showCue(spotAt(book, p.i, at), { flash: true });
    sayKey('bmAdded');
    if (p.player && isMedia(bm)) S.shoot(book, bm, p.player).catch((e) => console.warn(e));
    else if (image && bm.f != null) S.snap(book, bm, page, p).catch((e) => console.warn(e));
    return true;
  }
  const markRange = (player?: MediaPlayer): Promise<boolean> | undefined => ctx.range?.mark?.(player);
  const drop = (target: MarkTarget) => dropMark(ctx, target, 'entry', S.dropThumb);
  let own = false;
  function changed(book: Book): void {
    own = true;
    try {
      ctx.emit('marks', book);
    } finally {
      own = false;
    }
    redraw(book);
  }
  function redraw(book: Book): void {
    if (S.last?.book === book && (!resolveMark(ctx.books, S.last) || !markIndex(book).entry(S.last.id))) S.last = null;
    ctx.lists.changed('left');
  }
  ctx.on('marks', (book) => {
    if (!own) {
      cached(book);
      redraw(book);
    }
  });
  ctx.on('synced', (book, keys) => {
    if (keys.includes('bookmarks') || keys.includes('pages')) redraw(book);
  });
  ctx.on('removed', (book) => {
    if (S.last?.book === book) S.last = null;
  });
  function reading(): Here | null {
    const s = starts(),
      book = ctx.current;
    if (!s || !book) return null;
    let i: number,
      f = 0,
      h = 1;
    if (view.single) {
      const a = view.anchor();
      i = a ? pageNumber(book, a.name) : -1;
      if (i < 0) return null;
    } else {
      ({ i, f } = at(s, view.top + main.clientHeight / 2));
      h = s[i + 1] - s[i];
    }
    const page = book.pages[i];
    if (pageKind(page) === 'doc') return { i, v: 1 };
    if (pageKind(page) !== 'image') {
      const p = (ctx.player.list() as MediaPlayer[]).find((q) => q.book === book && q.page === page);
      return { i, v: (p ? playerApi().time(p) || 0 : 0) + 0.5 };
    }
    if (ctx.view.local(i)) {
      const a = view.anchor();
      return { i, v: (a?.x ?? a?.f ?? 0) + 0.001 };
    }
    return { i, v: view.single ? Infinity : f + 2 / Math.max(1, h) };
  }
  const lineOf = (book: Book) => {
    if (!book.bookmarks?.length) return [];
    const { line } = markIndex(book),
      hide = ctx.fold.hides(book);
    return hide ? line.filter((e) => !hide(e.i)) : line;
  };
  function nearest(order?: () => Book[]): MarkRef | null {
    const book = ctx.current;
    if (!book) return null;
    if (repeat(book) && S.last) return { book, id: S.last.id };
    const here = reading();
    return here && recent(order ?? [], book, lineOf, here);
  }
  const mk = markKey(ctx, () => ({
    add: () => add(),
    range: () => markRange(),
    spot: () => spotHere(),
    step(d) {
      const shelf = !getLook(ctx, 'lookReaderL').one;
      step(shelf ? S.shelfBooks() : ctx.current ? [ctx.current] : [], d, shelf ? S.emptyKey() : 'bmNone');
    },
  }));
  const cancel = (): void => mk.cancel();
  ctx.keys.push({
    down(e) {
      if (!isMarkKey(e)) return false;
      e.preventDefault();
      mk.down(e);
      return true;
    },
    up: mk.up,
    blur: cancel,
  });
  Object.assign(S, {
    goTo,
    add,
    markRange,
    aimAt,
    spotHere,
    spotFile,
    target,
    here,
    seat,
    starts,
    drop,
    changed,
    nearest,
    cancel,
  } satisfies Partial<MarksShared>);
}
