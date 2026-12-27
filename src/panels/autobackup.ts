import { extend } from '../core/lang.ts';
import { storage } from '../core/store.ts';
import { imageSum } from '../core/backup.ts';
import { inline } from '../core/backupEncode.ts';
import { prefix } from '../core/prefs.ts';
import { parseStoredReadingPosKey } from '../core/readingPositions.ts';
import { keepKind } from '../core/thumbkeys.ts';
import { createAutoBackup, SOON } from '../core/autobackup.ts';
import type { AutoEntry } from '../core/autobackup.ts';
import { snapshotId } from '../core/autobackupFiles.ts';
import type { AutoKind } from '../core/autobackupFiles.ts';
import type { BackupOutcome } from '../types/autobackup.ts';
import { idle } from '../core/async.ts';
import { dialogHeader, onClosed } from '../ui/dialog.ts';
import { make, icon, say, sayKey, setLabel } from '../ui/dom.ts';
import { t, fmt } from '../core/locale.ts';
import { backupBusy, backupFailure, backupProgress } from './backupProgress.ts';
import { toggle } from './toggle.ts';
import { visibleRead } from './visibleRead.ts';
import { bindAction, settingAction } from './settingAction.ts';
import { importBackup, readBackup, types } from './backup.ts';
import type { Ctx } from '../types/ctx.ts';
declare const __MV_VERSION__: string;

