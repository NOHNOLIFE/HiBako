import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId } from '../types/model.ts';
import type { Tier } from '../core/tilespec.ts';
import type { CardEl, ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import { KIND_LABEL, marksOf, pagesOf, kindsOf, ratingOf, rateText, rateColor } from './criteria.ts';
import { $, say } from '../ui/dom.ts';
import { virtChip, bookName } from '../ui/virtmark.ts';
import {
  tileRoot,
  slot,
  chip as tchip,
  nameBar,
  progressBar,
  setProgress,
  setCur,
  setBad,
  setLoad,
} from '../ui/tilekit.ts';
import { nameOf } from '../core/tilespec.ts';
import { lostSources } from '../core/status.ts';
import { kindIcon } from '../core/model.ts';
import { COVER_RATIO, customKey, defaultKey, coverSig as shownSig, bookOfKey } from './bookcover.ts';
import { readRatio as readOf } from '../reader/session.ts';

extend({
  bmCount: ['{n} bookmarks', '{n} 个书签', 'しおり {n} 件', '책갈피 {n}개'],
  nowReading: ['Reading', '在读', '閲覧中', '읽는 중'],
  unread: ['New', '未读', '未読', '새 책'],
  lostN: ['{n} folders missing', '缺 {n} 个文件夹', '{n} 個のフォルダーが不足', '폴더 {n}개 없음'],
  partN: [
    "{n} folders can't be found for now; their contents are hidden until they're back",
    '有 {n} 个文件夹暂时找不到，其中的内容暂不显示，找回后自动恢复',
    '{n} 個のフォルダーが一時的に見つかりません。戻ると中身も自動で表示されます',
    '폴더 {n}개를 지금 찾을 수 없습니다. 다시 찾으면 내용이 자동으로 표시됩니다',
  ],
});
const byId = <T extends HTMLElement = HTMLElement>(id: string) => $(id) as T;
export function install(ctx: Ctx, S: ShelfState): void {
  const { books, t, fmt, make, icon, safe } = ctx,
    shelf = ctx.shelf as HTMLDialogElement,
    getThumb = ctx.getThumb,
    holder = byId('books'),
    { nodes } = S;
  const needs = (...a: Parameters<ShelfState['needs']>) => S.needs(...a);
  const queue = <T>(fn: () => T | PromiseLike<T>) => S.queue(fn);
  const ensureCover = (...a: Parameters<ShelfState['ensureCover']>) => S.ensureCover(...a);
  const picFresh = (...a: Parameters<ShelfState['picFresh']>) => S.picFresh(...a);
  const relayoutSoon = () => S.relayoutSoon();
  const mark = (...a: Parameters<ShelfState['mark']>) => S.mark(...a);
  const restoreOne = (...a: Parameters<ShelfState['restoreOne']>) => S.restoreOne(...a);
  const cardActions = (...a: Parameters<ShelfState['cardActions']>) => S.cardActions(...a);
  const ratios = new Map<BookId, number>();
  S.freshProgress = () => ratios.clear();
  const readRatio = (b: Book): number => {
    let r = ratios.get(b.id);
    if (r === undefined) ratios.set(b.id, (r = readOf(b)));
    return r;
  };
  const coverOf = new WeakMap<Element, BookId>();
  const coverSig = (b: Book): string =>
    b.customCover
      ? shownSig(b)
      : [
          shownSig(b),
          b.fp?.cover?.hash ?? '',
          b.fp?.text ? ctx.title(b) : '',
          ctx.expired(b) || picFresh(b) ? '' : '~',
        ].join('|');
  const ratioOf = (b: Book): number => b.customCover?.r || b.coverRatio || COVER_RATIO;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          io.unobserve(e.target);
          const id = coverOf.get(e.target),
            b = id ? books.get(id) : undefined;
          if (b) safe(showCover)(e.target as HTMLSpanElement, b);
        }
    },
    { root: holder, rootMargin: '400px 0px' },
  );
  function loaded(slotEl: HTMLElement): void {
    slotEl.classList.add('ready');
    if (slotEl.parentElement) setLoad(slotEl.parentElement, false);
  }
  function textCover(slotEl: HTMLElement, b: Book): void {
    if (slotEl.querySelector('.text-cover')) return;
    const s = make('span', 'text-cover');
    const text = make('span');
    bookName(text, ctx.title(b), ctx.virtual.is(b), { icon: false });
    s.append(text);
    slotEl.append(s);
    loaded(slotEl);
    const el = slotEl.parentNode as CardEl | null;
    if (el && !el._text) {
      el._text = true;
      nameBar(el, null);
    }
  }
  const standIns = new WeakSet<Element>();
  async function showCover(slotEl: HTMLElement, b: Book): Promise<void> {
    const custom = b.customCover ? await getThumb(customKey(b.id)) : null,
      plain = !custom;
    if (b.customCover && plain) standIns.add(slotEl);
    if (plain && !ctx.expired(b) && !ctx.packPass.locked(b) && needs(b, true)) await queue(() => ensureCover(b, true));
    if (b.fp?.text && plain) return textCover(slotEl, b);
    const th = custom ?? (await getThumb(defaultKey(b.id)));
    if (!th) return textCover(slotEl, b);
    if (slotEl.querySelector('img')) return;
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.src = th.url;
    slotEl.append(img);
    loaded(slotEl);
    if (b.customCover && plain) return;
    if (Math.abs(ratioOf(b) - th.h / th.w) > 0.01) {
      if (b.customCover) b.customCover.r = th.h / th.w;
      else b.coverRatio = th.h / th.w;
      if (S.viewMode === 'masonry') relayoutSoon();
    }
  }
  ctx.refreshCard = (b) => {
    const el = nodes.get(b.id);
    if (el?._cover && standIns.has(el._cover)) el._hash = '';
    if (el) fill(el, b);
    if (S.viewMode === 'masonry' && shelf.open && S.shown.includes(b)) relayoutSoon();
  };
  const tierNow = (): Tier => (S.grid.dataset.tier || 'l') as Tier;
  const sig = (b: Book): string =>
    [
      ctx.title(b),
      pagesOf(b),
      [...kindsOf(b)].join(),
      ctx.expired(b) ? 'x' : Math.round(readRatio(b) * 100) + '/' + lostSources(b),
      b.place,
      b === ctx.current,
      marksOf(b),
      ratingOf(b),
      coverSig(b),
      ctx.virtual.is(b),
      ctx.lang,
      tierNow(),
      ctx.packPass.locked(b),
    ].join('|');
  function card(b: Book): CardEl {
    const el = tileRoot(make('article', 'book'), { kind: 'book', profile: 'full' }) as CardEl,
      pick = make('button', 'pick');
    el.dataset.id = b.id;
    el.setAttribute('role', 'listitem');
    pick.type = 'button';
    pick.tabIndex = -1;
    el.append(pick);
    const open = (x: Book): void => {
      ctx.select(x);
      shelf.close();
      ctx.main.focus();
    };
    pick.onclick = safe(() => {
      const x = el.dataset.id ? books.get(el.dataset.id) : undefined;
      if (!x) return;
      if (ctx.expired(x)) return ctx.virtual.is(x) ? say(t('virtualGone')) : restoreOne(x);
      if (ctx.packPass.pending(x)) return void ctx.packPass.unlock(x).then((ok) => ok && open(x));
      open(x);
    });
    el._pick = pick;
    fill(el, b);
    return el;
  }
  function put(el: CardEl, name: 'bl' | 'br', kids: HTMLElement[]): void {
    if (kids.length) slot(el, name).replaceChildren(...kids);
    else el.querySelector(':scope > .t-' + name)?.remove();
  }
  function fill(el: CardEl, b: Book): void {
    const ex = ctx.expired(b),
      hash = coverSig(b),
      cur = b === ctx.current,
      virtual = ctx.virtual.is(b),
      tier = tierNow(),
      lost = ex ? 0 : lostSources(b),
      ratio = ex ? 0 : readRatio(b),
      pct = Math.round(ratio * 100),
      marks = marksOf(b),
      r = ratingOf(b),
      media = (['video', 'audio'] as const).filter((k) => kindsOf(b).has(k));
    el._sig = sig(b);
    el.classList.toggle('current', cur);
    el.classList.toggle('expired', ex);
    el.classList.toggle('menu-open', S.menuFor() === b.id);
    setCur(el, cur);
    if (!el._cover || el._hash !== hash) {
      const cover = make('span', 'cover t-bk');
      if (el._cover) el._cover.replaceWith(cover);
      else el.prepend(cover);
      el._cover = cover;
      el._hash = hash;
      el._text = false;
      coverOf.set(cover, b.id);
      io.observe(cover);
      setLoad(el, true);
    }
    el._pick.setAttribute('aria-label', ctx.title(b));
    const why = ex ? t('viewExpired') : lost ? fmt('partN', { n: lost }) : '';
    setBad(el, !!why, { label: why } as { mark?: boolean });
    const warn = el.querySelector<HTMLElement>(':scope > .t-warn');
    if (warn) {
      warn.title = why;
      warn.setAttribute('role', 'img');
      warn.setAttribute('aria-label', why);
    }
    const lock = !why && ctx.packPass.locked(b);
    let lk = el.querySelector<HTMLElement>(':scope > .t-lock');
    if (lock && !lk) {
      lk = make('span', 't-lock');
      lk.append(icon('lock'));
      lk.setAttribute('role', 'img');
      el.append(lk);
    } else if (!lock) lk?.remove();
    if (lk && lock) {
      lk.title = t('packPassLocked');
      lk.setAttribute('aria-label', lk.title);
    }
    const bl: HTMLElement[] = [];
    if (marks) {
      const m = tchip('bookmark', String(marks), { tone: 'accent', fill: true, keep: 'text' } as {
        fill?: boolean;
      }) as HTMLSpanElement;
      m.title = fmt('bmCount', { n: marks });
      m.setAttribute('aria-label', m.title);
      bl.push(m);
    }
    if (r != null) {
      const f = tchip('star', rateText(r), { fill: true, min: 'l' } as { fill?: boolean }) as HTMLSpanElement;
      f.title = fmt('rateSet', { n: rateText(r) });
      f.setAttribute('aria-label', f.title);
      (f.firstChild as SVGElement).style.color = rateColor(r);
      bl.push(f);
    }
    put(el, 'bl', bl);
    const br: HTMLElement[] = [];
    if (virtual) {
      const v = virtChip() as HTMLElement;
      v.title = t('virtualName');
      v.setAttribute('role', 'img');
      v.setAttribute('aria-label', v.title);
      br.push(v);
    }
    if (media.length) {
      const k = tchip(kindIcon(media[0]), null) as HTMLSpanElement;
      for (const x of media.slice(1)) k.append(icon(kindIcon(x)));
      if (media.length > 1) k.classList.remove('t-ico');
      k.title = media.map((x) => t(KIND_LABEL[x])).join(' · ');
      k.setAttribute('aria-label', k.title);
      br.push(k);
    }
    put(el, 'br', br);
    const nm = nameBar(
      el,
      nameOf(
        {
          kind: 'book',
          title: ctx.title(b),
          pages: (cur ? t('nowReading') + ' · ' : '') + pagesOf(b) + ' ' + t('pages'),
          progress: ex ? '' : pct ? pct + '%' : t('unread'),
          warn: ex ? t('viewExpired') : lost ? fmt('lostN', { n: lost }) : '',
          textCover: el._text || (!!b.fp?.text && !b.customCover),
        },
        tier,
      ),
    ) as HTMLElement | null;
    if (nm) {
      const two = nm.classList.contains('t-rows2');
      nm.classList.toggle('virt-name', virtual && !two);
      nm.firstElementChild?.classList.toggle('virt-name', virtual && two);
    }
    let pg = el.querySelector<HTMLElement>(':scope > .t-pg');
    if (ratio > 0) {
      if (pg) setProgress(pg, ratio);
      else el.append((pg = progressBar(ratio) as HTMLElement));
    } else pg?.remove();
    if (pg && nm && pg.compareDocumentPosition(nm) & 4 ) el.append(pg);
    if (el._act != null) S.tools?.(el);
    mark(el, el.dataset.id === S.activeId);
    S.paintPick(el);
  }
  S.tools = (el) => {
    const b = el.dataset.id ? books.get(el.dataset.id) : undefined;
    if (!b) return;
    const ex = ctx.expired(b),
      lost = ex ? 0 : lostSources(b),
      act = S.actionKey(b, ex, lost);
    if (el._act === act) return;
    const tools = cardActions(b, ex, lost),
      old = el.querySelector(':scope > .t-tr');
    if (old) old.replaceWith(tools);
    else el.append(tools);
    el._act = act;
  };
  let peeked = false;
  S.attachPeek = () => {
    if (peeked || !ctx.bookPeek) return;
    peeked = true;
    let busy = false;
    document.addEventListener(
      'beforetoggle',
      (e) => {
        if (e.target instanceof Element && e.target.classList.contains('bp')) return;
        busy = true;
        setTimeout(() => (busy = false));
      },
      true,
    );
    ctx.bookPeek.attach(S.grid, (target) => {
      if (busy || target.closest('.t-tr') || S.menuFor() || S.rating?.()) return null;
      const el = target.closest<HTMLElement>('.book'),
        b = el?.dataset.id ? books.get(el.dataset.id) : undefined;
      return b && el ? { el, book: b } : null;
    });
  };
  ctx.on('thumbs', (keys) => {
    for (const k of keys) {
      const id = bookOfKey(k);
      if (!id) continue;
      const el = nodes.get(id),
        b = books.get(id);
      if (el && b) {
        el._hash = null;
        fill(el, b);
      }
    }
  });
  S.ratioOf = ratioOf;
  S.sig = sig;
  S.card = card;
  S.fill = fill;
}
