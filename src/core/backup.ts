import type { BackupImageEntry, Book, BookId, Bookmark, ThumbRecord } from '../types/model.ts';
import type { StorageAdapter } from '../types/storage.ts';
import type { RawBook } from './normalize.ts';
import { normalize, SCHEMA_VERSION } from './normalize.ts';
import { isKeepsake } from './thumbkeys.ts';
const APP = 'MangaView',
  FORMAT = 2,
  PREFIX = 'mv2:';
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export class BackupError extends Error {
  readonly key: string;
  constructor(key: string) {
    super(key);
    this.key = key;
  }
}
export interface BackupEnv {
  flush(): void;
  books: Map<BookId, Book>;
  select(book: Book | null): void;
  storage: Pick<StorageAdapter, 'books' | 'thumbs' | 'kv'>;
}
export interface BackupData {
  exported: string;
  storage: Array<[key: string, value: string]>;
  thumbs: Array<{ key: string; value: ThumbRecord }>;
  books: Book[];
}
export function strip(book: object): RawBook {
  const raw = book as RawBook,
    { roots, ...out } = raw;
  if (Array.isArray(raw.sources)) out.sources = raw.sources.map(({ dir, file, parent, missing, ...s }: RawBook) => s);
  return out;
}
const noPass = (raw: RawBook): RawBook =>
  Array.isArray(raw.sources) ? { ...raw, sources: raw.sources.map(({ pass, ...s }: RawBook) => s) } : raw;
const isHandle = (v: unknown): boolean => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  const o = v as { kind?: unknown; name?: unknown };
  return (
    proto !== Object.prototype &&
    proto !== null &&
    (o.kind === 'file' || o.kind === 'directory') &&
    typeof o.name === 'string'
  );
};
const noHandles = (_k: string, v: unknown) => (isHandle(v) || v instanceof Blob ? undefined : v);
const mv2Keys = (kv: StorageAdapter['kv']) =>
  kv.keys().filter((k) => k.startsWith(PREFIX) && k !== PREFIX + 'deckLast');
async function base64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}
const thumbJson = (key: string, w: number, h: number, blob: Blob, data: string) =>
  JSON.stringify({ key, w, h, type: blob.type, data });

export async function imageSum(blob: Blob): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return Array.from(d.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}
const EXT: Record<string, string> = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' };
export const imageName = (sum: string, type: string): string => sum + '.' + (EXT[type] ?? 'webp');
const SUM = /^[0-9a-f]{32}$/;
export type ImageReader = (name: string) => Promise<Blob | null>;
function imageRefs(list: unknown): BackupImageEntry[] {
  if (list == null) return [];
  if (!Array.isArray(list)) throw new BackupError('bakInvalid');
  return list.map((x: unknown) => {
    if (!isObj(x) || typeof x.key !== 'string' || typeof x.sum !== 'string' || !SUM.test(x.sum))
      throw new BackupError('bakInvalid');
    return {
      key: x.key,
      sum: x.sum,
      w: x.w as number,
      h: x.h as number,
      type: (typeof x.type === 'string' && x.type) || 'image/webp',
    };
  });
}
async function readRefs(
  refs: BackupImageEntry[],
  image: ImageReader,
): Promise<Array<{ ref: BackupImageEntry; blob: Blob }>> {
  const out: Array<{ ref: BackupImageEntry; blob: Blob }> = [];
  for (let i = 0; i < refs.length; i += 32) {
    const batch = refs.slice(i, i + 32),
      blobs = await Promise.all(batch.map((r) => image(imageName(r.sum, r.type)).catch(() => null)));
    batch.forEach((ref, j) => {
      const blob = blobs[j];
      if (blob) out.push({ ref, blob: blob.type === ref.type ? blob : new Blob([blob], { type: ref.type }) });
    });
  }
  return out;
}
function bytes(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text),
    out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface BuildOptions {
  thumbs?: (key: string) => boolean;
  images?: readonly BackupImageEntry[];
  pass?: boolean;
  version?: string;
}
export async function build(
  env: BackupEnv,
  opts: BuildOptions = {},
): Promise<{ blob: Blob; books: number; thumbs: number }> {
  env.flush();
  const { kv, thumbs: cache } = env.storage,
    storage: Record<string, string> = {};
  for (const k of mv2Keys(kv)) {
    const v = kv.get(k);
    if (v !== null) storage[k] = v;
  }
  const head = JSON.stringify({
      app: APP,
      format: FORMAT,
      schemaVersion: SCHEMA_VERSION,
      exported: new Date().toISOString(),
      ...(opts.version ? { version: opts.version, count: env.books.size } : {}),
      storage,
    }),
    chunks: Blob[] = [],
    parts: Array<string | Blob> = [head.slice(0, -1) + ',"books":['];
  const push = (text: string) => {
    parts.push(text);
    if (parts.length >= 64) {
      chunks.push(new Blob(parts));
      parts.length = 0;
    }
  };
  let books = 0,
    thumbs = 0;
  for (const book of env.books.values())
    push((books++ ? ',' : '') + JSON.stringify(opts.pass === false ? noPass(strip(book)) : strip(book), noHandles));
  push('],"thumbs":[');
  const keys = (await cache.getAllKeys()).filter(opts.thumbs ?? isKeepsake);
  for (let i = 0; i < keys.length; i += 64) {
    const batch = keys.slice(i, i + 64),
      recs = await Promise.all(batch.map((key) => cache.get(key)));
    for (let j = 0; j < batch.length; j++) {
      const rec = recs[j];
      if (!(rec?.blob instanceof Blob)) continue;
      push((thumbs++ ? ',' : '') + thumbJson(batch[j], rec.w, rec.h, rec.blob, await base64(rec.blob)));
    }
  }
  if (opts.images) {
    push('],"images":[');
    opts.images.forEach((r, i) => push((i ? ',' : '') + JSON.stringify(r)));
    thumbs += opts.images.length;
  }
  push(']}');
  chunks.push(new Blob(parts));
  return { blob: new Blob(chunks, { type: 'application/json' }), books, thumbs };
}

