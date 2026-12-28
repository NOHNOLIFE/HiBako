import type { BulkHandle, ItemSource, ListGroup, ListRef } from '../types/panes.ts';
import type { Density, ListLook, RowView, ViewSize } from '../types/prefs.ts';
import type { PageKind } from '../types/model.ts';
import type { SheetMoveAction } from './sheet.ts';
import { rowView } from '../core/viewmode.ts';
import { layout, cell, range, near, CELL_MIN } from '../core/tilegrid.ts';
import { norm } from '../core/match.ts';
import { make } from './dom.ts';
import { fullName, setName } from './names.ts';
import { inUse } from './inuse.ts';
import { vgrid } from './vgrid.ts';
import type { VGridOptions } from './vgrid.ts';
import { virtMark } from './virtmark.ts';
import { hotTracker, setCur, setTier, tickCheck } from './tilekit.ts';
import { listPick } from './listpick.ts';
import { renaming, afterRename } from './rename.ts';

export interface ListFilter {
  text: string;
  kinds: ReadonlySet<PageKind>;
}
export interface ItemListOptions<T, G extends ListGroup<T>> extends ItemSource<T, G> {
  scroller: HTMLElement;
  into?: HTMLElement;
  look(): ListLook;
  roomy?: boolean;
  grid?: (width: number, size: ViewSize) => { cols: number; gap: number };
  mount?: Pick<VGridOptions, 'margin' | 'all'>;
  pin?(el: HTMLElement): boolean;
  select?(k: number, byKey: boolean): void;
  bulk?: BulkHandle;
  dragStart?(): void;
}
export interface FoundItem<T, G> {
  k: number;
  item: T;
  g: G;
  el: HTMLElement;
}
export interface ItemList<T, G extends ListGroup<T>> {
  update(filter?: ListFilter): void;
  relayout(): void;
  at(k: number): { item: T; g: G } | null;
  find(ref: ListRef | null | undefined): number;
  itemOf(target: EventTarget | null): FoundItem<T, G> | null;
  setCur(k: number, follow?: boolean): void;
  select(k: number, byKey?: boolean): void;
  move(act: SheetMoveAction): void;
  reveal(k: number, how: 'center' | 'nearest' | 'seen'): void;
  revealGroup(): void;
  browsing(): boolean;
  rest(): void;
  node(k: number): HTMLElement | undefined;
  refresh(test: (el: HTMLElement) => boolean): void;
  picked(): T[];
  point(k: number): void;
  unpin(): void;
  dragging(): boolean;
  multi(): boolean;
  tap(k: number): boolean;
  escape(): boolean;
  clear(): void;
  destroy(): void;
  readonly total: number;
  readonly cur: number;
  readonly sel: number;
}

const COMPACT = 76,
  ROOMY_MIN = 156,
  ROOMY_GAP = 12,
  HEAD = 32,
  ROOMY_HEAD = 52,
  ROW: NonNullable<ItemSource<unknown, ListGroup<unknown>>['rows']> = {
    mix: { normal: 52, roomy: 68, min: 320 },
    text: { normal: 34, roomy: 44, min: 280 },
  },
  MARGIN = 14,
  BROWSE = 1500,
  FLASH = 1500;
let jumpAt = -Infinity;
export const jumped = (): void => {
  jumpAt = performance.now();
};
type ItemEl = HTMLElement & { _cur?: boolean; _at?: number };

