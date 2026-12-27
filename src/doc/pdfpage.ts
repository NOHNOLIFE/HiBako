import type { PDFPageProxy } from 'pdfjs-dist';
import { groupedImageCoords, imageQuads, keepPictures } from '../core/pdfinvert.ts';
import type { ImageOps, Quad } from '../core/pdfinvert.ts';

export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = canvas.height = 0;
  canvas.remove();
}

function context(canvas: HTMLCanvasElement, options?: CanvasRenderingContext2DSettings): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', options);
  if (!ctx) throw new DOMException('', 'InvalidStateError');
  return ctx;
}

const SOFTEN: readonly [GlobalCompositeOperation, string][] = [
  ['difference', '#fff'],
  ['multiply', '#bebab0'],
  ['lighter', '#17181c'],
];

function fill(ctx: CanvasRenderingContext2D, mode: GlobalCompositeOperation, color: string): void {
  ctx.globalCompositeOperation = mode;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

function invertPage(canvas: HTMLCanvasElement, keep: readonly Quad[]): void {
  const { width, height } = canvas,
    ctx = context(canvas);
  let original: HTMLCanvasElement | null = null;
  if (keep.length) {
    original = document.createElement('canvas');
    original.width = width;
    original.height = height;
    context(original).drawImage(canvas, 0, 0);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = 'hue-rotate(180deg)';
  ctx.drawImage(canvas, 0, 0);
  ctx.filter = 'none';
  for (const [mode, color] of SOFTEN) fill(ctx, mode, color);
  if (original) {
    ctx.beginPath();
    for (const q of keep) {
      for (let i = 0; i < 8; i += 2) {
        const x = Math.round(q[i] * width),
          y = Math.round(q[i + 1] * height);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
    }
    ctx.clip();
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(original, 0, 0);
    releaseCanvas(original);
  }
  ctx.restore();
}

type Intent = 'display' | 'print';

async function paint(
  page: PDFPageProxy,
  scale: number,
  intent: Intent,
  recordImages: boolean,
  signal?: AbortSignal,
): Promise<HTMLCanvasElement> {
  signal?.throwIfAborted();
  const viewport = page.getViewport({ scale }),
    canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const task = page.render({ canvas, viewport, intent, recordImages }),
    cancel = () => task.cancel();
  signal?.addEventListener('abort', cancel);
  try {
    await task.promise;
    signal?.throwIfAborted();
    return canvas;
  } catch (e) {
    releaseCanvas(canvas);
    signal?.throwIfAborted();
    throw e;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

const GRID = 200;
const keeps = new WeakMap<PDFPageProxy, Quad[]>();

async function pickKeeps(page: PDFPageProxy, ops: ImageOps): Promise<Quad[]> {
  let coords = (page.imageCoordinates as ArrayLike<number> | null) ?? [];
  if (!coords.length) return [];
  const v = page.getViewport({ scale: 1 }),
    m = v.transform.map((n: number, i: number) => n / (i % 2 ? v.height : v.width));
  coords = groupedImageCoords(await page.getOperatorList(), ops, m) ?? coords;
  const quads = imageQuads(coords);
  return keepPictures(GRID, Math.min(GRID * 4, Math.max(1, Math.round((GRID * v.height) / v.width))), quads);
}

export interface DrawOptions {
  invert?: ImageOps;
  signal?: AbortSignal;
  intent?: Intent;
}

export async function drawPage(
  page: PDFPageProxy,
  scale: number,
  options: DrawOptions = {},
): Promise<HTMLCanvasElement> {
  const { invert, signal, intent = 'display' } = options,
    known = invert ? keeps.get(page) : undefined,
    canvas = await paint(page, scale, intent, !!invert && !known, signal);
  if (!invert) return canvas;
  try {
    let keep = known;
    if (!keep)
      try {
        keep = await pickKeeps(page, invert);
        keeps.set(page, keep);
      } catch (e) {
        signal?.throwIfAborted();
        console.warn(e);
        keep = [];
      }
    signal?.throwIfAborted();
    invertPage(canvas, keep);
    return canvas;
  } catch (e) {
    releaseCanvas(canvas);
    signal?.throwIfAborted();
    throw e;
  }
}
