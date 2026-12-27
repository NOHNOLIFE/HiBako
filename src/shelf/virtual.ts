import type { Ctx } from '../types/ctx.ts';
import type { Book, PageName, VirtualBook } from '../types/model.ts';
import type { VirtualCreateOptions, VirtualItemInput } from './types.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { emit } from '../core/events.ts';
import { observePages } from '../core/bookstate.ts';
import { moveEdit, placement, validRange } from '../core/sequence.ts';
import { preparePages } from '../reader/bookevents.ts';
import { books, persist, editVirtual } from '../core/books.ts';
import { expired } from '../core/status.ts';
import { newBook } from '../core/normalize.ts';
import {
  isVirtual,
  originOf,
  lostCount,
  fullOf,
  lay,
  makePages,
  newPages,
  insertPages,
  settleRefs,
  MANUAL,
} from '../core/virtual.ts';
import { makeup } from '../core/stats.ts';
import { topRank } from './order.ts';

extend({
  virtualName: ['Collection', '收藏夹', 'コレクション', '컬렉션'],
  virtualGone: [
    'The books this collection draws from are unavailable for now. Its content comes back when they do.',
    '这个收藏夹引用的原书暂时都不可用，原书恢复后内容会自动回来。',
    'このコレクションの元の本は今は使えません。元の本が戻ると中身も戻ります。',
    '이 컬렉션이 참조하는 원본 책을 지금은 사용할 수 없습니다. 원본이 복구되면 내용도 돌아옵니다.',
  ],
});
let ctx: Ctx;
const list = (): VirtualBook[] => [...books.values()].filter(isVirtual);
const usable = (orig: Book): boolean => !expired(orig);
const saves = new WeakMap<Book, Promise<boolean>>();
function record(book: Book, promise: ReturnType<typeof persist>) {
  const saved = promise.then((r) => r.ok);
  saves.set(book, saved);
  return saved;
}
export function settle(): VirtualBook[] {
  const memo = new Map<Book, boolean>(),
    out: VirtualBook[] = [];
  for (const v of list()) {
    preparePages(v);
    if (settleRefs(v, usable, memo)) out.push(v);
  }
  for (const v of out) emit('synced', v, ['pages']);
  if (out.length) ctx.redrawShelf();
  return out;
}
function create({ title, items = [], where = 'end' }: VirtualCreateOptions = {}): VirtualBook {
  const book = newBook({
    virtual: true,
    ordered: MANUAL,
    title: title || t('virtualName'),
    rank: topRank(books.values()),
  });
  lay(book, insertPages([], newPages(null, makePages(items)), where), usable);
  books.set(book.id, book);
  emit('tally', 'collect', makeup(book.pages));
  record(book, persist(book));
  ctx.shelves.front([book]);
  return book;
}
function insert(book: Book, items: readonly VirtualItemInput[], at: number | 'start' | 'end') {
  if (!isVirtual(book)) throw new TypeError('not a virtual book');
  const pages = newPages(book, makePages(items));
  if (pages.length) {
    record(book, editVirtual(book, { kind: 'insert', pages, before: placement(book, at) }));
    emit('tally', 'collect', makeup(pages));
  }
  return pages;
}
function move(book: Book, names: readonly PageName[], at: number | 'start' | 'end') {
  if (isVirtual(book) && names.length) record(book, editVirtual(book, moveEdit(book, names, at)));
}
function remove(book: Book, names: Iterable<PageName>): number {
  if (!isVirtual(book)) return 0;
  const selected = new Set(names),
    gone = fullOf(book)
      .filter((p) => selected.has(p.name))
      .map((p) => p.name);
  if (gone.length) record(book, editVirtual(book, { kind: 'remove', names: gone }));
  return gone.length;
}
export function install(c: Ctx): void {
  ctx = c;
  observePages(preparePages, (book, names) => {
    const map = new Map(names.map((n) => [n, null]));
    ctx.media.queue.remap(book.id, map);
  });
  ctx.virtual = {
    is: isVirtual,
    list,
    originOf,
    lost: lostCount,
    create,
    insert,
    append: (book, items, where = 'end') => insert(book, items, where),
    move,
    remove,
    settle,
    saved: (book) => saves.get(book) ?? Promise.resolve(false),
    async patch(book, name, { a, b }) {
      if (!isVirtual(book) || !validRange(a, b) || !fullOf(book).some((p) => p.name === name)) return false;
      return record(book, editVirtual(book, { kind: 'patch', name, a, b }));
    },
  };
  ctx.on('books', settle);
  ctx.on('synced', (book, keys) => {
    if (book.virtual && keys.includes('pages')) emit('marks', book);
  });
}
