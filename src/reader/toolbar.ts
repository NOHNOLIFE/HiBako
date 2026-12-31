import type { Ctx } from '../types/ctx.ts';
import { extend } from '../core/lang.ts';
import { lastDoc, lastTrack } from '../core/lastseen.ts';
import { storage } from '../core/store.ts';
import { readingId } from './resume.ts';
import { fmt, t, title } from '../core/locale.ts';
import { GLOBAL_TOOLS } from '../core/globaltools.ts';
import { $, shelf, say } from '../ui/dom.ts';
import { setName } from '../ui/names.ts';
import { onNewWindow, onCloneWindow } from '../ui/newwin.ts';
import { pageNumber } from '../core/pageindex.ts';
import { virtMark } from '../ui/virtmark.ts';
import { topBar, toolButton } from '../ui/topbar.ts';
import { bottomBar } from '../ui/bottombar.ts';
import { keyRow } from '../ui/keyrow.ts';
import { edgePage, edgeRefresh } from '../ui/gesture.ts';
import { isTyping } from '../ui/keyfocus.ts';
import { ambient } from '../ui/ambient.ts';
import { createRoute } from '../ui/route.ts';
import { isVirtual } from '../core/virtual.ts';
import { clock, shownName, stem } from '../core/model.ts';
import { artBook } from '../media/art.ts';
import { reading, updateProgress, toolsState } from './shell.ts';
import { EDGE_PREFS, edgeDocked, edgesChanged, pinClass, registerEdge } from '../ui/edgepins.ts';
import type { Book, Page } from '../types/model.ts';
import type { MainPage, PageId, PageLook, SheetPage } from '../types/route.ts';

extend({
  rtShelfAt: ['Book {n} of {m}', '第 {n} / {m} 本', '{m} 冊中 {n} 冊目', '{m}권 중 {n}번째'],
  rtNoDoc: [
    'No document to open yet',
    '还没有可打开的文档',
    '開ける文書がまだありません',
    '아직 열 수 있는 문서가 없습니다',
  ],
});
const shelfEl = shelf,
  TINT = 'mv2:view:tint',
  BODY: Record<PageId, string> = {
    library: '#books',
    reader: '#reader .strip',
    player: '.deck-stage',
    text: '.dr-stage',
    marks: '.overview[open] > .ov-scroll',
    thumbs: '.overview[open] > .ov-scroll',
  };
const OWNER: Record<string, readonly PageId[]> = {
  shelf: ['library'],
  deckLayer: ['player'],
  docReader: ['text'],
  shelfmarks: ['reader', 'player', 'text'],
  preview: ['reader', 'player', 'text'],
};
function wear(page: PageId): void {
  for (const el of document.body.children) {
    if (
      !(el instanceof HTMLElement) ||
      !el.matches('#shelf,#deckLayer,#docReader,#reader,#emptyNote,#hud,#preview,#shelfmarks,#foldNote')
    )
      continue;
    const away = !(OWNER[el.id] ?? ['reader']).includes(page);
    if (away ? el.inert : !el.classList.contains('page-away')) continue;
    el.inert = away;
    el.classList.toggle('page-away', away);
  }
}
const leaf = (page: Page): string => {
  const full = shownName(page);
  return stem(full.slice(full.lastIndexOf('/') + 1));
};
function look(ctx: Ctx, page: MainPage): PageLook | null {
  if (page === 'library') {
    const book = ctx.current,
      list = ctx.readingList(),
      n = book ? list.indexOf(book) + 1 : 0;
    return (
      book && {
        book,
        name: title(book),
        place: n ? fmt('rtShelfAt', { n, m: list.length }) : '',
      }
    );
  }
  if (page === 'reader') {
    const book = ctx.current;
    return (
      book && {
        book,
        page: reading.book === book ? reading.page : null,
        name: title(book),
        place: reading.text,
      }
    );
  }
  if (page === 'player') {
    const queue = ctx.media?.queue;
    if (!queue) return null;
    const track = queue.track(),
      item = track ?? lastTrack(ctx),
      el = track && ctx.media.track(),
      total = el ? ctx.player.api.duration(el) : null,
      now = el && total ? ctx.player.api.time(el) : 0;
    if (!item) return null;
    return {
      book: item.book,
      page: item.page,
      name: leaf(item.page),
      place: total ? `${clock(now)} / ${clock(total)}` : '',
      live: queue.playing(),
    };
  }
  const now = ctx.doc?.current,
    book = now && ctx.books.get(now.book),
    doc = now && book ? { book, page: book.pages[pageNumber(book, now.page)] } : lastDoc(ctx),
    at = ctx.doc?.position;
  if (!doc?.page) return null;
  const here = at?.page === doc.page.name && at.book === doc.book.id ? at : null;
  return {
    book: doc.book,
    page: doc.page,
    name: leaf(doc.page),
    place: here?.text,
  };
}

