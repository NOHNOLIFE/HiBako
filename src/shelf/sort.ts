import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import type { ShelfState } from './state.ts';
import { natural } from '../core/model.ts';
import { readSortTimes, folderReady } from '../core/pagetimes.ts';
import { requireSaved } from '../core/books.ts';
import { extend } from '../core/lang.ts';
import { $ as byId, say, setLabel } from '../ui/dom.ts';
import { moreTip } from '../ui/form.ts';
import { sortHead, sortRows } from '../ui/sortmenu.ts';
import { anchorPop } from '../ui/placepop.ts';
import { byRank, arrange, lift, sink, sorter } from './order.ts';
import type { ShelfSortKind } from './order.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId(id) as T;

extend({
  shelfConflict: [
    'The shelf changed. Action not completed. Please try again.',
    '书架已变更，操作未完成，请重试。',
    '本棚が変更されたため、操作を完了できませんでした。もう一度お試しください。',
    '책장이 변경되어 작업을 완료하지 못했습니다. 다시 시도하세요.',
  ],
  arrangeHint: [
    'Sorts once. The order then stays as it is; books you add or move go first.',
    '只整理这一次，之后顺序保持不变；新添加、移动的书排在最前。',
    '一度だけ並べ替えます。その後の順序は変わらず、追加・移動した本は先頭に入ります。',
    '한 번만 정렬합니다. 이후 순서는 그대로이며, 추가하거나 옮긴 책은 맨 앞에 놓입니다.',
  ],
  arranged: ['{n} books arranged', '已整理 {n} 本书的顺序', '{n} 冊を並べ替えました', '{n}권의 순서를 정리했습니다'],
  arrangeTimes: [
    'Reading folder times {i} / {n}…',
    '正在读取文件夹时间 {i} / {n}…',
    'フォルダー日時を読み込み中 {i} / {n}…',
    '폴더 시간 읽는 중 {i} / {n}…',
  ],
  toppedN: ['{n} moved to the top', '已置顶 {n} 本', '{n} 冊を先頭へ移動', '{n}권을 맨 위로 이동'],
  bottomedN: ['{n} moved to the bottom', '已置底 {n} 本', '{n} 冊を末尾へ移動', '{n}권을 맨 아래로 이동'],
  movedShelfN: ['{n} moved to the shelf', '已上架 {n} 本', '{n} 冊を本棚へ移動', '{n}권을 책장으로 이동'],
  archivedN: ['{n} archived', '已归档 {n} 本', '{n} 冊をアーカイブしました', '{n}권을 보관했습니다'],
  unarchivedN: [
    '{n} unarchived',
    '已取消归档 {n} 本',
    '{n} 冊のアーカイブを解除しました',
    '{n}권의 보관을 해제했습니다',
  ],
  offShelfN: [
    '{n} removed from the shelf',
    '已下架 {n} 本',
    '{n} 冊を本棚から外しました',
    '{n}권을 책장에서 내렸습니다',
  ],
  byAdded: ['Date added', '添加时间', '追加日時', '추가일'],
});
export function install(ctx: Ctx, S: ShelfState): void {
  const { books, t, fmt } = ctx;
  const byName = (a: Book, b: Book) => natural(ctx.title(a), ctx.title(b));
  const inOrder = (list: Book[]) => list.sort(byRank(byName));
  ctx.orderBooks = inOrder;
  const setRanks = (pairs: Array<[Book, number]>): Book[] =>
    pairs.map(([b, r]) => {
      b.rank = r;
      return b;
    });
  const saveAll = async (list: Book[], keys: string[] = ['rank']) => requireSaved(await ctx.persistFields(list, keys));
  S.lift = (list: Book[]) => setRanks(lift(inOrder([...list]), books.values()));
  S.arrangeAs = (list: Book[]) => setRanks(arrange(list));
  S.saveAll = saveAll;
  const move = async (kind: 'front' | 'back' | 'drop', list: Book[]) =>
    (await ctx.shelves.commit(ctx.shelves.captureTarget(), { kind, ids: list.map((b) => b.id) })) === 'saved';
  S.toTop = async (list: Book[]) => {
    if (S.view === 'shelf') {
      if (!(await move('front', list))) return;
    } else {
      await saveAll(S.lift(list));
      S.changed();
    }
    say(fmt('toppedN', { n: list.length }));
  };
  S.toBottom = async (list: Book[]) => {
    if (S.view === 'shelf') {
      if (!(await move('back', list))) return;
    } else {
      await saveAll(setRanks(sink(inOrder([...list]), books.values())));
      S.changed();
    }
    say(fmt('bottomedN', { n: list.length }));
  };
  S.reorder = async (list: Book[]) => {
    if (S.view !== 'library') return;
    await saveAll(S.arrangeAs(list));
    S.changed('sort');
  };
  S.shelve = async (list: Book[]) => {
    if (!(await move('front', list))) return;
    say(fmt('movedShelfN', { n: list.length }));
  };
  S.archive = async (list: Book[], on: boolean) => {
    await ctx.shelves.archive(list, on);
    say(fmt(on ? 'archivedN' : 'unarchivedN', { n: list.length }));
  };
  S.unshelve = async (list: Book[]) => {
    if (!(await move('drop', list))) return;
    say(fmt('offShelfN', { n: list.length }));
  };
  async function readTimes(list: readonly Book[], active: () => boolean): Promise<boolean> {
    const todo = list.filter((b) => !ctx.expired(b) && !folderReady(b));
    let i = 0;
    for (const b of todo) {
      const valid = () => active() && books.get(b.id) === b;
      if (!valid()) return false;
      if (folderReady(b)) continue;
      say(fmt('arrangeTimes', { i: ++i, n: todo.length }), 120000);
      if (!(await readSortTimes(b, b.pages, { stat: ctx.resolver.stat, active: valid }, true))) return false;
    }
    return active();
  }
  ctx.readFolderTimes = readTimes;
  const target = (): Book[] => (S.picking() ? S.pickedBooks() : [...S.shown]);
  let job = 0;
  async function arrangeBy(kind: ShelfSortKind): Promise<void> {
    const id = ++job,
      view = S.view,
      scope = S.scope,
      shelf = ctx.shelves.captureTarget(),
      picked = target(),
      active = () => id === job && S.view === view && S.scope === scope && ctx.shelves.matches(shelf);
    if (picked.length < 2) return;
    if (kind.startsWith('folder') && !(await readTimes(picked, active))) return;
    const now = target();
    if (!active() || now.length !== picked.length || picked.some((b, i) => now[i] !== b || books.get(b.id) !== b))
      return;
    const list = picked.map((b) => books.get(b.id)).filter((b): b is Book => !!b),
      sorted = [...list].sort(sorter(kind, byName));
    if (view === 'shelf') {
      if ((await ctx.shelves.commit(shelf, { kind: 'arrange', ids: sorted.map((b) => b.id) })) !== 'saved') return;
    } else {
      await saveAll(S.arrangeAs(sorted));
      S.changed('sort');
    }
    say(fmt('arranged', { n: list.length }));
  }
  const sortBtn = $('sortBtn'),
    sortPop = $('sortPop'),
    head = sortHead(),
    more = moreTip(),
    rows = sortRows<ShelfSortKind>(
      [
        ['byAdded', 'addedOld', 'addedNew'],
        ['byFolder', 'folderOld', 'folderNew'],
        ['byTitle', 'nameAsc', 'nameDesc'],
      ],
      ctx.safe((kind: ShelfSortKind) => {
        sortPop.hidePopover();
        return arrangeBy(kind);
      }),
      () => (target().length < 2 ? t('sortFew') : null),
    );
  head.el.append(more);
  sortPop.append(head.el, rows.el);
  sortPop.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') return;
    const picking = S.picking();
    head.sync(fmt(picking ? 'bulkPicked' : 'bulkAll', { n: target().length }), picking);
    setLabel(more, t('arrangeHint'));
    rows.sync();
  });
  S.inOrder = inOrder;
  S.drawSortBtn = () => setLabel(sortBtn, t('shelfSort'));
  anchorPop(sortBtn, sortPop);
}