export function itemList<T, G extends ListGroup<T>>(o: ItemListOptions<T, G>): ItemList<T, G> {
  const { scroller } = o,
    space = make('div', 'il'),
    ctl = new AbortController(),
    { signal } = ctl;
  let groups: readonly G[] = [],
    starts: number[] = [],
    total = 0,
    cur = -1,
    sel = -1,
    stamp = 0,
    frame = 0,
    filter: ListFilter | null = null,
    words: string[] = [],
    row: RowView | null = null,
    hays = new Map<string, string>();
  (o.into ?? scroller).append(space);
  if (!o.grid && !o.roomy) space.classList.add('tile-inset');

  function groupAt(k: number): number {
    let a = 0,
      b = starts.length - 1;
    while (a < b) {
      const mid = (a + b + 1) >> 1;
      if (starts[mid] <= k) a = mid;
      else b = mid - 1;
    }
    return a;
  }
  function at(k: number): { item: T; g: G } | null {
    if (k < 0 || k >= total) return null;
    const i = groupAt(k),
      item = groups[i].items()[k - starts[i]];
    return item === undefined ? null : { item, g: groups[i] };
  }
  const idOf = (item: T, g: G): string => g.key + '/' + o.key(item, g);
  function refAt(k: number): ListRef | null {
    const it = at(k);
    return it && { group: it.g.key, key: o.key(it.item, it.g) };
  }
  function find(ref: ListRef | null | undefined): number {
    const i = ref ? groups.findIndex((g) => g.key === ref.group) : -1;
    if (i < 0) return -1;
    const j = groups[i].items().findIndex((x) => o.key(x, groups[i]) === ref!.key);
    return j < 0 ? -1 : starts[i] + j;
  }
  function passes(item: T, g: G): boolean {
    if (filter!.kinds.size && o.kind && !filter!.kinds.has(o.kind(item, g))) return false;
    if (!words.length || !o.text) return true;
    const id = idOf(item, g);
    let hay = hays.get(id);
    if (hay == null) hays.set(id, (hay = norm(o.text(item, g))));
    return words.every((w) => hay.includes(w));
  }
  function read(): void {
    groups = o.groups();
    if (words.length || filter?.kinds.size)
      groups = groups
        .map((g) => {
          const pass = g.items().filter((x) => passes(x, g));
          return { ...g, n: pass.length, items: () => pass };
        })
        .filter((g) => g.n);
    starts = [];
    total = 0;
    for (const g of groups) {
      starts.push(total);
      total += g.n;
    }
    stamp++;
    flat = null;
    picks?.sync();
  }
  let flat: { items: T[]; keys: string[] } | null = null;
  const all = (): { items: T[]; keys: string[] } =>
    (flat ??= {
      items: groups.flatMap((g) => g.items()),
      keys: groups.flatMap((g) => g.items().map((x) => o.key(x, g))),
    });

  const vg = vgrid({
    scroller,
    space,
    sized: true,
    ...o.mount,
    head: {
      key: (g) => groups[g].key,
      build() {
        const el = make('div', 'il-head');
        el.append(virtMark(), make('strong'), make('small', 'count'));
        if (picks) el.append(tickCheck());
        return el;
      },
      place(el, i) {
        const g = groups[i],
          [mark, name, count] = el.children as unknown as HTMLElement[],
          title = g.name?.() ?? '',
          text = fullName(title);
        mark.hidden = !g.virt;
        name.classList.toggle('virt-name', !!g.virt);
        el.classList.toggle('current', !!g.now);
        el.dataset.group = g.key;
        if (name.dataset.tip !== text) {
          name.dataset.tip = text;
          setName(name, title);
        }
        if (count.textContent !== String(g.n)) count.textContent = String(g.n);
        picks?.paintHead(el, i);
      },
    },
    ikey(k) {
      const it = at(k);
      return it && idOf(it.item, it.g);
    },
    isig(k) {
      const it = at(k)!;
      return (row ?? '') + '|' + (o.sig?.(it.item, it.g) ?? '');
    },
    item(k) {
      const it = at(k)!,
        el = o.build(it.item, it.g, row, resized);
      if (o.select && !o.pin) el.setAttribute('role', 'option');
      return el;
    },
    place(el: ItemEl, k, away) {
      if (el.dataset.k !== String(k)) el.dataset.k = String(k);
      if (el._at !== stamp) {
        const it = at(k)!;
        o.sync?.(el, it.item, it.g);
        el._at = stamp;
      }
      picks?.paint(el, k);
      if (o.load) {
        const it = at(k)!;
        o.load(el, it.item, it.g, away, resized);
      }
      mark(el, k === cur, performance.now() - jumpAt < FLASH);
      if (o.select) {
        if (!o.pin) el.setAttribute('aria-selected', String(k === sel));
        if (k === sel && hot.hot !== el && (held || !o.pin)) force(el);
      }
    },
    keep: () => [cur, sel],
    drop: (el) => o.drop?.(el),
  });
  const picks =
    o.edit && o.bulk
      ? listPick<T>({
          edit: o.edit,
          bulk: o.bulk,
          scroller,
          space,
          groups: () => groups,
          keys: () => all().keys,
          items: () => all().items,
          start: (g) => starts[g],
          layout: () => vg.layout,
          rows: () => !!row,
          filtered: () => words.length > 0 || !!filter?.kinds.size,
          repaint: () => vg.paint(),
          dragStart: () => o.dragStart?.(),
          unpin,
        })
      : null;
  function mark(el: ItemEl | undefined, on: boolean, flash = false): void {
    if (!el || el._cur === on) return;
    setCur(el, on, { aria: 'location', flash: on && flash && el._cur !== undefined });
    el._cur = on;
  }

  let held = false,
    inside = false,
    forcing = false,
    browsedAt = -Infinity,
    lastXY = '';
  const moved = (e: PointerEvent): void => {
    const xy = e.screenX + ',' + e.screenY;
    if (xy === lastXY) return;
    lastXY = xy;
    inside = true;
    if (!held) return;
    held = false;
    hot.refresh();
  };
  for (const type of o.pin ? (['pointermove', 'pointerover'] as const) : (['pointermove'] as const))
    scroller.addEventListener(type, moved, { capture: true, passive: true, signal });
  scroller.addEventListener('pointerleave', () => (inside = false), { signal });
  for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const)
    scroller.addEventListener(type, () => (browsedAt = performance.now()), { passive: true, signal });
  const hot = hotTracker(scroller, {
    tile: '[data-k]',
    pin: (el) =>
      el.matches('.editing,.menu-open') || !!o.pin?.(el) || (!!o.select && !forcing && (held || (!o.pin && !inside))),
    onHot(el) {
      if (!el || !o.select || forcing) return;
      setSel(+el.dataset.k!);
      o.select(sel, false);
    },
  });
  scroller.addEventListener(
    'presshold',
    (e) => {
      const el = e.pointerType === 'touch' && e.target instanceof Element && e.target.closest<HTMLElement>('[data-k]');
      if (!el) return;
      if (o.select) select(+el.dataset.k!, false);
      else hot.set(el);
    },
    { signal },
  );
  addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch' && !o.select && !hot.hot?.contains(e.target as Node)) hot.set(null);
    },
    { capture: true, signal },
  );
  function setSel(k: number): void {
    if (!o.pin) vg.node(sel)?.setAttribute('aria-selected', 'false');
    sel = k;
    if (!o.pin) vg.node(k)?.setAttribute('aria-selected', 'true');
  }
  function unpin(): void {
    hot.refresh();
    if (!inside && !hot.hot?.contains(document.activeElement)) hot.set(null);
  }
  function force(el: HTMLElement | null): void {
    forcing = true;
    hot.set(el);
    forcing = false;
  }
  function select(k: number, byKey = true): void {
    if (!total) return void (sel = -1);
    setSel(Math.max(0, Math.min(total - 1, k)));
    held = true;
    const el = vg.node(sel);
    if (el) force(el);
    o.select?.(sel, byKey);
  }

  function lay(): void {
    const { view, size = 'normal' } = o.look(),
      dens: Density = o.roomy || o.grid ? 'roomy' : 'normal',
      shape = o.shape?.() ?? 4 / 3,
      heads = groups.some((g) => g.name),
      rows = o.rows ?? ROW;
    row = rowView(view);
    space.dataset.view = view;
    space.dataset.size = dens;
    space.style.setProperty('--box-ar', String(1 / shape));
    if (!total) return vg.clear();
    vg.lay((width) =>
      layout(
        groups.map((g) => g.n),
        {
          width,
          ratio: shape,
          gap: 0,
          head: heads ? (o.roomy ? ROOMY_HEAD : HEAD) : 0,
          ...(row
            ? {
                min: rows[row].min,
                h: rows[row][dens] ?? rows[row].normal,
                space: heads ? (dens === 'roomy' ? 28 : 10) : 0,
              }
            : o.roomy
              ? {
                  min: o.card ? Math.round(o.card.min * 1.2) : ROOMY_MIN,
                  h: o.card?.h.roomy,
                  gap: ROOMY_GAP,
                  space: heads ? 28 : 0,
                }
              : o.card
                ? { min: o.card.min, h: o.card.h.normal, flow: true }
                : { min: size === 'compact' ? COMPACT : CELL_MIN, flow: true }),
          ...(!row && o.grid?.(width, size)),
          masonry:
            view === 'masonry' && !o.card
              ? (k) => {
                  const it = at(k)!;
                  return o.ratio?.(it.item, it.g);
                }
              : undefined,
        },
      ),
    );
    setTier(space, row ? CELL_MIN : vg.layout!.w);
    stamp++;
  }
  function steady(fn: () => void): void {
    const L = vg.layout,
      top = scroller.scrollTop - vg.offset;
    let k = -1,
      off = 0;
    if (L && top > 0) {
      const inView = (q: number): boolean => {
        if (q < 0 || q >= L.total) return false;
        const c = cell(L, q);
        return c.top + c.h > top && c.top < top + scroller.clientHeight;
      };
      k = inView(sel) ? sel : inView(cur) ? cur : (range(L, top, top + scroller.clientHeight).items[0] ?? -1);
      if (k >= 0) off = cell(L, k).top - top;
    }
    const anchor = refAt(k),
      was = refAt(cur),
      had = refAt(sel);
    fn();
    if (was) cur = find(was);
    if (sel >= 0) {
      const to = find(had);
      sel = total ? (to >= 0 ? to : Math.min(sel, total - 1)) : -1;
    }
    const to = find(anchor);
    if (to >= 0 && vg.layout) scroller.scrollTop = cell(vg.layout, to).top + vg.offset - off;
  }
  function update(next?: ListFilter): void {
    if (next) {
      filter = next;
      words = norm(next.text).split(' ').filter(Boolean);
    }
    if (renaming(scroller)) return afterRename(update_);
    if (!next) hays = new Map();
    steady(() => {
      read();
      lay();
    });
    vg.soon();
  }
  const update_ = (): void => update();
  function relayout(): void {
    if (!total) return;
    steady(lay);
    vg.paint();
  }
  function resized(): void {
    if (o.look().view !== 'masonry') return;
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      if (scroller.clientHeight) relayout();
    });
  }
  function seen(k: number): boolean {
    const { top, h } = cell(vg.layout!, k),
      y = top + vg.offset;
    return y >= scroller.scrollTop && y + h <= scroller.scrollTop + scroller.clientHeight;
  }
  function reveal(k: number, how: 'center' | 'nearest' | 'seen'): void {
    const L = vg.layout;
    if (L && k >= 0 && k < total && !(how === 'seen' && seen(k))) {
      const c = cell(L, k),
        y = c.top + vg.offset,
        H = scroller.clientHeight;
      if (how !== 'nearest') scroller.scrollTop = y - Math.max(0, (H - c.h) / 2);
      else if (y - MARGIN < scroller.scrollTop) scroller.scrollTop = y - MARGIN;
      else if (y + c.h + MARGIN > scroller.scrollTop + H) scroller.scrollTop = y + c.h + MARGIN - H;
    }
    vg.paint();
  }
  const browsing = (): boolean =>
    (inside && inUse(scroller)) || performance.now() - browsedAt < BROWSE || renaming(scroller);
  function setCurrent(k: number, follow = false): void {
    if (k === cur) return;
    mark(vg.node(cur), false);
    cur = k;
    mark(vg.node(k), true, performance.now() - jumpAt < FLASH);
    if (follow && k >= 0 && vg.layout && !browsing()) reveal(k, 'seen');
    else vg.soon();
  }
  const sizes = new ResizeObserver(() => {
    if (!vg.layout || !scroller.clientHeight) return;
    if (space.clientWidth !== vg.width) relayout();
    else vg.paint();
  });
  sizes.observe(scroller);

  return {
    update,
    relayout,
    at,
    find,
    itemOf(target) {
      const el = target instanceof Element ? target.closest<HTMLElement>('[data-k]') : null,
        k = el && space.contains(el) ? +el.dataset.k! : -1,
        it = at(k);
      return it && { ...it, k, el: el! };
    },
    setCur: setCurrent,
    select,
    move(act) {
      const L = vg.layout,
        H = scroller.clientHeight;
      if (!L) return;
      select(
        {
          left: sel - 1,
          right: sel + 1,
          home: 0,
          end: total - 1,
          up: near(L, sel, -1, false, H),
          down: near(L, sel, 1, false, H),
          pageUp: near(L, sel, -1, true, H),
          pageDown: near(L, sel, 1, true, H),
        }[act],
      );
      reveal(sel, 'nearest');
    },
    reveal,
    revealGroup() {
      const g = groups.findIndex((x) => x.now);
      reveal(g < 0 ? -1 : starts[g], 'seen');
    },
    browsing,
    rest() {
      browsedAt = -Infinity;
      inside = false;
    },
    point: setSel,
    unpin,
    node: (k) => vg.node(k),
    refresh: (test) => vg.refresh(test),
    picked: () => picks?.picked() ?? [],
    dragging: () => !!picks?.dragging(),
    multi: () => !!picks?.multi(),
    tap: (k) => !!picks?.tap(k),
    escape: () => !!picks?.escape(),
    clear() {
      vg.clear();
      groups = [];
      starts = [];
      total = 0;
      cur = sel = -1;
    },
    destroy() {
      ctl.abort();
      cancelAnimationFrame(frame);
      sizes.disconnect();
      picks?.destroy();
      hot.destroy();
      vg.destroy();
      space.remove();
    },
    get total() {
      return total;
    },
    get cur() {
      return cur;
    },
    get sel() {
      return sel;
    },
  };
}
