import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import { readingPositions } from '../core/readingPositions.ts';
import type { WriteFolder } from '../types/platform.ts';
import type { BookPlan, ExportForm, ExportNaming } from '../core/exportplan.ts';
import type { ExportJob, ExportOutcome, ExportProgress, ExportResult, SliceReason } from '../core/exportrun.ts';
import type { FixedName, NameRules } from '../core/filename.ts';
import { extend } from '../core/lang.ts';
import { t, fmt } from '../core/locale.ts';
import { PACK_EXT, notesOf, originBooks, planBook, sizeText } from '../core/exportplan.ts';
import { drainPendingEdits, storage } from '../core/store.ts';
import { guardTask } from '../core/tasklock.ts';
import { exportBooks } from '../core/exportrun.ts';
import { fixName, rulesFor } from '../core/filename.ts';
import { make, icon, say, sayKey, setLabel } from '../ui/dom.ts';
import { backdropClose, dialogHeader, onClosed } from '../ui/dialog.ts';
import { moreTip, seg, toggle } from '../ui/form.ts';
import { fileName } from '../ui/names.ts';
import { bookName } from '../ui/virtmark.ts';
import { zipWriter } from '../pack/zipwrite.ts';
import { sliceMedia } from '../media/slice.ts';
import type { RepointReport } from './repoint.ts';
import { install as installRepoint, repoint } from './repoint.ts';

declare const __MV_VERSION__: string;

