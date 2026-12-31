import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId } from '../types/model.ts';
import type { ActionAt, ActionRow, BulkGroups, BulkItem } from '../types/panes.ts';
import type { CardEl, ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import { $, iconButton, say, copy } from '../ui/dom.ts';
import { actionRows } from '../ui/bulkmenu.ts';
import { bookName } from '../ui/virtmark.ts';
import { isLost, lostSources } from '../core/status.ts';
import { remove } from './remove.ts';
import { kindsOf } from './criteria.ts';
import { docIndexes } from '../core/docreader.ts';
import { tileButton, ACTIONS_MAX } from '../ui/tilekit.ts';
import { sharedPop } from '../ui/hoverpop.ts';
import { install as rating } from './rating.ts';
import { openExport } from './export.ts';
import { hibWaiting, retryBookHib, setBookHib } from './bookhib.ts';
import { canHib, fileSources, hibShape } from '../core/bookhib.ts';
import { isLoose } from '../core/sources.ts';

extend({
  qAddBook: ['Add to the play list', '添加到播放列表', '再生リストに追加', '재생 목록에 추가'],
  dlAddBook: ['Add to the file list', '添加到文件列表', 'ファイル一覧に追加', '파일 목록에 추가'],
  dlAdded: [
    'Added {n} documents to the file list',
    '已将 {n} 个文档添加到文件列表',
    '{n} 件の文書をファイル一覧に追加しました',
    '문서 {n}개를 파일 목록에 추가했습니다',
  ],
  dlAddedNone: [
    'Already in the file list',
    '已在文件列表里',
    'ファイル一覧に追加済みです',
    '이미 파일 목록에 있습니다',
  ],
  qAdded: [
    'Added {n} files to the play list',
    '已将 {n} 个文件添加到播放列表',
    '{n} 個のファイルを再生リストに追加しました',
    '파일 {n}개를 재생 목록에 추가했습니다',
  ],
  qAddedNone: ['Already in the play list', '已在播放列表里', '再生リストに追加済みです', '이미 재생 목록에 있습니다'],
  titleCopy: ['Copy title', '复制书名', '書名をコピー', '제목 복사'],
  toShelf: ['Move to shelf', '上架', '本棚へ移動', '책장으로 이동'],
  offShelf: ['Remove from shelf', '下架', '本棚から外す', '책장에서 내리기'],
  rowMark: ['Mark', '标记', 'マーク', '표시'],
  rowEdit: ['Edit', '编辑', '編集', '편집'],
  rowPlace: ['Place', '位置', '位置', '위치'],
  rowAdd: ['Add to', '添加到', '追加先', '추가'],
  rowFile: ['File', '文件', 'ファイル', '파일'],
  whyLost: [
    'The files cannot be read now',
    '现在读不到文件',
    '今はファイルを読み込めません',
    '지금은 파일을 읽을 수 없습니다',
  ],
  whyNoMedia: ['No video or audio', '没有音视频', '動画・音声がありません', '동영상이나 오디오가 없습니다'],
  whyNoDoc: ['No documents', '没有文档', '文書がありません', '문서가 없습니다'],
  archive: ['Archive', '归档', 'アーカイブ', '보관'],
  unarchive: ['Unarchive', '取消归档', 'アーカイブを解除', '보관 해제'],
  bookHibNo: [
    'Sources ({n}): only a single folder (content at most one volume folder deep) or a single archive can save data with the book.\n\nExport it to tidy it up, then turn it on.',
    '来源（{n}）：仅单个文件夹（内容至多隔一层分卷文件夹）或单个压缩包支持随书存档。\n\n可导出整理后开启。',
    'ソース（{n}）：本と一緒に保存できるのは、1 つのフォルダー（内容は分冊フォルダー 1 階層まで）か 1 つの圧縮ファイルだけです。\n\nエクスポートして整理してからオンにしてください。',
    '소스({n}): 책과 함께 저장은 폴더 하나(내용은 분권 폴더 한 단계까지) 또는 압축 파일 하나만 지원합니다.\n\n내보내기로 정리한 뒤 켜세요.',
  ],
});
interface SharedPopApi {
  attach(btn: HTMLElement): void;
  show(btn: HTMLElement): void;
  hide(refocus?: boolean): void;
  check(): void;
  open(): boolean;
  owner(): HTMLElement | null;
}
const byId = <T extends HTMLElement = HTMLElement>(id: string) => $(id) as T;
export function install(ctx: Ctx, S: ShelfState): void {
  const { books, t, fmt, make, safe, shelf } = ctx;
  const menu = byId<HTMLDivElement>('cardMenu'),
    host = menu.firstElementChild as HTMLDivElement;
  let menuFor: BookId | null = null;
  const live = (b: Book): Book => books.get(b.id) ?? b;
  const bookOf = (btn: Element): Book | undefined => {
    const id = btn.closest<HTMLElement>('.book')?.dataset.id;
    return id ? books.get(id) : undefined;
  };
  const keepOf = (): number => Math.min(ACTIONS_MAX[S.tier()] - 1, 3);
  const at: ActionAt = {
    host,
    anchor: () => (menuFor && S.nodes.get(menuFor)?.querySelector<HTMLElement>('.more')) || byId('bulkBtn'),
    close: (refocus) => close(refocus),
  };
  function plan(b: Book, ex: boolean, lost: number): Array<BulkItem | null> {
    const virtual = ctx.virtual.is(b),
      on = ctx.shelves.has(b.id);
    return [
      (ex || lost) && !virtual
        ? { id: 'restore', icon: 'link', label: t('restore'), run: () => S.restoreOne(live(b)) }
        : { id: 'tag', icon: 'tag', label: t('editTags'), run: () => S.editTags([live(b)]) },
      ex && !virtual && S.view === 'expired'
        ? null
        : on || S.view === 'shelf'
          ? {
              id: 'place',
              ...(S.view === 'shelf' ? { icon: 'shelf-off' } : { icon: 'library', pressed: true }),
              label: t('offShelf'),
              run: () => S.unshelve([live(b)]),
            }
          : { id: 'place', icon: 'library', label: t('toShelf'), run: () => S.shelve([live(b)]) },
      { id: 'rate', icon: 'star', label: t('rate'), run: () => S.openRate([live(b)], at.anchor()) },
    ];
  }
  function button(name: string, label: string, fn: () => unknown, cls = ''): HTMLButtonElement {
    const el = tileButton(name, label) as HTMLButtonElement;
    if (cls) el.classList.add(...cls.split(' '));
    el.onclick = safe(fn);
    return el;
  }
  function rows(b: Book, ex: boolean, lost: number): BulkGroups {
    const shut = ctx.expired(b),
      own = !ctx.virtual.is(b) && !isLoose(b),
      over = plan(b, ex, lost).slice(keepOf()),
      item = (id: string, icon: string, label: string, run: BulkItem['run'], why = ''): BulkItem => ({
        id,
        icon,
        label: t(label),
        run,
        ...(why && { why }),
      }),
      row = (name: string, ...items: (BulkItem | false | null | undefined)[]): ActionRow => ({
        name: t(name),
        items: items.filter((x): x is BulkItem => !!x && !(ex && x.why)),
      }),
      hib = canHib(b) && (!shut || !!b.hibSync),
      whyHib = !hib && !shut && own && !hibShape(b) ? fmt('bookHibNo', { n: fileSources(b).length }) : '';
    return [
      row(
        'rowEdit',
        ...over.filter((x) => x?.id !== 'place'),
        !!lost && !ex && item('tag', 'tag', 'editTags', () => S.editTags([live(b)])),
        item('rename', 'pencil', 'rename', () => S.editName(live(b))),
        item('cover', 'cover', 'coverSet', () => ctx.pickCover(live(b))),
        own && item('sources', 'folder', 'srcEdit', () => S.editSources(live(b))),
      ),
      row(
        'rowPlace',
        item('top', 'to-top', 'bulkTop', () => S.toTop([live(b)])),
        item('bottom', 'to-end', 'bulkBottom', () => S.toBottom([live(b)])),
        over.find((x) => x?.id === 'place'),
        !(ex && S.view === 'expired') &&
          item('archive', b.archived ? 'unarchive' : 'archive', b.archived ? 'unarchive' : 'archive', () =>
            S.archive([live(b)], !live(b).archived),
          ),
      ),
      row(
        'rowAdd',
        {
          ...item('shelf', 'layers', 'addShelf', (to) => S.addToShelf([live(b)], to), ex ? t('whyLost') : ''),
          stay: true,
        },
        item(
          'queue',
          'playlist',
          'qAddBook',
          () => addToQueue([b]),
          queueable(b, shut) ? '' : t(shut ? 'whyLost' : 'whyNoMedia'),
        ),
        item(
          'doclist',
          'doc',
          'dlAddBook',
          () => addToDocs([b]),
          docable(b, shut) ? '' : t(shut ? 'whyLost' : 'whyNoDoc'),
        ),
      ),
      row(
        'rowFile',
        item('export', 'export', 'exportMenu', () => openExport([live(b)]), shut ? t('whyLost') : ''),
        !ex && item('copy', 'copy', 'titleCopy', () => copy(ctx.title(live(b)))),
        (hib || !!whyHib) && {
          ...item('hib', 'book-check', 'bookHib', () => setBookHib([live(b)], !live(b).hibSync), whyHib),
          pressed: !!b.hibSync,
        },
        !shut && hibWaiting(b) && item('retry', 'download', 'bookHibRetry', () => retryBookHib(live(b))),
      ),
      [{ ...item('remove', 'trash', 'remove', () => remove(live(b))), cls: 'danger' }],
    ];
  }
  function fillMenu(b: Book): void {
    const ex = isLost(b),
      head = make('div', 'bulk-head card-head'),
      name = make('p');
    menuFor = b.id;
    menu.setAttribute('aria-label', t('more'));
    bookName(name, ctx.title(b), ctx.virtual.is(b));
    name.dataset.tip = ctx.title(b);
    head.append(
      name,
      iconButton('info', t('bookDetail'), () => {
        close();
        S.showDetail(live(b));
      }),
    );
    host.replaceChildren(head, ...actionRows(rows(b, ex, ex ? 0 : lostSources(b)), 1, at));
  }
  let openEl: CardEl | null = null;
  function markMenu(id: BookId | null): void {
    openEl?.classList.remove('menu-open');
    openEl = id ? (S.nodes.get(id) ?? null) : null;
    openEl?.classList.add('menu-open');
  }
  const pop = sharedPop(menu, {
    fill(btn: HTMLElement) {
      const b = bookOf(btn);
      if (b) fillMenu(b);
    },
    after(btn: HTMLElement) {
      S.closeRate();
      markMenu(menuFor);
      btn.setAttribute('aria-expanded', 'true');
    },
  }) as SharedPopApi;
  const close = (refocus?: boolean) => pop.hide(refocus);
  menu.addEventListener('beforetoggle', (e) => {
    if ((e as ToggleEvent).newState === 'open') return;
    markMenu(null);
    for (const x of document.querySelectorAll('#books .more[aria-expanded=true]'))
      x.setAttribute('aria-expanded', 'false');
  });
  menu.addEventListener('toggle', () => {
    if (menu.matches(':popover-open')) return;
    if (menu.contains(document.activeElement) || document.activeElement === document.body) close(true);
    S.unpin();
  });
  S.onEscape(() => {
    if (!pop.open()) return false;
    close(true);
    return true;
  });
  byId('books').addEventListener('scroll', () => close(false), { passive: true });
  shelf.addEventListener('close', () => close(false));
  rating(ctx, S);
  const queueable = (b: Book, ex: boolean): boolean =>
    !ex && (['video', 'audio'] as const).some((k) => kindsOf(b).has(k));
  function addToQueue(list: Book[]): void {
    const mediaQueue = ctx.media?.queue;
    let n = 0;
    for (const b of list) n += mediaQueue?.addBook(live(b)) ?? 0;
    say(n ? ctx.fmt('qAdded', { n }) : t('qAddedNone'));
  }
  const docable = (b: Book, ex: boolean): boolean =>
    !ex && kindsOf(b).has('doc') && docIndexes(b, (i) => ctx.fold.gone(i, b)).length > 0;
  function addToDocs(list: Book[]): void {
    const n = ctx.doc.list.addBooks(list.map(live));
    say(n ? ctx.fmt('dlAdded', { n }) : t('dlAddedNone'));
  }
  S.cardActions = (b, ex, lost) => {
    const tools = make('span', 't-tr actions'),
      keep = keepOf();
    plan(b, ex, lost).forEach((x, i) => {
      if (i >= keep) return;
      if (!x) {
        const gap = make('span', 'slot');
        gap.setAttribute('aria-hidden', 'true');
        return tools.append(gap);
      }
      const el = x.id === 'rate' ? S.rateButton(b) : button(x.icon, x.label, () => x.run(at));
      if (x.pressed) el.setAttribute('aria-pressed', 'true');
      tools.append(el);
    });
    const more = button('more', t('more'), () => {}, 'more');
    pop.attach(more);
    more.setAttribute('aria-controls', 'cardMenu');
    tools.append(more);
    return tools;
  };
  S.solo = (b) => {
    const ex = isLost(b),
      lost = ex ? 0 : lostSources(b);
    return [
      ...plan(b, ex, lost).filter((x) => x?.id === 'restore'),
      ...rows(b, ex, lost)
        .flatMap((g) => ('items' in g ? g.items : g))
        .filter((x) => ['rename', 'cover', 'sources', 'retry'].includes(x.id)),
      { id: 'detail', icon: 'info', label: t('bookDetail'), run: () => S.showDetail(live(b)) },
    ] as BulkItem[];
  };
  S.queueable = queueable;
  S.addToQueue = addToQueue;
  S.docable = docable;
  S.addToDocs = addToDocs;
  S.closeMenu = () => close(false);
  S.actionKey = (b, ex, lost) =>
    [ex ? 'x' : lost ? 'l' : 'ok', S.view, ctx.shelves.has(b.id), ctx.lang, ctx.virtual.is(b), S.tier()].join('|');
}
