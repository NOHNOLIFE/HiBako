import type { ListChange, ListGroup, ListPane, ListSide, ListSource, ListsApi } from '../types/panes.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MainPage } from '../types/route.ts';
import type { ItemList } from './itemlist.ts';
import type { ReelSource } from './reel.ts';
import { iconButton, make, setLabel } from './dom.ts';
import { onNewWindow } from './newwin.ts';
import { rowView } from '../core/viewmode.ts';
import { addLooks, getLook, setLook } from './viewmode.ts';

export type ThumbedEl = HTMLElement & { _tk?: string };

export function install(ctx: Ctx): void {
  addLooks(ctx, 'lookReaderL', 'lookReaderR', 'lookPlayerL', 'lookPlayerR', 'lookTextL', 'lookTextR', 'lookPdf');
  const panes = new Map<string, ListPane>(),
    docks: Partial<Record<ListSide, (page: MainPage) => void>> = {},
    subs: ((side: ListSide, why: ListChange) => void)[] = [];
  const changed: ListsApi['changed'] = (side, why = 'data') => {
    for (const fn of subs) fn(side, why);
  };
  ctx.lists = {
    add(page, side, pane) {
      panes.set(page + side, pane);
      changed(side);
    },
    shell: (side, dock) => void (docks[side] = dock),
    dock: (page) => Object.values(docks).forEach((dock) => dock(page)),
    pane: (page, side) => panes.get((page === 'library' ? 'reader' : page) + side),
    changed,
    on(fn) {
      subs.push(fn);
      return () => void subs.splice(subs.indexOf(fn), 1);
    },
  };
}

export function sourceOf(ctx: Ctx, pane: ListPane): ListSource {
  const list = pane.sources();
  return (list.length > 1 && list.find((s) => s.id === (getLook(ctx, pane.look).one ? 'one' : 'all'))) || list[0];
}
export function paneReel(ctx: Ctx, s: ListSource): ReelSource {
  const { view } = getLook(ctx, s.look, s.views),
    ref = s.here?.(),
    is = (x: unknown, g: ListGroup<unknown>, at = ref): boolean => g.key === at?.group && s.key(x, g) === at.key,
    flat = s
      .groups()
      .flatMap((g) => g.items().flatMap((x) => (s.edit?.skip?.(x) && !is(x, g) ? [] : [{ x, g, key: s.key(x, g) }]))),
    here = flat.findIndex(({ x, g }) => is(x, g)),
    row = rowView(view);
  return {
    count: flat.length,
    get here() {
      const at = s.here?.();
      return flat.findIndex(({ x, g }) => is(x, g, at));
    },
    start:
      here >= 0
        ? here
        : Math.max(
            0,
            flat.findIndex(({ g }) => g.now),
          ),
    view,
    card: s.card?.h.normal,
    build(i, resized) {
      const { x, g } = flat[i],
        el = s.build(x, g, row, resized);
      s.sync?.(el, x, g);
      return el;
    },
    load: s.load && ((el, i, away, resized) => s.load!(el, flat[i].x, flat[i].g, away, resized)),
    drop: s.drop,
    ratio: (i) => s.ratio?.(flat[i].x, flat[i].g),
    caption: (i) => s.caption?.(flat[i].x, flat[i].g) ?? '',
    go(i) {
      const { g, key } = flat[i],
        now = s.groups().find((o) => o.key === g.key),
        x = now?.items().find((o) => s.key(o, now) === key);
      if (now && x !== undefined) s.open(x, now);
    },
  };
}
export function wireItems(
  ctx: Ctx,
  box: HTMLElement,
  now: () => { list: ItemList<unknown, ListGroup<unknown>> | null; src: ListSource | null },
  open: (item: unknown, g: ListGroup<unknown>) => void,
): () => void {
  const hit = (target: Element) => {
    const { list, src } = now(),
      it = list?.itemOf(target);
    return it && src ? { it, src } : null;
  };
  ctx.fileCard.attach(box, (target) => {
    const h = hit(target),
      info = h?.src.detail?.(h.it.item, h.it.g);
    return h && info ? { el: h.it.el, ...info } : null;
  });
  box.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || e.target.closest('.t-tr,input,button,.gone')) return;
    const h = hit(e.target);
    if (h) open(h.it.item, h.it.g);
  });
  return onNewWindow((target) => {
    const h = box.contains(target) && !target.closest('input') ? hit(target) : null,
      to = h?.src.openNew?.(h.it.item, h.it.g, target);
    return h && to ? { el: h.it.el, ...to } : null;
  });
}
export interface ScopeBar {
  el: HTMLDivElement;
  sync(pane: ListPane): void;
}
export function scopeBar(ctx: Ctx, short = false): ScopeBar {
  const el = make('div', 'side-scope');
  el.setAttribute('role', 'group');
  const words = () => [make('span'), make('small', 'count')];
  let built = '';
  return {
    el,
    sync(pane) {
      const list = pane.sources(),
        now = sourceOf(ctx, pane),
        single = list.length < 2,
        key = pane.look + list.map((s) => s.id);
      if (key !== built) {
        built = key;
        el.classList.toggle('single', single);
        if (single) el.replaceChildren(...words());
        else
          el.replaceChildren(
            ...list.map((s) => {
              const b = iconButton(s.icon, '', () => {
                if (sourceOf(ctx, pane) !== s) setLook(ctx, pane.look, { one: s.id === 'one' });
              });
              b.dataset.scope = s.id;
              b.append(...words());
              return b;
            }),
          );
      }
      list.forEach((s, i) => {
        const b = single ? el : el.children[i],
          n = String(s.count());
        b.querySelector('span')!.textContent = (short && s.short?.()) || s.label();
        b.querySelector('.count')!.textContent = n;
        if (single) return;
        setLabel(b as HTMLElement, s.label() + ' · ' + n);
        b.setAttribute('aria-pressed', String(s === now));
      });
    },
  };
}
