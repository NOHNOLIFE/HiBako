import type { ActionAt, GroupLead, ListGroup } from '../types/panes.ts';
import type { VGridHandle } from './vgrid.ts';
import { boxes, cell, hit } from '../core/tilegrid.ts';
import { extend } from '../core/lang.ts';
import { icon, make, svg } from './dom.ts';
import { actionRows } from './bulkmenu.ts';
import { dragSort, dropLine } from './dragsort.ts';
import { sharedPop } from './hoverpop.ts';
import { fullName, setName } from './names.ts';
import { virtMark } from './virtmark.ts';

extend({
  groupPick: ['Select group', '选中整组', 'グループを選択', '그룹 선택'],
  groupOpen: ['Open', '打开', '開く', '열기'],
  groupWindow: ['New window', '新窗口打开', '新しいウィンドウ', '새 창에서 열기'],
});

export interface GroupStarHost<G> {
  scroller: HTMLElement;
  space: HTMLElement;
  groups(): readonly G[];
  start(g: number): number;
  grid: Pick<VGridHandle, 'layout' | 'lens' | 'box' | 'at'>;
  rows(): boolean;
  lead: GroupLead<G> | undefined;
  dragStart(): void;
}
export interface GroupStar {
  build(): HTMLElement;
  place(el: HTMLElement, g: number): void;
  near(g: number): void;
  sync(): void;
  escape(): boolean;
  destroy(): void;
}
type StarEl = HTMLElement & { _text?: string };
const LEAVE = 220;

