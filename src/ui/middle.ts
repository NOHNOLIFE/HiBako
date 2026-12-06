import { pageKind } from '../core/model.ts';
import type { Book, Page } from '../types/model.ts';

export interface MediaTarget {
  book: Book;
  page: Page;
}
export interface MiddleCtx {
  deck: { play(target: MediaTarget): unknown };
}

export function middle<T extends MediaTarget = MediaTarget>(
  box: HTMLElement,
  resolve: (target: Element) => T | null | undefined,
  ctx: MiddleCtx,
): void {
  const file = (e: MouseEvent): T | null => {
    if (e.button !== 1 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return null;
    const f = e.target instanceof Element ? (resolve(e.target) ?? null) : null;
    if (!f?.page) return null;
    const kind = pageKind(f.page);
    return kind === 'video' || kind === 'audio' ? f : null;
  };
  box.addEventListener('mousedown', (e) => {
    if (file(e)) e.preventDefault();
  });
  box.addEventListener('auxclick', (e) => {
    const f = file(e);
    if (!f) return;
    e.preventDefault();
    e.stopPropagation();
    ctx.deck.play(f);
  });
}
