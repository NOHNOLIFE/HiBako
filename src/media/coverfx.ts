import { icon, make } from '../ui/dom.ts';
import { hearing } from './wave.ts';
import type { CaptureMediaElement } from './wave.ts';

export interface CoverFx {
  box: HTMLElement;
  tint(img: HTMLImageElement | null): void;
  play(el: CaptureMediaElement | null, on: boolean): void;
  destroy(): void;
}

const REACH = 0.34,
  GAP = 0.03,
  TALL = 0.27,
  LIGHT = 0.68,
  SEAM = 0.12,
  ROUND = 0.07,
  CORNER = 3,
  GRID = 16,
  BLUR = 1,
  VIVID = 12,
  SOFT = 3,
  SPREAD = 45,
  PITCH = 7,
  BINS = 128,
  TOP = 104;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

interface Spoke {
  x: number;
  y: number;
  nx: number;
  ny: number;
  reach: number;
}
function outline(m: number): Spoke[] {
  const h = 0.5 + GAP - ROUND,
    side = Array.from({ length: m + CORNER }, (_, i): Spoke => {
      const corner = i >= m,
        a = corner ? (((i - m + 1) / (CORNER + 1)) * Math.PI) / 2 : 0,
        u = corner ? 1 : (i + 0.5) / m,
        [nx, ny] = [Math.sin(a), -Math.cos(a)];
      return {
        x: (2 * u - 1) * h + ROUND * nx,
        y: ROUND * ny - h,
        nx,
        ny,
        reach: 0.16 + 0.84 * Math.sin(Math.PI * Math.min(1, u)) ** 0.8,
      };
    }),
    all = [0, 1, 2, 3].flatMap((q) =>
      side.map((p) => {
        let { x, y, nx, ny } = p;
        for (let i = 0; i < q; i++) [x, y, nx, ny] = [-y, x, -ny, nx];
        return { ...p, x, y, nx, ny };
      }),
    );
  const start = 2 * (m + CORNER) + m / 2;
  return [...all.slice(start), ...all.slice(0, start)];
}

function chroma(rgb: Uint8ClampedArray): [a: number, b: number] {
  const [r, g, b] = [...rgb].map((v) => (v / 255) ** 2.2),
    l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b),
    m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b),
    s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}

