import { storage } from '../core/store.ts';
import { SWATCH_BYTES, lend, revoke } from '../ui/swatch.ts';
import type { Swatch } from '../ui/swatch.ts';
import { convertImage, imageBlob } from './shrink.ts';
import { origin } from '../core/virtual.ts';
import type { Book, Page } from '../types/model.ts';
import type { ImageResource } from '../types/provider.ts';
import type { CropRect } from '../types/imagejob.ts';
import type { MadeThumb, ThumbView } from './types.ts';

export interface MakeThumbOptions {
  size?: number;
  crop?: CropRect | null;
}
interface ThumbCacheEntry {
  out: ThumbView;
  size: number;
}
export interface PageThumbEntry {
  blob: Blob;
  whole: Blob | null;
  wholeUrl?: string;
  dots?: Swatch;
  w: number;
  h: number;
  stamp: string;
  epoch: number;
  url: string | null;
  checking?: boolean;
}
export interface ReadyPageThumbEntry extends PageThumbEntry {
  url: string;
}

export async function makeThumb(
  src: Blob | ImageResource,
  { size = 320, crop = null }: MakeThumbOptions = {},
): Promise<MadeThumb> {
  const blob = await imageBlob(src);
  const out = await convertImage(
    blob,
    { kind: 'thumb', size, crop, quality: 0.82 },
    src instanceof Blob ? undefined : src,
  );
  if (!out.ok) throw new DOMException(out.reason, out.reason === 'timeout' ? 'TimeoutError' : 'EncodingError');
  return { blob: out.blob, w: out.tw, h: out.th, iw: out.w, ih: out.h };
}
let THUMB_BYTES = 48 * 1024 * 1024,
  thumbBytes = 0;
const cache = new Map<string, ThumbCacheEntry>();
export async function getThumb(key: string): Promise<ThumbView | null> {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit.out;
  }
  const rec = await storage().thumbs.get(key);
  if (!rec) return null;
  const again = cache.get(key);
  if (again) return again.out;
  const size = (rec.blob?.size ?? 0) + SWATCH_BYTES,
    out: ThumbView = { url: URL.createObjectURL(rec.blob), w: rec.w, h: rec.h };
  lend(out.url, rec.blob);
  cache.set(key, { out, size });
  thumbBytes += size;
  for (const k of cache.keys()) {
    if (thumbBytes <= THUMB_BYTES || k === key) break;
    dropThumb(k, true);
  }
  return out;
}
function dropThumb(key: string, later: boolean): void {
  const e = cache.get(key);
  if (!e) return;
  cache.delete(key);
  thumbBytes -= e.size;
  if (later) setTimeout(revoke, 10000, e.out.url);
  else revoke(e.out.url);
}
export const thumbCacheSize = (): { count: number; bytes: number; limit: number } => ({
  count: cache.size,
  bytes: thumbBytes,
  limit: THUMB_BYTES,
});
export function limitThumbs(bytes: number): void {
  THUMB_BYTES = bytes;
  for (const k of [...cache.keys()]) if (thumbBytes > THUMB_BYTES) dropThumb(k, true);
}
export async function saveThumb(key: string, { blob, w, h }: { blob: Blob; w: number; h: number }): Promise<void> {
  await storage().thumbs.put(key, { blob, w, h });
  forget(key);
}
export function forget(prefix: string): void {
  for (const k of [...cache.keys()]) if (k === prefix || k.startsWith(prefix)) dropThumb(k, false);
}

const PAGE_BYTES = 64 * 1024 * 1024,
  pageIds = new WeakMap<Page, number>(),
  pages = new Map<string, PageThumbEntry>();
let pageBytes = 0,
  nextPage = 0,
  epoch = 0;
addEventListener('focus', () => {
  epoch++;
});
export function pageKey(book: Book, page: Page): string {
  const o = page.ref && origin(page);
  if (o) [book, page] = [o.book, o.page];
  let id = pageIds.get(page);
  if (id == null) pageIds.set(page, (id = ++nextPage));
  return book.id + ':' + id;
}
export function pageThumb(key: string): ReadyPageThumbEntry | null {
  const e = pages.get(key);
  if (!e) return null;
  pages.delete(key);
  pages.set(key, e);
  if (!e.url) lend((e.url = URL.createObjectURL(e.blob)), e.dots ?? e.blob);
  return e as ReadyPageThumbEntry;
}
export const hasPageThumb = (key: string): boolean => pages.has(key);
export const pageStale = (e: PageThumbEntry): boolean => e.epoch !== epoch;
export function pageChecked(e: PageThumbEntry): void {
  e.epoch = epoch;
}
export function wholeUrl(e: ReadyPageThumbEntry): string {
  return e.whole ? (e.wholeUrl ??= URL.createObjectURL(e.whole)) : e.url;
}
export function keepPageThumb(
  key: string,
  blob: Blob,
  w: number,
  h: number,
  stamp: string,
  { whole = null, dots }: { whole?: Blob | null; dots?: Swatch } = {},
): void {
  dropPage(key);
  pages.set(key, { blob, whole, dots, w, h, stamp, epoch, url: null });
  pageBytes += blob.size + (whole?.size ?? 0) + SWATCH_BYTES;
  for (const k of pages.keys()) {
    if (pageBytes <= PAGE_BYTES) break;
    dropPage(k);
  }
}
export function dropPage(key: string): void {
  const e = pages.get(key);
  if (!e) return;
  pages.delete(key);
  pageBytes -= e.blob.size + (e.whole?.size ?? 0) + SWATCH_BYTES;
  for (const url of [e.url, e.wholeUrl]) if (url) setTimeout(revoke, 10000, url);
}
export function forgetPages(prefix: string): void {
  for (const k of [...pages.keys()]) if (k.startsWith(prefix)) dropPage(k);
}
export function forgetBooks(ids: ReadonlySet<string>): void {
  const gone = (key: string) => ids.has(key.slice(0, key.indexOf(':')));
  for (const key of cache.keys()) if (gone(key)) dropThumb(key, false);
  for (const key of pages.keys()) if (gone(key)) dropPage(key);
}
export const pageCacheSize = (): { count: number; bytes: number } => ({ count: pages.size, bytes: pageBytes });
