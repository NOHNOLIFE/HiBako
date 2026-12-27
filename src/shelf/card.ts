import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId } from '../types/model.ts';
import type { RowView } from '../types/prefs.ts';
import type { CardEl, ShelfState } from './state.ts';
import type { OpenPlace } from './types.ts';
import { extend } from '../core/lang.ts';
import { marksOf, pagesOf, ratingOf, tagsOf, rateText, rateColor } from './criteria.ts';
import { $, say, setLabel } from '../ui/dom.ts';
import { onNewWindow } from '../ui/newwin.ts';
import { virtChip, bookName } from '../ui/virtmark.ts';
import {
  tileRoot,
  slot,
  syncFoot,
  chip as tchip,
  nameBar,
  progressBar,
  setProgress,
  setBad,
  setLoad,
} from '../ui/tilekit.ts';
import { rowView } from '../core/viewmode.ts';
import { itemRow } from '../ui/itemrow.ts';
import { nameOf } from '../core/tilespec.ts';
import { isLost, lostSources } from '../core/status.ts';
import { pageNumber } from '../core/pageindex.ts';
import { coverRatio, customKey, defaultKey, coverSig as shownSig, bookOfKey } from '../core/covers.ts';
import { shownRatio } from '../core/imagecrop.ts';
import { blank, loadPic, picUrl } from '../ui/pic.ts';
import { readRatio as readOf } from '../reader/session.ts';