extend({
  autoBackup: ['Back up automatically', '自动备份', '自動でバックアップ', '자동으로 백업'],
  autoBackupMore: [
    'Saves a backup to the storage location shortly after changes.\n\nIncluded: books, bookmarks, tags, settings, reading positions, usage statistics, and the pictures of bookmarks, covers and videos.\n\nKept: one per day for the last 14 days, plus the last 5 each from before updates, before imports and from “Back up and clear”.\n\nNot included: remembered archive passwords.',
    '有改动后自动保存一份到存储位置。\n\n包含：书目、书签、标签、设置、阅读位置、使用统计，以及书签、封面和视频的图。\n\n保留：最近 14 天每天一份；升级前、导入前和选择「备份并清除」时的各最近 5 份。\n\n不含：记住的压缩包密码。',
    '変更のあと、保存場所にバックアップを自動で保存します。\n\n含むもの：本・しおり・タグ・設定・読書位置・利用統計と、しおり・表紙・動画の画像。\n\n残す数：直近 14 日分を 1 日 1 つ。更新前・読み込み前・「バックアップして消去」を選んだときのものは各 5 つまで。\n\n含まないもの：記憶した圧縮ファイルのパスワード。',
    '변경 후 저장 위치에 백업을 자동으로 저장합니다.\n\n포함: 책, 책갈피, 태그, 설정, 읽기 위치, 사용 통계와 책갈피·표지·동영상의 이미지.\n\n보관: 최근 14일 동안 하루 하나씩. 업데이트 전, 가져오기 전, ‘백업 후 지우기’ 선택 시의 백업은 각각 최근 5개.\n\n제외: 기억한 압축 파일 비밀번호.',
  ],
  autoBakLast: ['Latest backup', '最近一次', '最新のバックアップ', '최근 백업'],
  autoBakAt: ['{date} · {books} books', '{date} · {books} 本书', '{date} · {books} 冊', '{date} · 책 {books}권'],
  autoBakBooks: [
    '{date} · {books} books · {size}',
    '{date} · {books} 本书 · {size}',
    '{date} · {books} 冊 · {size}',
    '{date} · 책 {books}권 · {size}',
  ],
  autoBakNone: ['None yet', '还没有', 'まだありません', '아직 없음'],
  autoBakTried: [
    'Last attempt {date}: {why}',
    '上次尝试 {date}：{why}',
    '前回の試行 {date}：{why}',
    '마지막 시도 {date}: {why}',
  ],
  autoBakOff: ['Off', '已关闭', 'オフ', '꺼짐'],
  autoBakNo: [
    'Not available in this browser',
    '这个浏览器不支持',
    'このブラウザーでは使えません',
    '이 브라우저에서는 쓸 수 없음',
  ],
  autoBakNoLock: [
    'Automatic backup needs browser locks. Export a file instead.',
    '浏览器不支持备份所需的互斥锁，请改用导出备份。',
    '自動バックアップに必要なロックが使えません。ファイルに書き出してください。',
    '자동 백업에 필요한 잠금을 사용할 수 없습니다. 파일로 내보내세요.',
  ],
  autoBakPartial: [
    'Latest backup saved. The daily backup or rotation will be retried.',
    '最新备份已保存，每日备份或轮换将重试。',
    '最新のバックアップを保存しました。日別保存または整理を再試行します。',
    '최신 백업을 저장했습니다. 일별 백업 또는 정리를 다시 시도합니다.',
  ],
  autoBakIncomplete: [
    'Not saved: {count} pictures are missing or unreadable.',
    '未另存：有 {count} 张图缺失或无法读取。',
    '画像を {count} 件読み込めないため保存しませんでした。',
    '이미지 {count}개를 읽을 수 없어 저장하지 않았습니다.',
  ],
  autoBakNow: ['Back up now', '立即备份', 'バックアップ', '지금 백업'],
  autoBakDone: ['Backed up', '已备份', 'バックアップしました', '백업했습니다'],
  autoBakRestore: ['Restore', '恢复', '復元', '복원'],
  autoBakListTitle: ['Restore a backup', '恢复备份', 'バックアップの復元', '백업 복원'],
  autoBakEmpty: [
    'No automatic backups yet.',
    '还没有自动备份。',
    '自動バックアップはまだありません。',
    '자동 백업이 아직 없습니다.',
  ],
  autoBakSave: ['Save as file', '另存为文件', 'ファイルとして保存', '파일로 저장'],
  autoBakKindLatest: ['Latest', '最新', '最新', '최신'],
  autoBakKindDay: ['Daily', '每日', '日ごと', '일별'],
  autoBakKindUpgrade: ['Before update', '升级前', '更新前', '업데이트 전'],
  autoBakKindImport: ['Before import', '导入前', '読み込み前', '가져오기 전'],
  autoBakKindClear: ['Before clearing', '清除前', '消去前', '지우기 전'],
  autoBakKindShrink: ['Before books dropped', '书数骤减前', '本の数が急減する前', '책 수 급감 전'],
  autoBakFound: [
    'This folder has automatic backups (latest: {date}, {books} books). Restore from one?',
    '这个文件夹里有自动备份（最新一份：{date}，{books} 本书）。要从中恢复吗？',
    'このフォルダーには自動バックアップがあります（最新：{date}、{books} 冊）。復元しますか？',
    '이 폴더에 자동 백업이 있습니다(최신: {date}, 책 {books}권). 복원할까요?',
  ],
  autoBakFoundOk: ['Choose a backup', '选择备份', 'バックアップを選ぶ', '백업 선택'],
});

