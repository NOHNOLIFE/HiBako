import type { Book, BookBase, DefaultSort, SortMode } from '../types/model.ts';
import { ownSort, needsSort } from '../core/model.ts';
import { isVirtual } from '../core/virtual.ts';
import { sortPlan, applySort, missingTimes } from '../core/sortplan.ts';
import { emit } from '../core/events.ts';
import type { Ctx } from '../types/ctx.ts';
import { ensurePageTimes } from '../core/pagetimes.ts';
import { dirOf } from '../core/sources.ts';
import { t } from '../core/locale.ts';
import { extend } from '../core/lang.ts';
import { get, put, prefs } from '../core/prefs.ts';
import { books, persist, requireSaved } from '../core/books.ts';
import { $, iconButton, make, safe, sayKey, setLabel } from '../ui/dom.ts';
import { current, here, reloadView, savePos } from './session.ts';
import { segments } from '../ui/form.ts';
import { FILE_LINES, sortRows } from '../ui/sortmenu.ts';
import { morePop } from '../ui/hoverpop.ts';
import type { SortKey } from '../types/panes.ts';

const byId = <T extends HTMLElement = HTMLElement>(id: string) => $(id) as T;
const q = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) =>
  root.querySelector(sel) as T;
const cur = () => current as Book | null;

extend({
  sortVirtual: [
    'Collections keep a manual order. Hold an item and drag to arrange',
    '收藏夹按手动顺序排列，按住一项拖动即可调整',
    'コレクションは手動の並び順です。項目を長押ししてドラッグで調整できます',
    '컬렉션은 수동 순서로 정렬됩니다. 항목을 길게 눌러 끌어서 조정하세요',
  ],
  sortIsDefault: [
    'This is where the default itself is set',
    '这里设置的就是默认排序',
    'ここで設定するのが既定順です',
    '여기서 설정하는 것이 기본 정렬입니다',
  ],
  followSort: ['Use default', '跟随默认排序', '既定順を使う', '기본 정렬 따르기'],
  readingTimes: ['Reading modification times…', '正在读取文件修改时间…', '更新日時を取得中…', '수정 시간을 읽는 중…'],
  unknownTimes: [
    'Files with unavailable timestamps are listed last.',
    '无法读取修改时间的文件已排在最后。',
    '更新日時を取得できないファイルは末尾に表示します。',
    '수정 시간을 알 수 없는 파일은 마지막에 표시합니다.',
  ],
});
let ctx: Ctx;
let defaultSort: DefaultSort;
export const sortRequests = new WeakMap<Book, symbol>();
export async function sortDraft(book: Book, active: () => boolean) {
  const def = defaultSort,
    plan = sortPlan(book, def);
  if (plan.times && (await ensurePageTimes(book, book.pages, { active, stat: ctx.resolver.stat })) === 'cancelled')
    return false;
  if (!active() || (!plan.own && def !== defaultSort)) return false;
  applySort(book, plan, def, dirOf(book));
  return true;
}
export function sortIfNeeded(book: Book): void {
  if (needsSort(book, defaultSort)) void safe(arrange)(book);
}
async function arrange(book: Book, manual = false, retry = true): Promise<void> {
  const plan = sortPlan(book, defaultSort, manual),
    { mode } = plan;
  (book as BookBase).sort = plan.own;
  const request = Symbol();
  sortRequests.set(book, request);
  const active = () =>
    sortRequests.get(book) === request && books.get(book.id) === book && mode === (ownSort(book) ?? defaultSort.mode);
  if (plan.times) {
    if (book === cur()) {
      if (!manual) reloadView();
      sayKey('readingTimes');
    }
    requireSaved(await persist(book));
    if (
      (await ensurePageTimes(book, book.pages, {
        stat: ctx.resolver.stat,
        active,
        ...(book !== cur() && { turn: () => ctx.disk.turn() }),
      })) === 'cancelled'
    )
      return;
    if (!active()) return;
    if (book === cur() && missingTimes(book)) sayKey('unknownTimes');
    else if (byId('notice').textContent === t('readingTimes')) byId('notice').textContent = '';
  }
  const anchor = book === cur() ? here() : null;
  const changed = applySort(book, plan, defaultSort, dirOf(book));
  if (book === cur()) {
    reloadView(anchor);
    savePos();
  }
  if (changed) emit('marks', book);
  const result = await persist(book);
  if (retry && result.status === 'conflict' && active()) return arrange(book, manual, false);
  requireSaved(result);
}
type Scope = 'folder' | 'global';
type Choice = SortMode | 'default';
export async function sortBy(scope: Scope, mode: Choice): Promise<void> {
  const book = cur();
  if (scope === 'global') {
    if (mode === 'default' || (mode === defaultSort.mode && mode !== 'shuffle')) return;
    defaultSort = { mode, revision: crypto.randomUUID() };
    put('defaultSort', defaultSort);
    if (book && !isVirtual(book) && ownSort(book) === null) await arrange(book);
  } else if (book) {
    (book as BookBase).sort = mode === 'default' ? null : mode;
    await arrange(book, mode !== 'default');
  }
}
export function sortKey(): SortKey {
  let scope: Scope = 'folder';
  const btn = iconButton('sort', '', () => {}),
    pop = make('div', 'deck-pop sort-pop'),
    scopes = segments<Scope>({
      options: [
        { value: 'folder', label: () => t('folderSort') },
        { value: 'global', label: () => t('globalSort') },
      ],
      get: () => scope,
      set(v) {
        scope = v;
        fill();
      },
    }),
    rows = sortRows<Choice>(
      [['followSort', 'default'], ...FILE_LINES, ['shuffle', 'shuffle']],
      safe(async (mode: Choice) => {
        if (mode !== 'shuffle') panel.hide();
        await sortBy(scope, mode);
        sync();
      }),
      (mode) => {
        if (scope === 'global') return mode === 'default' ? t('sortIsDefault') : null;
        return isVirtual(cur()) ? t('sortVirtual') : null;
      },
    ),
    defaultName = make('small');
  btn.dataset.id = 'sort';
  q('[data-sort="default"]', rows.el).append(defaultName);
  pop.append(scopes.el, rows.el);
  const panel = morePop(btn, pop, () => t('sort'));
  function fill(): void {
    const book = cur();
    scopes.sync();
    scopes.el.setAttribute('aria-label', t('sortScope'));
    rows.sync(scope === 'global' ? defaultSort.mode : isVirtual(book) ? null : ((book && ownSort(book)) ?? 'default'));
    defaultName.textContent = rows.label(defaultSort.mode);
  }
  function sync(): void {
    setLabel(btn, t('sort'));
    if (panel.open()) fill();
  }
  pop.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') return;
    scope = 'folder';
    fill();
  });
  return { btn, pop, sync };
}
export function install(c: Ctx): void {
  ctx = c;
  prefs.sync(
    'defaultSort',
    (value) => {
      if (!value?.mode) return;
      defaultSort = value;
      ctx.lists.changed('right');
      const book = cur();
      if (book && ownSort(book) === null) sortIfNeeded(book);
    },
    { mode: 'nameAsc', revision: 0 },
  );
  defaultSort = get('defaultSort');
}
