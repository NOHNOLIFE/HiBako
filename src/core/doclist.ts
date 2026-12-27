import type { Book, BookId, Page, PlaylistRun, TempPlaylist } from '../types/model.ts';
import type { DocExt, DocItem } from '../types/doc.ts';
import { extOf, pageKind, shownName, stem } from './model.ts';
import { pageNumber, pageNumbers } from './pageindex.ts';
import { rawMarks } from './markindex.ts';
import { refKey, runsCount, sameRuns } from './playlist.ts';
import { TEMP_MAX, pruneTempList } from './tempstore.ts';

export function pruneDocTemps(list: readonly TempPlaylist[], max = TEMP_MAX): TempPlaylist[] {
  const [head, ...rest] = list;
  if (!head) return [];
  const old = rest.filter((x) => x.id !== head.id);
  return [head, ...pruneTempList(old, (x) => !runsCount(x.runs), undefined, max - 1)];
}
export function editTemp(list: readonly TempPlaylist[], runs: PlaylistRun[], now: number, id: string): TempPlaylist[] {
  const [head, ...rest] = list;
  return pruneDocTemps([{ id: head?.id ?? id, runs, updatedAt: now }, ...rest]);
}
export function replaceTemp(
  list: readonly TempPlaylist[],
  runs: PlaylistRun[],
  now: number,
  id: string,
): TempPlaylist[] {
  const same = list.find((x) => sameRuns(x.runs, runs));
  if (same) return openTemp(list, same.id);
  const keep = list.filter((x) => runsCount(x.runs));
  return pruneDocTemps([{ id, runs, updatedAt: now }, ...keep]);
}
export function openTemp(list: readonly TempPlaylist[], id: string): TempPlaylist[] {
  const hit = list.find((x) => x.id === id);
  if (!hit || hit === list[0]) return [...list];
  return pruneDocTemps([hit, ...list.filter((x) => x !== hit && runsCount(x.runs))]);
}

export const DOC_EXTS: readonly DocExt[] = ['pdf', 'txt', 'md'];
export interface DocFilter {
  types?: readonly DocExt[];
  marked?: boolean;
  query?: string;
}
export const docExtsOf = (v: unknown): DocExt[] => (Array.isArray(v) ? DOC_EXTS.filter((k) => v.includes(k)) : []);
export const toggleExt = (types: unknown, kind: DocExt): DocExt[] =>
  docExtsOf(docExtsOf(types).includes(kind) ? docExtsOf(types).filter((k) => k !== kind) : [...docExtsOf(types), kind]);
const terms = (query: string | undefined): string[] => (query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
export const docFiltering = ({ types = [], marked = false, query }: DocFilter): boolean =>
  types.length > 0 || marked || terms(query).length > 0;
export function compileDocFilter({ types = [], marked = false, query }: DocFilter) {
  const words = terms(query);
  return (name: string, hasMark: boolean): boolean => {
    if (types.length && !types.includes(extOf(name) as DocExt)) return false;
    if (marked && !hasMark) return false;
    if (!words.length) return true;
    const text = name.toLowerCase();
    return words.every((w) => text.includes(w));
  };
}

export function resolveDocument(book: Book, name: string): DocItem | null {
  const i = pageNumber(book, name),
    page = book.pages[i];
  if (!page || pageKind(page) !== 'doc') return null;
  const full = shownName(page);
  return {
    book,
    page,
    i,
    key: refKey({ book: book.id, page: name }),
    full,
    name: stem(full.slice(full.lastIndexOf('/') + 1)),
  };
}

type Lookup = (id: BookId) => Book | undefined;

export function documentRows(runs: readonly PlaylistRun[], lookup: Lookup) {
  const items: DocItem[] = [],
    positions = new Map<string, number>(),
    sources = new Map<BookId, { book?: Book; pages?: ReturnType<typeof pageNumbers>; rows: DocItem[] }>();
  for (const run of runs) {
    let source = sources.get(run.book);
    if (!source) {
      const book = lookup(run.book);
      sources.set(run.book, (source = { book, pages: book && pageNumbers(book), rows: [] }));
    }
    if (!source.book) continue;
    for (const name of run.pages) {
      const item = resolveDocument(source.book, name);
      if (!item) continue;
      positions.set(item.key, items.length);
      items.push(item);
      source.rows.push(item);
    }
  }
  const index = (book: Book, page: Page) => positions.get(refKey({ book: book.id, page: page.name })) ?? -1;
  function stale(id?: BookId) {
    const keys = id === undefined ? sources.keys() : [id];
    for (const key of keys) {
      const source = sources.get(key);
      if (!source) continue;
      const book = lookup(key);
      if (
        book !== source.book ||
        (book &&
          (pageNumbers(book) !== source.pages ||
            source.rows.some((x) => book.pages[x.i] !== x.page || shownName(x.page) !== x.full)))
      )
        return true;
    }
    return false;
  }
  function select(filter: DocFilter) {
    const accepts = compileDocFilter(filter),
      matched: DocItem[] = [],
      before: number[] = [];
    const membership = new Map<Book, ReadonlyMap<string, unknown>>();
    if (filter.marked) for (const { book } of sources.values()) if (book) membership.set(book, rawMarks(book).byPage);
    for (const item of items) {
      before.push(matched.length);
      if (accepts(item.full, membership.get(item.book)?.has(item.page.name) ?? false)) {
        matched.push(item);
      }
    }
    before.push(matched.length);
    function passes(item: DocItem) {
      const i = positions.get(item.key);
      return i !== undefined && before[i + 1] > before[i];
    }
    function changed(book: Book) {
      const prev = membership.get(book);
      if (!prev) return false;
      const next = rawMarks(book).byPage;
      if (prev === next) return false;
      membership.set(book, next);
      return sources.get(book.id)!.rows.some(({ page }) => prev.has(page.name) !== next.has(page.name));
    }
    let last: { book: Book; page: Page; pair: { prev: DocItem | null; next: DocItem | null } } | undefined;
    function neighbors(book: Book, page: Page) {
      if (last?.book === book && last.page === page) return last.pair;
      let k = index(book, page);
      const included = k >= 0;
      if (!included) {
        const i = pageNumber(book, page.name),
          after = sources.get(book.id)?.rows.find((x) => x.i > i);
        k = after ? positions.get(after.key)! : items.length;
      }
      const pair = { prev: matched[before[k] - 1] ?? null, next: matched[before[k + Number(included)]] ?? null };
      last = { book, page, pair };
      return pair;
    }
    return { passes, first: matched[0], neighbors, changed };
  }
  return { items, index, select, stale, hasBook: (id: BookId) => sources.has(id) };
}
