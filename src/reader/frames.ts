import { storage } from '../core/store.ts';
import { idle } from '../core/async.ts';
import { getThumb, forget } from './thumbs.ts';
import { loadPic, picUrl, setPic } from '../ui/pic.ts';
import { FRAME_MS, frameOf, grabFrames, posterFrame } from './grab.ts';
import { withMedia } from '../core/medialease.ts';
import { hasMediaPage, mediaVersion, observeStamp } from '../core/mediasource.ts';
import { origin } from '../core/virtual.ts';
import type { Book, MediaBookmark, Page, ThumbRecord } from '../types/model.ts';
import { background } from '../core/books.ts';
import { rawMarks } from '../core/markindex.ts';
import type { Ctx } from '../types/ctx.ts';
import type { FrameBlob, FrameTier, MadeThumb, ThumbView } from './types.ts';

type FrameSlotEl = Element & { _vf?: FrameSlotState };
interface FrameSlotState {
  slot: FrameSlotEl;
  book: Book;
  page: Page;
  src: string | null;
  visible: boolean;
  ready?: (pic: ThumbView | null) => void;
  state: 'load' | 'wait' | 'shown' | 'none';
}
interface FrameJob<T = unknown> {
  rank: number;
  fn: () => Promise<T>;
  ok: (value: T | typeof BUSY) => void;
  no: (reason: unknown) => void;
  detach(): void;
}
interface ProduceOptions {
  tier?: FrameTier;
  signal?: AbortSignal | null;
  queued?: () => boolean;
}
type ProduceResult = string | null | typeof BUSY;

function firstMark(book: Book, page: Page): MediaBookmark | null {
  return rawMarks(book).mediaMarks(page.name)[0] ?? null;
}
const frameSrc = (book: Book, page: Page): string => {
  const m = firstMark(book, page);
  return m ? 'bm:' + m.id + '@' + m.t : Number.isFinite(page.a) ? 'auto@' + page.a : 'auto';
};
export const frameKey = (book: Book, page: Page): string => {
  const o = page.ref && !Number.isFinite(page.a) && origin(page);
  return o ? o.book.id + ':vt:' + o.page.name : book.id + ':vt:' + page.name;
};

