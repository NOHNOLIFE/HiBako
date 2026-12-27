import type { BookId, PageName } from '../types/model.ts';
export function parsed(value: string | null | undefined): unknown {
  try {
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

export interface ReferenceDelta {
  removedBooks?: ReadonlySet<BookId>;
  pageMaps?: ReadonlyMap<BookId, ReadonlyMap<PageName, PageName | null>>;
}
export const REFERENCE_LOG = 'mv2:listChanges';
type Entry = { removed: string[]; pages: [string, [string, string | null][]][] };
interface Log {
  revision: number;
  entries: Entry[];
}
export function logOf(raw: string | null | undefined): Log {
  const v = parsed(raw) as Partial<Log> | null;
  return v && typeof v.revision === 'number' && Number.isSafeInteger(v.revision) && Array.isArray(v.entries)
    ? { revision: v.revision, entries: v.entries }
    : { revision: 0, entries: [] };
}
export function recordDelta(log: Log, delta: ReferenceDelta): string {
  const entry: Entry = { removed: [...(delta.removedBooks ?? [])], pages: [] };
  for (const [id, map] of delta.pageMaps ?? []) entry.pages.push([id, [...map]]);
  return JSON.stringify({ revision: log.revision + 1, entries: [...log.entries.slice(-15), entry] });
}
export function since(log: Log, revision: number): ReferenceDelta[] | null {
  const n = log.revision - revision;
  if (!n) return [];
  if (n < 0 || n > log.entries.length) return null;
  try {
    return log.entries.slice(-n).map((e) => ({
      removedBooks: new Set(e.removed),
      pageMaps: new Map(e.pages.map(([id, pages]) => [id, new Map(pages)])),
    }));
  } catch {
    return null;
  }
}
export const mapFor = (d: ReferenceDelta) => (id: BookId) => (d.removedBooks?.has(id) ? null : d.pageMaps?.get(id));
