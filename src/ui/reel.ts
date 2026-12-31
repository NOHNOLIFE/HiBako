import type { EdgeSide } from './edge.ts';
import type { Drag } from './gesture.ts';
import type { ListView } from '../types/prefs.ts';
import type { PointerSample } from '../core/fling.ts';
import { rowView } from '../core/viewmode.ts';
import { middles, nearest, reachOf, spot } from '../core/reel.ts';
import { slopOf } from '../core/press.ts';
import { icon, make, svg } from './dom.ts';
import { edgeSize } from './edge.ts';
import { sampleOf, slider } from './slide.ts';
import type { Hold, Track } from './slide.ts';
import { setTier } from './tilekit.ts';

export interface ReelSource {
  start: number;
  count: number;
  readonly here: number;
  lap?: number;
  view: ListView;
  card?: number;
  build(i: number, resized: () => void): HTMLElement;
  load?(el: HTMLElement, i: number, away: number, resized: () => void): void;
  drop?(el: HTMLElement): void;
  ratio?(i: number): number | undefined;
  caption?(i: number): string;
  mark?(i: number): HTMLElement;
  note?(i: number): readonly (string | HTMLElement | undefined)[];
  go(i: number): void;
}

const WIDE = 300,
  PIC = 244,
  COVER = 260,
  ROW = { mix: 62, text: 42 },
  GAP = { row: 3, pic: 6, disc: 28 },
  DISC = 248,
  FOOT = 24,
  RIM = 20,
  STEP = 48,
  GAIN = { row: 1, pic: 1.35, disc: 1 },
  NEAR = 2,
  LOOK = 200,
  FADE = 180;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let quick = (): boolean => false,
  live: (() => void) | null = null;
export const setQuick = (fn: () => boolean): void => void (quick = fn);
export function closeReel(): boolean {
  const open = !!live;
  live?.();
  return open;
}

function pointer(cls: string): SVGSVGElement {
  const el = svg('svg', { class: cls, viewBox: '-2.5 -2.5 5 5' });
  el.append(svg('path', { d: 'M-2 0 1-1.7V1.7Z' }));
  return el;
}

