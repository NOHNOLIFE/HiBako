import type { Book, Page } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaState, ReadFocus } from './types.ts';
import { pageKind, pageList, isAv, at } from '../core/model.ts';
import { FOCUS_MAX_SPEED, focusAt, focusKept, pickFocus, pointerEligible } from '../core/selection.ts';
import type { FocusLand, FoldState } from '../core/selection.ts';
import { clipRect, hideFocusCue, showFocusCue } from '../ui/cue.ts';
import { pulsePan } from '../reader/pan.ts';

interface LandedFocus extends FocusLand {
  book: Book;
  page: Page;
}
interface KeptFocus {
  book: Book;
  page: Page;
  i: number;
}

const SETTLE_MS = 90,
  MOVE_MIN = 4;

export function install(ctx: Ctx, S: MediaState): void {
  const { main } = ctx;
  const viewOf = (): Ctx['view'] => ctx.view;
  function centerIndex(): number {
    const book = ctx.current,
      view = viewOf();
    if (!book?.pages.length) return -1;
    if (view.single) return view.selected;
    const s = view.panes?.[0]?.starts ?? [];
    return s.length === book.pages.length + 1 ? at(s, view.top + main.clientHeight / 2).i : -1;
  }
  let landed: LandedFocus | null = null,
    kept: KeptFocus | null = null,
    fast = false,
    fastFrames = 0,
    settleTimer = 0,
    lastBook: Book | null = null,
    lastTop = 0,
    lastAt = 0,
    ptrX = NaN,
    ptrY = NaN,
    lockX = NaN,
    lockY = NaN;
  const lockPointer = () => {
    lockX = ptrX;
    lockY = ptrY;
  };
  const folds = (book: Book): FoldState | null => {
    const f = viewOf().folded;
    return f ? { runs: f.runs, n: book.pages.length } : null;
  };
  function focusIndex(): number {
    const book = ctx.current,
      view = viewOf();
    if (!book?.pages.length) return -1;
    if (view.single) return view.selected;
    const f = folds(book);
    if (landed && landed.book === book && book.pages[landed.i] === landed.page) {
      const r = focusAt(landed, { top: view.top, fixed: view.correctedTop, sliding: !!ctx.motion?.sliding }, -1, f);
      if (r.land) {
        landed = r.land;
        if (book.pages[r.i]) kept = { book, page: book.pages[r.i], i: r.i };
        return r.i;
      }
    }
    landed = null;
    const s = view.panes?.[0]?.starts;
    if (kept && kept.book === book && s?.length === book.pages.length + 1) {
      const prevI = book.pages[kept.i] === kept.page ? kept.i : pageList(book).indexOf(kept.page),
        vTop = view.top,
        vBottom = vTop + main.clientHeight;
      if (prevI >= 0) {
        if (!ctx.fold.hidden(prevI, book) && focusKept(s[prevI], s[prevI + 1], vTop, vBottom)) {
          kept.i = prevI;
          return prevI;
        }
        const nextI = pickFocus(s, vTop, vBottom, prevI, centerIndex(), f);
        kept = nextI >= 0 && book.pages[nextI] ? { book, page: book.pages[nextI], i: nextI } : null;
        return nextI;
      }
    }
    const initI = focusAt(null, {}, centerIndex(), f).i;
    kept = initI >= 0 && book.pages[initI] ? { book, page: book.pages[initI], i: initI } : null;
    return initI;
  }
  function land(i: number, to: number | null = null): void {
    const book = ctx.current,
      page = book?.pages[i],
      view = viewOf();
    S.cancelAuto();
    lockPointer();
    fast = false;
    fastFrames = 0;
    clearTimeout(settleTimer);
    if (!book || !page) {
      if (!landed) return;
      landed = null;
    } else {
      kept = { book, page, i };
      if (to == null) landed = { book, page, i, top: view.top, fix: view.correctedTop };
      else landed = { book, page, i, top: to, fix: view.correctedTop, sliding: true };
    }
    markFocus();
  }
  function focusRect(i: number): DOMRect | null {
    const book = ctx.current,
      view = viewOf();
    if (!book || ctx.deck?.on || ctx.doc?.on || view.activity == null) return null;
    const node = view.panes?.[0]?.slots?.get(i),
      page = book.pages[i];
    if (!node || !page || pageKind(page) !== 'image') return null;
    const img = node.querySelector<HTMLElement>(':scope > :is(img, canvas)');
    let r = (img ?? node).getBoundingClientRect();
    if (img && !view.local(i) && page.w && page.h && r.width > 0 && r.height > 0) {
      const k = Math.min(r.width / page.w, r.height / page.h),
        w = page.w * k,
        h = page.h * k;
      r = new DOMRect(r.left + (r.width - w) / 2, r.top + (r.height - h) / 2, w, h);
    }
    const m = main.getBoundingClientRect(),
      area = view.local(i) ? clipRect(node.getBoundingClientRect(), m) : m;
    return area ? clipRect(r, area) : null;
  }
  function cue(i: number): void {
    const book = ctx.current,
      view = viewOf(),
      page = book?.pages[i];
    if (!book || !page || pageKind(page) !== 'image' || ctx.deck?.on || ctx.doc?.on || view.activity == null) {
      hideFocusCue();
      return;
    }
    showFocusCue(() => focusRect(i));
    if (view.local(i)) pulsePan(view.panes?.[0]?.slots?.get(i) ?? null);
  }
  function settleFocus(from = -1): void {
    fast = false;
    fastFrames = 0;
    clearTimeout(settleTimer);
    lockPointer();
    markFocus();
    const nowI = focusIndex();
    if (nowI >= 0 && nowI !== from) cue(nowI);
  }
  function focusFile(): ReadFocus | null {
    const book = ctx.current,
      i = focusIndex();
    if (!book || i < 0) return null;
    const page = book.pages[i],
      kind = pageKind(page),
      player = isAv(kind) ? S.find(book, page) : null;
    return { book, page, i, kind, player };
  }
  let marked: HTMLElement | null = null,
    seen: { book: Book | null; i: number } = { book: null, i: -1 },
    focusFrame = 0,
    scrollFrame = 0;
  function markFocus(): void {
    if (focusFrame) cancelAnimationFrame(focusFrame);
    if (scrollFrame) cancelAnimationFrame(scrollFrame);
    focusFrame = scrollFrame = 0;
    const book = ctx.current,
      i = focusIndex(),
      page = book && i >= 0 ? book.pages[i] : null,
      kind = page && pageKind(page),
      node = ((isAv(kind) || kind === 'doc') && viewOf().panes?.[0]?.slots?.get(i)) || null;
    if (node !== marked) {
      marked?.classList.remove('mv-focus');
      marked = node;
      node?.classList.add('mv-focus');
    }
    if (seen.book === (book ?? null) && seen.i === i) return;
    seen = { book: book ?? null, i };
    viewOf().follow();
    S.mark();
    ctx.emit('media', 'focus');
  }
  function onScrollFrame(): void {
    scrollFrame = 0;
    const book = ctx.current,
      view = viewOf(),
      top = view.top,
      now = performance.now();
    if (book !== lastBook || view.single || ctx.motion?.sliding || Math.abs(top - view.correctedTop) < 0.5) {
      lastBook = book;
      lastTop = top;
      lastAt = now;
      fast = false;
      fastFrames = 0;
      clearTimeout(settleTimer);
      markFocus();
      return;
    }
    const dt = now - lastAt,
      speed = dt > 0 && dt < 60 ? (Math.abs(top - lastTop) / dt) * 1000 : 0;
    lastTop = top;
    lastAt = now;
    if (speed > FOCUS_MAX_SPEED) {
      if (++fastFrames >= 2) {
        fast = true;
        clearTimeout(settleTimer);
        settleTimer = window.setTimeout(() => {
          fast = false;
          fastFrames = 0;
          markFocus();
        }, SETTLE_MS);
        return;
      }
    } else fastFrames = 0;
    fast = false;
    clearTimeout(settleTimer);
    markFocus();
  }
  const focusSoon = () => {
    if (!focusFrame && !fast) focusFrame = requestAnimationFrame(markFocus);
  };
  main.addEventListener(
    'scroll',
    () => {
      lockPointer();
      if (!scrollFrame) scrollFrame = requestAnimationFrame(onScrollFrame);
    },
    { passive: true },
  );
  main.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      ptrX = e.clientX;
      ptrY = e.clientY;
      if (e.buttons || fast || ctx.motion?.sliding || ctx.transport?.running || ctx.deck?.on || ctx.doc?.on) return;
      const view = viewOf(),
        book = ctx.current;
      if (!book?.pages.length || view.activity == null) return;
      if (!Number.isNaN(lockX) && Math.hypot(ptrX - lockX, ptrY - lockY) < MOVE_MIN) return;
      lockX = lockY = NaN;
      const node = e.target instanceof Element ? e.target.closest<HTMLElement>('.page[data-n]') : null;
      if (!node || !main.contains(node)) return;
      const i = Number(node.dataset.n) - 1;
      if (i < 0 || i >= book.pages.length || ctx.fold.hidden(i, book)) return;
      if (view.single) {
        if (view.selected === i) return;
        hideFocusCue();
        view.selected = i;
        markFocus();
        return;
      }
      const s = view.panes?.[0]?.starts;
      if (!s || s.length !== book.pages.length + 1) return;
      if (!pointerEligible(s[i], s[i + 1], view.top, view.top + main.clientHeight)) return;
      if (kept?.book === book && kept.i === i && !landed) return;
      hideFocusCue();
      landed = null;
      kept = { book, page: book.pages[i], i };
      markFocus();
    },
    { passive: true },
  );
  ctx.on('select', () => {
    landed = null;
    kept = null;
    fast = false;
    fastFrames = 0;
    clearTimeout(settleTimer);
    hideFocusCue();
    lockPointer();
    focusSoon();
  });
  ctx.on('transport', (key) => {
    if (key === 'running' && ctx.transport.running) {
      hideFocusCue();
      lockPointer();
      markFocus();
    }
  });
  ctx.view.hooks.focus = focusIndex;
  Object.assign(S, { focusFile, land, cue, settleFocus, focusSoon });
}