export function groupStar<G extends ListGroup<unknown>>(o: GroupStarHost<G>): GroupStar {
  const { scroller, space, lead } = o,
    ctl = new AbortController(),
    { signal } = ctl,
    mask = svg('svg', { class: 'il-mask', 'aria-hidden': 'true' }),
    path = svg('path', {}),
    pop = make('div', 'menu-pop bulk-pop'),
    acts = make('div', 'bulk-actions');
  let over: string | null = null,
    used: string | null = null,
    held: string | null = null,
    around: string | null = null;
  mask.append(path);
  space.append(mask);
  pop.append(acts);
  scroller.after(pop);

  const starOf = (t: EventTarget | null): HTMLElement | null =>
      t instanceof Element ? t.closest<HTMLElement>('.il-star') : null,
    keyOf = (star: Element | null): string | null => star?.parentElement?.dataset.group ?? null,
    indexOf = (key: string | null): number => (key == null ? -1 : o.groups().findIndex((g) => g.key === key));
  function mark(el: HTMLElement): void {
    const key = el.dataset.group;
    el.classList.toggle('is-near', key === around);
    el.classList.toggle('is-on', key === (held ?? used ?? over));
  }
  function draw(): void {
    const L = o.grid.layout,
      g = indexOf(held ?? used ?? over);
    mask.classList.toggle('on', !!L && g >= 0);
    for (const el of space.querySelectorAll<HTMLElement>(':scope > .il-head')) mark(el);
    if (!L || g < 0) return;
    const css = getComputedStyle(space),
      px = (name: string): number => parseFloat(css.getPropertyValue(name)) || 0,
      [dx, dy, r] = o.rows() ? [px('--li-gx'), px('--li-gy'), px('--li-r')] : [0, 0, L.gap ? px('--r-btn') : 0],
      turn = (x: number, y: number): string => 'a' + [r, r, 0, 0, 1, x * r, y * r].join(' ');
    path.setAttribute(
      'd',
      boxes(L, g, o.rows() || undefined)
        .map((x) => {
          const b = o.grid.box(x),
            [w, h] = [b.w - 2 * (dx + r), b.h - 2 * (dy + r)];
          return (
            'M' +
            (b.x + dx + r) +
            ' ' +
            (b.y + dy) +
            ('h' + w + turn(1, 1) + 'v' + h + turn(-1, 1) + 'h' + -w + turn(-1, -1) + 'v' + -h + turn(1, -1) + 'z')
          );
        })
        .join(''),
    );
  }

  const at: ActionAt = { host: acts, anchor: () => menu.owner() ?? scroller, close: (refocus) => menu.hide(refocus) },
    menu = sharedPop(pop, {
      fill(star) {
        const g = o.groups()[indexOf(keyOf(star))],
          head = make('div', 'bulk-head'),
          name = make('p');
        name.append(fullName(g.name?.() ?? '') + ' · ' + g.n);
        head.append(name);
        delete acts.dataset.page;
        acts.replaceChildren(head, ...actionRows(lead!.menu(g), g.n, at));
      },
      after(star) {
        used = keyOf(star);
        draw();
      },
      closed() {
        used = null;
        draw();
      },
    });
  space.addEventListener(
    'click',
    (e) => {
      const star = starOf(e.target);
      if (!star || !lead) return;
      if (menu.owner() === star) menu.hide();
      else menu.show(star);
    },
    { signal },
  );
  scroller.addEventListener('scroll', () => menu.open() && menu.hide(), { passive: true, signal });
  space.addEventListener(
    'pointerover',
    (e) => {
      const key = e.pointerType === 'touch' ? null : keyOf(starOf(e.target));
      if (key === over) return;
      if (over != null) setTimeout(() => menu.check(), LEAVE);
      over = key;
      draw();
    },
    { signal },
  );
  space.addEventListener(
    'pointerleave',
    () => {
      if (over == null) return;
      over = null;
      setTimeout(() => menu.check(), LEAVE);
      draw();
    },
    { signal },
  );

  function take(target: Element): boolean {
    const key = lead?.drop ? keyOf(starOf(target)) : null;
    if (key != null) held = key;
    return key != null;
  }
  const dragger = dragSort<[from: G, before: G | null]>({
    area: space,
    scroller,
    layer: space,
    grab: take,
    hold: take,
    count: () => o.groups()[indexOf(held)]?.n ?? 0,
    why: () => lead?.why?.() ?? '',
    start() {
      menu.hide();
      o.dragStart();
      draw();
    },
    across: () => !!o.grid.lens,
    aim(x, y) {
      const L = o.grid.layout,
        p = o.grid.at(x, y),
        from = indexOf(held),
        k = L ? hit(L, p.x, p.y, scroller.clientHeight) : -1;
      if (!L || k < 0 || from < 0) return null;
      const c = cell(L, k),
        list = o.groups(),
        flat = o.rows() && L.n === 1,
        part = flat ? (p.y - c.top) / c.h : (p.x - c.x) / c.w,
        to = c.g + (k - o.start(c.g) + Math.max(0, Math.min(1, part)) < list[c.g].n / 2 ? 0 : 1);
      if (to === from || to === from + 1 || lead!.fits?.(list[from], list[to] ?? null) === false) return null;
      const end = to === list.length;
      return {
        line: o.grid.box(dropLine(L, end ? L.total - 1 : o.start(to), end, flat, L.heads?.[to]?.y)),
        value: [list[from], list[to] ?? null],
      };
    },
    drop: (to) => lead!.drop!(...to),
    end() {
      if (held == null) return;
      held = null;
      draw();
    },
  });

  return {
    build() {
      const el = make('div', 'il-head'),
        star = make('button', 'il-star');
      star.setAttribute('data-nodrag', '');
      star.setAttribute('aria-haspopup', 'true');
      star.append(icon('spark'));
      if (o.rows()) star.append(virtMark(), make('strong'), make('small', 'count'));
      el.append(star);
      return el;
    },
    place(el: StarEl, i) {
      const g = o.groups()[i],
        title = g.name?.() ?? '',
        label = fullName(title) + ' · ' + g.n,
        text = label + !!g.virt;
      el.dataset.group = g.key;
      el.classList.toggle('current', !!g.now);
      el.classList.toggle('at-edge', o.grid.layout?.heads?.[i][o.grid.lens ? 'y' : 'x'] === 0);
      mark(el);
      if (el._text === text) return;
      el._text = text;
      const star = el.firstElementChild as HTMLElement,
        [, virt, name, count] = star.children as unknown as HTMLElement[];
      star.setAttribute('aria-label', label);
      if (!name) return void (star.dataset.tip = label);
      virt.hidden = !g.virt;
      name.classList.toggle('virt-name', !!g.virt);
      name.dataset.tip = fullName(title);
      setName(name, title);
      count.textContent = String(g.n);
    },
    near(g) {
      const key = o.groups()[g]?.key ?? null;
      if (key === around) return;
      around = key;
      space.querySelectorAll<HTMLElement>(':scope > .il-head').forEach(mark);
    },
    sync() {
      if (menu.open() && !menu.owner()?.isConnected) menu.hide();
      if (held ?? used ?? over) draw();
    },
    escape: () => dragger.cancel(),
    destroy() {
      ctl.abort();
      menu.hide();
      dragger.stop();
      pop.remove();
      mask.remove();
    },
  };
}
