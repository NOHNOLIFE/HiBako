import type { Ctx } from '../types/ctx.ts';
import { emit } from '../core/events.ts';
import { stayAt } from '../core/virtual.ts';
import type { Book, ReadingAnchor } from '../types/model.ts';
import { sayKey as notifyKey } from '../ui/dom.ts';
import { forget, forgetPages } from './thumbs.ts';
import { current, view, here, reloadView, successorOf, leave } from './session.ts';
import { toolsState } from './shell.ts';
import { sortRequests } from './sort.ts';

const incoming = new WeakMap<Book, ReadingAnchor | null>();
export function pagesChanged(book: Book, keys: string[], at: ReadingAnchor | null) {
  if (book === current) incoming.set(book, at);
  emit('synced', book, keys);
}
export function preparePages(book: Book) {
  if (book === current) incoming.set(book, here());
}
export function install(ctx: Ctx): void {
  ctx.on('beforePages', preparePages);
  ctx.on('synced', (book, keys) => {
    if (book !== current) return;
    const pages = keys.includes('pages'),
      anchor = incoming.get(book);
    incoming.delete(book);
    if (book.virtual && pages && book.pages !== view.listed) {
      const name =
        anchor &&
        stayAt(
          view.listed?.map((p) => p.name) ?? [],
          book.pages.map((p) => p.name),
          anchor.name,
        );
      reloadView(name == null ? null : name === anchor?.name ? anchor : { name, f: 0 });
    } else if (keys.includes('sources') || keys.includes('parked') || (pages && book.pages !== view.listed))
      reloadView(anchor);
    else if (pages) view.remeasured();
    toolsState();
  });
  const next = new WeakMap<Book, Book | null>();
  ctx.on('removing', (book, gone) => {
    if (book === current) next.set(book, successorOf(book, gone));
    sortRequests.delete(book);
  });
  ctx.on('removed', (book) => {
    forget(book.id + ':');
    forgetPages(book.id + ':');
    if (!next.has(book)) return;
    leave(next.get(book));
    next.delete(book);
    setTimeout(() => notifyKey('removedElsewhere'));
  });
  ctx.on('remoteWrite', (thumbs) => {
    for (const k of thumbs) forget(k);
  });
}
