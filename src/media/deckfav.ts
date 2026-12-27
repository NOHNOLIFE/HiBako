import { extend } from '../core/lang.ts';
import { runsItems } from '../core/playlist.ts';
import { onNewWindow } from '../ui/newwin.ts';
import { listSwitch } from '../ui/listswitch.ts';
import type { Ctx } from '../types/ctx.ts';
import type { PlaylistRun } from '../types/model.ts';

extend({
  deckTempNow: ['Play list: temporary list', '播放列表：临时列表', '再生リスト：一時リスト', '재생 목록: 임시 목록'],
  deckFavNow: ['Play list: {s}', '播放列表：{s}', '再生リスト：{s}', '재생 목록: {s}'],
  deckFavCount: ['{n} files', '{n} 个文件', '{n} ファイル', '파일 {n}개'],
  deckListHere: ['this window', '本窗口', 'このウィンドウ', '이 창'],
  deckListApplied: [
    'Switched to play list: {s}',
    '已切换到播放列表：{s}',
    '再生リストを切り替えました：{s}',
    '재생 목록을 전환했습니다: {s}',
  ],
});

export interface FavoritesOptions {
  root: HTMLElement;
  button: HTMLButtonElement;
  label: HTMLElement;
}
export interface FavoritesHandle {
  refresh(): void;
}

export function favorites(ctx: Ctx, { root, button, label }: FavoritesOptions): FavoritesHandle {
  const Q = () => ctx.media.queue,
    favs = () => Q().favorites;
  const live = (runs: readonly PlaylistRun[]) =>
    runsItems(runs).flatMap((x) => {
      const b = ctx.books.get(x.book);
      return b && !ctx.expired(b) && b.pages.some((p) => p.name === x.page) ? [b] : [];
    });
  const sw = listSwitch(ctx, {
    root,
    button,
    label,
    api: favs,
    clear: () => Q().clear(),
    count: (runs) => live(runs).length,
    first(runs) {
      const b = live(runs)[0];
      return b ? ctx.title(b) : null;
    },
    words: {
      icon: 'playlist',
      tempNow: 'deckTempNow',
      now: 'deckFavNow',
      count: 'deckFavCount',
      applied: 'deckListApplied',
      here: 'deckListHere',
    },
  });
  const { menu } = sw;

  onNewWindow((target) => {
    if (!menu.contains(target)) return null;
    const histBtn = target.closest<HTMLElement>('.pp-hist-item[data-temp-id]');
    if (histBtn) {
      const id = histBtn.dataset.tempId!,
        entry = sw.history.cached()?.find((x) => x.id === id);
      if (!entry) return null;
      return {
        el: histBtn,
        kind: 'deck',
        run: () =>
          ctx.openWindow({
            deck: {},
            listRuns: entry.runs,
            ...(entry.mine ? { playlist: null } : { tempListId: entry.id }),
          }),
      };
    }
    const apply = target.closest<HTMLElement>('.pp-apply');
    if (!apply) return null;
    const row = apply.closest<HTMLElement>('.pp-row');
    if (row?.classList.contains('pp-temp'))
      return { el: row, kind: 'deck', run: () => ctx.openWindow({ deck: {}, playlist: null }) };
    const id = row?.dataset.presetId;
    if (
      row &&
      id &&
      favs()
        .named()
        .some((f) => f.id === id)
    )
      return { el: row, kind: 'deck', run: () => ctx.openWindow({ deck: {}, playlist: id }) };
    return null;
  });

  return { refresh: sw.refresh };
}
