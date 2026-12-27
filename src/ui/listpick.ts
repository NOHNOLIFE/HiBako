import type { ActionAt, BulkGroups, BulkHandle, ListEdit, ListGroup } from '../types/panes.ts';
import type { TileLayout } from '../core/tilegrid.ts';
import { cell, range } from '../core/tilegrid.ts';
import { invertPicked, keepPicked, pickAt, toggleGroup } from '../core/selection.ts';
import { fmt, t } from '../core/locale.ts';
import { drawBulkMenu } from './bulkmenu.ts';
import { sharedPop } from './hoverpop.ts';
import { touching } from './inuse.ts';
import { dragSort } from './dragsort.ts';
import type { DropAim } from './dragsort.ts';
import { make, setLabel } from './dom.ts';
import { setPicked, slot, tileButton } from './tilekit.ts';

export interface ListPickHost<T> {
  edit: ListEdit<T>;
  bulk: BulkHandle;
  scroller: HTMLElement;
  space: HTMLElement;
  groups(): readonly ListGroup<T>[];
  keys(): readonly string[];
  items(): readonly T[];
  start(g: number): number;
  layout(): TileLayout | null;
  rows(): boolean;
  filtered(): boolean;
  repaint(): void;
  dragStart(): void;
  unpin(): void;
}
export interface ListPick<T> {
  sync(): void;
  paint(el: HTMLElement, k: number): void;
  paintHead(el: HTMLElement, g: number): void;
  picked(): T[];
  dragging(): boolean;
  multi(): boolean;
  tap(k: number): boolean;
  escape(): boolean;
  destroy(): void;
}
const HANDS = 'button:not(.pick),input,textarea,.t-tr,.t-kinds,.editing';

