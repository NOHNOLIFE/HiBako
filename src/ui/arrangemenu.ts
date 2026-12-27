import { extend } from '../core/lang.ts';
import { fmt, t } from '../core/locale.ts';
import { make } from './dom.ts';
import { seg, toggle } from './form.ts';
import { FILE_LINES, sortHead, sortRows } from './sortmenu.ts';
import type { BookArrange, FileArrange } from '../types/lists.ts';

extend({
  deckGroup: ['Group by book', '按书分组', '本ごとにまとめる', '책별로 묶기'],
  deckShelfOrder: ['Shelf order', '书架顺序', '本棚の順序', '책장 순서'],
  deckOrigOrder: ['Original order', '原始顺序', '元の順序', '원래 순서'],
  deckTarget: ['Apply to', '整理对象', '対象', '대상'],
  deckFiles: ['Files', '文件', 'ファイル', '파일'],
  deckBooks: ['Books', '书籍', '本', '책'],
  deckTargetWhy: [
    'Books can be arranged only while grouped by book',
    '按书分组时才能整理书籍',
    '本の並べ替えは、本ごとにまとめている間だけできます',
    '책 정렬은 책별로 묶은 상태에서만 할 수 있습니다',
  ],
});

export interface ArrangeHost<P> {
  picked(): P[];
  info(): { n: number; books: number };
  grouped(): boolean;
  setGrouped(v: boolean): void;
  files(kind: FileArrange, picked: P[]): unknown;
  books(kind: BookArrange, picked: P[]): unknown;
  hide(): void;
}
export interface ArrangeMenu {
  pop: HTMLDivElement;
  sync(): void;
}

export function arrangeMenu<P>(host: ArrangeHost<P>): ArrangeMenu {
  const pop = make('div', 'deck-pop sort-pop'),
    head = sortHead();
  let wantBooks = false;
  const byBook = (): boolean => wantBooks && host.grouped();
  const few = (): string | null => (host.info()[byBook() ? 'books' : 'n'] < 2 ? t('sortFew') : null);
  const run =
    <K extends string>(sort: (kind: K, picked: P[]) => unknown) =>
    (kind: K): void => {
      const picked = host.picked();
      if (kind !== 'shuffle') host.hide();
      void sort(kind, picked);
    };
  const target = seg<boolean>({
      label: () => t('deckTarget'),
      options: [
        { value: false, label: () => t('deckFiles') },
        { value: true, label: () => t('deckBooks') },
      ],
      get: byBook,
      set(v) {
        wantBooks = v;
        sync();
      },
      why: () => (host.grouped() ? null : t('deckTargetWhy')),
    }),
    files = sortRows<FileArrange>(
      [...FILE_LINES, ['deckOrigOrder', 'pages'], ['shuffle', 'shuffle']],
      run(host.files),
      few,
    ),
    books = sortRows<BookArrange>(
      [
        ['byTitle', 'nameAsc', 'nameDesc'],
        ['byFolder', 'timeAsc', 'timeDesc'],
        ['deckShelfOrder', 'shelf'],
        ['shuffle', 'shuffle'],
      ],
      run(host.books),
      few,
    ),
    grouping = toggle({
      label: () => t('deckGroup'),
      get: host.grouped,
      set(v) {
        host.setGrouped(v);
        sync();
      },
    });
  grouping.el.dataset.id = 'group';
  pop.append(head.el, target.el, files.el, books.el, grouping.el);
  function sync(): void {
    const n = host.picked().length;
    head.sync(n ? fmt('deckPicked', { n }) : fmt('ovCount', { n: host.info().n }), !!n);
    files.el.hidden = byBook();
    books.el.hidden = !byBook();
    for (const row of [target, files, books, grouping]) row.sync();
  }
  pop.addEventListener('beforetoggle', (e) => e.newState === 'open' && sync());
  return { pop, sync };
}
