import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId, SchemaVersion } from '../types/model.ts';
import type { StoredBook } from '../types/storage.ts';
import { storage } from './store.ts';
import type { Base } from './merge.ts';
import { snap, merge, changes, adopt, refresh, print } from './merge.ts';
import { emit } from './events.ts';
import { normalize, SCHEMA_VERSION } from './normalize.ts';
import { bind } from './virtual.ts';
type BooksCtx = Pick<Ctx, 'sayKey' | 'redrawShelf' | 'on' | 'safe'>;
let ctx: BooksCtx;
export const books = new Map<BookId, Book>();
export const bases = new WeakMap<Book, Base>();

const SYNC = new Set([
  'added',
  'place',
  'rank',
  'title',
  'name',
  'path',
  'rating',
  'tags',
  'bookmarks',
  'mediaPos',
  'subPick',
  'sort',
  'customCover',
  'hibSync',
  'order',
  'virtual',
]);
const at = (rec: object, k: string): unknown => (rec as Record<string, unknown>)[k];
const setAt = (rec: object, k: string, v: unknown): void => void ((rec as Record<string, unknown>)[k] = v);
const seenPages = new WeakMap<Book, number>();
const pagesDigest = (book: Book): number =>
  book.virtual ? print(book.pages.map((p) => [p.name, p.file, p.path, p.a, p.b, p.ref.book, p.ref.page])).l : 0;
const remember = (book: Book) => {
  if (book.virtual) seenPages.set(book, pagesDigest(book));
};

function admit(rec: StoredBook) {
  const base = snap(rec),
    book = normalize(rec);
  books.set(book.id, book);
  bases.set(book, base);
  remember(book);
}
export async function load(): Promise<void> {
  try {
    for (const rec of await storage().books.getAll())
      try {
        admit(rec);
      } catch (e) {
        console.warn(e);
      }
  } catch {
    ctx.sayKey('storage');
  }
}
function stampNew(book: Book) {
  book.schemaVersion ??= SCHEMA_VERSION;
  book.updatedAt ??= Date.now();
}
function stamp(book: Book, base: Base, out: Record<string, unknown>, marks: boolean) {
  const now = Date.now(),
    was = base.get('bookmarks')?.e;
  if (marks && was)
    for (const bm of book.bookmarks) {
      const old = was.get(bm.id);
      if (old && print(bm).s !== old.s) bm.updatedAt = now;
    }
  const version = (out.schemaVersion ?? SCHEMA_VERSION) as SchemaVersion;
  book.updatedAt = out.updatedAt = now;
  book.schemaVersion = out.schemaVersion = version;
}
const CHUNK = 500;
function save(list: Book[], keys?: string[]): Promise<void> {
  const mine = [...new Set(list)].filter((b) => books.get(b.id) === b);
  if (!mine.length) return Promise.resolve();
  const byId = new Map(mine.map((b) => [b.id, b])),
    gone: Book[] = [],
    took: Array<[Book, string[]]> = [];
  const each = (id: BookId, stored: StoredBook | undefined): StoredBook | undefined => {
    const book = byId.get(id)!,
      base = bases.get(book);
    if (books.get(id) !== book) return;
    if (!stored && base) {
      gone.push(book);
      return;
    }
    if (!stored || !base) {
      stampNew(book);
      bases.set(book, snap(book));
      remember(book);
      return book;
    }
    const pages = !book.virtual || (keys && !keys.includes('pages')) ? null : pagesDigest(book),
      r = merge(base, book, stored, keys);
    for (const k of r.take) adopt(book, k, at(stored, k));
    for (const k of r.joined) setAt(book, k, r.out[k]);
    const edited = r.edited.some((k) => SYNC.has(k)) || (pages !== null && pages !== seenPages.get(book));
    if (edited) stamp(book, base, r.out, r.edited.includes('bookmarks'));
    const stampKeys = edited ? ['updatedAt', 'schemaVersion'] : [];
    if (keys) refresh(base, book, [...keys, ...stampKeys]);
    else bases.set(book, snap(book));
    if (r.take.includes('pages') || r.joined.includes('pages') || pages !== null) remember(book);
    if (r.take.length) took.push([book, r.take]);
    return !edited && keys && keys.every((k) => r.out[k] === at(stored, k))
      ? undefined
      : (r.out as unknown as StoredBook);
  };
  return (async () => {
    const ids = [...byId.keys()];
    for (let i = 0; i < ids.length; i += CHUNK) await storage().books.update(ids.slice(i, i + CHUNK), each);
  })().then(
    () => {
      const all = new Set(gone);
      for (const b of gone) vanish(b, all);
      if (gone.length) {
        ctx.redrawShelf();
        emit('books');
      }
      for (const [b, k] of took) followed(b, k);
    },
    () => ctx.sayKey('storage'),
  );
}
export const persist = (book: Book): Promise<void> => save([book]);
export const persistFields = (list: Book[], keys: string[]): Promise<void> => save(list, keys);
export async function pull(ids: string[]): Promise<void> {
  const recs = await Promise.all(
    ids.map((id) =>
      storage()
        .books.get(id)
        .catch(() => null),
    ),
  );
  let any = false;
  const gone = new Set<Book>();
  ids.forEach((id, i) => {
    const book = books.get(id);
    if (recs[i] === undefined && book && bases.has(book)) gone.add(book);
  });
  ids.forEach((id, i) => {
    const rec = recs[i],
      book = books.get(id);
    if (rec === null) return;
    if (!rec) {
      if (book && bases.has(book)) {
        vanish(book, gone);
        any = true;
      }
      return;
    }
    if (!book) {
      admit(rec);
      any = true;
      return;
    }
    const base = bases.get(book);
    if (!base) return;
    const keys = changes(base, book, rec);
    if (!keys.length) return;
    for (const k of keys) adopt(book, k, at(rec, k));
    refresh(base, book, keys);
    if (keys.includes('pages')) remember(book);
    followed(book, keys);
    any = true;
  });
  if (any) {
    ctx.redrawShelf();
    emit('books');
  }
}
const followed = (book: Book, keys: string[]) => emit('synced', book, keys);
function vanish(book: Book, gone: Set<Book>) {
  if (books.get(book.id) !== book) return;
  emit('removing', book, gone);
  books.delete(book.id);
  emit('removed', book, gone);
}
export function install(c: BooksCtx) {
  ctx = c;
  bind((id: BookId) => books.get(id));
  ctx.on('remoteBooks', ctx.safe(pull));
}
