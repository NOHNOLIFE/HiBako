import { pageThumb, hasPageThumb, pageStale, pageChecked, keepPageThumb, dropPage, wholeUrl } from './thumbs.ts';
import type { PageThumbEntry, ReadyPageThumbEntry } from './thumbs.ts';
import { convertImage, shrinkOff, offMain, vector } from './shrink.ts';
import { renderImage } from './renderimage.ts';
import { limits } from './limits.ts';
import { isLong } from '../core/imagecrop.ts';
import { dragging } from '../ui/dragscroll.ts';
import { setPic } from '../ui/pic.ts';
import { withTimeout, idle } from '../core/async.ts';
import { stampOf } from '../core/resource.ts';
import type { FileStat, ImageResource, ImageUrlResource, ImageVariant } from '../types/provider.ts';

export type ImageSlot = Element & { _dispose?: (() => void) | null };

export type ImageOpen = (variant: ImageVariant) => Promise<ImageResource>;
interface ImageJob {
  slot: ImageSlot;
  open: ImageOpen;
  priority: number;
  small: boolean | 'whole';
  ready: ((w: number, h: number) => void) | null | undefined;
  fail: ((e: unknown) => void) | null | undefined;
  key: string;
  stat: (() => Promise<FileStat>) | undefined;
  started?: boolean;
  held?: boolean;
  dead?: boolean;
  url?: string | null;
  revoke?: (() => void) | null;
}
interface LaterJob {
  key: string;
  data: Blob;
  stamp: string;
}

const jobs = new Map<ImageSlot, ImageJob>();
const SHARE_MAX = 48 * 1024 * 1024;
let running = 0;

export const FAST = 1.5,
  SETTLE = 150;
let fastUntil = 0,
  wake = 0;
const fast = (): boolean => performance.now() < fastUntil;
const seen = new WeakMap<Element, { top: number; t: number }>(),
  boxes = new WeakSet<Element>();
function hasSmall(el: Element): boolean {
  if (boxes.has(el)) return true;
  for (const j of jobs.values())
    if (j.small && el.contains(j.slot)) {
      boxes.add(el);
      return true;
    }
  return false;
}
document.addEventListener(
  'scroll',
  (e) => {
    const el = e.target;
    if (!(el instanceof Element) || !hasSmall(el)) return;
    const now = performance.now(),
      top = el.scrollTop,
      p = seen.get(el);
    seen.set(el, { top, t: now });
    if (!p || now - p.t > 100 || Math.abs(top - p.top) <= FAST * (now - p.t)) return;
    fastUntil = now + SETTLE;
    clearTimeout(wake);
    wake = setTimeout(pump, SETTLE + 10);
  },
  { capture: true, passive: true },
);
const waiting: Array<[ImageJob, number, number]> = [];
let waitTimer = 0;
function report(j: ImageJob, w: number, h: number): void {
  if (!j.ready || j.dead) return;
  if (!dragging() && !fast()) return j.ready(w, h);
  waiting.push([j, w, h]);
  waitTimer ||= setInterval(() => {
    if (dragging() || fast()) return;
    clearInterval(waitTimer);
    waitTimer = 0;
    for (const [j, w, h] of waiting.splice(0)) if (!j.dead) j.ready?.(w, h);
  }, 100);
}
export async function settled(): Promise<void> {
  while (dragging() || fast()) await new Promise((ok) => setTimeout(ok, 100));
}
const smallTask = { kind: 'thumb', size: 256, whole: 4096 } as const;
const place = (slot: ImageSlot, node: HTMLImageElement, w: number, h: number): void => {
  setPic(slot, node, w, h);
  slot.toggleAttribute('data-long', isLong(w, h));
};
const LATER_MAX = 24,
  later: LaterJob[] = [];
