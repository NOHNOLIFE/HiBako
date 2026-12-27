import type { BackupOutcome } from '../types/autobackup.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { busyBox } from '../ui/alertbox.ts';

extend({
  backupSaving: ['Saving backup…', '正在保存备份…', 'バックアップを保存中…', '백업 저장 중…'],
  backupClearing: ['Clearing data…', '正在清除数据…', 'データを消去中…', '데이터 지우는 중…'],
  autoBakLocked: [
    'Restore access to the backup folder under Storage location.',
    '请在「存储位置」恢复备份文件夹的授权。',
    '「保存場所」でバックアップ先フォルダーへのアクセスを復元してください。',
    '저장 위치에서 백업 폴더의 접근 권한을 복원하세요.',
  ],
  autoBakTimeout: [
    'Backup timed out. Check the storage location and try again.',
    '备份超时，请检查存储位置后重试。',
    'バックアップがタイムアウトしました。保存場所を確認して再試行してください。',
    '백업 시간이 초과되었습니다. 저장 위치를 확인하고 다시 시도하세요.',
  ],
  autoBakWrite: [
    'Backup failed. Check that the storage location is writable and has enough free space.',
    '备份失败，请检查存储位置是否可写、空间是否充足。',
    'バックアップに失敗しました。保存場所の書き込み権限と空き容量を確認してください。',
    '백업에 실패했습니다. 저장 위치의 쓰기 권한과 여유 공간을 확인하세요.',
  ],
  autoBakFail: [
    'Backup failed. Please try again later.',
    '备份失败，请稍后重试。',
    'バックアップに失敗しました。しばらくしてから再試行してください。',
    '백업에 실패했습니다. 잠시 후 다시 시도하세요.',
  ],
});

export function backupFailure(out: BackupOutcome | null): string {
  if (!out) return 'autoBakFail';
  if (out.status === 'disabled') return 'autoBakOff';
  if (out.reason === 'lock') return 'autoBakNoLock';
  if (out.reason === 'newer') return 'dataDirNewer';
  if (out.reason === 'permission') return 'autoBakLocked';
  if (out.reason === 'timeout') return 'autoBakTimeout';
  return ['location', 'latest', 'event', 'images', 'day', 'protect'].includes(out.stage)
    ? 'autoBakWrite'
    : 'autoBakFail';
}

export const backupBusy = () => !!document.getElementById('backupProgress');

export function backupProgress(saving: boolean) {
  const box = busyBox('backupProgress', t(saving ? 'backupSaving' : 'backupClearing'));
  return {
    saving: () => box.text(t('backupSaving')),
    clearing: () => box.text(t('backupClearing')),
    close: box.close,
  };
}
