import { H, W, chroma, enlarge, light, swatch } from './swatch.ts';
import type { Swatch } from './swatch.ts';

interface Look {
  file: string;
  w: number;
  h: number;
  dark: number;
  span: number;
  mean?: number;
  peak: number;
  vivid: number;
}
const WINDOW: Look = {
    file: new URL('./art/backdrop-window.png', import.meta.url).href,
    w: 960,
    h: 540,
    dark: 18,
    span: 22,
    mean: 30,
    peak: 62,
    vivid: 0.01,
  },
  CARD: Look = {
    file: new URL('./art/backdrop-card.png', import.meta.url).href,
    w: 128,
    h: 72,
    dark: 36,
    span: 44,
    peak: 120,
    vivid: 0.015,
  },
  COLS = 5,
  ROWS = 3,
  INKS = 6;
type Rgb = number[];
const dye = (c: Rgb): number => Math.max(...c) - Math.min(...c);
const sense = (c: Rgb): Rgb => {
  const l = light(c);
  return c.map((v) => l * 0.35 + (v - l) * 1.6);
};
const apart = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
let shown: HTMLImageElement | null = null;

function calm(c: Rgb, cap: number): Rgb {
  const has = Math.hypot(...chroma(c)),
    from = cap * 0.77;
  if (has <= from) return c;
  const l = light(c),
    k = (cap - (cap - from) * Math.exp((from - has) / (cap - from))) / has;
  return c.map((v) => l + (v - l) * k);
}

function blocks(dots: Swatch): Rgb[] {
  const px = Array.from({ length: W * H }, (_, i) => [...dots.subarray(i * 3, i * 3 + 3)]),
    at = px.map(sense),
    near = px.map(() => 0);
  let inks = [px[0]];
  for (let n = 0; n < INKS + 5; n++) {
    const seeds = inks.map(sense),
      sums = inks.map(() => [0, 0, 0, 0]);
    let far = 0,
      next = 0;
    at.forEach((c, i) => {
      const gaps = seeds.map((s) => apart(c, s)),
        gap = Math.min(...gaps);
      if (gap > far) [far, next] = [gap, i];
      const sum = sums[(near[i] = gaps.indexOf(gap))];
      px[i].forEach((v, k) => (sum[k] += v));
      sum[3]++;
    });
    if (n < INKS - 1) inks.push(px[next]);
    else inks = sums.map((s, k) => (s[3] ? s.slice(0, 3).map((v) => v / s[3]) : inks[k]));
  }
  return Array.from({ length: COLS * ROWS }, (_, i) => {
    const votes = inks.map(() => 0),
      [w, h] = [W / COLS, H / ROWS],
      x = (i % COLS) * w,
      y = Math.floor(i / COLS) * h;
    for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) votes[near[v * W + u]]++;
    inks.forEach((c, k) => (votes[k] *= 1 + dye(c) / 40));
    return inks[votes.indexOf(Math.max(...votes))];
  });
}
function plain(cells: Rgb[]): boolean {
  const all = cells.map(sense);
  return all.some((c) => {
    const gaps = all.map((o) => apart(c, o));
    return gaps.filter((g) => g < 22).length >= all.length * 0.7 || gaps.reduce((n, g) => n + g, 0) < all.length * 18;
  });
}
async function load(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}
function tone(cells: Rgb[], { dark, span, mean, peak, vivid }: Look): number[] {
  const all = cells.map((c) => light(c) + dye(c) * 0.5),
    low = Math.min(...all),
    high = Math.max(...all),
    mid = mean ? all.reduce((n, v) => n + v, 0) / all.length : (low + high) / 2,
    base = mean ?? dark + span / 2,
    slope = Math.min(
      span / Math.max(48, high - low),
      (base - dark) / Math.max(1, mid - low),
      (dark + span - base) / Math.max(1, high - mid),
    ),
    rich = cells.reduce((n, c) => n + dye(c), 0) / cells.length,
    gray = Math.max(0, 1 - rich / 28),
    gain = 1 + 30 / Math.max(20, rich);
  return cells.flatMap((rgb, i) => {
    const l = light(rgb),
      to = base + (all[i] - mid) * slope,
      more = Math.min(
        (gain * Math.max(to, dark + span * 0.3)) / Math.max(l, 48),
        (peak - to) / Math.max(1, Math.max(...rgb) - l),
      ),
      cool = (1 - (i % COLS) / COLS) * gray * 8;
    const c = rgb.map((v, c) => Math.max(0, to + (v - l) * more + (c ? cool : -cool)));
    return calm(c, vivid).map((v, i) => v + to * [-0.05, 0, 0.07][i]);
  });
}
async function render(url: string | null, look: Look): Promise<HTMLCanvasElement> {
  const dots = url && (await swatch(url));
  let cells = dots && blocks(dots);
  if (!cells || plain(cells)) cells = blocks((await swatch(look.file))!);
  const canvas = Object.assign(document.createElement('canvas'), { width: look.w, height: look.h });
  canvas.getContext('2d')!.putImageData(enlarge(tone(cells, look), COLS, ROWS, look.w, look.h), 0, 0);
  return canvas;
}

const fogs = new Map<string | null, Promise<string>>(),
  latest = new WeakMap<HTMLElement, Promise<string>>();
let recent = '';
export function fog(el: HTMLElement, url: string | null): void {
  let made = fogs.get(url);
  if (!made) {
    made = render(url, CARD)
      .then((c) => load(c.toDataURL()))
      .then((img) => `url("${img.src}")`);
    if (fogs.size >= 32) fogs.delete(fogs.keys().next().value!);
    fogs.set(url, made);
  }
  if (recent && !latest.has(el)) el.style.setProperty('--fog', recent);
  latest.set(el, made);
  made.then(
    (v) => latest.get(el) === made && el.style.setProperty('--fog', (recent = v)),
    () => fogs.delete(url),
  );
}

let source: string | null | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let asked = 0;
function fadeOut(done: () => void): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
  const veil = document.createElement('div');
  veil.className = 'tint-old';
  veil.style.backgroundImage = getComputedStyle(document.documentElement).backgroundImage;
  document.body.prepend(veil);
  void veil.animate({ opacity: [1, 0] }, { duration: 420, easing: 'ease-in-out' }).finished.finally(() => {
    veil.remove();
    done();
  });
}

export function ambient(url: string | null): void {
  if (url === source) return;
  source = url;
  clearTimeout(timer);
  const style = document.documentElement.style,
    reset = (): void => void style.removeProperty('--ambient'),
    hurry = !!url && performance.now() - asked > 180;
  asked = performance.now();
  timer = setTimeout(
    async () => {
      try {
        const canvas = await render(url, WINDOW);
        if (source !== url) return;
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
        if (!blob) return;
        const next = await load(URL.createObjectURL(blob));
        if (source !== url) return URL.revokeObjectURL(next.src);
        const old = shown;
        shown = next;
        fadeOut(() => old && URL.revokeObjectURL(old.src));
        style.setProperty('--ambient', `url("${next.src}")`);
        const small = Object.assign(document.createElement('canvas'), { width: 96, height: 54 });
        small.getContext('2d')!.drawImage(canvas, 0, 0, 96, 54);
        for (const store of [sessionStorage, localStorage]) store.setItem('mv-tint', `url("${small.toDataURL()}")`);
      } catch {
        if (source === url) reset();
      }
    },
    hurry ? 0 : 180,
  );
}