function overLook(ctx: Ctx, page: PageId, base: MainPage): PageLook | null {
  const near = page === 'marks' && (base === 'library' || base === 'reader') ? ctx.marks?.nearest() : null,
    bm = near?.book.bookmarks?.find((b) => b.id === near.id),
    file = near && bm && near.book.pages[pageNumber(near.book, bm.page)];
  if (file) return { book: near.book, page: file, name: ctx.marks.name(near.book, bm), place: title(near.book) };
  const from = look(ctx, base);
  return from && { ...from, live: false };
}

function leave(ctx: Ctx): void {
  if (ctx.transport.running) {
    ctx.media.run.handover();
    ctx.transport.stop();
  }
  ctx.flush();
  ctx.view.pause();
}

export function createToolbar(ctx: Ctx) {
  const keys = keyRow([{ id: 'fit', el: toolButton('fit', 'fit', { act: 'fit' }), tier: 2 }], {
    ctx,
    page: 'reader',
    collapse: [],
  });
  let over: { page: PageId; sheet: SheetPage } | null = null;
  const uncover = (): void => {
    over?.sheet.close();
    over = null;
  };
  const route = createRoute({
    current: () =>
      over?.sheet.live()
        ? over.page
        : shelfEl.open
          ? 'library'
          : ctx.doc?.on
            ? 'text'
            : ctx.deck?.on
              ? 'player'
              : 'reader',
    look: (page, base) => (page === 'marks' || page === 'thumbs' ? overLook(ctx, page, base) : look(ctx, page)),
    cover: (book, page, signal) => ctx.pic.find(book, page, signal).then((pic) => pic?.url ?? null),
    draw: (box, book, page) => ctx.pic.show(box, book, page),
    drop: (box) => ctx.pic.drop(box),
    can: (page, base) =>
      page === 'marks' || page === 'thumbs'
        ? !!ctx.started && !!ctx.overview?.[page].can()
        : page === 'text' && ctx.doc && !ctx.doc.on
          ? !!lastDoc(ctx)
          : true,
    uncover,
    go(page) {
      if (ctx.route.current() === 'reader') leave(ctx);
      wear(page);
      queueMicrotask(() => wear(ctx.route.current()));
      uncover();
      if (page === 'marks' || page === 'thumbs') {
        const sheet = ctx.overview![page];
        over = { page, sheet };
        return sheet.open();
      }
      if (page === 'library') return ctx.actions.shelf();
      const doc = page === 'text' && !ctx.doc.on ? lastDoc(ctx) : null;
      if (doc) return ctx.doc.open(doc.book, pageNumber(doc.book, doc.page.name));
      if (shelfEl.open) shelfEl.close();
      if (page !== 'text' && ctx.doc.on) ctx.doc.exit();
      if (page === 'reader') {
        if (ctx.deck.on) ctx.deck.exit();
      } else if (page === 'player') {
        ctx.deck.enter();
      } else if (!ctx.doc.on) say(t('rtNoDoc'));
    },
  });
  const view = topBar({
    root: $('toolbar') as HTMLElement,
    route,
    globals: GLOBAL_TOOLS.map(([act, name, label]) => toolButton(name, label, { act })),
    opened: () => updateProgress(),
    ids: {
      bar: 'bar',
      heading: 'barTitle',
      name: 'bookTitle',
      meta: 'bookMeta',
    },
  });
  ctx.route = route;
  ctx.topBar = view;
  ctx.bottomBar = bottomBar(ctx);
  return { view, keys };
}

