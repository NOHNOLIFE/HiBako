import { extend } from '../core/lang.ts';
import { fmt } from '../core/locale.ts';
import { defaultName } from '../core/playlist.ts';
import { say, setLabel } from './dom.ts';
import { presetMenu, tempHistory } from './presetmenu.ts';
import type { PresetMenuHandle, TempHistHandle } from './presetmenu.ts';
import type { Ctx } from '../types/ctx.ts';
import type { PlaylistRun } from '../types/model.ts';
import type { FavoriteSummary, ListSwitchApi, TempPlaylistInfo } from '../types/lists.ts';

extend({
  qFavBooks: ['{s} and more ({n} books)', '{s} 等 {n} 本', '{s} ほか（{n} 冊）', '{s} 외 ({n}권)'],
  qListDefault: ['Play list {n}', '列表 {n}', 'リスト {n}', '목록 {n}'],
  deckTemp: ['Temporary list', '临时列表', '一時リスト', '임시 목록'],
  deckFavSave: ['Save as list', '另存为列表', 'リストとして保存', '목록으로 저장'],
  deckFavName: ['List name', '列表名称', 'リスト名', '목록 이름'],
  deckFavEmpty: [
    'No named lists yet. Use + on the temporary list to save it as a new list.',
    '还没有命名列表。点「临时列表」一行的 + 把它另存为新列表。',
    '名前付きリストはまだありません。「一時リスト」の行の + で新しいリストとして保存できます。',
    '아직 이름 붙인 목록이 없습니다. 「임시 목록」 줄의 + 로 새 목록으로 저장하세요.',
  ],
  deckFavDelete: ['Delete list', '删除列表', 'リストを削除', '목록 삭제'],
  deckFavSaved: ['List saved', '已保存列表', 'リストを保存しました', '목록을 저장했습니다'],
  deckFavUpdate: ['Update', '更新', '更新', '업데이트'],
  deckListBusy: ['in use in another window', '其他窗口在用', '別のウィンドウで使用中', '다른 창에서 사용 중'],
  deckListNoFile: ['(empty)', '（空）', '（空）', '(비어 있음)'],
  deckListCopy: ['Copy to a new temporary list', '复制到临时列表', '一時リストにコピー', '임시 목록으로 복사'],
  deckListCopied: [
    'Copied to a new temporary list',
    '已复制到临时列表',
    '一時リストにコピーしました',
    '임시 목록으로 복사했습니다',
  ],
  deckListForked: [
    'That list is in use in another window, so a copy of it was opened',
    '那份列表正在其他窗口使用，已复制一份打开',
    'そのリストは別のウィンドウで使用中のため、コピーを開きました',
    '그 목록은 다른 창에서 사용 중이라 복사본을 열었습니다',
  ],
  deckListClear: ['Clear list', '清空列表', 'リストを空にする', '목록 비우기'],
  deckListCleared: [
    'List cleared. The previous one stays in the recent temporary lists.',
    '已清空列表，原来那份留在最近的临时列表里',
    'リストを空にしました。前のリストは最近の一時リストに残っています',
    '목록을 비웠습니다. 이전 목록은 최근 임시 목록에 남아 있습니다',
  ],
  deckListNamedCleared: [
    'Cleared named list: {s}',
    '已清空命名列表：{s}',
    '名前付きリストを空にしました：{s}',
    '이름 붙인 목록을 비웠습니다: {s}',
  ],
  confirmClearPlaylist: [
    'Clear the named list “{s}”? It is cleared in every window that uses it and cannot be brought back. No file is deleted.',
    '清空命名列表「{s}」？所有使用它的窗口会一起清空，且无法找回；不会删除任何原文件。',
    '名前付きリスト「{s}」を空にしますか？ 使用中のすべてのウィンドウで空になり、元に戻せません。元のファイルは削除されません。',
    '이름 붙인 목록 「{s}」을(를) 비울까요? 사용 중인 모든 창에서 함께 비워지며 되돌릴 수 없습니다. 원본 파일은 삭제되지 않습니다.',
  ],
  confirmRemovePlaylist: [
    'Delete the named list “{s}”? Windows using it go back to their temporary list. No file is deleted.',
    '删除命名列表「{s}」？正在使用它的窗口会回到临时列表；不会删除任何原文件。',
    '名前付きリスト「{s}」を削除しますか？ 使用中のウィンドウは一時リストに戻ります。元のファイルは削除されません。',
    '이름 붙인 목록 「{s}」을(를) 삭제할까요? 사용 중인 창은 임시 목록으로 돌아갑니다. 원본 파일은 삭제되지 않습니다.',
  ],
  deckListGone: [
    'The named list “{s}” was deleted in another window. Back to the temporary list.',
    '命名列表「{s}」已在其他窗口删除，已回到临时列表',
    '名前付きリスト「{s}」は別のウィンドウで削除されたため、一時リストに戻りました',
    '이름 붙인 목록 「{s}」이(가) 다른 창에서 삭제되어 임시 목록으로 돌아왔습니다',
  ],
});
export function listName(titles: readonly string[], taken: readonly string[]): string {
  const books = [...new Set(titles)];
  if (!books.length) return defaultName(fmt('qListDefault', { n: taken.length + 1 }), taken);
  return defaultName(books.length > 1 ? fmt('qFavBooks', { s: books[0], n: books.length }) : books[0], taken);
}
const toggleOpen = (e: Event): boolean => (e as ToggleEvent).newState === 'open';

