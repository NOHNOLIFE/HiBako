import type { Book, Page } from '../types/model.ts';
import type { ResourceReader, FileStat } from '../types/provider.ts';
import { originOf } from './virtual.ts';
import { background } from './books.ts';
import { fileOf, maxPageTime } from './model.ts';
import { sourceOf } from './sources.ts';
import { errName } from './handles.ts';
import { live } from './live.ts';

interface Options extends Pick<ResourceReader, 'stat'> {
  active(): boolean;
  turn?(): Promise<void>;
}
type Scope = string | object;
const pending = new Map<Scope, Map<string, Promise<FileStat>>>();
function shared(scope: Scope, key: string, read: () => Promise<FileStat>): Promise<FileStat> {
  let run = pending.get(scope);
  if (!run) pending.set(scope, (run = new Map()));
  const old = run.get(key);
  if (old) return old;
  const job = Promise.resolve()
    .then(read)
    .finally(() => {
      run.delete(key);
      if (!run.size) pending.delete(scope);
    });
  run.set(key, job);
  return job;
}

export function syncTimes(book: Book): void {
  if (!book.virtual) return;
  for (const p of book.pages) {
    const value = originOf(book, p)?.page.lastModified;
    if (p.lastModified !== value) {
      p.lastModified = value;
      delete book.folderTime;
    }
  }
}
export function folderReady(book: Book): boolean {
  syncTimes(book);
  return book.folderTime !== undefined && book.folderTime === maxPageTime(book.pages);
}

export async function ensurePageTimes(
  book: Book,
  pages: readonly Page[],
  opts: Options,
  changed?: Set<Book>,
): Promise<'complete' | 'partial' | 'cancelled'> {
  const list = book.pages,
    sources = book.sources,
    active = () => opts.active() && book.pages === list && book.sources === sources,
    stopped = new Set<Scope>(),
    seen = new Set<Page>(),
    staged: { page: Page; book: Book; lastModified: number; valid(): boolean }[] = [];
  for (const page of pages) {
    if (!active()) return 'cancelled';
    const real = originOf(book, page);
    if (!real) continue;
    const { book: b, page: p } = real;
    if (Number.isFinite(p.lastModified) || seen.has(p)) continue;
    seen.add(p);
    const s = sourceOf(b, p),
      l = s?.locator,
      ref = live.get(p) ?? p.handle ?? s?.dir,
      scope = ref ?? (l?.group ? JSON.stringify([l.group, l.generation, l.version]) : (s ?? p)),
      key = l ? JSON.stringify([l.uri, l.generation, l.version, fileOf(p)]) : fileOf(p),
      version = l?.version,
      generation = l?.generation,
      originPages = b.pages;
    if (stopped.has(scope)) continue;
    const valid = () =>
      active() &&
      b.pages === originPages &&
      (!page.ref || originOf(book, page)?.page === p) &&
      sourceOf(b, p) === s &&
      s?.locator === l &&
      l?.version === version &&
      l?.generation === generation &&
      (live.get(p) ?? p.handle ?? s?.dir) === ref;
    if (opts.turn) await opts.turn();
    if (!valid()) return 'cancelled';
    try {
      const { lastModified } = await shared(scope, key, () => opts.stat(book, page));
      if (!valid()) return 'cancelled';
      if (Number.isFinite(lastModified)) staged.push({ page: p, book: b, lastModified, valid });
    } catch (e) {
      if (!valid()) return 'cancelled';
      const name = errName(e);
      if (name === 'TimeoutError' || name === 'NotAllowedError' || name === 'SecurityError') stopped.add(scope);
      else if (name === 'AbortError') return 'cancelled';
      else if (name !== 'NotFoundError' && name !== 'NotReadableError') throw e;
    }
  }
  if (!active() || staged.some((x) => !x.valid())) return 'cancelled';
  for (const x of staged) {
    x.page.lastModified = x.lastModified;
    changed?.add(x.book);
  }
  if (book.virtual) for (const page of pages) page.lastModified = originOf(book, page)?.page.lastModified;
  return pages.every((p) => Number.isFinite(p.lastModified)) ? 'complete' : 'partial';
}

export async function readSortTimes(
  book: Book,
  pages: readonly Page[],
  opts: Options,
  folder: boolean,
): Promise<boolean> {
  const changed = new Set<Book>(),
    list = book.pages,
    sources = book.sources;
  const valid = () => opts.active() && book.pages === list && book.sources === sources;
  if ((await ensurePageTimes(book, pages, opts, changed)) === 'cancelled' || !valid()) return false;
  if (book.virtual && changed.size) {
    await background([...changed], ['pages']);
    if (!valid()) return false;
    syncTimes(book);
  }
  if (folder) {
    const max = maxPageTime(list);
    if (max === undefined) delete book.folderTime;
    else book.folderTime = max;
    await background([book], ['pages', 'folderTime']);
  } else if (!book.virtual && changed.size) await background([book], ['pages']);
  return valid();
}
