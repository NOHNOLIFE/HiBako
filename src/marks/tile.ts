import type { Book, Bookmark, MediaBookmark, Page, PageKind } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MarkItem } from './types.ts';
import type { MarkTileEl, MarksShared, Settled, TileItemInfo } from './bookmarks.ts';
import { markTarget, resolveMark } from '../core/markcommands.ts';
import { pageNumber } from '../core/pageindex.ts';
import { rawMarks } from '../core/markindex.ts';
import { isMedia, key, markIndex } from './list.ts';
import { fileChip, typeChip } from '../media/art.ts';
import { clock, shownName, stem, pageKind, kindIcon, isDocMark, cellRatio } from '../core/model.ts';
import { listName } from './names.ts';
import { nameOf as barText } from '../core/tilespec.ts';
import { tileRoot, slot, chip, nameBar, setBad, setLoad } from '../ui/tilekit.ts';
import type { RowText } from '../ui/itemrow.ts';
import type { RowView } from '../types/prefs.ts';
import { itemButton, itemRow, rowText } from '../ui/itemrow.ts';

const avOf = (page: Page | null | undefined, bm: Bookmark): PageKind => {
  const kind = page ? pageKind(page) : null;
  if (isMedia(bm)) return kind === 'audio' ? 'audio' : 'video';
  return kind === 'doc' || isDocMark(bm) ? 'doc' : 'image';
};

