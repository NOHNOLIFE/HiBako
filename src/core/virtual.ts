import type {
  Book,
  BookId,
  FolderBook,
  LooseBook,
  Page,
  PageBase,
  PageName,
  Seconds,
  VirtualBook,
  VirtualPage,
} from '../types/model.ts';
import { fileOf, pageKind, isAv } from './model.ts';
import { isLoose, readablePage } from './live.ts';

export type NonVirtualBook = FolderBook | LooseBook;
export type CopyPageKey = 'w' | 'h' | 'd' | 'size' | 'lastModified' | 'bad' | 'vfail' | 'ac' | 'art';
export interface PageOrigin {
  book: NonVirtualBook;
  page: Page;
}
export interface MakePageInput {
  book: Book;
  page: Page;
  a?: Seconds | null;
  b?: Seconds | null;
}
export type InsertWhere = 'start' | 'end';
export type ReorderAt = number | 'start' | 'end';

export const isVirtual = (book: Book | null | undefined): book is VirtualBook => !!book?.virtual;
export const MANUAL = 'manual';
export const COPY: readonly CopyPageKey[] = ['w', 'h', 'd', 'size', 'lastModified', 'bad', 'vfail', 'ac', 'art'];
let lookup: (id: BookId) => Book | undefined = () => undefined;
export function bind(get: (id: BookId) => Book | undefined): void {
  lookup = get;
}
const named = new WeakMap<readonly Page[], { n: number; map: Map<PageName, Page> }>();
function byName(book: Book): Map<PageName, Page> {
  const pages = book.pages;
  let c = named.get(pages);
  if (!c || c.n !== pages.length) {
    named.set(pages, (c = { n: pages.length, map: new Map(pages.map((p): [PageName, Page] => [p.name, p])) }));
  }
  return c.map;
}
export function origin(page: Page | null | undefined): PageOrigin | null {
  const r = page?.ref;
  if (!r) return null;
  const book = lookup(r.book);
  if (!book || isVirtual(book)) return null;
  const orig = byName(book).get(r.page);
  return orig ? { book, page: orig } : null;
}
export const originOf = (book: Book, page: Page): PageOrigin | null =>
  isVirtual(book) ? origin(page) : { book, page };

export function fullOf(book: VirtualBook): VirtualPage[] {
  const list = book.parked?.length ? book.pages.concat(book.parked) : book.pages;
  if (!Array.isArray(book.order) || list.length < 2) return list;
  const left = new Map(list.map((p) => [p.name, p])),
    full: VirtualPage[] = [];
  for (const name of book.order) {
    const p = left.get(name);
    if (p) {
      full.push(p);
      left.delete(name);
    }
  }
  return full.concat([...left.values()]);
}
export function settleRefs(
  book: VirtualBook,
  ok: (orig: NonVirtualBook) => boolean = () => true,
  memo: Map<Book, boolean> = new Map(),
): boolean {
  return project(book, fullOf(book), ok, memo);
}
export function project(
  book: VirtualBook,
  full: readonly VirtualPage[],
  ok: (orig: NonVirtualBook) => boolean,
  memo: Map<Book, boolean> = new Map(),
): boolean {
  const good = (p: VirtualPage): boolean => {
    const o = origin(p);
    if (!o || (isLoose(o.book) && !readablePage(o.page))) return false;
    let v = memo.get(o.book);
    if (v === undefined) memo.set(o.book, (v = ok(o.book)));
    return v;
  };
  const vis: VirtualPage[] = [],
    gone: VirtualPage[] = [];
  for (const p of full) (good(p) ? vis : gone).push(p);
  const was = book.pages,
    changed = vis.length !== was.length || vis.some((p, i) => p !== was[i]);
  if (changed) {
    book.pages = vis;
    delete book.folderTime;
  }
  if (gone.length) book.parked = gone;
  else delete book.parked;
  book.order = full.map((p) => p.name);
  return changed;
}
export const lostCount = (book: Book | null | undefined): number => (isVirtual(book) ? (book.parked?.length ?? 0) : 0);
export const virtualExpired = (book: Book | null | undefined): boolean =>
  isVirtual(book) && !book.pages.length && !!book.parked?.length;

let seq = 0;
export const newName = (): PageName =>
  'v' + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 7);