extend({
  lostN: ['{n} sources missing', '缺 {n} 个来源', 'ソースが {n} 個不足', '소스 {n}개 없음'],
  partN: [
    "{n} sources can't be found for now; their contents are hidden until they're back",
    '有 {n} 个来源暂时找不到，其中的内容暂不显示，找回后自动恢复',
    '{n} 個のソースが一時的に見つかりません。戻ると中身も自動で表示されます',
    '소스 {n}개를 지금 찾을 수 없습니다. 다시 찾으면 내용이 자동으로 표시됩니다',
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
  const ratioOf = (b: Book): number => shownRatio(coverRatio(b));
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          io.unobserve(e.target);
          const id = coverOf.get(e.target),
            b = id ? books.get(id) : undefined;
          if (b) safe(showCover)(e.target as HTMLElement, b);
        }
    },
    { root: holder, rootMargin: '400px 0px' },
  );
  function loaded(slotEl: HTMLElement): void {
    slotEl.classList.add('ready');
    if (slotEl.parentElement) setLoad(slotEl.parentElement, false);
  }
  function textCover(slotEl: HTMLElement, b: Book): void {
    void loadPic(slotEl, null);
    if (slotEl.closest('.li')) return blank(slotEl, 'book');
    const text = make('span');
    bookName(text, ctx.title(b), ctx.virtual.is(b), { icon: false });
    blank(slotEl, 'title', text);
    loaded(slotEl);
    const el = slotEl.parentNode as CardEl | null;
    if (el && !el._text) {
      el._text = true;
      nameCard(el, b);
    }
  }
  function nameCard(el: CardEl, b: Book): HTMLElement | null {
    const text = el._text || (!!b.fp?.text && !b.customCover),
      label = t('bookDetail'),
      spec = nameOf({ kind: 'book', title: text ? label : ctx.title(b) }, S.tier()),
      nm = nameBar(
        el,
        spec && {
          ...spec,
          actionLabel: text ? '' : label,
          onClick: (e) => {
            e.stopPropagation();
            const book = el.dataset.id ? books.get(el.dataset.id) : undefined;
            if (book) S.showDetail(book);
          },
        },
      );
    el.classList.toggle('is-text', text);
    nm?.classList.toggle('virt-name', !text && ctx.virtual.is(b));
    return nm;
  }
  const standIns = new WeakSet<Element>();
  async function showCover(slotEl: HTMLElement, b: Book): Promise<void> {
    const custom = b.customCover ? await getThumb(customKey(b.id)) : null,
      plain = !custom;
    standIns[b.customCover && plain ? 'add' : 'delete'](slotEl);
    if (plain && !ctx.expired(b) && !ctx.packPass.locked(b) && needs(b, true)) await queue(() => ensureCover(b, true));
    if (b.fp?.text && plain) return textCover(slotEl, b);
    const th = custom ?? (await getThumb(defaultKey(b.id)));
    if (!th) return textCover(slotEl, b);
    if (!(await loadPic(slotEl, th.url, { mid: !plain })) && !picUrl(slotEl)) return textCover(slotEl, b);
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
  const sig = (b: Book): string =>
    [
      ctx.title(b),
      pagesOf(b),
      S.kindSig(b),
      isLost(b) ? 'x' : Math.round(readRatio(b) * 100) + '/' + lostSources(b),
      !!b.archived,
      b === ctx.current,
      marksOf(b),
      ratingOf(b),
      coverSig(b),
      ctx.virtual.is(b),
      ctx.lang,
      S.tier(),
      ctx.packPass.locked(b),
      S.view + (ctx.shelves.has(b.id) ? '+' : '-'),
      rowView(S.viewMode) && tagsOf(b).join(),
    ].join('|');
  const read = (x: Book): void => {
    if (ctx.deck.on) ctx.deck.exit();
    ctx.select(x);
    shelf.close();
    ctx.main.focus();
  };
  function enter(x: Book, place: OpenPlace): void {
    const page = ctx.pageIn(x, place);
    if (!page) return read(x);
    ctx.shelves.ensure(x);
    shelf.close();
    if (place === 'text') return ctx.doc.open(x, pageNumber(x, page.name));
    if (ctx.doc.on) ctx.doc.exit();
    ctx.deck.play({ book: x, page });
  }
  function launch(x: Book, go: (x: Book) => void): void {
    if (isLost(x)) return void (ctx.virtual.is(x) ? say(t('virtualGone')) : restoreOne(x));
    if (ctx.expired(x)) return void ctx.regain(x).then((ok) => ok && launch(x, go));
    if (ctx.packPass.pending(x)) return void ctx.packPass.unlock(x).then((ok) => ok && go(x));
    go(x);
  }
  ctx.openIn = (x, place) => launch(x, (b) => enter(b, place));
  S.openBook = ctx.openBook = (x) => launch(x, read);
  function card(b: Book, row: RowView | null): CardEl {
    const el = make('article', 'book') as CardEl,
      pick = make('button', 'pick');
    el.dataset.id = b.id;
    el.setAttribute('role', 'listitem');
    pick.type = 'button';
    pick.tabIndex = -1;
    el.append(pick);
    if (row) {
      itemRow(el, row, 'book-open');
      const tags = make('span', 'bk-tags');
      el.append(tags, make('span', 'bk-facts'));
      if (row === 'mix') el.querySelector('.li-sub')!.after(tags);
    } else tileRoot(el, { kind: 'book', profile: 'full' });
    pick.onclick = safe(() => {
      const x = el.dataset.id ? books.get(el.dataset.id) : undefined;
      if (x) S.openBook(x);
    });
    el._pick = pick;
    fill(el, b);
    return el;
  }
  function put(el: CardEl, name: 'bl' | 'br', kids: HTMLElement[]): void {
    if (kids.length) slot(el, name).replaceChildren(...kids);
    else el.querySelector(':scope > .t-' + name)?.remove();
    syncFoot(el);
  }
  function fill(el: CardEl, b: Book): void {
    const ex = isLost(b),
      hash = coverSig(b),
      cur = b === ctx.current,
      virtual = ctx.virtual.is(b),
      row = el.matches('.li'),
      lost = ex ? 0 : lostSources(b),
      ratio = ex ? 0 : readRatio(b),
      marks = marksOf(b),
      r = ratingOf(b),
      pages = pagesOf(b),
      kinds = S.kindChip(b);
    el._fill = sig(b);
    el.classList.toggle('current', cur);
    el.classList.toggle('on-shelf', S.view === 'library' && ctx.shelves.has(b.id));
    el.classList.toggle('expired', ex);
    if (!el.matches('.li-text') && (!el._cover || el._hash !== hash)) {
      const cover = (el._cover ??= el.querySelector<HTMLElement>('.t-bk') ?? make('span', 't-bk'));
      cover.classList.add('cover');
      if (!cover.parentNode) el.prepend(cover);
      el._hash = hash;
      el._text = false;
      coverOf.set(cover, b.id);
      io.unobserve(cover);
      io.observe(cover);
      if (!row && !cover.matches('.has-pic')) setLoad(el, true);
    }
    el._pick.setAttribute('aria-label', ctx.title(b));
    const why = ex ? t('viewExpired') : lost ? fmt('partN', { n: lost }) : '';
    setBad(el, !!why, { label: why, mark: !row });
    const warn = el.querySelector<HTMLElement>(':scope > .t-warn');
    const through = (mark: HTMLElement): void => {
      mark.setAttribute('role', 'img');
      mark.onclick = () => el._pick.click();
    };
    if (warn) {
      setLabel(warn, why);
      through(warn);
    }
    const lock = !why && ctx.packPass.locked(b);
    let lk = el.querySelector<HTMLElement>(':scope > .t-lock');
    if (lock && !lk) {
      lk = make('span', 't-lock');
      lk.append(icon('lock'));
      through(lk);
      el.append(lk);
    } else if (!lock) lk?.remove();
    if (lk && lock) {
      setLabel(lk, t('packPassLocked'));
    }
    const bl: HTMLElement[] = [];
    if (marks) {
      const m = tchip('bookmark', String(marks), { tone: 'mark', fill: true, keep: 'text' });
      setLabel(m, fmt('bmCount', { n: marks }));
      bl.push(m);
    }
    if (r != null) {
      const f = tchip('star', rateText(r), { fill: true, min: row ? undefined : 'l' });
      setLabel(f, fmt('rateSet', { n: rateText(r) }));
      (f.firstChild as SVGElement).style.color = rateColor(r);
      bl.push(f);
    }
    if (!row) {
      const pgChip = tchip('pages', String(pages), { min: 'l' }) as HTMLSpanElement;
      pgChip.classList.add('t-pages');
      setLabel(pgChip, pages + ' ' + t('pages'));
      bl.unshift(pgChip);
    }
    const br: HTMLElement[] = [];
    if (virtual) {
      const v = virtChip() as HTMLElement;
      setLabel(v, t('virtualName'));
      v.setAttribute('role', 'img');
      br.push(v);
    }
    if (kinds) br.push(kinds);
    if (row) {
      const line = [lost ? fmt('lostN', { n: lost }) : why, pages + ' ' + t('pages')].filter(Boolean),
        pct = ratio > 0 ? make('span', 'bk-pct', Math.round(ratio * 100) + '%') : null,
        bk = el.querySelector('.li-pic');
      bookName(el.querySelector<HTMLElement>('.li-name')!, ctx.title(b), virtual, { icon: false });
      el.querySelector('.li-sub')!.replaceChildren(...line.map((x) => make('span', '', x)), ...(pct ? [pct] : []));
      el.querySelector('.bk-tags')!.replaceChildren(...tagsOf(b).map((x) => S.chip(x)));
      el.querySelector('.bk-facts')!.replaceChildren(...(lk ? [lk] : []), ...br, ...bl);
      bk?.querySelector('.t-pg')?.remove();
      if (ratio > 0) bk?.append(progressBar(ratio));
      return finish(el);
    }
    put(el, 'bl', bl);
    put(el, 'br', br);
    const nm = nameCard(el, b);
    let pg = el.querySelector<HTMLElement>(':scope > .t-pg');
    if (ratio > 0) {
      if (pg) setProgress(pg, ratio);
      else el.append((pg = progressBar(ratio) as HTMLElement));
    } else pg?.remove();
    if (pg && nm && pg.compareDocumentPosition(nm) & 4 ) el.append(pg);
    finish(el);
  }
  function finish(el: CardEl): void {
    if (el._act != null) S.tools?.(el);
    S.mark(el, el.dataset.id === S.activeId);
  }
  S.tools = (el) => {
    const b = el.dataset.id ? books.get(el.dataset.id) : undefined;
    if (!b) return;
    const ex = isLost(b),
      lost = ex ? 0 : lostSources(b),
      act = S.actionKey(b, ex, lost);
    if (el._act === act) return;
    const tools = cardActions(b, ex, lost),
      old = el.querySelector(':scope > .actions');
    if (old) old.replaceWith(tools);
    else el.append(tools);
    el._act = act;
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
  onNewWindow((target) => {
    if (!holder.contains(target) || target.closest('.t-tr,.t-nm')) return null;
    const el = target.closest<HTMLElement>('.book[data-id]');
    const x = el?.dataset.id ? books.get(el.dataset.id) : undefined;
    if (!el || !x || ctx.expired(x)) return null;
    const chip = target.closest<HTMLElement>('.t-kinds'),
      place = chip?.dataset.place as OpenPlace | undefined,
      page = place && ctx.pageIn(x, place);
    return {
      el: page ? chip : el,
      kind: page && place === 'player' ? 'deck' : 'window',
      run: () =>
        ctx.openWindow({
          book: x.id,
          shelve: !ctx.shelves.has(x.id),
          ...(page &&
            (place === 'player'
              ? { deck: { book: x.id, page: page.name, play: true } }
              : { doc: { page: page.name } })),
        }),
    };
  });
}
