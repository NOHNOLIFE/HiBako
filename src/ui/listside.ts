import type { Ctx } from '../types/ctx.ts';
import type { MainPage, OverviewPage, PageId } from '../types/route.ts';
import type { ListGroup, ListPane, ListSide, ListSource, PaneTools, SortKey } from '../types/panes.ts';
import { SIDE_GAP, sideWidth } from '../core/edgefit.ts';
import { make, main, iconButton, openDialog, setLabel, showing } from './dom.ts';
import { sideDock, dockable } from './sidebar.ts';
import { bulkButton } from './bulkmenu.ts';
import { openPopovers } from './noticelayer.ts';
import { EDGE_PREFS, edgeDocked, edgePinned, edgesChanged, registerEdge, setEdge, sideMin } from './edgepins.ts';
import { onNewWindow } from './newwin.ts';
import { getLook, lookButton } from './viewmode.ts';
import { itemList, jumped } from './itemlist.ts';
import type { ItemList } from './itemlist.ts';
import { renaming } from './rename.ts';
import { paneReel, scopeBar, sourceOf, wireItems } from './listpane.ts';
import type { ThumbedEl } from './listpane.ts';

export interface SideShellOptions {
  id: string;
  full: OverviewPage;
  widthPref: 'shelfmarksWidth' | 'width';
  gesturePref: 'gestureLeft' | 'gestureRight';
  widthLabel: string;
  openLabel: string;
}
export interface SideShell {
  el: HTMLElement;
  pinned(): boolean;
  show(): void;
}

type SidePage = Exclude<MainPage, 'library'>;
const sidePage = (p: PageId): p is SidePage => p === 'reader' || p === 'player' || p === 'text';

const PAGES: readonly SidePage[] = ['reader', 'player', 'text'],
  SIDES: readonly ListSide[] = ['left', 'right'];