extend({
  exportMenu: ['Export', '导出', 'エクスポート', '내보내기'],
  bulkExport: ['Export', '导出', 'エクスポート', '내보내기'],
  exportTitleOne: ['Export a book', '导出 1 本书', '1 冊をエクスポート', '책 1권 내보내기'],
  exportTitle: ['Export {n} books', '导出 {n} 本书', '{n} 冊をエクスポート', '책 {n}권 내보내기'],
  exportAs: ['Export as', '导出为', 'エクスポート形式', '내보내기 형식'],
  exportAsHint: [
    'An archive is a .zip that only bundles the files, without compressing them.',
    '压缩包为 .zip，只打包、不压缩。',
    'アーカイブは .zip で、まとめるだけで圧縮はしません。',
    '압축 파일은 .zip이며, 묶기만 하고 압축하지는 않습니다.',
  ],
  exportCbz: ['Archive', '压缩包', 'アーカイブ', '압축 파일'],
  exportGo: ['Export', '导出', 'エクスポート', '내보내기'],
  exportNoteMissing: ['{n} will be skipped', '跳过 {n} 本', '{n} 冊をスキップ', '{n}권 건너뜀'],
  exportNoteEnc: ['No password on copies', '副本无密码', 'コピーはパスワードなし', '사본에 암호 없음'],
  exportNoteEncTip: [
    'Encrypted archives: the exported copies have no password protection.',
    '加密压缩包：导出的副本没有密码保护。',
    '暗号化されたアーカイブ：エクスポートしたコピーにはパスワード保護がありません。',
    '암호화된 압축 파일: 내보낸 사본에는 암호 보호가 없습니다.',
  ],
  exportNoteLocked: ['Password needed', '需要密码', 'パスワードが必要', '암호 필요'],
  exportNoteLockedTip: [
    'Locked archives: you will be asked for the password first; books left locked are skipped.',
    '锁着的压缩包：开始前会询问密码，没有解锁的书将跳过。',
    'ロックされたアーカイブ：開始前にパスワードを尋ねます。解除しなかった本はスキップします。',
    '잠긴 압축 파일: 시작하기 전에 암호를 묻습니다. 잠금을 풀지 않은 책은 건너뜁니다.',
  ],
  exportNote4g: ['Over 4 GB', '超过 4 GB', '4 GB 超', '4GB 초과'],
  exportNote4gTip: [
    'FAT32 drives and older unzip tools cannot handle archives this large.',
    'FAT32 格式的盘与旧的解压软件处理不了这么大的压缩包。',
    'FAT32 のドライブや古い解凍ソフトはこの大きさのアーカイブを扱えません。',
    'FAT32 드라이브와 오래된 압축 해제 프로그램은 이렇게 큰 압축 파일을 다루지 못합니다.',
  ],
  exportNoteMedia: ['Large files', '含大文件', '大きなファイルあり', '큰 파일 포함'],
  exportNoteMediaTip: [
    'Unzipping with other apps needs the same amount of free space again; reading here is not affected.',
    '用其他软件解压需要同样大小的额外空间；只在本应用里看则不受影响。',
    'ほかのソフトで解凍すると同じ大きさの空き容量がさらに必要です。このアプリで読むだけなら影響しません。',
    '다른 프로그램으로 압축을 풀면 같은 크기의 여유 공간이 더 필요합니다. 이 앱에서만 보면 영향이 없습니다.',
  ],
  exportNoteRange: ['Clipped media', '含截取媒体', '切り出しメディアあり', '잘라낸 미디어 포함'],
  exportNoteRangeTip: [
    'In collections, clipped media are cut into new files without re-encoding, at the nearest keyframes. Other players may show a few extra seconds.\n\nFormats that can’t be cut are copied whole, with the time ranges kept in the book’s .hib file.',
    '收藏夹里截取了时间范围的媒体会剪成新文件，不转码；起止落在最近的关键帧，在其他播放器里可能多出几秒。\n\n不能剪的格式整个文件复制，范围记在书的 .hib 存档里。',
    'コレクションで時間範囲を切り出したメディアは、再エンコードせず最寄りのキーフレームで新しいファイルに切り出します。他のプレーヤーでは前後に数秒はみ出すことがあります。\n\n切り出せない形式はファイル全体をコピーし、範囲は本の .hib ファイルに記録します。',
    '컬렉션에서 시간 범위를 자른 미디어는 재인코딩 없이 가장 가까운 키프레임에서 잘라 새 파일로 만듭니다. 다른 플레이어에서는 앞뒤로 몇 초 더 재생될 수 있습니다.\n\n자를 수 없는 형식은 파일 전체를 복사하고, 범위는 책의 .hib 파일에 기록합니다.',
  ],
  exportNotePages: ['{n} files will be skipped', '跳过 {n} 个文件', '{n} ファイルをスキップ', '파일 {n}개 건너뜀'],
  exportMoreBooks: ['and {n} more', '等 {n} 本', 'ほか {n} 冊', '외 {n}권'],
  exportNamesHint: ['Titles to be changed', '将改写书名', '書名を変更します', '제목을 바꿉니다'],
  exportNamesTip: [
    'These titles contain characters that file names here cannot use.',
    '这些书名含有文件名不能用的字符。',
    'ファイル名に使えない文字を含む書名です。',
    '파일 이름에 쓸 수 없는 문자가 있는 제목입니다.',
  ],
  exportRename: ['Rename and export', '改名并导出', '変更して書き出す', '바꾸고 내보내기'],
  exportPreparing: ['Preparing…', '正在准备…', '準備しています…', '준비하는 중…'],
  exportDone: ['Books exported: {n}', '已导出 {n} 本', '{n} 冊をエクスポートしました', '책 {n}권을 내보냈습니다'],
  exportDoneFail: [
    'Books exported: {ok}; failed: {fail}',
    '已导出 {ok} 本，失败 {fail} 本',
    '{ok} 冊をエクスポート、{fail} 冊は失敗',
    '{ok}권 내보냄, {fail}권 실패',
  ],
  exportDoneCancel: [
    'Cancelled; books exported: {ok}',
    '已取消，已导出 {ok} 本',
    'キャンセルしました（{ok} 冊はエクスポート済み）',
    '취소함, {ok}권 내보냄',
  ],
  exportFailed: ['Failed', '失败', '失敗', '실패'],
  exportNotDone: ['Not exported', '未导出', '未エクスポート', '내보내지 않음'],
  exportRenamed: ['Renamed', '已改名', '名前を変更', '이름 바꿈'],
  exportSkipped: ['Missing files skipped', '已跳过', 'スキップ', '건너뜀'],
  exportSkippedN: ['{n} files', '{n} 个文件', '{n} 個', '파일 {n}개'],
  exportUncut: ['Copied whole', '未剪切', 'カットなし', '자르지 않음'],
  exportUncutRow: ['{file}: {why}', '{file}：{why}', '{file}: {why}', '{file}: {why}'],
  exportUncutFormat: ['Format can’t be cut', '格式不支持', '非対応の形式', '지원하지 않는 형식'],
  exportUncutSubtitles: ['Embedded subtitles', '含内挂字幕', '内蔵字幕あり', '내장 자막 있음'],
  exportUncutChapters: ['Has chapters', '含章节', 'チャプターあり', '챕터 있음'],
  exportUncutTracks: ['Unsupported tracks', '含其他轨道', '非対応のトラックあり', '지원하지 않는 트랙 있음'],
  exportUncutError: ['Cutting failed', '剪切出错', 'カット失敗', '자르기 실패'],
  exportPackHint: [
    'Keep each .zip together with the .hib file of the same name when moving or renaming it.',
    '压缩包与同名的 .hib 文件要一起移动、一起改名。',
    '.zip と同じ名前の .hib ファイルは、移動・名前の変更をいっしょに行ってください。',
    '.zip와 같은 이름의 .hib 파일은 함께 옮기고 함께 이름을 바꾸세요.',
  ],
  exportFinish: ['Done', '完成', '完了', '완료'],
  exportNaming: ['Rename', '重命名', '名前を付け直す', '이름 바꾸기'],
  exportNamingHint: [
    'On: files become 01, 02… in reading order.\nOff: names are kept; numbers are added only where the page order would otherwise change.',
    '开启：按阅读顺序改为 01、02……\n关闭：保持原名，仅在页序会乱时加序号。',
    'オン：読む順に 01、02… とします。\nオフ：元の名前のまま。ページ順が崩れる場合だけ番号を付けます。',
    '켜기: 읽는 순서대로 01, 02…로 바꿉니다.\n끄기: 원래 이름을 유지하고 페이지 순서가 바뀔 때만 번호를 붙입니다.',
  ],
  exportVolumes: ['Keep volumes', '保留分卷', '巻を保持', '권 유지'],
  exportVolumesHint: [
    'Each volume keeps its own folder. When off, everything goes into one folder and the volume divisions are lost.',
    '每卷各放一个文件夹；关闭后全部平铺到一起，分卷划分将丢失。',
    '巻ごとにフォルダーを分けます。オフにするとすべて 1 つのフォルダーに並び、巻の区切りは失われます。',
    '권마다 폴더를 따로 둡니다. 끄면 모두 한 폴더에 놓이고 권 구분이 사라집니다.',
  ],
  exportChanged: ['{n} changed', '{n} 项改动', '{n} 件変更', '{n}개 변경'],
  exportPreviewNumbered: [
    '{n} books get numbered names',
    '{n} 本将加序号',
    '{n} 冊に番号が付きます',
    '{n}권에 번호가 붙습니다',
  ],
  exportPreviewMoved: [
    '{n} books get reorganized folders',
    '{n} 本的文件夹结构将调整',
    '{n} 冊のフォルダー構成が変わります',
    '{n}권의 폴더 구성이 바뀝니다',
  ],
  exportPreviewSeq: [
    '{n} books are renamed in reading order',
    '{n} 本将按阅读顺序重命名',
    '{n} 冊を読む順に付け直します',
    '{n}권을 읽는 순서대로 바꿉니다',
  ],
  exportRepoint: ['Use right away', '立即启用', 'すぐに使う', '바로 사용'],
  exportRepointHint: [
    'After exporting, books in your library switch to the exported package, keeping bookmarks, tags and progress.\n\nThe original files are left untouched; delete them yourself if you like.',
    '导出后，库里的书改用导出的文件包，书签、标签、进度都保留。\n\n原文件不动，可自行删除。',
    'エクスポート後、ライブラリの本はエクスポートしたパッケージを使うようになり、しおり・タグ・進行状況は残ります。\n\n元のファイルは変更しません。不要なら自分で削除できます。',
    '내보낸 뒤 서고의 책이 내보낸 패키지를 사용하며 책갈피·태그·진행 상황은 유지됩니다.\n\n원본 파일은 건드리지 않으니 필요 없으면 직접 삭제하세요.',
  ],
  exportRepointing: ['Switching…', '正在启用…', '切り替え中…', '전환하는 중…'],
  exportRepointed: ['In use', '已启用', '使用中', '사용 중'],
  exportWasAt: ['Was: {at}', '原位置：{at}', '元の場所：{at}', '원래 위치: {at}'],
  exportWasVirtual: ['Now an ordinary book', '已成为普通书', '通常の本になりました', '일반 책이 되었습니다'],
  exportRepointKept: ['Not switched', '未启用', '未使用', '사용 안 함'],
  exportKeptLoose: [
    'Loose files are shared by the whole app and cannot switch to the new package',
    '零散文件集由整个应用共用，不能改用新文件包',
    '個別ファイルはアプリ全体で共有されるため、新しいパッケージに切り替えできません',
    '낱개 파일은 앱 전체에서 공유되므로 새 패키지로 전환할 수 없습니다',
  ],
  exportKeptPartial: [
    'Some files were missing',
    '有找不到的文件',
    '見つからないファイルがありました',
    '찾을 수 없는 파일이 있음',
  ],
  exportKeptFail: [
    'The new package could not be read',
    '读不了新文件包',
    '新しいパッケージを読み込めませんでした',
    '새 패키지를 읽을 수 없음',
  ],
  exportCleanHint: [
    'The original files are still where they were; delete them yourself if you no longer need them.',
    '原文件仍在原位置，不再需要的可自行删除。',
    '元のファイルは元の場所に残っています。不要なら自分で削除してください。',
    '원본 파일은 원래 위치에 그대로 있습니다. 필요 없으면 직접 삭제하세요.',
  ],
  exportWhyMissing: ['Cannot be found', '找不到', '見つかりません', '찾을 수 없음'],
  exportWhyLocked: ['Not unlocked', '没有解锁', 'ロック解除されていません', '잠금 해제 안 됨'],
  exportWhyCancel: ['Cancelled', '已取消', 'キャンセル', '취소됨'],
  exportWhyRead: ['A file cannot be read', '有文件读不出', '読めないファイルがあります', '읽을 수 없는 파일이 있음'],
  exportWhyWrite: ['Writing was refused', '写入被拒绝', '書き込みが拒否されました', '쓰기가 거부됨'],
  exportWhySpace: ['Not enough disk space', '磁盘空间不足', 'ディスクの空き容量が足りません', '디스크 공간 부족'],
  exportWhyPass: ['Password needed', '需要密码', 'パスワードが必要です', '암호 필요'],
  exportWhyUnsupported: [
    'Exporting is not supported in this browser',
    '这个浏览器不支持导出',
    'このブラウザーはエクスポートに対応していません',
    '이 브라우저는 내보내기를 지원하지 않습니다',
  ],
  exportWhyOther: ['Failed ({e})', '失败（{e}）', '失敗（{e}）', '실패({e})'],
  exportPickFail: [
    'Cannot write to this location',
    '无法写入这个位置',
    'この場所には書き込めません',
    '이 위치에 쓸 수 없습니다',
  ],
});

