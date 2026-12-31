import { range, cell, groupOf } from '../core/tilegrid.ts';
import type { TileBox, TileLayout } from '../core/tilegrid.ts';
import type { Lens } from '../core/lens.ts';
type VGridEl = HTMLElement & {
  _vk?: string;
  _sig?: string;
  _pos?: string;
};
export interface VGridOptions {
  scroller: HTMLElement;
  space: HTMLElement;
  head?: { key(g: number): string; build(g: number): HTMLElement; place(el: HTMLElement, g: number): void };
  ikey(k: number): string | null | undefined;
  item(k: number): HTMLElement;
  isig?: (k: number) => string;
  place?: (el: HTMLElement, k: number, away: number) => void;
  keep?: () => Iterable<number>;
  drop?: (el: HTMLElement) => void;
  sized?: boolean;
  extra?: number;
  margin?: number;
  all?: number;
  painted?(): void;
}
export interface VGridHandle {
  set(layout: TileLayout | null): void;
  lay(build: (width: number) => TileLayout | null, view?: ((L: TileLayout) => Lens) | null): void;
  paint(): void;
  soon(): void;
  clear(): void;
  destroy(): void;
  refresh(test: (el: HTMLElement) => boolean): void;
  node(k: number): HTMLElement | undefined;
  each(fn: (el: HTMLElement, key: string) => void): void;
  span(): readonly [lo: number, hi: number];
  box(b: TileBox): TileBox;
  at(x: number, y: number): { x: number; y: number };
  readonly lens: Lens | null;
  readonly layout: TileLayout | null;
  readonly offset: number;
  readonly width: number;
}

