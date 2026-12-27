import type { Book, BookBase, FolderPage, Page, Source } from '../types/model.ts';
import type { FsDriver } from '../types/provider.ts';
import { fileOf, compareDirs, orderOf, sortedPages } from './model.ts';
import { timed, unavailable, watchAccess, errName, fsOf } from './handles.ts';
import { emit } from './events.ts';
import { live, isLoose, readablePage } from './live.ts';
import { origin } from './virtual.ts';
export { isLoose } from './live.ts';

export const allPages = (book: Pick<BookBase, 'pages' | 'parked'>): Page[] =>
  book.parked?.length ? book.pages.concat(book.parked) : book.pages;
export const keyOf = (page: Page): string => page.src ?? '';
export const sourceOf = (book: { sources?: Source[] }, page: Page): Source | undefined =>
  book.sources?.find((s) => s.key === keyOf(page));
export const isMerged = (book: { sources?: Source[] }): boolean => !!book.sources?.some((s) => s.key);
export const isWhole = (book: { sources: Source[] }, s: Source): boolean => !s.key && book.sources.length === 1;
export const makePage = (key: string, name: string): FolderPage =>
  key ? { name: key + '/' + name, src: key } : { name };
export const dirOf = (book: { sources?: Source[] }): ((p: Page) => string) => {
  const m = new Map<string, string>((book.sources ?? []).map((s): [string, string] => [s.key, s.path ?? s.key]));
  return (p) => (p.src != null ? (m.get(p.src) ?? p.src) : 'path' in p ? (p.path ?? '') : '');
};

export async function source(book: Book, page: Page, io?: FsDriver): Promise<File> {
  if (page.ref) {
    const o = origin(page);
    if (!o) throw new DOMException('', 'NotFoundError');
    return source(o.book, o.page, io);
  }
  const file = live.get(page);
  if (file) return file;
  const src = sourceOf(book, page),
    dir = src?.dir,
    ref = dir ?? page.handle;
  if (!ref) throw new DOMException('', 'NotFoundError');
  const report = watchAccess(ref);
  try {
    const handle = dir ? await timed(dir, () => fsOf(io).child(dir, fileOf(page))) : page.handle!;
    return await timed(ref, () => fsOf(io).getFile(handle));
  } catch (e) {
    let name = errName(e);
    if (dir && name === 'NotFoundError') {
      try {
        await timed(dir, () => fsOf(io).values(dir).next());
        name = undefined;
      } catch (error) {
        name = errName(error);
      }
    }
    if (src ? sourceOf(book, page) !== src || src.dir !== ref || src.missing : page.handle !== ref) throw e;
    if (name === 'NotFoundError' && report(src ? undefined : 'gone')) {
      if (src) src.missing = true;
      accessChanged([book]);
    } else if ((name === 'NotAllowedError' || name === 'SecurityError') && report('denied')) accessChanged([book]);
    throw e;
  }
}
export interface MergeGroup {
  path?: string;
  title?: string | null;
}
export function mergeKeys<G extends MergeGroup>(groups: Iterable<G>): Array<{ group: G; key: string }> {
  const list = [...groups].sort((a, b) => compareDirs(a.path ?? '', b.path ?? ''));
  const one = new Set(list.map((g) => (g.path ?? '').split('/')[0])).size === 1,
    seen = new Set<string>();
  return list.map((g) => {
    const parts = (g.path ?? g.title ?? '').split('/');
    const key = (one ? parts.slice(1).join('/') : parts.join('/')) || g.title || 'images';
    let k = key;
    for (let n = 2; seen.has(k); n++) k = key + ' (' + n + ')';
    seen.add(k);
    return { group: g, key: k };
  });
}
export const down = (book: Pick<BookBase, 'pages' | 'parked'>, s: Source): boolean =>
  !!s.missing ||
  unavailable(s.dir) ||
  !!s.file?.some(unavailable) ||
  (!s.dir && !s.file?.length && !allPages(book).some((p) => keyOf(p) === s.key && readablePage(p)));
export const samePages = (a: readonly Page[], b: readonly Page[]) =>
  a.length === b.length && a.every((p, i) => p === b[i]);
export function settle(book: BookBase, before?: () => void): boolean {
  const gone = new Set(book.sources.filter((s) => down(book, s)).map((s) => s.key));
  const partial = gone.size > 0 && gone.size < book.sources.length;
  if (!partial && !book.parked?.length) return false;
  const visible: Page[] = [],
    hidden: Page[] = [];
  for (const p of allPages(book)) (partial && gone.has(keyOf(p)) ? hidden : visible).push(p);
  const changed = !samePages(visible, book.pages);
  if (changed) {
    before?.();
    book.pages = visible;
    delete book.folderTime;
  }
  if (!hidden.length) delete book.parked;
  else if (!samePages(hidden, book.parked ?? [])) book.parked = hidden;
  return changed;
}
export function accessChanged(list: readonly Book[]): void {
  for (const book of list) {
    if (book.virtual || isLoose(book) || !settle(book, () => emit('beforePages', book))) continue;
    const mode = orderOf(book);
    if (mode !== 'shuffle') book.pages = sortedPages(book.pages, mode, dirOf(book));
    emit('synced', book, ['pages']);
    emit('marks', book);
  }
  emit('books');
}
export const isLive = (book: Pick<BookBase, 'pages'>): boolean => book.pages.some((p) => live.has(p));
