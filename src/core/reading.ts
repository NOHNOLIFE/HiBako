export function planBook<T, R>(
  list: readonly T[],
  cur: T | null | undefined,
  dir: number,
  pick: (book: T) => R | null,
  {
    order,
    wrap = true,
    includeCurrent = false,
  }: {
    order?: (books: T[]) => T[];
    wrap?: boolean;
    includeCurrent?: boolean;
  } = {},
): R | null {
  if (!list.length) return null;
  const d = dir < 0 ? -1 : 1;
  let all = list,
    i = cur == null ? -1 : list.indexOf(cur);
  const present = i >= 0;
  if (!present && cur != null && order) {
    all = order([...list, cur]);
    i = all.indexOf(cur);
  }
  if (i < 0) i = d > 0 ? -1 : all.length;
  for (let k = 0; k < all.length; k++) {
    i += d;
    if (i < 0 || i === all.length) {
      if (!wrap) break;
      i = d > 0 ? 0 : all.length - 1;
    }
    const book = all[i];
    if (book === cur && !(present && includeCurrent)) continue;
    const r = pick(book);
    if (r != null) return r;
  }
  return null;
}
export function stepBook<T>(
  list: readonly T[],
  cur: T | null | undefined,
  d: number,
  order?: (l: T[]) => T[],
): T | null {
  return planBook(list, cur, d, (b) => b, { order });
}
export function successor<T>(
  list: readonly T[],
  book: T,
  order: (l: T[]) => T[] = (l) => l,
  gone: ReadonlySet<T> = new Set([book]),
): T | null {
  const all = list.includes(book) ? list : order([...list, book]),
    i = all.indexOf(book);
  for (let j = i + 1; j < all.length; j++) if (!gone.has(all[j]) && all[j] !== book) return all[j];
  for (let j = i - 1; j >= 0; j--) if (!gone.has(all[j]) && all[j] !== book) return all[j];
  return null;
}
export function stepWhere<T>(
  list: readonly T[],
  cur: T | null | undefined,
  d: number,
  ok: (book: T) => boolean,
  order: (l: T[]) => T[] = (l) => l,
): T | null {
  return planBook(list, cur, d, (b) => (ok(b) ? b : null), { order });
}
