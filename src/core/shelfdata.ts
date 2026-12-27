import type { BookId, NamedShelf, TempSearch, TempShelf } from '../types/model.ts';
import type { ShelfCommand } from './types.ts';
import { normalizeFilter, hasFilter } from './searchcriteria.ts';
import { dropPicked } from './selection.ts';
import type { LibScope } from '../types/prefs.ts';
import { TEMP_MAX, pruneTempList } from './tempHistory.ts';

export { TEMP_MAX };
const isRec = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
export const idsOf = (v: unknown): BookId[] => [
  ...new Set((Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && !!x)),
];
const time = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export const cleanTemps = (v: unknown): TempShelf[] =>
  (Array.isArray(v) ? v : [])
    .filter((p): p is Record<string, unknown> => isRec(p) && typeof p.id === 'string' && !!p.id)
    .map((p) => ({ id: p.id as string, ids: idsOf(p.ids), updatedAt: time(p.updatedAt) }));
export const cleanNamed = (v: unknown): NamedShelf[] =>
  (Array.isArray(v) ? v : [])
    .filter(
      (p): p is Record<string, unknown> =>
        isRec(p) && typeof p.id === 'string' && !!p.id && typeof p.name === 'string' && !!p.name.trim(),
    )
    .map((p) => ({
      id: p.id as string,
      name: (p.name as string).trim().slice(0, 60),
      ids: idsOf(p.ids),
      ...(Number.isFinite(p.updatedAt) && { updatedAt: p.updatedAt as number }),
    }));
export const pruneTemps = (
  list: readonly TempShelf[],
  busy: ReadonlySet<string> = new Set(),
  max = TEMP_MAX,
): TempShelf[] => pruneTempList(list, (s) => !s.ids.length, busy, max);

export const cleanTempSearches = (v: unknown): TempSearch[] =>
  (Array.isArray(v) ? v : [])
    .filter((p): p is Record<string, unknown> => isRec(p) && typeof p.id === 'string' && !!p.id && isRec(p.f))
    .map((p) => ({ id: p.id as string, f: normalizeFilter(p.f), updatedAt: time(p.updatedAt) }))
    .filter((s) => hasFilter(s.f));
export const pruneTempSearches = (
  list: readonly TempSearch[],
  busy: ReadonlySet<string> = new Set(),
  max = TEMP_MAX,
): TempSearch[] => pruneTempList(list, (s) => !hasFilter(s.f), busy, max);

export function sample<T>(list: readonly T[], n: number, random: () => number = Math.random): T[] {
  const pool = [...list],
    size = Math.min(n, pool.length);
  for (let i = 0; i < size; i++) {
    const k = i + Math.floor(random() * (pool.length - i));
    [pool[i], pool[k]] = [pool[k], pool[i]];
  }
  return pool.slice(0, size);
}
export function toFront(ids: readonly BookId[], add: readonly BookId[]): BookId[] {
  const first = [...new Set(add)],
    moving = new Set(first);
  return [...first, ...ids.filter((id) => !moving.has(id))];
}
export function toBack(ids: readonly BookId[], add: readonly BookId[]): BookId[] {
  const last = [...new Set(add)],
    moving = new Set(last);
  return [...ids.filter((id) => !moving.has(id)), ...last];
}
export const without = (ids: readonly BookId[], gone: ReadonlySet<BookId>): BookId[] =>
  ids.filter((id) => !gone.has(id));
export function reorder(ids: readonly BookId[], list: readonly BookId[]): BookId[] {
  const on = new Set(ids),
    want = [...new Set(list)].filter((id) => on.has(id)),
    moving = new Set(want);
  let k = 0;
  return ids.map((id) => (moving.has(id) ? want[k++] : id));
}
export function editShelf(ids: BookId[], op: ShelfCommand): BookId[] {
  switch (op.kind) {
    case 'clear':
      return [];
    case 'front':
      return toFront(ids, op.ids);
    case 'back':
      return toBack(ids, op.ids);
    case 'drop':
      return without(ids, new Set(op.ids));
    case 'arrange':
      return reorder(ids, op.ids);
    case 'ensure': {
      const on = new Set(ids);
      return toFront(
        ids,
        op.ids.filter((id) => !on.has(id)),
      );
    }
    case 'drag': {
      const shown = new Set(op.shown),
        participants = ids.filter((id) => shown.has(id));
      const at = op.before === null ? participants.length : participants.indexOf(op.before);
      if (at < 0) return ids;
      return reorder(ids, dropPicked(participants, new Set(op.ids), at));
    }
  }
}

export const sameIds = (a: readonly BookId[], b: readonly BookId[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i]);

const SCOPES: readonly LibScope[] = ['library', 'archive', 'all'];
export const scopeOf = (v: unknown): LibScope => (SCOPES.includes(v as LibScope) ? (v as LibScope) : 'library');
export const inScope = (book: { archived?: true }, scope: LibScope): boolean =>
  scope === 'all' || (scope === 'archive') === !!book.archived;
