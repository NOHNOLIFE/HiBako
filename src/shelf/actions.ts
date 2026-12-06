import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId } from '../types/model.ts';
import type { Tier } from '../core/tilespec.ts';
import type { CardEl, ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import { $, say, copy } from '../ui/dom.ts';
import { lostSources } from '../core/status.ts';
import { remove } from './remove.ts';
import { kindsOf } from './criteria.ts';
import { tileButton, ACTIONS_MAX } from '../ui/tilekit.ts';
import { sharedPop, menuKeys } from '../ui/hoverpop.ts';
import { install as rating } from './rating.ts';
import { openExport } from './export.ts';
import { hibWaiting, retryBookHib, setBookHib } from './bookhib.ts';
import { canHib, fileSources, hibShape } from '../core/bookhib.ts';
import { isLoose } from '../core/sources.ts';

extend({
  qAddBook: ['Add to the play list', '添加到播放列表', '再生リストに追加', '재생 목록에 추가'],
  qAdded: [
    'Added {n} files to the play list',
    '已将 {n} 个文件添加到播放列表',
    '{n} 個のファイルを再生リストに追加しました',
    '파일 {n}개를 재생 목록에 추가했습니다',
  ],
  qAddedNone: ['Already in the play list', '已在播放列表里', '再生リストに追加済みです', '이미 재생 목록에 있습니다'],
  titleCopy: ['Copy title', '复制书名', '書名をコピー', '제목 복사'],
  toShelf: ['Move to shelf', '移入书架', '本棚へ移動', '책장으로 이동'],
  toLibrary: ['Move to library', '移入书库', 'ライブラリへ移動', '서고로 이동'],
  bookHibNo: [
    'File sources ({n}): only a single folder (content at most one volume folder deep) or a single archive can save data with the book. Export it to tidy it up, then turn it on.',
    '文件源（{n}）：仅单个文件夹（内容至多隔一层分卷文件夹）或单个压缩包支持随书存档，可导出整理后开启',
    'ファイルソース（{n}）：本と一緒に保存できるのは、1 つのフォルダー（内容は分冊フォルダー 1 階層まで）か 1 つの圧縮ファイルだけです。エクスポートして整理してからオンにしてください',
    '파일 소스({n}): 책과 함께 저장은 폴더 하나(내용은 분권 폴더 한 단계까지) 또는 압축 파일 하나만 지원합니다. 내보내기로 정리한 뒤 켜세요',
  ],
});
interface ActionPlanItem {
  id: 'top' | 'first' | 'second' | 'rate';
  icon: string;
  label: string;
  run?: () => unknown;
  cls?: string;
}
interface MenuItem {
  name: string;
  label: string;
  fn: () => unknown;
  danger?: boolean;
  checked?: boolean;
  why?: string;
}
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
  const { books, t, fmt, make, icon, safe, shelf } = ctx;
  const menu = byId<HTMLDivElement>('cardMenu');
  let menuFor: BookId | null = null;
  const live = (b: Book): Book => books.get(b.id) ?? b;
  const bookOf = (btn: Element): Book | undefined => {
    const id = btn.closest<HTMLElement>('.book')?.dataset.id;
    return id ? books.get(id) : undefined;
  };
  const tierNow = (): Tier => (S.grid.dataset.tier || 'l') as Tier;
  const keepOf = (): number => Math.min(ACTIONS_MAX[tierNow()] - 1, 4);
  function plan(b: Book, ex: boolean, lost: number): Array<ActionPlanItem | null> {
    const virtual = ctx.virtual.is(b);
    return [
      { id: 'top', icon: 'to-top', label: t('moveTop'), run: () => S.toTop([live(b)]), cls: 'to-top' },
      (ex || lost) && !virtual
        ? { id: 'first', icon: 'link', label: t('restore'), run: () => S.restoreOne(live(b)) }
        : { id: 'first', icon: 'tag', label: t('editTags'), run: () => S.editTags(live(b)) },
      ex && !virtual
        ? null
        : b.place === 'library'
          ? { id: 'second', icon: 'library', label: t('toShelf'), run: () => S.move([live(b)], 'shelf') }
          : { id: 'second', icon: 'archive', label: t('toLibrary'), run: () => S.move([live(b)], 'library') },
      { id: 'rate', icon: 'star', label: t('rate'), cls: 'rate' },
    ];
  }
  function button(name: string, label: string, fn: () => unknown, cls = ''): HTMLButtonElement {
    const el = tileButton(name, label) as HTMLButtonElement;
    if (cls) el.classList.add(...cls.split(' '));
    el.onclick = safe(fn);
    return el;
  }
  function items(b: Book, ex: boolean, lost: number, anchor: HTMLElement): MenuItem[] {
    const list: MenuItem[] = [];
    const add = (name: string, label: string, fn: () => unknown, danger?: boolean, checked?: boolean, why?: string) =>
      list.push({ name, label, fn, danger, checked, why });
    for (const x of plan(b, ex, lost).slice(keepOf()))
      if (x) add(x.icon, x.label, x.id === 'rate' ? () => S.openRate(live(b), anchor) : x.run!);
    if (lost && !ex) add('tag', t('editTags'), () => S.editTags(live(b)));
    add('pencil', t('rename'), () => S.editName(live(b)));
    add('cover', t('coverSet'), () => ctx.pickCover(live(b)));
    if (!ex) add('copy', t('titleCopy'), () => copy(ctx.title(live(b))));
    if (queueable(b, ex)) add('list-plus', t('qAddBook'), () => addToQueue([b]));
    if (!ex) add('export', t('exportMenu'), () => openExport([live(b)]));
    if (canHib(b) && (!ex || b.hibSync))
      add('check', t('bookHib'), () => setBookHib([live(b)], !live(b).hibSync), false, !!b.hibSync);
    else if (!ex && !ctx.virtual.is(b) && !isLoose(b) && !hibShape(b)) {
      const why = fmt('bookHibNo', { n: fileSources(b).length });
      add('check', t('bookHib'), () => say(why), false, false, why);
    }
    if (!ex && hibWaiting(b)) add('download', t('bookHibRetry'), () => retryBookHib(live(b)));
    add('trash', t('remove'), () => remove(live(b)), true);
    return list;
  }
  function fillMenu(b: Book, anchor: HTMLElement): void {
    const ex = ctx.expired(b),
      lost = ex ? 0 : lostSources(b);
    menuFor = b.id;
    menu.setAttribute('aria-label', t('more'));
    menu.replaceChildren(
      ...items(b, ex, lost, anchor).map(({ name, label, fn, danger, checked, why }) => {
        const it = make('button', 'cm-item' + (danger ? ' danger' : '')),
          ic = icon(name);
        it.type = 'button';
        it.setAttribute('role', checked === undefined ? 'menuitem' : 'menuitemcheckbox');
        if (checked !== undefined) {
          it.setAttribute('aria-checked', String(checked));
          if (!checked) ic.style.visibility = 'hidden';
        }
        it.tabIndex = -1;
        if (why) {
          it.setAttribute('aria-disabled', 'true');
          it.title = why;
        }
        it.append(ic, make('span', '', label));
        it.onclick = safe(() => {
          close(true);
          return fn();
        });
        return it;
      }),
    );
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
      if (b) fillMenu(b, btn);
    },
    after(btn: HTMLElement) {
      S.closeRate();
      markMenu(menuFor);
      btn.setAttribute('aria-expanded', 'true');
    },
  }) as SharedPopApi;
  const close = (refocus?: boolean) => pop.hide(refocus);
  const intoMenu = () => menu.querySelector<HTMLElement>('[role^=menuitem]')?.focus({ preventScroll: true });
  menu.addEventListener('beforetoggle', (e) => {
    if ((e as ToggleEvent).newState === 'open') return;
    markMenu(null);
    for (const x of document.querySelectorAll('#books .more[aria-expanded=true]'))
      x.setAttribute('aria-expanded', 'false');
  });
  menu.addEventListener('toggle', () => {
    if (menu.matches(':popover-open')) return;
    if (menu.contains(document.activeElement) || document.activeElement === document.body) close(true);
    S.unpin?.();
  });
  menuKeys(menu, '[role^=menuitem]');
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
      tools.append(x.id === 'rate' ? S.rateButton(b) : button(x.icon, x.label, x.run!, x.cls));
    });
    const more = button('more', t('more'), () => {}, 'more');
    pop.attach(more);
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-controls', 'cardMenu');
    more.addEventListener('click', (e) => {
      if (e.detail === 0 && pop.owner() === more) intoMenu();
    });
    more.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown') return;
      e.preventDefault();
      pop.show(more);
      intoMenu();
    });
    tools.append(more);
    return tools;
  };
  S.queueable = queueable;
  S.addToQueue = addToQueue;
  S.menuFor = () => (pop.open() ? menuFor : null);
  S.closeMenu = () => close(false);
  S.actionKey = (b, ex, lost) =>
    [ex ? 'x' : lost ? 'l' : 'ok', b.place, ctx.lang, ctx.virtual.is(b), tierNow()].join('|');
}
