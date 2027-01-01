import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId } from '../types/model.ts';
import type { RowView } from '../types/prefs.ts';
import type { ListGroup } from '../types/panes.ts';
import type { CardEl, SetActiveOptions, ShelfState } from './state.ts';
import type { SheetMoveAction } from '../ui/sheet.ts';
import { $ } from '../ui/dom.ts';
import { extend } from '../core/lang.ts';
import { rowView } from '../core/viewmode.ts';
import { dropPicked } from '../core/selection.ts';
import { getLook } from '../ui/viewmode.ts';
import { itemList } from '../ui/itemlist.ts';
import { clipRect, showCue } from '../ui/cue.ts';
import { bulkPop } from '../ui/bulkmenu.ts';
import { openPopovers } from '../ui/noticelayer.ts';
import { remove } from './remove.ts';
import { COVER_RATIO } from '../core/covers.ts';

extend({
  dragExpired: [
    'Lost books cannot be reordered',
    '失效书籍不能拖动排序',
    '期限切れの本は並べ替えできません',
    '만료된 책은 정렬할 수 없습니다',
  ],
});
const CUE = 2000;
const MOVES: Record<string, SheetMoveAction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  PageUp: 'pageUp',
  PageDown: 'pageDown',
  Home: 'home',
  End: 'end',
};
export function install(ctx: Ctx, S: ShelfState): void {
  const { books, make, safe, t } = ctx,
    shelf = ctx.shelf as HTMLDialogElement,
    holder = $<HTMLDivElement>('books'),
    empty = make('div', 'shelf-empty');
  empty.hidden = true;
  holder.replaceChildren();
  S.shown = [];
  S.activeId = null;
  const nodes = new Map<BookId, CardEl>(),
    pop = $<HTMLDivElement>('bulkPop'),
    bulkBtn = $<HTMLButtonElement>('bulkBtn');
  let unpinning = false,
    row: RowView | null = null,
    resize = (): void => {};
  function setLook(): void {
    const was = row;
    S.viewMode = getLook(ctx, 'lookLibrary').view;
    row = rowView(S.viewMode);
    if (row !== was) nodes.clear();
  }
  setLook();
  const list = itemList<Book, ListGroup<Book>>({
    scroller: holder,
    look: () => getLook(ctx, 'lookLibrary'),
    roomy: true,
    rows: { mix: { min: 400, normal: 68 }, text: { min: 480, normal: 44 } },
    mount: { all: 0, margin: 0.75 },
    groups: () => [{ key: '', n: S.shown.length, items: () => S.shown }],
    key: (b) => b.id,
    shape: () => COVER_RATIO,
    ratio: (b) => S.ratioOf(b),
    pending: (b) => !b.coverRatio && !b.customCover?.r && !b.fp?.text && !ctx.expired(b) && !ctx.packPass.locked(b),
    build(b, _g, _row, resized) {
      resize = resized;
      let el = nodes.get(b.id);
      if (!el) nodes.set(b.id, (el = S.card(b, row)));
      return el;
    },
    sync(el, b) {
      if ((el as CardEl)._fill !== S.sig(b)) S.fill(el as CardEl, b);
    },
    drop() {
      if (nodes.size <= 360) return;
      for (const [id, el] of nodes) {
        if (nodes.size <= 240) break;
        if (!el.isConnected) nodes.delete(id);
      }
    },
    pin: (el) => S.rating?.() === el.dataset.id,
    select(k, byKey) {
      const b = S.shown[k];
      if (!b) return;
      const act = document.activeElement,
        stay = b.id === S.activeId && grid.contains(act);
      activate(b.id);
      if (byKey || stay || unpinning) return;
      if (!act?.matches('input,select,textarea') && !act?.closest('[popover]')) focus();
    },
    bulk: {
      btn: bulkBtn,
      badge: $<HTMLSpanElement>('bulkBadge'),
      pop,
      acts: $<HTMLDivElement>('bulkActions'),
      h: bulkPop(bulkBtn, pop),
    },
    edit: {
      picked: 'bulkPicked',
      scope: () => [S.view, S.scope, ctx.shelves.current()].join(),
      menu: (chosen) => S.bulkMenu(chosen),
      filtering: () => S.filtering(),
      popped(open) {
        if (open) return S.closeRate();
        const at = document.activeElement;
        if (at === document.body || at?.closest('.bulk-pop')) focus();
        S.unpin();
      },
      sorts: () => true,
      why: () => (S.view === 'expired' ? t('dragExpired') : S.filtering() ? t('dragFiltered') : ''),
      drop(chosen, at) {
        const { shown } = S;
        if (S.view === 'shelf')
          return void ctx.shelves.commit(ctx.shelves.captureTarget(), {
            kind: 'drag',
            ids: chosen.map((b) => b.id),
            shown: shown.map((b) => b.id),
            before: shown[at]?.id ?? null,
          });
        const next = dropPicked(shown, new Set(chosen), at);
        if (next !== shown) void safe(async () => S.reorder(next))();
      },
    },
  });
  const grid = holder.firstElementChild as HTMLDivElement;
  grid.setAttribute('role', 'list');
  holder.append(empty);
  function focus(): void {
    const el = S.activeId ? nodes.get(S.activeId) : null;
    if (el?.isConnected && !el.contains(document.activeElement)) el._pick.focus({ preventScroll: true });
  }
  function mark(el: CardEl, on: boolean): void {
    if (on) S.tools?.(el);
    el.classList.toggle('active', on);
    for (const x of el.querySelectorAll('button')) x.tabIndex = on ? 0 : -1;
  }
  function activate(id: BookId | null): void {
    const prev = S.activeId && S.activeId !== id ? nodes.get(S.activeId) : null,
      el = id ? nodes.get(id) : null;
    S.activeId = id;
    if (prev) mark(prev, false);
    if (el) mark(el, true);
  }
  function setActive(id: BookId | null, { focus: into = false, scroll = null, cue }: SetActiveOptions = {}): void {
    const k = S.shown.findIndex((b) => b.id === id);
    if (into || scroll) list.select(k);
    else list.point(k);
    list.reveal(scroll ? k : -1, scroll ?? 'seen');
    activate(id);
    if (cue)
      showCue(
        () => {
          const el = id && shelf.open ? nodes.get(id) : null;
          return el?.isConnected ? clipRect(el.getBoundingClientRect(), holder.getBoundingClientRect()) : null;
        },
        { flash: CUE, tone: 'here' },
      );
    if (into) focus();
  }
  grid.addEventListener('keydown', (e) => {
    if (
      e.defaultPrevented ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      !(e.target instanceof Element) ||
      !e.target.closest('.book')
    )
      return;
    if (e.key === 'Delete') {
      e.preventDefault();
      const b = S.activeId ? books.get(S.activeId) : undefined;
      if (e.repeat) return;
      if (list.multi()) safe(S.removeBooks)(list.picked());
      else if (b) safe(remove)(b);
      return;
    }
    const to = MOVES[e.key];
    if (!to) return;
    e.preventDefault();
    list.move(to);
    focus();
  });
  S.onEscape((e) => {
    const el = e.target as Element | null;
    if (
      !list.dragging() &&
      (openPopovers(shelf).length ||
        el?.closest?.('input,textarea,select') ||
        (el !== document.body && !el?.closest('#shelf,#bottombar')))
    )
      return false;
    return list.escape();
  });
  S.clearPicks = () => {
    while (list.escape());
  };
  shelf.addEventListener('close', () => shelf.open || S.clearPicks());
  S.pickedBooks = () => list.picked();
  S.picking = () => list.picked().length > 0;
  S.batch = () => (list.multi() ? list.picked() : null);
  S.grid = grid;
  S.empty = empty;
  S.nodes = nodes;
  S.tier = () => (row ? 'l' : ((grid.dataset.tier || 'l') as ReturnType<ShelfState['tier']>));
  S.mark = mark;
  S.setLook = () => {
    delete grid.dataset.tier;
    setLook();
  };
  S.place = () => {
    const top = holder.scrollTop;
    list.update();
    list.setCur(S.shown.indexOf(ctx.current!));
    holder.scrollTop = top;
  };
  S.relayoutSoon = () => resize();
  S.setActive = setActive;
  S.unpin = () => {
    unpinning = true;
    list.unpin();
    unpinning = false;
  };
}
