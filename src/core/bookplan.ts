import type { Book, BookBase, VirtualPage } from '../types/model.ts';
import type { BookCommit, SaveStatus } from './types.ts';
import { copyFields, merge, mergePages, pageBasis, layout, print, snap } from './merge.ts';
import type { Base, PageBasis, Print } from './merge.ts';
import { normalize, isNewerSchema, SCHEMA_VERSION } from './normalize.ts';
import { maxPageTime } from './model.ts';
import { clearPageData } from './virtual.ts';
import { measured, replay, virtualRecord, withMeasures } from './sequence.ts';
import type { Measurements, VirtualEdit } from './sequence.ts';

const SYNC = new Set([
  'added',
  'archived',
  'rank',
  'title',
  'name',
  'path',
  'rating',
  'tags',
  'bookmarks',
  'mediaPos',
  'docPos',
  'encPick',
  'seen',
  'subPick',
  'sort',
  'customCover',
  'hibSync',
  'virtual',
]);
export const PAGE_DATA = ['bookmarks', 'mediaPos', 'docPos', 'subPick', 'encPick'];
export interface Version {
  instance: string;
  revision: number;
  sequence: number;
}
export type RecordBook = Book & { _record?: Version };
export interface Confirmed extends Version {
  fields: Base;
  measures?: Measurements;
  ordinary?: PageBasis;
}
export interface Intent {
  mine: Record<string, unknown>;
  keys?: string[];
  edits: VirtualEdit[];
  instance: string;
}
export interface Plan {
  status: Extract<SaveStatus, 'committed' | 'unchanged' | 'deleted' | 'conflict'>;
  value?: RecordBook;
  keys?: string[];
  version?: Version;
  follow?: string[];
  rebound?: boolean;
  localShape?: Print;
  replan?: Book;
}
export const at = (obj: object, k: string): unknown => (obj as Record<string, unknown>)[k];
export function versionOf(book: RecordBook): Version {
  return book._record ?? { instance: `${book.id}:${book.added}`, revision: 0, sequence: 0 };
}
export function receipt(id: string, version: Version, deleted = false): BookCommit {
  return { id, instance: version.instance, revision: version.revision, deleted };
}
export function confirmed(book: Book, v: Version): Confirmed {
  return {
    ...v,
    fields: snap(book),
    ...(book.virtual ? { measures: measured(book.pages) } : { ordinary: pageBasis(book) }),
  };
}
export function canonical(raw: RecordBook): Book {
  if (isNewerSchema(raw) || !raw.id || typeof raw.id !== 'string') throw new TypeError('unreadable book');
  const { _record, ...rest } = raw;
  const b = normalize({
    ...rest,
    sources: copyFields(raw.sources),
    bookmarks: copyFields(raw.bookmarks),
    ...(raw.virtual && { pages: copyFields(raw.pages), parked: copyFields(raw.parked) }),
  });
  return b.virtual ? virtualRecord(b) : b;
}
export function capture(book: Book, keys?: readonly string[]): Record<string, unknown> {
  if (!keys || keys.includes('pages')) {
    if (book.virtual) book = virtualRecord(book);
    else if (book.parked?.length) book = canonical(book);
    if (keys) keys = [...keys, 'sources', 'virtual'];
  }
  if (keys) {
    const fields = Object.fromEntries(keys.map((k) => [k, copyFields(at(book, k))]));
    if (Array.isArray(fields.sources)) for (const s of fields.sources) delete s.missing;
    return { id: book.id, ...fields };
  }
  const mine = copyFields(book);
  for (const s of mine.sources) delete s.missing;
  return { ...mine };
}
export const sequenceKeys = (k: string) => k === 'pages' || k === 'order' || k === 'parked';
function stampMarks(base: Base, mine: object, out: Book, latest: Book, now: number) {
  const was = base.get('bookmarks')?.e;
  if (!was) return;
  const local = new Map((mine as Book).bookmarks.map((b) => [b.id, b])),
    remote = new Map(latest.bookmarks.map((b) => [b.id, b]));
  out.bookmarks = out.bookmarks.map((b) => {
    const old = was.get(b.id),
      m = local.get(b.id);
    return old && m && print(m).s !== old.s && print(b).l !== print(remote.get(b.id)).l ? { ...b, updatedAt: now } : b;
  });
}
function selectLatest(raw: RecordBook, keys: string[]): Book {
  const picked = normalize(capture(raw, keys));
  const out = { ...raw };
  for (const key of keys) Reflect.set(out, key, at(picked, key));
  return out;
}
export function planCommit(
  base: Confirmed | undefined,
  intent: Intent,
  raw: RecordBook | undefined,
  now: number,
): Plan {
  const { mine, keys, edits } = intent;
  if (isNewerSchema({ schemaVersion: mine.schemaVersion })) return { status: 'conflict' };
  if (!raw) {
    if (base) return { status: 'deleted' };
    const value = normalize(copyFields(mine));
    value.updatedAt ??= now;
    const version = { instance: intent.instance, revision: 1, sequence: value.virtual ? 1 : 0 };
    return {
      status: 'committed',
      value: { ...(value.virtual ? virtualRecord(value) : value), _record: version },
      version,
    };
  }
  const previous = versionOf(raw);
  if (
    !base ||
    raw.id !== mine.id ||
    isNewerSchema(raw) ||
    base.instance !== previous.instance ||
    previous.revision < base.revision
  )
    return { status: 'conflict' };
  const pages = !keys || keys.includes('pages');
  const latest = keys && !pages ? selectLatest(raw, keys) : canonical(raw),
    virtual = latest.virtual && !!mine.virtual;
  if (pages && !!latest.virtual !== !!mine.virtual && keys) return { status: 'conflict' };
  const fields = keys
    ? [...keys]
    : [...new Set([...base.fields.keys(), ...Object.keys(mine), ...Object.keys(latest)])].filter(
        (k) => k !== 'id' && k !== '_record' && (!virtual || !sequenceKeys(k)),
      );
  const r = merge(base.fields, mine, latest, fields);
  const value = r.out as unknown as RecordBook;
  let structure = false,
    rebound = false,
    rebind = false,
    localShape: Print | undefined;
  if (pages && base.ordinary && !latest.virtual && !value.virtual) {
    const onlyMeasures = !!keys && !keys.includes('parked');
    const shape = (localShape = layout(mine as Pick<BookBase, 'pages' | 'sources'>));
    if (onlyMeasures && shape.s !== base.ordinary.layout.s) return { status: 'unchanged' };
    const priorSources = base.fields.get('sources'),
      sources = print(mine.sources);
    rebind =
      (shape.s !== base.ordinary.layout.s && shape.l === base.ordinary.layout.l) ||
      (priorSources?.l === sources.l && priorSources.s !== sources.s);
    rebound = previous.sequence !== base.sequence;
    const merged = mergePages(base.ordinary, mine, latest, rebound, shape);
    if (!merged) return { status: 'conflict', replan: latest, version: previous, rebound };
    (value as BookBase).pages = merged;
    if (onlyMeasures) {
      fields.push('sources');
      r.take.push('sources');
    }
    if (!r.take.includes('pages')) r.joined.push('pages');
  }
  if (virtual && latest.virtual && value.virtual) {
    const next = replay(latest.pages, edits);
    structure = print(next).l !== print(latest.pages).l;
    value.pages = withMeasures(next, mine.pages as VirtualPage[], base.measures ?? new Map());
    if (!fields.includes('pages')) fields.push('pages');
  }
  if (value.virtual && (!keys || previous.sequence !== base.sequence) && fields.some((k) => PAGE_DATA.includes(k))) {
    const names = new Set(value.pages.map((p) => p.name)),
      gone = new Set<string>();
    for (const k of PAGE_DATA)
      if (fields.includes(k))
        for (const entry of (at(value, k) as { page: string }[] | undefined) ?? [])
          if (!names.has(entry.page)) gone.add(entry.page);
    if (gone.size) {
      const cleaned = { ...value };
      clearPageData(cleaned, gone);
      for (const k of PAGE_DATA) if (fields.includes(k)) Reflect.set(value, k, at(cleaned, k));
    }
  }
  if (keys?.includes('pages') && keys.includes('folderTime') && !keys.includes('parked')) {
    const max = maxPageTime(value.pages);
    if (max === undefined) delete value.folderTime;
    else value.folderTime = max;
    r.joined.push('folderTime');
  }
  const follow = [...r.take, ...r.joined].filter((k) => print(at(mine, k)).l !== print(at(value, k)).l);
  const changed = fields.filter((k) => {
    const v = print(at(value, k)),
      t = print(at(latest, k));
    return v.l !== t.l || (v.s !== v.l && r.edited.includes(k) && v.s !== t.s);
  });
  if (!changed.length)
    return { status: 'unchanged', value: latest, version: previous, keys: fields, follow, rebound, localShape };
  const synced = structure || changed.some((k) => SYNC.has(k));
  if (synced) {
    if (changed.includes('bookmarks')) stampMarks(base.fields, mine, value, latest, now);
    value.updatedAt = now;
    value.schemaVersion = SCHEMA_VERSION;
    if (keys) fields.push('updatedAt', 'schemaVersion');
  }
  const version = {
    ...previous,
    revision: previous.revision + 1,
    sequence: previous.sequence + Number(structure || rebind),
  };
  value._record = version;
  return { status: 'committed', value, version, keys: fields, follow, rebound, localShape };
}
