import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import { sayKey as notifyKey } from '../ui/dom.ts';
import { forget, forgetPages } from './thumbs.ts';
import { current, reloadView, successorOf, leave } from './session.ts';
import { toolsState } from './shell.ts';
import { sortRequests } from './sort.ts';

export function install(ctx: Ctx): void {
  ctx.on('synced', (book, keys) => {
    if (book !== current) return;
    if (keys.some((k) => ['pages', 'sources', 'parked'].includes(k))) reloadView();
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
