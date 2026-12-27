import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import { runRestore } from '../panels/restoreAction.ts';
import { backupBusy } from '../panels/backupProgress.ts';
import { confirmChoice } from '../ui/confirm.ts';
import { t, title } from '../core/locale.ts';
import { books } from '../core/books.ts';
import { current } from '../reader/session.ts';
import { deletion, discardPlan, refsNote } from './deletion.ts';
import { extend } from '../core/lang.ts';

const curBook = () => current as Book | null;

extend({
  confirmClear: [
    'Clear all book records, tags, bookmarks, reading positions and thumbnails from this browser? Original files are kept. The backup folder isn’t emptied. Older auto backups are deleted when over the limit.',
    '将清除本浏览器中的全部书目、标签、书签、阅读进度和缩略图，不会删除原文件，也不会清空备份目录。自动备份超出保留上限时会删除旧副本。',
    'このブラウザーのすべての本の記録・タグ・しおり・読書位置・サムネイルを消去しますか？ 元のファイルは残し、バックアップフォルダーも空にしません。自動バックアップは上限を超えると古いものから削除します。',
    '이 브라우저의 모든 책 기록, 태그, 책갈피, 읽기 위치와 썸네일을 지울까요? 원본 파일은 남기고 백업 폴더는 비우지 않습니다. 자동 백업은 보관 한도를 넘으면 오래된 것부터 삭제됩니다.',
  ],
  clearDirect: ['Clear without backup', '直接清除', 'そのまま消去', '바로 지우기'],
  clearWithBackup: ['Back up and clear', '备份并清除', 'バックアップして消去', '백업 후 지우기'],
  confirmRemove: [
    "Delete this book's record, tags, bookmarks and reading positions? The original files will not be deleted.",
    '删除这本书的记录、标签、书签和阅读进度？不会删除原文件。',
    'この本の記録・タグ・しおり・読書位置を削除しますか？ 元のファイルは削除されません。',
    '이 책의 기록, 태그, 책갈피, 읽기 위치를 삭제할까요? 원본 파일은 삭제되지 않습니다.',
  ],
  confirmRemoveRefs: [
    'Content taken from this book in {n} collections will be removed from them too.',
    '{n} 个收藏夹里来自这本书的内容会一并移除。',
    '{n} 個のコレクションにあるこの本からの内容も一緒に取り除かれます。',
    '컬렉션 {n}개에서 이 책의 내용도 함께 제거됩니다.',
  ],
  confirmRemoveRefsN: [
    'Content taken from these books in {n} collections will be removed from them too.',
    '{n} 个收藏夹里来自这些书的内容会一并移除。',
    '{n} 個のコレクションにあるこれらの本からの内容も一緒に取り除かれます。',
    '컬렉션 {n}개에서 이 책들의 내용도 함께 제거됩니다.',
  ],
});
let ctx: Ctx;
export async function discard(book: Book, next?: Book | null) {
  await discardPlan(deletion([book]), next);
}
export async function discardAll(list: readonly Book[]) {
  await discardPlan(deletion(list));
}
export async function remove(book: Book | null | undefined) {
  if (!book || books.get(book.id) !== book) return;
  const plan = deletion([book]);
  if (!(await ctx.confirm(t('confirmRemove') + '\n' + title(book) + refsNote(plan), { ok: t('remove'), danger: true })))
    return;
  if (await discardPlan(plan)) ctx.redrawShelf();
}

export async function clearAll() {
  if (!books.size || backupBusy()) return;
  const enabled = ctx.get('autoBackup') !== false;
  const choice = await confirmChoice(t('confirmClear'), {
    danger: true,
    ok: t(enabled ? 'clearWithBackup' : 'clearDirect'),
    alternate: enabled ? t('clearDirect') : undefined,
  });
  if (choice) await runRestore(ctx, { mode: 'clear', backup: enabled && choice === 'ok' });
}
export function install(c: Ctx): void {
  ctx = c;
  ctx.actions.clear = clearAll;
  ctx.actions.remove = (book: Book | null | undefined = curBook()) => remove(book);
}
