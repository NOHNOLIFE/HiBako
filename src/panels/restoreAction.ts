import type { Ctx } from '../types/ctx.ts';
import { extend } from '../core/lang.ts';
import { storage } from '../core/store.ts';
import { guardTask } from '../core/tasklock.ts';
import { ProtectionError, restoreLibrary } from '../core/restore.ts';
import type { RestoreReceipt } from '../core/restore.ts';
import type { RestoreAction } from '../core/restoreplan.ts';
import { isLoose } from '../core/sources.ts';
import { mergeStats, rebook } from '../core/stats.ts';
import { RestoreConflict } from '../core/restorebook.ts';
import { backupFailure, backupProgress } from './backupProgress.ts';

extend({
  restoreProtection: [
    'Stopped because the safety backup could not be saved. Check the storage location or turn off automatic backups.',
    '未能保存操作前的保护备份，已停止。请检查存储位置或关闭自动备份。',
    '保護用バックアップを保存できなかったため中止しました。保存場所を確認するか、自動バックアップをオフにしてください。',
    '보호용 백업을 저장하지 못해 중단했습니다. 저장 위치를 확인하거나 자동 백업을 끄세요.',
  ],
  restoreConflict: [
    'Import stopped: conflicting books, pages or references in the backup.',
    '备份中的书目、页面或引用有冲突，已停止导入。',
    '本、ページまたは参照が競合するため、読み込みを中止しました。',
    '책, 페이지 또는 참조가 충돌하여 가져오기를 중단했습니다.',
  ],
  restoreStopped: [
    'Could not save all changes or obtain exclusive access. Operation cancelled.',
    '无法确认所有改动已保存或无法独占书库，操作已取消。',
    '変更の保存またはライブラリの排他利用を確認できないため中止しました。',
    '변경 사항 저장 또는 서재 독점 사용을 확인할 수 없어 취소했습니다.',
  ],
});

export const runRestore = (ctx: Ctx, action: RestoreAction, notice?: (receipt: RestoreReceipt) => void) =>
  guardTask(ctx.host.windows.locks, restore(ctx, action, notice));
async function restore(ctx: Ctx, action: RestoreAction, notice: (receipt: RestoreReceipt) => void = () => {}) {
  const { windows } = ctx.host,
    mine = action.mode === 'merge' && [...ctx.books.values()].find(isLoose)?.id,
    progress = action.mode === 'clear' ? backupProgress(action.backup) : null;
  try {
    await restoreLibrary(
      {
        store: storage(),
        locks: windows.locks,
        async protect(kind, snapshot, token) {
          progress?.saving();
          const out = await ctx.autoBackup.snapshot(kind, snapshot, token);
          if (out.status === 'published') progress?.clearing();
          return out;
        },
        committed: () =>
          storage().stats.edit((all) => {
            if (action.mode !== 'merge') all.clear();
            if (action.mode === 'clear' || !action.data.stats) return;
            const theirs = action.data.books.find(isLoose)?.id;
            if (mine && theirs && mine !== theirs) rebook(action.data.stats, theirs, mine);
            mergeStats(all, action.data.stats);
          }),
        notice,
        reload: () => windows.reload(),
      },
      action,
    );
  } catch (e) {
    if (e instanceof ProtectionError)
      return ctx.sayKey(action.mode === 'clear' ? backupFailure(e.outcome) : 'restoreProtection', 10000);
    const key =
      e instanceof RestoreConflict && e.code === 'newer'
        ? 'bakNewer'
        : e instanceof RestoreConflict || e instanceof RangeError
          ? 'restoreConflict'
          : 'restoreStopped';
    ctx.sayKey(key, 10000);
  } finally {
    progress?.close();
  }
}
