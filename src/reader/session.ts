import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId, DefaultSort, Page, ReadingAnchor } from '../types/model.ts';
import type { ReadingPosKey } from '../types/prefs.ts';
import type { SelectOptions } from './types.ts';
import { Reader } from './view.ts';
import { needsSort } from '../core/model.ts';
import { t } from '../core/locale.ts';
import { emit } from '../core/events.ts';
import { get, put, prefs } from '../core/prefs.ts';
import { books, persist } from '../core/books.ts';
import { expired } from '../core/status.ts';
import { listOf, inList, stepBook, successor, around } from '../core/reading.ts';
import { $, main, nav, shelf, safe } from '../ui/dom.ts';
import { accessState as syncAccessState, toolsState, updateProgress } from './shell.ts';
import { arrange as arrangeBook, defaultSort } from './sort.ts';
import { extend } from '../core/lang.ts';
import { install as bookLoad, opening, pageSpinner } from './bookload.ts';

const byId = <T extends HTMLElement = HTMLElement>(id: string): T => $(id) as T;
const mainEl = main as HTMLElement,
  navEl = nav as HTMLElement,
  shelfEl = shelf as HTMLDialogElement;
const getPos = (id: BookId): ReadingAnchor | null => (get as (key: ReadingPosKey) => ReadingAnchor | null)(`pos:${id}`);
const putPos = (id: BookId, pos: ReadingAnchor | null): void =>
  (put as (key: ReadingPosKey, value: ReadingAnchor | null) => void)(`pos:${id}`, pos);

extend({
  invalid: ['Cannot display image', '图片无法显示', '画像を表示できません', '이미지를 표시할 수 없음'],
});
let ctx: Ctx;
export let current: Book | null = null;
export let unavailablePage: Page | null = null;
export function setCurrent(book: Book | null): void {
  current = book;
}
const POS_QUIET = 400,
  POS_MAX = 5000;
let posTimer = 0,
  posSince = 0,
  dimTimer = 0,
  dirty: Book | null = null,
  hudFrame = 0;
const held = (): ReadingAnchor | null => {
  const cur = current,
    pos = cur && getPos(cur.id);
  return cur && pos && cur.parked?.some((p) => p.name === pos.name) ? pos : null;
};
export const here = (): ReadingAnchor | null => view.anchor() ?? held();
export function savePos(): void {
  clearTimeout(posTimer);
  posTimer = posSince = 0;
  if (!current) return;
  const pos = view.anchor();
  if (pos || !held()) putPos(current.id, pos);
}
function saveDims(): void {
  clearTimeout(dimTimer);
  if (dirty) {
    persist(dirty);
    dirty = null;
  }
}
export function flush(): void {
  savePos();
  saveDims();
}
export let view: Reader;
export function createView(): Reader {
  view = new Reader(mainEl, navEl, {
    image: (book, page, opts) => ctx.resolver.openImage(book, page, opts),
    invalid: () => t('invalid'),
    spin: pageSpinner,
    error(e, page) {
      if ((e as { pack?: unknown } | null)?.pack) return;
      if ((e as { name?: string } | null)?.name !== 'EncodingError') {
        unavailablePage = page;
        syncAccessState();
        byId('access').hidden = false;
      }
    },
    progress() {
      const now = performance.now();
      posSince ||= now;
      if (now - posSince >= POS_MAX) savePos();
      else {
        clearTimeout(posTimer);
        posTimer = setTimeout(savePos, POS_QUIET);
      }
      if (!hudFrame)
        hudFrame = requestAnimationFrame(() => {
          hudFrame = 0;
          updateProgress(true);
        });
    },
    measured() {
      dirty = current;
      clearTimeout(dimTimer);
      dimTimer = setTimeout(saveDims, 800);
    },
    laid() {
      emit('layout');
    },
  });
  prefs.add('fit', true);
  view.fit = get('fit');
  return view;
}
export function readRatio(book: Book): number {
  const pos = book === current ? view.anchor() : getPos(book.id),
    n = book.pages.length;
  if (!pos || !n) return 0;
  const i = book.pages.findIndex((p) => p.name === pos.name);
  return i < 0 ? 0 : Math.min(1, (i + pos.f) / n);
}
export function select(book: Book | null, opts?: SelectOptions): void {
  if (ctx.packPass.gate(book, () => select(book, opts), opts?.quiet)) return;
  flush();
  const prev = current;
  current = book || null;
  const auto = !!opts?.auto;
  queueMicrotask(() => emit('select', current, auto));
  put('last', current?.id ?? null);
  byId('access').hidden = true;
  opening(current, prev);
  view.show(current, current ? getPos(current.id) : null);
  toolsState();
  if (book && needsSort(book, defaultSort as DefaultSort)) safe(arrangeBook)(book);
}
export function reloadView(anchor: ReadingAnchor | null = here()): void {
  if (!current) return;
  byId('access').hidden = true;
  view.show(current, anchor);
  updateProgress();
}
export function readingList(_book?: Book | null): Book[] {
  const list = ctx.listView?.() ?? listOf(undefined);
  return ctx.orderBooks([...books.values()].filter((b) => inList(b, list) && !expired(b) && ctx.matchFilter(b)));
}
export function neighbor(d: number): Book | null {
  if (!current) return null;
  const next = ctx.fold.on ? ctx.fold.next(d) : stepBook(readingList(), current, d, ctx.orderBooks);
  return next && next !== current ? next : null;
}
export function neighbors(n: number): { prev: Book[]; next: Book[] } {
  return around(readingList(), current, n, ctx.fold.on ? ctx.fold.fits : undefined, ctx.orderBooks);
}
export async function step(d: number): Promise<void> {
  if (ctx.fold.on) {
    const next = ctx.fold.next(d);
    if (next) select(next);
    else if (await ctx.confirm(ctx.fold.text('others'), { ok: ctx.fold.text('exit') })) ctx.fold.exit();
    return;
  }
  const next = stepBook(readingList(), current, d, ctx.orderBooks);
  if (next) select(next);
}
export const successorOf = (book: Book, gone?: ReadonlySet<Book>): Book | null =>
  successor(readingList(), book, ctx.orderBooks, gone);
export function leave(next: Book | null | undefined): void {
  setCurrent(null);
  select(next ?? null, { auto: true });
  if (!next && books.size && !shelfEl.open) ctx.actions.shelf();
}

export function install(c: Ctx): void {
  ctx = c;
  window.addEventListener('pagehide', flush);
  bookLoad(view, (prev) => leave(prev && books.get(prev.id) === prev ? prev : null));
}
