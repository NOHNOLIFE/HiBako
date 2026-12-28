import type { Ctx } from '../types/ctx.ts';
import type { Handoff } from '../core/handoff.ts';
import { cleanHandoff } from '../core/handoff.ts';
import { isFrozen, storage } from '../core/store.ts';
import { pageList, pageKind } from '../core/model.ts';
import { expired, isLost, probeAll } from '../core/status.ts';
import { noteRecent } from '../core/lastseen.ts';
import { progressRestored } from './progress.ts';
import { waitAccess, waiting } from './access.ts';
import type { Book, BookId, DirRef, FileRef, Source } from '../types/model.ts';
import { accessChanged, allPages, sourceOf } from '../core/sources.ts';
import { readablePage } from '../core/live.ts';
import { hasMediaPage } from '../core/mediasource.ts';
import { bindingKey } from '../pack/binding.ts';
import { origin, originOf } from '../core/virtual.ts';
import { unavailable, watchAccess } from '../core/handles.ts';
import { observeSource } from '../core/refresh.ts';
import { listDir, packScanner } from '../core/scan.ts';

function sourcesFor(book: Book): Set<Book> {
  const sources = new Set<Book>([book]);
  if (!book.virtual) return sources;
  for (const page of allPages(book)) {
    const source = origin(page);
    if (source) sources.add(source.book);
  }
  return sources;
}

async function verifyMissing(target: Book, pending: ReadonlySet<DirRef | FileRef>): Promise<void> {
  const changed = new Set<Book>(),
    tried = new Set<Source>(),
    broken = new Set<string>();
  for (const page of allPages(target)) {
    const o = originOf(target, page);
    if (!o) continue;
    const s = sourceOf(o.book, o.page);
    if (!s) {
      if (readablePage(o.page)) break;
      continue;
    }
    const ref = s.dir ?? s.file?.[0];
    if (!ref || tried.has(s) || unavailable(s.dir) || s.file?.some(unavailable)) continue;
    tried.add(s);
    if ((s.dir && pending.has(s.dir)) || s.file?.some((h) => pending.has(h))) break;
    const access = watchAccess(ref),
      { valid } = observeSource(s),
      key = bindingKey(s.locator);
    const result =
      key && broken.has(key)
        ? 'broken'
        : await (s.dir ? listDir(s.dir, false) : packScanner()?.listSource(s))?.catch(() => null);
    if (!valid() || !access()) break;
    if (result === 'denied') access('denied');
    else if (result === 'gone' || result === 'broken') {
      if (key && result === 'broken') broken.add(key);
      s.missing = true;
    } else {
      if (s.missing && result && typeof result === 'object') {
        delete s.missing;
        changed.add(o.book);
      }
      break;
    }
    changed.add(o.book);
  }
  if (changed.size) accessChanged([...changed]);
}

const KEY = 'mv2:view:route',
  WINDOW_LOCK = 'hibako-window';

export async function destination(ctx: Ctx, copy: Handoff | null) {
  const { locks } = ctx.host.windows;
  const other = await locks?.holders(WINDOW_LOCK);
  void locks?.request(WINDOW_LOCK, { mode: 'shared' });
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
  const reload = nav.type === 'reload' || nav.type === 'back_forward';
  const cold = !copy && !reload && !other;
  let target = copy;
  if (!copy && (reload || cold)) {
    try {
      const raw = (reload ? storage().session : storage().kv).get(KEY);
      if (raw) target = cleanHandoff(JSON.parse(raw));
    } catch {}
  }
  return { target, cold };
}

let deferred: BookId | null = null;
export const readingId = (ctx: Ctx) => ctx.current?.id ?? deferred ?? waiting()?.target.book ?? null;

function snapshot(ctx: Ctx): Handoff | null {
  switch (ctx.route.current()) {
    case 'library': {
      const view = ctx.shelfView();
      const reveal = view === 'expired' ? (ctx.shelfAnchor() ?? undefined) : undefined;
      return { book: readingId(ctx), openShelf: { view, scope: ctx.get('libScope'), reveal } };
    }
    case 'text': {
      const doc = ctx.doc.current,
        reading = readingId(ctx);
      return doc && { book: doc.book, doc: { page: doc.page, ...(reading && reading !== doc.book && { reading }) } };
    }
    case 'player': {
      const track = ctx.media.track();
      return {
        book: readingId(ctx),
        deck: track ? { book: track.book.id, page: track.page.name } : {},
      };
    }
    case 'reader':
      return ctx.current ? { book: ctx.current.id } : (waiting()?.target ?? null);
    default:
      return null;
  }
}

