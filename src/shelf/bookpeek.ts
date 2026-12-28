import { leavePopover } from '../ui/dom.ts';
import { hoverGate } from '../ui/hoverintent.ts';
import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import type { BookPeekInfo, BookPeekTarget } from './types.ts';
import { isLost } from '../core/status.ts';
import { bookStats } from '../core/bookstats.ts';
import { readText, tagsOf } from './criteria.ts';
import { contentFacts, rateFact, tagChips } from './bookfacts.ts';
import { percent } from '../core/readstate.ts';
import { readingNow } from '../reader/session.ts';
import { extend } from '../core/lang.ts';
import { virtMark, bookName } from '../ui/virtmark.ts';
import { isVirtual } from '../core/virtual.ts';

extend({
  bpVirtual: [
    'Collection · from {n} book(s)',
    '收藏夹 · 来自 {n} 本书',
    'コレクション · {n} 冊から',
    '컬렉션 · {n}권에서',
  ],
});

const SLOWER = 200,
  GAP = 10,
  EDGE = 6,
  INNER = 216,
  COVER_MIN = 120,
  COVER_MAX = 240;

interface PeekCurrent {
  el: Element;
  book: Book;
  note: string;
  over: Element | null;
  box: Element | null;
}
export function install(ctx: Ctx): void {
  const { fmt, make, t, title } = ctx;
  let card: HTMLDivElement | null = null,
    cover!: HTMLDivElement,
    name!: HTMLDivElement,
    virt!: HTMLDivElement,
    fill!: HTMLSpanElement,
    pct!: HTMLSpanElement,
    stats!: HTMLDivElement,
    tags!: HTMLDivElement,
    note!: HTMLDivElement,
    cur: PeekCurrent | null = null;
  function build(): void {
    card = make('div', 'bp surf');
    card.popover = 'manual';
    card.inert = true;
    card.setAttribute('aria-hidden', 'true');
    cover = make('div', 'bp-cover');
    name = make('div', 'bp-name');
    virt = make('div', 'bp-virt');
    virt.append(virtMark(), make('span'));
    const prog = make('div', 'bp-prog'),
      bar = make('span', 'bp-bar');
    fill = make('span', 'bp-fill');
    pct = make('span', 'bp-pct');
    bar.append(fill);
    prog.append(bar, pct);
    stats = make('div', 'bp-stats');
    tags = make('div', 'bp-tags');
    note = make('div', 'bp-note');
    card.append(cover, name, virt, prog, stats, tags, note);
    document.body.append(card);
  }
  const same = (a: PeekCurrent, b: PeekCurrent): boolean => a.el === b.el && a.book === b.book && a.note === b.note;
  function show(
    el: Element | null | undefined,
    info: BookPeekInfo | null | undefined,
    box: Element | null = null,
  ): void {
    if (!el?.isConnected || !info?.book) return hide();
    const next: PeekCurrent = { el, book: info.book, note: info.note ?? '', over: info.over ?? null, box };
    if (cur && same(cur, next) && card?.matches(':popover-open')) {
      cur.box = box;
      return;
    }
    if (!card) build();
    const elCard = card!;
    cur = next;
    render();
    if (elCard.matches(':popover-open')) elCard.hidePopover();
    elCard.classList.remove('leaving');
    elCard.showPopover();
    place();
  }
  function hide(): void {
    cur = null;
    if (card) leavePopover(card);
  }
  function render(): void {
    if (!cur) return;
    const { book } = cur,
      ratio = ctx.pic.ratio(book),
      ex = isLost(book),
      virtual = isVirtual(book),
      now = ex ? null : readingNow(book),
      { originBooks } = bookStats(book),
      more = tagsOf(book).length - 3;
    const h = Math.min(COVER_MAX, Math.max(COVER_MIN, INNER * ratio));
    cover.style.height = Math.round(h) + 'px';
    cover.style.width = Math.round(Math.min(INNER, h / ratio)) + 'px';
    ctx.pic.show(cover, book);
    bookName(name, title(book), virtual);
    virt.hidden = !virtual;
    if (virtual) virt.lastChild!.textContent = fmt('bpVirtual', { n: originBooks });
    fill.style.width = percent(now?.ratio ?? 0) + '%';
    pct.textContent = now && readText(t, now);
    const parts = [...contentFacts(book), rateFact(book) ?? []].flat();
    stats.replaceChildren(...parts);
    stats.hidden = !parts.length;
    tags.replaceChildren(...tagChips(book, 3), ...(more > 0 ? [make('span', 'bp-more', '+' + more)] : []));
    tags.hidden = !tags.firstChild;
    note.textContent = cur.note;
    note.hidden = !cur.note;
  }
  function place(): void {
    if (!cur || !card) return;
    const r = cur.el.getBoundingClientRect(),
      W = innerWidth,
      H = innerHeight;
    if (!cur.el.isConnected || !r.width || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) return hide();
    const w = card.offsetWidth,
      h = card.offsetHeight;
    const v = cur.over?.isConnected ? cur.over.getBoundingClientRect() : r;
    let y = v.top - GAP - h;
    if (y < EDGE) y = v.bottom + GAP;
    card.style.left = Math.round(Math.min(W - w - EDGE, Math.max(EDGE, r.left + r.width / 2 - w / 2))) + 'px';
    card.style.top = Math.round(Math.min(H - h - EDGE, Math.max(EDGE, y))) + 'px';
  }
  function attach(box: Element, resolve: (target: Element) => BookPeekTarget | null | undefined): void {
    let aim: BookPeekTarget | null | undefined = null;
    const gate = hoverGate(() => aim && show(aim.el, aim, box)),
      away = (): void => {
        gate.stop();
        if (cur?.box === box) hide();
      };
    box.addEventListener('pointerover', (e) => {
      if ((e as PointerEvent).pointerType === 'touch') return;
      aim = e.target instanceof Element ? resolve(e.target) : null;
      if (!aim?.el) away();
      else if (cur?.box === box) show(aim.el, aim, box);
      else gate.arm(aim.el, { extra: SLOWER });
    });
    box.addEventListener('pointerleave', (e) => (e as PointerEvent).pointerType !== 'touch' && away());
    box.addEventListener('presshold', (e) => {
      const to = (e as PointerEvent).pointerType === 'touch' && e.target instanceof Element ? resolve(e.target) : null;
      if (to) show(to.el, to, box);
    });
  }
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('scroll', hide, { capture: true, passive: true });
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') hide();
    },
    true,
  );
  addEventListener('blur', hide);
  addEventListener('resize', hide);
  const refresh = (book?: Book): void => {
    if (cur && (!book || book === cur.book) && card?.matches(':popover-open')) {
      render();
      place();
    }
  };
  ctx.on('lang', () => refresh());
  ctx.on('marks', refresh);
  ctx.on('synced', refresh);
  ctx.bookPeek = { attach, show: (el, info) => show(el, info), hide };
}
