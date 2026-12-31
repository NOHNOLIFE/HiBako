import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import type { Controls } from './controls.ts';
import type { ListSource } from '../types/panes.ts';
import type { StageHooks } from './stage.ts';
import { t } from '../core/locale.ts';
import { keepLast } from '../core/listlast.ts';
import { shownName } from '../core/model.ts';
import { make } from '../ui/dom.ts';
import { setName } from '../ui/names.ts';
import { pageHud } from '../ui/pagehud.ts';
import { edgesChanged } from '../ui/edgepins.ts';
import { edgeRefresh, scrollEnds } from '../ui/gesture.ts';
import { stage } from './stage.ts';
import { docMarker } from './marks.ts';
import { markKey } from '../ui/markkey.ts';
import { docSource, pageSource } from './filesource.ts';
import { controls } from './controls.ts';
import { markSources } from './marksource.ts';
import { docMenu } from './menu.ts';
import { bindKeys } from './keys.ts';
import './strings.ts';

export type ShowSource = 'open' | 'restore' | 'history';

export interface Reader {
  readonly book: Book | null;
  readonly page: Page | null;
  readonly at: number | undefined;
  show(book: Book, i: number, at?: number, source?: ShowSource): void;
  listed(): void;
  clear(key?: string): void;
  focus(): void;
  stop(): void;
  check(): void;
  transport(): void;
  marked(book: Book): void;
  relabel(): void;
  leave(): void;
  away(): void;
  back(): void;
}
export type ReaderHooks = Pick<StageHooks, 'shown' | 'moved'>;

export function createReader(ctx: Ctx, hooks: ReaderHooks): Reader {
  const layer = make('div', 'dr'),
    hud = pageHud(make('div'));
  layer.id = 'docReader';
  layer.inert = true;
  layer.className = 'dr page-away';
  const name = make('strong', 'mv-barname'),
    meta = make('small', 'mv-barmeta');
  ctx.topBar.head('text', [name, meta]);
  const ui: {
    controls?: Controls;
    menu?: ReturnType<typeof docMenu>;
  } = {};
  const view = stage(ctx, layer, {
    ...hooks,
    changed: () => refresh(),
    sync: () => sync(),
    moved(text, ratio) {
      meta.textContent = text || (view.page ? '\xa0' : '');
      hooks.moved(text, ratio);
      ui.controls?.moved(text, ratio);
      follow();
      hud.set(text, ratio);
    },
    scrolled: () => hud.flash(),
    leaving() {
      ui.menu?.close();
      if (ctx.route.base() === 'text' && ['marks', 'thumbs'].includes(ctx.route.current())) ctx.route.back();
    },
  });
  const run = view.motion;
  let timer = 0;
  function follow(): void {
    timer ||= setTimeout(() => {
      timer = 0;
      ctx.lists.changed('left', 'here');
      ctx.lists.changed('right', 'here');
    }, 100);
  }

  function sync(): void {
    const { page } = view;
    setName(name, page ?? t('drReader'));
    name.dataset.tip = page ? shownName(page) : '';
    ctx.route.touch('text');
    view.report();
    ui.controls?.sync();
  }
  function noteLast(): void {
    const { book, page } = view,
      list = ctx.doc.list.source();
    if (list && book && page && ctx.doc.list.index(book, page) >= 0) keepLast(list, book.id, page.name);
  }
  function refresh(): void {
    noteLast();
    if (ctx.route.current() === 'text') edgeRefresh();
    sync();
    for (const side of ['left', 'right'] as const) {
      ctx.lists.changed(side);
      ctx.lists.changed(side, 'show');
    }
  }

  const marker = docMarker(ctx, view);
  ui.controls = controls(
    ctx,
    {
      doc: view,
      area: view.el,
      running: () => run.on,
      flags: () => ({ dark: view.dark }),
      selecting: () => view.selecting,
    },
    {
      auto: () => view.toggleAuto(),
      turn: (d) => view.turn(d),
      zoom: (v) => view.setZoom(v),
      mark: () => view.whenReady(() => void marker.add()),
      goMark: (target) => marker.open(target),
      seek: view.seek,
      land: view.land,
      typing: () => run.stop(),
      dark: () => view.setDark(!view.dark),
      encoding: (value) => view.setEncoding(value),
      leading: (value) => view.setLeading(value),
      select: (on) => view.setSelecting(on),
    },
  );
  const marks = markSources(ctx, view, marker),
    pages = pageSource(ctx, view),
    docs = docSource(ctx, view, () => ui.controls?.navigation());
  ctx.lists.add('text', 'left', {
    look: 'lookTextL',
    sources: () => [marks.one, marks.all] as ListSource[],
    label: () => t('bookmarks'),
    home: () => view.scroller,
  });
  ctx.lists.add('text', 'right', {
    look: 'lookTextR',
    sources: () => (view.format === 'pdf' ? [docs, pages] : [docs]) as ListSource[],
    label: () => t('drListBar'),
    home: () => view.scroller,
  });
  const bar = ui.controls;
  layer.append(view.el, hud.el);
  ui.menu = docMenu(ctx, view, marker, marks.one);
  scrollEnds({ scroller: () => view.scroller, host: view.content });

  bindKeys({
    ready: () => !layer.inert,
    auto: () => view.toggleAuto(true),
    hold: run.hold,
    release: run.release,
    doc: (d) => view.turn(d),
    screen: run.screen,
    edge: (end) => view.toEdge(end),
    mark: markKey(ctx, () => marker),
    escape() {
      if (view.selecting) return view.setSelecting(false);
      run.stop();
      view.focus();
    },
  });

  document.body.append(layer);
  function relabel(): void {
    layer.setAttribute('aria-label', t('drReader'));
    refresh();
    view.relabel();
  }
  relabel();
  edgesChanged();

  return {
    get book() {
      return view.book;
    },
    get page() {
      return view.page;
    },
    get at() {
      return view.handle ? view.here() : undefined;
    },
    show(b, i, at, source = 'open') {
      if (source === 'open') ctx.doc.list.opened(b, i);
      if (b !== view.book || b.pages[i] !== view.page || !view.handle)
        void view.load(b, i, at, source === 'history', source === 'open' ? 'open' : 'restore');
      else if (at != null) view.jump(at, source === 'open' ? 'mark' : 'restore');
    },
    listed() {
      noteLast();
      ctx.lists.changed('left');
      ctx.lists.changed('right');
      bar.navigation();
    },
    clear: (key) => view.clear(key),
    focus: () => view.reclaim(),
    stop: () => run.stop(),
    transport: () => bar.sync(),
    check: () => view.check(),
    marked(book) {
      const docs = ctx.doc.list;
      if (book === view.book) {
        bar.marked();
      }
      if (book === view.book || docs.includesBook(book)) {
        ctx.lists.changed('left');
        ctx.lists.changed('right');
        bar.navigation();
      }
    },
    relabel,
    leave: () => view.leave(),
    away: () => view.away(),
    back: () => view.back(),
  };
}