export function coverFx(): CoverFx {
  const box = make('div', 'deck-cover'),
    canvas = make('canvas', 'deck-wave'),
    mask = make('span', 'mv-mask'),
    g = canvas.getContext('2d')!,
    shade = make('canvas').getContext('2d', { willReadFrequently: true })!,
    heard = hearing(() => media!, true, BINS),
    { bars } = heard;
  shade.canvas.width = shade.canvas.height = GRID;
  mask.append(icon('play'), icon('pause'));
  box.append(canvas, mask);
  let media: CaptureMediaElement | null = null,
    on = false,
    seen = false,
    frame = 0,
    last = 0,
    lit = 0,
    shown = 0,
    tone = (_: number): [a: number, b: number] => [0, 0],
    ring = outline(0),
    line: number[] = [],
    echo: number[] = [],
    inks: string[][] = [];
  const live = (): boolean => on && seen && !!media && !reduce.matches && document.visibilityState !== 'hidden';

  function dye(m: number): void {
    ring = outline(m);
    line = ring.map(() => 0);
    echo = line.slice();
    inks = ring.map(({ x, y }) => {
      const [a, b] = tone(Math.atan2(y, x));
      return Array.from({ length: VIVID }, (_, i) => {
        const s = 0.4 + 0.8 * (i / (VIVID - 1));
        return `oklab(${LIGHT} ${(a * s).toFixed(3)} ${(b * s).toFixed(3)})`;
      });
    });
  }
  function shape(now: number, ms: number): void {
    const n = ring.length,
      ends = (bars[0] + bars[1] + bars[TOP - 1] + bars[TOP]) / 4,
      raw = ring.map((_, i) => {
        const u = i / n,
          p = u * TOP,
          k = Math.floor(p),
          v = bars[k] + (bars[k + 1] - bars[k]) * (p - k),
          t = Math.min(1, Math.min(u, 1 - u) / SEAM),
          turn = 2 * Math.PI * u,
          sway = 0.78 + 0.13 * Math.sin(5 * turn + now * 0.0006) + 0.09 * Math.sin(8 * turn - now * 0.0009);
        return (ends + (v - ends) * t * t * (3 - 2 * t)) ** 1.5 * sway * (0.65 + 0.35 * lit);
      });
    ring.forEach(({ reach }, i) => {
      let sum = 0;
      for (let k = -BLUR; k <= BLUR; k++) sum += raw[(i + k + n) % n] * (BLUR + 1 - Math.abs(k));
      line[i] = (sum / (BLUR + 1) ** 2) * reach;
      echo[i] = Math.max(line[i], echo[i] - ms * 0.0004);
    });
  }
  function paint(now: number, ms: number): void {
    const side = box.clientWidth,
      d = Math.min(devicePixelRatio || 1, 2),
      px = Math.round(side * (1 + 2 * REACH) * d),
      m = 2 * Math.round((side * (1 + 2 * GAP - 2 * ROUND)) / PITCH / 2),
      n = 4 * (m + CORNER);
    if (!side) return;
    if (canvas.width !== px) canvas.width = canvas.height = px;
    if (inks.length !== n) dye(m);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, px, px);
    g.setTransform(side * d, 0, 0, side * d, px / 2, px / 2);
    g.lineCap = 'round';
    g.lineWidth = 2 / side;
    shape(now, ms);
    ring.forEach(({ x, y, nx, ny }, i) => {
      for (const [len, alpha] of [
        [echo[i], 0.35],
        [line[i], 1],
      ]) {
        g.strokeStyle = inks[i][Math.min(VIVID - 1, Math.floor(len ** 0.7 * VIVID))];
        g.globalAlpha = alpha * shown;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + nx * (len * TALL + 0.0001), y + ny * (len * TALL + 0.0001));
        g.stroke();
      }
    });
  }
  function tick(now: number): void {
    const ms = Math.min(100, last ? now - last : 16),
      active = live();
    last = now;
    if (active) heard.step(now, ms);
    lit = active ? heard.lit : lit * Math.exp(-ms / 200);
    shown += (+active - shown) * (1 - Math.exp(-ms / 160));
    paint(now, ms);
    box.style.scale = String(1 + 0.015 * lit);
    frame = active || (seen && shown > 0.004) ? requestAnimationFrame(tick) : 0;
  }
  function kick(): void {
    box.classList.toggle('playing', on);
    if (!live()) heard.close();
    else if (!frame) {
      last = 0;
      frame = requestAnimationFrame(tick);
    }
  }
  const io = new IntersectionObserver((es) => {
    seen = es.at(-1)!.isIntersecting;
    kick();
  });
  io.observe(box);
  reduce.addEventListener('change', kick);
  document.addEventListener('visibilitychange', kick);

  return {
    box,
    tint(img) {
      shade.fillStyle = '#d4a2b2';
      shade.fillRect(0, 0, GRID, GRID);
      if (img) shade.drawImage(img, 0, 0, GRID, GRID);
      const { data } = shade.getImageData(0, 0, GRID, GRID),
        half = (GRID - 1) / 2,
        cells = Array.from({ length: GRID * GRID }, (_, i) => {
          const [a, b] = chroma(data.subarray(i * 4, i * 4 + 3));
          return { at: Math.atan2(Math.floor(i / GRID) - half, (i % GRID) - half), a, b, c: Math.hypot(a, b) };
        }),
        mean = (dir?: number): [number, number] => {
          let [a, b, all] = [0, 0, 1e-6];
          for (const p of cells) {
            const w = (p.c + 0.004) * (dir == null ? 1 : Math.max(0, Math.cos(dir - p.at)) ** 4);
            a += p.a * w;
            b += p.b * w;
            all += w;
          }
          return [a / all, b / all];
        },
        [ma, mb] = mean(),
        base = (Math.atan2(mb, ma) * 180) / Math.PI,
        lean = (dir: number): number => {
          const [a, b] = mean(dir),
            h = (Math.atan2(b - 0.6 * mb, a - 0.6 * ma) * 180) / Math.PI - base;
          return ((h + 540) % 360) - 180;
        },
        most = Math.max(...Array.from({ length: 24 }, (_, i) => Math.abs(lean((i / 12) * Math.PI)))),
        rich = Math.min(0.2, 0.07 + 2.1 * (cells.reduce((sum, p) => sum + p.c, 0) / cells.length));
      const around = Array.from({ length: 48 }, (_, i) => {
        const dir = (i / 24) * Math.PI,
          h = ((base + lean(dir) + Math.max(0, SPREAD - most) * Math.sin(dir + Math.PI / 4)) * Math.PI) / 180;
        return { dir, a: rich * Math.cos(h), b: rich * Math.sin(h) };
      });
      tone = (dir) => {
        let [a, b, all] = [0, 0, 0];
        for (const p of around) {
          const w = Math.exp(SOFT * (Math.cos(dir - p.dir) - 1));
          a += p.a * w;
          b += p.b * w;
          all += w;
        }
        return [a / all, b / all];
      };
      inks = [];
    },
    play(el, playing) {
      if (el !== media) heard.close();
      media = el;
      on = playing;
      kick();
    },
    destroy() {
      on = seen = false;
      kick();
      cancelAnimationFrame(frame);
      io.disconnect();
      reduce.removeEventListener('change', kick);
      document.removeEventListener('visibilitychange', kick);
    },
  };
}