export interface ListSwitchOptions {
  root: HTMLElement;
  button: HTMLButtonElement;
  label: HTMLElement;
  api(): ListSwitchApi;
  clear(): void;
  count(runs: readonly PlaylistRun[]): number;
  first(runs: readonly PlaylistRun[]): string | null;
  words: { icon: string; tempNow: string; now: string; count: string; applied: string; here: string };
}
export interface ListSwitchHandle {
  menu: HTMLDivElement;
  history: TempHistHandle<TempPlaylistInfo>;
  open(): boolean;
  close(): void;
  refresh(): void;
}

export function listSwitch(ctx: Ctx, o: ListSwitchOptions): ListSwitchHandle {
  const { t, make, iconButton } = ctx,
    { root, button, label, words } = o,
    api = () => o.api();
  const menu = make('div', 'deck-menu');
  menu.popover = 'auto';
  menu.dataset.align = 'start';
  menu.setAttribute('role', 'menu');
  root.append(menu);
  button.popoverTargetElement = menu;
  button.popoverTargetAction = 'toggle';
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  const isOpen = (): boolean => menu.matches(':popover-open');
  const close = (): void => {
    if (isOpen()) menu.hidePopover();
  };
  const done = (text?: string): void => {
    close();
    if (text) say(text);
  };
  const size = (runs: readonly PlaylistRun[]): string => fmt(words.count, { n: o.count(runs) });
  const firstTitle = (runs: readonly PlaylistRun[]): string => o.first(runs) ?? t('deckListNoFile');
  const toTemp = (): string => fmt(words.applied, { s: t('deckTemp') });

  const hist = tempHistory<TempPlaylistInfo>(ctx, {
    pop: menu,
    menu: (): PresetMenuHandle => pm,
    icon: words.icon,
    name: () => t('deckTemp'),
    sub: () => size(api().temp()),
    tip: () => t('deckTemp') + ' · ' + size(api().temp()) + ' · ' + firstTitle(api().temp()),
    on: () => !api().current(),
    saveLabel: () => t('deckFavSave'),
    acts() {
      if (!api().temp().length) return [];
      return [
        iconButton('blank', t('deckListClear'), () => {
          if (api().current()) api().use(null, false);
          o.clear();
          done(t('deckListCleared'));
        }),
      ];
    },
    hereLabel: () => t(words.here),
    busyLabel: () => t('deckListBusy'),
    load: () => api().history(),
    itemName: (s) => firstTitle(s.runs),
    itemTip: (s) => size(s.runs),
    apply() {
      const on = !api().current();
      if (!on) api().use(null, true);
      done(on ? '' : toTemp());
    },
    async open(s) {
      const on = !api().current();
      if (s.mine) {
        if (!on) api().use(null, true);
        return done(on ? '' : toTemp());
      }
      const forked = await api().openTemp(s.id, true);
      if (forked === null) return;
      done(forked ? t('deckListForked') : toTemp());
    },
  });

  const pm: PresetMenuHandle = presetMenu(ctx, button, menu, {
    items: () => api().list(),
    current: () => api().current()?.id,
    modified: () => false,
    sub: (f: FavoriteSummary) => fmt(words.count, { n: f.count }),
    defaultName: () => api().defaultName(api().temp()),
    create: (name: string) => {
      api().save(name, api().temp());
    },
    apply(f: FavoriteSummary) {
      api().use(f.id, true);
      say(fmt(words.applied, { s: f.name }));
    },
    update() {},
    rename: (f: FavoriteSummary, name: string) => api().rename(f.id, name),
    async remove(f: FavoriteSummary) {
      if (
        f.runs.length > 0 &&
        !(await ctx.confirm(fmt('confirmRemovePlaylist', { s: f.name }), { ok: t('deckFavDelete'), danger: true }))
      )
        return;
      await api().remove(f.id, f);
    },
    icon: words.icon,
    changed() {},
    empty: 'deckFavEmpty',
    updateLabel: 'deckFavUpdate',
    idle: words.tempNow,
    now: words.now,
    nameHint: 'deckFavName',
    renameLabel: 'presetRename',
    deleteLabel: 'deckFavDelete',
    saved: 'deckFavSaved',
    pinned: hist.rows,
    mark(p) {
      label.textContent = p ? p.name : t('deckTemp');
      button.classList.toggle('on', !!p);
      setLabel(button, p ? fmt(words.now, { s: p.name }) : t(words.tempNow));
    },
    extra(p: FavoriteSummary) {
      const btns = [
        iconButton('copy', t('deckListCopy'), () => {
          api().copyToTemp(p.id);
          done(t('deckListCopied'));
        }),
      ];
      if (p.runs.length > 0)
        btns.push(
          iconButton('blank', t('deckListClear'), async () => {
            if (
              !(await ctx.confirm(fmt('confirmClearPlaylist', { s: p.name }), {
                ok: t('deckListClear'),
                danger: true,
              }))
            )
              return;
            if (!(await api().clearNamed(p.id, p))) return;
            done(fmt('deckListNamedCleared', { s: p.name }));
          }),
        );
      return btns;
    },
  });

  menu.addEventListener('toggle', (e) => {
    const open = toggleOpen(e);
    button.setAttribute('aria-expanded', String(open));
  });

  pm.sync();
  return {
    menu,
    history: hist,
    open: isOpen,
    close,
    refresh() {
      pm.sync();
      hist.reload();
    },
  };
}