export const BUSY = Symbol('busy');
const GAP = 1500;
const RANK: Record<FrameTier, number> = { point: 0, show: 1, back: 2 };
export function installFrames(ctx: Ctx): void {
  let checked = new WeakMap<Page, string>(),
    missed = new WeakMap<Page, string>();
  const slots = new Set<FrameSlotEl>(),
    queue = new Set<FrameSlotState>();
  let pumping = false;
  addEventListener('focus', () => {
    checked = new WeakMap();
    missed = new WeakMap();
    again((s) => s.state === 'none');
  });
  const markKey = (book: Book, m: MediaBookmark): string =>
    (ctx.marks.thumbKey?.(book, m) as string | undefined) ?? book.id + ':bm:' + m.id;
  const playing = (): boolean => ctx.player.list().some((p) => p.state === 'ready' && !p.el.paused);
  const reading = (): boolean => !!ctx.view.busy();
  const jobs: FrameJob[] = [];
  let draining = false,
    lastEnd = -Infinity,
    poke: (() => void) | null = null;
  const abortError = (): DOMException => new DOMException('', 'AbortError');
  function slot<T>(tier: FrameTier, fn: () => Promise<T>, signal: AbortSignal | null = null): Promise<T | typeof BUSY> {
    return new Promise((ok, no) => {
      if (signal?.aborted) return no(abortError());
      const job: FrameJob = {
        rank: RANK[tier] ?? RANK.show,
        fn,
        ok: ok as (value: unknown) => void,
        no,
        detach: () => signal?.removeEventListener('abort', cancel),
      };
      function cancel(): void {
        const i = jobs.indexOf(job);
        if (i >= 0) jobs.splice(i, 1);
        no(abortError());
        poke?.();
      }
      signal?.addEventListener('abort', cancel, { once: true });
      jobs.push(job);
      poke?.();
      drain();
    });
  }
  const nap = (ms: number): Promise<void> =>
    new Promise<void>((r) => {
      const done = (): void => {
        clearTimeout(timer);
        if (poke === done) poke = null;
        r();
      };
      const timer = setTimeout(done, ms);
      poke = done;
    });
  async function gate(job: FrameJob): Promise<number | typeof BUSY> {
    if (job.rank === RANK.point) return 0;
    await idle(1000, 100);
    if (jobs.some((j) => j.rank < job.rank)) return 1;
    if (job.rank === RANK.back) return playing() || reading() ? BUSY : 0;
    if (reading()) return 300;
    const rest = lastEnd + GAP - performance.now();
    return playing() && rest > 0 ? rest : 0;
  }
  async function drain(): Promise<void> {
    if (draining) return;
    draining = true;
    try {
      while (jobs.length) {
        const job = jobs.reduce((a, b) => (b.rank < a.rank ? b : a));
        const wait = await gate(job);
        if (!jobs.includes(job)) continue;
        if (wait === BUSY) {
          job.detach();
          jobs.splice(jobs.indexOf(job), 1);
          job.ok(BUSY);
          continue;
        }
        if (wait > 0) {
          await nap(wait);
          continue;
        }
        jobs.splice(jobs.indexOf(job), 1);
        try {
          job.ok(await job.fn());
        } catch (e) {
          job.no(e);
        } finally {
          job.detach();
          lastEnd = performance.now();
        }
      }
    } finally {
      draining = false;
    }
  }
  async function quiet(): Promise<void> {
    for (;;) {
      await idle(2000, 100);
      if (!playing() && !reading()) return;
      await new Promise<void>((r) => setTimeout(r, 800));
    }
  }
  function save(book: Book): void {
    if (!ctx.books.has(book.id)) return;
    if (book === ctx.current) ctx.view.hooks.measured?.();
    else void background([book], ['pages']);
  }
  const changed = (key: string): void => ctx.emit('thumbs', [key]);
  const flights = new Map<string, Promise<ProduceResult>>();
  function produce(book: Book, page: Page, opts: ProduceOptions = {}): Promise<ProduceResult> {
    if (opts.signal || opts.queued) return produceOnce(book, page, opts);
    const id = mediaVersion(book, page) + '|' + frameSrc(book, page) + '|' + (opts.tier ?? 'show');
    let p = flights.get(id);
    if (!p) flights.set(id, (p = produceOnce(book, page, opts).finally(() => flights.delete(id))));
    return p;
  }
  const fixed = (rec: ThumbRecord | undefined): boolean => !!rec?.blob;
  const knownBad = (book: Book, page: Page): boolean => !!page.vfail && checked.get(page) === mediaVersion(book, page);

  async function shots(
    book: Book,
    page: Page,
    times: readonly number[] | null,
    size: number,
    needed: () => boolean,
  ): Promise<Array<MadeThumb | null>> {
    const out: Array<MadeThumb | null> = Array(times?.length ?? 1).fill(null);
    const video = ctx.player
      .list()
      .find((p) => p.page === page && p.book === book && p.kind === 'video' && p.state === 'ready')?.el;
    if (video instanceof HTMLVideoElement && video.readyState >= 2 && !video.seeking) {
      const targets = times ?? [video.duration * 0.1];
      const hit = targets.findIndex((t) => Math.abs(video.currentTime - t) < 0.04);
      if (hit >= 0) {
        const th = await frameOf(video, { size }).catch(() => null);
        if (th && (times || !th.dark)) out[hit] = th;
      }
    }
    if (out.every(Boolean) || knownBad(book, page) || !needed()) return out;
    let version = mediaVersion(book, page);
    const valid = (): boolean => needed() && version === mediaVersion(book, page);
    await withMedia(ctx.resolver, { book, page }, { purpose: 'frame', timeout: FRAME_MS }, async (res) => {
      if (!valid()) throw abortError();
      const { stamp } = res;
      observeStamp(page, stamp, ctx);
      version = mediaVersion(book, page);
      checked.set(page, version);
      const markFailed = (): void => {
        if (!valid() || page.vfail === stamp) return;
        page.vfail = stamp;
        save(book);
      };
      if (page.vfail === stamp || page.bad === stamp) {
        markFailed();
        return;
      }
      try {
        if (times) {
          const missing = times.filter((_, i) => !out[i]);
          const results = await grabFrames(res, missing, { size });
          let n = 0;
          for (let i = 0; i < out.length; i++) out[i] ??= results[n++];
        } else out[0] = await posterFrame(res, { size });
      } catch (e) {
        if ((e as Error)?.name === 'EncodingError' && !res.pack) markFailed();
        throw e;
      }
      if (!valid()) throw abortError();
      if (out.some(Boolean) && page.vfail) {
        delete page.vfail;
        save(book);
      }
    });
    return out;
  }
  async function capture(
    book: Book,
    page: Page,
    tier: 'point' | 'show',
    size: number,
    points: () => Promise<readonly number[]>,
  ): Promise<Array<MadeThumb | null>> {
    const version = mediaVersion(book, page);
    const needed = (): boolean => hasMediaPage(ctx.books, book, page) && !ctx.expired(book);
    const result = await slot(tier, async () => {
      const times = await points();
      if (!times.length || !needed() || version !== mediaVersion(book, page)) return [];
      return shots(book, page, times, size, needed);
    });
    return result === BUSY ? [] : result;
  }
  async function produceOnce(
    book: Book,
    page: Page,
    { tier = 'show', signal = null, queued }: ProduceOptions = {},
  ): Promise<ProduceResult> {
    if (signal?.aborted) throw abortError();
    const src = frameSrc(book, page),
      m = firstMark(book, page),
      key = frameKey(book, page);
    const version = mediaVersion(book, page);
    const needed = (): boolean =>
      hasMediaPage(ctx.books, book, page) && frameKey(book, page) === key && frameSrc(book, page) === src;
    const commit = async (shot: Pick<MadeThumb, 'blob' | 'w' | 'h'>): Promise<string | null> => {
      if (fixed(await storage().thumbs.get(key))) return key;
      if (!needed()) return null;
      await storage().thumbs.put(key, { blob: shot.blob, w: shot.w, h: shot.h, src });
      forget(key);
      changed(key);
      return key;
    };
    const fromMark = async (): Promise<ThumbRecord | undefined> =>
      m ? storage().thumbs.get(markKey(book, m)) : undefined;
    if (fixed(await storage().thumbs.get(key))) return key;
    const bm = await fromMark();
    if (signal?.aborted) throw abortError();
    if (bm?.blob) return commit(bm);
    const skip = (): boolean => knownBad(book, page) || missed.get(page) === mediaVersion(book, page) + '|' + src;
    if (skip()) return null;
    return slot<ProduceResult>(
      tier,
      async () => {
        if (fixed(await storage().thumbs.get(key))) return key;
        const hit = await fromMark();
        if (hit?.blob) return commit(hit);
        if (!needed() || version !== mediaVersion(book, page) || skip() || ctx.expired(book)) return null;
        if (queued && !queued()) return null;
        if (tier === 'back' && (reading() || playing())) return BUSY;
        const time = m?.t ?? page.a;
        let shot: MadeThumb | null;
        try {
          [shot] = await shots(book, page, time == null ? null : [time], 320, needed);
        } catch (e) {
          if ((e as Error)?.name !== 'AbortError' && needed()) missed.set(page, mediaVersion(book, page) + '|' + src);
          return null;
        }
        if (!shot && needed()) missed.set(page, mediaVersion(book, page) + '|' + src);
        return shot ? commit(shot) : null;
      },
      signal,
    );
  }
  async function cached(book: Book, page: Page): Promise<ThumbView | null> {
    const m = firstMark(book, page);
    return (await getThumb(frameKey(book, page))) || (m && (await getThumb(markKey(book, m)))) || null;
  }
  async function get(
    book: Book,
    page: Page,
    { tier = 'show' }: { tier?: FrameTier } = {},
  ): Promise<FrameBlob | null | typeof BUSY> {
    const key = await produce(book, page, { tier });
    if (key === BUSY) return BUSY;
    if (!key) return null;
    const rec = await storage().thumbs.get(key);
    return rec?.blob ? { blob: rec.blob, w: rec.w, h: rec.h, src: rec.src ?? frameSrc(book, page) } : null;
  }
  async function want(
    book: Book,
    page: Page,
    signal: AbortSignal | null = null,
    tier: FrameTier = 'point',
  ): Promise<ThumbView | null> {
    const version = mediaVersion(book, page),
      key = await produce(book, page, { tier, signal });
    if (!key && !signal?.aborted && version !== mediaVersion(book, page)) return want(book, page, signal, tier);
    return key && key !== BUSY ? getThumb(key) : null;
  }
  const touches = (book: Book, page: Page, keys: readonly string[]): boolean => keys.includes(frameKey(book, page));
  async function pump(): Promise<void> {
    if (pumping) return;
    pumping = true;
    try {
      for (;;) {
        for (const s of queue) if (!s.slot.isConnected || s.slot._vf !== s) queue.delete(s);
        const s = [...queue].find((s) => s.visible);
        if (!s) break;
        queue.delete(s);
        const queued = (): boolean => s.visible && s.slot.isConnected && s.slot._vf === s;
        const version = mediaVersion(s.book, s.page);
        const key = await produce(s.book, s.page, { tier: 'show', queued }).catch(() => null);
        if (!queued()) continue;
        if (!key && version !== mediaVersion(s.book, s.page)) {
          queue.add(s);
          continue;
        }
        const th = key && key !== BUSY ? await getThumb(key).catch(() => null) : null;
        if (s.slot._vf !== s) continue;
        void put(s, th);
        s.state = th ? 'shown' : 'none';
      }
    } finally {
      pumping = false;
    }
  }
  async function put(s: FrameSlotState, th: ThumbView | null): Promise<void> {
    const shown = await loadPic(s.slot, th?.url);
    if ((shown || !th) && s.slot._vf === s) s.ready?.(th);
  }
  function show(
    slot: FrameSlotEl,
    book: Book,
    page: Page,
    visible: boolean,
    ready?: (pic: ThumbView | null) => void,
  ): void {
    const src = frameKey(book, page);
    let s = slot._vf;
    if (s && s.book === book && s.page === page && s.src === src && (s.state !== 'shown' || picUrl(slot))) {
      s.visible = visible;
      s.ready = ready;
      if (visible && s.state === 'wait') {
        queue.add(s);
        pump();
      }
      return;
    }
    const old = slot._vf;
    s = slot._vf = { slot, book, page, src, visible, ready, state: 'load' };
    slots.add(slot);
    if (!old || old.book !== book || old.page !== page) setPic(slot, null);
    (async () => {
      const m = firstMark(book, page),
        key = src,
        rec = await storage().thumbs.get(key);
      let th: ThumbView | null = null;
      if (rec?.blob) th = await getThumb(key);
      if (!th && m) th = await getThumb(markKey(book, m));
      if (slot._vf !== s) return;
      if (th || knownBad(book, page)) void put(s, th);
      if (fixed(rec) || (!th && knownBad(book, page))) {
        s.state = th ? 'shown' : 'none';
        return;
      }
      s.state = 'wait';
      if (s.visible) {
        queue.add(s);
        pump();
      }
    })().catch((e) => console.warn(e));
  }
  function again(test: (s: FrameSlotState) => boolean): void {
    for (const slot of [...slots]) {
      if (!slot.isConnected) {
        slots.delete(slot);
        continue;
      }
      const s = slot._vf;
      if (s && test(s)) {
        slot._vf = { ...s, src: null };
        show(slot, s.book, s.page, s.visible, s.ready);
      }
    }
  }
  ctx.on('thumbs', (keys) => again((s) => touches(s.book, s.page, keys)));
  ctx.frames = { show, want, get, capture, cached, quiet, touches, BUSY };
}
