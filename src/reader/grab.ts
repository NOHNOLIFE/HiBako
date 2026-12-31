import { MAX_RATIO, ratioCrop, thumbScale } from '../core/imagecrop.ts';
import { until, openMedia } from '../ui/openmedia.ts';
import { scaleDown } from '../ui/scaledown.ts';
import type { BorrowedMedia } from '../core/medialease.ts';
export const FRAME_MS = 20000;
const DARK = 16;
export interface FrameShot {
  blob: Blob;
  w: number;
  h: number;
  iw: number;
  ih: number;
  dark: boolean;
}
export interface TimedFrameShot extends FrameShot {
  at: number;
}
export interface FrameOptions {
  size?: number;
}
interface OpenedVideo {
  el: HTMLVideoElement;
  duration: number | null;
  close(): void;
}
async function openVideo(file: BorrowedMedia): Promise<OpenedVideo> {
  const v = (await openMedia(file.url(), 'video', { preload: 'auto', ms: FRAME_MS })) as OpenedVideo;
  if (v.el.videoWidth && v.el.videoHeight) return v;
  v.close();
  throw new DOMException('', 'EncodingError');
}
export async function frameOf(el: HTMLVideoElement, { size = 320 }: FrameOptions = {}): Promise<FrameShot> {
  const iw = el.videoWidth,
    ih = el.videoHeight;
  if (!iw || !ih || el.readyState < 2) throw new DOMException('No frame', 'InvalidStateError');
  const crop = ratioCrop(iw, ih, 0.5, 0.5, MAX_RATIO) ?? { x: 0, y: 0, w: iw, h: ih },
    scale = thumbScale(crop.w, crop.h, size),
    w = Math.max(1, Math.round(crop.w * scale)),
    h = Math.max(1, Math.round(crop.h * scale));
  const canvas = scaleDown(el, crop, w, h),
    probe = new OffscreenCanvas(16, 16),
    g = probe.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(canvas, 0, 0, 16, 16);
  const px = g.getImageData(0, 0, 16, 16).data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
  return {
    blob: await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 }),
    w,
    h,
    iw,
    ih,
    dark: sum / (px.length / 4) < DARK,
  };
}
async function grab(v: OpenedVideo, seconds: number, size: number): Promise<TimedFrameShot> {
  const { el, duration: d } = v,
    s = Math.max(0, Math.min(Number.isFinite(seconds) ? seconds : 0, d ? Math.max(0, d - 0.05) : Infinity));
  await until(el, 'seeked', FRAME_MS, undefined, () => (el.currentTime = s));
  if (el.readyState < 2) await until(el, 'canplay', FRAME_MS, undefined);
  return { ...(await frameOf(el, { size })), at: s };
}
export async function grabFrames(
  file: BorrowedMedia,
  list: readonly number[],
  { size = 320 }: FrameOptions = {},
): Promise<Array<TimedFrameShot | null>> {
  const v = await openVideo(file);
  try {
    const out: Array<TimedFrameShot | null> = [];
    for (const s of list) {
      if (!Number.isFinite(s)) {
        out.push(null);
        continue;
      }
      try {
        out.push(await grab(v, s, size));
      } catch (e) {
        if ((e as { name?: unknown } | null)?.name === 'TimeoutError') throw e;
        out.push(null);
      }
    }
    return out;
  } finally {
    v.close();
  }
}
const POSTER = [0.1, 0.3, 0.5];
export async function posterFrame(file: BorrowedMedia, { size = 320 }: FrameOptions = {}): Promise<TimedFrameShot> {
  const v = await openVideo(file);
  try {
    let first: TimedFrameShot | null = null;
    for (const f of v.duration ? POSTER : [0]) {
      const shot = await grab(v, (v.duration ?? 0) * f, size);
      if (!shot.dark) return shot;
      first ??= shot;
    }
    return first!;
  } finally {
    v.close();
  }
}
