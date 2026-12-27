import type { SettingContent } from '../types/runtime.ts';
import { extend } from '../core/lang.ts';
import { storage } from '../core/store.ts';
import { guardTask } from '../core/tasklock.ts';
import { runRestore } from './restoreAction.ts';
import { parse, BackupError } from '../core/backup.ts';
import { exportBackup } from '../core/backupEncode.ts';
import { withTimeout } from '../core/async.ts';
import { dialogHeader, onClosed } from '../ui/dialog.ts';
import { say, sayKey, setLabel } from '../ui/dom.ts';
import { moreTip } from '../ui/form.ts';
import { settingAction } from './settingAction.ts';
import { visibleRead } from './visibleRead.ts';
import type { Ctx } from '../types/ctx.ts';
import type { SessionSchema } from '../types/prefs.ts';
import type { FileTypeFilter, QuotaInfo } from '../types/platform.ts';
import type { BackupData } from '../core/backup.ts';
import { checkedImages } from '../core/autobackupImages.ts';

extend({
  autoBakMissing: [
    'Missing or unreadable pictures: {count}. Restore the rest?',
    '有 {count} 张图缺失或无法读取，要恢复其余数据吗？',
    '画像を {count} 件読み込めません。残りを復元しますか？',
    '이미지 {count}개를 읽을 수 없습니다. 나머지를 복원할까요?',
  ],
  bakNote: [
    'Included: book records, tags, bookmarks, reading positions, settings, thumbnails and usage statistics.\n\nNot included: the original files and folder access. After importing on another computer or browser, reconnect each folder.',
    '包含：书目记录、标签、书签、阅读位置、设置、缩略图和使用统计。\n\n不含：原文件和文件夹访问权限。换电脑或换浏览器导入后，需要重新关联文件夹。',
    '含むもの：本の記録・タグ・しおり・読書位置・設定・サムネイル・利用統計。\n\n含まないもの：元のファイルとフォルダーへのアクセス権。別の PC やブラウザーで読み込んだ後は、フォルダーを再度関連付けてください。',
    '포함: 책 기록, 태그, 책갈피, 읽기 위치, 설정, 썸네일, 사용 통계.\n\n제외: 원본 파일과 폴더 접근 권한. 다른 컴퓨터나 브라우저에서 가져온 뒤에는 폴더를 다시 연결하세요.',
  ],
  bakFile: ['Backup file', '备份文件', 'バックアップファイル', '백업 파일'],
  bakExport: ['Export', '导出', '書き出す', '내보내기'],
  bakFileMore: [
    'Export: saves one JSON file, without the original files and folder access. Remembered archive passwords are included, unencrypted.\n\nImport: restores from a backup file, by merging or replacing.',
    '导出：保存为一个 JSON 文件，不含原文件和文件夹访问权限；含已记住的压缩包密码（未加密）。\n\n导入：从备份文件恢复，可选择合并或替换。',
    '書き出す：1 つの JSON に保存します。元のファイルとフォルダーへのアクセス権は含まず、記憶した圧縮ファイルのパスワードは含みます（暗号化されません）。\n\n読み込む：バックアップファイルから復元します。統合か置き換えを選べます。',
    '내보내기: JSON 파일 하나로 저장합니다. 원본 파일과 폴더 접근 권한은 제외하고, 기억한 압축 파일 비밀번호는 포함합니다(암호화되지 않음).\n\n가져오기: 백업 파일에서 복원합니다. 병합 또는 바꾸기를 선택할 수 있습니다.',
  ],
  bakImport: ['Import', '导入', '読み込む', '가져오기'],
  bakStorage: ['Storage', '存储占用', 'ストレージ', '저장 공간'],
  bakCounts: [
    '{books} books · {thumbs} thumbnails',
    '{books} 本书 · {thumbs} 张缩略图',
    '{books} 冊 · サムネイル {thumbs} 枚',
    '책 {books}권 · 썸네일 {thumbs}개',
  ],
  bakUsage: [
    '{used} of {quota} ({p}%)',
    '{used} / 上限 {quota}（{p}%）',
    '{used} / 上限 {quota}（{p}%）',
    '{used} / 한도 {quota} ({p}%)',
  ],
  bakClear: ['Clear all data', '清除全部数据', 'すべてのデータを消去', '모든 데이터 지우기'],
  bakClearBtn: ['Clear', '清除', '消去', '지우기'],
  bakClearHint: [
    'Removes books, reading positions and thumbnails from this browser. The original files are not deleted.',
    '清空本浏览器中的书目、阅读进度和缩略图，不会删除原文件。',
    'このブラウザーの本・読書位置・サムネイルを消去します。元のファイルは削除されません。',
    '이 브라우저의 책, 읽기 위치, 썸네일을 지웁니다. 원본 파일은 삭제되지 않습니다.',
  ],
  bakExporting: ['Exporting…', '正在导出…', '書き出し中…', '내보내는 중…'],
  bakImporting: ['Importing…', '正在导入…', '読み込み中…', '가져오는 중…'],
  bakExported: [
    'Exported {books} books and {thumbs} thumbnails',
    '已导出 {books} 本书、{thumbs} 张缩略图',
    '{books} 冊とサムネイル {thumbs} 枚を書き出しました',
    '책 {books}권과 썸네일 {thumbs}개를 내보냈습니다',
  ],
  bakInvalid: [
    'This file is damaged or not in the expected format. Nothing was changed.',
    '文件已损坏或格式不正确，未做任何修改。',
    'ファイルが壊れているか形式が正しくありません。何も変更していません。',
    '파일이 손상되었거나 형식이 올바르지 않습니다. 아무것도 변경하지 않았습니다.',
  ],
  bakNotBackup: [
    'This is not a HiBako backup file. Nothing was changed.',
    '这不是 HiBako 备份文件，未做任何修改。',
    'HiBako のバックアップファイルではありません。何も変更していません。',
    'HiBako 백업 파일이 아닙니다. 아무것도 변경하지 않았습니다.',
  ],
  bakNewer: [
    'This backup comes from a newer version of HiBako. Update the app and try again.',
    '该备份来自更新版本的 HiBako，请先更新应用再导入。',
    '新しいバージョンの HiBako で作成されたバックアップです。アプリを更新してから読み込んでください。',
    '더 새로운 버전의 HiBako에서 만든 백업입니다. 앱을 업데이트한 뒤 다시 시도하세요.',
  ],
  bakAskTitle: ['Import backup', '导入备份', 'バックアップを読み込む', '백업 가져오기'],
  bakSummary: [
    '{books} books · {thumbs} thumbnails · {date}',
    '{books} 本书 · {thumbs} 张缩略图 · {date}',
    '{books} 冊 · サムネイル {thumbs} 枚 · {date}',
    '책 {books}권 · 썸네일 {thumbs}개 · {date}',
  ],
  bakMerge: ['Merge', '合并', '統合', '병합'],
  bakReplace: ['Replace', '替换', '置き換え', '바꾸기'],
  bakBack: ['Back', '返回', '戻る', '뒤로'],
  bakMergeHint: [
    "Books and reading positions: this device's are kept, and books only in the backup are added.\n\nTags, bookmarks, presets and saved play lists: combined.\n\nSettings: taken from the backup.",
    '书和阅读位置：保留本机的，补上备份里多出来的书。\n\n标签、书签、预设和保存的播放列表：两边合在一起。\n\n设置：以备份为准。',
    '本と読書位置：この端末のものを残し、バックアップにだけある本を追加します。\n\nタグ・しおり・プリセット・保存した再生リスト：統合します。\n\n設定：バックアップのものになります。',
    '책과 읽기 위치: 이 기기의 것을 유지하고 백업에만 있는 책을 추가합니다.\n\n태그, 책갈피, 프리셋, 저장한 재생 목록: 합칩니다.\n\n설정: 백업 내용을 따릅니다.',
  ],
  bakReplaceHint: [
    'Delete all books, thumbnails and settings on this device, then restore the backup.',
    '删除本机全部书目、缩略图和设置，然后恢复备份内容。',
    'この端末の本・サムネイル・設定をすべて削除してからバックアップを復元します。',
    '이 기기의 모든 책, 썸네일, 설정을 삭제한 뒤 백업을 복원합니다.',
  ],
  bakReplaceTitle: [
    'Replace all data?',
    '替换全部数据？',
    'すべてのデータを置き換えますか？',
    '모든 데이터를 바꿀까요?',
  ],
  bakReplaceWarn: [
    'Everything stored in this browser (books, reading positions, tags, bookmarks, thumbnails and settings) will be deleted and cannot be recovered. The original files are not affected.',
    '本浏览器中现有的书目、阅读进度、标签、书签、缩略图和设置都将被删除且无法恢复。原文件不受影响。',
    'このブラウザーに保存されている本・読書位置・タグ・しおり・サムネイル・設定はすべて削除され、元に戻せません。元のファイルには影響しません。',
    '이 브라우저에 저장된 책, 읽기 위치, 태그, 책갈피, 썸네일, 설정이 모두 삭제되며 복구할 수 없습니다. 원본 파일에는 영향이 없습니다.',
  ],
  bakReplaceNow: ['Delete and replace', '删除并替换', '削除して置き換え', '삭제하고 바꾸기'],
  bakMerged: [
    'Import complete: {added} books added, {merged} merged.',
    '导入完成：新增 {added} 本，合并 {merged} 本。',
    '読み込み完了：{added} 冊追加、{merged} 冊統合。',
    '가져오기 완료: {added}권 추가, {merged}권 병합.',
  ],
  bakReplaced: [
    'Import complete: {books} books restored.',
    '导入完成：已恢复 {books} 本书。',
    '読み込み完了：{books} 冊を復元しました。',
    '가져오기 완료: 책 {books}권 복원.',
  ],
  bakRelink: [
    'Reconnect their folders to read imported books.',
    '导入的书需重新关联文件夹后才能阅读。',
    '読み込んだ本はフォルダーを再度関連付けると読めます。',
    '가져온 책은 폴더를 다시 연결해야 읽을 수 있습니다.',
  ],
});
const DONE = 'mv-backup-result' satisfies keyof SessionSchema;
export const types: FileTypeFilter[] = [{ description: 'HiBako backup', accept: { 'application/json': ['.json'] } }];
const size = (n: number | undefined): string =>
  typeof n !== 'number' || !Number.isFinite(n)
    ? '?'
    : n < 1024
      ? n + ' B'
      : n < 1048576
        ? (n / 1024).toFixed(1) + ' KB'
        : n < 1073741824
          ? (n / 1048576).toFixed(1) + ' MB'
          : (n / 1073741824).toFixed(2) + ' GB';