export function install(ctx: Ctx, { view, keys }: ReturnType<typeof createToolbar>): void {
  const { bar } = view,
    { route } = ctx;
  ctx.actions.clone = () => {
    const doc = ctx.doc.current,
      track = ctx.media.queue.track();
    if (shelfEl.open) ctx.openWindow({ clone: true, openShelf: { view: ctx.shelfView(), scope: ctx.get('libScope') } });
    else if (doc) ctx.openWindow({ clone: true, book: doc.book, doc: { page: doc.page, at: doc.at } });
    else if (ctx.deck.on)
      ctx.openWindow({
        clone: true,
        deck: track ? { book: track.book.id, page: track.page.name, t: ctx.media.track()?.el.currentTime } : {},
      });
    else ctx.openWindow({ clone: true });
  };
  view.tips();
  view.bind({ hover: () => !ctx.get('gestureTop') });
  const topPin = (page: PageId): boolean => ctx.get(EDGE_PREFS[page].top) === true;
  const applyPin = (keep?: boolean): void => {
    for (const page of Object.keys(EDGE_PREFS) as PageId[]) pinClass('top', page, edgeDocked(ctx, page, 'top'));
    view.pin(edgeDocked(ctx, route.current(), 'top'), keep);
  };
  const refit = () => ctx.started && applyPin();
  addEventListener('resize', refit);
  document.addEventListener('fullscreenchange', refit);
  for (const page of Object.keys(EDGE_PREFS) as PageId[]) {
    if (page !== 'thumbs') ctx.prefs.add(EDGE_PREFS[page].top, false);
    if (page === 'marks') ctx.prefs.add(EDGE_PREFS[page].bottom, true);
    registerEdge(page, 'top', {
      pinned: () => topPin(page),
      pin(on) {
        ctx.put(EDGE_PREFS[page].top, on);
        applyPin();
        edgesChanged();
      },
    });
  }
  onCloneWindow(() => ctx.actions.clone());
  onNewWindow((target) => {
    const page = target.closest<HTMLElement>('.rt-btn')?.dataset.page;
    if (!page || !bar.contains(target)) return null;
    const el = target.closest('.rt-btn')!;
    if (page === 'library') return { el, kind: 'window', run: () => ctx.openWindow({ openShelf: {} }) };
    if (page === 'player') return { el, kind: 'deck', run: () => ctx.openWindow({ deck: {} }) };
    if (page === 'text') {
      const doc = lastDoc(ctx);
      if (doc)
        return { el, kind: 'window', run: () => ctx.openWindow({ book: doc.book.id, doc: { page: doc.page.name } }) };
    }
    if (page === 'reader') return { el, kind: 'window', run: () => ctx.openWindow() };
    if ((page === 'marks' || page === 'thumbs') && ['library', 'reader'].includes(route.base()))
      return { el, kind: 'window', run: () => ctx.openWindow({ openOverview: page }) };
    return null;
  });
  for (const event of ['docList', 'books', 'reading', 'shelves'] as const) ctx.on(event, () => route.touch());
  ctx.on('lang', () => {
    view.tips();
    view.paintRoute();
  });
  const virt: HTMLElement = virtMark('bar-virt');
  virt.hidden = true;
  view.name.before(virt);
  const { session } = storage();
  let tinted: Book | null | undefined,
    read: string | null | undefined,
    heard: Page | null = null;
  function shade(): void {
    const book = tinted;
    void (book ? route.cover(book) : Promise.resolve(null)).then((url) => {
      if (book === tinted) ambient(url);
    });
  }
  function tint(book: Book | null): void {
    if (book === tinted) return;
    tinted = book;
    session.set(TINT, book?.id ?? '');
    shade();
  }
  route.watch((page, cover) => {
    if (cover) return void (cover === tinted && shade());
    if (!page && !read && route.current() === 'text') tint(route.look('text')?.book ?? null);
  });
  route.on((page) => {
    const kept = tinted === undefined && ctx.books.get(session.get(TINT) ?? '');
    if (read === undefined) read = readingId(ctx);
    if (tinted) return;
    const base = route.base(),
      now = route.look(base);
    tint(kept || (base === 'player' ? artBook(now?.book, now?.page) : (now?.book ?? null)));
  });
  ctx.on('media', (key) => {
    if (key !== 'track' && key !== 'state') return;
    const track = ctx.media.queue.track();
    if (!track || track.page === heard || !(heard || track.playing)) return;
    heard = track.page;
    if (ctx.deck.on && !shelfEl.open) tint(artBook(track.book, track.page));
  });
  function paintDeck(): void {
    const tr = ctx.media.queue.track(),
      full = tr ? shownName(tr.page) : '';
    setName(view.name, tr?.page ?? t('deckPanel'));
    view.name.dataset.tip = view.heading.dataset.tip = full || t('deckPanel');
    view.meta.textContent = tr ? title(tr.book) : '';
  }
  function paintIdentity(): void {
    if (shelfEl.open) {
      const tab = shelfEl.querySelector<HTMLElement>('[aria-selected=true]');
      view.name.textContent =
        view.heading.dataset.tip =
        view.name.dataset.tip =
          tab?.textContent?.trim() || t('rtLibrary');
      view.meta.textContent = $('shelfCount')?.textContent ?? '';
      return;
    }
    if (ctx.deck.on) return paintDeck();
    toolsState();
    updateProgress();
  }
  ctx.on('select', (book) => {
    virt.hidden = !isVirtual(book);
    view.name.classList.toggle('virt-name', isVirtual(book));
    route.sync();
    if ((book?.id ?? null) !== read || !tinted) tint(book);
    read = book?.id ?? null;
    route.touch();
    edgeRefresh();
  });
  ctx.on('cover', (book) => route.touch(undefined, book));
  ctx.on('media', (key) => {
    if (key === 'deck') {
      route.sync();
      paintIdentity();
    } else if (key === 'track' && ctx.deck.on && !shelfEl.open) paintDeck();
    if (key === 'track' || key === 'time' || key === 'state' || key === 'deck') route.touch('player');
  });
  ctx.on('shelfview', paintIdentity);
  new MutationObserver(() => {
    if (shelfEl.open) paintIdentity();
  }).observe($('shelfCount')!, { childList: true });
  new MutationObserver(() => route.sync()).observe(shelfEl, { attributes: true, attributeFilter: ['open'] });
  let last = route.current();
  route.on((page) => {
    const from = last,
      at = route.pages.indexOf(from),
      reading = page === 'reader';
    last = page;
    if (!reading) leave(ctx);
    if (page !== 'text') ctx.doc.stop();
    wear(page);
    const moved = ctx.started && from !== page;
    applyPin(moved);
    ctx.bottomBar.turn(page, moved);
    if (reading) ctx.view.resume();
    if (ctx.started) {
      const moving = document.querySelector<HTMLElement>(BODY[page]);
      moving
        ?.getAnimations()
        .filter((a) => a.id === 'page')
        .forEach((a) => a.cancel());
      if (moving && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const style = getComputedStyle(moving);
        moving.animate(
          [
            { transform: `translateX(${at < 0 ? 0 : Math.sign(at - route.pages.indexOf(page)) * 2}%)`, opacity: 0.3 },
            { transform: 'none', opacity: 1 },
          ],
          {
            id: 'page',
            duration: parseFloat(style.getPropertyValue('--dur')),
            easing: style.getPropertyValue('--ease').trim(),
          },
        );
      }
    }
    if (reading && document.activeElement === document.body) ctx.main.focus({ preventScroll: true });
    paintIdentity();
    edgePage(moved ? from : undefined);
  });
  const TURN: Record<string, boolean | undefined> = { z: false, '[': false, '{': false, x: true, ']': true, '}': true };
  addEventListener('keydown', (e) => {
    const target = e.target instanceof Element ? e.target : null,
      overview = TURN[e.key.toLowerCase()];
    if (overview === undefined || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !ctx.started) return;
    if (isTyping(target) || target?.closest('[popover]') || document.querySelector('dialog:modal')) return;
    e.preventDefault();
    if (!e.repeat) route.turn(overview, e.shiftKey ? -1 : 1);
  });
}
