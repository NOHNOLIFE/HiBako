import type { Book } from '../types/model.ts';
import type { DeletePlan } from '../core/bookremoval.ts';
import { planDeletion } from '../core/bookremoval.ts';
import { state } from '../core/bookstate.ts';
import { books, removeBooks, requireSaved } from '../core/books.ts';
import { expired } from '../core/status.ts';
import { emit } from '../core/events.ts';
import { fmt } from '../core/locale.ts';
import { forgetBooks } from '../reader/thumbs.ts';
import { current, flush, successorOf, leave } from '../reader/session.ts';
import { sortRequests } from '../reader/sort.ts';

export const deletion = (list: readonly Book[]) => planDeletion(list, books.values(), (b) => state(b).base?.instance);
export function refsNote(plan: DeletePlan) {
  const n = plan.affected.size;
  return n ? '\n' + fmt(plan.targets.size > 1 ? 'confirmRemoveRefsN' : 'confirmRemoveRefs', { n }) : '';
}
export async function discardPlan(plan: DeletePlan, next?: Book | null) {
  const list = [...plan.targets.values()],
    gone = new Set(list);
  if (!list.length || list.some((b) => books.get(b.id) !== b)) return false;
  for (const { book } of plan.affected.values()) if (books.has(book.id) && books.get(book.id) !== book) return false;
  const cur = current;
  if (cur && gone.has(cur) && next === undefined) next = successorOf(cur, gone);
  flush();
  requireSaved(await removeBooks(list, plan));
  if (cur && cur === current && gone.has(cur)) {
    if (next && (gone.has(next) || books.get(next.id) !== next || expired(next))) next = successorOf(cur, gone);
    leave(next && books.get(next.id) === next && !gone.has(next) && !expired(next) ? next : null);
  }
  for (const b of list) sortRequests.delete(b);
  forgetBooks(new Set(list.filter((b) => !books.has(b.id)).map((b) => b.id)));
  emit('books');
  return true;
}
