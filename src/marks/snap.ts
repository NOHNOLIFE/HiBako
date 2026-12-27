import type { Book, Bookmark, ImageBookmark, MediaBookmark, Page, Seconds } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { CropRect } from '../types/imagejob.ts';
import type { HerePos, MarkItem } from './types.ts';
import type { CropAt, MarksShared, MediaPlayer, Settled, ThumbView } from './bookmarks.ts';
import { acceptsShot, resolveMark, shotTarget } from '../core/markcommands.ts';
import { pageNumber } from '../core/pageindex.ts';
import { pageKind } from '../core/model.ts';
import { ratioCrop } from '../core/imagecrop.ts';
import { forget } from '../reader/thumbs.ts';
import { frameOf } from '../reader/grab.ts';
import { hasMediaPage, mediaVersion } from '../core/mediasource.ts';
import type { MadeThumb } from '../reader/types.ts';
import { isMedia, key } from './list.ts';
import { blank, loadPic } from '../ui/pic.ts';
import { storage } from '../core/store.ts';

interface ShotJob {
  target: ReturnType<typeof shotTarget>;
  k: string;
  t: Seconds;
  holder: ShotEl;
  show: (th: ThumbView | null) => void;
}
interface QueuedShot extends ShotJob {
  consumers: ShotJob[];
}
type ShotEl = HTMLElement & { _shot?: ShotJob | null };