const KIND: Record<AutoKind, string> = {
  latest: 'autoBakKindLatest',
  day: 'autoBakKindDay',
  upgrade: 'autoBakKindUpgrade',
  restore: 'autoBakKindImport',
  clear: 'autoBakKindClear',
  shrink: 'autoBakKindShrink',
};
const START = 10_000;
const mb = (n: number) => (n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
const lateKey = (key: string) =>
  parseStoredReadingPosKey(key) !== null || key === prefix + 'last' || key === prefix + 'play';
export function install(ctx: Ctx): void {
  const host = ctx.host.data,
    on = () => ctx.get('autoBackup') !== false;
  let refreshStatus: (() => void) | undefined;
  const refresh = () => refreshStatus?.();
  const locks = ctx.host.windows.locks,
    { library } = storage();
  const background = async () => {
    await ctx.disk.turn();
    await idle();
  };
  const engine = createAutoBackup({
    locks,
    session: (write) => host.backupSession(write),
    version: __MV_VERSION__,
    now: Date.now,
    background,
    yieldTask: () => new Promise((resolve) => setTimeout(resolve, 0)),
    current: () => !storage().isFrozen(),
    library,
    enabled: on,
    settled: refresh,
  });
  const touch = engine.touch;
  const flush = () => {
    if (engine.pending()) void engine.flush();
  };
  setTimeout(async () => {
    if (!on() || !locks) return;
    await background();
    await engine.run({ kind: 'check' });
  }, START);
  setInterval(async () => {
    if (!on() || !locks || !ctx.disk.owner || ctx.host.windows.isHidden() || engine.pending()) return;
    await background();
    if (!engine.pending()) void engine.flush();
  }, SOON);
  function report(out: BackupOutcome) {
    if (out.status === 'published' || out.status === 'unchanged') {
      sayKey(out.warnings?.some((stage) => stage !== 'index') ? 'autoBakPartial' : 'autoBakDone');
    } else sayKey(backupFailure(out), 6000);
  }

  let observed = -1,
    urgent = false;
  library.onCommit(({ backupRevision }, keys) => {
    if (backupRevision <= observed) return;
    observed = backupRevision;
    touch(urgent || keys.some((key) => !lateKey(key)) ? 'soon' : 'late');
    urgent = false;
  });
  function prioritize() {
    if (engine.pending()) touch('soon');
    else urgent = true;
  }
  storage().onWrite((store, method, key) => {
    if (!engine.pending()) return;
    const kind = store === 'thumbs' && typeof key === 'string' ? keepKind(key) : null;
    if (method !== 'put' || kind === 'custom' || kind === 'bm') touch('soon');
  });
  ctx.on('books', prioritize);
  ctx.on('marks', prioritize);
  storage().onResume(engine.recheck);
  host.onChange(() => {
    engine.recheck();
    refresh();
  });
  ctx.host.windows.onPageHide(flush);

  toggle(ctx, {
    id: 'autoBackup',
    group: 'stoAuto',
    panel: 'storage',
    label: 'autoBackup',
    more: 'autoBackupMore',
    apply(v) {
      if (v) engine.recheck();
      else engine.cancel();
      refresh();
    },
  });
  const when = (at: number) => (Number.isFinite(at) ? new Date(at).toLocaleString(ctx.lang) : '?');
  function statusRow(_: Ctx, row: HTMLElement) {
    const text = make('div', 'set-text'),
      title = make('span', 'set-label'),
      status = make('small', 'ab-status'),
      failure = make('small', 'ab-failure');
    text.append(title, status, failure);
    let location: string | null = null;
    const why = () => (!on() ? t('autoBakOff') : !locks ? t('autoBakNoLock') : location);
    const now = settingAction('ab-now', 'autoBakNow', 'download', () => ctx.autoBackup.run(), why),
      restore = settingAction(
        'ab-restore',
        'autoBakRestore',
        'history',
        () => listDialog(),
        () => location,
      );
    row.append(text, now.el, restore.el);
    return visibleRead(
      async () => {
        const [s, list] = await Promise.all([host.state(), on() ? engine.list() : []]);
        const latest = list.find((e) => e.kind === 'latest'),
          p = await latest?.peek();
        return { s, at: p?.exported ?? latest?.at, count: p?.count };
      },
      (value, failed) => {
        const s = value?.s;
        location = failed
          ? t('dataDirFailed')
          : !s
            ? '…'
            : s === 'granted' || s === 'opfs'
              ? null
              : t(s === 'prompt' ? 'autoBakLocked' : 'autoBakNo');
        title.textContent = t('autoBakLast');
        now.sync();
        restore.sync();
        status.textContent =
          why() ??
          (value?.at != null
            ? fmt('autoBakAt', { date: when(value.at), books: value.count ?? '?' })
            : t('autoBakNone'));
        const bad = why() ? null : engine.failure();
        failure.hidden = !bad;
        failure.textContent = bad && fmt('autoBakTried', { date: when(bad.at), why: t(backupFailure(bad.out)) });
      },
      (update) => {
        refreshStatus = update;
        return () => {
          refreshStatus = undefined;
        };
      },
    );
  }
  ctx.settings.push({ id: 'autoBakStatus', group: 'stoAuto', panel: 'storage', type: 'custom', render: statusRow });

  async function listDialog(): Promise<void> {
    const list: AutoEntry[] | null = await engine.list().catch(() => null);
    if (!list) return sayKey('dataDirFailed');
    const d = make('dialog', 'bak-ask ab-list'),
      { head, sync } = dialogHeader({ id: 'autoBakListTitle', onClose: () => d.close() }),
      body = make('div', 'bak-body scroll-grid'),
      rows = make('div', 'set-list f-group');
    d.setAttribute('aria-labelledby', 'autoBakListTitle');
    sync(t('autoBakListTitle'));
    if (!list.length) body.append(make('p', 'bak-summary', t('autoBakEmpty')));
    for (const e of list) {
      const row = make('div', 'set-row ab-item'),
        text = make('div', 'set-text'),
        info = make('small', '', when(e.at) + ' · ' + mb(e.size));
      row.dataset.name = e.name;
      text.append(make('span', 'set-label', t(KIND[e.kind])), info);
      void e.peek().then((p) => {
        if (p?.count != null)
          info.textContent = fmt('autoBakBooks', { date: when(e.at), books: p.count, size: mb(e.size) });
      });
      const save = make('button', 'icon-btn ab-save');
      setLabel(save, t('autoBakSave'));
      save.append(icon('export'));
      bindAction(save, async () => {
        const target = await ctx.host.files.beginSave('hibako-backup-' + e.name, types);
        if (!target) return;
        const { file, images } = await e.read();
        if (!(await e.peek())) return sayKey('bakInvalid');
        const saved = await inline(file, images.read);
        if (!saved.blob) return say(fmt('autoBakIncomplete', { count: saved.omitted }));
        await target.write(saved.blob);
      });
      const go = settingAction('ab-go', 'autoBakRestore', 'history', async () => {
        const { file, images } = await e.read(),
          data = await readBackup(ctx, file, images);
        if (!data) return;
        d.close();
        await importBackup(ctx, data);
      });
      row.append(text, save, go.el);
      rows.append(row);
    }
    if (list.length) body.append(rows);
    const acts = make('div', 'bak-actions'),
      close = make('button', '', t('close'));
    close.type = 'button';
    close.onclick = () => d.close();
    acts.append(close);
    d.append(head, body, acts);
    document.body.append(d);
    await new Promise<void>((resolve) => {
      onClosed(d, () => {
        d.remove();
        resolve();
      });
      d.showModal();
    });
  }

  ctx.autoBackup = {
    async snapshot(kind, snapshot, token) {
      if (!snapshot || !token) return { status: 'failed', stage: 'capture', reason: 'stale' };
      if (snapshot.userData.get('mv2:autoBackup') === 'false') return { status: 'disabled', stage: 'lock' };
      const id = snapshotId(Date.now(), await imageSum(new Blob([token, ':', String(snapshot.revision)])));
      return engine.run({ kind, id, snapshot });
    },
    async offer() {
      const latest = (await engine.list().catch(() => [])).find((e) => e.kind === 'latest'),
        p = latest && (await latest.peek());
      if (!latest || !p) return;
      if (
        await ctx.confirm(fmt('autoBakFound', { date: when(p.exported), books: p.count }), {
          ok: t('autoBakFoundOk'),
        })
      )
        await listDialog();
    },
    async run() {
      if (backupBusy()) return { status: 'cancelled', stage: 'lock' };
      const progress = backupProgress(true);
      try {
        const out = await engine.run({ kind: 'now' });
        report(out);
        return out;
      } finally {
        progress.close();
      }
    },
    restore: () => listDialog(),
  };
}
