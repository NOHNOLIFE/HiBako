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
const spot = (m: Bookmark): number =>
  Number.isFinite(m?.t) ? (m.t as number) : (('x' in m ? m.x : undefined) ?? (m?.f as number) ?? 0.5);

export function line(items: readonly ListItem[]): Entry[] {
  const out: Entry[] = [];
  for (const x of items) if (x.i >= 0) out.push({ id: x.bm.id, i: x.i, v: spot(x.bm) });
  return out.sort((p, q) => p.i - q.i || p.v - q.v);
}

export const before = (e: Entry, here: Here): boolean => e.i < here.i || (e.i === here.i && e.v <= here.v);

export function recent<B>(
  books: readonly B[] | (() => readonly B[]),
  cur: B,
  entries: (book: B) => readonly Entry[],
  here: Here,
): { book: B; id: string } | null {
  const line = entries(cur);
  let lo = 0,
    hi = line.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (before(line[mid], here)) lo = mid + 1;
    else hi = mid;
  }
  if (lo) return { book: cur, id: line[lo - 1].id };
  const order = typeof books === 'function' ? books() : books;
  for (let k = order.indexOf(cur) - 1; k >= 0; k--) {
    const last = entries(order[k]).at(-1);
    if (last) return { book: order[k], id: last.id };
  }
  return null;
}
