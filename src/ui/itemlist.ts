import type { BulkHandle, GroupLead, ItemSource, ListGroup, ListRef } from '../types/panes.ts';
import type { Density, FocusLook, ListLook, RowView } from '../types/prefs.ts';
import type { PageKind } from '../types/model.ts';
import type { SheetMoveAction } from './sheet.ts';
import { focusOf, rowView } from '../core/viewmode.ts';
import { layout, cell, grow, hit, range, near, CARD, CELL_MIN } from '../core/tilegrid.ts';
import type { TileGridOptions } from '../core/tilegrid.ts';
import { lens, lensRows } from '../core/lens.ts';
import { norm } from '../core/match.ts';
import { t } from '../core/locale.ts';
import { make } from './dom.ts';
import { dragging, onScrollbar, pressing, sideways, track } from './dragscroll.ts';
import { edgeRefresh } from './gesture.ts';
import { inUse } from './inuse.ts';
import { vgrid } from './vgrid.ts';
import type { VGridOptions } from './vgrid.ts';
import { hotTracker, setCur, setTier } from './tilekit.ts';
import { groupStar } from './groupstar.ts';
import type { GroupStar } from './groupstar.ts';
import { listPick } from './listpick.ts';
import { pad } from './pic.ts';
import { renaming, afterRename } from './rename.ts';