export function remember(ctx: Ctx): void {
  if (!ctx.started || isFrozen()) return;
  try {
    noteRecent(ctx);
  } catch {}
  const route = snapshot(ctx);
  if (!route && ctx.route.current() !== 'reader') return;
  const { id: shelf, tempId } = ctx.shelves.captureTarget(),
    { favorites } = ctx.media.queue,
    playlist = favorites.current()?.id ?? null;
  const text =
    route &&
    JSON.stringify({
      ...route,
      shelf,
      tempId: shelf ? undefined : tempId,
      playlist,
      tempListId: playlist ? undefined : favorites.tempId(),
    });
  try {
    const { session, kv } = storage();
    const write = (store: typeof session) => (text ? store.set(KEY, text) : store.remove(KEY));
    write(session);
    if (document.hasFocus() && !document.hidden) write(kv);
  } catch {}
}

export async function resume(ctx: Ctx, target: Handoff | null, cold: boolean, copy: boolean) {
  const { books } = ctx,
    shelf = target?.openShelf,
    deck = target?.deck,
    doc = target?.doc;
  if (!target) {
    const last = ctx.get('last', null);
    target = { book: last && ctx.shelves.has(last) ? last : (ctx.readingList()[0]?.id ?? null) };
  }
  const id = shelf ? shelf.reveal : deck ? deck.book : target.book;
  const candidate = id ? books.get(id) : undefined;
  const first = candidate ? sourcesFor(candidate) : new Set<Book>();
  const [pending] = await Promise.all([probeAll([...first]), progressRestored()]);
  if (candidate && (shelf?.view === 'expired' || [...first].every((b) => b.virtual || expired(b))))
    await verifyMissing(candidate, pending);
  const book = id ? books.get(id) : undefined;
  ctx.virtual.settle();
  const name = deck?.page ?? doc?.page;
  const file = book && name ? pageList(book).find((p) => p.name === name) : undefined;
  const denied = (b: Book) => ctx.expired(b) && !isLost(b);
  const remaining = () => [...books.values()].filter((b) => !first.has(b));
  if (!shelf && book && denied(book)) {
    const again = target;
    waitAccess(ctx, book, again, () => void resume(ctx, again, cold, copy));
    return remaining();
  }
  const reading = doc?.reading ?? target.book;
  if (reading && (shelf || doc || (deck && reading !== id))) {
    deferred = reading;
    const off = ctx.route.on((page) => {
      if (page !== 'reader') return;
      off();
      const back = deferred && books.get(deferred);
      deferred = null;
      if (ctx.current || !back) return;
      const go = () => ctx.select(back, { keep: true });
      if (denied(back)) waitAccess(ctx, back, { book: back.id }, go);
      else go();
    });
  }
  if (shelf) {
    if (shelf.view === 'expired') ctx.shelfGo('expired', book?.id);
    ctx.actions.shelf();
  } else if (book && ctx.expired(book)) {
    ctx.shelfGo('expired', book.id);
    ctx.actions.shelf();
  } else if (
    (id && !book) ||
    (name && (!file || (doc ? pageKind(file) !== 'doc' : !['audio', 'video'].includes(pageKind(file)))))
  ) {
    ctx.shelfGo('shelf');
    ctx.actions.shelf();
  } else if (doc && book) {
    ctx.doc.boot({ ...doc, book: book.id }, copy && !target.clone);
  } else if (!deck && !books.size) {
    ctx.actions.shelf();
  } else {
    if (deck && book && file) {
      const source = originOf(book, file)?.book;
      if (source && ctx.packPass.pending(source)) {
        const ok = await ctx.packPass.unlock(source);
        if (ctx.route.current() !== 'reader' || ctx.current || ctx.media.track()) return remaining();
        if (!ok || !hasMediaPage(books, book, file) || originOf(book, file)?.book !== source || ctx.expired(book)) {
          if (ctx.expired(book)) ctx.shelfGo('expired', book.id);
          ctx.actions.shelf();
          return remaining();
        }
      }
    }
    if (deck)
      ctx.deck.enter(book && file ? { book, page: file } : null, {
        time: deck.t,
        paused: !deck.play,
        newWindow: copy && !target.clone,
        cold,
      });
    if (!deck || (book && !deferred)) ctx.select(book ?? null, { keep: !target.shelve });
  }
  return remaining();
}
