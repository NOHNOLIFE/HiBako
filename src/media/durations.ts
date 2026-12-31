import type { Book, Page, Seconds } from '../types/model.ts';
import { background, onBookFlush } from '../core/books.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaFileRef } from './types.ts';
import { withMedia } from '../core/medialease.ts';
import { hasMediaPage, mediaVersion, observeStamp } from '../core/mediasource.ts';
import { openMedia } from '../ui/openmedia.ts';
import { pageKind } from '../core/model.ts';
import { limits } from '../reader/limits.ts';

export interface DurationsOptions {
  changed?: () => void;
  playable?: (page: Page) => boolean;
}
export interface DurationsApi {
  known(page: Page | null | undefined): Seconds | null;
  wants(e: MediaFileRef): boolean;
  need(list: readonly MediaFileRef[], center?: number): void;
  stop(): void;
  busy(): boolean;
}

const META = 15000,
  GAP = 40,
  SAVE_AFTER = 1500;

const ms = (d: Seconds): Seconds => Math.round(d * 1000) / 1000;
const knownLength = (page: Page | null | undefined): Seconds | null =>
  typeof page?.d === 'number' && Number.isFinite(page.d) && page.d > 0 ? page.d : null;

const dirty = new Set<Book>();
let saveTimer = 0,
  unregister: (() => void) | undefined;
function flushMeasurements(): void {
  clearTimeout(saveTimer);
  unregister?.();
  unregister = undefined;
  if (dirty.size) void background([...dirty], ['pages']);
  dirty.clear();
}
export function saveMeasurements(ctx: Ctx, book: Book): void {
  if (book === ctx.current) return ctx.view.hooks.measured();
  if (ctx.books.get(book.id) !== book) return;
  dirty.add(book);
  unregister ??= onBookFlush(flushMeasurements);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushMeasurements, SAVE_AFTER);
}
export function noteDuration(ctx: Ctx, book: Book, page: Page, d: Seconds): boolean {
  if (knownLength(page) != null || !(Number.isFinite(d) && d > 0)) return false;
  page.d = ms(d);
  saveMeasurements(ctx, book);
  return true;
}

export function durations(
  ctx: Ctx,
  { changed = () => {}, playable = (page: Page) => !page.bad }: DurationsOptions = {},
): DurationsApi {
  const failed = new WeakMap<Page, string>();
  let queue: MediaFileRef[] = [],
    running = false;
  let active: (MediaFileRef & { ctl: AbortController; version: string }) | null = null;
  const wanted = ({ book, page }: MediaFileRef): boolean =>
    knownLength(page) == null && playable(page) && (!failed.has(page) || failed.get(page) !== mediaVersion(book, page));

  async function read({ book, page }: MediaFileRef): Promise<void> {
    const ctl = new AbortController(),
      { signal } = ctl;
    const job = (active = { book, page, ctl, version: mediaVersion(book, page) });
    const valid = (): boolean =>
      !signal.aborted &&
      hasMediaPage(ctx.books, book, page) &&
      playable(page) &&
      job.version === mediaVersion(book, page) &&
      knownLength(page) == null;
    try {
      if (!valid()) return;
      const d = await withMedia(
        ctx.resolver,
        job,
        { purpose: 'duration', timeout: limits.read, signal },
        async (res) => {
          if (!valid()) return null;
          observeStamp(page, res.stamp, ctx);
          job.version = mediaVersion(book, page);
          const h = await openMedia(res.url(), pageKind(page), { ms: META, signal });
          h.close();
          return h.duration;
        },
      );
      if (!valid()) return;
      if (d == null) failed.set(page, job.version);
      else noteDuration(ctx, book, page, d);
    } catch (e) {
      if (valid() && (e as Error)?.name !== 'AbortError') failed.set(page, job.version);
    } finally {
      active = null;
      if (!signal.aborted && job.version !== mediaVersion(book, page) && wanted(job)) queue.push({ book, page });
    }
  }
  async function pump(): Promise<void> {
    if (running) return;
    running = true;
    try {
      while (queue.length) {
        const e = queue.shift();
        if (!e || !wanted(e)) continue;
        await read(e);
        changed();
        if (queue.length) await new Promise((r) => setTimeout(r, GAP));
      }
    } finally {
      running = false;
      changed();
    }
  }
  return {
    known: knownLength,
    wants: wanted,
    need(list, center = 0) {
      const order = list
        .map((e, k) => ({ e, k }))
        .filter((x) => wanted(x.e))
        .sort((x, y) => Math.abs(x.k - center) - Math.abs(y.k - center) || y.k - x.k);
      queue = order.map((x) => x.e);
      const job = active;
      if (job) {
        const i = queue.findIndex((e) => e.page === job.page && e.book === job.book);
        if (i < 0 || job.version !== mediaVersion(job.book, job.page)) job.ctl.abort();
        else if (!job.ctl.signal.aborted) queue.splice(i, 1);
      }
      if (queue.length) pump();
    },
    stop() {
      queue = [];
      active?.ctl.abort();
    },
    busy: () => running || queue.length > 0,
  };
}