let making = false;
function thumbLater(key: string, data: Blob, stamp: string): void {
  later.push({ key, data, stamp });
  if (later.length > LATER_MAX) later.shift();
  if (!making) makeLater();
}
async function makeLater(): Promise<void> {
  making = true;
  for (let job: LaterJob | undefined; (job = later.shift());) {
    try {
      if (hasPageThumb(job.key)) continue;
      const out = await shrinkOff(job.data, smallTask);
      if (out.ok) keepPageThumb(job.key, out.blob, out.w, out.h, job.stamp, out);
    } catch {}
  }
  making = false;
}
function free(j: ImageJob): void {
  if (j.held) {
    j.held = false;
    running--;
    queueMicrotask(pump);
  }
}
const within = <T>(p: PromiseLike<T>): Promise<Awaited<T>> => withTimeout(p, limits.read);
export function release(slot: ImageSlot): void {
  if (slot._dispose) {
    const fn = slot._dispose;
    slot._dispose = null;
    fn();
  }
  const job = jobs.get(slot);
  if (job) {
    job.dead = true;
    free(job);
    if (job.url) URL.revokeObjectURL(job.url);
    job.revoke?.();
    jobs.delete(slot);
  }
  setPic(slot, null);
  slot.replaceChildren();
}
export function imageJob(
  slot: ImageSlot,
  open: ImageOpen,
  priority: number,
  small: boolean | 'whole',
  ready: ((w: number, h: number) => void) | null | undefined,
  fail: ((e: unknown) => void) | null | undefined,
  key: string,
  stat?: () => Promise<FileStat>,
): void {
  const job = jobs.get(slot);
  if (job) {
    job.priority = priority;
    return;
  }
  const j: ImageJob = { slot, open, priority, small, ready, fail, key, stat };
  jobs.set(slot, j);
  const hit = small && pageThumb(key);
  if (hit) {
    j.started = true;
    show(j, hit);
    return;
  }
  queueMicrotask(pump);
}
function show(j: ImageJob, e: ReadyPageThumbEntry): void {
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  img.src = j.small === 'whole' ? wholeUrl(e) : e.url;
  place(j.slot, img, e.w, e.h);
  queueMicrotask(() => report(j, e.w, e.h));
  if (j.stat && pageStale(e)) verify(j, e);
}
const checks: Array<[ImageJob, PageThumbEntry]> = [];
let checking = 0;
function verify(j: ImageJob, e: PageThumbEntry): void {
  if (e.checking) return;
  e.checking = true;
  checks.push([j, e]);
  drain();
}
function drain(): void {
  while (checking < 2 && checks.length) {
    const [j, e] = checks.shift()!;
    if (j.dead) {
      e.checking = false;
      continue;
    }
    checking++;
    within(j.stat!())
      .then((s) => {
        if (stampOf(s) === e.stamp) pageChecked(e);
        else {
          dropPage(j.key);
          if (!j.dead) {
            j.started = false;
            pump();
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        e.checking = false;
        checking--;
        drain();
      });
  }
}
function pump(): void {
  const hold = fast();
  while (running < 2) {
    let best: ImageJob | undefined;
    for (const j of jobs.values())
      if (!j.started && !(hold && j.small) && (!best || j.priority < best.priority)) best = j;
    if (!best) break;
    best.started = best.held = true;
    running++;
    const next = best;
    load(next).finally(() => free(next));
  }
}
async function load(j: ImageJob): Promise<void> {
  try {
    await within(read(j));
  } catch (e) {
    if (!j.dead) {
      j.dead = true;
      if (j.url) {
        URL.revokeObjectURL(j.url);
        j.url = null;
      }
      j.revoke?.();
      j.revoke = null;
      j.fail?.(e);
    }
  }
}
async function readUrl(j: ImageJob, res: ImageUrlResource): Promise<void> {
  j.revoke = res.revoke ? () => res.revoke!() : null;
  const img = new Image();
  img.alt = res.name;
  img.draggable = false;
  img.src = res.url;
  await img.decode();
  if (j.dead) return;
  const w = res.w ?? img.naturalWidth,
    h = res.h ?? img.naturalHeight;
  if (!j.small) {
    j.slot.replaceChildren(img);
    return j.ready?.(w, h);
  }
  place(j.slot, img, w, h);
  report(j, w, h);
}
async function read(j: ImageJob): Promise<void> {
  if (j.small) {
    const hit = pageThumb(j.key);
    if (hit) {
      show(j, hit);
      return;
    }
  }
  const res = await j.open(j.small ? 'thumb' : 'full');
  if (j.dead) {
    if (res.kind === 'url') res.revoke?.();
    return;
  }
  if (res.kind === 'url') return readUrl(j, res);
  const { blob: file, stamp } = res;
  if (j.small) {
    const out = await convertImage(file, smallTask, res);
    if (!out.ok) throw new DOMException(out.reason, out.reason === 'timeout' ? 'TimeoutError' : 'EncodingError');
    if (j.dead) return;
    keepPageThumb(j.key, out.blob, out.w, out.h, stamp, out);
    return show(j, pageThumb(j.key)!);
  }
  const img = new Image();
  img.alt = res.name;
  img.draggable = false;
  const svg = vector(file, res);
  let data: Blob | null = null;
  if (!hasPageThumb(j.key) && offMain() && !svg && file.size <= SHARE_MAX) {
    data = new Blob([await file.arrayBuffer()], { type: file.type });
    if (j.dead) return;
  }
  j.url = URL.createObjectURL(data ?? file);
  img.src = j.url;
  await img.decode();
  if (j.dead) return;
  const w = img.naturalWidth,
    h = img.naturalHeight;
  j.slot.replaceChildren(img);
  if (!hasPageThumb(j.key)) {
    const key = j.key;
    if (data) thumbLater(key, data, stamp);
    else if (svg)
      void idle(1500).then(async () => {
        if (j.dead || hasPageThumb(key)) return;
        const out = await renderImage(img, w, h, smallTask);
        if (out.ok && !j.dead) keepPageThumb(key, out.blob, w, h, stamp, out);
      });
  }
  j.ready?.(w, h);
}
export function reading(): boolean {
  for (const j of jobs.values()) if (!j.small && !j.dead && (!j.started || j.held)) return true;
  return false;
}
