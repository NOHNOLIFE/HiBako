import type { Book, Page } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import { idle } from '../core/async.ts';
import { withMedia } from '../core/medialease.ts';
import { digest } from '../core/match.ts';
import { hasMediaPage, mediaVersion, observeStamp, observedStamp } from '../core/mediasource.ts';
import { storage } from '../core/store.ts';
import { origin } from '../core/virtual.ts';
import { limits } from '../reader/limits.ts';
import { forget } from '../reader/thumbs.ts';
import type { MadeThumb } from '../reader/types.ts';
import { artKey, artWidth, hasArt } from './art.ts';
import { embeddedPicture } from './audioprobe.ts';
import { saveMeasurements } from './durations.ts';

const SIZE = 360;

export function install(ctx: Ctx): void {
  let failed = new WeakMap<Page, string>();
  addEventListener('focus', () => {
    failed = new WeakMap();
  });
  const fresh = (page: Page, seen?: string): boolean =>
    artWidth(page) != null && (!seen || page.art!.startsWith(seen + '@'));
  let last: { sum: string; th: MadeThumb } | null = null;
  async function shrink(pic: Blob): Promise<MadeThumb | null> {
    const sum = await digest(pic);
    if (last?.sum === sum) return last.th;
    try {
      const th = await ctx.makeThumb(pic, { size: SIZE });
      last = { sum, th };
      return th;
    } catch (e) {
      if ((e as Error).message === 'decode') return null;
      throw e;
    }
  }

  async function read(book: Book, page: Page): Promise<boolean> {
    const key = artKey(book, page),
      had = hasArt(page);
    try {
      return await withMedia(ctx.resolver, { book, page }, { purpose: 'art', timeout: limits.read }, async (res) => {
        observeStamp(page, res.stamp, ctx);
        if (res.pack) throw Error('packed');
        const pic = await embeddedPicture(res),
          th = pic && (await shrink(pic));
        if (!hasMediaPage(ctx.books, book, page)) return false;
        if (th) await ctx.saveThumb(key, th);
        else if (had) {
          await storage().thumbs.delete(key);
          forget(key);
        }
        page.art = res.stamp + '@' + (th?.w ?? 0);
        saveMeasurements(ctx, book);
        if (th || had) ctx.emit('thumbs', [key]);
        return !!th;
      });
    } catch {
      failed.set(page, mediaVersion(book, page));
      return false;
    }
  }
  const flights = new Map<string, Promise<boolean>>();
  const known = (book: Book, page: Page): boolean =>
    fresh(page, observedStamp(page)) || failed.get(page) === mediaVersion(book, page);
  async function look(book: Book, page: Page): Promise<boolean> {
    const o = page.ref ? origin(page) : { book, page };
    if (!o || !hasMediaPage(ctx.books, o.book, o.page)) return false;
    const key = artKey(o.book, o.page);
    if (hasArt(o.page) && !(await ctx.getThumb(key))) delete o.page.art;
    if (known(o.book, o.page)) return hasArt(o.page);
    let job = flights.get(key);
    if (!job) flights.set(key, (job = read(o.book, o.page).finally(() => flights.delete(key))));
    return job;
  }

  const seen = new WeakMap<Element, [Book, Page]>(),
    queue = new Set<Element>();
  let running = false;
  async function pump(): Promise<void> {
    if (running) return;
    running = true;
    try {
      while (queue.size) {
        while (ctx.view.busy()) await new Promise((r) => setTimeout(r, 200));
        await idle(2000, 100);
        const [el] = queue;
        if (!el) break;
        queue.delete(el);
        io.unobserve(el);
        await look(...seen.get(el)!);
      }
    } finally {
      running = false;
    }
  }
  const io = new IntersectionObserver((list) => {
    for (const e of list) queue[e.isIntersecting ? 'add' : 'delete'](e.target);
    void pump();
  });
  ctx.artwork = {
    look,
    skip: known,
    watch(el, book, page) {
      seen.set(el, [book, page]);
      io.observe(el);
    },
  };
}
