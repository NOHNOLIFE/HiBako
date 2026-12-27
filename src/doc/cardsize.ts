import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import { withTimeout } from '../core/async.ts';
import { HEAD_BYTES, wholeHead, extentCache } from '../core/dochead.ts';
import { encOf } from '../core/docreader.ts';
import { docKind } from '../core/model.ts';
import { mediaVersion, hasMediaPage } from '../core/mediasource.ts';
import { originOf } from '../core/virtual.ts';
import { normalizeText } from '../core/textblocks.ts';
import { decodeText } from '../core/textdecode.ts';
import { limits } from '../reader/limits.ts';
import { readDoc } from './load.ts';
import { loadPdf, pdfLib } from './pdflib.ts';

const sizes = extentCache();
export const resetSizes = sizes.clear;
export function cardExtent(ctx: Ctx, book: Book, page: Page) {
  const source = originOf(book, page);
  if (!source || !hasMediaPage(ctx.books, book, page)) return;
  const decode =
    docKind(page) === 'text'
      ? { encoding: encOf(book, page), lang: ctx.lang, locales: ctx.host.system.languages() }
      : null;
  const version = JSON.stringify([mediaVersion(book, page), decode]);
  return sizes.get(page, version);
}

export function cardSize(
  ctx: Ctx,
  book: Book,
  page: Page,
  extent: NonNullable<ReturnType<typeof cardExtent>>,
  valid: () => boolean,
) {
  const kind = docKind(page)!,
    decode = { encoding: encOf(book, page), lang: ctx.lang, locales: ctx.host.system.languages() };
  const chars = (bytes: Uint8Array): number => normalizeText(decodeText(bytes, decode).text).length;
  const current = () => valid() && extent === cardExtent(ctx, book, page);
  async function measure() {
    if (kind === 'text') {
      const head = await ctx.resolver.openHead(book, page, HEAD_BYTES),
        bytes = new Uint8Array(await head.bytes()),
        exact = bytes.length === head.size,
        sample = wholeHead(bytes, exact);
      const n = chars(sample);
      return exact || !sample.length ? n : Math.round((n * head.size) / sample.length);
    }
    const { blob } = await readDoc(ctx, book, page, kind, AbortSignal.timeout(limits.read));
    if (!current()) return;
    const loaded = await loadPdf(await pdfLib(), blob);
    try {
      return loaded.pdf.numPages;
    } finally {
      await loaded.close();
    }
  }
  return extent.measure(() => withTimeout(measure(), limits.read), current);
}
