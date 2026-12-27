import type { Book, BookId } from '../types/model.ts';
import { accessChanged } from './sources.ts';
import { isFrozen, storage } from './store.ts';

const KEY = 'mv2:view:lost';
interface Entry {
  expired?: true;
  gone?: string[];
}
type Log = Record<BookId, Entry | undefined>;
type Books = ReadonlyMap<BookId, Book>;
let mine: Log = {};

function read(): Log {
  try {
    return (JSON.parse(storage().kv.get(KEY) ?? 'null') as Log | null) ?? {};
  } catch {
    return {};
  }
}
export function recallLost(books: Books): Book[] {
  mine = read();
  const list = Object.keys(mine).flatMap((id) => books.get(id) ?? []),
    changed = new Set<Book>();
  for (const b of list)
    for (const s of b.sources)
      if (mine[b.id]?.gone?.includes(s.key)) {
        s.missing = true;
        changed.add(b);
      }
  if (changed.size) accessChanged([...changed]);
  return list;
}
export const wasExpired = (): BookId[] => Object.keys(mine).filter((id) => mine[id]?.expired);

export function noteLost(books: Books, expired: ReadonlySet<BookId>): void {
  if (isFrozen()) return;
  const next: Log = {};
  for (const b of books.values()) {
    const gone = b.sources.filter((s) => s.missing).map((s) => s.key),
      ex = expired.has(b.id);
    if (ex || gone.length) next[b.id] = { ...(ex && { expired: true }), ...(gone.length && { gone }) };
  }
  const changed = Object.keys({ ...mine, ...next }).filter(
    (id) => JSON.stringify(mine[id]) !== JSON.stringify(next[id]),
  );
  if (!changed.length) return;
  const all = read();
  for (const id of changed)
    if (next[id]) all[id] = next[id];
    else delete all[id];
  mine = next;
  storage().kv.set(KEY, JSON.stringify(all));
}
