import { pageKind } from '../core/model.ts';
import type { Book, Page } from '../types/model.ts';
import { onNewWindow } from './newwin.ts';

export interface MediaTarget {
  book: Book;
  page: Page;
  el?: Element | null;
}
export interface MiddleCtx {
  deck: { open(target: MediaTarget): unknown };
}

export function middle<T extends MediaTarget = MediaTarget>(
  box: HTMLElement,
  resolve: (target: Element) => T | null | undefined,
  ctx: MiddleCtx,
): () => void {
  return onNewWindow((target) => {
    if (!box.contains(target)) return null;
    const f = resolve(target) ?? null;
    if (!f?.page) return null;
    const kind = pageKind(f.page);
    if (kind !== 'video' && kind !== 'audio') return null;
    const anchor = f.el ?? target.closest('.mv-card, .page[data-name]') ?? target;
    return { el: anchor, kind: 'deck', run: () => ctx.deck.open(f) };
  });
}