async function exportData(ctx: Ctx): Promise<void> {
  const d = new Date(),
    name = `hibako-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  const target = await ctx.host.files.beginSave(name, types);
  if (!target) return;
  sayKey('bakExporting', 120000);
  const out = await exportBackup(storage().library);
  await target.write(out.blob);
  say(ctx.fmt('bakExported', { books: out.books, thumbs: out.thumbs }));
}

type ImportMode = 'merge' | 'replace';
function ask(ctx: Ctx, data: BackupData): Promise<ImportMode | null> {
  const { make, t } = ctx,
    d = make('dialog', 'bak-ask');
  d.setAttribute('aria-labelledby', 'bakAskTitle');
  document.body.append(d);
  const date = new Date(data.exported),
    when = isNaN(date.getTime()) ? '?' : date.toLocaleString(ctx.lang);
  const button = (key: string, cls: string, fn: () => void) => {
    const b = make('button', cls, t(key));
    b.type = 'button';
    b.onclick = fn;
    return b;
  };
  return new Promise((resolve) => {
    let result: ImportMode | null = null;
    const done = (v: ImportMode) => {
      result = v;
      d.close();
    };
    function step(warn: boolean): void {
      const { head, sync } = dialogHeader({ id: 'bakAskTitle', onClose: () => d.close() }),
        body = make('div', 'bak-body scroll-grid'),
        acts = make('div', 'bak-actions');
      sync(t(warn ? 'bakReplaceTitle' : 'bakAskTitle'));
      if (warn) {
        const p = make('p', 'bak-warn');
        p.append(ctx.icon('alert'), make('span', '', t('bakReplaceWarn')));
        body.append(p);
        acts.append(
          button('bakBack', '', () => step(false)),
          button('bakReplaceNow', 'danger', () => done('replace')),
        );
      } else {
        const sum = make(
            'p',
            'bak-summary',
            ctx.fmt('bakSummary', { books: data.books.length, thumbs: data.thumbs.length, date: when }),
          ),
          note = moreTip(),
          replace = button('bakReplace', 'danger', () => step(true)),
          merge = button('bakMerge', 'primary', () => done('merge'));
        setLabel(note, t('bakNote'));
        sum.append(note);
        body.append(sum);
        replace.dataset.tip = t('bakReplaceHint');
        merge.dataset.tip = t('bakMergeHint');
        acts.append(
          button('cancel', '', () => d.close()),
          replace,
          merge,
        );
      }
      d.replaceChildren(head, body, acts);
      (warn ? (acts.firstChild as HTMLElement) : (acts.lastChild as HTMLElement)).focus();
    }
    onClosed(d, () => {
      d.remove();
      resolve(result);
    });
    step(false);
    d.showModal();
  });
}
const READ = 5000;
function imageReader(ctx: Ctx) {
  let dir: ReturnType<Ctx['host']['data']['images']> | null = null;
  return checkedImages({
    async read(name) {
      const imgs = await (dir ??= withTimeout(ctx.host.data.images(), READ));
      return imgs ? withTimeout(imgs.read(name), READ) : null;
    },
  });
}
export async function readBackup(ctx: Ctx, file: File, images = imageReader(ctx)): Promise<BackupData | null> {
  try {
    const data = await parse(file, images.read);
    if (images.omitted && !(await ctx.confirm(ctx.fmt('autoBakMissing', { count: images.omitted })))) return null;
    return data;
  } catch (e) {
    if (e instanceof BackupError) {
      sayKey(e.key, 8000);
      return null;
    }
    throw e;
  }
}
async function importData(ctx: Ctx): Promise<void> {
  const file = await ctx.host.files.openFile(types);
  const data = file && (await readBackup(ctx, file));
  if (data) await importBackup(ctx, data);
}
export async function importBackup(ctx: Ctx, data: BackupData): Promise<void> {
  const mode = await ask(ctx, data);
  if (!mode) return;
  sayKey('bakImporting', 120000);
  await runRestore(ctx, { mode, data }, ({ counts }) => {
    const result: SessionSchema['mv-backup-result'] =
      mode === 'merge'
        ? ['bakMerged', counts, counts.added > 0]
        : ['bakReplaced', { books: counts.added }, counts.added > 0];
    storage().session.set(DONE, JSON.stringify(result));
  });
}

const USAGE_TTL = 60000;
interface UsageCache {
  at: number;
  read: Promise<[number, QuotaInfo | null]>;
}
let usageCache: UsageCache | null = null;
const readUsage = (ctx: Ctx): Promise<[number, QuotaInfo | null]> =>
  usageCache && Date.now() - usageCache.at < USAGE_TTL
    ? usageCache.read
    : (usageCache = {
        at: Date.now(),
        read: Promise.all([storage().thumbs.count(), ctx.host.system.quota()]).catch((e) => {
          usageCache = null;
          throw e;
        }),
      }).read;
export function storageUsage(ctx: Ctx, row: HTMLElement): SettingContent {
  const { make, t } = ctx,
    text = make('div', 'set-text'),
    value = make('span', 'bak-usage', '…');
  const label = make('span', 'set-label'),
    counts = make('small');
  text.append(label, counts);
  row.append(text, value);
  return visibleRead(
    () => readUsage(ctx),
    (data, failed) => {
      const [thumbs, est] = data ?? ['…', null];
      label.textContent = t('bakStorage');
      counts.textContent = ctx.fmt('bakCounts', { books: ctx.books.size, thumbs });
      value.textContent = est
        ? ctx.fmt('bakUsage', {
            used: size(est.usage),
            quota: size(est.quota),
            p: est.quota ? Math.round(((est.usage ?? NaN) / est.quota) * 100) : 0,
          })
        : data || failed
          ? ''
          : '…';
    },
  );
}
function fileRow(ctx: Ctx, row: HTMLElement): SettingContent {
  const { make, t } = ctx,
    text = make('div', 'set-text'),
    name = make('span', 'set-label'),
    more = moreTip(),
    out = settingAction('bak-export', 'bakExport', 'upload', () => guardTask(ctx.host.windows.locks, exportData(ctx))),
    into = settingAction('bak-import', 'bakImport', 'download', () => importData(ctx));
  text.append(name, more);
  row.append(text, out.el, into.el);
  return {
    sync() {
      name.textContent = t('bakFile');
      setLabel(more, t('bakFileMore'));
      out.sync();
      into.sync();
    },
  };
}
export function install(ctx: Ctx): void {
  try {
    const done = storage().session.get(DONE);
    storage().session.remove(DONE);
    if (done) {
      const [key, vars, relink] = JSON.parse(done);
      setTimeout(() => say(ctx.fmt(key, vars) + (relink ? ' ' + ctx.t('bakRelink') : ''), 8000), 300);
    }
  } catch {}
  ctx.settings.push(
    { id: 'bakFile', group: 'stoAuto', panel: 'storage', type: 'custom', render: fileRow },
    {
      id: 'bakClear',
      group: 'stoClear',
      panel: 'storage',
      type: 'button',
      label: 'bakClear',
      more: 'bakClearHint',
      action: 'bakClearBtn',
      icon: 'trash',
      danger: true,
      run: async () => {
        await ctx.actions.clear();
      },
    },
  );
}
