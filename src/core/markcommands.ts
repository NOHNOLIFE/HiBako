import type { Book, Bookmark, MediaBookmark, PageName } from '../types/model.ts';
import { isDocMark, pageKind } from './model.ts';
import { rawMarks, list } from './markindex.ts';
import { pageNumber } from './pageindex.ts';

const kind = (m: Bookmark) => (isDocMark(m) ? 'inner' : m.t != null ? 'media' : 'file');
function pageIdentity(book: Book, name: PageName): string {
  const page = book.pages[pageNumber(book, name)];
  if (!page) return 'missing';
  return page.ref ? JSON.stringify([pageKind(page), page.ref.book, page.ref.page]) : pageKind(page);
}

export function markTarget(book: Book, m: Bookmark) {
  return { book, bookId: book.id, id: m.id, page: m.page, kind: kind(m), source: pageIdentity(book, m.page) } as const;
}
export type MarkTarget = ReturnType<typeof markTarget>;
export function resolveMark(books: ReadonlyMap<string, Book>, target: MarkTarget): Bookmark | undefined {
  const book = books.get(target.bookId);
  if (book !== target.book || book.id !== target.bookId || pageIdentity(book, target.page) !== target.source) return;
  return match(book, target);
}
function match(book: Book, target: MarkTarget) {
  const m = rawMarks(book).byId.get(target.id);
  return m && m.page === target.page && kind(m) === target.kind ? m : undefined;
}

export const shotTarget = (book: Book, m: Bookmark) => ({
  ...markTarget(book, m),
  f: m.f,
  x: 'x' in m ? m.x : undefined,
  t: m.t,
});
export function acceptsShot(books: ReadonlyMap<string, Book>, target: ReturnType<typeof shotTarget>): boolean {
  const m = resolveMark(books, target);
  return !!m && m.t === target.t && m.f === target.f && ('x' in m ? m.x : undefined) === target.x;
}

export function appendMarks(book: Book, added: readonly Bookmark[]): Bookmark[] {
  return list({ pages: book.pages, bookmarks: [...book.bookmarks, ...added] }).map((x) => x.bm);
}

export function renamed(m: Bookmark, input: string, fallback: (m: MediaBookmark) => string): Bookmark | null {
  const name = input.trim();
  if (name === (m.name ?? '')) return null;
  if (name) return { ...m, name, named: true };
  if (!isDocMark(m) && !m.named) return null;
  const next = { ...m };
  delete next.named;
  if (m.t != null) next.name = fallback(m);
  else if (isDocMark(next)) next.name = '';
  else delete next.name;
  return next;
}

export function planDelete(book: Book, target: MarkTarget, scope: 'entry' | 'single') {
  if (book !== target.book || book.id !== target.bookId || pageIdentity(book, target.page) !== target.source)
    return null;
  const live = match(book, target);
  if (!live) return null;
  const page = rawMarks(book).byPage.get(target.page)!;
  const whole = scope === 'entry' && (pageKindOf(book, target.page) === 'doc' || page.some(isDocMark));
  const members = (whole ? page : [live]).map((m) => Object.freeze({ id: m.id, kind: kind(m) }));
  return Object.freeze({
    ...target,
    members: Object.freeze(members),
    inner: whole ? members.filter((x) => x.kind === 'inner').length : 0,
  });
}
function pageKindOf(book: Book, name: PageName) {
  const page = book.pages[pageNumber(book, name)];
  return page && pageKind(page);
}
export type DeletePlan = NonNullable<ReturnType<typeof planDelete>>;

export function applyDelete(book: Book, plan: DeletePlan, stored?: Book) {
  if (book !== plan.book || book.id !== plan.bookId || pageIdentity(book, plan.page) !== plan.source) return null;
  const members = new Map(plan.members.map((m) => [m.id, m.kind]));
  if (stored) {
    if (stored.id !== plan.bookId || pageIdentity(stored, plan.page) !== plan.source) return null;
    for (const m of stored.bookmarks) if (m.page !== plan.page || kind(m) !== members.get(m.id)) members.delete(m.id);
  }
  const gone: Bookmark[] = [];
  const bookmarks = book.bookmarks.filter((m) => {
    if (m.page !== plan.page || kind(m) !== members.get(m.id)) return true;
    gone.push(m);
    return false;
  });
  return gone.length ? { bookmarks, gone } : null;
}
