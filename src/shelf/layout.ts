import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId } from '../types/model.ts';
import type { TileMode } from '../types/prefs.ts';
import type { CardEl, SetActiveOptions, ShelfState } from './state.ts';
import { $ } from '../ui/dom.ts';
import { remove } from './remove.ts';
import { modeOf } from '../ui/viewmode.ts';
import { COVER_RATIO } from './bookcover.ts';
import { hotTracker, setTier } from '../ui/tilekit.ts';

interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
  i: number;
  col: number;
  row: number;
}
const byId = <T extends HTMLElement = HTMLElement>(id: string) => $(id) as T;

export function install(ctx: Ctx, S: ShelfState): void {
  const { books, make, safe, get } = ctx,
    shelf = ctx.shelf as HTMLDialogElement,
    holder = byId<HTMLDivElement>('books');
  const card = (...a: Parameters<ShelfState['card']>) => S.card(...a);
  const fill = (...a: Parameters<ShelfState['fill']>) => S.fill(...a);
  const sig = (...a: Parameters<ShelfState['sig']>) => S.sig(...a);
  const ratioOf = (...a: Parameters<ShelfState['ratioOf']>) => S.ratioOf(...a);
  const MIN = 168,
    grid = make('div', 'grid'),
    empty = make('div', 'shelf-empty');
  grid.setAttribute('role', 'list');
  empty.hidden = true;
  holder.replaceChildren(grid, empty);
  let slots = new Map<BookId, Slot>(),
    columns: Book[][] = [],
    laidWidth = 0,
    moveTimer: ReturnType<typeof setTimeout> | number = 0,
    frame = 0;
  S.shown = [];
  S.activeId = null;
  const nodes = new Map<BookId, CardEl>();
  const innerWidth = (): number => {
    const s = getComputedStyle(holder);
    return holder.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
  };
  function setViewMode(m: unknown): void {
    S.viewMode = modeOf(m, 'fill') as TileMode;
    grid.classList.toggle('fit', S.viewMode === 'fit');
  }
  setViewMode(get('shelfDisplay'));
  function place(animate = false): void {
    const compute = (w: number): void => {
      const gap = w < 520 ? 10 : 16,
        cols = Math.max(2, Math.floor((w + gap) / (MIN + gap))),
        cw = (w - gap * (cols - 1)) / cols,
        hs = Array<number>(cols).fill(0),
        ch = Math.round(cw * COVER_RATIO),
        masonry = S.viewMode === 'masonry';
      slots = new Map();
      columns = Array.from({ length: cols }, () => []);
      laidWidth = w;
      setTier(grid, cw);
      S.shown.forEach((b, i) => {
        let k = 0;
        if (!masonry) k = i % cols;
        else for (let j = 1; j < cols; j++) if (hs[j] < hs[k] - 1) k = j;
        const h = masonry ? Math.round(cw * ratioOf(b)) : ch;
        slots.set(b.id, { x: k * (cw + gap), y: hs[k], w: cw, h, i, col: k, row: columns[k].length });
        columns[k].push(b);
        hs[k] += h + gap;
      });
      grid.style.height = Math.max(0, ...hs.map((h) => h - gap)) + 'px';
    };
    const w0 = innerWidth();
    compute(w0);
    const w1 = innerWidth();
    if (Math.abs(w1 - w0) > 0.5) compute(w1);
    clearTimeout(moveTimer);
    grid.classList.toggle('moving', animate);
    if (animate) moveTimer = setTimeout(() => grid.classList.remove('moving'), 420);
    mount(true);
  }
  function position(el: CardEl, s: Slot): void {
    el.style.translate = s.x + 'px ' + s.y + 'px';
    el.style.width = s.w + 'px';
    el.style.height = s.h + 'px';
    el.dataset.i = String(s.i);
    el.style.setProperty('--d', Math.min(s.i, 24) * 14 + 'ms');
  }
  function mount(check = false): void {
    if (!shelf.open) return;
    const top = holder.scrollTop - grid.offsetTop,
      h = holder.clientHeight,
      lo = top - h * 0.75,
      hi = top + h * 1.75,
      want = new Set<BookId>();
    for (const b of S.shown) {
      const s = slots.get(b.id);
      if (s && s.y + s.h >= lo && s.y <= hi) want.add(b.id);
    }
    if (S.activeId && slots.has(S.activeId)) want.add(S.activeId);
    const gone = [...nodes].filter(([id, el]) => !want.has(id) && el.isConnected).map(([, el]) => el),
      act = document.activeElement;
    if (act instanceof HTMLElement && gone.some((el) => el.contains(act))) act.blur();
    for (const el of gone) if (el.isConnected) el.remove();
    for (const id of want) {
      const b = books.get(id);
      if (!b) continue;
      let el = nodes.get(id);
      if (!el) {
        el = card(b);
        nodes.set(id, el);
      } else if (check || !el.isConnected) {
        if (el._sig !== sig(b)) fill(el, b);
      }
      position(el, slots.get(id)!);
      if (!el.isConnected) grid.append(el);
    }
    if (nodes.size > 360)
      for (const [id, el] of nodes) {
        if (nodes.size <= 240) break;
        if (!el.isConnected) nodes.delete(id);
      }
  }
  holder.addEventListener(
    'scroll',
    () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          mount();
        });
    },
    { passive: true },
  );
  let relayout = 0;
  const relayoutSoon = (): void => {
    if (!relayout)
      relayout = requestAnimationFrame(() => {
        relayout = 0;
        if (shelf.open && S.shown.length) place();
      });
  };
  new ResizeObserver(() => {
    if (shelf.open && S.shown.length && Math.abs(innerWidth() - laidWidth) > 0.5) place();
  }).observe(holder);
  function mark(el: CardEl, on: boolean): void {
    if (on) S.tools?.(el);
    el.classList.toggle('active', on);
    for (const x of el.querySelectorAll('button')) x.tabIndex = on ? 0 : -1;
  }
  function setActive(
    id: BookId | null,
    { focus = false, scroll = null, pointer = false }: SetActiveOptions = {},
  ): void {
    const prev = S.activeId && S.activeId !== id ? nodes.get(S.activeId) : null;
    S.activeId = id ?? null;
    if (prev) mark(prev, false);
    if (!id || !slots.has(id)) return;
    if (scroll) reveal(id, scroll);
    else if (!nodes.get(id)?.isConnected) mount();
    const el = nodes.get(id);
    if (!el) return;
    mark(el, true);
    if (!pointer && (focus || scroll)) {
      kbd = null;
      inHot = true;
      hot.set(el);
      inHot = false;
      kbd = el;
    }
    if (focus) el._pick.focus({ preventScroll: true });
  }
  function reveal(id: BookId, how: 'center' | 'nearest'): void {
    const s = slots.get(id);
    if (!s) return;
    const top = s.y + grid.offsetTop,
      h = holder.clientHeight,
      pad = 12;
    if (how === 'center') holder.scrollTop = top + s.h / 2 - h / 2;
    else if (top < holder.scrollTop + pad) holder.scrollTop = top - pad;
    else if (top + s.h > holder.scrollTop + h - pad) holder.scrollTop = top + s.h - h + pad;
    mount();
  }
  let kbd: CardEl | null = null,
    lastXY = '',
    inHot = false;
  const hot = hotTracker(grid, {
    tile: '.book',
    scroller: holder,
    pin: (el) => el === kbd || el.classList.contains('menu-open') || S.rating?.() === el.dataset.id,
    onHot(el) {
      if (!el || inHot) return;
      S.tools?.(el as CardEl);
      if (el.dataset.id === S.activeId && grid.contains(document.activeElement)) return;
      const ae = document.activeElement,
        typing = ae?.matches('input,select,textarea') || !!ae?.closest('[popover]');
      inHot = true;
      setActive(el.dataset.id ?? null, { focus: !typing, pointer: true });
      inHot = false;
    },
  });
  grid.addEventListener(
    'pointerover',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      const xy = e.screenX + ',' + e.screenY;
      if (xy !== lastXY) {
        lastXY = xy;
        kbd = null;
      }
    },
    true,
  );
  S.unpin = () => {
    hot.refresh();
    const h = hot.hot;
    if (!grid.matches(':hover') && !h?.contains(document.activeElement)) hot.set(null);
  };
  S.hot = hot;
  function beside(s: Slot, d: number): Book | null {
    const col = columns[s.col + d];
    if (!col) return null;
    const c = s.y + s.h / 2;
    let best: Book | null = null,
      dist = Infinity;
    for (const b of col) {
      const o = slots.get(b.id)!,
        x = Math.abs(o.y + o.h / 2 - c);
      if (x < dist) {
        dist = x;
        best = b;
      }
    }
    return best;
  }
  function near(col: Book[], y: number): Book | null {
    let best: Book | null = null,
      dist = Infinity;
    for (const b of col) {
      const o = slots.get(b.id)!,
        x = Math.abs(o.y - y);
      if (x < dist) {
        dist = x;
        best = b;
      }
    }
    return best;
  }
  grid.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || !(e.target instanceof Element) || !e.target.closest('.book')) return;
    const s = S.activeId ? slots.get(S.activeId) : undefined;
    if (!s) return;
    let to: Book | null | undefined;
    switch (e.key) {
      case 'ArrowUp':
        to = columns[s.col][s.row - 1];
        break;
      case 'ArrowDown':
        to = columns[s.col][s.row + 1];
        break;
      case 'ArrowLeft':
      case 'ArrowRight': {
        const d = e.key === 'ArrowLeft' ? -1 : 1;
        to = beside(s, d) ?? S.shown[s.i + d];
        break;
      }
      case 'PageUp':
      case 'PageDown':
        to = near(columns[s.col], s.y + (e.key === 'PageUp' ? -1 : 1) * holder.clientHeight * 0.85);
        break;
      case 'Home':
        to = S.shown[0];
        break;
      case 'End':
        to = S.shown.at(-1);
        break;
      case 'Delete': {
        e.preventDefault();
        const b = S.activeId ? books.get(S.activeId) : undefined;
        if (b && !e.repeat) safe(remove)(b);
        return;
      }
      default:
        return;
    }
    e.preventDefault();
    if (to) setActive(to.id, { focus: true, scroll: 'nearest' });
  });
  S.grid = grid;
  S.empty = empty;
  S.nodes = nodes;
  S.setViewMode = setViewMode;
  S.place = place;
  S.relayoutSoon = relayoutSoon;
  S.mark = mark;
  S.setActive = setActive;
}