export function listPick<T>(o: ListPickHost<T>): ListPick<T> {
  const { edit, bulk, scroller, space } = o,
    ctl = new AbortController();
  let on = false,
    picked = new Set<string>(),
    last: string | null = null,
    anchor: string | null = null,
    carried: string | null = null,
    from = edit.scope?.();
  const chosen = (): T[] => (picked.size ? o.items().filter((_, k) => picked.has(o.keys()[k])) : []),
    pool = (): string[] => o.keys().filter((_, k) => !edit.skip?.(o.items()[k])),
    kOf = (target: Element): number => {
      const el = target.closest<HTMLElement>('[data-k]');
      return el && space.contains(el) ? +el.dataset.k! : -1;
    },
    sorts = (): boolean => !!edit.sorts?.();

  function menu(at: ActionAt): BulkGroups {
    const list = chosen(),
      groups = edit.menu(list, exit);
    drawBulkMenu(
      {
        picked: list.length,
        total: pool().length,
        invert: () => set(invertPicked(pool(), picked), null),
        exit() {
          at.close(true);
          exit();
        },
        groups,
      },
      at,
    );
    return groups;
  }
  const own: ActionAt = { host: bulk.acts, anchor: () => bulk.btn, close: (refocus) => bulk.h.hide(refocus) };
  function draw(all = true): void {
    space.classList.toggle('multi', on);
    if (!on && bulk.h.open()) bulk.h.hide();
    if (keys.open() && (all || !acts.dataset.page)) {
      if (picked.size) menu(card);
      else keys.hide();
    }
    if (!all && bulk.acts.dataset.page) return;
    const groups = menu(own),
      n = picked.size;
    bulk.btn.disabled = !on && !o.keys().length && !groups.some((g) => ('items' in g ? g.items : g).length);
    bulk.btn.classList.toggle('picking', on);
    bulk.badge.textContent = n ? String(n) : '';
    setLabel(bulk.btn, on ? t('bulk') + ' · ' + fmt(edit.picked, { n }) : t('bulkEnter'));
  }
  bulk.btn.addEventListener('click', () => on || set(new Set(), null), { signal: ctl.signal });
  bulk.pop.addEventListener('beforetoggle', () => draw(), { signal: ctl.signal });

  const acts = make('div', 'bulk-actions'),
    pop = make('div', 'menu-pop bulk-pop');
  let held: HTMLElement | null = null;
  const keyOf = (el: HTMLElement | null) => el?.querySelector<HTMLElement>('.t-batch'),
    card: ActionAt = { host: acts, anchor: () => keyOf(held) ?? bulk.btn, close: (refocus) => keys.hide(refocus) },
    keys = sharedPop(pop, {
      fill: () => void menu(card),
      after(btn) {
        hold(btn.closest<HTMLElement>('[data-k]'));
        edit.popped?.(true);
      },
    });
  pop.append(acts);
  scroller.after(pop);
  function hold(el: HTMLElement | null): void {
    for (const on of [false, true]) {
      held?.classList.toggle('menu-open', on);
      keyOf(held)?.setAttribute('aria-expanded', String(on));
      if (!on) held = el;
    }
  }
  pop.addEventListener('toggle', () => {
    if (pop.matches(':popover-open')) return;
    hold(null);
    edit.popped?.(false);
    o.unpin();
  });
  scroller.addEventListener('scroll', () => keys.open() && keys.hide(), { passive: true, signal: ctl.signal });
  function pickKeys(el: HTMLElement, yes: boolean): void {
    let box = el.querySelector<HTMLElement>(':scope > .t-picks');
    if (!on) return box?.remove();
    if (!box) {
      const quit = tileButton('exit', t('bulkExit'));
      quit.onclick = exit;
      box = make('span', 't-tr t-picks');
      box.append(quit);
      (el.querySelector(':scope > .t-tr') ?? el.firstElementChild!).after(box);
    }
    let key = keyOf(box);
    if (!yes) return key?.remove();
    if (!key) {
      key = tileButton('bulk', '');
      key.classList.add('t-batch');
      key.append(make('span'));
      keys.attach(key);
      box.prepend(key);
    }
    const n = String(picked.size);
    if (key.lastElementChild!.textContent === n) return;
    key.lastElementChild!.textContent = n;
    setLabel(key, t('bulk') + ' · ' + fmt(edit.picked, { n }));
  }
  function set(next: Set<string>, at: string | null, multi = true): void {
    on = multi;
    picked = next;
    anchor = at;
    o.repaint();
    draw();
  }
  function exit(): void {
    if (on) set(new Set(), null, false);
  }
  function toggle(k: number, shift = false, touch = false): void {
    const key = o.keys()[k],
      next = pickAt([...o.keys()], picked, anchor, key, shift);
    last = touch ? key : null;
    set(next.picked, next.anchor);
  }
  function pick(target: Element, shift: boolean, touch: boolean): boolean {
    const k = kOf(target);
    if (k >= 0) toggle(k, shift, touch);
    else {
      const head = target.closest<HTMLElement>('.il-head'),
        g = head ? o.groups().findIndex((x) => x.key === head.dataset.group) : -1;
      if (g < 0) return false;
      const keys = keysOf(g);
      set(toggleGroup(keys, picked), keys[0]);
    }
    return true;
  }
  space.addEventListener(
    'contextmenu',
    (e) => {
      if (!(e.target instanceof Element) || e.target.closest('input,textarea')) return;
      if (pick(e.target, e.shiftKey, touching())) e.preventDefault();
    },
    { signal: ctl.signal },
  );
  space.addEventListener(
    'click',
    (e) => {
      if (!on || !(e.target instanceof Element) || e.target.closest('.t-picks')) return;
      e.preventDefault();
      e.stopPropagation();
      pick(e.target, e.shiftKey, (e as PointerEvent).pointerType === 'touch');
    },
    { capture: true, signal: ctl.signal },
  );
  const keysOf = (g: number): string[] => o.keys().slice(o.start(g), o.start(g) + o.groups()[g].n);

  const load = (): T[] => (carried == null ? chosen() : o.items().filter((_, k) => o.keys()[k] === carried));
  function aim(x: number, y: number): DropAim<number> | null {
    const L = o.layout(),
      r = space.getBoundingClientRect(),
      px = x - r.left,
      py = y - r.top;
    if (!L?.total) return null;
    const near = range(L, py - scroller.clientHeight, py + scroller.clientHeight).items;
    let k = -1,
      best = Infinity;
    for (const i of near) {
      const c = cell(L, i),
        d = Math.max(0, c.x - px, px - c.x - c.w) + 4 * Math.max(0, c.top - py, py - c.top - c.h);
      if (d < best) [k, best] = [i, d];
    }
    if (k < 0) return null;
    const over = cell(L, k),
      flat = o.rows() && over.w > L.w * 0.75 && over.w > space.clientWidth * 0.6,
      after = flat ? py > over.top + over.h / 2 : px > over.x + over.w / 2,
      list = load(),
      want = k + (after ? 1 : 0),
      to = edit.aim ? edit.aim(list, want) : want;
    if (to == null) return null;
    const bar = (i: number, end: boolean): DropAim<number>['line'] => {
      const c = cell(L, i),
        head = !end && L.heads?.[c.g],
        lead = head && head.h && i === o.start(c.g) && to !== k && whole(list, c.g) ? head : null,
        top = lead ? Math.min(lead.y, c.top) : c.top;
      if (flat) return { x: c.x + 6, y: Math.max(0, (end ? c.top + c.h : top) - 1), w: c.w - 12, h: 2 };
      const out = L.gap && L.gap / 2 + 2,
        at = end ? c.x + c.w + L.gap / 2 - 2 : c.x - L.gap / 2 - 2;
      return { x: Math.max(-out, Math.min(space.clientWidth - 4 + out, at)), y: top, w: 4, h: c.top + c.h - top };
    };
    if (to === want) return { line: bar(k, after), value: to };
    const tail = to === L.total || (to > 0 && inGroup(list, to - 1) && !inGroup(list, to));
    return { line: bar(tail ? to - 1 : to, tail), value: to };
  }
  const groupAt = (k: number): number => o.groups().findIndex((g, i) => k >= o.start(i) && k < o.start(i) + g.n);
  function inGroup(list: readonly T[], k: number): boolean {
    const g = groupAt(k);
    return g >= 0 && !whole(list, g) && o.groups()[g].items().includes(list[0]);
  }
  function whole(list: readonly T[], g: number): boolean {
    const items = o.groups()[g].items();
    return !items.includes(list[0]) || items.every((x) => list.includes(x));
  }
  let source: unknown;
  function grab(target: Element): boolean {
    carried = null;
    return sorts() && !target.closest(HANDS) && !!target.closest('.is-picked');
  }
  const dragger = dragSort<number>({
    area: space,
    scroller,
    layer: space,
    grab,
    hold(target) {
      if (grab(target)) return true;
      carried = (!on && sorts() && !target.closest(HANDS) && o.keys()[kOf(target)]) || null;
      return !!carried;
    },
    count: () => load().length,
    why: () => (o.filtered() ? t('dragFiltered') : (edit.why?.(load()) ?? '')),
    start() {
      source = edit.scope?.();
      o.dragStart();
    },
    aim,
    drop(to) {
      if (source === edit.scope?.()) edit.drop?.(load(), to);
    },
  });

  function mark(el: HTMLElement, yes: boolean): void {
    if (on) slot(el, 'tl');
    setPicked(el, yes);
    el.toggleAttribute('data-nodrag', yes && sorts());
    const to = el.querySelector(':scope > .pick') ?? el;
    if (yes) to.setAttribute('aria-description', t('picked'));
    else to.removeAttribute('aria-description');
  }
  return {
    sync() {
      const now = edit.scope?.();
      if (now !== from) {
        dragger.cancel();
        from = now;
        on = false;
        picked = new Set();
        anchor = null;
      }
      const had = picked.size;
      ({ picked, anchor } = keepPicked([...o.keys()], picked, anchor));
      if (had && !picked.size && !o.filtered() && !edit.filtering?.()) on = false;
      draw(false);
    },
    paint(el, k) {
      const key = o.keys()[k],
        yes = picked.has(key);
      mark(el, yes);
      pickKeys(el, yes);
      el.classList.toggle('pick-last', on && key === last);
    },
    paintHead: (el, g) => mark(el, picked.size > 0 && keysOf(g).every((x) => picked.has(x))),
    picked: chosen,
    dragging: () => space.classList.contains('drag-sorting'),
    multi: () => on,
    tap(k) {
      if (on) toggle(k);
      return on;
    },
    escape() {
      if (dragger.cancel()) return true;
      if (!on) return false;
      exit();
      return true;
    },
    destroy() {
      ctl.abort();
      bulk.btn.classList.remove('picking');
      bulk.badge.textContent = '';
      keys.hide();
      pop.remove();
      dragger.stop();
    },
  };
}
