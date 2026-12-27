import type { Book, Page, PageKind, Seconds } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaPlayer, MediaTimeline } from './types.ts';
import { until, openMedia } from '../ui/openmedia.ts';
import type { OpenMediaHandle } from '../ui/openmedia.ts';
import type { MediaResource } from '../types/provider.ts';
import { acquireMedia, acquireWithin } from '../core/medialease.ts';
import { hasMediaPage, mediaVersion, observeStamp } from '../core/mediasource.ts';
import { clock, pageKind, shownName, stem } from '../core/model.ts';
import { cuesAt } from '../core/subtitles.ts';
import { length, fromAxis, slot } from '../core/timeline.ts';
import { scaleDown } from '../ui/scaledown.ts';
import { hidePeek, peekHover, showPeek } from '../ui/peekpop.ts';
import type { PeekOwner, PeekView } from '../ui/peekpop.ts';

interface CacheEntry {
  bmp: ImageBitmap;
  fk: string;
  t: Seconds;
}
interface GrabJob {
  book: Book;
  page: Page;
  fk: string;
  t: Seconds;
  key: string;
}
interface FrameOwner extends PeekOwner {
  got(): void;
}
export interface PeekSource {
  tl: MediaTimeline | null | undefined;
  player?: MediaPlayer | null;
}
interface MarksLayerElement extends Element {
  _hot?: unknown;
}
type PeekCurrent = { fk: string; kind: 'audio' } | { fk: string; t: Seconds; key: string; kind: PageKind };

const $ = <T extends Element>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T | null;

const WIDTH = 240,
  CAP = 200,
  DWELL = 80,
  OPEN = 8000,
  SEEK = 4000;

const cache = new Map<string, CacheEntry>();
const failed = new Set<string>();
const fileKey = (book: Book | null | undefined, page: Page): string => (book ? mediaVersion(book, page) : page.name);
const keyOf = (fk: string, t: Seconds): string => fk + '@' + t.toFixed(2);
function hit(key: string): CacheEntry | null {
  const e = cache.get(key);
  if (e) {
    cache.delete(key);
    cache.set(key, e);
  }
  return e ?? null;
}
function store(key: string, e: CacheEntry): void {
  const old = cache.get(key);
  if (old) {
    cache.delete(key);
    if (old.bmp !== e.bmp) old.bmp.close?.();
  }
  cache.set(key, e);
  while (cache.size > CAP) {
    const first = cache.entries().next();
    if (first.done) break;
    const [k, x] = first.value;
    cache.delete(k);
    x.bmp.close?.();
  }
}
function nearest(fk: string, t: Seconds): CacheEntry | null {
  let best: CacheEntry | null = null;
  for (const e of cache.values()) if (e.fk === fk && (!best || Math.abs(e.t - t) < Math.abs(best.t - t))) best = e;
  return best;
}

const G: {
  v: HTMLVideoElement | null;
  fk: string | null;
  res: MediaResource | null;
  open: OpenMediaHandle | null;
  ctl: AbortController | null;
} = { v: null, fk: null, res: null, open: null, ctl: null };
const R: { want: GrabJob | null; owner: FrameOwner | null; busy: boolean; timer: number } = {
  want: null,
  owner: null,
  busy: false,
  timer: 0,
};
function drop(): void {
  try {
    G.open?.close();
  } finally {
    G.res?.release();
    G.open = G.res = G.fk = null;
  }
}
async function grab(ctx: Ctx, job: GrabJob, signal: AbortSignal): Promise<ImageBitmap> {
  const v = (G.v ??= Object.assign(document.createElement('video'), {
    muted: true,
    preload: 'metadata',
    playsInline: true,
    disableRemotePlayback: true,
  }));
  if (G.fk !== job.fk) {
    drop();
    const res = await acquireMedia(ctx.resolver, job, { purpose: 'peek', timeout: OPEN, signal });
    if (signal.aborted || !valid(ctx, job)) {
      res.release();
      throw new DOMException('', 'AbortError');
    }
    G.res = res;
    observeStamp(job.page, res.stamp, ctx);
    job.fk = fileKey(job.book, job.page);
    job.key = keyOf(job.fk, job.t);
    const handle = await openMedia(res.url(), 'video', { el: v, ms: OPEN, signal });
    if (signal.aborted || !valid(ctx, job)) {
      handle.close();
      throw new DOMException('', 'AbortError');
    }
    G.open = handle;
    G.fk = job.fk;
    if (!v.videoWidth || !v.videoHeight) throw new DOMException('', 'EncodingError');
    if (G.open?.duration) ctx.media.noteDuration(job.book, job.page, G.open.duration);
  }
  const d = Number.isFinite(v.duration) ? v.duration : Infinity,
    s = Math.max(0, Math.min(job.t, d - 0.05));
  if (Math.abs(v.currentTime - s) > 0.01 || v.readyState < 2) {
    await until(v, 'seeked', SEEK, signal, () => (v.currentTime = s));
  }
  if (v.readyState < 2) await until(v, 'loadeddata', SEEK, signal);
  const { videoWidth: vw, videoHeight: vh } = v,
    h = Math.max(1, Math.round((WIDTH * vh) / vw));
  return acquireWithin(
    () => createImageBitmap(scaleDown(v, { x: 0, y: 0, w: vw, h: vh }, WIDTH, h)),
    (bmp) => bmp.close(),
    SEEK,
    signal,
  );
}
function valid(ctx: Ctx, job: GrabJob): boolean {
  return hasMediaPage(ctx.books, job.book, job.page) && job.fk === fileKey(job.book, job.page);
}
function request(ctx: Ctx, job: GrabJob, owner: FrameOwner): void {
  if (R.owner !== owner || R.want?.fk !== job.fk) {
    G.ctl?.abort();
    drop();
  }
  R.want = job;
  R.owner = owner;
  if (R.busy) return;
  clearTimeout(R.timer);
  R.timer = setTimeout(() => run(ctx), DWELL);
}
async function run(ctx: Ctx): Promise<void> {
  R.timer = 0;
  const job = R.want,
    owner = R.owner;
  if (!job || R.busy || !valid(ctx, job) || cache.has(job.key) || failed.has(job.fk)) return;
  R.busy = true;
  const ctl = (G.ctl = new AbortController());
  try {
    const bmp = await grab(ctx, job, ctl.signal);
    if (ctl.signal.aborted || R.owner !== owner || !valid(ctx, job)) {
      bmp.close();
      drop();
    } else {
      store(job.key, { bmp, fk: job.fk, t: job.t });
      if (R.want?.fk === job.fk) owner?.got();
    }
  } catch (e) {
    const name = (e as { name?: string } | null)?.name;
    if (!ctl.signal.aborted && valid(ctx, job) && name !== 'AbortError' && name !== 'TimeoutError') {
      failed.add(job.fk);
      if (failed.size > CAP) failed.delete(failed.values().next().value!);
    }
    drop();
  } finally {
    R.busy = false;
    G.ctl = null;
  }
  if (R.want && R.want !== job) void run(ctx);
}
function cancel(owner: FrameOwner): void {
  if (R.owner !== owner) return;
  R.want = R.owner = null;
  clearTimeout(R.timer);
  R.timer = 0;
  G.ctl?.abort();
  drop();
}

