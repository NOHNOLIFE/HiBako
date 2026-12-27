import type { Book, DirRef, FileRef, Source } from '../types/model.ts';
import type { FsDriver } from '../types/provider.ts';
import { accessChanged, allPages, down } from './sources.ts';
import { isLoose, readablePage } from './live.ts';
import { isDead, needsAccess, probe, requestAccess, unavailable } from './handles.ts';
import { origin, virtualExpired } from './virtual.ts';
export function expired(b: Book): boolean {
  if (b.virtual) return virtualExpired(b);
  return isLoose(b) ? !b.pages.some(readablePage) : b.sources.every((s) => down(b, s));
}
export const looseLost = (b: Book): boolean => isLoose(b) && b.pages.some((p) => !readablePage(p));
export const lostSources = (b: Book): number =>
  (b.sources?.length ?? 0) > 1 && !expired(b) ? b.sources.filter((s) => down(b, s)).length : 0;
export type SourceState = 'gone' | 'ask' | undefined;
export const sourceState = (b: Book, s: Source): SourceState =>
  !down(b, s) ? undefined : [s.dir, ...(s.file ?? [])].some((h) => h && (needsAccess(h) || isDead(h))) ? 'ask' : 'gone';
export const goneSources = (b: Book): Source[] =>
  lostSources(b) ? b.sources.filter((s) => sourceState(b, s) === 'gone') : [];
export const handlesOf = (list: readonly Book[]): DirRef[] =>
  list
    .flatMap((b) => [...b.sources.map((s) => s.dir), ...(('roots' in b && b.roots) || [])])
    .filter((h): h is DirRef => !!h);
const packFiles = (b: Book) => b.sources.flatMap((s) => s.file ?? []);
export function accessTarget(b: Book): DirRef | FileRef | undefined {
  if (b.virtual) {
    const seen = new Set<Book>();
    for (const p of allPages(b)) {
      const o = origin(p);
      if (!o || seen.has(o.book)) continue;
      const loose = isLoose(o.book),
        ref = loose ? o.page.handle : accessTarget(o.book);
      if (ref && needsAccess(ref)) return ref;
      if (!loose) seen.add(o.book);
    }
    return undefined;
  }
  if (isLoose(b)) return b.pages.find((p) => p.handle && needsAccess(p.handle))?.handle;
  const ref = b.sources.find((s) => s.dir && needsAccess(s.dir))?.dir ?? packFiles(b).find(needsAccess);
  return ref && (('roots' in b && b.roots?.find(needsAccess)) || ref);
}
export const isLost = (b: Book): boolean => expired(b) && !accessTarget(b);

export async function probeAll(list: readonly Book[], io?: FsDriver, ask = false): Promise<Set<DirRef | FileRef>> {
  const dirs = handlesOf(list),
    files = new Set(list.flatMap(packFiles)),
    album = list.find(isLoose),
    sample: FileRef[] = [];
  if (album) {
    const step = album.pages.length <= 32 ? 1 : Math.ceil(album.pages.length / 8);
    for (let i = 0; i < album.pages.length; i += step) {
      const { handle } = album.pages[i];
      if (handle) {
        sample.push(handle);
        files.add(handle);
      }
    }
  }
  for (const b of list)
    if (b.virtual)
      for (const p of allPages(b)) {
        const o = origin(p);
        if (o && isLoose(o.book) && o.page.handle) files.add(o.page.handle);
      }

  let dirty = false,
    timer: ReturnType<typeof setTimeout> | undefined;
  function flush() {
    if (!dirty) return;
    dirty = false;
    clearTimeout(timer);
    timer = undefined;
    accessChanged(list);
  }
  function changed() {
    dirty = true;
    if (!ask) timer ??= setTimeout(flush, 50);
  }
  const pending = await probe(dirs, [...files], io, changed);
  if (ask) {
    for (const b of list) {
      const ref = accessTarget(b);
      if (!ref || pending.has(ref)) continue;
      if ((await requestAccess(ref, io)) === 'granted') {
        const recheck = (h: DirRef | FileRef) => !pending.has(h) && needsAccess(h);
        const rest = await probe(dirs.filter(recheck), [...files].filter(recheck), io, changed);
        for (const h of rest) pending.add(h);
      }
      break;
    }
  }
  flush();
  if (!album || album.pages.length <= 32) return pending;
  const verify = sample.every(unavailable),
    rest: FileRef[] = [];
  for (const { handle } of album.pages)
    if (handle && !files.has(handle) && (verify || needsAccess(handle))) rest.push(handle);
  if (rest.length) void probe([], rest, io, changed).then(flush);
  return pending;
}
