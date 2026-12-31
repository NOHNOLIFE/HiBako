import type { Ctx } from '../types/ctx.ts';
import type { Book, DocBookmark, Page } from '../types/model.ts';
import { extend } from '../core/lang.ts';
import { docKind, shownName } from '../core/model.ts';
import { docLeft, docMarks, markAt } from '../core/docreader.ts';
import { SHORT } from '../core/readstate.ts';
import { percentLabel } from '../core/textblocks.ts';
import { HOT, filePanel } from '../ui/filepanel.ts';
import { seekLine } from '../ui/seekline.ts';
import { cardSize, cardExtent, resetSizes } from './cardsize.ts';
import { resolveMark } from '../core/markcommands.ts';
import { pageNumber } from '../core/pageindex.ts';
import { docPeek } from './peek.ts';
import { ticks } from './ticks.ts';

extend({
  docOpen: ['Open document', '打开文档', '文書を開く', '문서 열기'],
});

interface DocCard {
  card: HTMLElement;
  refresh(): void;
  visible(on: boolean): void;
  open(target: Element, e: MouseEvent, newWindow: boolean): boolean;
}
const cards = new WeakMap<Element, DocCard>();
export function docCardAt(target: EventTarget | null): DocCard | undefined {
  const el = target instanceof Element && target.closest('.doc-card');
  return el ? cards.get(el) : undefined;
}

const NEAR = 14;
let probes = Promise.resolve();

function docCard(ctx: Ctx, book: Book, page: Page): DocCard {
  const { make } = ctx,
    kind = docKind(page)!,
    line = seekLine(ctx.t('drProgress')),
    position = make('span', 'mv-tbox mv-time'),
    art = make('span'),
    { card, glass } = filePanel(page, art, ['book-open'], line.bar, position);
  ctx.pic.show(art, book, page);
  ctx.pic.show(glass, book, page, { fog: true });
  card.classList.add('doc-card', kind);
  card.setAttribute('role', 'group');
  line.bar.setAttribute('aria-valuemax', '100');

  let marks: readonly DocBookmark[],
    at: number,
    excerpt: string | undefined,
    size: number,
    visible = false,
    extent: ReturnType<typeof cardExtent>,
    probe = 0,
    measuring = false,
    paintedSize = -1,
    paintedWidth = -1;
  const strip = ticks(line.marks, 'mv-mk mark');
  const from = (): number => (size && size <= (kind === 'pdf' ? SHORT.pdf : SHORT.text / 2) ? 0 : at);
  const ratio = (v: number): number => (size ? Math.min(1, Math.max(0, v / size)) : 0);
  const label = (v: number): string =>
    kind === 'pdf' && size ? Math.min(size, Math.floor(v) + 1) + ' / ' + size : percentLabel(v, size);
  function paint(): void {
    const now = from();
    line.paint(ratio(now));
    line.bar.setAttribute('aria-valuenow', String(Math.round(ratio(now) * 100)));
    line.bar.setAttribute('aria-valuetext', label(now));
    position.textContent = size ? docLeft(now, size, kind === 'pdf') : now ? '' : '-100%';
    const width = marks.length ? line.bar.clientWidth : 0;
    strip.draw(
      book,
      marks,
      width,
      paintedSize !== size || paintedWidth !== width,
      (v, i) => (size ? ratio(v) : (i + 1) / (marks.length + 1)),
      (bm) => bm.name || (size ? label(bm.at) : ctx.t('bookmarks')),
    );
    paintedWidth = width;
    paintedSize = size;
  }

  function cancel() {
    ++probe;
    measuring = false;
  }
  function active() {
    return visible && card.isConnected && ctx.route.current() === 'reader' && ctx.current === book;
  }
  function measure(): void {
    const slot = extent;
    if (!visible || measuring || !slot || slot.value || !(at || marks.length)) return;
    const token = ++probe,
      valid = () => token === probe && active() && !!(at || marks.length);
    measuring = true;
    probes = probes.then(async () => {
      try {
        if (!valid() || slot.value || slot !== cardExtent(ctx, book, page)) return;
        const total = await cardSize(ctx, book, page, slot, valid);
        if (!total || !valid() || slot !== cardExtent(ctx, book, page)) return;
        size = total;
        paint();
      } catch {
      } finally {
        if (token === probe) measuring = false;
      }
    });
  }
  function refresh(): void {
    const pos = book.docPos?.find((e) => e.page === page.name);
    marks = docMarks(book, page.name);
    at = pos?.r === 1 ? 0 : (pos?.at ?? 0);
    const slot = cardExtent(ctx, book, page);
    if (extent !== slot) cancel();
    extent = slot;
    size = extent?.value ?? 0;
    excerpt = pos?.text;
    for (const el of card.querySelectorAll('.mv-cover')) el.setAttribute('aria-label', ctx.t('docOpen'));
    card.setAttribute('aria-label', shownName(page));
    line.bar.setAttribute('aria-label', ctx.t('drProgress'));
    paint();
    measure();
  }
  function go(to?: number, newWindow = false): void {
    const i = pageNumber(book, page.name);
    if (book.pages[i] !== page || ctx.books.get(book.id) !== book || ctx.current !== book) return;
    if (newWindow) {
      ctx.doc.list.opening(book, i);
      ctx.openWindow({ book: book.id, doc: { page: page.name, at: to } });
      return;
    }
    ctx.media.land(i);
    ctx.doc.open(book, i, to, true);
  }
  docPeek(line.bar, (e) => {
    const mark = strip.near(e.clientX, NEAR),
      bm = mark && strip.at(mark);
    if (bm) return { text: bm.name, place: size ? label(bm.at) : ctx.t('bookmarks') };
    return from() ? { text: excerpt, place: label(at) } : null;
  });
  refresh();
  return {
    card,
    refresh,
    visible(on) {
      if (visible === on) return;
      visible = on;
      if (on) refresh();
      else cancel();
    },
    open(target, e, newWindow) {
      if (!target.closest(HOT)) return false;
      const mark = line.bar.contains(target) && strip.near(e.clientX, NEAR);
      if (mark) {
        const target = strip.take(mark),
          bm = target && resolveMark(ctx.books, target);
        if (bm?.at != null) go(markAt(page, bm.at), newWindow);
      } else go(undefined, newWindow);
      return true;
    },
  };
}

export function install(ctx: Ctx): void {
  ctx.view.hooks.doc = (node, book, page, visible) => {
    let panel = node.firstElementChild && cards.get(node.firstElementChild);
    if (!panel) {
      panel = docCard(ctx, book, page);
      cards.set(panel.card, panel);
      node.append(panel.card);
    }
    panel.visible(visible);
  };
  const refresh = (book: Book | null): void => {
    if (!book || book !== ctx.view.book) return;
    for (const el of ctx.main.querySelectorAll('.doc-card')) cards.get(el)?.refresh();
  };
  addEventListener('focus', () => {
    resetSizes();
    if (ctx.route.current() === 'reader') refresh(ctx.view.book);
  });
  ctx.on('marks', refresh);
  ctx.on('synced', (book, keys) => {
    if (keys.some((k) => k === 'pages' || k === 'sources' || k === 'encPick')) refresh(ctx.view.book);
    else if (keys.includes('bookmarks') || keys.includes('docPos')) refresh(book);
  });
  ctx.on('lang', () => refresh(ctx.view.book));
  ctx.on('layout', () => {
    if (ctx.route.current() === 'reader') refresh(ctx.view.book);
  });
  ctx.route.on((page) => {
    if (page === 'reader') refresh(ctx.view.book);
  });
}
