import type { BookBase, Bookmark, DocBookmark, MediaBookmark, PageName } from '../types/model.ts';
import type { MarkItem, PageMarkSummary } from '../types/marks.ts';
import { isDocMark, pageKind } from './model.ts';
import { pageNumbers } from './pageindex.ts';
import { line } from './recent.ts';
import type { Entry } from './recent.ts';

export type MarkSource = Pick<BookBase, 'pages' | 'bookmarks'>;
type RawSource = Pick<BookBase, 'bookmarks'>;
const spot = (m: Bookmark): number => (m.t ?? ('x' in m ? m.x : null) ?? m.f ?? m.at)!;
const compare = (a: Bookmark, b: Bookmark): number => spot(a) - spot(b) || a.created - b.created;
interface MarkGroups {
  readonly byId: ReadonlyMap<string, Bookmark>;
  readonly byPage: ReadonlyMap<PageName, readonly Bookmark[]>;
  docMarks(page: PageName): readonly DocBookmark[];
  mediaMarks(page: PageName): readonly MediaBookmark[];
}

function sortedGroup<T extends Bookmark>(keep: (m: Bookmark) => m is T) {
  const cache = new WeakMap<readonly Bookmark[], readonly T[]>(),
    empty: readonly T[] = [];
  return (group?: readonly Bookmark[]): readonly T[] => {
    if (!group) return empty;
    let list = cache.get(group);
    if (!list) cache.set(group, (list = group.filter(keep).sort(compare)));
    return list;
  };
}
const docs = sortedGroup(isDocMark),
  media = sortedGroup((m): m is MediaBookmark => m.t != null);
interface Groups extends MarkGroups {
  byPage: Map<PageName, Bookmark[]>;
}
function group(bookmarks: readonly Bookmark[], prior?: Groups): Groups {
  const byId = new Map<string, Bookmark>(),
    byPage = new Map<PageName, Bookmark[]>();
  for (const bm of bookmarks) {
    byId.set(bm.id, bm);
    let page = byPage.get(bm.page);
    if (!page) byPage.set(bm.page, (page = []));
    page.push(bm);
  }
  if (prior)
    for (const [name, page] of byPage) {
      const prev = prior.byPage.get(name);
      if (prev && prev.length === page.length && page.every((m, i) => m === prev[i])) byPage.set(name, prev);
    }
  return { byId, byPage, docMarks: (page) => docs(byPage.get(page)), mediaMarks: (page) => media(byPage.get(page)) };
}
const raw = new WeakMap<RawSource, { source: Bookmark[]; n: number; groups: Groups }>();
export function rawMarks(book: RawSource): MarkGroups {
  const source = book.bookmarks;
  let slot = raw.get(book);
  if (!slot || slot.source !== source || slot.n !== source.length)
    raw.set(book, (slot = { source, n: source.length, groups: group(source, slot?.groups) }));
  return slot.groups;
}
export function invalidateMarks(book: RawSource): void {
  raw.delete(book);
}

export function list(book: MarkSource): MarkItem[] {
  const at = pageNumbers(book);
  return book.bookmarks
    .map((bm) => ({ bm, i: at.get(bm.page) ?? -1 }))
    .sort((a, b) => Number(a.i < 0) - Number(b.i < 0) || a.i - b.i || compare(a.bm, b.bm));
}

function summarize(book: MarkSource, items: readonly MarkItem[]): ReadonlyMap<number, PageMarkSummary> {
  const out = new Map<number, { n: number }>();
  for (const { i } of items) {
    if (i < 0) continue;
    let m = out.get(i);
    if (!m) out.set(i, (m = { n: 0 }));
    m.n++;
  }
  return out;
}

export interface MarkOrder {
  ids?: string[];
  positions?: Map<string, number>;
  summary?: ReadonlyMap<number, PageMarkSummary>;
  line?: Entry[];
}
export function project(book: MarkSource, groups: MarkGroups, order: MarkOrder) {
  const { byId, byPage } = groups,
    pages = pageNumbers(book);
  let items: readonly MarkItem[] | undefined;
  function entries(): readonly MarkItem[] {
    if (items) return items;
    if (order.ids)
      return (items = order.ids.map((id) => {
        const bm = byId.get(id)!;
        return { bm, i: pages.get(bm.page) ?? -1 };
      }));
    const chosen = new Map<PageName, Bookmark>();
    const all = list(book);
    for (const [page, group] of byPage) {
      const i = pages.get(page);
      if ((i == null || pageKind(book.pages[i]) !== 'doc') && !group.some(isDocMark)) continue;
      const first = group.reduce((a, b) => {
        if (isDocMark(a) !== isDocMark(b)) return isDocMark(a) ? b : a;
        return compare(a, b) <= 0 ? a : b;
      });
      chosen.set(page, first);
    }
    items = chosen.size ? all.filter(({ bm }) => !chosen.has(bm.page) || chosen.get(bm.page) === bm) : all;
    order.ids = items.map((x) => x.bm.id);
    return items;
  }
  function position(id: string): number {
    order.positions ??= new Map(entries().map((x, i) => [x.bm.id, i]));
    return order.positions.get(id) ?? -1;
  }
  return {
    ...groups,
    position,
    entry: (id: string): MarkItem | undefined => entries()[position(id)],
    get items() {
      return entries();
    },
    get summary() {
      return (order.summary ??= summarize(book, entries()));
    },
    get line(): readonly Entry[] {
      return (order.line ??= line(entries()));
    },
  };
}
export type MarkIndex = ReturnType<typeof project>;
