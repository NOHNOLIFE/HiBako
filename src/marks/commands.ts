import type { Ctx } from '../types/ctx.ts';
import type { Book, Bookmark } from '../types/model.ts';
import { markTarget, appendMarks, applyDelete, planDelete, renamed, resolveMark } from '../core/markcommands.ts';
import type { MarkTarget } from '../core/markcommands.ts';
import { rolledBackMarks } from '../core/books.ts';
import { pageNumber } from '../core/pageindex.ts';
import { rawMarks } from '../core/markindex.ts';
import { isFrozen, storage } from '../core/store.ts';
import { defaultName } from './names.ts';
import { key } from './list.ts';

type Context = Pick<Ctx, 'books' | 'persist' | 'confirm' | 'fmt' | 't' | 'marks'>;

async function saveMarks(ctx: Context, book: Book, next: Bookmark[]): Promise<boolean> {
  const before = book.bookmarks,
    size = next.length;
  book.bookmarks = next;
  let result;
  try {
    result = await ctx.persist(book, ['bookmarks']);
  } finally {
    if (!result?.ok && book.bookmarks === next && next.length === size) {
      book.bookmarks = before;
      if (result) rolledBackMarks(book, result);
    }
  }
  if (!result.ok || ctx.books.get(book.id) !== book) return false;
  ctx.marks.changed(book);
  return true;
}

export async function addMark(ctx: Context, book: Book, bm: Bookmark): Promise<boolean> {
  const target = markTarget(book, bm);
  if (isFrozen() || ctx.books.get(book.id) !== book || pageNumber(book, bm.page) < 0 || rawMarks(book).byId.has(bm.id))
    return false;
  return (await saveMarks(ctx, book, appendMarks(book, [bm]))) && !!resolveMark(ctx.books, target);
}

export async function renameMark(ctx: Context, target: MarkTarget, initial: string, input: string): Promise<boolean> {
  if (initial === input || isFrozen()) return false;
  const live = resolveMark(ctx.books, target);
  if (!live) return false;
  const { book } = target;
  const next = renamed(live, input, (m) => defaultName(book.bookmarks, m, ctx.t('bmWord')));
  if (!next) return false;
  const marks = book.bookmarks.map((m) => (m.id === next.id ? next : m));
  return (await saveMarks(ctx, book, marks)) && !!resolveMark(ctx.books, target);
}

export async function dropMark(
  ctx: Context,
  target: MarkTarget,
  scope: 'entry' | 'single',
  cleanup?: (k: string) => Promise<void>,
): Promise<boolean> {
  const { book, bookId } = target;
  if (ctx.books.get(bookId) !== book) return false;
  const plan = planDelete(book, target, scope);
  if (!plan) return false;
  let stored;
  if (plan.inner) {
    if (!(await ctx.confirm(ctx.fmt('bmDocDelete', { n: plan.inner }), { ok: ctx.t('bmDelete'), danger: true })))
      return false;
    if (ctx.books.get(bookId) !== book) return false;
    stored = await storage().books.get(bookId);
    if (!stored) return false;
  }
  if (isFrozen() || ctx.books.get(bookId) !== book) return false;
  const change = applyDelete(book, plan, stored);
  if (!change || !(await saveMarks(ctx, book, change.bookmarks)) || ctx.books.get(bookId) !== book) return false;
  const live = rawMarks(book).byId,
    removed = change.gone.filter((m) => !live.has(m.id));
  if (cleanup) await Promise.all(removed.map((m) => cleanup(key(book, m))));
  return removed.length > 0;
}
