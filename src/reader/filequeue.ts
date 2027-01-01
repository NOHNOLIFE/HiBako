import type { Ctx } from '../types/ctx.ts';
import type { Book, PlaylistRun } from '../types/model.ts';
import type { ActionAt, GroupLead, ListGroup, ListRef, ListSource } from '../types/panes.ts';
import type { ListEdge, ListSwitchApi } from '../types/lists.ts';
import type { FileItem } from './fileitem.ts';
import { pageKind } from '../core/model.ts';
import { pageNumber } from '../core/pageindex.ts';
import { dragKind, dropIndex, favoriteRuns, refKey, runsCount, runsOf } from '../core/playlist.ts';
import { extend } from '../core/lang.ts';
import { fmt, t } from '../core/locale.ts';
import { added, addPage } from '../ui/addpage.ts';
import { copy } from '../ui/dom.ts';
import { itemButton } from '../ui/itemrow.ts';
import { slot } from '../ui/tilekit.ts';
import { baseName, fileTiles } from './fileitem.ts';

extend({
  deckPicked: ['Selected files: {n}', '已选 {n} 个文件', '選択したファイル {n}', '선택한 파일 {n}'],
  deckDragMixed: [
    'While grouped by book, drag files of one book, or whole books only',
    '按书分组时，只能拖同一本书里的文件，或选中整本书后移动',
    '本ごとにまとめている間は、同じ本のファイルか本全体だけを移動できます',
    '책별로 묶은 상태에서는 한 책 안의 파일이나 책 전체만 옮길 수 있습니다',
  ],
  deckRemove: ['Remove from the list', '从列表移除', 'リストから外す', '목록에서 제거'],
  addList: ['Add to a list', '添加到列表', 'リストに追加', '목록에 추가'],
  addListNew: ['New list', '新建列表', '新しいリスト', '새 목록'],
  deckCopyNames: ['Copy file names', '复制文件名', 'ファイル名をコピー', '파일 이름 복사'],
});
export interface FileRun<T> extends ListGroup<T> {
  book?: Book;
}
export interface FileQueueOptions<T extends FileItem> {
  items(): readonly T[];
  grouped(): boolean;
  scope(): unknown;
  passes(it: T): boolean;
  current(it: T): boolean;
  tag?(it: T): string;
  mark?(el: HTMLElement, it: T): void;
  actions: readonly { id: string; icon: string; label: string; run(it: T): unknown }[];
  move(list: T[], to: ListEdge | number): unknown;
  remove(list: T[]): unknown;
  lists(): ListSwitchApi;
  icon: string;
}
const keyOf = ({ book, page }: FileItem): string => refKey({ book: book.id, page: page.name });

