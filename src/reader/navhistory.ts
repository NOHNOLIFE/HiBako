import type { Ctx } from '../types/ctx.ts';
import type { NavState } from '../core/navstack.ts';
import { create, note, go, same } from '../core/navstack.ts';
import { books } from '../core/books.ts';
import { isLost } from '../core/status.ts';
import { showExpired, waitAccess } from './access.ts';
import { remember } from './resume.ts';
import { shelf } from '../ui/dom.ts';

type NavMark = 'B' | 'M' | 'F';
const shelfEl = shelf as HTMLDialogElement;

export function install(ctx: Ctx): void {
  const stack = create();
  let busy = false;
  const live = (): NavState => {
    const deck = !!ctx.deck?.on,
      doc = ctx.doc?.on ? ctx.doc.current : null;
    return {
      book: doc?.book ?? ctx.current?.id ?? null,
      view: shelfEl.open ? ctx.shelfView() : null,
      deck,
      doc,
    };
  };
  const record = (auto = false): void => {
    if (!busy) note(stack, live(), auto || !ctx.started);
  };
  const usable = (e: NavState): boolean => {
    if (!e.book) return true;
    const b = books.get(e.book);
    return !!b && (ctx.expired(b) || !e.doc || b.pages.some((p) => p.name === e.doc!.page));
  };
  const blocked = (): boolean => !!document.querySelector('dialog:modal');
  function apply(e: NavState): void {
    busy = true;
    try {
      const book = e.book ? (books.get(e.book) ?? null) : null;
      if (book && ctx.expired(book)) {
        if (isLost(book)) showExpired(ctx, book);
        else {
          waitAccess(ctx, book, { book: book.id }, () => apply(e));
          ctx.route.go('reader');
        }
        note(stack, live(), true);
        return;
      }
      if (ctx.doc.on && !e.doc) ctx.doc.exit();
      if (ctx.deck.on && !e.deck) ctx.deck.exit();
      if (e.doc) {
        const now = ctx.doc.current;
        if (now?.book !== e.doc.book || now.page !== e.doc.page) ctx.doc.restore(e.doc);
      } else if ((ctx.current ?? null) !== book) ctx.select(book, { auto: true });
      if (e.view) {
        if (!shelfEl.open) ctx.actions.shelf();
        ctx.shelfGo(e.view);
      } else if (shelfEl.open) shelfEl.close();
      if (e.deck && !ctx.deck.on) ctx.deck.enter();
    } finally {
      busy = false;
    }
    note(stack, live(), true);
  }
  function walk(d: number): boolean {
    if (busy || blocked()) return false;
    if (['marks', 'thumbs'].includes(ctx.route.current())) {
      if (d < 0) ctx.route.back();
      return d < 0;
    }
    record(true);
    const now = live(),
      e = go(stack, d, (x) => usable(x) && !same(x, now));
    if (!e) return false;
    apply(e);
    return true;
  }
  const save = () => remember(ctx);
  let pending = false;
  function changed(): void {
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      save();
    });
  }
  ctx.route.on(changed);
  ctx.on('shelves', changed);
  ctx.on('kv', (key) => {
    if (key === 'playlist') changed();
  });
  window.addEventListener('focus', save);
  ctx.nav = {
    back: () => walk(-1),
    forward: () => walk(1),
    note(auto) {
      record(auto);
      changed();
    },
  };

  const mark = (k: NavMark) => ({ mvNav: k });
  const where = (): NavMark | null => {
    const st = history.state as { mvNav?: NavMark } | null;
    return st?.mvNav ?? null;
  };
  let planted = false;
  function plant(): void {
    if (planted) return;
    planted = true;
    if (where() !== 'M') {
      history.replaceState(mark('B'), '');
      history.pushState(mark('M'), '');
    }
    history.pushState(mark('F'), '');
    history.back();
  }
  window.addEventListener('popstate', () => {
    const at = where();
    if (at === 'B') {
      walk(-1);
      history.forward();
    } else if (at === 'F') {
      walk(1);
      history.back();
    }
  });

  ctx.on('select', (book, auto) => ctx.nav.note(auto || !book));
  ctx.on('shelfview', () => ctx.nav.note());
  ctx.on('media', (key) => {
    if (key === 'deck') record();
    if (key === 'track') changed();
  });
  new MutationObserver(() => record()).observe(shelfEl, { attributes: true, attributeFilter: ['open'] });

  const onSide = (type: 'mousedown' | 'mouseup' | 'auxclick') => (e: MouseEvent) => {
    plant();
    if (e.button !== 3 && e.button !== 4) return;
    e.preventDefault();
    if (type === 'mouseup') walk(e.button === 3 ? -1 : 1);
  };
  window.addEventListener('mousedown', onSide('mousedown'), true);
  window.addEventListener('mouseup', onSide('mouseup'), true);
  window.addEventListener('auxclick', onSide('auxclick'), true);
  window.addEventListener(
    'keydown',
    (e) => {
      plant();
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) walk(e.key === 'ArrowLeft' ? -1 : 1);
    },
    true,
  );
}
