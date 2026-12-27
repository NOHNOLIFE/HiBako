import type { EventBus } from '../types/events.ts';
import type { Book, BookId, Page } from '../types/model.ts';
import { fileOf } from './model.ts';
import { pageNumber } from './pageindex.ts';
import { live } from './live.ts';
import { sourceOf } from './sources.ts';
import { origin } from './virtual.ts';

export function hasMediaPage(books: ReadonlyMap<BookId, Book>, book: Book, page: Page): boolean {
  return books.get(book.id) === book && book.pages[pageNumber(book, page.name)] === page;
}

const ids = new WeakMap<object, number>();
let seq = 0;
function id(key: object): number {
  let n = ids.get(key);
  if (!n) ids.set(key, (n = ++seq));
  return n;
}

export function mediaSource(book: Book, page: Page): string {
  const o = page.ref && origin(page);
  if (o) ({ book, page } = o);
  const src = sourceOf(book, page),
    loc = src?.locator;
  const handle = live.get(page) ?? page.handle ?? src?.dir ?? src?.file?.[0] ?? page;
  return JSON.stringify([
    id(handle),
    loc?.uri,
    loc?.group,
    loc?.generation,
    loc?.fingerprint,
    loc?.version,
    fileOf(page),
  ]);
}

const observed = new WeakMap<Page, { stamp: string; revision: number }>();
export function observedStamp(page: Page): string | undefined {
  return observed.get(origin(page)?.page ?? page)?.stamp;
}
export function observeStamp(page: Page, stamp: string, events?: EventBus): void {
  const real = origin(page)?.page ?? page;
  const old = observed.get(real);
  if (old?.stamp === stamp) return;
  observed.set(real, { stamp, revision: old ? old.revision + 1 : 0 });
  if (events && (old || (page.bad && page.bad !== stamp))) {
    events.emit('queue', 'list');
    events.emit('queue', 'favorites');
  }
}
export function mediaVersion(book: Book, page: Page): string {
  const real = origin(page)?.page ?? page;
  return JSON.stringify([
    id(page),
    id(real),
    mediaSource(book, page),
    real.lastModified,
    real.size,
    observed.get(real)?.revision ?? 0,
  ]);
}