export function sideShell(ctx: Ctx, side: ListSide, o: SideShellOptions): SideShell {
  const { t } = ctx,
    { dock: el, head, list: box, grip } = sideDock(side),
    bulk = bulkButton('side-bulk', 'side-bulk-pop'),
    scope = scopeBar(ctx, true),
    note = make('div', 'bm-empty');
  let page: SidePage = 'reader',
    src: ListSource | null = null,
    list: ItemList<unknown, ListGroup<unknown>> | null = null;
  const kept = new WeakMap<ListSource, number>(),
    toolbox = new WeakMap<ListSource, PaneTools>(),
    sorters = new WeakMap<ListSource, SortKey>();
  let sorter: SortKey | undefined;
  const pane = (): ListPane | undefined => ctx.lists.pane(page, side),
    can = (p: SidePage, s = side): boolean => {
      const at = ctx.lists.pane(p, s);
      return !!at && at.can?.() !== false;
    };
  const full = iconButton(
    'overview',
    '',
    () => {
      ctx.route.go(o.full);
      panel.float(false);
    },
    'side-open',
  );
  const look = lookButton(ctx, () => src?.look ?? (side === 'left' ? 'lookReaderL' : 'lookReaderR'), {
    cls: 'side-look',
    views: () => src?.views,
  });
  head.append(scope.el, bulk.btn, look.button, full);
  note.hidden = true;
  box.append(note);
  el.append(bulk.pop);
  el.id = o.id;
  main.before(el);

  function use(next: ListSource): void {
    if (src === next) return;
    if (src) kept.set(src, box.scrollTop);
    list?.destroy();
    src = next;
    look.sync();
    list = itemList({
      ...next,
      scroller: box,
      look: () => getLook(ctx, next.look, next.views),
      bulk,
      dragStart: () => ctx.fileCard.hide(),
    });
    if (next.tools && !toolbox.has(next))
      toolbox.set(
        next,
        next.tools(() => (src === next ? list!.picked() : [])),
      );
    const tools = toolbox.get(next);
    head.querySelector('.list-tools')?.remove();
    if (tools) head.prepend(tools.el);
    bulk.btn.hidden = !next.edit;
    if (tools) tools.keys.append(bulk.btn);
    else look.button.before(bulk.btn);
    sorter?.btn.remove();
    sorter?.pop.remove();
    sorter = sorters.get(next) ?? next.sort?.();
    if (!sorter) return;
    sorters.set(next, sorter);
    bulk.btn.before(sorter.btn);
    el.append(sorter.pop);
  }
  function draw(): boolean {
    const p = pane();
    if (el.hidden || !p) return false;
    const fresh = sourceOf(ctx, p),
      swapped = fresh !== src;
    use(fresh);
    el.setAttribute('aria-label', p.label());
    setLabel(grip, t(o.widthLabel));
    setLabel(full, t(o.openLabel));
    scope.sync(p);
    full.disabled = !fresh.count();
    toolbox.get(fresh)?.sync(fresh.count());
    sorter?.sync();
    list!.update();
    if (swapped) box.scrollTop = kept.get(fresh) ?? 0;
    note.hidden = !!list!.total;
    if (!list!.total) {
      const { text, action } = fresh.empty(),
        b = action && make('button', 'primary', action.label);
      if (b) b.onclick = () => (action.run(), draw());
      note.replaceChildren(make('p', '', text), ...(b ? [b] : []));
    }
    list!.setCur(list!.find(fresh.here?.()));
    return swapped;
  }
  function reveal(): void {
    if (!list) return;
    if (list.cur >= 0) list.reveal(list.cur, 'seen');
    else list.revealGroup();
  }
  function show(): void {
    draw();
    list?.rest();
    reveal();
  }
  ctx.lists.on((at, why) => {
    if (at !== side) return;
    if (why === 'data' && panel.pinned() !== docked(page)) ctx.lists.dock(page);
    if (el.hidden || !list || !src) return;
    if (why === 'data') draw();
    else if (typeof why === 'object') list.refresh((x: ThumbedEl) => !!x._tk && why.keys.has(x._tk));
    else {
      if (why === 'jump') jumped();
      list.setCur(list.find(src.here?.()), why === 'here');
      if (why !== 'here' && !list.browsing()) reveal();
    }
  });
  ctx.on('look', (key) => {
    const p = pane();
    if (p && (key === p.look || key === src?.look) && draw()) reveal();
  });
  ctx.on('lang', () => void draw());

  wireItems(
    ctx,
    box,
    () => ({ list, src }),
    (item, g) => {
      src!.open(item, g);
      home().focus({ preventScroll: true });
    },
  );
  onNewWindow((target) =>
    full.contains(target) && page === 'reader' && can(page)
      ? { el: full, kind: 'window', run: () => ctx.openWindow({ openOverview: o.full }) }
      : null,
  );
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  const home = (): HTMLElement => pane()?.home() ?? main,
    docked = (p: SidePage, s = side): boolean => can(p, s) && edgeDocked(ctx, p, s),
    { classList, style } = document.documentElement;
  function dock(p: SidePage, want = ctx.get(o.widthPref)): void {
    const on = docked(p),
      width = sideWidth(want, innerWidth, {
        docked: on ? SIDES.filter((s) => docked(p, s)).length : 0,
        min: sideMin(),
      }),
      room = (on ? width + 2 * SIDE_GAP : 0) + 'px';
    classList.toggle('pin-' + side + '-' + p, on);
    style.setProperty('--' + side + '-' + p, room);
    if (p !== page) return;
    style.setProperty('--' + side, sidePage(ctx.route.current()) ? room : '0px');
    el.style.setProperty('--w', width + 'px');
    if (panel.pinned() !== on) panel.pin(on);
  }
  const dockAll = (): void => PAGES.forEach((p) => dock(p));
  ctx.lists.shell(side, (p) => dock(p as SidePage));
  addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !list || !showing(el) || openDialog() || openPopovers(document).length) return;
      if (e.target instanceof Element && e.target.closest('input,textarea')) return;
      if (!list.escape()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  const panel = dockable({
    el,
    grip,
    side,
    resize(w, done) {
      dock(page, w);
      if (!done) return;
      ctx.put(o.widthPref, w);
      dockAll();
    },
    pinned: docked(page),
    can: () => sidePage(ctx.route.current()) && can(page),
    hover: () => !ctx.get(o.gesturePref),
    hold: () => !!openDialog() || renaming(el) || !!list?.dragging() || openPopovers(el).length > 0,
    get returnFocus() {
      return home();
    },
    changed(open) {
      if (!open) return;
      if (ctx.started) show();
      else queueMicrotask(show);
    },
    label: () => pane()?.label() ?? '',
    full: { can: () => !!pane() && sourceOf(ctx, pane()!).count() > 0, open: () => ctx.route.go(o.full) },
    reel() {
      const p = pane();
      return p ? paneReel(ctx, sourceOf(ctx, p)) : null;
    },
  });
  el.dataset.page = page;
  dockAll();
  addEventListener('resize', dockAll);
  for (const p of ['reader', 'text'] as const)
    registerEdge(p, side, {
      pinned: () => ctx.get(EDGE_PREFS[p][side]) === true,
      pin(on) {
        ctx.put(EDGE_PREFS[p][side], on);
        ctx.lists.dock(p);
        edgesChanged();
      },
    });
  ctx.route.on((next) => {
    if (next !== page) list?.escape();
    if (!sidePage(next)) return style.setProperty('--' + side, '0px');
    if (next === page) return dock(page);
    page = next;
    el.dataset.page = page;
    dock(page);
    if (panel.pinned()) show();
    else panel.pin(false);
  });
  ctx.actions[side === 'left' ? 'shelfmarks' : 'preview'] = () => setEdge(page, side, !edgePinned(page, side));
  return { el, pinned: panel.pinned, show: () => showing(el) && show() };
}
