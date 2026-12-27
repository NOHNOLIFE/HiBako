import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId } from '../types/model.ts';
import type { ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import { $ as byId, say, setLabel } from '../ui/dom.ts';
import { requireSaved } from '../core/books.ts';
import {
  STARS,
  RATE_MIN,
  RATE_MAX,
  RATE_STEP,
  ratingOf,
  rateText,
  rateColor,
  starFill,
  starValue,
} from './criteria.ts';
import { placePop } from '../ui/placepop.ts';
import { tileButton } from '../ui/tilekit.ts';
import { openPopovers } from '../ui/noticelayer.ts';
import { isTyping } from '../ui/keyfocus.ts';

extend({
  rate: ['Rate', '评分', '評価', '평점 매기기'],
  rateClear: ['Clear rating', '清除评分', '評価を消去', '평점 지우기'],
  rateSet: ['Rating {n}', '评分 {n}', '評価 {n}', '평점 {n}'],
  rateNone: ['Not rated', '未评分', '未評価', '평점 없음'],
  rateMixed: ['Ratings differ', '评分不一致', '評価が異なります', '평점이 서로 다름'],
  ratedN: ['{n} rated', '已评分 {n} 本', '{n} 冊を評価しました', '{n}권의 평점을 매겼습니다'],
  unratedN: ['{n} ratings cleared', '已清除 {n} 本的评分', '{n} 冊の評価を消去しました', '{n}권의 평점을 지웠습니다'],
});
const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId(id) as T;
const START = 6,
  IDLE = 1200;
const STEPS: Record<string, number> = {
  a: -1,
  arrowleft: -1,
  d: 1,
  arrowright: 1,
  s: -RATE_STEP,
  arrowdown: -RATE_STEP,
  w: RATE_STEP,
  arrowup: RATE_STEP,
};
const bare = (e: KeyboardEvent): boolean => !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing;
const isRateKey = (e: KeyboardEvent): boolean => bare(e) && !e.shiftKey && e.key.toLowerCase() === 'v';
export function install(ctx: Ctx, S: ShelfState): void {
  const { books, t, make, icon, iconButton, safe } = ctx;
  const shelf = ctx.shelf as HTMLDialogElement;
  const pop = make('div', 'menu-pop rate-pop'),
    stars = make('div', 'rp-stars'),
    num = make('span', 'rp-num'),
    clear = iconButton('close', t('rateClear'), () => commit(null), 'rp-clear');
  pop.id = 'ratePop';
  pop.popover = 'auto';
  pop.setAttribute('role', 'dialog');
  stars.setAttribute('role', 'slider');
  stars.setAttribute('aria-valuemin', String(RATE_MIN));
  stars.setAttribute('aria-valuemax', String(RATE_MAX));
  for (let i = 1; i <= STARS; i++) {
    const s = make('span', 'rp-star'),
      fg = icon('star');
    s.dataset.i = String(i);
    fg.classList.add('fg');
    s.append(icon('star'), fg);
    stars.append(s);
  }
  pop.append(stars, num, clear);
  let forIds: BookId[] = [],
    onCard: BookId | null = null,
    mixed = false,
    btnOf: HTMLElement | null = null,
    draft: number | null = null,
    touched = false,
    timer = 0;
  function paint(v: number | null): void {
    pop.classList.toggle('idle', !touched && v === draft && !rated());
    stars.style.setProperty('--rc', rateColor(v) || 'transparent');
    for (const s of stars.children as HTMLCollectionOf<HTMLElement>)
      s.style.setProperty('--f', String(starFill(v, +(s.dataset.i as string))));
    num.textContent = v == null ? '–' : rateText(v);
    const none = t(mixed && !touched ? 'rateMixed' : 'rateNone');
    num.dataset.tip = v == null ? none : '';
    stars.setAttribute('aria-valuenow', String(v ?? RATE_MIN));
    stars.setAttribute('aria-valuetext', v == null ? none : rateText(v));
  }
  const targets = (): Book[] => forIds.flatMap((id) => books.get(id) ?? []);
  const rated = (): boolean => targets().some((b) => ratingOf(b) != null);
  function rest(): void {
    clearTimeout(timer);
    paint(draft);
    if (touched) timer = setTimeout(() => close(true), IDLE);
  }
  function close(refocus: boolean): void {
    if (pop.matches(':popover-open')) pop.hidePopover();
    if (refocus && btnOf?.isConnected) btnOf.focus({ preventScroll: true });
  }
  function commit(v: number | null): void {
    draft = v;
    touched = true;
    close(true);
  }
  function drop(): boolean {
    if (!pop.matches(':popover-open')) return false;
    touched = false;
    close(true);
    return true;
  }
  function open(list: readonly Book[], anchor: HTMLElement | null): void {
    S.closeMenu();
    close(false);
    const host = shelf.open ? shelf : document.body;
    if (pop.parentNode !== host) host.append(pop);
    forIds = list.map((b) => b.id);
    onCard = anchor?.closest<HTMLElement>('.book')?.dataset.id ?? null;
    const first = ratingOf(list[0]);
    mixed = list.some((b) => ratingOf(b) !== first);
    btnOf = anchor?.matches('button') ? anchor : null;
    touched = false;
    draft = mixed ? null : (first ?? START);
    pop.setAttribute(
      'aria-label',
      t('rate') + ' · ' + (list.length > 1 ? ctx.fmt('setBooks', { n: list.length }) : ctx.title(list[0])),
    );
    stars.setAttribute('aria-label', t('rate'));
    setLabel(clear, t('rateClear'));
    clear.disabled = !rated();
    rest();
    pop.showPopover();
    btnOf?.setAttribute('aria-expanded', 'true');
    if (anchor) placePop(anchor, pop);
    else {
      pop.style.left = Math.round((innerWidth - pop.offsetWidth) / 2) + 'px';
      pop.style.top = Math.round(innerHeight * 0.66) + 'px';
      pop.style.bottom = 'auto';
    }
  }
  async function save(list: Book[], v: number | null): Promise<void> {
    const todo = list.filter((b) => ratingOf(b) !== v);
    if (!todo.length) return;
    for (const b of todo)
      if (v == null) delete b.rating;
      else b.rating = v;
    requireSaved(await ctx.persistFields(todo, ['rating']));
    if (todo.length === 1) S.cardChanged(todo[0]);
    else S.draw();
    ctx.emit('books');
    if (list.length > 1) say(ctx.fmt(v == null ? 'unratedN' : 'ratedN', { n: v == null ? todo.length : list.length }));
  }
  function step(d: number): void {
    if (mixed && !touched) draft = START;
    if (draft == null) draft = d > 0 ? RATE_MIN : null;
    else draft = draft === RATE_MIN && d < 0 ? null : Math.min(RATE_MAX, Math.max(RATE_MIN, draft + d));
    touched = true;
    rest();
  }
  function onKey(e: KeyboardEvent): void {
    if (!bare(e)) return;
    const k = e.key.toLowerCase(),
      digit = /^Digit\d$/.test(e.code) && !e.shiftKey ? +e.code[5] || 10 : null;
    if (STEPS[k]) step(STEPS[k]);
    else if (digit != null) commit(digit);
    else if (k === 'enter') commit(draft);
    else if (k === 'escape') drop();
    else if (k === 'v') {
      if (!e.repeat) close(true);
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function at(e: MouseEvent): number | null {
    const s = (e.target as Element).closest?.<HTMLElement>('.rp-star');
    if (!s) return null;
    const r = s.getBoundingClientRect();
    return starValue(+(s.dataset.i as string), e.clientX < r.left + r.width / 2);
  }
  stars.addEventListener('pointermove', (e) => {
    const v = at(e);
    if (v == null) return;
    clearTimeout(timer);
    paint(v);
  });
  stars.addEventListener('pointerleave', rest);
  stars.addEventListener('click', (e) => {
    const v = at(e);
    if (v != null) commit(v);
  });
  pop.addEventListener('beforetoggle', (e) => {
    if (e.newState === 'open') return addEventListener('keydown', onKey, true);
    removeEventListener('keydown', onKey, true);
    clearTimeout(timer);
    btnOf?.setAttribute('aria-expanded', 'false');
    if (touched) void safe(save)(targets(), draft);
  });
  ctx.on('select', () => close(false));
  $('books').addEventListener('scroll', () => close(false), { passive: true });
  shelf.addEventListener('close', () => close(false));
  S.rateButton = (b: Book) => {
    const btn = tileButton('star', t('rate'));
    btn.classList.add('rate');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'ratePop');
    let wasOpen = false;
    btn.addEventListener('pointerdown', () => {
      wasOpen = pop.matches(':popover-open') && btnOf === btn;
    });
    btn.onclick = () => {
      if (wasOpen || (pop.matches(':popover-open') && btnOf === btn)) {
        wasOpen = false;
        return close(true);
      }
      const x = books.get(b.id);
      if (x) open([x], btn);
    };
    return btn;
  };
  S.onEscape(drop);
  S.closeRate = () => close(false);
  S.openRate = open;
  S.rating = () => (pop.matches(':popover-open') ? onCard : null);
  pop.addEventListener('toggle', (e) => {
    if (e.newState === 'closed') S.unpin();
  });

  ctx.keys.push({
    down(e) {
      if (!isRateKey(e) || !ctx.current) return false;
      e.preventDefault();
      if (!e.repeat) open([ctx.current], null);
      return true;
    },
  });
  window.addEventListener('keydown', (e) => {
    if (!shelf.open || shelf.inert || !isRateKey(e) || e.repeat || isTyping(e.target as Element)) return;
    if (document.querySelector('dialog:modal') || openPopovers(shelf).length) return;
    const b = S.activeId == null ? undefined : books.get(S.activeId);
    if (!b) return;
    e.preventDefault();
    const list = S.batch();
    if (list && !list.length) return;
    const card = $('books').querySelector<HTMLElement>(`.book[data-id="${CSS.escape(b.id)}"]`);
    open(list ?? [b], card?.querySelector<HTMLElement>(list ? '.t-batch' : '.rate') ?? card);
  });
}
