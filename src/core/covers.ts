import type { Book, BookFingerprint, BookId, Page } from '../types/model.ts';
import { fileOf, nameOrder, pageKind, stem } from './model.ts';
import { norm } from './match.ts';
import { dirOf, isLoose, keyOf } from './sources.ts';

export const COVER_RATIO = 1.42;
export const defaultKey = (id: BookId): string => id + ':cover',
  customKey = (id: BookId): string => id + ':custom';
export const bookOfKey = (key: string): BookId | null => /^(.*):(cover|custom)$/.exec(key)?.[1] ?? null;
export const coverRatio = (b: Book): number => b.customCover?.r || b.coverRatio || COVER_RATIO;
export const coverSig = (b: Book): string =>
  b.customCover
    ? 'c' + b.customCover.at
    : b.fp?.text
      ? 't'
      : b.fp?.thumb
        ? 'd' + (b.fp.pic ?? '') + '|' + (b.fp.src ?? '')
        : '';

const NAMED = /(?:^|\/)(?:cover|folder|front|封面|表紙|ジャケット|표지)\.[^./]+$/i;
const dirname = (file: string): string => file.slice(0, file.lastIndexOf('/') + 1),
  usable = (p: Page): boolean => pageKind(p) === 'image' && !p.bad;

export const coverImage = (b: Book): Page | null => {
  const p = b.fp?.thumb && b.pages.find((x) => x.name === b.fp!.pic);
  return p && pageKind(p) === 'image' ? p : null;
};
const lends = new WeakMap<BookFingerprint, boolean>();
export function lendable(b: Book): boolean {
  if (b.customCover || !b.fp) return !!b.customCover;
  let ok = lends.get(b.fp);
  if (ok === undefined) lends.set(b.fp, (ok = !!coverImage(b)));
  return ok;
}

export function namedCover(b: Book, first: Page): Page | null {
  if (b.virtual || isLoose(b)) return null;
  const from = dirname(fileOf(first)),
    order = nameOrder(dirOf(b));
  let best: Page | null = null,
    depth = -1;
  for (const p of b.pages) {
    const file = fileOf(p);
    if (!NAMED.test(file) || keyOf(p) !== keyOf(first) || !usable(p)) continue;
    const dir = dirname(file);
    if (!from.startsWith(dir) || dir.length < depth || (best && dir.length === depth && order(p, best) > 0)) continue;
    best = p;
    depth = dir.length;
  }
  return best;
}

interface Folder {
  names: Map<string, Page>;
  named?: Page;
  first?: Page;
}
const indexes = new WeakMap<readonly Page[], { n: number; dirs: Map<string, Folder> }>();
const place = (p: Page, dir: string): string => keyOf(p) + '|' + ('path' in p ? (p.path ?? '') : '') + '|' + dir,
  nameOf = (file: string): string => norm(stem(file.slice(file.lastIndexOf('/') + 1)));
function folders(b: Book): Map<string, Folder> {
  let c = indexes.get(b.pages);
  if (c?.n === b.pages.length) return c.dirs;
  const order = nameOrder(dirOf(b)),
    dirs = new Map<string, Folder>(),
    sooner = (p: Page, old?: Page): Page => (old && order(old, p) <= 0 ? old : p);
  for (const p of b.pages) {
    if (pageKind(p) !== 'image') continue;
    const file = fileOf(p),
      at = place(p, dirname(file));
    let f = dirs.get(at);
    if (!f) dirs.set(at, (f = { names: new Map() }));
    f.names.set(nameOf(file), sooner(p, f.names.get(nameOf(file))));
    f.first = sooner(p, f.first);
    if (NAMED.test(file)) f.named = sooner(p, f.named);
  }
  indexes.set(b.pages, (c = { n: b.pages.length, dirs }));
  return dirs;
}
export function borrow(b: Book, page: Page): Page | null {
  const file = fileOf(page),
    loose = isLoose(b);
  for (let dir = dirname(file); ; dir = dirname(dir.slice(0, -1))) {
    const f = folders(b).get(place(page, dir)),
      hit = [f?.names.get(nameOf(file)), !loose && f?.named, !loose && f?.first].find((p) => p && !p.bad);
    if (hit) return hit;
    if (!dir || loose) return null;
  }
}
