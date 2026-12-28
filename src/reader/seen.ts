import type { Book, Page } from '../types/model.ts';
import { background, books } from '../core/books.ts';
import { state } from '../core/bookstate.ts';
import { endsWith } from '../core/readstate.ts';
import { isFrozen } from '../core/store.ts';

function put(book: Book, n: number): void {
  if (isFrozen() || books.get(book.id) !== book || !state(book).base) return;
  book.seen = n;
  void background([book], ['seen']);
}
export function touch(book: Book): void {
  if (book.seen === undefined) put(book, 0);
}
export function finish(book: Book): void {
  if ((book.seen ?? 0) < book.pages.length) put(book, book.pages.length);
}
export function finishFile(book: Book, page: Page): void {
  if ((book.seen ?? 0) < book.pages.length && endsWith(book, page)) finish(book);
}
