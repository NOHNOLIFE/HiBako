import type { DrainChannel, LibraryPlan, LibrarySnapshot, LibraryVersion, StoredBook } from '../types/storage.ts';
import { LibraryError } from './library.ts';
import { cleanup, dropRefs, planRemoval } from './bookremoval.ts';
import type { Affected, DeletePlan, RemovalPlan } from './bookremoval.ts';
import type { RecordBook } from './bookplan.ts';
import type { GoneRef } from './sequence.ts';
import { isNewerSchema } from './normalize.ts';
import { storage } from './store.ts';
import { emit } from './events.ts';
import { parseStoredReadingPosKey } from './readingPositions.ts';

interface Candidate<T> {
  plan: LibraryPlan;
  value: T;
}
export interface TransactionReceipt {
  version: LibraryVersion;
  publish: () => void;
}
export async function transact<T>(
  submit: DrainChannel,
  build: (snapshot: LibrarySnapshot) => Candidate<T> | Promise<Candidate<T>>,
): Promise<TransactionReceipt & { value: T }> {
  const { library } = storage();
  for (let attempt = 0; ; attempt++) {
    const snapshot = await library.readSnapshot(),
      { plan, value } = await build(snapshot);
    let version: LibraryVersion;
    try {
      version = await submit(() => library.commit(plan, snapshot));
    } catch (e) {
      if (attempt < 2 && e instanceof LibraryError && e.code === 'conflict') continue;
      throw e;
    }
    const publish = () => {
      for (const [key, text] of plan.userData ?? []) {
        if (text !== null && parseStoredReadingPosKey(key) === null) emit('storage', key.slice(4), JSON.parse(text));
      }
    };
    return { value, version, publish };
  }
}
export function commitRemoval(
  targets: ReadonlyMap<string, string | undefined>,
  submit: DrainChannel,
  approved?: DeletePlan,
) {
  return transact<RemovalPlan>(submit, (snapshot) => {
    const value = planRemoval(snapshot.books, targets, Date.now(), approved);
    if (!value) throw new LibraryError('conflict');
    const ids = new Set(targets.keys());
    return { value, plan: { ...cleanup(snapshot, ids, value.pages), deleteBooks: [...ids], books: value.changed } };
  });
}
export async function commitPageRemoval(
  submit: DrainChannel,
  ids: readonly string[],
  removed: Map<string, string[]>,
  edit: (id: string, stored?: StoredBook) => StoredBook | undefined,
  refs?: { gone: GoneRef; approved: Affected },
): Promise<TransactionReceipt & { value: RecordBook[] }> {
  return transact(submit, (snapshot) => {
    const records = new Map(snapshot.books.map((b) => [b.id, b])),
      books: StoredBook[] = [],
      changed: RecordBook[] = [],
      pages = new Map<string, string[]>();
    for (const id of ids) {
      const out = edit(id, records.get(id));
      if (!out) continue;
      books.push(out);
      const names = removed.get(id);
      if (names) pages.set(id, names);
    }
    if (refs && books.length)
      for (const raw of snapshot.books) {
        const drop = isNewerSchema(raw) ? undefined : dropRefs(raw, refs.gone, Date.now(), refs.approved);
        if (drop === null) throw new LibraryError('conflict');
        if (!drop) continue;
        pages.set(raw.id, drop.names);
        changed.push(drop.book);
      }
    return { value: changed, plan: { ...cleanup(snapshot, new Set(), pages), books: [...books, ...changed] } };
  });
}
