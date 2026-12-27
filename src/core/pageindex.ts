import type { BookBase, PageName, Page } from '../types/model.ts';
import { pageList } from './model.ts';

type Source = Pick<BookBase, 'pages'>;
const cache = new WeakMap<Page[], Map<PageName, number>>();

export function pageNumbers(book: Source): ReadonlyMap<PageName, number> {
  const pages = pageList(book);
  let at = cache.get(pages);
  if (!at || at.size !== pages.length) cache.set(pages, (at = new Map(pages.map((p, i) => [p.name, i]))));
  return at;
}

export function pageNumber(book: Source, name: PageName): number {
  const i = pageNumbers(book).get(name);
  if (i == null) return -1;
  if (book.pages[i]?.name === name) return i;
  cache.delete(pageList(book));
  return pageNumbers(book).get(name) ?? -1;
}

export function invalidatePages(book: Source): void {
  cache.delete(pageList(book));
}