const ALL = 160;
export function vgrid(o: VGridOptions): VGridHandle {
  const { scroller, space } = o,
    items = new Map<string, VGridEl>(),
    heads = new Map<string, VGridEl>(),
    tail = document.createElement('div');
  let L: TileLayout | null = null,
    Z: Lens | null = null,
    off = 0,
    width = 0,
    frame = 0,
    fresh = false;
  const editing = (el: HTMLElement): boolean => el.classList.contains('editing'),
    pinned = (el: HTMLElement): boolean => editing(el) || (!fresh && el.contains(document.activeElement));
  function set(layout: TileLayout | null, view: ((L: TileLayout) => Lens) | null = null): void {
    L = layout;
    Z = L && view ? view(L) : null;
    fresh = true;
    if (Z) {
      space.style.height = scroller.clientHeight + 'px';
      tail.style.height = Z.len + 'px';
      space.after(tail);
      off = 0;
      return;
    }
    tail.remove();
    space.style.height = (L ? L.height + (o.extra ?? 0) : 0) + 'px';
    off = space.offsetTop;
  }
  function span(): [number, number] {
    const top = scroller.scrollTop;
    if (!Z) return [top - off, top - off + scroller.clientHeight];
    Z.aim(top);
    return [Z.at(0), Z.at(width)];
  }
  function lay(build: (width: number) => TileLayout | null, view?: ((L: TileLayout) => Lens) | null): void {
    width = space.clientWidth;
    set(build(width), view);
    if (space.clientWidth !== width) {
      width = space.clientWidth;
      set(build(width), view);
    }
  }
  const drop = (key: string, el: VGridEl): void => {
    const act = document.activeElement;
    if (act instanceof HTMLElement && el.contains(act)) act.blur();
    el.remove();
    items.delete(key);
    o.drop?.(el);
  };
  function order(wanted: VGridEl[]): void {
    const skip = (n: ChildNode | null): ChildNode | null => {
      while (n && (n as VGridEl)._vk === undefined) n = n.nextSibling;
      return n;
    };
    let cur = skip(space.firstChild),
      run: VGridEl[] = [];
    const flush = (): void => {
      if (run.length === 1) space.insertBefore(run[0], cur);
      else if (run.length) {
        const f = document.createDocumentFragment();
        f.append(...run);
        space.insertBefore(f, cur);
      }
      run = [];
    };
    for (const el of wanted) {
      if (el === cur) {
        flush();
        cur = skip(cur.nextSibling);
      } else run.push(el);
    }
    flush();
  }
  const at = (el: VGridEl, x: number, y: number, w: number, h: number | null, move = ''): void => {
    const k = x + ',' + y + ',' + w + ',' + h + move;
    if (el._pos === k) return;
    el._pos = k;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.style.width = w + 'px';
    if (h != null) el.style.height = h + 'px';
    if (el.style.transform !== move) el.style.transform = move;
  };
  const across = (el: VGridEl, b: TileBox): void => {
    const c = Z!.box(b),
      x = Math.round(c.x),
      r = Math.round(c.x + c.w);
    if (r < 0 || x > width) at(el, -Math.ceil(b.h) - 16, 0, b.h, b.w);
    else if (Z!.scale)
      at(el, 0, 0, b.h, b.w, `translate(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px) scale(${(c.w / b.h).toFixed(4)})`);
    else at(el, x, c.y, r - x, c.h);
  };
  function paint(): void {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!L || !scroller.clientHeight) return;
    const [top, end] = span(),
      H = end - top,
      m = Z ? 0.45 * width : (o.margin ?? 1) * H,
      seen = !Z && L.total <= (o.all ?? ALL) ? range(L, -Infinity, Infinity) : range(L, top - m, top + H + m),
      want = new Set(seen.items);
    for (const k of o.keep?.() ?? []) if (k >= 0 && k < L.total) want.add(k);
    const shown = new Map<number, Array<[number, string]>>(seen.groups.map((g) => [g, []])),
      keys = new Set<string>();
    for (const k of [...want].sort((a, b) => a - b)) {
      const key = o.ikey(k);
      if (key == null) continue;
      const g = groupOf(L, k);
      let list = shown.get(g);
      if (!list) shown.set(g, (list = []));
      list.push([k, key]);
      keys.add(key);
    }
    for (const [key, el] of items) if (!keys.has(key) && !pinned(el)) drop(key, el);
    const gs = [...shown.keys()].sort((a, b) => a - b),
      hkeys = new Set(o.head && L.heads ? gs.map((g) => o.head!.key(g)) : []),
      els: VGridEl[] = [];
    for (const [key, el] of heads)
      if (!hkeys.has(key)) {
        el.remove();
        heads.delete(key);
      }
    for (const g of gs) {
      const at0 = L.heads?.[g];
      if (o.head && at0) {
        const key = o.head.key(g);
        let el = heads.get(key);
        if (!el) {
          el = o.head.build(g);
          el._vk = key;
          heads.set(key, el);
        }
        if (Z) {
          const c = cell(L, L.groups[g].start, g),
            { x, y } = Z.box({ x: c.x, y: c.top, w: c.w, h: c.h });
          at(el, Math.round(x), Math.round(y), 0, 0);
        } else at(el, at0.x, at0.y, at0.w, at0.h);
        o.head.place(el, g);
        els.push(el);
      }
      for (const [k, key] of shown.get(g)!) {
        let el: VGridEl | undefined = items.get(key);
        if (el && fresh && o.isig && el._sig !== o.isig(k) && !pinned(el)) {
          drop(key, el);
          el = undefined;
        }
        if (!el) {
          el = o.item(k);
          el._vk = key;
          el._sig = o.isig?.(k);
          items.set(key, el);
        }
        const c = cell(L, k, g);
        if (Z) across(el, { x: c.x, y: c.top, w: c.w, h: c.h });
        else at(el, c.x, c.top, c.w, o.sized ? c.h : null);
        o.place?.(el, k, Math.max(0, top - c.top - c.h, c.top - top - H) / H);
        els.push(el);
      }
    }
    order(els);
    fresh = false;
    o.painted?.();
  }
  const soon = (): void => {
    if (!frame) frame = requestAnimationFrame(paint);
  };
  scroller.addEventListener('scroll', soon, { passive: true });
  function clear(): void {
    cancelAnimationFrame(frame);
    frame = 0;
    for (const [key, el] of items) drop(key, el);
    for (const el of heads.values()) el.remove();
    heads.clear();
    L = Z = null;
    tail.remove();
    space.style.height = '';
  }
  return {
    set,
    lay,
    paint,
    soon,
    clear,
    destroy() {
      scroller.removeEventListener('scroll', soon);
      clear();
    },
    refresh(test) {
      for (const [key, el] of items) if (test(el) && !pinned(el)) drop(key, el);
      paint();
    },
    node(k) {
      if (!L || k < 0 || k >= L.total) return undefined;
      const key = o.ikey(k);
      return key == null ? undefined : items.get(key);
    },
    each: (fn) => items.forEach(fn),
    span,
    box: (b) => (Z ? Z.box(b) : b),
    at(x, y) {
      const r = space.getBoundingClientRect();
      return Z ? Z.point(x - r.left, y - r.top) : { x: x - r.left, y: y - r.top };
    },
    get lens() {
      return Z;
    },
    get layout() {
      return L;
    },
    get offset() {
      return off;
    },
    get width() {
      return width;
    },
  };
}
