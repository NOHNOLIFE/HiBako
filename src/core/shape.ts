import type { Book, BookBase, DirRef, FolderBook, FolderPage, Page, Source } from '../types/model.ts';
import type { ScanGroup } from '../types/provider.ts';
import { fileOf } from './model.ts';
import { allPages, keyOf, makePage, mergeKeys, settle } from './sources.ts';
import { hibDir, homeOf, isPackPlaced, under } from './hibpath.ts';
import { folderSource, newBook } from './normalize.ts';
import { live, pbfLive, subLive } from './live.ts';
import { clearPageData } from './virtual.ts';
import { bindPbf, setSubs, subEntries } from './sidecars.ts';

export interface ShapeRoot {
  at: 'folder' | 'pack' | 'multiple';
  root: string;
  title: string;
  dir?: DirRef;
  parent?: DirRef;
  roots?: DirRef[];
}
interface Volume {
  group: ScanGroup;
  key: string;
  previous?: Source;
}
export interface ShapePlan {
  root: ShapeRoot;
  volumes: Volume[];
  previous?: FolderBook;
  policy: 'observe' | 'link' | 'replace' | 'replaceVolume';
  remaining: Source[];
  names: Map<ScanGroup, Map<string, string>>;
  removed: Map<string, null>;
}
export const mergedShape = (groups: readonly ScanGroup[], root: ShapeRoot) =>
  groups.length !== 1 || root.at === 'multiple' || !!hibDir(groups[0], { at: root.at, root: root.root });

export function planBookShape(
  groups: readonly ScanGroup[],
  root: ShapeRoot,
  previous: FolderBook | undefined,
  policy: ShapePlan['policy'],
  pairs: ReadonlyMap<ScanGroup, Source> = new Map(),
): ShapePlan {
  if (!groups.length) throw new RangeError('no groups');
  const merged = mergedShape(groups, root),
    left = new Set(previous?.sources),
    used = new Set(previous?.sources.map((s) => s.key)),
    names = new Map<ScanGroup, Map<string, string>>();
  const volumes = mergeKeys(groups).map(({ group, key }): Volume => {
    const source = pairs.get(group);
    if (source) {
      const old = source.locator,
        fresh = group.locator;
      if (
        !left.delete(source) ||
        isPackPlaced(source) !== isPackPlaced(group) ||
        (isPackPlaced(group) &&
          (old?.uri !== fresh?.uri ||
            (old?.group && (old.group !== fresh?.group || (old.generation ?? 0) > (fresh.generation ?? 0)))))
      )
        throw new Error('invalid source pairing');
    }
    const base = merged ? (root.at === 'multiple' ? '' : hibDir(group, { at: root.at, root: root.root })) || key : '';
    let k = source?.key ?? base;
    if (!source) {
      if (!k && used.has(k)) throw new Error('unpaired single source');
      for (let n = 2; used.has(k); n++) k = base + ' (' + n + ')';
    }
    used.add(k);
    names.set(group, new Map(group.pages.map((p) => [fileOf(p), makePage(k, fileOf(p)).name])));
    return { group, key: k, previous: source };
  });
  const removed = new Map<string, null>();
  if (previous && (policy === 'replace' || policy === 'replaceVolume')) {
    const keep = new Set([...names.values()].flatMap((m) => [...m.values()]));
    const untouched = new Set([...left].map((s) => s.key));
    for (const p of allPages(previous))
      if (!keep.has(p.name) && (policy === 'replace' || !untouched.has(keyOf(p)))) removed.set(p.name, null);
  }
  return { root, volumes, previous, policy, remaining: [...left], names, removed };
}

export function transferFiles(from: Page, to: Page) {
  const f = live.get(from),
    p = pbfLive.get(from),
    s = subLive.get(from);
  if (f) live.set(to, f);
  else live.delete(to);
  if (p) pbfLive.set(to, p);
  else pbfLive.delete(to);
  if (s) subLive.set(to, new Map(s));
  else subLive.delete(to);
}
export function clonePage<P extends Page>(page: P): P {
  const next = { ...page };
  transferFiles(page, next);
  return next;
}
export function bookDraft<T extends Book>(book: T): T {
  const next = { ...book },
    base: BookBase = next;
  base.sources = book.sources.map((s) => ({ ...s }));
  base.pages = book.pages.map(clonePage);
  if (book.parked) base.parked = book.parked.map(clonePage);
  next.bookmarks = [...book.bookmarks];
  if ('roots' in book && book.roots && 'roots' in next) next.roots = [...book.roots];
  return next;
}

