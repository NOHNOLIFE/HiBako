import type { ImageReply, ImageRequest, ImageResult, ImageTask } from '../types/imagejob.ts';
import type { ImageResource } from '../types/provider.ts';
import { renderImage } from './renderimage.ts';

const OFF_MS = 30000,
  ACTIVE = 3,
  WAITING = 24;
let worker: Worker | false | null = null,
  asked = 0;
type Finish = (out: ImageResult) => void;
const active = new Map<number, Finish | null>();
const queue = new Map<number, { request: ImageRequest; finish: Finish }>();
const unavailable = { ok: false, reason: 'unavailable' } as const;

export const offMain = (): boolean => worker !== false && typeof Worker !== 'undefined';
function start(): Worker | false {
  if (worker !== null) return worker;
  try {
    const w = new Worker(new URL('./thumbworker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data: { id, result } }: MessageEvent<ImageReply>) => {
      const finish = active.get(id);
      active.delete(id);
      finish?.(result);
      drain();
    };
    w.onerror = w.onmessageerror = () => {
      if (worker !== w) return;
      worker = false;
      w.terminate();
      for (const finish of active.values()) finish?.(unavailable);
      for (const { finish } of queue.values()) finish(unavailable);
      active.clear();
      queue.clear();
    };
    return (worker = w);
  } catch {
    return (worker = false);
  }
}
function drain(): void {
  if (!worker) return;
  for (const [id, { request, finish }] of queue) {
    if (active.size >= ACTIVE) break;
    queue.delete(id);
    active.set(id, finish);
    try {
      worker.postMessage(request);
    } catch {
      active.delete(id);
      finish(unavailable);
    }
  }
}
export function shrinkOff(file: Blob, task: ImageTask): Promise<ImageResult> {
  if (!start()) return Promise.resolve(unavailable);
  if (queue.size >= WAITING) return Promise.resolve({ ok: false, reason: 'busy' });
  return new Promise((resolve) => {
    const id = ++asked;
    const timer = setTimeout(() => {
      if (!queue.delete(id)) active.set(id, null);
      resolve({ ok: false, reason: 'timeout' });
      if (worker && active.size === ACTIVE && [...active.values()].every((f) => !f)) {
        worker.terminate();
        worker = null;
        active.clear();
        if (queue.size) {
          if (start()) drain();
          else {
            for (const job of queue.values()) job.finish(unavailable);
            queue.clear();
          }
        }
      }
    }, OFF_MS);
    queue.set(id, {
      request: { id, file, task },
      finish(result) {
        clearTimeout(timer);
        resolve(result);
      },
    });
    drain();
  });
}

export function vector(blob: Blob, info?: Pick<ImageResource, 'name' | 'mime'>): boolean {
  const name = info?.name ?? ('name' in blob ? String(blob.name) : '');
  return /\.svg$/i.test(name) || [blob.type, info?.mime].some((t) => /^image\/svg\+xml(?:;|$)/i.test(t ?? ''));
}
export async function imageBlob(src: Blob | ImageResource): Promise<Blob> {
  if (src instanceof Blob) return src;
  if (src.kind === 'blob') return src.blob;
  try {
    const response = await fetch(src.url);
    if (!response.ok) throw new DOMException('', 'NotReadableError');
    return await response.blob();
  } finally {
    src.revoke?.();
  }
}
export async function convertImage(file: Blob, task: ImageTask, info?: ImageResource): Promise<ImageResult> {
  if (!vector(file, info)) return shrinkOff(file, task);
  const svg = file.type === 'image/svg+xml' ? file : file.slice(0, file.size, 'image/svg+xml');
  const url = URL.createObjectURL(svg);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return await renderImage(img, img.naturalWidth || 1024, img.naturalHeight || 1024, task);
  } catch {
    return { ok: false, reason: 'decode' };
  } finally {
    URL.revokeObjectURL(url);
  }
}