export interface ListFilter {
  text: string;
  kinds: ReadonlySet<PageKind>;
}
export interface ItemListOptions<T, G extends ListGroup<T>> extends ItemSource<T, G> {
  scroller: HTMLElement;
  into?: HTMLElement;
  look(): Pick<ListLook, 'view'> & Partial<ListLook>;
  roomy?: boolean;
  grid?: { cols: number; gap: number };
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

const HEAD = { normal: 32, roomy: 52 },
  EDGE = 8,
  ROW: NonNullable<ItemSource<unknown, ListGroup<unknown>>['rows']> = {
    mix: { normal: 52, roomy: 68, min: 320 },
    text: { normal: 34, roomy: 44, min: 280 },
  },
  LOW = { l: 84, m: 68 },
  MARGIN = 14,
  BROWSE = 1500,
  NOTCH = 50,
  REST = 160,
  CHASE = 90,
  EVERY = 800,
  PATIENCE = 6000,
  RUSH = 1.5,
  CALM = 150,
  GATHER = 50,
  LAG = 0.35;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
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
    timer = 0,
    filter: ListFilter | null = null,
    words: string[] = [],
    row: RowView | null = null,
    named = false,
    tall = 0,
    stars: GroupStar | null = null,
    shade: HTMLElement | null = null,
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
    named = groups.length > 1 && groups.some((g) => g.name);
    if (named) stars ??= groupStar<G>(starHost);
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
      key: (g) => (row ? '=' : '+') + groups[g].key,
      build: () => stars!.build(),
      place(el, g) {
        stars!.place(el, g);
        picks?.paintHead(el, g);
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
        const { w, h } = cell(vg.layout!, k),
          round = vg.layout!.round?.[k],
          tall = vg.lens ? w : h;
        if (vg.lens) el.style.setProperty('--lens-w', h + 'px');
        el.classList.toggle('t-low', !row && tall < (space.dataset.tier === 'l' ? LOW.l : LOW.m));
        el.style.borderRadius = round ? [1, 2, 4, 8].map((b) => (round & b ? 'var(--star-r)' : '0')).join(' ') : '';
        el._at = stamp;
      }
      picks?.paint(el, k);
      if (o.load) {
        const it = at(k)!;
        o.load(el, it.item, it.g, away, resized);
      }
      mark(el, k === cur);
      if (o.select) {
        if (!o.pin) el.setAttribute('aria-selected', String(k === sel));
        if (k === sel && hot.hot !== el && (held || !o.pin)) force(el);
      }
    },
    keep: () => [cur, sel],
    drop: (el) => o.drop?.(el),
    painted() {
      void measure();
      if (outdated()) resized();
      if (!vg.lens) return;
      shade!.style.transform = 'translateX(' + Math.round(vg.lens.focus - vg.width) + 'px)';
      stars?.sync();
    },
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
          grid: vg,
          rows: () => !!row,
          filtered: () => words.length > 0 || !!filter?.kinds.size,
          repaint: () => vg.paint(),
          dragStart: () => o.dragStart?.(),
          unpin,
        })
      : null;
  const edit = o.edit,
    starHost = {
      scroller,
      space,
      groups: () => groups,
      start: (g: number) => starts[g],
      grid: vg,
      rows: () => !!row,
      dragStart: () => o.dragStart?.(),
      lead: wholeLead(),
    };
  function wholeLead(): GroupLead<G> | undefined {
    const lead: GroupLead<G> | undefined =
      o.lead ??
      (edit && {
        menu: (g) => [
          [{ id: 'group', icon: 'select-all', label: t('groupPick'), run: () => picks?.pickGroup(groups.indexOf(g)) }],
          ...edit.menu([...g.items()], () => {}),
        ],
        ...(edit.sorts?.() && {
          drop: (g: G, before: G | null) =>
            edit.drop?.([...g.items()], before ? starts[groups.indexOf(before)] : total),
        }),
      });
    return (
      lead && {
        ...lead,
        why: () => (words.length || filter?.kinds.size ? t('dragFiltered') : (lead.why?.() ?? '')),
      }
    );
  }
  function mark(el: ItemEl | undefined, on: boolean): void {
    if (!el || el._cur === on) return;
    setCur(el, on, 'location');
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
      stars?.near(el ? groupAt(+el.dataset.k!) : -1);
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

  function lay(keep?: TileGridOptions['keep']): void {
    const look = o.look(),
      { view, size = 'normal' } = look,
      dens: Density = o.roomy || o.grid ? 'roomy' : 'normal',
      shape = o.shape?.() ?? 4 / 3,
      rows = o.rows ?? ROW,
      base = o.roomy && !o.card ? CARD[size] : null;
    row = rowView(view);
    const zoom = look.focus && !row && base && total ? lensFit(base, shape, focusOf(look)) : null;
    if (!zoom) lensOn(false);
    const seam = named && !row,
      inset = !o.roomy && !o.grid,
      side = seam && inset;
    space.classList.toggle('il-seam', seam);
    scroller.classList.toggle('bleed', side || (inset && !!row));
    space.dataset.view = view;
    space.dataset.size = dens;
    space.style.setProperty('--box-ar', String(1 / shape));
    for (const el of space.querySelectorAll<HTMLElement>('.t-bk.has-pic')) pad(el);
    if (!total) return vg.clear();
    const ratio =
      view === 'masonry' && !o.card
        ? (k: number) => {
            const it = at(k)!;
            return o.ratio?.(it.item, it.g);
          }
        : undefined;
    if (zoom) {
      const { top, height } = zoom;
      vg.lay(
        () =>
          layout(
            groups.map((g) => g.n),
            {
              width: top + height,
              pad: [0, 0, 0, top],
              ratio: 1 / shape,
              gap: base!.gap,
              cols: zoom.rows,
              flow: true,
              ...(named && { head: 0 }),
              masonry: ratio && ((k) => 1 / Math.max(0.4, Math.min(2, ratio(k) || shape))),
              keep,
            },
          ),
        (L) =>
          lens(L, {
            view: space.clientWidth,
            bend: zoom.bend,
            scale: zoom.edge === 'scale',
            mid: top + height / 2,
          }),
      );
      return laid(CARD[size].min);
    }
    vg.lay((width) =>
      layout(
        groups.map((g) => g.n),
        {
          width,
          ratio: shape,
          gap: 0,
          ...(row
            ? { min: rows[row].min, h: rows[row][dens] ?? rows[row].normal }
            : base
              ? { min: base.min * grow(width), gap: base.gap }
              : !o.card
                ? { min: CELL_MIN }
                : o.roomy && size === 'normal'
                  ? { gap: CARD[size].gap, min: o.card.min * 1.2, h: o.card.h.roomy }
                  : { ...(o.roomy && { gap: CARD[size].gap }), min: o.card.min, h: o.card.h.normal }),
          ...(!row && o.grid),
          ...(side && { pad: [EDGE, 0, 0, 0] as const }),
          ...(named && { head: row ? HEAD[o.roomy ? 'roomy' : 'normal'] : 0 }),
          masonry: ratio,
          keep,
        },
      ),
    );
    laid(row ? CELL_MIN : (base?.min ?? vg.layout!.w));
  }
  function laid(tier: number): void {
    setTier(space, tier);
    space.style.setProperty('--seam', vg.layout!.gap + 'px');
    tall = scroller.clientHeight;
    stamp++;
  }
  function lensOn(on: boolean): void {
    if (on === scroller.classList.contains('is-lens')) return;
    scroller.classList.toggle('is-lens', on);
    if (on) {
      shade ??= make('div', 'il-shade');
      space.append(shade);
      scroller.addEventListener('wheel', wheel, { passive: false });
    } else {
      shade?.remove();
      scroller.removeEventListener('wheel', wheel);
    }
    queueMicrotask(edgeRefresh);
  }
  function lensFit(card: { min: number; gap: number }, shape: number, look: FocusLook) {
    lensOn(true);
    space.dataset.edge = look.edge;
    shade!.style.setProperty('--dim', look.dim + '%');
    const css = getComputedStyle(space),
      top = parseFloat(css.paddingTop),
      height = scroller.clientHeight - top - parseFloat(css.paddingBottom),
      rows = lensRows({ width: space.clientWidth, height }, card, shape);
    return height > 0 ? { ...look, rows, top, height } : null;
  }
  const roll = track(scroller, 'scrollTop');
  let goal = 0,
    spot = 0,
    chasing = 0,
    chasedAt = 0,
    wheelAt = -Infinity,
    fine = false,
    resting = 0;
  function halt(): void {
    cancelAnimationFrame(chasing);
    chasing = 0;
  }
  function glideTo(to: number, smooth: boolean): void {
    goal = to;
    if (!smooth || calm.matches) {
      halt();
      scroller.scrollTop = to;
    } else if (!chasing && Math.abs(to - scroller.scrollTop) >= 1) {
      spot = scroller.scrollTop;
      chasedAt = performance.now();
      chasing = requestAnimationFrame(chase);
    }
  }
  function chase(now: number): void {
    chasing = 0;
    if (!vg.lens || Math.abs(scroller.scrollTop - spot) > 2) return;
    const d = goal - spot,
      left = d * Math.exp((-Math.max(0, now - chasedAt) / CHASE) * (1 + (d / (LAG * vg.width)) ** 2));
    chasedAt = now;
    spot = Math.abs(left) < 0.5 ? goal : goal - left;
    scroller.scrollTop = spot;
    if (spot !== goal) chasing = requestAnimationFrame(chase);
  }
  function wheel(e: WheelEvent): void {
    const Z = vg.lens,
      d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY,
      now = performance.now();
    if (!Z || e.ctrlKey || !d) return;
    e.preventDefault();
    fine = !e.deltaMode && (Math.abs(d) < NOTCH || (fine && now - wheelAt < REST));
    wheelAt = now;
    if (fine) {
      halt();
      return void roll.by(d);
    }
    const from = chasing ? goal : scroller.scrollTop;
    glideTo(Math.max(0, Math.min(Z.len, from + Math.sign(d) * (Z.step || vg.layout!.h))), true);
  }
  function rest(): void {
    clearTimeout(resting);
    if (!vg.lens?.step) return;
    resting = setTimeout(() => {
      if (!vg.lens || !scroller.clientHeight || chasing) return;
      if (dragging() || pressing()) return rest();
      glideTo(vg.lens.to(scroller.scrollTop + vg.layout!.h / 2), true);
    }, REST);
  }
  if (o.roomy) {
    scroller.addEventListener('scroll', rest, { passive: true, signal });
    scroller.addEventListener('pointerdown', halt, { capture: true, signal });
    const still = (): void => {};
    sideways(
      {
        grab: (e) =>
          !vg.lens || e.button || !scroller.contains(e.target as Node) || onScrollbar(scroller, e.clientX, e.clientY)
            ? null
            : {
                el: scroller,
                track: {
                  ...roll,
                  land(d) {
                    const at = scroller.scrollTop;
                    return vg.lens?.step ? vg.lens.to(at + d + vg.layout!.h / 2) - at : d;
                  },
                },
                move: still,
                end: still,
                cancel: still,
              },
      },
      signal,
    );
  }
  function steady(fn: () => void, still = false): void {
    const L = vg.layout,
      Z = vg.lens,
      top = scroller.scrollTop - vg.offset;
    let k = -1,
      off = 0;
    if (L && top > 0) {
      const [lo, hi] = vg.span(),
        inView = (q: number): boolean => {
          if (q < 0 || q >= L.total) return false;
          const c = cell(L, q);
          return c.top + c.h > lo && c.top < hi;
        };
      k = still
        ? (range(L, lo, hi).items[0] ?? -1)
        : inView(sel)
          ? sel
          : inView(cur)
            ? cur
            : Z
              ? hit(L, 0, top + L.h / 2, hi - lo)
              : (range(L, lo, hi).items[0] ?? -1);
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
    if (to < 0 || !vg.layout) return;
    if (!vg.lens !== !Z) reveal(to, 'center');
    else scroller.scrollTop = cell(vg.layout, to).top + vg.offset - off;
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
    stars?.sync();
  }
  const update_ = (): void => update();
  function relayout(still = false, hold = false): void {
    if (!total) return;
    const from = still && vg.layout,
      [lo, hi] = vg.span();
    steady(() => lay(from ? { from, lo, hi, hold } : null), still);
    vg.paint();
    stars?.sync();
  }
  let arranged = -Infinity,
    waiting = 0,
    measuring = false,
    holding = false,
    late = false;
  let rushing = 0,
    lastTop = 0,
    lastAt = -Infinity;
  scroller.addEventListener(
    'scroll',
    () => {
      const now = performance.now(),
        top = scroller.scrollTop;
      if (now - lastAt < 100 && Math.abs(top - lastTop) > RUSH * (now - lastAt)) rushing = now + CALM;
      lastTop = top;
      lastAt = now;
    },
    { passive: true, signal },
  );
  function resized(): void {
    if (o.look().view !== 'masonry') return;
    if (holding) return void (late = true);
    timer ||= setTimeout(arrange, Math.max(GATHER, arranged + EVERY - performance.now()));
  }
  function arrange(): void {
    timer = 0;
    if (dragging() || performance.now() < rushing) return void (timer = setTimeout(arrange, 100));
    const L = vg.layout;
    if (!L || !scroller.clientHeight) return;
    const now = (arranged = performance.now()),
      short = range(L, ...vg.span()).items.some((k) => {
        const it = at(k);
        return !!it && !!o.pending?.(it.item, it.g);
      });
    waiting = short ? waiting || now : 0;
    const hold = short && now - waiting < PATIENCE;
    if (!hold) waiting = 0;
    relayout(true, hold);
    if (hold) timer ||= setTimeout(arrange, EVERY);
  }
  function outdated(): boolean {
    const L = vg.layout,
      m = L?.m;
    if (!m || timer) return false;
    const [lo, hi] = vg.span(),
      H = hi - lo;
    return range(L, m.owed ? lo : lo - H, hi + H).items.some(m.stale);
  }
  async function measure(): Promise<void> {
    const L = vg.layout;
    if (measuring || !o.measure || !L?.m) return;
    const [lo, hi] = vg.span(),
      H = hi - lo,
      [near, ahead] = [0.5, 2].map((d) => range(L, lo - 2 * H, hi + d * H).items.map((k) => at(k)!));
    measuring = holding = true;
    late = false;
    const first = await o.measure(near);
    holding = false;
    const found = first || late || (await o.measure(ahead));
    measuring = false;
    if (found && !signal.aborted) resized();
  }
  function seen(k: number): boolean {
    const { top, h } = cell(vg.layout!, k),
      [lo, hi] = vg.span();
    return top >= lo && top + h <= hi;
  }
  function reveal(k: number, how: 'center' | 'nearest' | 'seen', smooth = false): void {
    const L = vg.layout;
    const keep = how === 'seen' || (how === 'nearest' && !!vg.lens && !smooth);
    if (L && k >= 0 && k < total && !(keep && seen(k))) {
      const c = cell(L, k),
        y = c.top + vg.offset,
        H = scroller.clientHeight;
      if (vg.lens) glideTo(vg.lens.to(c.top + c.h / 2), smooth);
      else if (how !== 'nearest') scroller.scrollTop = y - Math.max(0, (H - c.h) / 2);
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
    mark(vg.node(k), true);
    if (follow && k >= 0 && vg.layout && !browsing()) reveal(k, 'seen');
    else vg.soon();
  }
  const sizes = new ResizeObserver(() => {
    if (!vg.layout || !scroller.clientHeight) return;
    if (space.clientWidth !== vg.width || (o.roomy && o.look().focus && scroller.clientHeight !== tall)) relayout();
    else vg.paint();
  });
  sizes.observe(scroller);

  return {
    update,
    relayout: () => relayout(),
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
      const L = vg.layout;
      if (!L) return;
      const [lo, hi] = vg.span(),
        line = (d: number, far = false): number => near(L, sel, d, far, hi - lo),
        across = !!vg.lens;
      select(
        {
          left: across ? line(-1) : sel - 1,
          right: across ? line(1) : sel + 1,
          home: 0,
          end: total - 1,
          up: across ? sel - 1 : line(-1),
          down: across ? sel + 1 : line(1),
          pageUp: line(-1, true),
          pageDown: line(1, true),
        }[act],
      );
      reveal(sel, 'nearest', true);
    },
    reveal: (k, how) => reveal(k, how),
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
    dragging: () => space.classList.contains('drag-sorting'),
    multi: () => !!picks?.multi(),
    tap: (k) => !!picks?.tap(k),
    escape: () => !!stars?.escape() || !!picks?.escape(),
    clear() {
      lensOn(false);
      vg.clear();
      groups = [];
      starts = [];
      total = 0;
      cur = sel = -1;
    },
    destroy() {
      ctl.abort();
      clearTimeout(timer);
      clearTimeout(resting);
      halt();
      sizes.disconnect();
      lensOn(false);
      picks?.destroy();
      stars?.destroy();
      scroller.classList.remove('bleed');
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
