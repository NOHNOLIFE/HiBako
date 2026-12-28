import type {
  Book,
  BookBase,
  DirRef,
  FileRef,
  SchemaVersion,
  Source,
  SourceLocator,
  VirtualBook,
} from '../types/model.ts';
import { orderOf, sortedPages } from './model.ts';
import { dirOf } from './sources.ts';
import { MANUAL, fullOf } from './virtual.ts';
export const SCHEMA_VERSION: SchemaVersion = 1;
export type RawBook = Record<string, unknown>;
export const schemaOf = (rec: { schemaVersion?: unknown } | null | undefined): number => {
  const v = rec?.schemaVersion;
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : 1;
};
export const isNewerSchema = (rec: { schemaVersion?: unknown } | null | undefined): boolean =>
  schemaOf(rec) > SCHEMA_VERSION;
const STEPS: Array<(b: RawBook) => void> = [];
export function upgrade(b: RawBook): RawBook {
  for (let v = schemaOf(b); v < SCHEMA_VERSION; v++) {
    STEPS[v - 1]?.(b);
    b.schemaVersion = v + 1;
  }
  b.schemaVersion = schemaOf(b);
  return b;
}
export function newBook(fields: Partial<VirtualBook> & { virtual: true }): VirtualBook;
export function newBook(fields?: Partial<Book>): Book;
export function newBook(fields: Partial<Book> = {}): Book {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: crypto.randomUUID(),
    added: Date.now(),
    sort: null,
    tags: [],
    bookmarks: [],
    mediaPos: [],
    subPick: [],
    sources: [],
    pages: [],
    ...fields,
  } as Book;
}
export interface SourceGroup {
  title?: string | null;
  path?: string;
  dir?: DirRef;
  odd?: Record<string, number>;
  locator?: SourceLocator;
  file?: FileRef[];
  parent?: DirRef;
  encrypted?: true;
}
export const folderSource = (group: SourceGroup, key = ''): Source => ({
  key,
  title: group.title ?? null,
  ...(group.path && { path: group.path }),
  ...(group.dir && { dir: group.dir }),
  ...(group.locator && { locator: { ...group.locator } }),
  ...(group.file?.length && { file: [...group.file] }),
  ...(group.parent && { parent: group.parent }),
  ...(group.encrypted && { enc: true as const }),
  ...(group.odd && { odd: group.odd }),
});
const isFileRef = (x: unknown): boolean => isRec(x) && x.kind === 'file' && isStr(x.name) && !x.temporary;
function sourceFields(s: Record<string, unknown>): void {
  const l = s.locator;
  if (
    l != null &&
    !(isRec(l) && isStr(l.provider) && typeof l.uri === 'string' && (l.fingerprint == null || isStr(l.fingerprint)))
  )
    delete s.locator;
  if (isRec(l) && l.provider === 'pack') {
    if (!isStr(l.group)) delete l.group;
    if (!isPos(l.generation)) delete l.generation;
    if (!isStr(l.version)) delete l.version;
  }
  if (s.file != null && !(Array.isArray(s.file) && s.file.length && s.file.every(isFileRef))) delete s.file;
  if (s.enc !== true) delete s.enc;
  if (s.odd != null && !isRec(s.odd)) delete s.odd;
  if (!isStr(s.pass)) delete s.pass;
  if (s.parent != null && !(isRec(s.parent) && s.parent.kind === 'directory' && isStr(s.parent.name))) delete s.parent;
}
const LISTS = ['tags', 'bookmarks', 'pages', 'mediaPos', 'subPick', 'sources'];
const isStr = (x: unknown): x is string => typeof x === 'string' && !!x;
const isRec = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object';
const isNum = (x: unknown): x is number => typeof x === 'number';
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const isPos = (x: unknown): boolean => isNum(x) && Number.isFinite(x) && x >= 0;
function byPage(b: RawBook, key: 'docPos' | 'encPick', ok: (x: Record<string, unknown>) => boolean): void {
  const list = b[key];
  if (list === undefined) return;
  if (!Array.isArray(list)) {
    delete b[key];
    return;
  }
  const out = new Map<string, unknown>();
  for (const x of list as unknown[]) if (isRec(x) && isStr(x.page) && ok(x)) out.set(x.page, x);
  if (out.size !== list.length) b[key] = [...out.values()];
}
function docFields(b: RawBook): void {
  const list = arr(b.bookmarks),
    out = list.filter((m) => {
      if (!isRec(m)) return false;
      if (m.at === undefined) return true;
      if (isNum(m.t) || isNum(m.f)) {
        delete m.at;
        return true;
      }
      if (!isPos(m.at)) return false;
      if (typeof m.name !== 'string') m.name = '';
      return true;
    });
  if (out.length !== list.length) b.bookmarks = out;
  byPage(b, 'docPos', (x) => isPos(x.at) && (x.text === undefined || typeof x.text === 'string'));
  for (const x of arr(b.docPos)) if (isRec(x) && !(isPos(x.r) && (x.r as number) <= 1)) delete x.r;
  byPage(b, 'encPick', (x) => isStr(x.enc));
}
const trusted = (b: RawBook): Book => b as unknown as Book;
function normalizeVirtual(b: RawBook): Book {
  b.virtual = true;
  b.ordered = MANUAL;
  b.sort = null;
  b.sources = [];
  delete b.roots;
  delete b.hibSync;
  if (!Array.isArray(b.order)) delete b.order;
  const good = (p: unknown): p is Record<string, unknown> =>
    isRec(p) && isStr(p.name) && isStr(p.file) && isRec(p.ref) && isStr(p.ref.book) && isStr(p.ref.page);
  const names = new Set<unknown>();
  const unique = (p: unknown): p is Record<string, unknown> => {
    if (!good(p) || names.has(p.name)) return false;
    names.add(p.name);
    return true;
  };
  const pages = arr(b.pages).filter(unique);
  b.pages = pages;
  const parked = b.parked ? arr(b.parked).filter(unique) : null;
  if (parked) b.parked = parked;
  for (const p of parked ? pages.concat(parked) : pages) {
    if (!(isNum(p.a) && p.a >= 0 && Number.isFinite(p.a))) delete p.a;
    if (!(isNum(p.b) && p.b >= 0 && Number.isFinite(p.b)) || p.b <= (isNum(p.a) ? p.a : 0)) delete p.b;
  }
  if (parked?.length) {
    b.pages = fullOf(trusted(b) as VirtualBook);
    delete b.parked;
  }
  return trusted(b);
}
export function normalize(raw: object): Book {
  if (isNewerSchema(raw as RawBook)) return trusted(raw as RawBook);
  const b = upgrade(raw as RawBook);
  if (b.archived !== true) delete b.archived;
  if (!Number.isSafeInteger(b.seen) || !isPos(b.seen)) delete b.seen;
  for (const k of LISTS) if (!Array.isArray(b[k])) b[k] = [];
  if (b.parked != null && !Array.isArray(b.parked)) delete b.parked;
  docFields(b);
  const sources = arr(b.sources).filter((s): s is Record<string, unknown> => isRec(s) && typeof s.key === 'string');
  b.sources = sources;
  if (b.roots != null && !Array.isArray(b.roots)) delete b.roots;
  if (b.hibSync !== true) delete b.hibSync;
  for (const s of sources) {
    delete s.missing;
    sourceFields(s);
  }
  if (b.virtual) return normalizeVirtual(b);
  const book: BookBase = trusted(b);
  if (book.parked?.length) {
    book.pages = book.pages.concat(book.parked);
    delete book.parked;
    if (orderOf(book) !== 'shuffle') book.pages = sortedPages(book.pages, orderOf(book), dirOf(book));
  }
  return book as Book;
}
