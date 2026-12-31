import { shownRatio } from '../core/imagecrop.ts';
import { H, W } from './sample.ts';
import type { Swatch } from './sample.ts';

export { H, SWATCH_BYTES, W, sample } from './sample.ts';
export type { Swatch } from './sample.ts';

type Rgb = ArrayLike<number>;
const FILL = { ar: 0.75, cells: [9, 12], size: [24, 32], vivid: 1.1 } as const,
  SHADE = { light: 19, peak: 48 };

export const light = (c: Rgb): number => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
export function chroma(rgb: Rgb): [a: number, b: number] {
  const [r, g, b] = Array.from(rgb, (v) => (v / 255) ** 2.2),
    l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b),
    m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b),
    s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}

const known = new Map<string, Swatch | Blob | Promise<Swatch | null>>();
export const lend = (url: string, from: Swatch | Blob): unknown => known.set(url, from);
export function revoke(url: string): void {
  known.delete(url);
  URL.revokeObjectURL(url);
}
let worker: Worker | null = null,
  asked = 0;
const jobs = new Map<number, (dots: Swatch | null) => void>();
async function decode(from: Blob | string): Promise<Swatch | null> {
  const blob = from instanceof Blob ? from : await (await fetch(from)).blob();
  if (!worker) {
    worker = new Worker(new URL('./swatchworker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: [id, dots] }: MessageEvent<[number, Swatch | null]>) => {
      jobs.get(id)?.(dots);
      jobs.delete(id);
    };
    worker.onerror = () => {
      worker = null;
      for (const done of jobs.values()) done(null);
      jobs.clear();
    };
  }
  return new Promise((done) => {
    jobs.set(++asked, done);
    worker!.postMessage([asked, blob]);
  });
}
export function swatch(url: string): Swatch | Promise<Swatch | null> {
  const has = known.get(url);
  if (has && !(has instanceof Blob)) return has;
  const job: Promise<Swatch | null> = decode(has ?? url)
    .catch(() => null)
    .then((dots) => {
      if (dots && known.get(url) === job) known.set(url, dots);
      return dots;
    });
  known.set(url, job);
  return job;
}

export function shrink(dots: Swatch, n: number, m: number, fx = 1, fy = 1): Float32Array {
  const out = new Float32Array(n * m * 3),
    cut = (i: number, count: number, part: number, size: number): number =>
      Math.round(size * ((1 - part) / 2 + (part * i) / count));
  for (let r = 0, o = 0; r < m; r++)
    for (let q = 0; q < n; q++, o += 3) {
      const [x0, x1, y0, y1] = [cut(q, n, fx, W), cut(q + 1, n, fx, W), cut(r, m, fy, H), cut(r + 1, m, fy, H)],
        all = (x1 - x0) * (y1 - y0);
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) out[o + c] += dots[(y * W + x) * 3 + c] / all;
    }
  return out;
}
const splines = new Map<string, { at: number[]; w: number[] }[]>();
function spline(n: number, size: number): { at: number[]; w: number[] }[] {
  const key = n + '/' + size,
    has = splines.get(key);
  if (has) return has;
  const made = Array.from({ length: size }, (_, p) => {
    const x = ((p + 0.5) / size) * n - 0.5,
      i = Math.floor(x),
      t = x - i;
    return {
      at: [-1, 0, 1, 2].map((k) => Math.max(0, Math.min(n - 1, i + k))),
      w: [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6, t ** 3 / 6],
    };
  });
  splines.set(key, made);
  return made;
}
export function enlarge(src: Rgb, n: number, m: number, w: number, h: number): ImageData {
  const out = new ImageData(w, h),
    xs = spline(n, w),
    line = new Float32Array(w * 3 * m);
  for (let r = 0, o = 0; r < m; r++)
    for (const { at, w } of xs)
      for (let c = 0; c < 3; c++) {
        for (let k = 0; k < 4; k++) line[o] += src[(r * n + at[k]) * 3 + c] * w[k];
        o++;
      }
  let o = 0;
  for (const { at, w: k } of spline(m, h)) {
    const [a, b, c, d] = at.map((r) => r * w * 3);
    for (let x = 0; x < w * 3; x++) {
      const v = line[a + x] * k[0] + line[b + x] * k[1] + line[c + x] * k[2] + line[d + x] * k[3];
      out.data[o++] = Math.floor(v + Math.random());
      if (x % 3 === 2) out.data[o++] = 255;
    }
  }
  return out;
}
function cropped(dots: Swatch, ratio: number, n: number, m: number): Float32Array {
  const ar = shownRatio(ratio);
  return shrink(dots, n, m, Math.min(1, FILL.ar / ar), Math.min(1, ar / FILL.ar));
}
export function fill(dots: Swatch, ratio: number): ImageData {
  const [n, m] = FILL.cells,
    cells = cropped(dots, ratio, n, m);
  for (let i = 0; i < cells.length; i += 3) {
    const l = light(cells.subarray(i, i + 3));
    for (let c = i; c < i + 3; c++) cells[c] = l + (cells[c] - l) * FILL.vivid;
  }
  return enlarge(cells, n, m, ...FILL.size);
}
export function shade(dots: Swatch, ratio: number): string {
  const low = [...cropped(dots, ratio, 1, 2).subarray(3)],
    dim = SHADE.light / Math.max(1, light(low));
  return `rgb(${low.map((v) => Math.min(SHADE.peak, Math.round(v * dim)))})`;
}
