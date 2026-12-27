import type { Book, DirRef, FolderBook, Source } from '../types/model.ts';
import type { ScanGroup } from '../types/provider.ts';
import type { ImportJob } from '../core/importqueue.ts';
import { books } from '../core/books.ts';
import { isLoose, isMerged, isWhole } from '../core/sources.ts';
import { norm } from '../core/match.ts';
import { observeSource } from '../core/refresh.ts';
import { folder, isPackGroup, sameDir, sourceMatches } from './relink.ts';
import { autoMatch } from './pairing.ts';

interface Ref {
  book: FolderBook;
  source: Source;
}
export interface Hit extends Ref {
  group: ScanGroup;
  valid: () => boolean;
  physical: boolean;
}
const bucket = (g: Source | ScanGroup) =>
  isPackGroup(g) ? 'p:' + g.locator?.uri + ':' + (g.locator?.group ?? g.file?.[0]?.name) : 'd:' + norm(g.title);
const rootKey = (roots: readonly DirRef[]) => JSON.stringify(roots.map((r) => r.name).sort());

export function importIndex(job: ImportJob) {
  const refs = new Map<string, Set<Ref>>(),
    roots = new Map<string, Set<FolderBook>>(),
    remove = new Map<string, () => void>();
  let loose: Book | undefined;
  function index(id: string) {
    remove.get(id)?.();
    remove.delete(id);
    const b = books.get(id);
    if (!b) return;
    if (isLoose(b)) {
      loose = b;
      remove.set(id, () => {
        if (loose === b) loose = undefined;
      });
      return;
    }
    const book = folder(b);
    if (!book) return;
    const clean: (() => void)[] = [];
    function add<T>(map: Map<string, Set<T>>, k: string, x: T) {
      let a = map.get(k);
      if (!a) map.set(k, (a = new Set()));
      a.add(x);
      clean.push(() => {
        a.delete(x);
        if (!a.size) map.delete(k);
      });
    }
    for (const source of book.sources) add(refs, bucket(source), { book, source });
    if (book.roots?.length && isMerged(book)) add(roots, rootKey(book.roots), book);
    remove.set(id, () => {
      for (const f of clean) f();
    });
  }
  for (const id of books.keys()) index(id);
  async function match(group: ScanGroup, auto: boolean) {
    const candidates = [...(refs.get(bucket(group)) ?? [])],
      hits: Hit[] = [],
      possible = new Set<Book>();
    for (let i = 0; i < candidates.length; i += 8) {
      job.check();
      const chunk = candidates.slice(i, i + 8);
      const matches = await job.wait(
        Promise.all(
          chunk.map(async ({ book, source }) => {
            const guard = observeSource(source);
            const same = sourceMatches(source, group);
            const physical = !!same && (await same);
            if (!guard.valid() || books.get(book.id) !== book || !book.sources.includes(source)) return;
            if (!physical) {
              if (auto && group.dir && !isPackGroup(group)) possible.add(book);
              if (source.dir || isPackGroup(group) || !source.path || source.path !== group.path || !isMerged(book))
                return;
            }
            return { book, source, group, physical, valid: guard.valid };
          }),
        ),
      );
      for (const h of matches) if (h) hits.push(h);
      if (i % 64 === 56) await job.wait(new Promise<void>((ok) => setTimeout(ok, 0)));
    }
    if (auto && possible.size && !hits.some((h) => isWhole(h.book, h.source))) {
      const guards = new Map(candidates.map(({ source }) => [source, observeSource(source)]));
      const autos = await job.wait(autoMatch(group, possible, job.signal));
      for (const p of autos) {
        const book = folder(p.book),
          guard = guards.get(p.source);
        if (book && guard?.valid() && !hits.some((h) => h.source === p.source))
          hits.push({ book, source: p.source, group, valid: guard.valid, physical: false });
      }
    }
    return hits.filter((h) => h.valid() && books.get(h.book.id) === h.book && h.book.sources.includes(h.source));
  }
  async function findMerged(selected: readonly DirRef[], groups: readonly ScanGroup[], hits: Hit[]) {
    if (selected.length)
      for (const book of roots.get(rootKey(selected)) ?? []) {
        const left = new Set(book.roots);
        for (const r of selected)
          for (const old of left)
            if (r.name === old.name && (await job.wait(sameDir(old, r)))) {
              left.delete(old);
              break;
            }
        if (!left.size && books.get(book.id) === book) return book;
      }
    const byBook = new Map<FolderBook, Hit[]>();
    for (const h of hits)
      if (!isWhole(h.book, h.source) && h.book.sources.length === groups.length) {
        let a = byBook.get(h.book);
        if (!a) byBook.set(h.book, (a = []));
        a.push(h);
      }
    for (const [book, a] of byBook) if (pairVolumes(book, a).size === groups.length) return book;
  }
  return { index, match, findMerged, loose: () => loose };
}
export function pairVolumes(book: FolderBook, hits: readonly Hit[]) {
  const out = new Map<ScanGroup, Source>(),
    left = new Set(book.sources);
  for (const physical of [true, false])
    for (const h of hits) {
      if (h.book === book && h.physical === physical && h.valid() && !out.has(h.group) && left.delete(h.source))
        out.set(h.group, h.source);
    }
  return out;
}
