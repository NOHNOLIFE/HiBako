import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import type { FoundPic } from './types.ts';
import { borrow, coverImage, coverRatio, customKey, defaultKey, lendable } from '../core/covers.ts';
import { shownRatio } from '../core/imagecrop.ts';
import { docKind, pageKind } from '../core/model.ts';
import { originOf } from '../core/virtual.ts';
import { firstPage } from '../doc/preview.ts';
import { artKey, hasArt } from '../media/art.ts';
import { imageJob, release } from '../reader/imagequeue.ts';
import { pageKey, pageThumb } from '../reader/thumbs.ts';

export function finder(ctx: Ctx) {
  const stored = (key: string): Promise<FoundPic | null> => ctx.getThumb(key).catch(() => null);
  async function cover(b: Book): Promise<FoundPic | null> {
    const custom = b.customCover && (await stored(customKey(b.id)));
    if (custom || b.fp?.text) return custom || null;
    const th = await stored(defaultKey(b.id)),
      page = th && coverImage(b);
    return page ? { ...th, from: { book: b, page } } : th;
  }

  let missed = new Set<string>();
  addEventListener('focus', () => (missed = new Set()));
  const flights = new Map<string, Promise<FoundPic | null>>();
  function image(book: Book, page: Page): Promise<FoundPic | null> {
    const key = pageKey(book, page),
      got = (): FoundPic | null => {
        const th = pageThumb(key);
        return th && { url: th.url, w: th.w, h: th.h, from: { book, page } };
      },
      hit = got();
    if (hit || missed.has(key) || ctx.expired(book)) return Promise.resolve(hit);
    let job = flights.get(key);
    if (!job) {
      job = new Promise<FoundPic | null>((ok) => {
        const slot = document.createElement('i'),
          done = (): void => {
            release(slot);
            flights.delete(key);
            const th = got();
            if (!th) missed.add(key);
            ok(th);
          };
        imageJob(
          slot,
          (variant) => ctx.resolver.openImage(book, page, { variant }),
          9,
          true,
          done,
          done,
          key,
          () => ctx.resolver.stat(book, page),
        );
      });
      flights.set(key, job);
    }
    return job;
  }
  async function borrowed(book: Book, page: Page): Promise<FoundPic | null> {
    const o = originOf(book, page);
    if (!o) return null;
    const pic = borrow(o.book, o.page);
    return (pic && (await image(o.book, pic))) || (lendable(o.book) ? cover(o.book) : null);
  }
  async function find(
    book: Book | null | undefined,
    page?: Page | null,
    signal?: AbortSignal,
  ): Promise<FoundPic | null> {
    if (!book) return null;
    if (!page) return cover(book);
    const kind = pageKind(page);
    if (kind === 'image') return image(book, page);
    if (kind === 'video')
      return (await ctx.frames.cached(book, page)) ?? ctx.frames.want(book, page, signal, 'show').catch(() => null);
    const own =
      kind === 'audio'
        ? hasArt(page) && (await stored(artKey(book, page)))
        : docKind(page) === 'pdf' &&
          (await new Promise<FoundPic | null>((ok) => firstPage(ctx, book, page, () => true, ok)));
    return own || borrowed(book, page);
  }

  const seen = new WeakMap<Page, number>();
  function learn(page: Page, pic: FoundPic | null): boolean {
    const r = pic ? shownRatio(pic.h / pic.w) : undefined,
      old = seen.get(page);
    if (r) seen.set(page, r);
    else seen.delete(page);
    return Math.abs((r ?? 0) - (old ?? 0)) > 0.01;
  }
  function guess(book: Book, page: Page): number {
    const o = hasArt(page) ? null : originOf(book, page),
      pic = o && borrow(o.book, o.page);
    if (pic?.w && pic.h) return pic.h / pic.w;
    if (o && !pic && lendable(o.book)) return coverRatio(o.book);
    return pageKind(page) === 'audio' ? 1 : 4 / 3;
  }
  function ratio(book: Book, page?: Page | null): number {
    if (!page) return shownRatio(coverRatio(book));
    const kind = pageKind(page);
    if (kind !== 'image' && kind !== 'video') return seen.get(page) ?? shownRatio(guess(book, page));
    return shownRatio(page.w && page.h ? page.h / page.w : kind === 'video' ? 9 / 16 : 1.4);
  }
  return { find, borrowed, learn, ratio };
}
