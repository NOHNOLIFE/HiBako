import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import type { Lang } from '../types/prefs.ts';
import { extend, detect, languageList } from '../core/lang.ts';
import { t, fmt, title, lang, langPref, setLangValue } from '../core/locale.ts';
import { emit } from '../core/events.ts';
import { put, prefs } from '../core/prefs.ts';
import { isVirtual } from '../core/virtual.ts';
import { $, icon, make, localizeTree } from '../ui/dom.ts';
import { pageHud } from '../ui/pagehud.ts';
import { current, view } from './session.ts';
import { waiting } from './access.ts';

const byId = <T extends Element = HTMLElement>(id: string) => $(id) as T;
const cur = () => current as Book | null;

extend({
  langLabel: ['Language', '语言', '言語', '언어'],
  langAuto: ['Follow browser', '跟随浏览器', 'ブラウザーに合わせる', '브라우저 설정 따르기'],
  accessTitle: [
    'Allow access again to open “{s}”',
    '重新授权后才能打开「{s}」',
    '「{s}」を開くにはアクセスの許可が必要です',
    '「{s}」을(를) 열려면 접근을 다시 허용해야 합니다',
  ],
  accessHint: [
    'Browsers may drop folder access after a restart. Install HiBako as an app, or choose to allow it on every visit, and it won’t ask again.',
    '浏览器重开后可能收回文件夹权限。安装为应用，或在弹窗里选择每次都允许，之后就不用再授权。',
    'ブラウザーを再起動するとフォルダーの許可が取り消されることがあります。アプリとしてインストールするか、毎回許可を選ぶと、次回から不要になります。',
    '브라우저를 다시 열면 폴더 권한이 해제될 수 있습니다. 앱으로 설치하거나 방문할 때마다 허용을 선택하면 다시 묻지 않습니다.',
  ],
  accessGo: ['Restore access', '恢复访问', 'アクセスを許可', '접근 허용'],
  pickBook: ['Choose a book', '选一本书', '本を選んでください', '책을 선택하세요'],
  pickBookHint: [
    'Pick one from the library, or drop a folder into the window.',
    '从书库里打开一本，或把文件夹拖进窗口。',
    'ライブラリから開くか、フォルダーをウィンドウにドロップしてください。',
    '서고에서 열거나 폴더를 창에 끌어다 놓으세요.',
  ],
  openLibrary: ['Open library', '打开书库', 'ライブラリを開く', '서고 열기'],
  virtualEmptyTitle: [
    'This collection is empty',
    '这个收藏夹还没有内容',
    'このコレクションはまだ空です',
    '이 컬렉션은 아직 비어 있습니다',
  ],
  virtualEmptyHint: [
    'Select several files in the right sidebar, then Add to collection.\n\nFor a run of pages or part of a recording, hold Shift+F (or Shift+\\) at its start and again at its end.',
    '在右侧栏多选文件，点「添加到收藏夹」。\n\n连续几页或音视频的一段：在起点和终点各长按一次 Shift+F（或 Shift+\\）。',
    '右サイドバーで複数のファイルを選び、「コレクションに追加」を押します。\n\n連続するページや音声・動画の一部は、始点と終点でそれぞれ Shift+F（または Shift+\\）を長押しします。',
    '오른쪽 사이드바에서 파일을 여러 개 선택한 뒤 「컬렉션에 추가」를 누르세요.\n\n이어진 페이지나 음성·동영상의 일부는 시작점과 끝점에서 각각 Shift+F(또는 Shift+\\)를 길게 누르세요.',
  ],
});
const hud = pageHud($('hud') as HTMLElement, { arc: 'ring', text: 'pageNum' });
let ctx: Ctx;
export function localize(): void {
  document.documentElement.lang = lang;
  localizeTree();
}
const away = (): boolean => !!ctx?.route && ctx.route.current() !== 'reader';
export function toolsState(): void {
  const book = cur();
  delete shown.meta;
  delete shown.empty;
  if (!away())
    ctx.topBar.name.textContent =
      ctx.topBar.name.dataset.tip =
      byId('barTitle').dataset.tip =
        book ? title(book) : 'HiBako';
  byId('hud').hidden = !book;
  const fit = document.querySelector<HTMLButtonElement>('.tb[data-act="fit"]');
  if (fit) fit.disabled = !book;

  updateProgress();
}
const shown: Record<string, unknown> = {};
function paint<T>(key: string, value: T, write: (v: T) => void): void {
  if (shown[key] === value) return;
  shown[key] = value;
  write(value);
}
export const reading: { text: string; ratio: number | null; book: Book | null; page: Page | null } = {
  text: '',
  ratio: null,
  book: null,
  page: null,
};
function emptyState(book: Book | null): void {
  const ask = book ? null : waiting(),
    kind = book ? (isVirtual(book) && !book.pages.length ? 'virtual' : '') : (ask?.book.id ?? 'pick');
  paint('empty', kind, () => {
    const box = byId('emptyNote');
    box.hidden = !kind;
    if (box.hidden) return;
    const [head, hint] = ask
      ? [fmt('accessTitle', { s: title(ask.book) }), t('accessHint')]
      : book
        ? [t('virtualEmptyTitle'), t('virtualEmptyHint')]
        : [t('pickBook'), t('pickBookHint')];
    box.replaceChildren(make('h2', '', head), make('p', '', hint));
    if (book) return;
    const go = make('button', 'primary');
    go.append(icon(ask ? 'link' : 'library'), make('span', '', t(ask ? 'accessGo' : 'openLibrary')));
    go.onclick = () => (ask ? ask.go() : ctx.actions.shelf());
    box.append(go);
  });
}
export function updateProgress(flash = false): void {
  const book = cur();
  const pos = book ? view.position() : null,
    ratio = pos ? pos.ratio : 0;
  const meta = pos
    ? `${!view.single && view.atEnd ? pos.n : pos.i + 1} / ${pos.n} · ${Math.round(ratio * 100)}%`
    : book
      ? `${book.pages.length} ${t('pages')}`
      : '';
  if (!away()) paint('meta', meta, (v) => (ctx.topBar.meta.textContent = v));
  paint('page', pos ? `${pos.i + 1} / ${pos.n}` : '', (v) => (byId('pageNum').textContent = v));
  emptyState(book);
  reading.text = meta;
  reading.ratio = pos?.ratio ?? null;
  if (pos || reading.book !== book) reading.page = pos ? book!.pages[pos.i] : null;
  reading.book = book;
  paint('bar', [meta, ratio, pos?.i, book?.id].join(), () => ctx.route.touch('reader'));
  paint('ring', ratio, (v) => (byId<SVGElement>('ring').style.strokeDashoffset = String(100 - v * 100)));
  if (flash && pos) hud.flash();
}
function relocalize(): void {
  localize();
  toolsState();
  ctx.redrawShelf();
  emit('lang', lang);
}
function setLang(value: unknown): void {
  const code = (value || null) as Lang | null;
  put('lang', code);
  setLangValue(code || detect(ctx.host.system.languages()));
  relocalize();
}
export function install(c: Ctx): void {
  ctx = c;
  const box = make('section');
  box.id = 'emptyNote';
  box.hidden = true;
  byId('reader').after(box);
  ctx.on('books', () => ctx.started && updateProgress());
  prefs.sync('lang', (code) => {
    setLangValue(code || detect(ctx.host.system.languages()));
    relocalize();
  });
  ctx.settings.push({
    id: 'lang',
    group: 'general',
    label: 'langLabel',
    type: 'choice',
    options: [
      { value: '', label: 'langAuto' },
      ...languageList.map((v) => ({ value: v, text: { en: 'English', zh: '中文', ja: '日本語', ko: '한국어' }[v] })),
    ],
    get: () => langPref() || '',
    set: setLang,
  });
  window.addEventListener('languagechange', () => {
    if (langPref()) return;
    setLangValue(detect(ctx.host.system.languages()));
    relocalize();
  });
}