export interface TileLook {
  row?: RowView | null;
  withBook?: boolean;
  inFile?: boolean;
  sized?: Settled;
}
export function install(ctx: Ctx, S: MarksShared): void {
  const { t, make } = ctx;
  const inside = (book: Book, x: MarkItem): number => rawMarks(book).docMarks(x.bm.page).length,
    count = (book: Book, x: MarkItem): string => ctx.fmt('bmCount', { n: inside(book, x) }),
    countChip = (book: Book, x: MarkItem): HTMLElement =>
      chip('bookmark', inside(book, x), { keep: 'text', hotOnly: true });
  function face(tile: HTMLElement, book: Book, x: MarkItem, profile: 'lite' | 'full' = 'full', sized?: Settled): void {
    const page = x.i >= 0 ? book.pages[x.i] : null,
      media = isMedia(x.bm),
      av: PageKind = avOf(page, x.bm),
      bk = slot(tileRoot(tile, { kind: 'mark', av, profile }), 'bk');
    bk.classList.add('bm-thumb');
    if (av === 'image') setLoad(tile, true);
    S.paint(bk, book, x, (th) => {
      setLoad(tile, false);
      sized?.(th);
    });
    if (media) slot(tile, 'br').append(typeChip(av, (x.bm as MediaBookmark).t));
    else if (isDocMark(x.bm)) slot(tile, 'br').append(countChip(book, x));
    else if (av === 'doc' && page) slot(tile, 'br').append(fileChip(page));
    named(tile, book, x.bm);
  }
  function named(tile: MarkTileEl, book: Book, bm: Bookmark): void {
    const media = isMedia(bm),
      page = book.pages[pageNumber(book, bm.page)],
      spec = barText({
        kind: 'mark',
        av: avOf(page, bm),
        named: !!listName(bm) && (!!bm.named || (media && !!bm.pbfName)),
        name: listName(bm),
        file: (tile._inFile && listName(bm)) || stem(page ? shownName(page) : bm.page),
      });
    nameBar(tile, spec);
  }
  function tile(
    book: Book,
    x: MarkItem,
    { row = null, withBook = false, inFile = false, sized }: TileLook = {},
  ): MarkTileEl {
    const gone = x.i < 0,
      item: MarkTileEl = make('div', 'bm-item' + (gone ? ' gone' : ''));
    const target = markTarget(book, x.bm);
    item._target = target;
    item._inFile = inFile;
    item.dataset.id = target.id;
    item.dataset.book = book.id;
    item._tk = key(book, x.bm);
    if (row) {
      const bk = itemRow(item, row, kindIcon(avOf(x.i >= 0 ? book.pages[x.i] : null, x.bm)));
      if (bk) {
        bk.classList.add('bm-thumb');
        S.paint(bk, book, x);
      }
    } else face(item, book, x, 'lite', sized);
    syncTile(item, book, x, withBook);
    if (gone) setBad(item, true, { label: t('bmGone'), mark: !row });
    if (!isDocMark(x.bm))
      slot(item, 'tr').append(itemButton('bm-ren', 'pencil', t('bmRename'), () => S.editItem(item)));
    slot(item, 'tr').append(itemButton('bm-del t-danger', 'close', t('bmDelete'), () => S.drop(target)));
    return item;
  }
  function textOf(book: Book, x: MarkItem, inFile = false): RowText {
    const { bm, i } = x,
      own = listName(bm),
      file = book.pages[i] ?? { name: bm.page },
      at = isMedia(bm) ? clock(bm.t) : i >= 0 ? ctx.fmt('bmPage', { n: i + 1 }) : t('bmGone');
    if (inFile) return own ? { name: own, sub: at, tag: at } : { name: at };
    if (isDocMark(bm)) return { name: file, sub: count(book, x), tag: count(book, x) };
    if (own && (!isMedia(bm) || bm.named || bm.pbfName)) return { name: own, file, sub: at, tag: at };
    return { name: file, sub: own ? own + ' · ' + at : at, tag: at };
  }
  const labelOf = (book: Book, x: MarkItem, withBook: boolean): string => {
    const label = S.where(book, x);
    return withBook ? ctx.title(book) + ' · ' + label : label;
  };
  function syncTile(item: MarkTileEl, book: Book, x: MarkItem, withBook = false): void {
    const label = labelOf(book, x, withBook),
      name = listName(x.bm);
    const text = JSON.stringify([
      label,
      name,
      x.bm.named,
      isMedia(x.bm) && x.bm.pbfName,
      x.i >= 0 && shownName(book.pages[x.i]),
      isDocMark(x.bm) && count(book, x),
    ]);
    if (item._text === text) return;
    if (item.matches('.li')) rowText(item, textOf(book, x, item._inFile));
    else if (item._text !== undefined) {
      named(item, book, x.bm);
      if (isDocMark(x.bm)) slot(item, 'br').replaceChildren(countChip(book, x));
    }
    item._text = text;
    item.setAttribute('aria-label', label);
    const tip = item.matches('.li')
      ? ''
      : [!isMedia(x.bm) && name, withBook && ctx.title(book)].filter(Boolean).join(' · ');
    if (tip) item.dataset.tip = tip;
    else delete item.dataset.tip;
  }
  const tileSig = (book: Book, x: MarkItem): string => {
    const p = book.pages[x.i];
    return JSON.stringify([x.i, x.bm.page, x.bm.t, x.bm.f, isDocMark(x.bm), avOf(p, x.bm), p?.ref, ctx.lang]);
  };
  function itemOf(el: Element | null | undefined): TileItemInfo | null {
    const item = el?.closest<MarkTileEl>('.bm-item');
    if (!item) return null;
    const target = item._target;
    if (!target) return null;
    const bm = resolveMark(ctx.books, target);
    return { item, book: target.book, bm, id: target.id, gone: item.classList.contains('gone') };
  }
  const shape = (): number => Math.min(4 / 3, Math.max(3 / 4, cellRatio(ctx.current?.pages ?? [])));
  function shown(book: Book): readonly MarkItem[] {
    const { items } = markIndex(book),
      hide = ctx.fold.hides(book);
    return hide ? items.filter((x) => x.i < 0 || !hide(x.i)) : items;
  }
  Object.assign(S, {
    tile,
    tileSig,
    syncTile,
    face,
    itemOf,
    shape,
    shown,
  } satisfies Partial<MarksShared>);
}
