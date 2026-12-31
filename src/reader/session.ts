import type { Ctx } from '../types/ctx.ts';
import type { Book, ReadingAnchor, ReadState } from '../types/model.ts';
import { readingPositions } from '../core/readingPositions.ts';
import { flushProgress, installProgress, moved, onSample, pendingPosition } from './progress.ts';
import type { SelectOptions } from './types.ts';
import { finish, touch } from './seen.ts';
import { Reader } from './view.ts';
import { t } from '../core/locale.ts';
import { emit } from '../core/events.ts';
import { get, put, prefs } from '../core/prefs.ts';
import { books, background, onBookFlush } from '../core/books.ts';
import { stepBook, successor } from '../core/reading.ts';
import type { Reading } from '../core/readstate.ts';
import { endsByPage, fromTop, readingOf, stateOf } from '../core/readstate.ts';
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
  endTimer = 0,
  dirty: Book | null = null,
  hudFrame = 0;
const held = (): ReadingAnchor | null => {
  const cur = current,
    pos = cur && getPos(cur);
  return cur && pos && cur.parked?.some((p) => p.name === pos.name) ? pos : null;
};
export const here = (): ReadingAnchor | null => view.anchor() ?? held();
const live = (book: Book): boolean => book === current && !ctx.doc.on;
const atTail = (book: Book, pos: ReadingAnchor | null): ReadingAnchor | null =>
  pos && view.ending(true) ? { ...pos, end: book.pages.length } : pos;
const ending = (): boolean =>
  !!current &&
  live(current) &&
  view.activity !== null &&
  (current.seen ?? 0) < current.pages.length &&
  view.ending() &&
  !view.loading();
function stay(): void {
  clearTimeout(endTimer);
  endTimer = view.ending() ? setTimeout(() => ending() && endsByPage(current!) && finish(current!), 1000) : 0;
}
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
        stay();
        if (!hudFrame)
          hudFrame = requestAnimationFrame(() => {
            hudFrame = 0;
            hooks.updateProgress(!ctx?.transport?.running);
          });
      },
      measured() {
        dirty = current;
        clearTimeout(dimTimer);
        dimTimer = setTimeout(saveDims, 800);
      },
      laid() {
        stay();
        emit('layout');
      },
    },
    (book, value, source) => {
      if (book !== current || ctx.doc.on || (!value && held())) return;
      touch(book);
      moved(book, { kind: 'reader', page: '', value: atTail(book, value), source });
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
const posNow = (book: Book): ReadingAnchor | null => (live(book) ? atTail(book, here()) : getPos(book));
export const readingNow = (book: Book): Reading => readingOf(book, posNow(book));
export const readState = (book: Book): ReadState => stateOf(book, () => posNow(book));
export function select(book: Book | null, opts?: SelectOptions): void {
  if (book && ctx.expired(book)) return showExpired(ctx, book, () => select(book, opts));
  if (ctx.packPass.gate(book, () => select(book, opts), opts?.quiet)) return;
  if (ending() && !view.atStart && endsByPage(current!)) finish(current!);
  ctx.doc.leaving(book, opts);
  flush();
  const prev = current;
  current = book || null;
  const auto = !!opts?.auto;
  if (book && !auto && !opts?.keep && !ctx.shelves.has(book.id)) ctx.shelves.front([book]);
  queueMicrotask(() => emit('select', current, auto));
  if (!ctx.doc.on && !ctx.deck.on) put('last', current?.id ?? null);
  opening(current, prev);
  let pos = current && getPos(current);
  if (current && !opts?.keep) {
    if (!auto && !opts?.resume && fromTop(current, pos, current === prev))
      moved(current, { kind: 'reader', page: '', value: (pos = null), source: 'jump' });
    touch(current);
  }
  if (current && !auto && current !== prev) ctx.media.reopen(current, !opts?.keep && !opts?.resume);
  view.show(current, pos);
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
    if (next) select(next, { resume: d < 0 });
    else ctx.fold.none();
    return;
  }
  const next = stepBook(readingList(), current, d, order);
  if (next) select(next, { resume: d < 0 });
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
