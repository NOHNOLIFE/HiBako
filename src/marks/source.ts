import type { Book, Page } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MarkItem } from './types.ts';
import type { MarksShared, ThumbView } from './bookmarks.ts';
import { markIndex, isMedia, key } from './list.ts';
import { markTarget, resolveMark } from '../core/markcommands.ts';
import { markCount, pageKind, shownName, isDocMark } from '../core/model.ts';
import { sideShell } from '../ui/listside.ts';
import { playing } from './playing.ts';
import type { ListGroup, ListSource } from '../types/panes.ts';

export interface MarkGroup extends ListGroup<MarkItem> {
  book: Book;
  inFile?: boolean;
}

export function install(ctx: Ctx, S: MarksShared): void {
  const { t, fmt, main } = ctx;
  const shelfBooks = (): Book[] => ctx.readingList(),
    own = (): Book[] => (ctx.current ? [ctx.current] : []);
  function groupsOf(books: readonly Book[], named: boolean): MarkGroup[] {
    return books
      .map((book) => {
        const items = ctx.fold.hides(book) ? S.shown(book) : null;
        return {
          key: book.id,
          book,
          n: items ? items.length : markCount(book),
          items: () => items ?? markIndex(book).items,
          now: book === ctx.current,
          ...(named && { name: () => ctx.title(book), virt: ctx.virtual.is(book) }),
        };
      })
      .filter((g) => g.n);
  }
  const tally = (books: readonly Book[]): number => groupsOf(books, false).reduce((n, g) => n + g.n, 0);
  const emptyKey = (only = false): string => {
    if ((only ? own() : shelfBooks()).some((b) => b.bookmarks?.length && ctx.fold.hides(b))) return 'bmAllHidden';
    return only ? 'bmNone' : ctx.filtering() ? 'smFiltered' : 'smEmpty';
  };

  const ratios = new Map<string, number>(),
    pageOf = (book: Book, x: MarkItem) => (x.i >= 0 ? book.pages[x.i] : null),
    kindOf = (book: Book, x: MarkItem) => pageKind(pageOf(book, x) ?? { name: x.bm.page }),
    fileOf = (book: Book, x: MarkItem) => (['audio', 'doc'].includes(kindOf(book, x)) ? pageOf(book, x) : null);
  const told = new Set<string>();
  function measure(id: string, th: ThumbView | null | undefined, resized: () => void): void {
    told.add(id);
    if (th) {
      if (ratios.get(id) === th.h / th.w) return;
      if (ratios.size > 50000) ratios.clear();
      ratios.set(id, th.h / th.w);
    }
    resized();
  }
  function ratio(x: MarkItem, { book }: MarkGroup): number | undefined {
    const own = fileOf(book, x) ? undefined : ratios.get(key(book, x.bm)),
      page = pageOf(book, x);
    return own ?? (page ? ctx.pic.ratio(book, page) : undefined);
  }

  const asked = new Set<string>();
  async function presize(list: readonly { item: MarkItem; g: MarkGroup }[]): Promise<boolean> {
    const files: { book: Book; page: Page }[] = [],
      shots: string[] = [];
    for (const { item, g } of list) {
      const page = fileOf(g.book, item),
        id = key(g.book, item.bm);
      if (page) files.push({ book: g.book, page });
      else if (!ratios.has(id) && !asked.has(id)) shots.push(id);
    }
    const found = await Promise.all(
      shots.map(async (id) => {
        asked.add(id);
        const th = await ctx.getThumb(id).catch(() => null);
        if (th) ratios.set(id, th.h / th.w);
        return !!th;
      }),
    );
    return (await ctx.pic.measure(files)).length > 0 || found.includes(true);
  }

  const withBook = (g: MarkGroup): boolean => !!g.name && !g.inFile;
  const base = {
    look: 'lookReaderL',
    key: (x) => x.bm.id,
    sig: (x, g) => S.tileSig(g.book, x),
    build(x, g, row, resized) {
      const id = key(g.book, x.bm);
      return S.tile(g.book, x, {
        row,
        withBook: withBook(g),
        inFile: g.inFile && !(g.name && !row),
        sized: (th) => measure(id, th, resized),
      });
    },
    sync: (el, x, g) => S.syncTile(el, g.book, x, withBook(g)),
    drop: S.release,
    ratio,
    measure: presize,
    pending(x, { book }) {
      const page = fileOf(book, x),
        id = key(book, x.bm);
      return page ? ctx.pic.pending(book, page) : x.i >= 0 && !ratios.has(id) && !told.has(id);
    },
    text: (x, { book }) => {
      const page = pageOf(book, x);
      return [ctx.title(book), book.title, page && shownName(page), !isDocMark(x.bm) && S.name(book, x.bm)]
        .filter(Boolean)
        .join(' ');
    },
    kind: (x, g) => kindOf(g.book, x),
    open(x, { book }) {
      if (x.i >= 0) S.goTo(book, x);
    },
    openNew: (x, { book }, target) => (target.closest('.t-tr') ? null : S.openNew(markTarget(book, x.bm))),
    detail(x, { book }) {
      const page = pageOf(book, x);
      return page && pageKind(page) !== 'image' ? { book, page, mark: { id: x.bm.id } } : null;
    },
    pos: (n, m) => fmt('bmN', { n, m }),
    find: 'ovFindMarks',
    caption: (x, { book }) => S.name(book, x.bm),
  } satisfies Partial<ListSource<MarkItem, MarkGroup>>;
  const refOf = (order?: () => Book[]) => {
    const r = S.nearest(order);
    return r && { group: r.book.id, key: r.id };
  };
  const first = () => {
    const book = ctx.current,
      x = book && S.shown(book)[0];
    return x ? { group: book.id, key: x.bm.id } : null;
  };
  function open(book: Book): void {
    if (ctx.route.current() !== ctx.route.base()) ctx.route.back();
    ctx.openBook(book);
  }
  const one: ListSource<MarkItem, MarkGroup> = {
      ...base,
      id: 'one',
      icon: 'book-open',
      label: () => t('smBook'),
      count: () => tally(own()),
      groups: () => groupsOf(own(), false),
      here: () => refOf(),
      start: () => refOf() ?? first(),
      empty: () => ({ text: t(emptyKey(true)) }),
      title: () => (ctx.current ? ctx.title(ctx.current) : t('shelfmarks')),
    },
    all: ListSource<MarkItem, MarkGroup> = {
      ...base,
      id: 'all',
      icon: 'library',
      label: () => t(ctx.filtering() ? 'smResults' : 'smShelf'),
      count: () => tally(shelfBooks()),
      groups: () => groupsOf(shelfBooks(), true),
      here: () => refOf(shelfBooks),
      start: () => refOf(shelfBooks) ?? first(),
      empty() {
        const why = emptyKey();
        return {
          text: t(why),
          ...(why === 'smFiltered' && { action: { label: t('clearFilters'), run: () => ctx.clearFilters() } }),
        };
      },
      title: () => t('shelfmarks'),
      lead: {
        menu: ({ book }) => [
          [
            { id: 'open', icon: 'book-open', label: t('groupOpen'), run: () => open(book) },
            { id: 'window', icon: 'clone', label: t('groupWindow'), run: () => ctx.openWindow({ book: book.id }) },
          ],
          [
            { id: 'top', icon: 'to-top', label: t('bulkTop'), run: () => ctx.shelves.front([book]) },
            { id: 'bottom', icon: 'to-end', label: t('bulkBottom'), run: () => ctx.shelves.back([book]) },
          ],
        ],
        why: () => (ctx.filtering() ? t('dragFiltered') : ''),
        drop: ({ book }, before) =>
          void ctx.shelves.commit(ctx.shelves.captureTarget(), {
            kind: 'drag',
            ids: [book.id],
            shown: shelfBooks().map((b) => b.id),
            before: before?.book.id ?? null,
          }),
      },
    };
  ctx.lists.add('reader', 'left', {
    look: 'lookReaderL',
    sources: () => [one, all] as ListSource[],
    label: () => t('bookmarks'),
    home: () => main,
  });
  playing(ctx, S, base);

  ctx.prefs.add('shelfmarks', false);
  ctx.prefs.add('shelfmarksWidth', 260);
  sideShell(ctx, 'left', {
    id: 'shelfmarks',
    full: 'marks',
    widthPref: 'shelfmarksWidth',
    gesturePref: 'gestureLeft',
    widthLabel: 'smWidth',
    openLabel: 'smOvOpen',
  });
  const redraw = (): void => ctx.lists.changed('left');
  ctx.on('books', redraw);
  ctx.on('fold', redraw);
  ctx.shelf.addEventListener('close', redraw);

  let timer: ReturnType<typeof setTimeout> | 0 = 0;
  function moved(): void {
    timer ||= setTimeout(() => {
      timer = 0;
      ctx.lists.changed('left', 'here');
    }, 200);
  }
  main.addEventListener('scroll', moved, { passive: true });
  ctx.on('media', (why) => {
    if (why === 'time' || why === 'track') moved();
  });
  S.openNew = (ref) => {
    if (!resolveMark(ctx.books, ref)) return null;
    return {
      kind: 'window',
      run: () => {
        const bm = resolveMark(ctx.books, ref);
        if (bm)
          ctx.openWindow({
            book: ref.bookId,
            page: isMedia(bm)
              ? { name: bm.page, t: bm.t }
              : { name: bm.page, f: bm.f ?? 0.5, x: 'x' in bm ? bm.x : undefined },
            shelve: !ctx.shelves.has(ref.bookId),
          });
      },
    };
  };
  Object.assign(S, { one, shelfBooks, emptyKey } satisfies Partial<MarksShared>);
}
