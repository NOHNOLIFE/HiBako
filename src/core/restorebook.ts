import type { Book, BookBase, Bookmark, CustomCover, LooseBook, PageBase } from '../types/model.ts';
import { isNewerSchema, SCHEMA_VERSION } from './normalize.ts';
import { canonical, versionOf } from './bookplan.ts';
import type { RecordBook } from './bookplan.ts';
import { allPages, isLoose } from './sources.ts';
import { norm } from './match.ts';
import { validMark } from './restoremap.ts';

export class RestoreConflict extends Error {
  readonly code: 'newer' | 'kind' | 'album' | 'invalid' | 'reference';
  constructor(code: RestoreConflict['code']) {
    super('Restore: ' + code);
    this.code = code;
  }
}

export function albumOf(books: readonly Book[]): LooseBook | undefined {
  let found: LooseBook | undefined;
  for (const b of books)
    if (isLoose(b)) {
      if (found) throw new RestoreConflict('album');
      found = b;
    }
  return found;
}
const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
export function cover(c: CustomCover | undefined): c is CustomCover {
  return (
    !!c && (c.bm === null || (typeof c.bm === 'string' && !!c.bm)) && finite(c.at) && Number.isFinite(c.r) && c.r > 0
  );
}
function tagsOf(values: string[]) {
  const out = new Map<string, string>();
  for (const x of values) if (typeof x === 'string' && x.trim() && !out.has(norm(x))) out.set(norm(x), x.trim());
  return [...out.values()];
}
function pageData<T extends { page: string }>(list: T[], valid: (x: T) => boolean) {
  const seen = new Set<string>();
  return list.filter(
    (x) => x && typeof x.page === 'string' && !!x.page && valid(x) && !seen.has(x.page) && seen.add(x.page),
  );
}
function withoutHandles<P extends PageBase>(p: P): P {
  if (!('handle' in p) && !p.pbf?.handle && !p.subs?.some((s) => s?.handle)) return p;
  const out = { ...p };
  Reflect.deleteProperty(out, 'handle');
  if (p.pbf) {
    out.pbf = { ...p.pbf };
    delete out.pbf.handle;
  }
  if (p.subs) out.subs = p.subs.map(({ handle, ...s }) => s);
  return out;
}

function validateRestoreBook(b: Book) {
  if (isNewerSchema(b)) throw new RestoreConflict('newer');
  if (
    !b ||
    typeof b.id !== 'string' ||
    !b.id ||
    b.id.includes(':') ||
    (b.schemaVersion !== undefined && (!Number.isInteger(b.schemaVersion) || b.schemaVersion < 1)) ||
    (b.virtual != null && typeof b.virtual !== 'boolean') ||
    (b.sources != null && (!Array.isArray(b.sources) || b.sources.some((s) => !s || typeof s.key !== 'string'))) ||
    !Array.isArray(b.pages) ||
    (b.parked != null && !Array.isArray(b.parked))
  )
    throw new RestoreConflict('invalid');
  const names = new Set<string>();
  for (const p of allPages(b)) {
    if (!p || typeof p.name !== 'string' || !p.name || names.has(p.name) || (!b.virtual && p.ref))
      throw new RestoreConflict('reference');
    if (
      ('file' in p && p.file != null && typeof p.file !== 'string') ||
      ('path' in p && p.path != null && typeof p.path !== 'string')
    )
      throw new RestoreConflict('invalid');
    if (p.subs != null && (!Array.isArray(p.subs) || p.subs.some((s) => !s || typeof s.file !== 'string')))
      throw new RestoreConflict('invalid');
    names.add(p.name);
  }
}
export function incomingBook(raw: Book): Book {
  validateRestoreBook(raw);
  const b = canonical(raw);
  if ('roots' in b) delete b.roots;
  for (const s of b.sources) {
    delete s.dir;
    delete s.file;
    delete s.parent;
  }
  const base: BookBase = b;
  base.pages = base.pages.map(withoutHandles);
  if (
    b.fp &&
    (typeof b.fp !== 'object' ||
      (b.fp.pic != null && typeof b.fp.pic !== 'string') ||
      (b.fp.src != null && typeof b.fp.src !== 'string'))
  )
    delete b.fp;
  b.tags = tagsOf(b.tags);
  b.bookmarks = b.bookmarks.filter(validMark);
  if (new Set(b.bookmarks.map((m) => m.id)).size !== b.bookmarks.length) throw new RestoreConflict('reference');
  if (!cover(b.customCover)) delete b.customCover;
  b.mediaPos = pageData(b.mediaPos, (x) => finite(x.t));
  b.subPick = pageData(b.subPick, (x) => typeof x.f === 'string');
  if (b.docPos) b.docPos = pageData(b.docPos, (x) => finite(x.at));
  if (b.encPick) b.encPick = pageData(b.encPick, (x) => typeof x.enc === 'string' && !!x.enc);
  return b;
}
export const kind = (b: Book) => (b.virtual ? 'virtual' : isLoose(b) ? 'loose' : 'folder');
function compatible(a: Book, b: Book) {
  if (a.virtual && b.virtual) {
    const refs = new Map(allPages(a).map((p) => [p.name, p.ref]));
    for (const p of b.pages) {
      const ref = refs.get(p.name);
      if (ref && (ref.book !== p.ref.book || ref.page !== p.ref.page)) throw new RestoreConflict('reference');
    }
  }
}