export function withSources(
  book: FolderBook,
  groups: readonly ScanGroup[],
  pairs: ReadonlyMap<ScanGroup, Source>,
  root: { dir: DirRef; path: string } | undefined,
  dirs: readonly DirRef[],
): FolderBook {
  const inner = root && groups.every((g) => hibDir(g, { at: 'folder', root: root.path })),
    shape: ShapeRoot = {
      at: inner ? 'folder' : 'multiple',
      root: root?.path ?? '',
      title: book.title,
      ...(root && { dir: root.dir }),
    },
    next = materializeShape(planBookShape(groups, shape, book, 'link', pairs));
  if (root) return next;
  if (book.path && groups.some((g) => under(homeOf(g), book.path!) != null)) {
    delete next.path;
    delete next.roots;
  } else if (!book.path && book.roots?.length) next.roots = [...book.roots, ...dirs];
  return next;
}
export function withoutSources(book: FolderBook, keys: ReadonlySet<string>) {
  const next = bookDraft(book),
    base: BookBase = next,
    keep = (p: Page) => !keys.has(keyOf(p)),
    removed = new Map<string, null>();
  for (const p of allPages(book)) if (!keep(p)) removed.set(p.name, null);
  base.sources = next.sources.filter((s) => !keys.has(s.key));
  base.pages = next.pages.filter(keep);
  base.parked = next.parked?.filter(keep);
  delete next.folderTime;
  clearPageData(next, new Set(removed.keys()));
  const [left, more] = next.sources;
  if (left?.dir && left.path && !more && (!next.path || under(left.path, next.path) == null)) {
    next.path = left.path;
    next.roots = [left.dir];
  }
  settle(next);
  return { book: next, removed };
}
export function materializeShape(plan: ShapePlan): FolderBook {
  const { root, volumes, previous, policy } = plan,
    first = volumes[0],
    single = !first.key && volumes.length === 1 && !plan.remaining.length,
    old = new Map(previous ? allPages(previous).map((p) => [p.name, p]) : []),
    pages = new Map<string, FolderPage>(),
    sources: Source[] = [];
  for (const { group: g, key, previous: s } of volumes) {
    const next = { ...s, ...folderSource(g, key) };
    delete next.missing;
    if (!g.odd) delete next.odd;
    if (!g.dir) delete next.dir;
    if (!g.path && isPackPlaced(g)) delete next.path;
    if (isPackPlaced(g)) {
      if (!g.encrypted) delete next.enc;
      if (!g.parent && s?.locator?.generation !== g.locator?.generation) delete next.parent;
    }
    if (root.parent) next.parent = root.parent;
    sources.push(next);
    for (const p of g.pages) {
      const name = plan.names.get(g)!.get(fileOf(p))!,
        prior = old.get(name);
      const q: FolderPage = { ...prior, ...p, name, handle: undefined, ref: undefined };
      delete q.handle;
      delete q.ref;
      if (key) q.src = key;
      if (prior) {
        q.lastModified = p.lastModified;
        q.pbf = prior.pbf;
        bindPbf(q, 'file', p.pbf?.file);
        setSubs(
          q,
          subEntries(p).map((x) => x.file),
        );
      }
      transferFiles(p, q);
      pages.set(name, q);
    }
  }
  if (policy !== 'replace') {
    const rest = new Set(plan.remaining.map((s) => s.key));
    const outside = (s: Source) => !!previous?.path && under(homeOf(s), previous.path) == null;
    for (const s of plan.remaining) sources.push(policy === 'observe' && !outside(s) ? { ...s, missing: true } : s);
    if (previous)
      for (const p of previous.pages.concat(previous.parked ?? []))
        if (rest.has(keyOf(p))) pages.set(p.name, clonePage(p));
  }
  if (previous && (policy === 'link' || policy === 'replaceVolume')) {
    const order = new Map(previous.sources.map((s, i) => [s.key, i]));
    sources.sort((a, b) => (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity));
  }
  const list: FolderPage[] = [];
  if (previous)
    for (const p of old.values()) {
      const q = pages.get(p.name);
      if (q) {
        list.push(q);
        pages.delete(p.name);
      }
    }
  for (const p of pages.values()) list.push(p);
  const path = single ? first.group.path : root.root,
    roots = root.roots ?? (root.dir ? [root.dir] : undefined);
  const book: FolderBook = {
    ...(previous ?? newBook()),
    virtual: undefined,
    title: single ? (first.group.title ?? root.title) : (previous?.title ?? root.title),
    ...(path && { path }),
    ...(roots?.length && !single && { roots }),
    sources: [sources[0], ...sources.slice(1)],
    pages: list,
    parked: undefined,
  };
  book.bookmarks = [...book.bookmarks];
  delete book.folderTime;
  settle(book);
  return book;
}
