import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId } from '../types/model.ts';
import type { BulkItem } from '../types/panes.ts';
import type { ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import { added, addPage } from '../ui/addpage.ts';

extend({
  addShelf: ['Add to a shelf', '添加到书架', '本棚に追加', '책장에 추가'],
  addShelfNew: ['New shelf', '新建书架', '新しい本棚', '새 책장'],
});
export function install(ctx: Ctx, S: ShelfState): void {
  const { t, fmt, shelves } = ctx;
  async function put(list: readonly Book[], id: string | null, s: string): Promise<void> {
    const expected = shelves.named().find((x) => x.id === id);
    if (id && !expected) return;
    const had = new Set(expected?.ids ?? shelves.temp()),
      ids = list.map((b) => b.id).filter((x) => !had.has(x));
    if (
      ids.length &&
      (await shelves.commit({ ...shelves.captureTarget(), id, expected }, { kind: 'front', ids })) !== 'saved'
    )
      return;
    added(s, ids.length, list.length);
  }
  S.addToShelf = (list, at) => {
    const row = (id: string | null, label: string, ids: readonly BookId[]): BulkItem => ({
      id: id ?? 'temp',
      icon: 'layers',
      label,
      n: ids.filter((x) => ctx.books.has(x)).length,
      run: () => put(list, id, label),
    });
    addPage(at, {
      title: t('addShelf') + ' · ' + fmt('setBooks', { n: list.length }),
      fresh: t('addShelfNew'),
      to: [row(null, t('setTemp'), shelves.temp()), ...shelves.named().map((s) => row(s.id, s.name, s.ids))].filter(
        (x) => S.view !== 'shelf' || x.id !== (shelves.current() ?? 'temp'),
      ),
      create(text) {
        const name = text || fmt('setDefault', { n: shelves.named().length + 1 });
        shelves.saveAs(
          name,
          list.map((b) => b.id),
          true,
        );
        added(name, list.length);
      },
    });
  };
}
