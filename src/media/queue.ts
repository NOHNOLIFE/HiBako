import type { Book, BookId, MediaKind, Page, PageName, Seconds } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { QueueEventKey } from '../types/events.ts';
import type { PlayScope } from '../types/prefs.ts';
import type { MediaPlayer, MediaState, QueueEntry, MediaFileRef, QueueTrackInfo } from './types.ts';
import { pageNumber as indexOf } from '../core/pageindex.ts';
import { pageKind, pageList } from '../core/model.ts';
import {
  scopeOf,
  typesOf,
  markedOf,
  groupedOf,
  passes,
  filtering,
  markKind,
  mediaOf,
  refKey,
  afterEnd,
  stepTo,
  crossTrack,
  afterRemove,
} from '../core/playlist.ts';
import { clipOf } from '../core/timeline.ts';
import { hasMediaPage } from '../core/mediasource.ts';
import { forgetTrack } from '../core/lastseen.ts';
import { keepLast } from '../core/listlast.ts';
import { showExpired } from '../reader/access.ts';
import { install as merge } from './merge.ts';
import { arranger } from './queuesort.ts';
import { favorites } from './queuefav.ts';
import type { PlaylistHandoff } from './queuefav.ts';

export function install(ctx: Ctx, S: MediaState, handoff?: PlaylistHandoff | null): void {
  const { get, put } = ctx,
    { times, playable } = S;
  const start = (p: MediaPlayer): void => S.start(p),
    selfSeek = (p: MediaPlayer, t: number): void => S.selfSeek(p, t),
    on = (p: MediaPlayer): boolean => S.on(p);
  const Q: { items: QueueEntry[] } = { items: [] };
  const emit = (key: QueueEventKey): void => ctx.emit('queue', key);

  interface QueuePref {
    scope: PlayScope;
    types: MediaKind[];
    marked: boolean;
    grouped: boolean;
  }
  type PrefField = keyof QueuePref;
  const FIELDS: {
    [F in PrefField]: [key: 'playScope' | 'playTypes' | 'playMarked' | 'playGroup', norm: (v: unknown) => QueuePref[F]];
  } = {
    scope: ['playScope', scopeOf],
    types: ['playTypes', typesOf],
    marked: ['playMarked', markedOf],
    grouped: ['playGroup', groupedOf],
  };
  const pref = {} as QueuePref;
  function load<F extends PrefField>(field: F): void {
    const [key, norm] = FIELDS[field];
    ctx.prefs.runtime(key);
    pref[field] = norm(get(key));
  }
  for (const field of Object.keys(FIELDS) as PrefField[]) load(field);
  function setPref<F extends PrefField>(field: F, value: unknown): void {
    const [key, norm] = FIELDS[field],
      v = norm(value);
    if (JSON.stringify(pref[field]) === JSON.stringify(v)) return;
    pref[field] = v;
    put(key, v);
    emit(field === 'grouped' ? 'group' : field);
    if (field !== 'scope') emit('list');
  }
  const filter = () => ({ types: pref.types, marked: pref.marked });

  const pageOf = (e: QueueEntry): Page | null => {
    const i = indexOf(e.book, e.name);
    return i < 0 ? null : e.book.pages[i];
  };
  const keyOf = (e: QueueEntry): string => refKey({ book: e.book.id, page: e.name });
  const at = (p: MediaFileRef, items: QueueEntry[] = Q.items): number =>
    items.findIndex((e) => e.book === p.book && e.name === p.page.name);
  const entriesOf = (book: Book): QueueEntry[] =>
    mediaOf(book.pages.map(pageKind)).map((i) => ({ book, name: book.pages[i].name }));
  function accepts(book: Book, i: number): boolean {
    const page = book.pages[i];
    return playable(page) && passes(pref, pageKind(page), pref.marked ? (ctx.marks.pages(book).get(i)?.n ?? 0) : 0);
  }
  const shown = (book: Book, i: number): boolean => playable(book.pages[i]) && !ctx.fold.hidden(i, book);
  const valid = (e: QueueEntry, fits = accepts) =>
    ctx.books.get(e.book.id) === e.book && !ctx.expired(e.book) && fits(e.book, indexOf(e.book, e.name));
  const oks = (items: readonly QueueEntry[] = Q.items, fits = accepts) => items.map((e) => valid(e, fits));
  function outside(book: Book, d: number, fits: typeof accepts): QueueEntry | null {
    if (ctx.books.get(book.id) !== book || ctx.expired(book)) return null;
    for (let i = d > 0 ? 0 : book.pages.length - 1; i >= 0 && i < book.pages.length; i += d)
      if (fits(book, i)) return { book, name: book.pages[i].name };
    return null;
  }
  function place(p: MediaFileRef, items: QueueEntry[] = Q.items): number {
    const k = at(p, items);
    if (k >= 0) return k;
    const i = indexOf(p.book, p.page.name),
      j = items.findIndex((e) => e.book === p.book && indexOf(e.book, e.name) > i);
    return (j < 0 ? items.length : j) - 0.5;
  }
  function setItems(items: QueueEntry[]): void {
    Q.items = items;
    invalidate();
    fav.replaceTemp(items);
    emit('list');
  }
  const replace = (book: Book): void => setItems(entriesOf(book));
  const ensure = (p: MediaFileRef): void | boolean => at(p) >= 0 || replace(p.book);
  function addBook(book: Book | null | undefined): number {
    if (!book?.pages) return 0;
    const before = Q.items.length;
    fav.edit({
      kind: 'append',
      refs: entriesOf(book)
        .filter(listed)
        .map((e) => ({ book: e.book.id, page: e.name })),
    });
    return Q.items.length - before;
  }
  const head = (page: Page): number => clipOf(page)?.a ?? 0;

  function playAt(
    book: Book | null | undefined,
    page: Page | null | undefined,
    {
      time = null,
      play = true,
      hop = false,
      seek = false,
    }: { time?: Seconds | null; play?: boolean; hop?: boolean; seek?: boolean } = {},
  ): MediaPlayer | null {
    if (!book || !playable(page) || !hasMediaPage(ctx.books, book, page) || ctx.expired(book)) return null;
    const kind = pageKind(page) as MediaKind;
    const p = S.find(book, page) ?? S.takeWarm(book, page) ?? S.build(null, book, page, kind);
    if (p.state === 'failed') p.state = 'idle';
    if (time != null && seek) S.seek(p, time);
    else if (time != null) {
      times.set(page, time);
      if (p.state === 'ready' && p.el.currentTime !== time) selfSeek(p, time);
    }
    const from = S.track;
    p.by = 'user';
    if (time != null) p.done = false;
    S.select(p, 'switch', { stay: true });
    if (S.track === p && from !== p) S.trail(from);
    if (play) S.start(p, { replay: time != null, hop });
    else {
      if (S.track === p && on(p)) S.pause(p);
      if (p.state === 'idle') void S.load(p);
    }
    return p;
  }
  function go(k: number, play: boolean, resume = false): MediaPlayer | null {
    const e = Q.items[k],
      page = e && pageOf(e);
    return page ? playAt(e.book, page, { time: resume ? S.entry(e.book, page) : head(page), play, hop: play }) : null;
  }

  interface Target {
    entry: QueueEntry;
    temporary: boolean;
    fits: typeof accepts;
  }
  function plan(p: MediaPlayer, d: number, auto: boolean): Target | null {
    const seen = S.watching(p),
      items = !seen && at(p) >= 0 ? Q.items : entriesOf(p.book),
      cur = place(p, items),
      fits = seen ? shown : accepts,
      ok = oks(items, fits),
      loop = ctx.transport.loop,
      scope = !seen ? pref.scope : loop === 'book' ? 'list' : loop;
    let entry: QueueEntry | null;
    if (auto) {
      const r = afterEnd({ scope: scope === 'file' ? 'list' : scope, ok, cur });
      if (r.type === 'stop') return null;
      entry = r.type === 'onward' ? cross() : items[r.type === 'next' ? r.next : cur];
    } else {
      const r = stepTo({ scope, ok, cur, d });
      if (!r) return null;
      entry = r.type === 'book' ? cross() : items[r.i];
    }
    function cross() {
      return crossTrack(
        items,
        ok,
        d,
        auto ? null : cur,
        ctx.readingList(),
        (l) => ctx.shelves.order(l),
        (b) => outside(b, d, fits),
      );
    }
    if (!entry) return null;
    const { book, name } = entry,
      listed = seen
        ? Q.items.some((e) => e.book === book && e.name === name)
        : items === Q.items && items.includes(entry);
    return { entry, temporary: !listed, fits };
  }
  function commit(p: MediaPlayer, target: Target | null, play: boolean): void {
    if (!target || p !== S.track || !valid(target.entry, target.fits)) return;
    const { book } = target.entry,
      page = pageOf(target.entry);
    if (!page) return;
    if (target.temporary) replace(book);
    if (p !== S.track) return;
    if (play && p.book === book && p.page === page) restart(p, head(page));
    else playAt(book, page, { time: head(page), play, hop: play });
  }
  function restart(p: MediaPlayer, t: Seconds): void {
    selfSeek(p, t);
    S.start(p, { replay: true, hop: true });
  }
  function proceed(p: MediaPlayer, failed = false): void {
    if (p !== S.track || stopLost()) return;
    const seen = S.watching(p);
    if (seen && ctx.transport.loop === 'file' && !failed) return restart(p, head(p.page));
    if (!seen && pref.scope === 'file' && !failed) {
      ensure(p);
      const m = S.mergeNext(p);
      if (m && !m.same) playAt(m.book, m.page, { time: m.time, play: true, hop: true });
      else restart(p, m?.time ?? head(p.page));
      return;
    }
    commit(p, plan(p, 1, true), true);
  }

  const plans = new Map<number, Target | null>();
  let anchor: MediaFileRef | null = null;
  const invalidate = () => plans.clear();
  ctx.on('media', (key) => {
    if (key === 'track') {
      anchor = null;
      invalidate();
    }
  });
  for (const key of ['reading', 'shelves', 'books'] as const) ctx.on(key, invalidate);
  ctx.on('queue', (key) => {
    if (key !== 'favorites' && key !== 'group') invalidate();
  });
  function planned(d: number): Target | null {
    const p = S.track;
    if (!p) return null;
    if (S.watching(p)) return plan(p, d < 0 ? -1 : 1, false);
    if (anchor?.book !== p.book || anchor.page !== p.page) {
      invalidate();
      anchor = { book: p.book, page: p.page };
    }
    d = d < 0 ? -1 : 1;
    if (!plans.has(d)) plans.set(d, plan(p, d, false));
    return plans.get(d)!;
  }
  function step(d: number): void {
    const p = S.track;
    if (p) commit(p, planned(d), on(p));
  }
  const canStep = (d: number) => !!planned(d);
  const peek = (d: number) => planned(d)?.entry ?? null;

  function removeAll(list: readonly MediaFileRef[]): void {
    const gone = new Set(list.map((x) => at(x)).filter((k) => k >= 0));
    const p = S.track,
      cur = p ? at(p) : -1;
    fav.edit({ kind: 'remove', keys: new Set(list.map((x) => refKey({ book: x.book.id, page: x.page.name }))) });
    if (!p || !gone.has(cur)) return;
    const j = afterRemove(oks(), cur - [...gone].filter((k) => k < cur).length);
    if (j == null) return end(p);
    go(j, on(p));
  }
  function end(p: MediaPlayer): void {
    if (ctx.transport.running && p.by === 'scroll') ctx.transport.stop();
    if (on(p)) S.pause(p);
    S.stop();
    forgetTrack();
  }
  function stopLost(checkExpired = true): boolean {
    const p = S.track;
    if (
      !p ||
      (ctx.books.has(p.book.id) &&
        (!checkExpired || !ctx.expired(p.book)) &&
        (!p.page.ref || ctx.books.has(p.page.ref.book)))
    )
      return false;
    end(p);
    S.dispose(p);
    return true;
  }
  function locate(item?: MediaFileRef | null): void {
    const it = item ?? (S.track && { book: S.track.book, page: S.track.page });
    if (!it?.book || !it.page) return;
    const { book, page } = it;
    if (ctx.expired(book)) return showExpired(ctx, book, () => locate(it));
    const away = book !== ctx.current;
    if (away) ctx.select(book, { keep: true });
    if (ctx.current !== book) return;
    const jump = () => {
      const i = pageList(book).indexOf(page),
        starts = ctx.view.panes[0].starts;
      if (ctx.current !== book || i < 0) return true;
      if (starts.length !== book.pages.length + 1) return false;
      ctx.motion.to({ i, f: 0.5 }, { focus: i, keepInView: !away, owner: 'locate', instant: away });
      return true;
    };
    if (!jump()) requestAnimationFrame(jump);
  }

  const listed = (e: QueueEntry): boolean => !ctx.expired(e.book) && playable(pageOf(e));
  const { move, arrangeBooks, arrangeFiles } = arranger(ctx, {
    items: () => Q.items,
    source: () => fav.api.source(),
    edit: (op) => fav.edit(op),
    pageOf,
    listed,
    indexOf,
    grouped: () => pref.grouped,
  });
  const fav = favorites(
    ctx,
    {
      items: () => Q.items,
      cleared() {
        const p = S.track;
        if (p && (p.by ?? 'user') === 'user') end(p);
      },
      replace(items) {
        Q.items = items;
        emit('list');
      },
      indexOf,
      playable,
      oks,
      go,
      emit,
      keyOf,
      hasTrackIn(items) {
        const p = S.track;
        return !!p && items.some((e) => e.book === p.book && e.name === p.page.name);
      },
      afterRemoteSync(items) {
        const p = S.track;
        if (!p || stopLost() || (p.by ?? 'user') !== 'user') return;
        if (items.some((e) => e.book === p.book && e.name === p.page.name)) return;
        const ok = oks(items),
          j = ok.indexOf(true);
        if (j < 0) end(p);
        else go(j, on(p));
      },
    },
    handoff,
  );
  function clear() {
    const p = S.track,
      had = fav.clearCurrent();
    if (p) end(p);
    else forgetTrack();
    return !!p || had;
  }

  const noteLast = (): void => {
    const p = S.track;
    if (p && at(p) >= 0) keepLast(fav.listId(), p.book.id, p.page.name);
  };
  ctx.on('media', (key) => {
    if (key === 'track') noteLast();
  });
  ctx.on('queue', (key) => {
    if (key === 'list') noteLast();
  });
  ctx.on('removed', () => stopLost());
  ctx.on('books', () => {
    stopLost();
    const before = Q.items;
    fav.refresh();
    if (before === Q.items && Q.items.length) emit('list');
  });
  function remap(id: BookId, map: ReadonlyMap<PageName, PageName | null>): void {
    const book = ctx.books.get(id);
    const to = (name: PageName): PageName | null => (map.has(name) ? (map.get(name) ?? null) : name);
    const p = S.track;
    let moved = false;
    if (p && p.book.id === id) {
      const name = to(p.page.name),
        b = book ?? p.book,
        page = name == null ? null : b.pages.find((x) => x.name === name);
      if (name == null) end(p);
      else if (page && (page !== p.page || b !== p.book)) {
        p.book = b;
        p.page = page;
        p._line = null;
        moved = true;
      }
    }
    fav.refresh();
    if (moved) ctx.emit('media', 'track');
    if (book && touches(book)) emit('list');
  }
  const touches = (book: Book): boolean => Q.items.some((e) => e.book === book);
  const affects = (book: Book) => touches(book) || pref.scope === 'books' || S.track?.book === book;
  ctx.on('marks', (book) => {
    if (touches(book) || (pref.marked && affects(book))) emit('list');
  });
  ctx.on('synced', (book, keys) => {
    if (keys.includes('pages')) {
      stopLost(false);
      remap(book.id, new Map());
    }
    if (affects(book) && keys.some((k) => k === 'bookmarks' || k === 'pages' || k === 'sources')) emit('list');
  });

  const describe = (p: MediaPlayer | null): QueueTrackInfo | null =>
    p ? { book: p.book, page: p.page, kind: p.kind, playing: on(p), by: p.by ?? 'user' } : null;
  ctx.media.queue = {
    items() {
      const p = S.track,
        F = filter(),
        merging = !!ctx.media.merge.on,
        out = [];
      for (const e of Q.items) {
        if (ctx.expired(e.book)) continue;
        const i = indexOf(e.book, e.name),
          page = i < 0 ? null : e.book.pages[i];
        if (!playable(page)) continue;
        const kind = pageKind(page) as MediaKind,
          m = ctx.marks.pages(e.book).get(i);
        const current = !!p && p.book === e.book && p.page.name === e.name;
        out.push({
          book: e.book,
          page,
          kind,
          current,
          filtered: !passes(F, kind, m?.n ?? 0),
          join: merging ? ctx.media.merge.join(e.book, page) : null,
          marks: markKind(m),
        });
      }
      return out;
    },
    track: () => describe(S.track),
    playing: () => !!S.track && on(S.track),
    resume({ book, page }, time) {
      if (time == null && !S.find(book, page) && !times.has(page)) time = S.savedPos(book, page) || undefined;
      const p = playAt(book, page, { time, play: false });
      if (p && !Q.items.length) ensure(p);
    },
    play(item, { time } = {}) {
      if (!item?.book || !item.page) return;
      if (ctx.expired(item.book)) return showExpired(ctx, item.book, () => ctx.media.queue.play(item, { time }));
      const p0 = S.find(item.book, item.page),
        from = S.entry(item.book, item.page),
        same = !!p0 && (p0 === S.track || (p0.state === 'ready' && p0.el.currentTime === from)),
        tm = time ?? (same ? null : from);
      const p = playAt(item.book, item.page, { time: tm, play: true });
      if (p) ensure(p);
    },
    opening(item) {
      const p = S.track;
      if (p?.book === item.book && p.page === item.page && p.by === 'user') return;
      if (fav.api.current()) fav.api.use(null);
      ensure(item);
    },
    toggle() {
      const p = S.track;
      if (!p) return;
      if (on(p)) S.pause(p);
      else {
        if (ctx.transport.running && p.by === 'scroll') ctx.transport.stop();
        p.by = 'user';
        start(p);
      }
    },
    step,
    prev: () => step(-1),
    next: () => step(1),
    canStep,
    peek,
    start() {
      const first = ctx.media.queue.items().find((it) => !it.filtered);
      if (first) ctx.media.queue.play(first);
    },
    remove: (item) => item?.book && item.page && removeAll([item]),
    removeAll,
    addBook,
    locate,
    move,
    arrangeBooks,
    arrangeFiles,
    clear,
    remap,
    get scope() {
      return pref.scope;
    },
    get types() {
      return [...pref.types];
    },
    get marked() {
      return pref.marked;
    },
    get grouped() {
      return pref.grouped;
    },
    filtering: () => filtering(filter()),
    setScope: (v) => setPref('scope', v),
    setTypes: (v) => setPref('types', v),
    setMarked: (b) => setPref('marked', !!b),
    setGrouped: (b) => setPref('grouped', !!b),
    favorites: fav.api,
  };
  function routeItems(): MediaFileRef[] {
    const ok = oks(),
      out: MediaFileRef[] = [];
    Q.items.forEach((e, k) => {
      if (ok[k]) out.push({ book: e.book, page: pageOf(e)! });
    });
    return out;
  }
  function playItem(
    book: Book,
    page: Page,
    opts: { time?: Seconds | null; play?: boolean; hop?: boolean } = {},
  ): MediaPlayer | null {
    const { time = null, play = true, hop = false } = opts;
    const p = playAt(book, page, { time, play, hop, seek: !hop });
    if (p) ensure(p);
    return p;
  }
  Object.assign(S, { proceed, ensure, routeItems, playItem });
  merge(ctx, S);
}
