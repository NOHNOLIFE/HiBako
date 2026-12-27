import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import { resumeIndex } from './docreader.ts';
import { hasMediaPage } from './mediasource.ts';
import { pageKind, pageList } from './model.ts';
import { storage } from './store.ts';

type Slot = 'deck' | 'doc';
interface Ref {
  book: string;
  page: string;
}
interface Target {
  book: Book;
  page: Page;
}
const KEY = { deck: 'mv2:view:lastDeck', doc: 'mv2:view:lastDoc' } as const;
const mine: Partial<Record<Slot, Ref>> = {};

function keep(slot: Slot, ref: Ref | null): void {
  const was = mine[slot];
  if (!ref || (was?.book === ref.book && was.page === ref.page)) return;
  mine[slot] = ref;
  const { session, kv } = storage(),
    text = JSON.stringify(ref);
  session.set(KEY[slot], text);
  kv.set(KEY[slot], text);
}
export function noteRecent(ctx: Ctx): void {
  const track = ctx.media.queue.track();
  if (track) keep('deck', { book: track.book.id, page: track.page.name });
  keep('doc', ctx.doc.current);
}
export function forgetTrack(): void {
  delete mine.deck;
  const { session, kv } = storage();
  session.remove(KEY.deck);
  kv.remove(KEY.deck);
}
function find(ctx: Ctx, ref: Partial<Ref> | null | undefined): Target | null {
  const book = ref?.book ? ctx.books.get(ref.book) : undefined,
    page = book && !ctx.expired(book) && pageList(book).find((p) => p.name === ref!.page);
  return page ? { book, page } : null;
}
function* stored(slot: Slot): Generator<Partial<Ref> | null> {
  for (const store of [storage().session, storage().kv])
    try {
      yield JSON.parse(store.get(KEY[slot]) ?? 'null') as Partial<Ref> | null;
    } catch {}
}
export function lastTrack(ctx: Ctx): Target | null {
  for (const ref of [mine.deck, ...stored('deck')]) {
    const hit = find(ctx, ref);
    if (hit && ['audio', 'video'].includes(pageKind(hit.page)) && hasMediaPage(ctx.books, hit.book, hit.page))
      return hit;
  }
  return null;
}
export function lastDoc(ctx: Ctx): Target | null {
  const doc = (ref: Partial<Ref> | null | undefined) => {
    const hit = find(ctx, ref);
    return hit && pageKind(hit.page) === 'doc' ? hit : null;
  };
  const own = doc(mine.doc);
  if (own) return own;
  for (const ref of stored('doc')) {
    const hit = doc(ref);
    if (hit) return hit;
  }
  const first = ctx.doc.list.items()[0];
  if (first) return first;
  const book = ctx.current,
    i = book ? resumeIndex(book) : -1;
  return book && i >= 0 ? { book, page: book.pages[i] } : null;
}
