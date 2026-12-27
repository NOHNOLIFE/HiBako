import type { LibraryPlan, LibrarySnapshot } from '../types/storage.ts';
import { planReferenceDelta } from './references.ts';
import { storedReadingPosKey } from './readingPositions.ts';
import { allPages } from './sources.ts';
import { stayAt, fullOf, removePages } from './virtual.ts';
import type { Book, BookId } from '../types/model.ts';
import type { RecordBook } from './bookplan.ts';
import { canonical, versionOf } from './bookplan.ts';
import { isNewerSchema } from './normalize.ts';
import type { GoneRef } from './sequence.ts';
import { pagesOf, virtualRecord } from './sequence.ts';

export type Affected = Map<string, { book: Book; instance?: string; pages: Set<string> }>;
export interface DeletePlan {
  targets: Map<string, Book>;
  affected: Affected;
}
export function planRefs(all: Iterable<Book>, gone: GoneRef, instance: (b: Book) => string | undefined): Affected {
  const affected: Affected = new Map();
  for (const b of all) {
    if (!b.virtual) continue;
    const pages = new Set(pagesOf(b, gone));
    if (pages.size) affected.set(b.id, { book: b, pages, instance: instance(b) });
  }
  return affected;
}
export function planDeletion(
  input: readonly Book[],
  all: Iterable<Book>,
  instance: (b: Book) => string | undefined,
): DeletePlan {
  const targets = new Map(input.map((b) => [b.id, b])),
    rest = [...all].filter((b) => !targets.has(b.id));
  return { targets, affected: planRefs(rest, (ref) => targets.has(ref.book), instance) };
}
export function dropRefs(raw: RecordBook, gone: GoneRef, now: number, approved?: Affected) {
  if (!raw.virtual) return;
  const v = canonical(raw);
  if (!v.virtual) return;
  const names = pagesOf(v, gone),
    prev = versionOf(raw);
  if (!names.length) return;
  if (approved) {
    const ok = approved.get(v.id);
    if (!ok || ok.instance !== prev.instance || names.some((n) => !ok.pages.has(n))) return null;
  }
  removePages(v, names);
  v.updatedAt = now;
  const book: RecordBook = {
    ...virtualRecord(v),
    _record: { ...prev, revision: prev.revision + 1, sequence: prev.sequence + 1 },
  };
  return { book, names };
}
export interface RemovalPlan {
  deleted: RecordBook[];
  changed: RecordBook[];
  pages: Map<BookId, string[]>;
}
export function planRemoval(
  records: Iterable<RecordBook>,
  targets: ReadonlyMap<BookId, string | undefined>,
  now: number,
  approved?: DeletePlan,
): RemovalPlan | null {
  const ids = new Set(targets.keys()),
    deleted: RecordBook[] = [],
    changed: RecordBook[] = [],
    pages = new Map<string, string[]>();
  for (const raw of records) {
    if (isNewerSchema(raw)) return null;
    if (ids.has(raw.id)) {
      if (versionOf(raw).instance !== targets.get(raw.id)) return null;
      deleted.push(raw);
    } else {
      const drop = dropRefs(raw, (ref) => ids.has(ref.book), now, approved?.affected);
      if (drop === null) return null;
      if (!drop) continue;
      pages.set(raw.id, drop.names);
      changed.push(drop.book);
    }
  }
  return deleted.length === targets.size ? { deleted, changed, pages } : null;
}
export function cleanup(
  snapshot: LibrarySnapshot,
  ids: ReadonlySet<string>,
  pages: ReadonlyMap<string, string[]>,
): LibraryPlan {
  const userData = new Map<string, string | null>(),
    deleteThumbs: string[] = [];
  const read = (key: string): unknown => {
    const value = snapshot.userData.get(key);
    if (value)
      try {
        return JSON.parse(value);
      } catch {}
  };
  const refs = new Map([...pages].map(([book, names]) => [book, new Map(names.map((name) => [name, null]))]));
  for (const [key, value] of planReferenceDelta(snapshot.userData, { removedBooks: ids, pageMaps: refs }))
    userData.set(key, value);
  for (const id of ids) userData.set(storedReadingPosKey(id), null);
  const last = read('mv2:last');
  if (typeof last === 'string' && ids.has(last)) userData.set('mv2:last', null);
  for (const b of snapshot.books) {
    const gone = refs.get(b.id);
    if (!gone) continue;
    const key = storedReadingPosKey(b.id),
      pos = read(key);
    if (pos && typeof pos === 'object' && 'name' in pos && typeof pos.name === 'string' && gone.has(pos.name)) {
      const names = (b.virtual ? fullOf(b) : allPages(b)).map((p) => p.name),
        name = stayAt(
          names,
          names.filter((n) => !gone.has(n)),
          pos.name,
        );
      userData.set(key, name ? JSON.stringify({ name, f: 0 }) : null);
    }
    for (const mark of b.bookmarks ?? []) if (mark && gone.has(mark.page)) deleteThumbs.push(b.id + ':bm:' + mark.id);
    for (const name of gone.keys()) deleteThumbs.push(b.id + ':vt:' + name, b.id + ':art:' + name);
  }
  return { userData, deleteThumbs, deletePrefixes: [...ids].map((id) => id + ':') };
}
