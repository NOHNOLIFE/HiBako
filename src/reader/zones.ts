import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import type { EdgeZoneElement, ZoneSide } from './types.ts';
import { t, fmt, title } from '../core/locale.ts';
import { extend } from '../core/lang.ts';
import { main, make as makeEl } from '../ui/dom.ts';
import { view, select, neighbors } from './session.ts';
import { BAR_H } from './limits.ts';
import { virtChip, bookName } from '../ui/virtmark.ts';
import { tileRoot as makeTileRoot, slot as tileSlot, setCur, setTier, hotTracker as trackHot } from '../ui/tilekit.ts';
import { isVirtual } from '../core/virtual.ts';

const mainEl = main as HTMLElement;

extend({
  zoneEnd: ['The end', '已看完', '読了', '다 읽음'],
  zonePrev: ['Previous book: {name}', '上一本：{name}', '前の本：{name}', '이전 책: {name}'],
  zoneNext: ['Next book: {name}', '下一本：{name}', '次の本：{name}', '다음 책: {name}'],
});
export const COVER_W = Math.round(BAR_H / 1.42),
  COVER_GAP = 10,
  PAD = 16;
export const sideCount = (width: number): number => {
  const n = Math.floor((width - 2 * PAD + COVER_GAP) / (COVER_W + COVER_GAP));
  return Math.max(0, Math.floor((n - 1) / 2));
};
let ctx: Ctx;
function zone(el: EdgeZoneElement, book: Book, which: ZoneSide): void {
  const k = sideCount(el.clientWidth);
  el.mvK = k;
  if (!el.mvPeek && ctx.bookPeek) {
    el.mvPeek = true;
    ctx.bookPeek.attach(el, (target: EventTarget | null) => {
      const btn = target instanceof Element ? target.closest<HTMLElement>('.zone-book') : null,
        id = btn?.dataset.book,
        b = id ? ctx.books.get(id) : undefined;
      return btn && b ? { el: btn, book: b } : null;
    });
  }
  const { prev, next } = neighbors(k);
  const cover = (b: Book, d: number, nth: number): HTMLElement => {
    const btn = makeTileRoot(makeEl(d ? 'button' : 'span', 'zone-book' + (d ? '' : ' cur')), {
        kind: 'book',
        profile: 'lite',
      }),
      pic = makeEl('span', 't-bk zone-cover'),
      name = title(b);
    btn.append(pic);
    if (d && btn instanceof HTMLButtonElement) btn.type = 'button';
    btn.dataset.nodrag = '';
    btn.dataset.book = b.id;
    btn.style.width = COVER_W + 'px';
    btn.setAttribute('aria-label', d && nth === 1 ? fmt(d < 0 ? 'zonePrev' : 'zoneNext', { name }) : name);
    const plain = makeEl('span');
    bookName(plain, name, isVirtual(b), { icon: false });
    pic.append(plain);
    ctx.coverBg?.(pic, b);
    if (isVirtual(b)) tileSlot(btn, 'br').append(virtChip());
    if (d) btn.onclick = () => select(b);
    else {
      setCur(btn, true);
      if (which === 'end') btn.append(makeEl('span', 'zone-done', t('zoneEnd')));
    }
    return btn;
  };
  const gap = (n: number): HTMLSpanElement[] =>
    Array.from({ length: n }, () => {
      const g = makeEl('span', 'zone-gap');
      g.style.width = COVER_W + 'px';
      g.setAttribute('aria-hidden', 'true');
      return g;
    });
  el.replaceChildren(
    ...gap(next.length - prev.length),
    ...prev.map((b, i) => cover(b, -1, i + 1)).reverse(),
    cover(book, 0, 0),
    ...next.map((b, i) => cover(b, 1, i + 1)),
    ...gap(prev.length - next.length),
  );
}
export function install(c: Ctx): void {
  ctx = c;
  view.hooks.zone = zone;
  for (const type of ['books', 'synced', 'fold', 'lang'] as const) ctx.on(type, () => view.zonesStale());
  const widths = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const z = target as EdgeZoneElement;
      if (!z.hidden && z.clientWidth && z.mvK !== sideCount(z.clientWidth)) view.zonesStale();
    }
  });
  for (const z of view.zones) {
    setTier(z, COVER_W);
    trackHot(z, { tile: '.zone-book', scroller: mainEl });
    z.addEventListener('pointerenter', () => {
      z.mvStale = true;
      view.edgeZones(view.top, mainEl.clientHeight);
    });
    widths.observe(z);
  }
}
