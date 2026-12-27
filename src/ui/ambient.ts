interface Look {
  file: string;
  w: number;
  h: number;
  dark: number;
  span: number;
  peak: number;
  vivid?: number;
}
const WINDOW: Look = { file: 'backdrops/window.png', w: 960, h: 540, dark: 8, span: 30, peak: 62 },
  CARD: Look = { file: 'backdrops/card.png', w: 128, h: 72, dark: 36, span: 44, peak: 120, vivid: 0.11 },
  COLS = 5,
  ROWS = 3,
  INKS = 6;
type Rgb = number[];
const light = ([r, g, b]: Rgb): number => r * 0.3 + g * 0.59 + b * 0.11;
const dye = (c: Rgb): number => Math.max(...c) - Math.min(...c);
const sense = (c: Rgb): Rgb => {
  const l = light(c);
  return c.map((v) => l * 0.35 + (v - l) * 1.6);
};
const apart = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
let shown: HTMLImageElement | null = null;

function chroma(c: Rgb): number {
  const [r, g, b] = c.map((v) => (v / 255) ** 2.2),
    l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b),
    m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b),
    s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return Math.hypot(1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s);
}
function calm(c: Rgb, cap: number): Rgb {
  const has = chroma(c),
    from = cap * 0.77;
  if (has <= from) return c;
  const l = light(c),
    k = (cap - (cap - from) * Math.exp((from - has) / (cap - from))) / has;
  return c.map((v) => l + (v - l) * k);
}

function spline(n: number, size: number): { at: number[]; w: number[] }[] {
  return Array.from({ length: size }, (_, p) => {
    const x = ((p + 0.5) / size) * n - 0.5,
      i = Math.floor(x),
      t = x - i;
    return {
      at: [-1, 0, 1, 2].map((k) => Math.max(0, Math.min(n - 1, i + k))),
      w: [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6, t ** 3 / 6],
    };
  });
}
function blocks(img: HTMLImageElement): Rgb[] {
  const w = COLS * 8,
    h = ROWS * 10,
    ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h),
    px = Array.from({ length: w * h }, (_, i) => [...data.subarray(i * 4, i * 4 + 3)]),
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
      x = (i % COLS) * 8,
      y = Math.floor(i / COLS) * 10;
    for (let v = y; v < y + 10; v++) for (let u = x; u < x + 8; u++) votes[near[v * w + u]]++;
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
function tone(cells: Rgb[], { dark, span, peak, vivid = 1 }: Look): number[] {
  const all = cells.map((c) => light(c) + dye(c) * 0.5),
    low = Math.min(...all),
    high = Math.max(...all),
    rich = cells.reduce((n, c) => n + dye(c), 0) / cells.length,
    gray = Math.max(0, 1 - rich / 28),
    gain = 1 + 30 / Math.max(20, rich);
  return cells.flatMap((rgb, i) => {
    const l = light(rgb),
      to = dark + span * (0.5 + (all[i] - (low + high) / 2) / Math.max(48, high - low)),
      more = Math.min(
        (gain * Math.max(to, dark + span * 0.3)) / Math.max(l, 48),
        (peak - to) / Math.max(1, Math.max(...rgb) - l),
      ),
      cool = (1 - (i % COLS) / COLS) * gray * 8;
    return calm(
      rgb.map((v, c) => Math.max(0, to + (v - l) * more + (c ? cool : -cool))),
      vivid,
    );
  });
}
function smooth(src: number[], { w: W, h: H }: Look): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!,
    out = ctx.createImageData(W, H),
    xs = spline(COLS, W),
    line = new Float32Array(W * 3 * ROWS);
  for (let r = 0, o = 0; r < ROWS; r++)
    for (const { at, w } of xs)
      for (let c = 0; c < 3; c++) {
        for (let k = 0; k < 4; k++) line[o] += src[(r * COLS + at[k]) * 3 + c] * w[k];
        o++;
      }
  let o = 0;
  for (const { at, w } of spline(ROWS, H)) {
    const [a, b, c, d] = at.map((r) => r * W * 3);
    for (let x = 0; x < W * 3; x++) {
      const v = line[a + x] * w[0] + line[b + x] * w[1] + line[c + x] * w[2] + line[d + x] * w[3];
      out.data[o++] = Math.floor(v + Math.random());
      if (x % 3 === 2) out.data[o++] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return canvas;
}

async function render(url: string | null, look: Look): Promise<HTMLCanvasElement> {
  let cells = url ? await load(url).then(blocks, () => null) : null;
  if (!cells || plain(cells)) cells = blocks(await load(look.file));
  return smooth(tone(cells, look), look);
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
