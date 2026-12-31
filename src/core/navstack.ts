import type { BookId, PageName } from '../types/model.ts';
import type { ShelfView } from '../types/prefs.ts';
import type { MainPage, OverviewPage } from '../types/route.ts';

export type NavView = ShelfView | 'expired';
export interface NavState {
  book: BookId | null;
  view: NavView | null;
  deck: boolean;
  doc?: { book: BookId; page: PageName } | null;
  over?: OverviewPage | null;
  from?: MainPage | null;
}
export interface NavStack {
  list: NavState[];
  at: number;
}

export const LIMIT = 50;
export const create = (): NavStack => ({ list: [], at: -1 });
export const same = (a: NavState, b: NavState): boolean =>
  a.book === b.book &&
  a.view === b.view &&
  a.deck === b.deck &&
  a.doc?.book === b.doc?.book &&
  a.doc?.page === b.doc?.page &&
  a.over === b.over &&
  a.from === b.from;
export function note(s: NavStack, now: NavState, auto = false): void {
  if (s.at < 0) {
    s.list = [now];
    s.at = 0;
    return;
  }
  if (same(s.list[s.at], now)) return;
  if (auto) {
    s.list[s.at] = now;
    return;
  }
  s.list.length = s.at + 1;
  s.list.push(now);
  if (s.list.length > LIMIT) s.list.shift();
  s.at = s.list.length - 1;
}
export function go(s: NavStack, d: number, ok: (state: NavState) => boolean = () => true): NavState | null {
  for (let i = s.at + d; i >= 0 && i < s.list.length; i += d)
    if (ok(s.list[i])) {
      s.at = i;
      return s.list[i];
    }
  return null;
}
