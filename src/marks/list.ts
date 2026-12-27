import type { BookBase, Bookmark, MediaBookmark, Seconds } from '../types/model.ts';
import type { MarkPos } from './types.ts';
import { pageKind, shownName } from '../core/model.ts';
import { pageNumbers, invalidatePages } from '../core/pageindex.ts';
import { rawMarks, invalidateMarks, project } from '../core/markindex.ts';
import type { MarkIndex, MarkOrder, MarkSource } from '../core/markindex.ts';
export { list } from '../core/markindex.ts';

export function isMedia(m: Bookmark | null | undefined): m is MediaBookmark;
export function isMedia(m: MarkPos | null | undefined): m is { t: Seconds; f?: undefined };
export function isMedia(m: { t?: unknown } | null | undefined): m is { t: Seconds };
export function isMedia(m: { t?: unknown } | null | undefined): boolean {
  return Number.isFinite(m?.t);
}
export const key = (book: Pick<BookBase, 'id'>, bm: Pick<Bookmark, 'id'>): string => book.id + ':bm:' + bm.id;

interface Slot {
  pages: ReturnType<typeof pageNumbers>;
  raw: ReturnType<typeof rawMarks>;
  records: readonly Bookmark[];
  order: MarkOrder;
  index: MarkIndex;
}
const cache = new WeakMap<MarkSource, Slot>();
const sameOrder = (a: Bookmark, b: Bookmark) =>
  a.id === b.id &&
  a.page === b.page &&
  a.created === b.created &&
  a.t === b.t &&
  a.f === b.f &&
  ('x' in a ? a.x : undefined) === ('x' in b ? b.x : undefined) &&
  a.at === b.at;

export function markIndex(book: MarkSource): MarkIndex {
  const raw = rawMarks(book),
    pages = pageNumbers(book),
    prev = cache.get(book);
  if (prev?.raw === raw && prev.pages === pages) return prev.index;
  const records = book.bookmarks;
  const order =
    prev?.pages === pages &&
    prev.records.length === records.length &&
    records.every((b, i) => sameOrder(b, prev.records[i]))
      ? prev.order
      : {};
  const index = project({ pages: book.pages, bookmarks: records }, raw, order);
  cache.set(book, { raw, pages, records: records.map((b) => ({ ...b })), order, index });
  return index;
}
export const pageMarks = (book: MarkSource) => markIndex(book).summary;
export const entries = (book: MarkSource) => markIndex(book).items;

const checked = new WeakMap<MarkSource, { name: string; shown: string; kind: string }[]>();
export function cached(book: MarkSource): MarkIndex {
  const prev = cache.get(book),
    pages = checked.get(book);
  if (
    !pages ||
    pages.length !== book.pages.length ||
    book.pages.some(
      (p, i) => p.name !== pages[i].name || shownName(p) !== pages[i].shown || pageKind(p) !== pages[i].kind,
    )
  ) {
    invalidatePages(book);
    checked.set(
      book,
      book.pages.map((p) => ({ name: p.name, shown: shownName(p), kind: pageKind(p) })),
    );
  }
  if (
    prev &&
    prev.raw === rawMarks(book) &&
    book.bookmarks.some((b, i) => {
      const old = prev.records[i];
      return (
        prev.raw.byId.get(b.id) !== b ||
        !sameOrder(b, old) ||
        b.name !== old.name ||
        b.named !== old.named ||
        (isMedia(b) && (!isMedia(old) || b.pbfName !== old.pbfName))
      );
    })
  )
    invalidateMarks(book);
  return markIndex(book);
}
