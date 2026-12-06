import type { Bookmark } from '../types/model.ts';
export interface Entry {
  id: string;
  i: number;
  v: number;
}
export interface ListItem {
  bm: Bookmark;
  i: number;
}
export interface Here {
  i: number;
  v: number;
}
const spot = (m: Bookmark): number => (Number.isFinite(m?.t) ? (m.t as number) : (m?.f as number));

export function line(items: ListItem[]): Entry[] {
  const out: Entry[] = [];
  for (const x of items) if (x.i >= 0) out.push({ id: x.bm.id, i: x.i, v: spot(x.bm) });
  return out.sort((p, q) => p.i - q.i || p.v - q.v);
}

export const before = (e: Entry, here: Here): boolean => e.i < here.i || (e.i === here.i && e.v <= here.v);

export function recent<B>(
  books: B[],
  cur: B,
  entries: (book: B) => Entry[],
  here: Here,
): { book: B; id: string } | null {
  const own = entries(cur).findLast((e) => before(e, here));
  if (own) return { book: cur, id: own.id };
  for (let k = books.indexOf(cur) - 1; k >= 0; k--) {
    const last = entries(books[k]).at(-1);
    if (last) return { book: books[k], id: last.id };
  }
  return null;
}