type Stage = 'setup' | 'names' | 'run' | 'done';
interface Pending {
  book: Book;
  fixed: FixedName;
  raw: string;
}
const WHY: Record<string, string> = {
  NotFoundError: 'exportWhyRead',
  NotReadableError: 'exportWhyRead',
  EncodingError: 'exportWhyRead',
  TimeoutError: 'exportWhyRead',
  NotAllowedError: 'exportWhyWrite',
  SecurityError: 'exportWhyWrite',
  NoModificationAllowedError: 'exportWhyWrite',
  InvalidModificationError: 'exportWhyWrite',
  InvalidStateError: 'exportWhyWrite',
  TypeError: 'exportWhyWrite',
  QuotaExceededError: 'exportWhySpace',
  PasswordError: 'exportWhyPass',
  NotSupportedError: 'exportWhyUnsupported',
};
const exportWhy = (name: string): string => (WHY[name] ? t(WHY[name]) : fmt('exportWhyOther', { e: name }));
const errName = (e: unknown): string => (e instanceof Error || e instanceof DOMException ? e.name : '') || 'Error';

let ctx: Ctx | null = null;
let ui: ReturnType<typeof build> | null = null;
let stage: Stage = 'setup',
  books: Book[] = [],
  rules: NameRules = 'windows',
  plans = new Map<Book, BookPlan>(),
  formPick: ExportForm = 'cbz',
  swapAfter = false,
  keepVolumes = true,
  naming: ExportNaming = 'keep',
  ctl: AbortController | null = null,
  busy = false,
  choose: ((ok: boolean) => void) | null = null;

