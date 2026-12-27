import type { Ctx } from '../types/ctx.ts';
import type { MediaFileRef, MediaState } from './types.ts';
import { extend } from '../core/lang.ts';
import { point, pageList } from '../core/model.ts';
import { pageNumber } from '../core/pageindex.ts';

extend({
  locateFile: ['Locate', '定位', '場所へ移動', '위치로 이동'],
});
const SCROLLING = 150;

export function install(ctx: Ctx, S: MediaState): void {
  const { t, main } = ctx;
  const Q = () => ctx.media.queue;
  const viewOf = (): Ctx['view'] => ctx.view;
  const refs: Array<WeakRef<HTMLElement>> = [],
    seen = new WeakSet<HTMLElement>();
  function paint(b: HTMLElement): void {
    b.dataset.tip = b.dataset.path ? t('locateFile') + '\n' + b.dataset.path : t('locateFile');
  }
  function bind(b: HTMLElement): void {
    if (!seen.has(b)) {
      seen.add(b);
      refs.push(new WeakRef(b));
    }
    paint(b);
  }
  ctx.on('lang', () => {
    for (let i = refs.length - 1; i >= 0; i--) {
      const b = refs[i].deref();
      if (b) paint(b);
      else refs.splice(i, 1);
    }
  });

  S.watching = (tr) => {
    const book = ctx.current,
      view = viewOf();
    if (!book || tr?.book !== book || view.activity == null || ctx.transport.running) return false;
    if (tr.kind === 'audio' && !view.single) return false;
    const i = pageNumber(book, tr.page.name);
    if (i < 0 || ctx.fold.hidden(i)) return false;
    if (ctx.media.focus()?.i === i) return true;
    const starts = view.panes?.[0]?.starts ?? [];
    if (view.single || starts.length !== book.pages.length + 1) return false;
    const y = point(starts, { i, f: 0.5 }),
      top = view.top;
    return y >= top && y <= top + main.clientHeight;
  };
  S.trail = (old) => {
    const p = S.track;
    if (!p || p === old || !S.watching(old) || ctx.motion.calm('locate') < SCROLLING) return;
    if (!ctx.fold.hidden(pageNumber(p.book, p.page.name), p.book)) Q().locate();
  };

  function locate(item: MediaFileRef | null = S.track): void {
    if (!item) return;
    ctx.fold.guard(item.book, pageList(item.book).indexOf(item.page), () => {
      if (ctx.deck.on) ctx.deck.exit();
      if (ctx.doc.on) ctx.doc.exit();
      Q().locate(item);
    });
  }
  ctx.media.follow = { locate, bind };
}
