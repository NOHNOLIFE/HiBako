import type { BackupImageEntry, Book, ThumbRecord } from '../types/model.ts';
import { isNewerSchema, SCHEMA_VERSION } from './normalize.ts';
import { incomingBook } from './restorebook.ts';
export { strip } from './backupfields.ts';
import { isBackupKey } from './backupfields.ts';
import { isKeepsake } from './thumbkeys.ts';
import { isStatKey } from './stats.ts';
import type { StatsMap } from '../types/storage.ts';
export const APP = 'HiBako',
  FORMAT = 1;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export class BackupError extends Error {
  readonly key: string;
  constructor(key: string) {
    super(key);
    this.key = key;
  }
}
export interface BackupData {
  exported: string;
  storage: Array<[key: string, value: string]>;
  thumbs: Array<{ key: string; value: ThumbRecord }>;
  books: Book[];
  stats?: StatsMap;
}
export async function imageSum(blob: Blob): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return Array.from(d.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}
const EXT: Record<string, string> = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' };
export const imageName = (sum: string, type: string): string => sum + '.' + (EXT[type] ?? 'webp');
const SUM = /^[0-9a-f]{32}$/;
export type ImageReader = (name: string) => Promise<Blob | null>;
export function imageRefs(list: unknown): BackupImageEntry[] {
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
export async function readRefs(
  refs: BackupImageEntry[],
  image: ImageReader,
): Promise<Array<{ ref: BackupImageEntry; blob: Blob }>> {
  const out: Array<{ ref: BackupImageEntry; blob: Blob }> = [];
  for (let i = 0; i < refs.length; i += 32) {
    const batch = refs.slice(i, i + 32),
      blobs = await Promise.all(batch.map((r) => image(imageName(r.sum, r.type)).catch(() => null)));
    batch.forEach((ref, j) => {
      const blob = blobs[j];
      if (blob && !blob.size) throw new BackupError('bakInvalid');
      if (blob) out.push({ ref, blob: blob.type === ref.type ? blob : new Blob([blob], { type: ref.type }) });
    });
  }
  return out;
}
function bytes(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text),
    out = new Uint8Array(bin.length);
  if (!bin.length) throw new BackupError('bakInvalid');
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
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
  const ids = new Set<string>();
  const books: Book[] = [];
  for (const raw of data.books) {
    if (!isObj(raw)) throw new BackupError('bakInvalid');
    if (isNewerSchema(raw)) throw new BackupError('bakNewer');
    try {
      const b = incomingBook(raw as unknown as Book);
      if (ids.has(b.id)) throw new BackupError('bakInvalid');
      ids.add(b.id);
      books.push(b);
    } catch {
      throw new BackupError('bakInvalid');
    }
  }
  const storage = Object.entries(data.storage).filter(
    (e): e is [string, string] => isBackupKey(e[0]) && typeof e[1] === 'string',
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
    books,
    ...(isObj(data.stats) && {
      stats: new Map(
        Object.entries(data.stats).filter(([k, v]) => isStatKey(k) && (k[0] === 'l' ? Array.isArray(v) : isObj(v))),
      ),
    }),
  };
}
