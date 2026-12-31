import type { Ctx } from '../types/ctx.ts';
import { keyRow } from '../ui/keyrow.ts';
import { scrollEnds } from '../ui/gesture.ts';

const MID = ['sortBtn', 'bulkBtn', 'layoutBtn'];

export function libraryBar(ctx: Ctx, books: HTMLElement) {
  const form = document.getElementById('filters') as HTMLFormElement,
    tools = document.getElementById('libraryKeys')!;
  const keys = keyRow(
    [...tools.querySelectorAll('button')].map((el) => ({
      id: el.id,
      el,
      mid: MID.includes(el.id),
      ...(el.id === 'libraryMarks' && { label: () => ctx.t('bookmarks') }),
    })),
    {
      ctx,
      page: 'library',
      cls: 'library-keys',
      groups: [
        ['importFolder', 'importFiles', 'importRefresh'],
        ['titlesRow', 'progressRow', 'presetBtn', 'random', 'libraryMarks', ...MID],
        ['cacheRow', 'backupNow', 'restoreRow'],
      ],
      collapse: ['libraryMarks', 'random', 'presetBtn', 'sortBtn', 'bulkBtn', 'layoutBtn'],
    },
  );
  keys.arrange(['presetBtn', 'random', 'libraryMarks', ...MID]);
  const labels = () => {
    document.getElementById('shelfCount')!.dataset.unit = ctx.fmt('setBooks', { n: '' }).trim();
  };
  tools.replaceWith(keys.el);
  labels();
  ctx.on('lang', () => {
    labels();
    keys.layout();
  });
  keys.observe();
  document.getElementById('libraryMarks')!.onclick = () => ctx.route.go('marks');
  ctx.prefs.add('barPinLibrary', true);
  const bar = ctx.bottomBar.add({
    page: 'library',
    el: form,
    sync: keys.layout,
    hide: keys.hide,
    label: () => ctx.t('search'),
  });
  scrollEnds({ scroller: books });
  return {
    keys,
    form,
    show: bar.show,
    syncDrawer() {
      keys.syncRows();
    },
  };
}
