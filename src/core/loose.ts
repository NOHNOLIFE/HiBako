import type { BookBase, FolderPage, LoosePage, Page } from '../types/model.ts';
import type { FsDriver, ScanSub } from '../types/provider.ts';
import { fileOf, kindOf, pairSubs } from './model.ts';
import { timed, sameEntry, fsOf } from './handles.ts';
import { live, pbfLive, subLive } from './live.ts';
import { looseNames, sameLooseMeta } from './looseplan.ts';
import type { AlbumPage } from './looseplan.ts';
import { allPages } from './sources.ts';
import { bindPbf, addSubs, subEntries, liveSubs } from './sidecars.ts';

const pathOf = (p: Page): string | undefined => ('path' in p ? p.path : undefined);
export function addLooseSubs(book: Pick<BookBase, 'pages' | 'parked'>, subs: readonly ScanSub[] = []): number {
  let n = 0;
  const media = allPages(book).filter((p) => isMediaName(fileOf(p)));
  for (const e of subs) {
    const pick = (list: Page[]): Page[] => {
      const map = pairSubs(list.map(fileOf), [e.file]);
      return list.filter((p) => map.has(fileOf(p)));
    };
    let hit = pick(media.filter((p) => (pathOf(p) ?? '') === (e.path ?? '')));
    if (!hit.length) hit = pick(media.filter((p) => related(pathOf(p), e.path)));
    for (const p of hit) addSubs(p, [e]);
    if (hit.length) n++;
  }
  return n;
}
const related = (a = '', b = ''): boolean => !a || !b || a === b || a.endsWith('/' + b) || b.endsWith('/' + a);
interface Meta {
  size?: number;
  lastModified?: number;
}
async function meta(p: Page, io?: FsDriver): Promise<Meta> {
  const h = p.handle;
  const f = live.get(p) ?? (h ? await timed(h, () => fsOf(io).getFile(h)).catch(() => null) : null);
  return f ? { size: f.size, lastModified: f.lastModified } : p;
}
const asLoose = (p: FolderPage | LoosePage): LoosePage => p as LoosePage;
async function looseEvidence(local: readonly Page[], pages: readonly (FolderPage | LoosePage)[], io?: FsDriver) {
  const byFile = new Map<string, Page[]>(),
    matches = new Map<Page, Page>(),
    cache = new Map<Page, Meta>();
  const read = async (p: Page) => {
    if (!cache.has(p)) cache.set(p, await meta(p, io));
    return cache.get(p)!;
  };
  function index(p: Page) {
    const key = fileOf(p),
      list = byFile.get(key);
    if (list) list.push(p);
    else byFile.set(key, [p]);
  }
  for (const p of local) index(p);
  for (const p of pages) {
    let found: Page | undefined;
    const sameName = byFile.get(fileOf(p)) ?? [];
    if (p.handle)
      for (const q of sameName) {
        if (q.handle && related(pathOf(q), pathOf(p)) && (await sameEntry(q.handle, p.handle, io))) {
          found = q;
          break;
        }
      }
    if (!found)
      for (const q of sameName) {
        if (q.handle && p.handle) continue;
        if ((pathOf(q) ?? '') !== (pathOf(p) ?? '') || !sameLooseMeta(await read(p), await read(q))) continue;
        if (found) {
          found = undefined;
          break;
        }
        found = q;
      }
    if (found) matches.set(p, found);
    else index(p);
  }
  return matches;
}
export async function addLoose(
  book: BookBase,
  pages: ReadonlyArray<FolderPage | LoosePage>,
  subs: readonly ScanSub[] = [],
  io?: FsDriver,
): Promise<Map<string, string>> {
  const allocate = looseNames(new Set(allPages(book).map((p) => p.name))),
    out = new Map<string, string>();
  const matches = await looseEvidence(allPages(book), pages, io);
  for (const page of pages) {
    const p: AlbumPage = asLoose(page),
      old = p.name,
      file = fileOf(p),
      same = matches.get(p);
    if (same) {
      (same as AlbumPage).looseId ??= crypto.randomUUID();
      if (p.handle) (same as LoosePage).handle = p.handle;
      const f = live.get(p);
      if (f) live.set(same, f);
      if (p.pbf?.handle) bindPbf(same, 'handle', p.pbf.handle);
      const pf = pbfLive.get(p);
      if (pf) pbfLive.set(same, pf);
      if (p.subs) addSubs(same, subEntries(p));
      const sl = subLive.get(p);
      if (sl) liveSubs(same, sl.values());
      out.set(old, same.name);
      continue;
    }
    const name = allocate(p);
    if (name !== file) p.file = file;
    p.name = name;
    p.looseId ??= crypto.randomUUID();
    book.pages.push(p);
    out.set(old, name);
  }
  addLooseSubs(book, subs);
  return out;
}
const isMediaName = (name: string): boolean => {
  const k = kindOf(name);
  return k === 'video' || k === 'audio';
};
export function looseMatch<P extends Page, C extends Page>(pages: readonly P[], cands: readonly C[]): Array<[P, C]> {
  const byFile = new Map<string, C[]>();
  for (const c of cands) {
    const k = fileOf(c);
    let list = byFile.get(k);
    if (!list) byFile.set(k, (list = []));
    list.push(c);
  }
  const fit = (a = '', b = ''): number =>
      a === b ? 3 : !a ? (b.includes('/') ? 0 : 1) : b.endsWith('/' + a) ? 2 : b && a.endsWith('/' + b) ? 1 : 0,
    pairs: Array<{ p: P; c: C; s: number }> = [];
  for (const p of pages) {
    const same = byFile.get(fileOf(p)) ?? [],
      sized = Number.isFinite(p.size) && isMediaName(fileOf(p));
    for (const c of same) {
      if (sized && c.size !== p.size) continue;
      const time = Number.isFinite(p.lastModified) && p.lastModified === c.lastModified,
        s = fit(pathOf(p), pathOf(c)) || (!pathOf(p) && (time || same.length === 1) ? 0.25 : 0);
      if (s) pairs.push({ p, c, s: s * 2 + Number(time) });
    }
  }
  pairs.sort((x, y) => y.s - x.s);
  const usedP = new Set<P>(),
    usedC = new Set<C>(),
    out: Array<[P, C]> = [];
  for (const { p, c } of pairs)
    if (!usedP.has(p) && !usedC.has(c)) {
      usedP.add(p);
      usedC.add(c);
      out.push([p, c]);
    }
  return out;
}
export async function mediaSizes(
  book: Pick<BookBase, 'pages' | 'parked'>,
  group: { pages?: Page[] } | null | undefined,
  io?: FsDriver,
): Promise<void> {
  const want = new Set(
    allPages(book)
      .filter((p) => Number.isFinite(p.size) && isMediaName(fileOf(p)))
      .map(fileOf),
  );
  for (const c of group?.pages ?? [])
    if (c.size == null && want.has(fileOf(c))) {
      const h = c.handle;
      const f = live.get(c) ?? (h ? await timed(h, () => fsOf(io).getFile(h)).catch(() => null) : null);
      if (f) c.size = f.size;
    }
}