function replan(): void {
  const opts = { rules, volumes: keepVolumes, naming };
  plans = new Map(books.filter((b) => !ctx!.expired(b)).map((b) => [b, planBook(b, opts)] as const));
}
const titleOf = (b: Book): string => ctx!.title(b);
const isVirtualBook = (b: Book): boolean => ctx!.virtual.is(b);

function build() {
  const dlg = make('dialog', 'export-box'),
    head = dialogHeader({ id: 'exportTitle', onClose: () => requestClose() }),
    body = make('div', 'ex-body scroll-grid'),
    foot = make('footer');
  dlg.id = 'exportDialog';
  dlg.setAttribute('aria-labelledby', 'exportTitle');
  body.id = 'exportBody';
  foot.id = 'exportActions';
  dlg.append(head.head, body, foot);
  document.body.append(dlg);
  dlg.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    requestClose();
  });
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    requestClose();
  });
  backdropClose(dlg, () => {
    if (stage !== 'run') requestClose();
  });
  onClosed(dlg, () => {
    ctl?.abort();
    choose?.(false);
    choose = null;
    books = [];
    plans = new Map();
  });
  return { dlg, head, body, foot };
}

function requestClose(): void {
  if (!ui) return;
  if (stage === 'run') {
    ctl?.abort();
    return;
  }
  choose?.(false);
  choose = null;
  if (ui.dlg.open) ui.dlg.close();
}