export function reelDrag(source: ReelSource, side: EdgeSide): Drag {
  closeReel();
  const top = side === 'top',
    flat = top || side === 'bottom',
    row = flat ? null : rowView(source.view),
    ask = !quick(),
    root = make('div', 'reel'),
    stack = make('div', 'reel-stack il tile-list'),
    away = make('span', 'reel-off'),
    tips = make('div', 'reel-tips'),
    mark = pointer('reel-here'),
    nodes = new Map<number, { el: HTMLElement; body: HTMLElement; cap: HTMLElement | null; dim: HTMLElement }>(),
    { count } = source;
  root.dataset.side = side;
  root.dataset.nodrag = '';
  root.setAttribute('aria-hidden', 'true');
  away.append(icon('close'));
  tips.append(...(ask ? [] : [pointer('reel-aim')]), mark);
  root.append(stack, tips, away);
  stack.dataset.view = source.view;
  stack.dataset.size = 'normal';

  const high = top
      ? Math.min(DISC, innerHeight * 0.345, innerWidth * 0.32)
      : flat
        ? Math.min(COVER, innerHeight * 0.3)
        : Math.min(PIC, innerHeight * 0.215),
    lean = top ? 1 : 0.75,
    wide = Math.min(WIDE, innerWidth * 0.34),
    text = row ? ROW[row] : flat ? undefined : source.card,
    masonry = !text && source.view === 'masonry';
  stack.classList.toggle('reel-text', !!text);
  function box(i: number): [number, number] {
    if (text) return [wide, text];
    if (!masonry) return [high * lean, high];
    const r = source.ratio?.(i) ?? 4 / 3,
      w = high * 0.74;
    return flat
      ? [Math.max(high * 0.5, Math.min(high * 1.6, high / r)), high]
      : [w, Math.max(w * 0.55, Math.min(high * 1.05, w * r))];
  }
  let sizes: [number, number][] = [],
    mid: number[] = [];
  function measure(): void {
    sizes = Array.from({ length: count }, (_, i) => box(i));
    mid = middles(
      sizes.map(([w, h]) => (flat ? w : h)),
      text ? GAP.row : top ? GAP.disc : GAP.pic,
    );
  }
  measure();
  const shape = { unit: flat ? high * lean : (text ?? high), rows: !!row, open: top },
    reach = top ? 3 : reachOf(shape.rows),
    hot = edgeSize(side),
    half = (flat ? high : sizes[source.start][0]) / 2,
    place = {
      left: (side === 'left' ? hot + half : side === 'right' ? innerWidth - hot - half : innerWidth / 2) + 'px',
      top: (side === 'bottom' ? innerHeight - FOOT - half : innerHeight / 2) + 'px',
    };
  root.style.setProperty('--half', half + 'px');
  for (const el of [stack, tips, away]) Object.assign(el.style, place);
  setTier(stack, sizes[source.start][0]);

  const motion = slider(),
    gain = GAIN[row ? 'row' : top ? 'disc' : 'pic'];
  let x = mid[source.start],
    goal = -1,
    at = -1,
    shown = NaN,
    stale = false,
    off = false,
    frame = 0,
    rim = 0,
    pull = 0,
    { here } = source,
    looked = performance.now();
  const near = (v: number): number => nearest(mid, v),
    now = (): number => (goal < 0 ? near(x) : goal),
    resized = (): void => void (stale = masonry),
    track: Track = {
      el: root,
      by(d) {
        const was = x;
        x = Math.max(mid[0], Math.min(mid[count - 1], x + d * gain));
        return (x - was) / gain;
      },
      land: (d) => (mid[(goal = near(x + d * gain))] - x) / gain,
    };
  function seek(i: number): void {
    goal = Math.max(0, Math.min(count - 1, i));
    if (calm.matches) x = mid[goal];
    motion.go(track, (mid[goal] - x) / gain);
  }
  function grab(from: PointerSample): Hold {
    motion.stop();
    goal = -1;
    return motion.hold(from, flat ? { x: track } : { y: track });
  }
  function node(i: number) {
    const el = make('div', 'reel-item'),
      body = source.build(i, resized),
      dim = make('span', 'reel-dim'),
      name = text ? '' : source.caption?.(i),
      cap = name ? make('span', 'reel-cap') : null;
    body.inert = true;
    el.dataset.i = String(i);
    const label = source.mark ? [source.mark(i), make('span', '', name)] : [name ?? ''];
    const note = make('small');
    for (const x of source.note?.(i) ?? []) if (x) note.append(typeof x === 'string' ? make('span', '', x) : x);
    cap?.append(make('b'), note);
    cap?.firstElementChild!.append(...label);
    el.append(body, ...(cap ? [cap] : []), dim);
    const n = { el, body, cap, dim };
    size(n, i);
    stack.append(el);
    nodes.set(i, n);
    return n;
  }
  function size({ el, body }: { el: HTMLElement; body: HTMLElement }, i: number): void {
    const [w, h] = sizes[i];
    body.style.width = el.style.width = w + 'px';
    body.style.height = el.style.height = h + 'px';
  }
  function paint(): void {
    if (stale) {
      const c = near(x),
        was = mid[c];
      stale = false;
      measure();
      x += mid[c] - was;
      if (motion.moving && goal >= 0) seek(goal);
      for (const [i, n] of nodes) size(n, i);
    }
    shown = x;
    const c = near(x);
    if (c !== at) {
      at = c;
      for (const [i, n] of nodes)
        if (Math.abs(i - c) > reach + 2) {
          source.drop?.(n.body);
          n.el.remove();
          nodes.delete(i);
        }
      for (let i = Math.max(0, c - reach - 2); i <= Math.min(count - 1, c + reach + 2); i++) {
        const { body } = nodes.get(i) ?? node(i);
        source.load?.(body, i, Math.abs(i - c) > reach ? 0.2 : 0, resized);
      }
    }
    for (const [i, { el, cap, dim }] of nodes) {
      const u = mid[i] - x,
        s = spot(u, shape);
      el.style.transform = `translate(-50%, -50%) translate(${flat ? s.at + 'px, 0' : '0, ' + s.at + 'px'}) scale(${s.scale})`;
      el.style.zIndex = String(5000 - Math.round(Math.abs(u)));
      el.style.setProperty('--o', String(s.opacity));
      dim.style.opacity = String(s.dim);
      if (!cap) continue;
      el.style.setProperty('--cap', String(s.caption));
      if (top) (cap.firstElementChild as HTMLElement).style.scale = String(s.scale ** -0.45);
      const { style } = top ? (cap.lastElementChild as HTMLElement) : cap;
      style.opacity = String(s.caption);
      style.visibility = s.caption ? '' : 'hidden';
    }
    point();
  }
  function point(): void {
    const { lap } = source,
      i = here < 0 || !lap ? here : here + Math.round((at - here) / lap) * lap,
      s = i in mid ? spot(mid[i] - x, shape) : null;
    mark.style.opacity = String(s?.opacity ?? 0);
    if (s) mark.style.transform = `translate(${flat ? s.at + 'px, 0' : '0, ' + s.at + 'px'})`;
  }
  function tick(time: number): void {
    if (time - looked > LOOK) {
      looked = time;
      if (here !== (here = source.here)) shown = NaN;
    }
    if (stale || x !== shown) paint();
    frame = requestAnimationFrame(tick);
  }

  const along = (e: { clientX: number; clientY: number }): number => (flat ? e.clientX : e.clientY);
  function run(dir: number): void {
    if (dir && rim) return;
    clearInterval(rim);
    rim = dir && setInterval(() => seek(now() + dir), top ? 300 : 150);
  }
  function close(): void {
    if (live !== close) return;
    live = null;
    motion.stop();
    cancelAnimationFrame(frame);
    clearInterval(rim);
    removeEventListener('keydown', key, true);
    root.classList.remove('on', 'stay');
    setTimeout(() => {
      for (const n of nodes.values()) source.drop?.(n.body);
      root.remove();
    }, FADE);
  }
  function pick(i: number): void {
    close();
    source.go(i);
  }

  function key(e: KeyboardEvent): void {
    if (e.ctrlKey || e.altKey || e.metaKey || e.key === 'Shift') return;
    const d = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (d) seek(now() + d);
    else if (e.key === 'Enter' || e.key === ' ') pick(now());
    else return close();
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function stay(): void {
    let p: { id: number; from: PointerSample; hold: Hold | null; caught: boolean; i: number } | null = null;
    root.classList.add('stay');
    addEventListener('keydown', key, true);
    root.addEventListener('pointerdown', (e) => {
      if (p || !e.isPrimary || e.button) return;
      const hit = e.target instanceof Element ? e.target.closest<HTMLElement>('.reel-item') : null;
      p = {
        id: e.pointerId,
        from: sampleOf(e),
        hold: null,
        caught: motion.catch(e.timeStamp).length > 0,
        i: hit ? +hit.dataset.i! : -1,
      };
      root.setPointerCapture(e.pointerId);
    });
    root.addEventListener('pointermove', (e) => {
      if (e.pointerId !== p?.id) return;
      if (!p.hold && Math.abs(along(e) - (flat ? p.from.x : p.from.y)) <= slopOf(e.pointerType)) return;
      (p.hold ??= grab(p.from)).add(e);
    });
    const up = (e: PointerEvent): void => {
      if (e.pointerId !== p?.id) return;
      const { hold, caught, i } = p,
        c = near(x);
      p = null;
      if (e.type === 'pointercancel') {
        hold?.drop();
        seek(c);
      } else if (hold) hold.end(e);
      else if (caught) seek(c);
      else if (i < 0) close();
      else if (Math.abs(i - c) <= NEAR) pick(i);
      else seek(i);
    };
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('touchend', (e) => e.preventDefault());
    root.addEventListener(
      'wheel',
      (e) => {
        seek(near(mid[now()] + e.deltaY * Math.max(1, shape.unit / 90)));
      },
      { passive: true },
    );
  }

  document.body.append(root);
  live = close;
  paint();
  void root.offsetWidth;
  root.classList.add('on');
  frame = requestAnimationFrame(tick);
  let last: number | null = null,
    hold: Hold | null = null;
  function letGo(): void {
    hold?.drop();
    hold = null;
  }
  return {
    move(_dx, _dy, e) {
      const pos = along(e),
        end = flat ? innerWidth : innerHeight,
        rimmed = pos <= RIM ? 1 : pos >= end - RIM ? -1 : 0;
      if (!off) run(rimmed);
      if (off || rimmed) letGo();
      else if (ask) (hold ??= grab(sampleOf(e))).add(e);
      else {
        pull += (last ?? pos) - pos;
        const n = Math.trunc(pull / STEP);
        pull -= n * STEP;
        if (n) seek(now() + n);
      }
      last = pos;
    },
    off(on) {
      off = on;
      run(0);
      letGo();
      if (on) seek(now());
      root.classList.toggle('off', on);
    },
    end(_v, _dx, e) {
      run(0);
      if (ask) {
        stay();
        if (hold) hold.end(e);
      } else if ([source.start, source.here].includes(now()))
        close();
      else pick(now());
    },
    cancel: close,
  };
}
