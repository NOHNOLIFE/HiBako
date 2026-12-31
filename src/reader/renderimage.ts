import { sample } from '../ui/sample.ts';
import { copyScale, copyTooBig } from '../core/copyfile.ts';
import { MAX_RATIO, ratioCrop, thumbScale } from '../core/imagecrop.ts';
import type { ImageResult, ImageTask } from '../types/imagejob.ts';

export async function renderImage(
  source: Parameters<OffscreenCanvasRenderingContext2D['drawImage']>[0],
  w: number,
  h: number,
  task: ImageTask,
): Promise<ImageResult> {
  if (!(w > 0 && h > 0)) return { ok: false, reason: 'decode' };
  if (task.kind === 'copy' && copyTooBig(0, w, h)) return { ok: false, reason: 'large' };
  const crop = task.kind === 'thumb' ? (task.crop ?? ratioCrop(w, h, 0, 0, task.whole ? MAX_RATIO : undefined)) : null,
    { x, y, w: sw, h: sh } = crop ?? { x: 0, y: 0, w, h };
  const scale = task.kind === 'thumb' ? thumbScale(sw, sh, task.size) : 1;
  const sized = (width: number, height: number, k: number) => ({
      w: Math.max(1, Math.round(width * k)),
      h: Math.max(1, Math.round(height * k)),
    }),
    { w: tw, h: th } = task.kind === 'copy' ? copyScale(w, h) : sized(sw, sh, scale);
  const draw = (x: number, y: number, sw: number, sh: number, w: number, h: number): OffscreenCanvas => {
    const canvas = new OffscreenCanvas(w, h),
      g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, x, y, sw, sh, 0, 0, w, h);
    return canvas;
  };
  try {
    const canvas = draw(x, y, sw, sh, tw, th),
      dots = task.kind === 'thumb' ? sample(canvas) : undefined;
    let full: OffscreenCanvas | null = null;
    if (crop && task.kind === 'thumb' && task.whole) {
      const to = sized(w, h, Math.min(scale, task.whole / Math.max(w, h)));
      full = draw(0, 0, w, h, to.w, to.h);
    }
    const type = { type: 'image/webp', quality: (task.kind === 'thumb' && task.quality) || 0.8 };
    const [blob, whole] = await Promise.all([
      canvas.convertToBlob(task.kind === 'copy' ? { type: 'image/png' } : type),
      full?.convertToBlob(type) ?? null,
    ]);
    if (!blob || (task.kind === 'copy' && blob.type !== 'image/png')) return { ok: false, reason: 'encode' };
    return { ok: true, blob, whole, dots, w, h, tw, th };
  } catch {
    return { ok: false, reason: 'encode' };
  }
}
