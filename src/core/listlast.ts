import type { BookId, PageName } from '../types/model.ts';
import type { SessionStore } from '../types/storage.ts';
import { storage } from './store.ts';

interface Last {
  book: BookId;
  page: PageName;
}
const KEY = 'mv2:view:listLast',
  MAX = 200;

const read = (store: Pick<SessionStore, 'get'>): Record<string, Last | undefined> => {
  try {
    return (JSON.parse(store.get(KEY) ?? 'null') as Record<string, Last> | null) ?? {};
  } catch {
    return {};
  }
};
export function lastIn(list: string): Last | null {
  const { session, kv } = storage();
  return read(session)[list] ?? read(kv)[list] ?? null;
}
export function keepLast(list: string, book: BookId, page: PageName = ''): void {
  const { session, kv } = storage(),
    was = read(session)[list];
  if (was?.book === book && was.page === page) return;
  for (const store of [session, kv]) {
    const all = read(store);
    delete all[list];
    try {
      store.set(KEY, JSON.stringify(Object.fromEntries([...Object.entries(all), [list, { book, page }]].slice(-MAX))));
    } catch {}
  }
}
export function carryLast(from: string | null | undefined, to: string | null): void {
  const last = from && to && from !== to && lastIn(from);
  if (last) keepLast(to, last.book, last.page);
}
