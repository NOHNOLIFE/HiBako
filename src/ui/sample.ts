export type Swatch = Uint8Array;
type Source = Parameters<OffscreenCanvasRenderingContext2D['drawImage']>[0];
export const [W, H] = [40, 30],
  SWATCH_BYTES = W * H * 3;
let board: OffscreenCanvasRenderingContext2D | undefined;
export function sample(src: Source): Swatch {
  const g = (board ??= new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!);
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#101319';
  g.fillRect(0, 0, W, H);
  g.drawImage(src, 0, 0, W, H);
  const { data } = g.getImageData(0, 0, W, H);
  return new Uint8Array(SWATCH_BYTES).map((_, i) => data[i + Math.floor(i / 3)]);
}
