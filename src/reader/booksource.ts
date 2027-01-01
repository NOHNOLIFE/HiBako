import type { Ctx } from '../types/ctx.ts';
import type { Book, PageName } from '../types/model.ts';
import type { BulkItem, ListGroup, ListSource } from '../types/panes.ts';
import { pageKind, pageList, shownName } from '../core/model.ts';
import { sourceOf } from '../core/sources.ts';
import { fullOf, isVirtual, lostNames, movesPages } from '../core/virtual.ts';
import { extend } from '../core/lang.ts';
import { main, say } from '../ui/dom.ts';
import { itemButton } from '../ui/itemrow.ts';
import { slot } from '../ui/tilekit.ts';
import { baseName, fileTiles } from './fileitem.ts';
import { sortKey } from './sort.ts';

extend({
  pickCount: ['Selected pages: {n}', '已选 {n} 页', '選択したページ {n}', '선택한 페이지 {n}'],
  pickAdd: ['Add to collection', '添加到收藏夹', 'コレクションに追加', '컬렉션에 추가'],
  pickStart: ['To start', '移到开头', '先頭へ', '맨 앞으로'],
  pickEnd: ['To end', '移到末尾', '末尾へ', '맨 뒤로'],
  pickRemove: ['Remove ({n})', '移除 {n}', '取り除く {n}', '제거 {n}'],
  pickRemoveKey: ['Remove', '移除', '取り除く', '제거'],
  pickConfirm: [
    'Remove these {n} pages from this collection? The original files are not deleted and the original books are not affected. Bookmarks on these pages are deleted too.',
    '从这个收藏夹里移除这 {n} 页？不会删除原文件，也不影响原书；这些页上的书签会一并删除。',
    'このコレクションからこの {n} ページを取り除きますか？ 元のファイルは削除されず、元の本にも影響しません。これらのページのしおりも削除されます。',
    '이 컬렉션에서 이 {n}페이지를 제거할까요? 원본 파일은 삭제되지 않고 원본 책에도 영향이 없습니다. 이 페이지의 책갈피도 함께 삭제됩니다.',
  ],
  pickLost: ['{n} pages unavailable', '{n} 页不可用', '{n} ページ利用不可', '{n}페이지 사용 불가'],
  pickLostRemove: ['Remove unavailable ({n})', '移除失效页 {n}', '無効なページを外す {n}', '무효 페이지 제거 {n}'],
  pickLostConfirm: [
    'Remove the {n} unavailable pages from this collection? Their original book or file cannot be found right now. The original files are not deleted; bookmarks on these pages are deleted too.',
    '从这个收藏夹里移除 {n} 个不可用的页？它们的原书或原文件暂时找不到。不会删除原文件；这些页上的书签会一并删除。',
    'このコレクションから利用できない {n} ページを取り除きますか？ 元の本またはファイルが今は見つかりません。元のファイルは削除されません。これらのページのしおりも削除されます。',
    '이 컬렉션에서 사용할 수 없는 {n}페이지를 제거할까요? 원본 책이나 파일을 지금은 찾을 수 없습니다. 원본 파일은 삭제되지 않으며, 이 페이지의 책갈피도 함께 삭제됩니다.',
  ],
});

interface BookGroup extends ListGroup<number> {
  book: Book;
}

