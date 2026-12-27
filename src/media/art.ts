import type { Book, MediaKind, Page, PageKind, Seconds } from '../types/model.ts';
import { clock, docLabel, kindIcon, pageKind } from '../core/model.ts';
import { origin } from '../core/virtual.ts';
import { chip } from '../ui/tilekit.ts';

export const artBook = (book: Book | null | undefined, page: Page | null | undefined): Book | null =>
  page?.ref ? (origin(page)?.book ?? null) : (book ?? null);

const real = (page: Page): Page | undefined => (page.ref ? origin(page)?.page : page);
export function artKey(book: Book, page: Page): string {
  const o = page.ref ? origin(page) : { book, page };
  return o ? o.book.id + ':art:' + o.page.name : '';
}
export function artWidth(page: Page): number | undefined {
  const w = /@(\d+)$/.exec(real(page)?.art ?? '')?.[1];
  return w == null ? undefined : +w;
}
export const hasArt = (page: Page): boolean => !!artWidth(page);

export function typeChip(kind: MediaKind | PageKind, s?: Seconds | string | null): HTMLSpanElement {
  const el = chip(kindIcon(kind), typeof s === 'number' ? (Number.isFinite(s) ? clock(s) : null) : s);
  el.classList.add('t-type', kind);
  el.setAttribute('aria-hidden', 'true');
  return el;
}
export const fileChip = (page: Page): HTMLSpanElement =>
  pageKind(page) === 'doc' ? typeChip('doc', docLabel(page)) : typeChip(pageKind(page), page.d || null);
