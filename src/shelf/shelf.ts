import { setLabel } from '../ui/dom.ts';
import { libraryBar } from './bar.ts';
import { shelfDrawer } from './drawer.ts';
import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId, SearchHandoff } from '../types/model.ts';
import type { ShelfViewTab } from './types.ts';
import type { ShelfCounts, ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import { $ as byId, say } from '../ui/dom.ts';
import { onNewWindow } from '../ui/newwin.ts';
import { edgeRefresh } from '../ui/gesture.ts';
import { anchorPop } from '../ui/placepop.ts';
import { isLost } from '../core/status.ts';
import { inScope, scopeOf } from '../core/shelfdata.ts';
import { addLooks, lookButton } from '../ui/viewmode.ts';
import type { LibScope } from '../types/prefs.ts';
import { install as sorting } from './sort.ts';
import { install as covers } from './covercache.ts';
import { install as filter } from './filter.ts';
import { install as layout } from './layout.ts';
import { install as cards } from './card.ts';
import { install as kinds } from './kinds.ts';
import { install as bookDetail } from './bookdetail.ts';
import { install as sources } from './sources.ts';
import { install as cardActions } from './actions.ts';
import { install as bulk } from './bulk.ts';
import { install as addShelf } from './addshelf.ts';
import { install as filterbar } from './filterbar.ts';
import { install as presets } from './presets.ts';
import { install as shelfSets } from './shelfsets.ts';
import { install as randomBooks } from './random.ts';
import { tabMenu } from './tabmenu.ts';
import { install as tags } from './tags.ts';
import { install as restore } from './restore.ts';
import { install as addDialog } from './add.ts';
import { install as exportDialog } from './export.ts';
import { guide } from './guide.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId(id) as T;

extend({
  storageHigh: ['Storage {p}% full', '存储已用 {p}%', '保存領域 {p}% 使用中', '저장 공간 {p}% 사용'],
  storageHighTip: [
    'Delete records of books you no longer need; covers and bookmark thumbnails take most of the space.',
    '可删除不再需要的旧书记录，占用主要来自封面和书签缩略图。',
    '不要になった本の記録を削除してください。主に表紙としおりのサムネイルが容量を使います。',
    '더 이상 필요 없는 책 기록을 삭제하세요. 표지와 책갈피 썸네일이 대부분을 차지합니다.',
  ],
  emptyShelf: [
    'This shelf is empty. Drop a folder into the window, or move books here from the Library tab.',
    '当前书架是空的。把文件夹拖进窗口，或在「书库」页签把书上架。',
    'この本棚は空です。フォルダーをウィンドウにドロップするか、「ライブラリ」タブから本を移してください。',
    '이 책장은 비어 있습니다. 폴더를 창에 끌어다 놓거나 「서고」 탭에서 책을 옮기세요.',
  ],
  noBooks: ['No matching books', '没有符合条件的书', '該当する本がありません', '일치하는 책 없음'],
  emptyLibrary: [
    'No books here. Drop a folder into the window to add some.',
    '这里还没有书。把文件夹拖进窗口就能添加。',
    'ここにはまだ本がありません。フォルダーをウィンドウにドロップすると追加できます。',
    '여기에는 아직 책이 없습니다. 폴더를 창에 끌어다 놓으면 추가됩니다.',
  ],
  emptyExpired: ['No missing books', '没有失效书籍', '見つからない本はありません', '찾을 수 없는 책이 없습니다'],
  emptyArchive: ['No archived books', '没有归档的书', 'アーカイブした本はありません', '보관한 책이 없습니다'],
  scopeLibrary: ['Library: not archived', '书库：未归档', 'ライブラリ：未アーカイブ', '서고: 보관 안 함'],
  scopeArchive: ['Library: archived', '书库：归档', 'ライブラリ：アーカイブ済み', '서고: 보관됨'],
  scopeAll: ['Library: all', '书库：全部', 'ライブラリ：すべて', '서고: 전체'],
  scopeOptLibrary: ['Not archived', '未归档', '未アーカイブ', '보관 안 함'],
  scopeOptArchive: ['Archived', '归档', 'アーカイブ済み', '보관됨'],
  scopeOptAll: ['All', '全部', 'すべて', '전체'],
  tabArchive: ['Library · Archived', '书库 · 归档', 'ライブラリ · アーカイブ済み', '서고 · 보관됨'],
  tabAll: ['Library · All', '书库 · 全部', 'ライブラリ · すべて', '서고 · 전체'],
});
const SCOPES: ReadonlyArray<{ value: LibScope; icon: string; label: string; opt: string; tab: string }> = [
  { value: 'library', icon: 'store', label: 'scopeLibrary', opt: 'scopeOptLibrary', tab: 'viewLibrary' },
  { value: 'archive', icon: 'archive', label: 'scopeArchive', opt: 'scopeOptArchive', tab: 'tabArchive' },
  { value: 'all', icon: 'all', label: 'scopeAll', opt: 'scopeOptAll', tab: 'tabAll' },
];

export function install(ctx: Ctx, search: SearchHandoff | null = null): void {
  const { books, t, fmt, make, icon, safe, get, put } = ctx,
    holder = $('books');
  const shelf = ctx.shelf as HTMLDialogElement;
  const bar = libraryBar(ctx, holder);
  addLooks(ctx, 'lookLibrary');
  const display = ['shelfTitles', 'shelfProgress'] as const;
  ctx.prefs.add('shelfTitles', false);
  ctx.prefs.add('shelfProgress', true);
  function syncDisplay() {
    for (const pref of display) holder.classList.toggle('hide-' + pref, !get(pref));
  }
  ctx.prefs.add('shelfView', 'shelf', true);
  ctx.prefs.add('libScope', 'library', true);
  ctx.prefs.add('shelfPanel', false);
  ctx.prefs.add('shelfFilter', undefined, true);
  const S = { draw, syncDrawer: () => bar.syncDrawer(), showBar: () => bar.show(true) } as ShelfState;
  const escapes: Array<(e: KeyboardEvent) => boolean> = [];
  S.onEscape = (fn) => escapes.push(fn);
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !shelf.open || shelf.inert || document.querySelector('dialog:modal')) return;
      if (escapes.some((fn) => fn(e))) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  window.addEventListener('keydown', (e) => {
    if (
      e.key !== 'Escape' ||
      !shelf.open ||
      shelf.inert ||
      e.defaultPrevented ||
      document.querySelector('dialog:modal')
    )
      return;
    e.preventDefault();
    if (ctx.route.base() !== 'library') ctx.route.back();
    else shelf.close();
  });
  S.changed = (reason?: string) => {
    draw(reason);
    ctx.emit('books');
  };
  S.cardChanged = (b: Book) => {
    if (!shelf.open) return;
    if (S.filtering() || S.panelOpen()) draw();
    else ctx.refreshCard(b);
  };
  let soon = 0,
    soonReason = 'update';
  S.drawSoon = (reason: string) => {
    soonReason = reason;
    soon ||= requestAnimationFrame(() => {
      soon = 0;
      draw(soonReason);
    });
  };
  S.view = get('shelfView') === 'library' ? 'library' : 'shelf';
  S.scope = scopeOf(get('libScope'));
  sorting(ctx, S);
  covers(ctx, S);
  filter(ctx, S, search);
  layout(ctx, S);
  cards(ctx, S);
  kinds(ctx, S);
  bookDetail(ctx, S);
  sources(ctx, S);
  cardActions(ctx, S);
  const viewBtn = lookButton(ctx, () => 'lookLibrary', { button: $<HTMLButtonElement>('layoutBtn') });
  ctx.on('look', (key) => {
    if (key !== 'lookLibrary') return;
    S.setLook();
    draw('layout');
  });
  const libTab = $('libTab'),
    scopePop = $('scopePop');
  function setScope(v: LibScope): void {
    scopePop.hidePopover();
    if (S.view !== 'library') setView('library');
    if (v === S.scope) return;
    S.scope = v;
    put('libScope', v);
    ctx.emit('shelfview');
    draw('view');
  }
  function drawScope(): void {
    const cur = SCOPES.find((x) => x.value === S.scope)!;
    $('libName').textContent = t(cur.tab);
    setLabel(libTab, t(cur.label));
    if (scopePop.matches(':popover-open')) drawScopeMenu();
    else
      for (const b of scopePop.querySelectorAll<HTMLElement>('[data-scope]'))
        b.setAttribute('aria-pressed', String(b.dataset.scope === S.scope));
  }
  function drawScopeMenu(): void {
    const n: Record<LibScope, number> = { library: 0, archive: 0, all: 0 };
    for (const b of books.values()) for (const s of SCOPES) if (inScope(b, s.value)) n[s.value]++;
    scopePop.replaceChildren(
      ...SCOPES.map((s) => {
        const b = make('button', 'cm-item');
        b.dataset.scope = s.value;
        b.setAttribute('aria-pressed', String(s.value === S.scope));
        b.append(
          icon(s.icon),
          make('span', '', t(s.opt)),
          make('small', 'scope-n', fmt('setBooks', { n: n[s.value] })),
        );
        b.onclick = () => setScope(s.value);
        return b;
      }),
    );
  }
  S.toggleScope = tabMenu(libTab, scopePop);
  scopePop.addEventListener('beforetoggle', (e) => {
    if ((e as ToggleEvent).newState === 'open') drawScopeMenu();
  });
  anchorPop(libTab, scopePop);
  ctx.on('lang', drawScope);
  onNewWindow((target) => {
    const scopeBtn = target.closest<HTMLElement>('#scopePop [data-scope]');
    if (scopeBtn && scopePop.contains(scopeBtn)) {
      const scope = scopeOf(scopeBtn.dataset.scope);
      return { el: scopeBtn, kind: 'window', run: () => ctx.openWindow({ openShelf: { view: 'library', scope } }) };
    }
    const views = $('views');
    if (views.contains(target) && !target.closest('.tab-chev')) {
      const tab = target.closest<HTMLElement>('[data-view]');
      const view = tab?.dataset.view as ShelfViewTab | undefined;
      if (tab && (view === 'shelf' || view === 'library' || view === 'expired'))
        return {
          el: tab,
          kind: 'window',
          run: () => ctx.openWindow({ openShelf: { view, ...(view === 'library' ? { scope: S.scope } : {}) } }),
        };
    }
    return null;
  });
  const { empty, nodes } = S,
    showGuide = guide(ctx);
  const filtered = (...a: Parameters<ShelfState['filtered']>) => S.filtered(...a);
  const filtering = () => S.filtering();
  const drawFilterUI = () => S.drawFilterUI();
  const clearFilters = () => S.clearFilters();
  const drawSortBtn = () => S.drawSortBtn();
  const setActive = (...a: Parameters<ShelfState['setActive']>) => S.setActive(...a);
  const flushFilter = () => S.flushFilter();

  let drawnShelf = ctx.shelves.captureTarget().generation;
  function draw(reason = 'update'): void {
    if (soon) {
      cancelAnimationFrame(soon);
      soon = 0;
      if (reason === 'update') reason = soonReason;
    }
    if (!shelf.open) return;
    if (reason === 'open') safe(checkStorage)();
    S.freshProgress();
    const counts: ShelfCounts = { shelf: 0, library: 0, expired: 0 },
      gone = new Set<Book>();
    for (const b of books.values()) {
      if (isLost(b)) {
        gone.add(b);
        counts.expired++;
      }
      if (inScope(b, S.scope)) counts.library++;
    }
    for (const id of ctx.shelves.ids()) if (books.has(id)) counts.shelf++;
    const back = S.view === 'expired' && !counts.expired;
    if (back) {
      S.view = 'shelf';
      put('shelfView', S.view);
      S.reveal = undefined;
    }
    drawScope();
    for (const tab of $('views').querySelectorAll<HTMLElement>('[data-view]')) {
      const v = tab.dataset.view as ShelfViewTab;
      tab.setAttribute('aria-selected', String(v === S.view));
      tab.dataset.count = String(counts[v] || '');
      const n = tab.querySelector<HTMLElement>('.count');
      if (n) n.textContent = String(counts[v] || '');
      if (v === 'expired') tab.hidden = !counts.expired;
    }
    const before = S.shown,
      oldIndex = before.findIndex((b) => b.id === S.activeId),
      hadFocus = holder.contains(document.activeElement) || document.activeElement === document.body;
    S.shown = filtered((b) => gone.has(b));
    if (reason === 'open') S.clearPicks();
    S.place();
    $('shelfCount').textContent = filtering() ? S.shown.length + ' / ' + counts[S.view] : String(S.shown.length);
    $('expiredHint').hidden = S.view !== 'expired';
    drawFilterUI();
    for (const id of nodes.keys())
      if (!books.has(id)) {
        nodes.delete(id);
      }
    const none = !books.size;
    showGuide(none);
    empty.hidden = none || !!S.shown.length;
    if (!empty.hidden) {
      const filteredOut = counts[S.view] > 0;
      empty.replaceChildren(
        icon('book-open'),
        make(
          'p',
          '',
          t(
            filteredOut
              ? 'noBooks'
              : S.view === 'library'
                ? S.scope === 'archive'
                  ? 'emptyArchive'
                  : 'emptyLibrary'
                : S.view === 'expired'
                  ? 'emptyExpired'
                  : 'emptyShelf',
          ),
        ),
      );
      if (!filteredOut && S.view === 'shelf') {
        const add = make('button', 'primary');
        add.type = 'button';
        add.dataset.act = 'folder';
        add.append(icon('folder-plus'), make('span', '', t('add')));
        empty.append(add);
      }
      if (filteredOut && filtering()) {
        const c = make('button', 'primary');
        c.type = 'button';
        c.append(icon('filter-x'), make('span', '', t('clearFilters')));
        c.onclick = () => clearFilters();
        empty.append(c);
      }
    }
    const onShelf = S.view === 'shelf',
      { generation } = ctx.shelves.captureTarget(),
      switched = onShelf && generation !== drawnShelf;
    if (onShelf) drawnShelf = generation;
    const ids = new Set(S.shown.map((b) => b.id)),
      now = ctx.current?.id,
      last = onShelf ? ctx.shelves.last() : null,
      anchors = S.reveal ? [S.reveal] : switched ? [last, now] : [now, last],
      cur = anchors.find((id) => id && ids.has(id)) ?? null;
    let target: BookId | null | undefined = S.activeId,
      scroll: 'center' | 'nearest' | null = null,
      focus = false,
      cue = false;
    if (reason === 'open') {
      target = cur ?? S.shown[0]?.id;
      scroll = cur ? 'center' : null;
      cue = onShelf && !!cur && (switched || cur !== now);
      focus = true;
      holder.scrollTop = 0;
    } else if (reason === 'view' || switched) {
      target = cur ?? S.shown[0]?.id;
      scroll = cur ? 'center' : null;
      cue = onShelf && !!cur && (switched || cur !== now);
      holder.scrollTop = 0;
    } else if (reason === 'filter') {
      target = S.shown[0]?.id;
      holder.scrollTop = 0;
    } else if (reason === 'sort' || reason === 'layout') {
      if (target == null || !ids.has(target)) target = S.shown[0]?.id;
      scroll = 'center';
    } else if (target == null || !ids.has(target)) {
      target = S.shown[Math.min(Math.max(oldIndex, 0), S.shown.length - 1)]?.id;
      scroll = 'nearest';
      focus = hadFocus;
    }
    viewBtn.sync();
    syncDisplay();
    S.syncDrawer();
    if (reason === 'open' || reason === 'update' || reason === 'sort') S.drawSets();
    drawSortBtn();
    setActive(target ?? null, { focus, scroll, cue });
    edgeRefresh();
    if (back) ctx.emit('shelfview');
  }
  bulk(ctx, S);
  addShelf(ctx, S);
  $('views').onclick = (e) => {
    const tab = (e.target as Element).closest<HTMLElement>('[data-view]');
    if (!tab) return;
    const menu = { shelf: S.toggleSets, library: S.toggleScope }[tab.dataset.view as 'shelf' | 'library'];
    if (menu && (tab.dataset.view === S.view || (e.target as Element).closest('.tab-chev'))) {
      menu();
      return;
    }
    if (tab.dataset.view === S.view) {
      shelf.close();
      return;
    }
    setView(tab.dataset.view as ShelfViewTab);
  };
  function setView(view: ShelfViewTab, reveal?: BookId): void {
    if (view === S.view && !reveal) return;
    S.view = view;
    S.reveal = reveal;
    if (S.view !== 'expired') put('shelfView', S.view);
    draw('view');
    ctx.emit('shelfview');
  }
  ctx.shelfGo = setView;
  ctx.shelfAnchor = () => {
    if (S.view === 'expired' && S.activeId) return S.activeId;
    for (const book of books.values()) if (isLost(book)) return book.id;
    return null;
  };
  filterbar(ctx, S);
  presets(ctx, S);
  shelfSets(ctx, S);
  randomBooks(ctx, S, bar.keys);
  shelfDrawer(ctx, S, bar.keys, syncDisplay);
  shelf.addEventListener('close', flushFilter);
  ctx.drawShelf = draw;
  ctx.shelfView = () => S.view;
  ctx.clearFilters = clearFilters;

  tags(ctx, S);
  restore(ctx, S);
  addDialog(ctx);
  exportDialog(ctx);

  interface StorageInfo {
    usage: number;
    quota: number;
    p: number;
  }
  let storageAt = 0,
    storageInfo: StorageInfo | null = null,
    storageWarned = false;
  async function checkStorage(force = false): Promise<StorageInfo | null> {
    if (!force && storageInfo && Date.now() - storageAt < 6e5) return storageInfo;
    storageAt = Date.now();
    const estimate = await ctx.host.system.quota();
    if (!estimate) return null;
    const { usage = 0, quota = 0 } = estimate;
    storageInfo = { usage, quota, p: quota ? usage / quota : 0 };
    const high = storageInfo.p >= 0.85,
      pct = Math.round(storageInfo.p * 100),
      warn = $('storageWarn');
    warn.hidden = !high;
    if (high) {
      warn.textContent = fmt('storageHigh', { p: pct });
      warn.dataset.tip = t('storageHighTip');
      if (!storageWarned && !shelf.open) {
        storageWarned = true;
        say(warn.textContent + ' · ' + warn.dataset.tip, 12000);
      }
    }
    return storageInfo;
  }
  setTimeout(
    safe(async () => {
      await checkStorage(true);
      await ctx.host.system.persistStorage();
    }),
    8000,
  );
}