function union<T>(local: T[], incoming: T[], key: (e: T) => string, valid: (e: T) => boolean) {
  if (!incoming.length) return local;
  const good = local.filter(valid),
    ids = new Set(good.map(key)),
    added = incoming.filter((x) => !ids.has(key(x)));
  return added.length ? good.concat(added) : local;
}
export const mergeMarks = (local: Bookmark[], incoming: Bookmark[]) => union(local, incoming, (m) => m.id, validMark);
export function combine(local: RecordBook, b: Book, aliases: boolean, now: number): RecordBook | undefined {
  compatible(local, b);
  const out: RecordBook = { ...local };
  const tags = union(local.tags, b.tags, norm, (x) => typeof x === 'string' && !!x.trim()),
    marks = mergeMarks(local.bookmarks, b.bookmarks);
  let sync = tags !== local.tags || marks !== local.bookmarks,
    derived = false;
  if (sync) {
    out.tags = tags;
    out.bookmarks = marks;
  }
  if (isLoose(b) && isLoose(out) && (aliases || b.pages.length !== out.pages.length)) {
    sync ||= b.pages.length !== out.pages.length;
    derived = true;
    out.pages = b.pages;
    delete out.folderTime;
  }
  if (!cover(local.customCover) && b.customCover) {
    out.customCover = b.customCover;
    sync = true;
  }
  if (!local.fp?.thumb && b.fp?.thumb) {
    out.fp = { ...local.fp, thumb: true, pic: b.fp.pic, src: b.fp.src };
    if (b.coverRatio) out.coverRatio = b.coverRatio;
    derived = true;
  }
  function supplement<T extends { page: string }>(
    mine: T[] | undefined,
    more: T[] | undefined,
    valid: (x: T) => boolean,
  ) {
    const before = Array.isArray(mine) ? mine : [],
      next = union(
        before,
        more ?? [],
        (x) => x.page,
        (x) => !!x?.page && valid(x),
      );
    if (before === next) return mine;
    sync = true;
    return next;
  }
  out.mediaPos = supplement(local.mediaPos, b.mediaPos, (x) => finite(x.t)) ?? [];
  out.subPick = supplement(local.subPick, b.subPick, (x) => typeof x.f === 'string') ?? [];
  if (b.docPos) out.docPos = supplement(local.docPos, b.docPos, (x) => finite(x.at));
  if (b.encPick) out.encPick = supplement(local.encPick, b.encPick, (x) => typeof x.enc === 'string' && !!x.enc);
  if ((b.seen ?? -1) > (local.seen ?? -1)) {
    out.seen = b.seen;
    sync = true;
  }
  if (!sync && !derived) return;
  if (sync) {
    out.updatedAt = now;
    out.schemaVersion = SCHEMA_VERSION;
  }
  const previous = versionOf(local);
  out._record = { ...previous, revision: previous.revision + 1 };
  return out;
}
