import type { Book, BookBase, Page, Source } from '../types/model.ts';
import type { DirListing, DirContent } from '../types/provider.ts';
import { byTime, fileOf, natural, orderOf, pairPbf, pairSubs } from './model.ts';
import { allPages, keyOf, makePage, samePages, settle } from './sources.ts';
import { clonePage } from './shape.ts';
import { bindPbf, setSubs } from './sidecars.ts';

export function observeSource(source: Source) {
  const { dir, file, locator, key } = source,
    generation = locator?.generation,
    group = locator?.group,
    uri = locator?.uri;
  return {
    source,
    valid: () =>
      source.key === key &&
      source.dir === dir &&
      source.file === file &&
      source.locator?.generation === generation &&
      source.locator?.group === group &&
      source.locator?.uri === uri,
  };
}
export type Observation = ReturnType<typeof observeSource> & {
  result: DirListing | 'broken' | (Pick<DirContent, 'names'> & Partial<DirContent>);
  reset?: boolean;
};
export interface PageDelta {
  added: number;
  removed: number;
  visible: boolean;
  availability: boolean;
  sort: boolean;
  times: boolean;
  subs: boolean;
  pbf: boolean;
  odd: boolean;
  denied: boolean;
  busy: boolean;
  broken: boolean;
}

export function planRefresh(book: Book, observations: readonly Observation[]) {
  const d: PageDelta = {
    added: 0,
    removed: 0,
    visible: false,
    availability: false,
    sort: false,
    times: false,
    subs: false,
    pbf: false,
    odd: false,
    denied: false,
    busy: false,
    broken: false,
  };
  const active = new Set<Source>(book.sources),
    patches = new Map<Page, Page>(),
    missing = new Map<Source, boolean>(),
    odd = new Map<Source, Source['odd']>();
  const byKey = new Map<string, Page[]>(),
    removed = new Set<Page>(),
    fresh: Page[] = [];
  for (const p of allPages(book)) {
    const k = keyOf(p);
    let a = byKey.get(k);
    if (!a) byKey.set(k, (a = []));
    a.push(p);
  }
  for (const { source: s, result: r, valid, reset } of observations) {
    if (!valid() || !active.delete(s)) continue;
    if (r === 'denied' || r === 'busy') {
      d[r] = true;
      continue;
    }
    const gone = r === 'gone' || r === 'broken';
    if (!!s.missing !== gone) missing.set(s, gone);
    if (r === 'broken') d.broken = true;
    if (gone) continue;
    if (r.subs && JSON.stringify(r.odd) !== JSON.stringify(s.odd)) odd.set(s, r.odd);
    const names = new Set(r.names),
      pbf = r.pbf && pairPbf(r.names, r.pbf),
      subs = r.subs && pairSubs(r.names, r.subs);
    function keep(p: Page) {
      if (typeof r === 'string') return;
      const f = fileOf(p),
        next = { ...p };
      if (pbf) bindPbf(next, 'file', pbf.get(f));
      const sub = !!subs && setSubs(next, subs.get(f) ?? []);
      if (reset || r.times) next.lastModified = r.times?.get(f);
      if (next.pbf !== p.pbf || sub || next.lastModified !== p.lastModified) {
        d.subs ||= sub;
        d.pbf ||= next.pbf !== p.pbf;
        d.times ||= next.lastModified !== p.lastModified;
        patches.set(p, next);
      }
    }
    for (const p of byKey.get(s.key) ?? [])
      if (names.delete(fileOf(p))) keep(p);
      else removed.add(p);
    for (const name of [...names].sort(natural)) {
      const p = makePage(s.key, name);
      fresh.push(p);
      keep(p);
    }
  }
  const next: BookBase = {
    ...book,
    sources: book.sources.map((s) =>
      missing.has(s) || odd.has(s)
        ? {
            ...s,
            ...(missing.has(s) && { missing: missing.get(s) ? (true as const) : undefined }),
            ...(odd.has(s) && { odd: odd.get(s) }),
          }
        : s,
    ),
  };
  if (removed.size || fresh.length) {
    next.pages = next.pages.filter((p) => !removed.has(p)).concat(fresh);
    if (next.parked) next.parked = next.parked.filter((p) => !removed.has(p));
  }
  if (!book.virtual) settle(next);
  d.visible = !samePages(book.pages, next.pages);
  d.added = fresh.length;
  d.removed = removed.size;
  d.availability = !!missing.size;
  d.odd = !!odd.size;
  d.sort = d.visible || (d.times && byTime(orderOf(book)));
  return {
    delta: d,
    draft() {
      const draft = { ...book },
        base: BookBase = draft;
      const copy = (p: Page) => {
        const q = clonePage(p),
          patch = patches.get(p);
        if (patch)
          for (const k of ['lastModified', 'pbf', 'subs'] as const)
            if (patch[k] === undefined) delete q[k];
            else Reflect.set(q, k, patch[k]);
        return q;
      };
      base.sources = next.sources;
      base.pages = next.pages.map(copy);
      if (next.parked?.length) base.parked = next.parked.map(copy);
      else delete base.parked;
      if (d.added || d.removed || d.times || d.visible || d.availability) delete draft.folderTime;
      return draft;
    },
    apply() {
      for (const [s, gone] of missing)
        if (gone) s.missing = true;
        else delete s.missing;
      for (const [s, found] of odd)
        if (found) s.odd = found;
        else delete s.odd;
      for (const [p, q] of patches) {
        p.lastModified = q.lastModified;
        if (q.pbf) p.pbf = q.pbf;
        else delete p.pbf;
        if (q.subs) p.subs = q.subs;
        else delete p.subs;
      }
      const target: BookBase = book;
      if (d.visible) target.pages = next.pages;
      if (next.parked?.length) target.parked = next.parked;
      else delete target.parked;
      if (d.added || d.removed || d.times || d.visible || d.availability) delete book.folderTime;
      return d;
    },
  };
}

export function reuseRefresh(target: BookBase, draft: BookBase) {
  const old = new Map(allPages(target).map((p) => [p.name, p]));
  function reuse(pages: Page[]) {
    for (const [i, next] of pages.entries()) {
      const p = old.get(next.name);
      if (!p) continue;
      for (const k of ['lastModified', 'pbf', 'subs'] as const)
        if (next[k] === undefined) delete p[k];
        else Reflect.set(p, k, next[k]);
      pages[i] = p;
    }
  }
  reuse(draft.pages);
  if (draft.parked) reuse(draft.parked);
  if (samePages(target.pages, draft.pages)) draft.pages = target.pages;
  if (target.parked && draft.parked && samePages(target.parked, draft.parked)) draft.parked = target.parked;
  for (const [i, s] of draft.sources.entries()) {
    if (s.missing) target.sources[i].missing = true;
    else delete target.sources[i].missing;
    if (s.odd) target.sources[i].odd = s.odd;
    else delete target.sources[i].odd;
  }
  draft.sources = target.sources;
}