export async function parse(file: { text(): Promise<string> }, image?: ImageReader): Promise<BackupData> {
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new BackupError('bakInvalid');
  }
  if (!isObj(data) || data.app !== APP) throw new BackupError('bakNotBackup');
  if (data.format !== FORMAT) throw new BackupError(Number(data.format) > FORMAT ? 'bakNewer' : 'bakInvalid');
  if (data.schemaVersion !== undefined) {
    const v = data.schemaVersion;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new BackupError('bakInvalid');
    if (v > SCHEMA_VERSION) throw new BackupError('bakNewer');
  }
  const list = data.thumbs ?? [];
  if (!isObj(data.storage) || !Array.isArray(data.books) || !Array.isArray(list)) throw new BackupError('bakInvalid');
  const ids = new Set();
  for (const b of data.books) {
    const bad = (list: unknown) =>
      list != null && (!Array.isArray(list) || list.some((p) => !isObj(p) || typeof p.name !== 'string'));
    if (
      !isObj(b) ||
      typeof b.id !== 'string' ||
      !b.id ||
      ids.has(b.id) ||
      !Array.isArray(b.pages) ||
      bad(b.pages) ||
      bad(b.parked) ||
      (b.sources != null &&
        (!Array.isArray(b.sources) || b.sources.some((s: unknown) => !isObj(s) || typeof s.key !== 'string')))
    )
      throw new BackupError('bakInvalid');
    ids.add(b.id);
  }
  const storage = Object.entries(data.storage).filter(
    (e): e is [string, string] => e[0].startsWith(PREFIX) && typeof e[1] === 'string',
  );
  const refs = imageRefs(data.images);
  const thumbs: BackupData['thumbs'] = list.map((x: unknown) => {
    if (!isObj(x) || typeof x.key !== 'string' || typeof x.data !== 'string') throw new BackupError('bakInvalid');
    try {
      return {
        key: x.key,
        value: {
          blob: new Blob([bytes(x.data)], { type: (typeof x.type === 'string' && x.type) || 'image/webp' }),
          w: x.w as number,
          h: x.h as number,
        },
      };
    } catch {
      throw new BackupError('bakInvalid');
    }
  });
  if (image && refs.length) {
    const have = new Set(thumbs.map((x) => x.key));
    for (const { ref, blob } of await readRefs(
      refs.filter((r) => isKeepsake(r.key) && !have.has(r.key)),
      image,
    ))
      thumbs.push({ key: ref.key, value: { blob, w: ref.w, h: ref.h } });
  }
  return {
    exported: data.exported as string,
    storage,
    thumbs: thumbs.filter((x) => isKeepsake(x.key)),
    books: (data.books as RawBook[]).map((b) =>
      normalize({
        ...strip(b),
        tags: Array.isArray(b.tags) ? b.tags : [],
        bookmarks: Array.isArray(b.bookmarks) ? b.bookmarks : [],
      }),
    ),
  };
}

