import type { BackupStamp } from '../types/autobackup.ts';
import type { BackupImageEntry } from '../types/model.ts';
import type { ImageIdentity, LibraryRepository, LibrarySnapshot, LibraryVersion } from '../types/storage.ts';
import type { RawBook } from './normalize.ts';
import type { ImageReader } from './backup.ts';
import { APP, FORMAT, BackupError, imageRefs, readRefs } from './backup.ts';
import { strip, noHandles, isBackupKey } from './backupfields.ts';
import { SCHEMA_VERSION } from './normalize.ts';
import { LibraryError } from './library.ts';
import { isKeepsake } from './thumbkeys.ts';
import { storedStats } from './stats.ts';

const noPass = (raw: RawBook): RawBook =>
  Array.isArray(raw.sources) ? { ...raw, sources: raw.sources.map(({ pass, ...s }: RawBook) => s) } : raw;
async function base64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}
const thumbJson = (key: string, w: number, h: number, blob: Blob, data: string) =>
  JSON.stringify({ key, w, h, type: blob.type, data });

export function stamp({ instanceId, epoch, backupRevision }: LibraryVersion): BackupStamp {
  return { instanceId, epoch, backupRevision };
}
export function sameBackup(a: BackupStamp | undefined, b: BackupStamp) {
  return a?.instanceId === b.instanceId && a.epoch === b.epoch && a.backupRevision === b.backupRevision;
}
type ReadImage = LibraryRepository['readImage'];
export async function imageBlob(read: ReadImage, image: ImageIdentity) {
  const { blob, w, h } = await read(image);
  if (
    !(blob instanceof Blob) ||
    !blob.size ||
    blob.size !== image.size ||
    blob.type !== image.type ||
    w !== image.w ||
    h !== image.h
  )
    throw new LibraryError('conflict');
  return blob;
}
type Mode =
  | { kind: 'inline'; readImage: ReadImage }
  | { kind: 'references'; at: number; version: string; refs: readonly BackupImageEntry[] };
const yieldTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function encodeBackup(snapshot: LibrarySnapshot, mode: Mode) {
  const automatic = mode.kind === 'references';
  const head = JSON.stringify({
    app: APP,
    format: FORMAT,
    schemaVersion: SCHEMA_VERSION,
    exported: new Date(automatic ? mode.at : Date.now()).toISOString(),
    ...(automatic ? { version: mode.version, count: snapshot.books.length, library: stamp(snapshot) } : {}),
  });
  const chunks: Blob[] = [],
    parts: BlobPart[] = [head.slice(0, -1) + ',"storage":{'];
  let start = performance.now();
  const flush = () => {
    chunks.push(new Blob(parts));
    parts.length = 0;
  };
  const rest = async () => {
    if (parts.length >= 64) flush();
    if (performance.now() - start < 8) return;
    await yieldTask();
    start = performance.now();
  };
  let keys = 0,
    books = 0,
    thumbs = 0;
  for (const [key, value] of snapshot.userData) {
    if (!isBackupKey(key)) continue;
    parts.push((keys++ ? ',' : '') + JSON.stringify(key) + ':' + JSON.stringify(value));
    if (parts.length >= 64) await rest();
  }
  parts.push('},"books":[');
  for (const book of snapshot.books) {
    const raw = strip(book);
    parts.push((books++ ? ',' : '') + JSON.stringify(automatic ? noPass(raw) : raw, noHandles));
    if (parts.length >= 64 || performance.now() - start >= 8) await rest();
  }
  parts.push('],"thumbs":[');
  if (automatic) {
    if (mode.refs.length !== snapshot.images.length) throw new LibraryError('conflict');
    parts.push('],"images":[');
    for (const ref of mode.refs) {
      const row = snapshot.images[thumbs];
      if (row.key !== ref.key || row.w !== ref.w || row.h !== ref.h || (row.type || 'image/webp') !== ref.type)
        throw new LibraryError('conflict');
      parts.push((thumbs++ ? ',' : '') + JSON.stringify(ref));
      if (parts.length >= 64) await rest();
    }
  } else {
    for (let i = 0; i < snapshot.images.length; i += 16) {
      const batch = snapshot.images.slice(i, i + 16).filter((x) => isKeepsake(x.key));
      const blobs = await Promise.all(batch.map((row) => imageBlob(mode.readImage, row)));
      for (const [j, { key, w, h }] of batch.entries()) {
        const blob = blobs[j];
        parts.push((thumbs++ ? ',' : '') + thumbJson(key, w, h, blob, await base64(blob)));
      }
      flush();
      await rest();
    }
  }
  const stats = await storedStats();
  parts.push(']' + (stats.size ? ',"stats":' + JSON.stringify(Object.fromEntries(stats)) : '') + '}');
  flush();
  return { blob: new Blob(chunks, { type: 'application/json' }), books, thumbs };
}

export async function exportBackup(
  library: Pick<LibraryRepository, 'drain' | 'readVersion' | 'readSnapshot' | 'readImage'>,
) {
  await library.drain();
  const snapshot = await library.readSnapshot();
  const result = await encodeBackup(snapshot, { kind: 'inline', readImage: library.readImage });
  const current = await library.readVersion();
  if (current.instanceId !== snapshot.instanceId || current.epoch !== snapshot.epoch) throw new LibraryError('stale');
  return result;
}

export async function inline(file: Blob, image: ImageReader) {
  const data = JSON.parse(await file.text());
  if (data?.app !== APP || data.format !== FORMAT) throw new BackupError('bakInvalid');
  if (data.images === undefined) return { blob: file, omitted: 0 };
  const { thumbs, images, snapshot, target, bytes, library, ...rest } = data;
  const have = new Set<string>();
  const parts: BlobPart[] = [JSON.stringify(rest).slice(0, -1) + ',"thumbs":['];
  let n = 0,
    omitted = 0;
  for (const x of Array.isArray(thumbs) ? thumbs : []) {
    parts.push((n++ ? ',' : '') + JSON.stringify(x));
    have.add(x.key);
  }
  const refs = imageRefs(images).filter((x) => !have.has(x.key));
  for (let i = 0; i < refs.length; i += 16) {
    const batch = refs.slice(i, i + 16),
      rows = await readRefs(batch, image);
    omitted += batch.length - rows.length;
    for (const { ref, blob } of rows)
      parts.push(new Blob([(n++ ? ',' : '') + thumbJson(ref.key, ref.w, ref.h, blob, await base64(blob))]));
  }
  parts.push(']}');
  return { blob: omitted ? null : new Blob(parts, { type: 'application/json' }), omitted };
}