const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
const ms = (x: number): Seconds => Math.round(x * 1000) / 1000;
function copyProp<K extends CopyPageKey>(dst: PageBase, src: PageBase, k: K): void {
  if (src[k] != null) dst[k] = src[k];
}
export function makePages(items: readonly MakePageInput[]): VirtualPage[] {
  const out: VirtualPage[] = [];
  for (const it of items) {
    const o = originOf(it.book, it.page);
    if (!o) continue;
    const rec: VirtualPage = { name: newName(), file: fileOf(o.page), ref: { book: o.book.id, page: o.page.name } };
    if ('path' in o.page && o.page.path != null) rec.path = o.page.path;
    for (const k of COPY) copyProp(rec, o.page, k);
    if (isAv(pageKind(o.page))) {
      const pa = num(it.page.a),
        pb = num(it.page.b);
      let a = num(it.a),
        b = num(it.b);
      if (pa !== undefined) a = a === undefined ? pa : Math.max(a, pa);
      if (pb !== undefined) b = b === undefined ? pb : Math.min(b, pb);
      if (a !== undefined && b !== undefined && b <= a) [a, b] = [pa, pb];
      if (a !== undefined && ms(a) > 0) rec.a = ms(a);
      if (b !== undefined && ms(b) > (rec.a ?? 0)) rec.b = ms(b);
    }
    out.push(rec);
  }
  return out;
}
const refId = ({ ref, a, b }: VirtualPage): string => JSON.stringify([ref.book, ref.page, a ?? 0, b ?? null]);
export function newPages(book: VirtualBook | null, pages: readonly VirtualPage[]): VirtualPage[] {
  const have = new Set(book ? fullOf(book).map(refId) : []);
  return pages.filter((p) => !have.has(refId(p)) && have.add(refId(p)));
}
export const insertPages = <T>(full: readonly T[], add: readonly T[], where: InsertWhere = 'end'): T[] =>
  where === 'start' ? [...add, ...full] : [...full, ...add];
export function reorder<T extends { name: PageName }>(
  full: readonly T[],
  visible: readonly T[],
  names: Iterable<PageName>,
  at: ReorderAt,
): T[] {
  const set = new Set(names),
    moved = full.filter((p) => set.has(p.name)),
    rest = full.filter((p) => !set.has(p.name));
  let to: number;
  if (at === 'start') to = 0;
  else if (at === 'end') to = rest.length;
  else {
    let anchor: T | null = null;
    for (let i = Math.max(0, at); i < visible.length && !anchor; i++)
      if (!set.has(visible[i].name)) anchor = visible[i];
    to = anchor ? rest.indexOf(anchor) : rest.length;
  }
  return [...rest.slice(0, to), ...moved, ...rest.slice(to)];
}
export function lay(
  book: VirtualBook,
  full: VirtualPage[],
  ok?: (orig: NonVirtualBook) => boolean,
  memo?: Map<Book, boolean>,
): void {
  delete book.folderTime;
  project(book, full, ok ?? (() => true), memo);
}
export function removePages(book: VirtualBook, names: Iterable<PageName>): number {
  const set = new Set(names),
    full = fullOf(book),
    kept = full.filter((p) => !set.has(p.name)),
    n = full.length - kept.length;
  if (!n) return 0;
  delete book.folderTime;
  book.pages = book.pages.filter((p) => !set.has(p.name));
  if (book.parked) book.parked = book.parked.filter((p) => !set.has(p.name));
  book.order = kept.map((p) => p.name);
  clearPageData(book, set);
  return n;
}
export function clearPageData(book: Book, set: ReadonlySet<PageName>): void {
  book.bookmarks = (book.bookmarks ?? []).filter((m) => !set.has(m?.page));
  if (Array.isArray(book.mediaPos)) book.mediaPos = book.mediaPos.filter((x) => !set.has(x?.page));
  if (Array.isArray(book.subPick)) book.subPick = book.subPick.filter((x) => !set.has(x?.page));
  if (book.docPos) book.docPos = book.docPos.filter((x) => !set.has(x?.page));
  if (book.encPick) book.encPick = book.encPick.filter((x) => !set.has(x?.page));
}
export const lostNames = (book: Book): PageName[] => (book.parked ?? []).map((p) => p.name);
export const movesPages = <T extends { name: PageName }>(
  full: readonly T[],
  visible: readonly T[],
  names: Iterable<PageName>,
  at: ReorderAt,
): boolean => reorder(full, visible, names, at).some((p, i) => p !== full[i]);
export function stayAt(oldNames: readonly PageName[], newNames: readonly PageName[], name: PageName): PageName | null {
  const keep = new Set(newNames),
    i = oldNames.indexOf(name);
  if (keep.has(name)) return name;
  if (i < 0) return null;
  for (let j = i + 1; j < oldNames.length; j++) if (keep.has(oldNames[j])) return oldNames[j];
  for (let j = i - 1; j >= 0; j--) if (keep.has(oldNames[j])) return oldNames[j];
  return null;
}
