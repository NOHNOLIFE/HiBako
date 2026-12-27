import type { Book, Page, PageName } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { QueueBookArrange, QueueEdge, QueueEntry, QueueFileArrange, MediaFileRef } from './types.ts';
import { natural, nameOrder, shuffled } from '../core/model.ts';
import { refKey, runsOf, timeOrder } from '../core/playlist.ts';
import type { RunCommand } from '../core/playlist.ts';
import { readSortTimes } from '../core/pagetimes.ts';

const TIMES = ['timeAsc', 'timeDesc'];
export interface ArrangerEnv {
  items(): QueueEntry[];
  source(): string | null;
  edit(op: RunCommand): boolean;
  pageOf(e: QueueEntry): Page | null;
  listed(e: QueueEntry): boolean;
  indexOf(book: Book, name: PageName): number;
  grouped(): boolean;
}
const key = (e: QueueEntry) => refKey({ book: e.book.id, page: e.name });
export function arranger(ctx: Ctx, { items, source, edit, pageOf, listed, indexOf, grouped }: ArrangerEnv) {
  let job = 0;
  function capture(list: readonly MediaFileRef[] = []) {
    const id = ++job,
      target = source(),
      group = grouped(),
      vis = items().filter(listed),
      picked = new Set(list.map((x) => refKey({ book: x.book.id, page: x.page.name })));
    return {
      vis,
      chosen: (e: QueueEntry) => !picked.size || picked.has(key(e)),
      active: () => id === job && source() === target && grouped() === group,
      spec: {
        grouped: group,
        shown: new Set(vis.map(key)),
        picked,
      },
    };
  }
  function move(list: readonly MediaFileRef[], to: QueueEdge | number): boolean {
    const { vis, spec } = capture(list);
    if (typeof to !== 'number') return edit({ ...spec, kind: 'move', edge: to });
    return edit({ ...spec, kind: 'drag', before: vis[to] ? key(vis[to]) : null });
  }
  const byTitle = (a: Book, b: Book): number => natural(ctx.title(a), ctx.title(b));
  async function readFor(kind: string, files: boolean, vis: QueueEntry[], active: () => boolean): Promise<boolean> {
    if (!TIMES.includes(kind)) return true;
    const snapshot = vis.map((e) => ({ ...e, page: pageOf(e) })),
      selected = new Map<Book, Page[]>();
    for (const { book, page } of snapshot) {
      if (!page || ctx.books.get(book.id) !== book) return false;
      let pages = selected.get(book);
      if (!pages) selected.set(book, (pages = []));
      pages.push(page);
    }
    if (files) {
      for (const [book, pages] of selected) {
        const valid = () => active() && ctx.books.get(book.id) === book;
        if (!(await readSortTimes(book, pages, { stat: ctx.resolver.stat, active: valid }, false))) return false;
      }
    } else if (!(await ctx.readFolderTimes([...selected.keys()], active))) return false;
    return active() && snapshot.every((e) => ctx.books.get(e.book.id) === e.book && pageOf(e) === e.page);
  }
  const shelfRank = (vis: readonly QueueEntry[]) => {
    const rank = new Map(ctx.shelves.order([...new Set(vis.map((e) => e.book))]).map((b, i): [Book, number] => [b, i]));
    return (a: Book, b: Book) => rank.get(a)! - rank.get(b)!;
  };
  async function arrangeBooks(kind: QueueBookArrange, picked?: readonly MediaFileRef[]): Promise<boolean> {
    const { vis, active, spec, chosen } = capture(picked);
    if (!(await readFor(kind, false, vis, active)) || !active()) return false;
    let cmp: (a: Book, b: Book) => number = kind === 'nameDesc' ? (a, b) => byTitle(b, a) : byTitle;
    if (TIMES.includes(kind)) cmp = timeOrder((b: Book) => b.folderTime, kind === 'timeDesc', byTitle);
    if (kind === 'shelf') cmp = shelfRank(vis);
    const booksOf = (list: readonly QueueEntry[]) => [...new Set(list.map((e) => e.book))],
      all = booksOf(vis),
      sorted = kind === 'shuffle' ? [...new Set([...shuffled(booksOf(vis.filter(chosen))), ...all])] : all.sort(cmp);
    return edit({ ...spec, kind: 'books', rank: new Map(sorted.map((b, i) => [b.id, i])) });
  }
  const byName = nameOrder<Page>();
  async function arrangeFiles(kind: QueueFileArrange, picked?: readonly MediaFileRef[]): Promise<boolean> {
    const { vis, active, spec, chosen } = capture(picked);
    if (!(await readFor(kind, true, vis, active)) || !active()) return false;
    const live = vis.filter((e) => ctx.books.get(e.book.id) === e.book && listed(e) && pageOf(e));
    const inBook = (a: QueueEntry, b: QueueEntry): number => indexOf(a.book, a.name) - indexOf(b.book, b.name);
    let cmp: (a: QueueEntry, b: QueueEntry) => number = (a, b) => byName(pageOf(a)!, pageOf(b)!);
    if (kind === 'nameDesc') cmp = (a, b) => byName(pageOf(b)!, pageOf(a)!);
    else if (TIMES.includes(kind))
      cmp = timeOrder((e: QueueEntry) => pageOf(e)?.lastModified, kind === 'timeDesc', cmp);
    else if (kind === 'pages') {
      if (spec.grouped) cmp = inBook;
      else {
        const shelf = shelfRank(live);
        cmp = (a, b) => shelf(a.book, b.book) || inBook(a, b);
      }
    }
    const mix = (list: QueueEntry[]) =>
      spec.grouped ? runsOf(list).flatMap(([from, to]) => shuffled(list.slice(from, to))) : shuffled(list);
    const sorted = kind === 'shuffle' ? [...new Set([...mix(live.filter(chosen)), ...live])] : live.sort(cmp);
    const rank = new Map(sorted.map((e, i) => [key(e), i]));
    return edit({ ...spec, kind: 'files', shown: new Set(rank.keys()), rank });
  }
  return { move, arrangeBooks, arrangeFiles };
}