let shot: HTMLCanvasElement | null = null,
  drawn: ImageBitmap | null = null,
  art: { page: Page; el: HTMLElement } | null = null;
function draw(bmp: ImageBitmap | null): HTMLCanvasElement {
  shot ??= document.createElement('canvas');
  if (!bmp || drawn !== bmp) {
    drawn = bmp;
    shot.width = bmp?.width ?? 1;
    shot.height = bmp?.height ?? 1;
    if (bmp) shot.getContext('2d')?.drawImage(bmp, 0, 0);
  }
  return shot;
}
function cover(ctx: Ctx, book: Book, page: Page): HTMLElement {
  if (art?.page !== page || !art.el.isConnected) {
    art = { page, el: document.createElement('div') };
    ctx.pic.show(art.el, book, page);
  }
  return art.el;
}

export function peek(ctx: Ctx, bar: HTMLElement, source: () => PeekSource | null): { hide(): void } {
  let x = 0,
    frame = 0,
    cur: PeekCurrent | null = null;
  const owner: FrameOwner = { got: () => cur && update(), hide };
  function hide(): void {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    cur = null;
    cancel(owner);
    hidePeek(owner);
  }
  function update(): void {
    if (!bar.isConnected) return hide();
    const layer = $<MarksLayerElement>(':scope > .mv-marks', bar);
    if (layer?._hot) return hide();
    const src = source(),
      tl = src?.tl,
      L = tl ? length(tl) : 0,
      r = bar.getBoundingClientRect();
    if (!L || !r.width) return hide();
    const f = Math.min(1, Math.max(0, (x - r.left) / r.width)),
      u = f * L,
      here = fromAxis(tl, u);
    if (!here) return hide();
    const { book, page } = here.span,
      kind = pageKind(page),
      fk = fileKey(book, page),
      many = tl!.spans.some((s) => s.page !== page),
      p = src?.player,
      cues = p?.page === page ? ctx.media?.subs?.cues?.(p) : null,
      view: PeekView = {
        name: many ? stem(shownName(page)) : '',
        place: clock(u),
        cue: cuesAt(cues, here.t)
          .map((c) => c.text)
          .join('\n'),
      };
    if (cur && cur.fk !== fk) cancel(owner);
    if (kind === 'audio') {
      if (book && (many || cues?.length)) {
        view.pic = cover(ctx, book, page);
        view.ratio = 1 / ctx.pic.ratio(book, page);
      }
      cur = { fk, kind };
    } else {
      const s = fromAxis(tl, slot(tl, u).u),
        t = s && s.span.page === page && s.span.book === book ? s.t : here.t,
        key = keyOf(fk, t),
        e = hit(key),
        bmp = (e ?? nearest(fk, here.t))?.bmp ?? null;
      if (bmp || !failed.has(fk)) {
        view.pic = draw(bmp);
        view.ratio = bmp ? bmp.width / bmp.height : page.w && page.h ? page.w / page.h : 16 / 9;
      }
      cur = { fk, t, key, kind };
      if (!e && !failed.has(fk) && book) request(ctx, { book, page, fk, t, key }, owner);
    }
    showPeek(owner, bar, x, view, bar.closest('.deck')?.getBoundingClientRect());
  }
  const soon = () => {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
  };
  peekHover(bar, {
    shown: () => !!cur,
    show(e) {
      x = e.clientX;
      if (cur) soon();
      else update();
    },
    hide,
  });
  return { hide };
}
export const peekState = (): { cached: number; busy: boolean; open: boolean; failed: number } => ({
  cached: cache.size,
  busy: R.busy,
  open: !!G.fk,
  failed: failed.size,
});