export function bookPages(ctx: Ctx): ListSource<number, BookGroup> {
  const { t, fmt } = ctx,
    tiles = fileTiles(ctx),
    file = (i: number, { book }: BookGroup) => ({ book, page: book.pages[i] }),
    virt = (): boolean => isVirtual(ctx.current);
  function shown(book: Book | null): number[] {
    const hide = ctx.fold.hides(book),
      out: number[] = [];
    for (let i = 0; i < (book?.pages.length ?? 0); i++) if (!hide?.(i)) out.push(i);
    return out;
  }
  async function add(chosen: number[], exit: () => void): Promise<void> {
    const book = ctx.current;
    if (book && (await ctx.addTo.open(chosen.map((i) => ({ book, page: book.pages[i] }))))) exit();
  }
  async function remove(book: Book, list: PageName[], text: string, ok: string): Promise<boolean> {
    const n = list.length;
    const yes = await ctx.confirm(fmt(text, { n }), { ok: fmt(ok, { n }), danger: true });
    if (yes) ctx.virtual.remove(book, list);
    return yes;
  }
  function origin(i: number, book: Book): void {
    const page = book.pages[i],
      o = ctx.virtual.originOf(book, page);
    if (!o) return say(ctx.marks.originLook(book, page).why);
    ctx.fold.guard(o.book, pageList(o.book).indexOf(o.page), () => {
      ctx.route.go('reader');
      if (ctx.current === book) ctx.marks.showOrigin(book, page);
    });
  }
  return {
    id: 'one',
    icon: 'overview',
    label: () => t('pvThumbs'),
    short: () => t('pvShort'),
    look: 'lookReaderR',
    count: () => shown(ctx.current).length,
    groups() {
      const book = ctx.current,
        items = shown(book);
      return book && items.length ? [{ key: book.id, book, n: items.length, items: () => items }] : [];
    },
    key: (i, { book }) => book.pages[i].name,
    sig: (i, g) => pageKind(file(i, g).page) + ctx.lang,
    build(i, g, row) {
      const it = file(i, g),
        el = tiles.build(it, row);
      if (isVirtual(g.book))
        slot(el, 'tr').append(
          itemButton('fi-origin', 'book-origin', ctx.marks.originLook(g.book, it.page).label, () =>
            origin(+el.dataset.n! - 1, g.book),
          ),
        );
      return el;
    },
    sync(el, i, g) {
      el.dataset.n = String(i + 1);
      const n = String(i + 1);
      tiles.sync(el, file(i, g), { i, n: i + 1, sub: n, tag: n });
    },
    load: (el, i, g, away, resized) => tiles.load(el, file(i, g), away, resized),
    drop: tiles.drop,
    ratio: (i, g) => tiles.ratio(file(i, g)),
    pending: (i, g) => tiles.pending(file(i, g)),
    measure: (list) => tiles.measure(list.map(({ item, g }) => file(item, g))),
    text(i, g) {
      const { page } = file(i, g),
        s = sourceOf(g.book, page);
      return [shownName(page), s?.key ? (s.title ?? '') : '', s?.key ? (s.path ?? '') : ''].join(' ');
    },
    kind: (i, g) => pageKind(file(i, g).page),
    detail: (i, g) => tiles.detail(file(i, g)),
    caption: (i, g) => baseName(file(i, g).page),
    here() {
      const book = ctx.current,
        page = book?.pages[ctx.view.focused()];
      return book && page ? { group: book.id, key: page.name } : null;
    },
    open(i, { book }) {
      if (ctx.route.current() !== 'reader') ctx.route.go('reader');
      if (ctx.current === book) ctx.view.fromPreview(i);
    },
    openNew(i, g, target) {
      const { book, page } = file(i, g),
        av = ['video', 'audio'].includes(pageKind(page));
      if (target.closest('.fi-origin')) {
        const o = ctx.virtual.originOf(book, page);
        if (!o) return null;
        const at = av ? { t: ctx.player.position(book, page)?.t ?? 0 } : { f: 0.5 };
        return {
          kind: 'window',
          run: () => ctx.openWindow({ book: o.book.id, page: { name: o.page.name, ...at }, shelve: true }),
        };
      }
      if (av) return { kind: 'deck', run: () => ctx.deck.open({ book, page }) };
      return { kind: 'window', run: () => ctx.openWindow({ book: book.id, page: { name: page.name, f: 0.5 } }) };
    },
    empty: () => ({ text: t('hidAll') }),
    title: () => (ctx.current ? ctx.title(ctx.current) : t('pvThumbs')),
    virt,
    note() {
      const n = virt() ? ctx.virtual.lost(ctx.current) : 0;
      return n ? fmt('pickLost', { n }) : '';
    },
    pos: (n, m) => fmt('ovPos', { n, m }),
    find: 'ovFindPages',
    sort: sortKey,
    edit: {
      picked: 'pickCount',
      scope: () => ctx.current?.id,
      sorts: virt,
      menu(chosen, exit) {
        const book = ctx.current,
          n = chosen.length;
        if (!book) return [];
        const names = chosen.map((i) => book.pages[i].name),
          lost = virt() ? lostNames(book) : [];
        const acts: BulkItem[] = [],
          end: BulkItem[] = [];
        if (n) acts.push({ id: 'add', icon: 'folder-heart', label: t('pickAdd'), run: () => add(chosen, exit) });
        if (n === 1 && virt())
          acts.push({
            id: 'origin',
            icon: 'book-origin',
            label: ctx.marks.originLook(book, book.pages[chosen[0]]).label,
            run: () => origin(chosen[0], book),
          });
        if (n && virt()) {
          acts.push(
            { id: 'top', icon: 'to-top', label: t('pickStart'), run: () => ctx.virtual.move(book, names, 'start') },
            { id: 'bottom', icon: 'to-end', label: t('pickEnd'), run: () => ctx.virtual.move(book, names, 'end') },
          );
          end.push({
            id: 'remove',
            icon: 'trash',
            label: t('pickRemoveKey'),
            cls: 'danger',
            run: async () => (await remove(book, names, 'pickConfirm', 'pickRemove')) && exit(),
          });
        }
        if (lost.length)
          end.push({
            id: 'lost',
            icon: 'trash',
            label: fmt('pickLostRemove', { n: lost.length }),
            cls: 'danger',
            run: () => remove(book, lost, 'pickLostConfirm', 'pickLostRemove'),
          });
        return [acts, end];
      },
      drop(chosen, at) {
        const book = ctx.current;
        if (!isVirtual(book)) return;
        const list = shown(book),
          names = chosen.map((i) => book.pages[i].name),
          to = at < list.length ? list[at] : (list.at(-1) ?? -1) + 1;
        if (movesPages(fullOf(book), book.pages, names, to)) ctx.virtual.move(book, names, to);
      },
    },
  };
}

export function install(ctx: Ctx): void {
  const pages = bookPages(ctx),
    redraw = (): void => ctx.lists.changed('right');
  ctx.lists.add('reader', 'right', {
    look: 'lookReaderR',
    sources: () => [pages] as ListSource[],
    label: () => ctx.t('pvShort'),
    home: () => main,
    can: () => !!ctx.current?.pages.length,
  });
  ctx.view.hooks.follow = () => ctx.lists.changed('right', 'here');
  ctx.on('select', () => {
    redraw();
    ctx.lists.changed('right', 'show');
  });
  for (const key of ['books', 'fold', 'range'] as const) ctx.on(key, redraw);
  ctx.on('marks', (book) => book === ctx.current && redraw());
  ctx.on('synced', (book, keys) => {
    if (book === ctx.current && (keys.includes('bookmarks') || keys.includes('pages'))) redraw();
  });
}