function setStage(next: Stage): void {
  stage = next;
  ui!.dlg.dataset.stage = next;
  const n = books.length;
  ui!.head.sync(n === 1 ? t('exportTitleOne') : fmt('exportTitle', { n }));
}

function button(text: string, fn: () => unknown, cls = ''): HTMLButtonElement {
  const b = make('button', cls, text);
  b.type = 'button';
  b.onclick = () => void Promise.resolve(fn()).catch((e) => say(String(e)));
  return b;
}

function nameEl(tag: 'li' | 'span', b: Book, cls = ''): HTMLElement {
  const el = make(tag, cls);
  bookName(el, titleOf(b), isVirtualBook(b));
  el.dataset.tip = titleOf(b);
  return el;
}

function headline(text: string, tip: string): HTMLParagraphElement {
  const p = make('p', 'ex-sum', text);
  if (tip) {
    const more = moreTip();
    setLabel(more, tip);
    p.append(more);
  }
  return p;
}

function namesOf(list: Book[]): string {
  const head = list.slice(0, 6).map(titleOf).join('\n');
  return list.length > 6 ? head + '\n' + fmt('exportMoreBooks', { n: list.length - 6 }) : head;
}

function drawSetup(): void {
  const { body, foot } = ui!;
  setStage('setup');
  const list = make('ul', 'ex-list scroll-grid f-group'),
    form = make('div', 'f-group'),
    preview = make('span', 'ex-preview'),
    notes = make('div', 'ex-notes');
  list.id = 'exportBooks';
  notes.id = 'exportNotes';
  preview.id = 'exportPreview';
  for (const b of books) list.append(nameEl('li', b));
  const refresh = (): void => {
    replan();
    drawPreview(preview);
    drawNotes(notes);
  };
  const as = seg<ExportForm>({
      label: t('exportAs'),
      more: t('exportAsHint'),
      options: [
        { value: 'folder', label: t('addFolder') },
        { value: 'cbz', label: t('exportCbz') },
      ],
      get: () => formPick,
      set(v) {
        formPick = v;
        drawNotes(notes);
      },
    }),
    names = toggle({
      label: t('exportNaming'),
      more: t('exportNamingHint'),
      get: () => naming === 'seq',
      set(on) {
        naming = on ? 'seq' : 'keep';
        refresh();
      },
    }),
    vols = toggle({
      label: t('exportVolumes'),
      more: t('exportVolumesHint'),
      get: () => keepVolumes,
      set(on) {
        keepVolumes = on;
        refresh();
      },
    }),
    swap = toggle({
      label: t('exportRepoint'),
      more: t('exportRepointHint'),
      get: () => swapAfter,
      set: (on) => (swapAfter = on),
    });
  names.el.id = 'exportNaming';
  vols.el.id = 'exportVolumes';
  swap.el.id = 'exportRepoint';
  names.el.lastElementChild!.before(preview);
  const rows = [as, names, ...([...plans.values()].some((p) => p.volumes) ? [vols] : []), swap];
  for (const r of rows) r.sync();
  form.append(...rows.map((r) => r.el));
  refresh();
  body.replaceChildren(list, form, notes);
  const go = button(t('exportGo'), start, 'primary');
  go.id = 'exportGo';
  foot.replaceChildren(button(t('cancel'), requestClose), go);
}

function drawPreview(box: HTMLElement): void {
  const live = [...plans.values()],
    changed = live.filter((p) => p.changed),
    one = live.length === 1 ? live[0] : null,
    kinds: Array<[string, BookPlan[]]> =
      naming === 'seq'
        ? [['exportPreviewSeq', changed]]
        : [
            ['exportPreviewNumbered', changed.filter((p) => p.numbered)],
            ['exportPreviewMoved', changed.filter((p) => !p.numbered)],
          ],
    lines = one
      ? [...one.samples.map((s) => s.from + ' → ' + s.to), ...(one.changed > one.samples.length ? ['…'] : [])]
      : kinds.filter(([, list]) => list.length).map(([key, list]) => fmt(key, { n: list.length }));
  box.textContent = changed.length ? fmt('exportChanged', { n: one ? one.changed : changed.length }) : '';
  box.dataset.tip = changed.length ? lines.join('\n') : '';
}

