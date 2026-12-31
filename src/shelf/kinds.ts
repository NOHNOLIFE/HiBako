import type { Ctx } from '../types/ctx.ts';
import type { Book, Page, PageKind } from '../types/model.ts';
import type { ShelfState } from './state.ts';
import type { OpenPlace } from './types.ts';
import { extend } from '../core/lang.ts';
import { docIndexes, resumeIndex } from '../core/docreader.ts';
import { kindIcon, pageList } from '../core/model.ts';
import { chip } from '../ui/tilekit.ts';
import { $ } from '../ui/dom.ts';
import { setTip, setTipBody } from '../ui/tooltip.ts';
import { KIND_LABEL, countKinds } from './criteria.ts';

extend({
  openPlayer: ['Open in player', '在播放器中打开', 'プレーヤーで開く', '플레이어에서 열기'],
  openText: ['Open in text reader', '在文本阅读器中打开', 'テキストリーダーで開く', '텍스트 리더에서 열기'],
});
export const PLACE: Record<OpenPlace, { icon: string; name: string; label: string }> = {
  player: { icon: 'deck', name: 'rtPlayer', label: 'openPlayer' },
  text: { icon: 'doc', name: 'rtText', label: 'openText' },
};
const ORDER = ['image', 'video', 'audio', 'doc'] as const,
  placeOf = (kind: string | undefined): OpenPlace => (kind === 'doc' ? 'text' : 'player');
const percent = (n: number, all: number): string =>
  n === all ? '100%' : n / all < 0.01 ? '<1%' : n / all > 0.99 ? '>99%' : Math.round((n / all) * 100) + '%';

export function install(ctx: Ctx, S: ShelfState): void {
  const { books, t, make, icon, safe } = ctx,
    holder = $('books');
  const total = (n: Record<PageKind, number>): number => ORDER.reduce((sum, k) => sum + n[k], 0);

  function media(b: Book): Page | null {
    const track = ctx.media.queue.track();
    if (track?.book.id === b.id) return track.page;
    const pages: readonly Page[] = pageList(b),
      ok = (p: Page | undefined): p is Page => !!p && ctx.media.run.playable(p);
    for (const { page } of b.mediaPos.toReversed()) {
      const hit = pages.find((p) => p.name === page);
      if (ok(hit)) return hit;
    }
    return pages.find(ok) ?? null;
  }
  function doc(b: Book): Page | null {
    const shown = docIndexes(b, (i) => ctx.fold.gone(i, b)),
      last = resumeIndex(b);
    return pageList(b)[shown.includes(last) ? last : shown[0]] ?? null;
  }
  ctx.pageIn = (b, place) => {
    const n = countKinds(b);
    if (place === 'text') return n.doc ? doc(b) : null;
    return n.video || n.audio ? media(b) : null;
  };
  S.kindSig = (b) =>
    [...Object.values(countKinds(b)), ...(['player', 'text'] as const).map((x) => +!!ctx.pageIn(b, x))].join();

  function tipBody(b: Book, chipEl: HTMLElement): HTMLElement[] {
    const n = countKinds(b),
      all = total(n),
      kinds = ORDER.filter((k) => n[k]),
      place = PLACE[chipEl.dataset.place as OpenPlace],
      go = make('div', 'kt-go'),
      bar = make('div', 'kt-bar'),
      list = make('div', 'kt-list');
    go.append(icon(place.icon), t(place.label));
    for (const k of kinds) {
      const part = make('i', 'kt-' + k);
      part.style.flexGrow = String(n[k]);
      bar.append(part);
      list.append(
        make('i', 'kt-' + k),
        make('span', '', t(KIND_LABEL[k])),
        make('span', '', String(n[k])),
        make('span', '', percent(n[k], all)),
      );
    }
    return kinds.length > 1 ? [go, bar, list] : [go, list];
  }
  function point(el: HTMLElement, kind: string | undefined): void {
    el.dataset.place = placeOf(kind);
    setTip(el, t(PLACE[placeOf(kind)].label));
  }
  S.kindChip = (b) => {
    const n = countKinds(b),
      all = total(n),
      kinds = ORDER.filter((k) => k !== 'image' && n[k] && ctx.pageIn(b, placeOf(k)));
    if (!kinds.length) return null;
    const el = chip(null, null);
    el.classList.add('t-kinds');
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', kinds.map((k) => t(KIND_LABEL[k]) + ' ' + percent(n[k], all)).join(' · '));
    for (const k of kinds) {
      const i = icon(kindIcon(k)),
        share = n[k] / all;
      i.dataset.kind = k;
      if (share < 0.3) i.classList.add('t-lo');
      else if (share > 0.7) i.classList.add('t-hi');
      el.append(i);
    }
    point(el, kinds[0]);
    setTipBody(el, () => tipBody(books.get(b.id) ?? b, el));
    return el;
  };
  const iconAt = (target: EventTarget | null): SVGElement | null =>
    target instanceof Element ? target.closest<SVGElement>('.t-kinds > .i') : null;
  holder.addEventListener('pointerover', (e) => {
    const i = iconAt(e.target);
    if (i) point(i.parentElement!, i.dataset.kind);
  });
  holder.addEventListener(
    'click',
    safe((e: MouseEvent) => {
      const i = iconAt(e.target),
        b = books.get(i?.closest<HTMLElement>('.book')?.dataset.id ?? '');
      if (i && b) ctx.openIn(b, placeOf(i.dataset.kind));
    }),
  );
}
