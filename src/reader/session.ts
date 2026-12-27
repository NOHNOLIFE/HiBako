import type { Ctx } from '../types/ctx.ts';
import type { Book, ReadingAnchor } from '../types/model.ts';
import { readingPositions } from '../core/readingPositions.ts';
import { flushProgress, installProgress, moved, onSample, pendingPosition } from './progress.ts';
import type { SelectOptions } from './types.ts';
import { Reader } from './view.ts';
import { t } from '../core/locale.ts';
import { emit } from '../core/events.ts';
import { get, put, prefs } from '../core/prefs.ts';
import { books, background, onBookFlush } from '../core/books.ts';
import { stepBook, successor } from '../core/reading.ts';
import { main, make, shelf, sayKey } from '../ui/dom.ts';
import { showExpired } from './access.ts';
import { extend } from '../core/lang.ts';
import { install as bookLoad, opening, pageSpinner } from './bookload.ts';

interface SessionHooks {
  updateProgress(flash?: boolean): void;
  toolsState(): void;
  sortIfNeeded(book: Book): void;
}
let hooks: SessionHooks;

function getPos(book: Book): ReadingAnchor | null {
  const pending = pendingPosition(book, 'reader');
  return typeof pending === 'object' ? pending : readingPositions.get(book.id);
}

extend({
  invalid: [
    'Unsupported or damaged image',
    '图片格式不支持或文件已损坏',
    '対応していない形式か、破損した画像です',
    '지원하지 않는 형식이거나 손상된 이미지입니다',
  ],
  unreadable: ['Cannot read the file', '暂时读不到文件', 'ファイルを読み取れません', '파일을 읽을 수 없습니다'],
  readAgain: ['Try again', '重试', '再試行', '다시 시도'],
});
let ctx: Ctx;
export let current: Book | null = null;
export function setCurrent(book: Book | null): void {
  current = book;
}
let dimTimer = 0,
  dirty: Book | null = null,
  hudFrame = 0;
const held = (): ReadingAnchor | null => {
  const cur = current,
    pos = cur && getPos(cur);
  return cur && pos && cur.parked?.some((p) => p.name === pos.name) ? pos : null;
};
export const here = (): ReadingAnchor | null => view.anchor() ?? held();
export function savePos(): void {
  flushProgress();
}
function saveDims(): void {
  clearTimeout(dimTimer);
  if (dirty) {
    void background([dirty], ['pages']);
    dirty = null;
  }
}
export function flush(): void {
  savePos();
  saveDims();
  ctx.shelves.flush();
}
export let view: Reader;
export function createView(callbacks: SessionHooks): Reader {
  hooks = callbacks;
  view = new Reader(
    main,
    {
      image: (book, page, opts) => ctx.resolver.openImage(book, page, opts),
      failed(e, again) {
        const retry = make('button', '', t('readAgain'));
        retry.dataset.nodrag = '';
        retry.addEventListener('click', again);
        return [t((e as Error | null)?.name === 'EncodingError' ? 'invalid' : 'unreadable'), retry];
      },
      spin: pageSpinner,
      progress() {
        if (!hudFrame)
          hudFrame = requestAnimationFrame(() => {
            hudFrame = 0;
            hooks.updateProgress(true);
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
    },
    (book, value, source) => {
      if (book !== current || ctx.doc.on || (!value && held())) return;
      moved(book, { kind: 'reader', page: '', value, source });
    },
  );
  prefs.add('fit', 'auto');
  prefs.add('multiImage', true);
  prefs.add('rtl', false);
  view.rtl = get('rtl');
  view.multiImage = get('multiImage');
  view.fit = get('fit');
  return view;
}
export function readRatio(book: Book): number {
  const pos = book === current && !ctx.doc.on ? view.anchor() : getPos(book),
    n = book.pages.length;
  if (!pos || !n) return 0;
  const i = book.pages.findIndex((p) => p.name === pos.name);
  return i < 0 ? 0 : Math.min(1, (i + pos.f) / n);
}
export function select(book: Book | null, opts?: SelectOptions): void {
  if (book && ctx.expired(book)) return showExpired(ctx, book, () => select(book, opts));
  if (ctx.packPass.gate(book, () => select(book, opts), opts?.quiet)) return;
  ctx.doc.leaving(book, opts);
  flush();
  const prev = current;
  current = book || null;
  const auto = !!opts?.auto;
  if (book && !auto && !opts?.keep && !ctx.shelves.has(book.id)) ctx.shelves.front([book]);
  queueMicrotask(() => emit('select', current, auto));
  if (!ctx.doc.on && !ctx.deck.on) put('last', current?.id ?? null);
  opening(current, prev);
  view.show(current, current ? getPos(current) : null);
  hooks.toolsState();
  if (book) hooks.sortIfNeeded(book);
}
export function reloadView(anchor: ReadingAnchor | null = here()): void {
  if (!current || ctx.expired(current)) return;
  view.show(current, anchor);
  hooks.updateProgress();
}
export function readingList(_book?: Book | null): Book[] {
  return ctx.shelves.list().filter(ctx.matchFilter);
}
const order = (list: Book[]): Book[] => ctx.shelves.order(list);
export function neighbor(d: number): Book | null {
  if (!current) return null;
  const next = ctx.fold.on ? ctx.fold.next(d) : stepBook(readingList(), current, d, order);
  return next && next !== current ? next : null;
}
export function step(d: number): void {
  if (ctx.fold.on) {
    const next = ctx.fold.next(d);
    if (next) select(next);
    else ctx.fold.none();
    return;
  }
  const next = stepBook(readingList(), current, d, order);
  if (next) select(next);
}
export const successorOf = (book: Book, gone?: ReadonlySet<Book>): Book | null =>
  successor(readingList(), book, order, gone);
export function leave(next: Book | null | undefined): void {
  setCurrent(null);
  select(next ?? null, { auto: true });
  if (!next && books.size && !shelf.open) ctx.actions.shelf();
}

export function install(c: Ctx): void {
  ctx = c;
  installProgress(() => sayKey('storage'));
  onSample(() => view.sample());
  onBookFlush(saveDims);
  window.addEventListener('pagehide', flush);
  bookLoad(view, (prev) => leave(prev && books.get(prev.id) === prev ? prev : null));
}
