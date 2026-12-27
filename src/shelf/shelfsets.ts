import { setLabel } from '../ui/dom.ts';
import type { Ctx } from '../types/ctx.ts';
import type { BookId, NamedShelf } from '../types/model.ts';
import type { TempShelfInfo } from '../core/types.ts';
import type { ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import { $ as byId, say } from '../ui/dom.ts';
import { onNewWindow } from '../ui/newwin.ts';
import { presetMenu, tempHistory } from '../ui/presetmenu.ts';
import type { PresetMenuHandle } from '../ui/presetmenu.ts';
import { tabMenu } from './tabmenu.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId(id) as T;

extend({
  setTempNow: ['Shelf: temporary shelf', '书架：临时书架', '本棚：一時的な本棚', '책장: 임시 책장'],
  setNow: ['Shelf: {s}', '书架：{s}', '本棚：{s}', '책장: {s}'],
  setSave: ['Save as shelf', '另存为书架', '本棚として保存', '책장으로 저장'],
  setEmpty: [
    'No named shelves yet. Use + on the temporary shelf to save it as a new shelf.',
    '还没有命名书架。点「临时书架」一行的 + 把它另存为新书架。',
    '名前付きの本棚はまだありません。「一時的な本棚」の行の + で新しい本棚として保存できます。',
    '아직 이름 붙인 책장이 없습니다. 「임시 책장」 줄의 + 로 새 책장으로 저장하세요.',
  ],
  setUpdate: ['Update', '更新', '更新', '업데이트'],
  setBooks: ['{n} books', '{n} 本', '{n} 冊', '{n}권'],
  setDefault: ['Shelf {n}', '书架 {n}', '本棚 {n}', '책장 {n}'],
  setApplied: ['Switched to shelf: {s}', '已切换到书架：{s}', '本棚を切り替えました：{s}', '책장을 전환했습니다: {s}'],
  setClear: ['Clear shelf', '清空书架', '本棚を空にする', '책장 비우기'],
  setTemp: ['Temporary shelf', '临时书架', '一時的な本棚', '임시 책장'],
  setHere: ['this window', '本窗口', 'このウィンドウ', '이 창'],
  setBusy: ['in use in another window', '其他窗口在用', '別のウィンドウで使用中', '다른 창에서 사용 중'],
  setNoBook: ['(empty)', '（空）', '（空）', '(비어 있음)'],
  setCopy: ['Copy to a new temporary shelf', '复制到临时书架', '一時的な本棚にコピー', '임시 책장으로 복사'],
  setRemove: ['Delete shelf', '删除书架', '本棚を削除', '책장 삭제'],
  setName: ['Shelf name', '书架名称', '本棚の名前', '책장 이름'],
  setSaved: ['Shelf saved', '已保存书架', '本棚を保存しました', '책장을 저장했습니다'],
  setCopied: [
    'Copied to a new temporary shelf',
    '已复制到临时书架',
    '一時的な本棚にコピーしました',
    '임시 책장으로 복사했습니다',
  ],
  setForked: [
    'That shelf is in use in another window, so a copy of it was opened',
    '那份书架正在其他窗口使用，已复制一份打开',
    'その本棚は別のウィンドウで使用中のため、コピーを開きました',
    '그 책장은 다른 창에서 사용 중이라 복사본을 열었습니다',
  ],
  setCleared: [
    'Shelf cleared. The previous one stays in the recent temporary shelves.',
    '已清空书架，原来那份留在最近的临时书架里',
    '本棚を空にしました。前の本棚は最近の一時的な本棚に残っています',
    '책장을 비웠습니다. 이전 책장은 최근 임시 책장에 남아 있습니다',
  ],
  confirmClearNamed: [
    'Clear the named shelf “{s}”? It is cleared in every window that uses it and cannot be brought back. No book is deleted.',
    '清空命名书架「{s}」？所有使用它的窗口会一起清空，且无法找回；不会删除任何书。',
    '名前付きの本棚「{s}」を空にしますか？ 使用中のすべてのウィンドウで空になり、元に戻せません。本は削除されません。',
    '이름 붙인 책장 「{s}」을(를) 비울까요? 사용 중인 모든 창에서 함께 비워지며 되돌릴 수 없습니다. 책은 삭제되지 않습니다.',
  ],
  confirmRemoveNamed: [
    'Delete the named shelf “{s}”? Windows using it go back to their temporary shelf. No book is deleted.',
    '删除命名书架「{s}」？正在使用它的窗口会回到临时书架；不会删除任何书。',
    '名前付きの本棚「{s}」を削除しますか？ 使用中のウィンドウは一時的な本棚に戻ります。本は削除されません。',
    '이름 붙인 책장 「{s}」을(를) 삭제할까요? 사용 중인 창은 임시 책장으로 돌아갑니다. 책은 삭제되지 않습니다.',
  ],
  setGone: [
    'The named shelf “{s}” was deleted in another window. Back to the temporary shelf.',
    '命名书架「{s}」已在其他窗口删除，已回到临时书架',
    '名前付きの本棚「{s}」は別のウィンドウで削除されたため、一時的な本棚に戻りました',
    '이름 붙인 책장 「{s}」이(가) 다른 창에서 삭제되어 임시 책장으로 돌아왔습니다',
  ],
});
export function install(ctx: Ctx, S: ShelfState): void {
  const { books, t, fmt, iconButton } = ctx,
    shelves = ctx.shelves,
    pop = $('setPop');
  const live = (ids: readonly BookId[]): BookId[] => ids.filter((id) => books.has(id));
  const size = (ids: readonly BookId[]): string => fmt('setBooks', { n: live(ids).length });
  const firstTitle = (ids: readonly BookId[]): string => {
    const id = live(ids)[0],
      b = id ? books.get(id) : undefined;
    return b ? ctx.title(b) : t('setNoBook');
  };
  const done = (text?: string): void => {
    pop.hidePopover();
    if (text) say(text);
  };
  const hist = tempHistory<TempShelfInfo>(ctx, {
    pop,
    menu: (): PresetMenuHandle => menu,
    icon: 'layers',
    name: () => t('setTemp'),
    sub: () => size(shelves.temp()),
    tip: () => t('setTemp') + ' · ' + size(shelves.temp()) + ' · ' + firstTitle(shelves.temp()),
    on: () => shelves.current() === null,
    saveLabel: () => t('setSave'),
    acts: () => (shelves.temp().length ? [clearButton(null)] : []),
    hereLabel: () => t('setHere'),
    busyLabel: () => t('setBusy'),
    load: () => shelves.history(),
    itemName: (s) => firstTitle(s.ids),
    itemExtra: (s) => size(s.ids),
    apply() {
      const on = shelves.current() === null;
      if (!on) shelves.use(null);
      ctx.shelfGo('shelf');
      done(on ? '' : fmt('setApplied', { s: t('setTemp') }));
    },
    async open(s) {
      const on = shelves.current() === null;
      ctx.shelfGo('shelf');
      if (s.mine) {
        shelves.use(null);
        return done(on ? '' : fmt('setApplied', { s: t('setTemp') }));
      }
      const copied = await shelves.openTemp(s.id);
      if (copied === null) return;
      done(copied ? t('setForked') : fmt('setApplied', { s: t('setTemp') }));
    },
  });
  async function clearShelf(): Promise<void> {
    if (!shelves.ids().length) return;
    const target = shelves.captureTarget(),
      p = target.expected;
    if (
      p &&
      !(await ctx.confirm(fmt('confirmClearNamed', { s: p.name }), {
        ok: t('setClear'),
        danger: true,
      }))
    )
      return;
    const n = live(shelves.ids()).length;
    if (!shelves.matches(target) || (await shelves.clear(target)) !== 'saved') return;
    say(p ? fmt('offShelfN', { n }) : t('setCleared'));
  }
  const clearButton = (id: string | null): HTMLButtonElement =>
    iconButton('blank', t('setClear'), async () => {
      shelves.use(id);
      ctx.shelfGo('shelf');
      done();
      await clearShelf();
    });
  const tab = $('shelfTab'),
    label = $('shelfName');
  const menu: PresetMenuHandle = presetMenu(ctx, tab, pop, {
    items: shelves.named,
    current: shelves.current,
    modified: () => false,
    sub: (p: NamedShelf) => size(p.ids),
    defaultName: () => fmt('setDefault', { n: shelves.named().length + 1 }),
    create: (name: string) => {
      shelves.saveAs(name, shelves.temp());
    },
    apply(p: NamedShelf) {
      shelves.use(p.id);
      ctx.shelfGo('shelf');
      say(fmt('setApplied', { s: p.name }));
    },
    update() {},
    rename: (p: NamedShelf, name: string) => shelves.rename(p.id, name),
    async remove(p: NamedShelf) {
      if (
        p.ids.length &&
        !(await ctx.confirm(fmt('confirmRemoveNamed', { s: p.name }), { ok: t('setRemove'), danger: true }))
      )
        return;
      await shelves.remove(p.id, p);
    },
    deleteLabel: 'setRemove',
    nameHint: 'setName',
    saved: 'setSaved',
    icon: 'layers',
    changed: () => {},
    empty: 'setEmpty',
    updateLabel: 'setUpdate',
    idle: 'setTempNow',
    now: 'setNow',
    pinned: hist.rows,
    mark(p) {
      label.textContent = p ? p.name : t('setTemp');
      setLabel(tab, p ? fmt('setNow', { s: p.name }) : t('setTempNow'));
    },
    extra: (p: NamedShelf) => [
      iconButton('copy', t('setCopy'), () => {
        shelves.copyToTemp(p.id);
        done(t('setCopied'));
      }),
      ...(p.ids.length ? [clearButton(p.id)] : []),
    ],
  });
  ctx.on('shelves', () => {
    menu.sync();
    hist.reload();
  });
  ctx.on('shelfGone', (name) => say(fmt('setGone', { s: name }), 8000));
  S.drawSets = () => menu.sync();
  ctx.on('lang', () => menu.sync());
  S.toggleSets = tabMenu(tab, pop);
  onNewWindow((target) => {
    if (!pop.contains(target)) return null;
    const histBtn = target.closest<HTMLElement>('.pp-hist-item[data-temp-id]');
    if (histBtn) {
      const id = histBtn.dataset.tempId!,
        entry = hist.cached()?.find((x) => x.id === id);
      if (!entry) return null;
      return {
        el: histBtn,
        kind: 'window',
        run: () =>
          ctx.openWindow({
            ids: entry.ids,
            ...(entry.mine ? { shelf: null } : { tempId: entry.id }),
            openShelf: { view: 'shelf' },
          }),
      };
    }
    const apply = target.closest<HTMLElement>('.pp-apply');
    if (!apply) return null;
    const row = apply.closest<HTMLElement>('.pp-row');
    if (row?.classList.contains('pp-temp'))
      return { el: row, kind: 'window', run: () => ctx.openWindow({ shelf: null, openShelf: { view: 'shelf' } }) };
    const id = row?.dataset.presetId;
    if (row && id && shelves.named().some((s) => s.id === id))
      return { el: row, kind: 'window', run: () => ctx.openWindow({ shelf: id, openShelf: { view: 'shelf' } }) };
    return null;
  });
}
