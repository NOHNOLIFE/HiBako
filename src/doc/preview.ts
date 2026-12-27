import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import { withTimeout } from '../core/async.ts';
import { stampOf } from '../core/resource.ts';
import { limits } from '../reader/limits.ts';
import { pageKey, pageThumb, keepPageThumb, dropPage, pageStale, pageChecked } from '../reader/thumbs.ts';
import type { ReadyPageThumbEntry } from '../reader/thumbs.ts';

type PreviewCtx = Pick<Ctx, 'resolver'>;

const SIZE = 320,
  WHOLE_MAX = 64 * 1024 * 1024;
const none = new Set<string>();

const jobs: Array<{ live: () => boolean; run: () => Promise<void>; fail: () => void }> = [];
let busy = false;
async function pump(): Promise<void> {
  if (busy) return;
  busy = true;
  await null;
  for (let j; (j = jobs.shift());) {
    if (!j.live()) continue;
    try {
      await withTimeout(j.run(), limits.read);
    } catch (e) {
      console.warn(e);
      j.fail();
    }
  }
  busy = false;
}

async function render(ctx: PreviewCtx, book: Book, page: Page): Promise<Blob | null> {
  const raw = await ctx.resolver.openRaw(book, page);
  let blob = raw.blob;
  if (!blob) {
    if (raw.size > WHOLE_MAX) return null;
    const r = await ctx.resolver.openImage(book, page);
    if (r.kind !== 'blob') return null;
    blob = r.blob;
  }
  const { pdfCover } = await import('./pdf.ts');
  return pdfCover(blob, SIZE);
}

export function firstPage(
  ctx: PreviewCtx,
  book: Book,
  page: Page,
  live: () => boolean,
  paint: (pic: ReadyPageThumbEntry | null) => void,
): void {
  const key = pageKey(book, page),
    hit = pageThumb(key);
  if (hit) {
    paint(hit);
    if (!pageStale(hit)) return;
  } else if (none.has(key)) return paint(null);
  const run = async (): Promise<void> => {
    if (none.has(key)) return paint(null);
    const stamp = stampOf(await ctx.resolver.stat(book, page)),
      now = pageThumb(key);
    if (now?.stamp === stamp) {
      pageChecked(now);
      return now === hit ? undefined : paint(now);
    }
    if (now) dropPage(key);
    const blob = await render(ctx, book, page);
    if (!blob) none.add(key);
    else {
      const bitmap = await createImageBitmap(blob);
      keepPageThumb(key, blob, bitmap.width, bitmap.height, stamp);
      bitmap.close();
    }
    paint(pageThumb(key));
  };
  jobs.push({ live, run, fail: () => hit || paint(null) });
  void pump();
}