function drawNotes(box: HTMLElement): void {
  const live = books.filter((b) => !ctx!.expired(b)),
    missing = books.filter((b) => ctx!.expired(b)),
    notes = new Map(live.map((b) => [b, notesOf(b, plans.get(b)!)] as const)),
    by = (k: 'encrypted' | 'over4g' | 'bigMedia' | 'ranged') => live.filter((b) => notes.get(b)![k]),
    locked = live.filter((b) => originBooks(b).some((o) => ctx!.packPass.locked(o))),
    skipped = live.reduce((n, b) => n + notes.get(b)!.skipped, 0),
    note = (key: string, n: number, tip: string, zip = false): HTMLElement[] => {
      if (!n) return [];
      const el = make('span', 'flag is-warn');
      el.dataset.note = key;
      el.append(icon('alert'), fmt(key, { n }));
      if (tip) el.dataset.tip = tip;
      if (zip && formPick !== 'cbz') el.style.visibility = 'hidden';
      return [el];
    },
    about = (key: string, tip: string, list: Book[], zip = false): HTMLElement[] =>
      note(key, list.length, t(tip) + (books.length > 1 ? '\n\n' + namesOf(list) : ''), zip);
  box.replaceChildren(
    ...note('exportNoteMissing', missing.length, t('exportWhyMissing') + '\n' + namesOf(missing)),
    ...note('exportNotePages', skipped, t('exportWhyMissing')),
    ...about('exportNoteLocked', 'exportNoteLockedTip', locked),
    ...about('exportNoteEnc', 'exportNoteEncTip', by('encrypted')),
    ...about('exportNoteRange', 'exportNoteRangeTip', by('ranged')),
    ...about('exportNote4g', 'exportNote4gTip', by('over4g'), true),
    ...about('exportNoteMedia', 'exportNoteMediaTip', by('bigMedia'), true),
  );
  box.hidden = !box.firstChild;
}

async function start(): Promise<void> {
  if (busy || stage !== 'setup') return;
  busy = true;
  let dest: WriteFolder | null = null;
  try {
    dest = await ctx!.host.files.pickWriteFolder({ id: 'mv-export' });
    if (dest) await drainPendingEdits();
  } catch (e) {
    if (dest) return sayKey('storage');
    const name = errName(e);
    if (name !== 'AbortError') say(name === 'NotSupportedError' ? t('exportWhyUnsupported') : t('exportPickFail'));
    return;
  } finally {
    busy = false;
  }
  if (!dest || stage !== 'setup' || !ui!.dlg.open) return;
  const form = formPick,
    swap = swapAfter,
    live = books.filter((b) => !ctx!.expired(b)),
    jobs: Pending[] = live.map((book) => {
      const raw = titleOf(book);
      return { book, raw, fixed: fixName(raw, rules) };
    });
  const bad = jobs.filter((j) => !j.fixed.ok);
  if (bad.length && !(await askRename(bad))) return;
  const { dlg } = ui!,
    task = run(dest, form, jobs, swap);
  void guardTask(
    ctx!.host.windows.locks,
    task.then(() => dlg.open && new Promise((done) => onClosed(dlg, () => done(true)))),
  );
  await task;
}

function askRename(list: Pending[]): Promise<boolean> {
  const { body, foot } = ui!;
  setStage('names');
  const rows = make('ul', 'ex-list ex-renames scroll-grid f-group');
  rows.id = 'exportRenames';
  for (const j of list) {
    const li = make('li'),
      to = make('span', 'ex-new');
    let at = 0;
    for (const [s, e] of j.fixed.marks) {
      if (s > at) to.append(j.fixed.name.slice(at, s));
      to.append(make('mark', '', j.fixed.name.slice(s, e)));
      at = e;
    }
    if (at < j.fixed.name.length) to.append(j.fixed.name.slice(at));
    const arrow = make('span', 'ex-arrow', '→');
    arrow.setAttribute('aria-hidden', 'true');
    li.append(make('span', 'ex-old', j.raw.trim()), arrow, to);
    rows.append(li);
  }
  body.replaceChildren(headline(t('exportNamesHint'), t('exportNamesTip')), rows);
  const ok = button(t('exportRename'), () => answer(true), 'primary');
  ok.id = 'exportRename';
  foot.replaceChildren(
    button(t('cancel'), () => answer(false)),
    ok,
  );
  ok.focus();
  function answer(v: boolean): void {
    const fn = choose;
    choose = null;
    fn?.(v);
    if (!v) requestClose();
  }
  return new Promise((resolve) => (choose = resolve));
}

