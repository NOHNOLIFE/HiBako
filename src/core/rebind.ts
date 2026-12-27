import type { Book, DirRef, LoosePage, Page, PageName, Source } from '../types/model.ts';
import type { DirContent, ScanSub } from '../types/provider.ts';
import { planRefresh, observeSource } from './refresh.ts';
import { fileOf } from './model.ts';
import { allPages, keyOf } from './sources.ts';
import { bindPbf, addSubs, subEntries } from './sidecars.ts';
import { live, pbfLive, subLive } from './live.ts';
import { looseMatch, addLooseSubs } from './loose.ts';

export interface ApplyNamesResult {
  added: number;
  removed: number;
  subs: boolean;
}
export type LooseSubEntry = ScanSub;
export interface ReconnectGroup {
  dir?: DirRef;
  pages: Page[];
  subs?: LooseSubEntry[];
}

export function applyNames(
  book: Book,
  s: Source,
  listing: string[] | DirContent,
  reset = false,
  pbfFiles?: string[],
): ApplyNamesResult {
  const result = Array.isArray(listing) ? { names: listing, pbf: pbfFiles, subs: undefined } : listing;
  const { added, removed, subs } = planRefresh(book, [{ ...observeSource(s), result, reset }]).apply();
  return { added, removed, subs };
}
export function reconnect(book: Book, group: ReconnectGroup, s: Source | undefined = book.sources?.[0]): number {
  const byName = new Map<PageName, Page>(group.pages.map((p): [PageName, Page] => [p.name, p]));
  const pairs: [Page, Page][] = s
    ? allPages(book)
        .filter((p) => keyOf(p) === s.key)
        .map((p): [Page, Page | undefined] => [p, byName.get(fileOf(p))])
        .filter((x): x is [Page, Page] => !!x[1])
    : (looseMatch(allPages(book), group.pages) as [Page, Page][]);
  for (const [p, fresh] of pairs) {
    const file = live.get(fresh);
    if (file) live.set(p, file);
    else live.delete(p);
    if (fresh.handle) (p as LoosePage).handle = fresh.handle;
    else delete p.handle;
    const pbf = pbfLive.get(fresh);
    if (pbf) pbfLive.set(p, pbf);
    if (fresh.pbf?.handle) bindPbf(p, 'handle', fresh.pbf.handle);
    const subs = subLive.get(fresh);
    if (subs) subLive.set(p, subs);
    if (!s && fresh.subs) addSubs(p, subEntries(fresh));
    p.lastModified = fresh.lastModified;
  }
  if (!s) addLooseSubs(book, group.subs);
  if (pairs.length && group.dir && s) {
    s.dir = group.dir;
    delete s.missing;
  }
  return pairs.length;
}