export async function inline(file: Blob, image: ImageReader): Promise<Blob> {
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return file;
  }
  if (!isObj(data) || !Array.isArray(data.images)) return file;
  const { thumbs, images, ...rest } = data,
    refs = imageRefs(images),
    parts: Array<string | Blob> = [JSON.stringify(rest).slice(0, -1) + ',"thumbs":['];
  let n = 0;
  const have = new Set<unknown>();
  for (const x of Array.isArray(thumbs) ? thumbs : []) {
    parts.push((n++ ? ',' : '') + JSON.stringify(x));
    if (isObj(x)) have.add(x.key);
  }
  for (const { ref, blob } of await readRefs(
    refs.filter((r) => !have.has(r.key)),
    image,
  ))
    parts.push((n++ ? ',' : '') + thumbJson(ref.key, ref.w, ref.h, blob, await base64(blob)));
  parts.push(']}');
  return new Blob(parts, { type: 'application/json' });
}

export function mergeMarks(marks: Bookmark[], incoming: Bookmark[]): Bookmark[] {
  const key = (m: Bookmark) => m?.id ?? JSON.stringify(m);
  const out = [...marks],
    byId = new Map(out.map((m) => [key(m), m]));
  for (const m of incoming) {
    const mine = byId.get(key(m));
    if (mine) continue;
    out.push(m);
    byId.set(key(m), m);
  }
  return out;
}
export const BY_ID = new Set([PREFIX + 'playlists', PREFIX + 'shelfPresets', PREFIX + 'shelfSets']);
export function unionById(mine: string | null, incoming: string): string | null {
  const read = (s: string | null): Array<{ id?: unknown } | null> | null => {
    try {
      const v = JSON.parse(s as string);
      return Array.isArray(v) ? v : null;
    } catch {
      return null;
    }
  };
  const a = read(mine),
    b = read(incoming);
  if (!a) return incoming;
  if (!b) return mine;
  const ids = new Set(a.map((x) => x?.id));
  return JSON.stringify([...a, ...b.filter((x) => !ids.has(x?.id))]);
}
export async function merge(env: BackupEnv, data: BackupData): Promise<{ added: number; merged: number }> {
  env.flush();
  const { books: repo, thumbs: cache, kv } = env.storage,
    stored = new Set(await repo.getAllKeys()),
    puts: Book[] = [];
  let added = 0,
    merged = 0;
  for (const b of data.books) {
    const rec = env.books.get(b.id) ?? (stored.has(b.id) ? await repo.get(b.id) : null),
      mine = rec && normalize(rec);
    if (!mine) {
      puts.push(b);
      added++;
      continue;
    }
    const tags = [...new Set([...(Array.isArray(mine.tags) ? mine.tags : []), ...b.tags])],
      bookmarks = mergeMarks(Array.isArray(mine.bookmarks) ? mine.bookmarks : [], b.bookmarks),
      cover = !mine.customCover && isObj(b.customCover);
    if (tags.length !== mine.tags.length || bookmarks.length !== mine.bookmarks.length || cover) {
      mine.updatedAt = Date.now();
      mine.schemaVersion ??= SCHEMA_VERSION;
    }
    mine.tags = tags;
    mine.bookmarks = bookmarks;
    if (cover) mine.customCover = b.customCover;
    puts.push(mine);
    merged++;
  }
  await repo.putMany(puts);
  const keys = new Set(await cache.getAllKeys());
  await cache.putMany(data.thumbs.filter((x) => !keys.has(x.key)));
  for (const [k, v] of data.storage) {
    if (k === PREFIX + 'last') continue;
    if (k.startsWith(PREFIX + 'pos:') && kv.get(k) !== null) continue;
    kv.set(k, BY_ID.has(k) ? (unionById(kv.get(k), v) as string) : v);
  }
  return { added, merged };
}
export async function replace(env: BackupEnv, data: BackupData): Promise<void> {
  const { books: repo, thumbs: cache, kv } = env.storage;
  env.select(null);
  env.books.clear();
  await repo.clear();
  await cache.clear();
  for (const k of mv2Keys(kv)) kv.remove(k);
  await repo.putMany(data.books);
  await cache.putMany(data.thumbs);
  for (const [k, v] of data.storage) kv.set(k, v);
}