const THUMB_W = 240;
export function install(ctx: Ctx, S: MarksShared): void {
  const getThumb = (k: string): Promise<ThumbView | null> => ctx.getThumb(k);
  const makeThumb = ctx.makeThumb;
  function cropAt(page: Page, p: CropAt): CropRect | null {
    const l = ctx.view.local(p.i),
      size = l ? l.max + l.span : p.h,
      half = (l ? l.span : ctx.main.clientHeight) / 2 / size,
      center = (f: number) => (Math.max(0, f - half) + Math.min(1, f + half)) / 2;
    const x = l?.axis === 'x' ? ((p.x ?? 0.5) * l.max) / size + half : 0.5;
    return ratioCrop(page.w ?? 0, page.h ?? 0, x, l?.axis === 'x' ? 0.5 : center(p.f));
  }
  async function snap(book: Book, bm: ImageBookmark, page: Page, p: HerePos): Promise<void> {
    const target = shotTarget(book, bm);
    if (!acceptsShot(ctx.books, target) || target.page !== page.name || target.f !== p.f) return;
    const crop = cropAt(page, p);
    const thumb = await makeThumb(await ctx.resolver.openImage(book, page), { size: THUMB_W, crop });
    if (!hasMediaPage(ctx.books, book, page) || !acceptsShot(ctx.books, target)) return;
    const k = key(book, bm);
    await ctx.saveThumb(k, thumb);
    S.thumbed([k]);
  }
  async function dropThumb(k: string): Promise<void> {
    forget(k);
    await storage().thumbs.delete(k);
  }
  async function shoot(book: Book, bm: MediaBookmark, player: MediaPlayer): Promise<void> {
    const page = player.page;
    const k = key(book, bm),
      v = player.el as HTMLVideoElement;
    const target = shotTarget(book, bm);
    if (
      player.kind !== 'video' ||
      player.book !== book ||
      player.page.name !== target.page ||
      !acceptsShot(ctx.books, target)
    )
      return;
    const th =
      player.state === 'ready' && !v.seeking && Math.abs(v.currentTime - bm.t) < 0.3
        ? await frameOf(v, { size: THUMB_W }).catch(() => null)
        : null;
    if (!hasMediaPage(ctx.books, book, page) || !acceptsShot(ctx.books, target)) return;
    if (th) await ctx.saveThumb(k, th);
    else await dropThumb(k);
    S.thumbed([k]);
  }
  function paint(holder: ShotEl, book: Book, x: MarkItem, settled?: Settled): void {
    const m = x.bm,
      k = key(book, m),
      page = x.i >= 0 ? book.pages[x.i] : null,
      kind = page ? pageKind(page) : isMedia(m) ? 'video' : 'image';
    if (page && (kind === 'doc' || kind === 'audio'))
      return ctx.pic.show(holder, book, page, { ready: () => settled?.() });
    const put = async (th: ThumbView | null): Promise<void> => {
      await loadPic(holder, th?.url, { mid: true });
      settled?.(th);
    };
    if (!isMedia(m)) {
      blank(holder, 'mark');
      return void getThumb(k)
        .catch(() => null)
        .then(put);
    }
    holder.classList.add('bm-media');
    blank(holder, 'video');
    if (!page) return;
    const job: ShotJob = { target: shotTarget(book, m), k, t: m.t, holder, show };
    holder._shot = job;
    function show(th: ThumbView | null): void {
      if (th && holder.isConnected && holder._shot === job && sameMark(job)) void put(th);
    }
    getThumb(k).then(
      (th) => {
        if (holder._shot !== job) return;
        if (th) show(th);
        else if (holder.isConnected && sameMark(job)) seen.observe(holder);
      },
      () => {},
    );
  }
  function sameMark(j: ShotJob): boolean {
    return acceptsShot(ctx.books, j.target);
  }
  const seen = new IntersectionObserver((es) => {
    for (const e of es)
      if (e.isIntersecting) {
        const holder = e.target as ShotEl;
        seen.unobserve(holder);
        if (holder._shot) enqueue(holder._shot);
      }
  });
  const pending = new Map<Page, Map<string, QueuedShot>>();
  let failedShots = new WeakMap<Bookmark, string>();
  addEventListener('focus', () => {
    failedShots = new WeakMap();
  });
  const version = (page: Page, j: ShotJob): string => mediaVersion(j.target.book, page) + '@' + j.t;
  function enqueue(j: ShotJob): void {
    const { book, page: name } = j.target;
    const page = book.pages[pageNumber(book, name)];
    const bm = resolveMark(ctx.books, j.target);
    if (!page || !bm || !sameMark(j) || failedShots.get(bm) === version(page, j)) return;
    let group = pending.get(page);
    if (!group) {
      pending.set(page, (group = new Map()));
      void batch(book, page, group).catch((e) => console.warn(e));
    }
    const old = group.get(j.k);
    if (old && old.target.book === book && sameMark(old)) old.consumers.push(j);
    else group.set(j.k, { ...j, consumers: [j] });
  }
  async function batch(book: Book, page: Page, group: Map<string, QueuedShot>): Promise<void> {
    const todo: QueuedShot[] = [];
    const show = (j: QueuedShot, th: ThumbView | null): void => {
      for (const c of j.consumers) c.show(th);
    };
    let out: Array<MadeThumb | null> = [];
    try {
      out = await ctx.frames.capture(book, page, 'show', THUMB_W, async () => {
        pending.delete(page);
        for (const j of group.values()) {
          if (!sameMark(j) || !j.consumers.some((c) => c.holder.isConnected && c.holder._shot === c)) continue;
          const th = await getThumb(j.k).catch(() => null);
          if (th) show(j, th);
          else todo.push(j);
        }
        for (let i = todo.length - 1; i >= 0; i--) if (!sameMark(todo[i])) todo.splice(i, 1);
        return todo.map((j) => j.t);
      });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
      out = todo.map(() => null);
    } finally {
      if (pending.get(page) === group) pending.delete(page);
    }
    for (const [i, th] of out.entries()) {
      const j = todo[i];
      if (!sameMark(j) || !hasMediaPage(ctx.books, book, page)) continue;
      if (!th) {
        const bm = resolveMark(ctx.books, j.target);
        if (bm) failedShots.set(bm, version(page, j));
        continue;
      }
      const existing = await getThumb(j.k).catch(() => null);
      if (!sameMark(j) || !hasMediaPage(ctx.books, book, page)) continue;
      if (!existing) await ctx.saveThumb(j.k, th);
      show(j, existing ?? (await getThumb(j.k).catch(() => null)));
    }
  }
  function release(el: HTMLElement): void {
    for (const h of [el, ...el.querySelectorAll<HTMLElement>('.bm-media')] as ShotEl[])
      if (h._shot) {
        seen.unobserve(h);
        h._shot = null;
      }
  }
  S.snap = snap;
  S.cropAt = cropAt;
  S.dropThumb = dropThumb;
  S.release = release;
  S.shoot = shoot;
  S.paint = paint;
}
