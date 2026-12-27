import type { CropRect } from '../types/imagejob.ts';

export function scaleDown(
  source: HTMLVideoElement | HTMLCanvasElement,
  { x, y, w: sw, h: sh }: CropRect,
  w: number,
  h: number,
): OffscreenCanvas {
  let from: CanvasImageSource = source,
    to: OffscreenCanvas;
  do {
    to = new OffscreenCanvas(Math.max(w, Math.ceil(sw / 2)), Math.max(h, Math.ceil(sh / 2)));
    to.getContext('2d')!.drawImage(from, x, y, sw, sh, 0, 0, to.width, to.height);
    from = to;
    x = y = 0;
    sw = to.width;
    sh = to.height;
  } while (sw > w || sh > h);
  return to;
}