export function fileQueue<T extends FileItem>(ctx: Ctx, o: FileQueueOptions<T>) {
  const tiles = fileTiles(ctx);
  async function addVirtual(chosen: T[], exit: () => void): Promise<void> {
    if (await ctx.addTo.open(chosen.map(({ book, page }) => ({ book, page })))) exit();
  }
  function addToList(chosen: T[], at: ActionAt): void {
    const api = o.lists(),
      now = api.current()?.id ?? null,
      n = chosen.length,
      more = favoriteRuns(chosen.map(({ book, page }) => ({ book: book.id, page: page.name }))),
      row = (id: string | null, label: string, runs: readonly PlaylistRun[]) => ({
        id: id ?? 'temp',
        icon: o.icon,
        label,
        n: runsCount(runs),
        run: () => added(label, api.add(id, more), n),
      });
    addPage(at, {
      title: t('addList') + ' · ' + fmt('deckPicked', { n }),
      fresh: t('addListNew'),
      to: [
        ...(now ? [row(null, t('deckTemp'), api.temp())] : []),
        ...api.list().flatMap((f) => (f.id === now ? [] : [row(f.id, f.name, f.runs)])),
      ],
      create: (name) => added(api.save(name, more, true).name, n),
    });
  }
  function groups(): FileRun<T>[] {
    const items = o.items();
    if (!o.grouped()) return items.length ? [{ key: 'all', n: items.length, items: () => items }] : [];
    const seen = new Map<Book, number>(),
      runs = runsOf(items);
    return runs.map(([a, b]) => {
      const { book } = items[a],
        nth = (seen.get(book) ?? 0) + 1,
        list = items.slice(a, b);
      seen.set(book, nth);
      return {
        key: book.id + '#' + nth,
        book,
        n: b - a,
        items: () => list,
        ...(runs.length > 1 && { name: () => ctx.title(book), virt: ctx.virtual.is(book) }),
        now: list.some(o.current),
      };
    });
  }
  function among(chosen: readonly T[]): [readonly T[], Set<T>] {
    const keys = new Set(chosen.map(keyOf)),
      items = o.items();
    return [items, new Set(items.filter((x) => keys.has(keyOf(x))))];
  }
  return {
    groups,
    key: keyOf,
    count: () => o.items().length,
    build(it, _g, row) {
      const el = tiles.build(it, row);
      slot(el, 'tr').append(
        ...o.actions.map((a) => {
          const b = itemButton('fi-' + a.id, a.icon, t(a.label), () => a.run(it));
          b.dataset.id = a.id;
          return b;
        }),
      );
      return el;
    },
    sync(el, it) {
      const tag = o.tag?.(it);
      tiles.sync(el, it, {
        i: pageNumber(it.book, it.page.name),
        sub: [tag, o.grouped() ? '' : ctx.title(it.book)].filter(Boolean).join(' · '),
        tag,
      });
      el.classList.toggle('filtered', !o.passes(it));
      o.mark?.(el, it);
    },
    sig: () => ctx.lang,
    load: (el, it, _g, away, resized) => tiles.load(el, it, away, resized),
    drop: tiles.drop,
    ratio: (it) => tiles.ratio(it),
    pending: (it) => tiles.pending(it),
    measure: (list) => tiles.measure(list.map(({ item }) => item)),
    text: ({ book, page }) => baseName(page) + ' ' + ctx.title(book),
    kind: ({ page }) => pageKind(page),
    detail: tiles.detail,
    caption: ({ page }) => baseName(page),
    here(): ListRef | null {
      for (const g of groups()) {
        const it = g.items().find(o.current);
        if (it) return { group: g.key, key: keyOf(it) };
      }
      return null;
    },
    pos: (n, m) => n + ' / ' + m,
    find: 'ovFindPages',
    edit: {
      picked: 'deckPicked',
      scope: o.scope,
      skip: (it) => !o.passes(it),
      sorts: () => true,
      why: (chosen) => (dragKind(...among(chosen), o.grouped()) === 'mixed' ? t('deckDragMixed') : ''),
      aim: (chosen, at) => dropIndex(...among(chosen), at, o.grouped()),
      drop: (chosen, at) => void o.move(chosen, at),
      menu(chosen, exit) {
        if (!chosen.length) return [];
        return [
          [
            { id: 'add', icon: 'folder-heart', label: t('pickAdd'), run: () => addVirtual(chosen, exit) },
            { id: 'list', icon: o.icon, label: t('addList'), run: (at) => addToList(chosen, at), stay: true },
            {
              id: 'copy',
              icon: 'copy',
              label: t('deckCopyNames'),
              run: () => copy(chosen.map((it) => baseName(it.page)).join('\n')),
            },
            ...(chosen.length === 1 ? o.actions : [])
              .filter((a) => a.id !== 'remove')
              .map((a) => ({ id: a.id, icon: a.icon, label: t(a.label), run: () => void a.run(chosen[0]) })),
          ],
          [
            { id: 'top', icon: 'to-top', label: t('bulkTop'), run: () => o.move(chosen, 'top') },
            { id: 'bottom', icon: 'to-end', label: t('bulkBottom'), run: () => o.move(chosen, 'bottom') },
          ],
          [{ id: 'remove', icon: 'close', label: t('pickRemoveKey'), run: () => (o.remove(chosen), exit()) }],
        ];
      },
    },
  } satisfies Partial<ListSource<T, FileRun<T>>>;
}
export function fileLead<T extends FileItem, G extends FileItem & ListGroup<unknown>>(
  ctx: Ctx,
  o: {
    icon: string;
    open(g: G): void;
    items(): readonly T[];
    grouped(): boolean;
    move(list: T[], to: ListEdge | number): unknown;
  },
): GroupLead<G> {
  const index = (g: G | null): number => (g ? o.items().findIndex((x) => keyOf(x) === keyOf(g)) : o.items().length);
  const own = (g: G): T[] => o.items().slice(index(g), index(g) + 1);
  function open(g: G): void {
    if (ctx.route.current() !== ctx.route.base()) ctx.route.back();
    o.open(g);
  }
  return {
    menu: (g) => [
      [{ id: 'open', icon: o.icon, label: t('groupOpen'), run: () => open(g) }],
      index(g) < 0
        ? []
        : [
            { id: 'top', icon: 'to-top', label: t('bulkTop'), run: () => o.move(own(g), 'top') },
            { id: 'bottom', icon: 'to-end', label: t('bulkBottom'), run: () => o.move(own(g), 'bottom') },
          ],
    ],
    fits(g, before) {
      const items = o.items(),
        [from, to] = [index(g), index(before)];
      return from >= 0 && to >= 0 && dropIndex(items, new Set([items[from]]), to, o.grouped()) === to;
    },
    drop: (g, before) => void o.move(own(g), index(before)),
  };
}
export const queueInfo = (items: readonly FileItem[]): { n: number; books: number } => ({
  n: items.length,
  books: new Set(items.map((x) => x.book)).size,
});