async function run(dest: WriteFolder, form: ExportForm, pending: Pending[], swap: boolean): Promise<void> {
  const { body, foot } = ui!;
  setStage('run');
  ctl = new AbortController();
  const signal = ctl.signal;
  const now = make('div', 'ex-now'),
    book = make('p', 'ex-book', t('exportPreparing')),
    file = make('p', 'ex-file'),
    bar = make('div', 'ex-bar'),
    fill = make('i'),
    nums = make('p', 'ex-nums');
  book.id = 'exportBook';
  file.id = 'exportFile';
  nums.id = 'exportNums';
  bar.id = 'exportBar';
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  bar.setAttribute('aria-labelledby', 'exportBook');
  bar.append(fill);
  now.append(book, file, bar, nums);
  body.replaceChildren(now);
  const cancel = button(t('cancel'), () => ctl?.abort());
  cancel.id = 'exportCancel';
  foot.replaceChildren(cancel);
  cancel.focus();
  const tries = new Map<string, Promise<boolean>>(),
    locked: Book[] = [],
    jobs: ExportJob[] = [];
  for (const j of pending) {
    if (signal.aborted) break;
    let ok = true;
    for (const o of originBooks(j.book)) {
      if (!ctx!.packPass.pending(o)) continue;
      if (!tries.has(o.id))
        tries.set(
          o.id,
          ctx!.packPass.unlock(o, true).catch(() => false),
        );
      if (!(await tries.get(o.id))) ok = false;
    }
    if (ok) jobs.push({ book: j.book, name: j.fixed.name });
    else locked.push(j.book);
  }
  let last: ExportProgress | null = null,
    frame = 0,
    shownBook: Book | null = null;
  const paint = (): void => {
    frame = 0;
    const p = last;
    if (!p) return;
    if (p.book !== shownBook) {
      shownBook = p.book;
      bookName(book, titleOf(p.book), isVirtualBook(p.book));
      book.dataset.tip = titleOf(p.book);
    }
    file.replaceChildren(fileName({ name: p.file }));
    file.dataset.tip = p.file;
    const ratio = p.total ? Math.min(1, p.done / p.total) : 0;
    fill.style.transform = `scaleX(${ratio})`;
    bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    nums.textContent = p.index + 1 + ' / ' + jobs.length + ' · ' + sizeText(p.done) + ' / ' + sizeText(p.total);
  };
  let result: ExportResult = { outcomes: [], cancelled: signal.aborted };
  if (!signal.aborted && jobs.length) {
    result = await exportBooks(jobs, {
      dest,
      form,
      rules,
      reader: ctx!.resolver,
      zip: zipWriter,
      thumb: (key) => storage().thumbs.get(key),
      version: __MV_VERSION__,
      pos: (b) => readingPositions.get(b.id),
      now: () => Date.now(),
      turn: () => (ctx!.disk.owner ? ctx!.disk.turn() : Promise.resolve()),
      signal,
      plan: (b) => plans.get(b)!,
      slice: sliceMedia,
      progress(p) {
        last = p;
        frame ||= requestAnimationFrame(paint);
      },
    });
  }
  if (frame) cancelAnimationFrame(frame);
  let swapped: RepointReport | null = null;
  if (swap && result.outcomes.some((o) => o.ok)) {
    cancel.disabled = true;
    bookName(book, t('exportRepointing'), false);
    delete book.dataset.tip;
    file.replaceChildren();
    swapped = await repoint(result.outcomes);
  }
  ctl = null;
  if (!ui!.dlg.open) return;
  drawDone(form, pending, result, locked, signal.aborted, swapped);
}

