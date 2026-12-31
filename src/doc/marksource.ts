import type { Ctx } from '../types/ctx.ts';
import type { Book, DocBookmark, Page } from '../types/model.ts';
import type { ListGroup, ListSource } from '../types/panes.ts';
import type { RowView } from '../types/prefs.ts';
import type { DocMarks } from './marks.ts';
import type { DocView } from './types.ts';
import type { DocItem } from '../types/doc.ts';
import { markTarget } from '../core/markcommands.ts';
import { docMarks, docNear, markAt, markSlack } from '../core/docreader.ts';
import { shownName } from '../core/model.ts';
import { pageNumber } from '../core/pageindex.ts';
import { refKey } from '../core/playlist.ts';
import { fmt, t } from '../core/locale.ts';
import { make } from '../ui/dom.ts';
import { fileLead } from '../reader/filequeue.ts';
import { itemButton, itemRow, rowText } from '../ui/itemrow.ts';
import { slot } from '../ui/tilekit.ts';
import { markPlace } from './marks.ts';

interface DocGroup extends ListGroup<DocBookmark> {
  book: Book;
  page: Page;
}
export type MarkSource = ListSource<DocBookmark, DocGroup>;
type CardEl = HTMLElement & { _pic?: AbortController };

export function markSources(ctx: Ctx, view: DocView, marker: DocMarks): { one: MarkSource; all: MarkSource } {
  const isNow = (book: Book, page: Page): boolean => book === view.book && page.name === view.page?.name;
  const group = ({ book, page }: { book: Book; page: Page }, named: boolean): DocGroup => {
    const marks = docMarks(book, page.name);
    return {
      key: refKey({ book: book.id, page: page.name }),
      book,
      page,
      n: marks.length,
      items: () => marks,
      now: isNow(book, page),
      ...(named && { name: () => page }),
    };
  };
  const own = (): DocGroup[] => {
      const { book, page } = view;
      return book && page ? [group({ book, page }, false)].filter((g) => g.n) : [];
    },
    list = (): DocGroup[] => {
      const { book, page } = view,
        docs = ctx.doc.list,
        extra = book && page && docs.index(book, page) < 0 ? [{ book, page }] : [];
      return [...extra, ...docs.items()].map((it) => group(it, true)).filter((g) => g.n);
    };
  const tally = (groups: readonly DocGroup[]): number => groups.reduce((n, g) => n + g.n, 0);
  const place = (bm: DocBookmark, { book, page }: DocGroup): string =>
    markPlace(page, isNow(book, page) ? view.handle : null, bm.at);
  function build(bm: DocBookmark, g: DocGroup, row: RowView | null): HTMLElement {
    const el: CardEl = make('div', 'dr-mark');
    if (row === 'text') itemRow(el, row, 'bookmark');
    else {
      el.classList.add('xc');
      if (row) el.classList.add('li');
      const pages = !bm.name && isNow(g.book, g.page) ? view.handle?.pages : null;
      if (pages) {
        const pic = make('span', 'xc-pic');
        el._pic = new AbortController();
        void pages
          .thumb(Math.min(pages.count - 1, Math.floor(bm.at)), 192, el._pic.signal)
          .then((img) => pic.append(img))
          .catch(() => {});
        el.append(pic);
      }
      el.append(make('span', 'li-name'), make('small', 'li-sub'));
    }
    el.dataset.id = bm.id;
    const target = markTarget(g.book, bm);
    slot(el, 'tr').append(
      itemButton('dr-edit', 'pencil', t('bmRename'), () => marker.rename(target, el)),
      itemButton('dr-drop t-danger', 'close', t('bmDelete'), () => marker.remove(target)),
    );
    return el;
  }
  const base = {
    look: 'lookTextL',
    card: { min: 200, h: { normal: 104, roomy: 128 } },
    key: (bm) => bm.id,
    sig: (bm, g) => JSON.stringify([!bm.name && isNow(g.book, g.page) && !!view.handle, ctx.lang]),
    build,
    sync(el, bm, g) {
      const at = place(bm, g),
        name = bm.name || at || t('bookmarks'),
        sub = bm.name ? at : '';
      rowText(el, { name, sub, tag: sub });
      el.setAttribute('aria-label', name);
    },
    drop: (el: CardEl) => el._pic?.abort(),
    text: (bm, { page }) => bm.name + ' ' + shownName(page),
    kind: () => 'doc',
    open: (bm, { book }) => marker.open(markTarget(book, bm)),
    openNew: (bm, { book, page }, target) =>
      target.closest('.t-tr')
        ? null
        : {
            kind: 'window',
            run: () => ctx.openWindow({ book: book.id, doc: { page: page.name, at: markAt(page, bm.at) } }),
          },
    pos: (n, m) => fmt('bmN', { n, m }),
    find: 'ovFindMarks',
    here() {
      const { book, page, handle } = view;
      if (!book || !page || !handle) return null;
      const marks = docMarks(book, page.name),
        bm = marks[docNear(marks, view.row() + markSlack(handle.format))];
      return bm ? { group: refKey({ book: book.id, page: page.name }), key: bm.id } : null;
    },
  } satisfies Partial<MarkSource>;
  return {
    one: {
      ...base,
      id: 'one',
      icon: 'doc',
      label: () => t('smFile'),
      short: () => t('smNow'),
      count: () => tally(own()),
      groups: own,
      empty: () => ({ text: t('bmNone') }),
      title: () => view.page ?? t('bookmarks'),
    },
    all: {
      ...base,
      id: 'all',
      icon: 'list-search',
      label: () => t('drDocs'),
      short: () => t('smList'),
      count: () => tally(list()),
      groups: list,
      empty: () => ({ text: t('smListEmpty') }),
      title: () => t('bookmarks'),
      lead: fileLead<DocItem, DocGroup>(ctx, {
        icon: 'doc',
        open: ({ book, page }) => view.open(book, pageNumber(book, page.name)),
        items: () => ctx.doc.list.items(),
        grouped: () => ctx.get('docGrouped'),
        move: (list, to) => ctx.doc.list.move(list, to),
      }),
    },
  };
}
