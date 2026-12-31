import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import type { ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import { say, copy } from '../ui/dom.ts';
import type { ActionRow, BulkItem } from '../types/panes.ts';
import { deletion, discardPlan, refsNote } from './deletion.ts';
import { openExport } from './export.ts';
import { setBookHib } from './bookhib.ts';
import { canHib } from '../core/bookhib.ts';

extend({
  confirmRemoveN: [
    'Delete the records, tags, bookmarks and reading positions of these {n} books? The original files will not be deleted.',
    '删除这 {n} 本书的记录、标签、书签和阅读进度？不会删除原文件。',
    'この {n} 冊の記録・タグ・しおり・読書位置を削除しますか？ 元のファイルは削除されません。',
    '이 {n}권의 기록, 태그, 책갈피, 읽기 위치를 삭제할까요? 원본 파일은 삭제되지 않습니다.',
  ],
  bulkPicked: ['Selected books: {n}', '已选 {n} 本书', '選択した本 {n} 冊', '선택한 책 {n}권'],
  bulkAll: ['All books: {n}', '全部 {n} 本书', 'すべての本 {n} 冊', '모든 책 {n}권'],
  bulkCopy: ['Copy titles', '复制书名', '書名をコピー', '제목 복사'],
  bulkRemove: ['Delete {n}', '删除 {n} 本', '{n} 冊を削除', '{n}권 삭제'],
  bulkRemoveKey: ['Delete', '删除', '削除', '삭제'],
  bulkArchive: ['Archive', '归档', 'アーカイブ', '보관'],
  bulkUnarchive: ['Unarchive', '取消归档', 'アーカイブを解除', '보관 해제'],
  whyNoHib: [
    'Needs a book with its own folder or archive',
    '只支持来自单个文件夹或压缩包的书',
    '1 つのフォルダーか圧縮ファイルの本だけが対象です',
    '폴더나 압축 파일 하나로 된 책만 지원합니다',
  ],
  clearedN: ['{n} deleted', '已删除 {n} 本', '{n} 冊を削除しました', '{n}권 삭제됨'],
});
export function install(ctx: Ctx, S: ShelfState): void {
  const { t, fmt } = ctx;
  S.removeBooks = async (list) => {
    if (!list.length) return;
    const plan = deletion(list),
      n = plan.targets.size;
    if (
      !(await ctx.confirm(fmt('confirmRemoveN', { n }) + refsNote(plan), {
        ok: fmt('bulkRemove', { n }),
        danger: true,
      }))
    )
      return;
    if (!(await discardPlan(plan))) return;
    say(fmt('clearedN', { n }));
    S.clearPicks();
    S.changed();
  };
  S.bulkMenu = (list) => {
    if (!list.length) return [];
    const item = (
        id: string,
        icon: string,
        label: string,
        on: readonly Book[],
        run: BulkItem['run'],
        why = '',
      ): BulkItem => ({ id, icon, label: t(label), n: on.length, run, ...(why && { why }) }),
      row = (name: string, ...items: BulkItem[]): ActionRow => ({ name: t(name), items }),
      top = item('top', 'to-top', 'bulkTop', list, () => S.toTop(list)),
      bottom = item('bottom', 'to-end', 'bulkBottom', list, () => S.toBottom(list)),
      copyItem = item('copy', 'copy', 'bulkCopy', list, () => copy(list.map(ctx.title).join('\n'))),
      one = row('rowEdit', ...(list.length === 1 ? S.solo(list[0]) : [])),
      end = [{ ...item('remove', 'trash', 'bulkRemoveKey', list, () => S.removeBooks(list)), cls: 'danger' }];
    if (S.view === 'expired') return [one, row('rowPlace', top, bottom), row('rowFile', copyItem), end];
    const plain = list.filter((b) => !b.archived),
      media = list.filter((b) => S.queueable(b, ctx.expired(b))),
      docs = list.filter((b) => S.docable(b, ctx.expired(b))),
      open = list.filter((b) => !ctx.expired(b)),
      hib = list.filter((b) => canHib(b) && (b.hibSync || !ctx.expired(b))),
      on = hib.length > 0 && hib.every((b) => b.hibSync);
    return [
      row(
        'rowMark',
        item('tag', 'tag', 'editTags', list, () => S.editTags(list)),
        item('rate', 'star', 'rate', list, (at) => S.openRate(list, at.anchor())),
      ),
      one,
      row(
        'rowPlace',
        top,
        bottom,
        S.view === 'shelf'
          ? item('unshelve', 'shelf-off', 'offShelf', list, () => S.unshelve(list).then(S.clearPicks))
          : list.every((b) => ctx.shelves.has(b.id))
            ? { ...item('unshelve', 'library', 'offShelf', list, () => S.unshelve(list)), pressed: true }
            : item('shelve', 'library', 'toShelf', list, () => S.shelve(list)),
        plain.length
          ? item('archive', 'archive', 'bulkArchive', plain, () => S.archive(plain, true))
          : item('unarchive', 'unarchive', 'bulkUnarchive', list, () => S.archive(list, false)),
      ),
      row(
        'rowAdd',
        { ...item('shelf', 'layers', 'addShelf', list, (at) => S.addToShelf(list, at)), stay: true },
        item('queue', 'playlist', 'qAddBook', media, () => S.addToQueue(media), media.length ? '' : t('whyNoMedia')),
        item('doclist', 'doc', 'dlAddBook', docs, () => S.addToDocs(docs), docs.length ? '' : t('whyNoDoc')),
      ),
      row(
        'rowFile',
        item('export', 'export', 'bulkExport', open, () => openExport(open), open.length ? '' : t('whyLost')),
        copyItem,
        {
          ...item(
            'hib',
            'book-check',
            'bookHibN',
            hib,
            async () => {
              await setBookHib(hib, !on);
              S.draw();
            },
            hib.length ? '' : t('whyNoHib'),
          ),
          pressed: on,
        },
      ),
      end,
    ];
  };
}