function drawDone(
  form: ExportForm,
  pending: Pending[],
  result: ExportResult,
  locked: Book[],
  cancelled: boolean,
  swapped: RepointReport | null,
): void {
  const { body, foot } = ui!;
  setStage('done');
  const outs = result.outcomes,
    ok = outs.filter((o) => o.ok),
    failed = outs.filter((o) => !o.ok && !o.cancelled),
    missing = books.filter((b) => ctx!.expired(b)),
    done = new Set(outs.map((o) => o.book)),
    notRun = pending.filter((j) => !done.has(j.book) && !locked.includes(j.book)).map((j) => j.book),
    stopped = [...outs.filter((o) => o.cancelled).map((o) => o.book), ...notRun];
  const after = [
    ...(form === 'cbz' && ok.length ? [t('exportPackHint')] : []),
    ...(swapped?.done.some((d) => !d.virtual) ? [t('exportCleanHint')] : []),
  ];
  const sum = headline(
    cancelled
      ? fmt('exportDoneCancel', { ok: ok.length })
      : failed.length
        ? fmt('exportDoneFail', { ok: ok.length, fail: failed.length })
        : fmt('exportDone', { n: ok.length }),
    after.join('\n'),
  );
  sum.id = 'exportSum';
  sum.setAttribute('role', 'status');
  const report = make('div', 'ex-report');
  report.id = 'exportReport';
  const group = (key: string, rows: Array<[Book, string]>): void => {
    if (!rows.length) return;
    const sec = make('section'),
      ul = make('ul', 'scroll-grid');
    sec.dataset.group = key;
    sec.append(make('h3', '', t(key)));
    for (const [b, why] of rows) {
      const li = make('li');
      li.append(nameEl('span', b, 'ex-name'), make('span', 'ex-why', why));
      ul.append(li);
    }
    sec.append(ul);
    report.append(sec);
  };
  group(
    'exportFailed',
    failed.map((o) => [o.book, exportWhy(o.error ?? 'Error')]),
  );
  group('exportNotDone', [
    ...missing.map((b): [Book, string] => [b, t('exportWhyMissing')]),
    ...locked.map((b): [Book, string] => [b, t('exportWhyLocked')]),
    ...stopped.map((b): [Book, string] => [b, t('exportWhyCancel')]),
  ]);
  const fixedOf = new Map(pending.map((j) => [j.book, j] as const));
  group(
    'exportRenamed',
    ok.filter((o) => o.retried || !fixedOf.get(o.book)?.fixed.ok).map((o) => [o.book, '→ ' + nameOut(o, form)]),
  );
  group(
    'exportSkipped',
    ok.filter((o) => o.skipped).map((o) => [o.book, fmt('exportSkippedN', { n: o.skipped })]),
  );
  group(
    'exportUncut',
    ok.flatMap((o) =>
      (o.uncut ?? []).map((u): [Book, string] => [
        o.book,
        fmt('exportUncutRow', { file: u.path, why: t(UNCUT[u.reason]) }),
      ]),
    ),
  );
  if (swapped) {
    group(
      'exportRepointed',
      swapped.done.map((d) => [
        d.book,
        d.virtual ? t('exportWasVirtual') : fmt('exportWasAt', { at: d.was.join(t('packImportSep')) }),
      ]),
    );
    group(
      'exportRepointKept',
      swapped.kept.map((k) => [k.book, t(KEPT[k.why])]),
    );
  }
  body.replaceChildren(sum, report);
  const fin = button(t('exportFinish'), requestClose, 'primary');
  fin.id = 'exportFinish';
  foot.replaceChildren(fin);
  fin.focus();
}
const KEPT: Record<RepointReport['kept'][number]['why'], string> = {
  loose: 'exportKeptLoose',
  partial: 'exportKeptPartial',
  failed: 'exportKeptFail',
};
const UNCUT: Record<SliceReason, string> = {
  format: 'exportUncutFormat',
  subtitles: 'exportUncutSubtitles',
  chapters: 'exportUncutChapters',
  tracks: 'exportUncutTracks',
  error: 'exportUncutError',
};
const nameOut = (o: ExportOutcome, form: ExportForm): string => (o.name ?? '') + (form === 'cbz' ? PACK_EXT : '');

export function openExport(list: readonly Book[]): void {
  if (!ctx || !list.length) return;
  ui ??= build();
  if (ui.dlg.open) {
    if (stage === 'run') return;
    ui.dlg.close();
  }
  books = [...list];
  rules = rulesFor(ctx.host.system.platform());
  replan();
  drawSetup();
  ctx.bookPeek.hide();
  ui.dlg.showModal();
  ui.foot.querySelector<HTMLElement>('#exportGo')?.focus();
}

export function install(c: Ctx): void {
  ctx = c;
  installRepoint(c);
}
