import { SLOP, START, END, velocity, glide, stack, resample, steady } from '../core/fling.ts';
import type { PointerSample, SteadyState } from '../core/fling.ts';
import { direction } from '../core/scrub.ts';

export interface SidewaysSession {
  el: Element;
  fixed?: boolean;
  move(dx: number, dy: number): void;
  end(): void;
  cancel(): void;
}
export interface SidewaysHandler {
  grab(e: PointerEvent): SidewaysSession | null;
}

interface AxisCarry {
  x: number;
  y: number;
}
interface SavedMenu {
  target: EventTarget | null;
  init: MouseEventInit;
}
interface Gesture {
  id: number;
  x: Element | null;
  y: Element | null;
  side: SidewaysSession | null;
  mask: 1 | 2;
  menu: SavedMenu | null;
  target: EventTarget | null;
  btn: HTMLButtonElement | null;
  mode: 'seek' | 'scroll' | 'idle' | null;
  cancelled: boolean;
  x0: number;
  y0: number;
  ax: number;
  ay: number;
  sx: SteadyState;
  sy: SteadyState;
  moved: boolean;
  held: Element | null;
  carry: AxisCarry;
  frame: number;
  samples: PointerSample[];
}
interface Flight {
  x: Element | null;
  y: Element | null;
  vx: number;
  vy: number;
  t: number;
  carry: AxisCarry;
  frame: number;
  pend: AxisCarry;
}
interface CaughtFlight {
  x: Element | null;
  y: Element | null;
  vx: number;
  vy: number;
  t: number;
}

const CHAIN = 500;

const BLOCK = [
  'input',
  'textarea',
  'select',
  'option',
  '[contenteditable]:not([contenteditable="false"])',
  'a[href]',
  '[role="slider"]',
  '[role="scrollbar"]',
  '[role="separator"]',
  '[role="textbox"]',
  '[role="spinbutton"]',
  'progress',
  'meter',
  '[data-nodrag]',
].join(',');
const SCROLLS = /^(auto|scroll|overlay)$/;
let gesture: Gesture | null = null,
  flight: Flight | null = null,
  caught: CaughtFlight | null = null;
const sides: SidewaysHandler[] = [];
export function sideways(handler: SidewaysHandler): void {
  sides.push(handler);
}

export function stop(): void {
  if (!flight) return;
  cancelAnimationFrame(flight.frame);
  flight = null;
}
const isMoving = (): boolean => !!flight && Math.hypot(flight.vx, flight.vy) >= START;
export const dragging = (): boolean => !!flight || !!gesture?.moved;
export const pressing = (): boolean => !!gesture?.moved;
const unpress = (g: Gesture): void => {
  g.btn?.classList.remove('dragged');
  g.btn = null;
};

const css = (el: Element): CSSStyleDeclaration => getComputedStyle(el);
function scrollers(el: Element | null): { x: Element | null; y: Element | null } {
  let x: Element | null = null,
    y: Element | null = null;
  for (; el && el !== document.documentElement && !(x && y); el = el.parentElement) {
    const s = css(el);
    if (!y && SCROLLS.test(s.overflowY) && el.scrollHeight - el.clientHeight > 1) y = el;
    if (!x && SCROLLS.test(s.overflowX) && el.scrollWidth - el.clientWidth > 1) x = el;
  }
  return { x, y };
}
function onScrollbar(el: Element, x: number, y: number): boolean {
  const s = css(el);
  if (!SCROLLS.test(s.overflowX) && !SCROLLS.test(s.overflowY)) return false;
  const r = el.getBoundingClientRect(),
    left = r.left + el.clientLeft,
    top = r.top + el.clientTop;
  return x < left || y < top || x >= left + el.clientWidth || y >= top + el.clientHeight;
}
function selectable(el: Element | null): boolean {
  for (; el; el = el.parentElement) {
    const s = css(el),
      u = s.userSelect || s.webkitUserSelect;
    if (u && u !== 'auto') return u !== 'none';
  }
  return true;
}
function onText(el: Element, x: number, y: number): boolean {
  const texts = [...el.childNodes].filter((n): n is Text => n.nodeType === 3 && (n as Text).data.trim().length > 0);
  if (!texts.length || !selectable(el)) return false;
  const range = document.createRange();
  return texts.some((n) => {
    range.selectNodeContents(n);
    return [...range.getClientRects()].some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom);
  });
}
function start(e: PointerEvent): { x: Element | null; y: Element | null } | null {
  const t = e.target;
  if (!(t instanceof Element) || t.closest(BLOCK)) return null;
  const { x, y } = scrollers(t);
  if (!x && !y) return null;
  const outer = (x && y ? (x.contains(y) ? x : y) : x || y)!;
  for (let el: Element | null = t; el && el !== outer.parentElement; el = el.parentElement) {
    if ((el instanceof HTMLElement && el.draggable) || /resize$/.test(css(el).cursor)) return null;
  }
  if (onScrollbar(t, e.clientX, e.clientY) || onText(t, e.clientX, e.clientY)) return null;
  return { x, y };
}
function scroll(
  el: Element | null,
  prop: 'scrollLeft' | 'scrollTop',
  d: number,
  carry: AxisCarry,
  key: keyof AxisCarry,
): number {
  if (!el) return 0;
  const want = d + carry[key],
    before = el[prop];
  el[prop] = before + want;
  const got = el[prop] - before;
  carry[key] = Math.abs(want - got) < 1 ? want - got : 0;
  return got;
}
function swallowClick(type: 'click' | 'contextmenu' = 'click', ms = 0): void {
  const kill = (e: Event): void => {
      e.stopImmediatePropagation();
      e.preventDefault();
      off();
    },
    off = (): void => {
      clearTimeout(timer);
      window.removeEventListener(type, kill, true);
      window.removeEventListener('pointerdown', off, true);
    },
    timer = setTimeout(off, ms);
  addEventListener(type, kill, true);
  if (ms) addEventListener('pointerdown', off, true);
}
function fling(g: Gesture, now: number): boolean {
  stop();
  const v = velocity(g.samples, now),
    prev = caught && now - caught.t <= CHAIN ? caught : null,
    f: Flight = {
      x: g.x,
      y: g.y,
      vx: g.x ? stack(prev?.x === g.x ? prev.vx : 0, -v.x) : 0,
      vy: g.y ? stack(prev?.y === g.y ? prev.vy : 0, -v.y) : 0,
      t: now,
      carry: { x: 0, y: 0 },
      frame: 0,
      pend: { x: 0, y: 0 },
    };
  caught = null;
  if (Math.hypot(f.vx, f.vy) < START) return false;
  if (g.frame) {
    cancelAnimationFrame(g.frame);
    g.frame = 0;
    const last = g.samples.at(-1)!;
    f.pend = { x: g.ax - last.x, y: g.ay - last.y };
    g.ax = last.x;
    g.ay = last.y;
  }
  const live = (el: Element | null): el is Element => !!el && el.isConnected && el.clientHeight > 0;
  const tick = (time: number): void => {
    if (flight !== f) return;
    const dt = Math.max(0, time - f.t);
    f.t = time;
    for (const [axis, prop, key] of [
      ['x', 'scrollLeft', 'vx'],
      ['y', 'scrollTop', 'vy'],
    ] as const) {
      const owed = f.pend[axis],
        pend = Math.abs(owed) < 1 ? owed : owed * 0.4;
      f.pend[axis] = owed - pend;
      if (!f[key]) {
        if (pend) scroll(f[axis], prop, pend, f.carry, axis);
        continue;
      }
      if (!live(f[axis])) {
        f[key] = 0;
        continue;
      }
      const step = glide(f[key], dt),
        got = scroll(f[axis], prop, step.d + pend, f.carry, axis) - pend;
      f[key] = Math.abs(step.d) >= 1 && !got ? 0 : step.v;
      if (Math.abs(f[key]) < END) f[key] = 0;
    }
    if (!f.vx && !f.vy && !f.pend.x && !f.pend.y) flight = null;
    else f.frame = requestAnimationFrame(tick);
  };
  flight = f;
  f.frame = requestAnimationFrame(tick);
  return true;
}
function end(e: PointerEvent, glideOn: boolean, commit = glideOn): void {
  const g = gesture;
  if (!g) return;
  gesture = null;
  if (!g.moved || !glideOn) caught = null;
  const replay = (): void => {
    if (g.menu?.target) g.menu.target.dispatchEvent(new window.MouseEvent('contextmenu', g.menu.init));
  };
  if (!g.moved) return void replay();
  unpress(g);
  if (g.held?.hasPointerCapture(g.id)) g.held.releasePointerCapture(g.id);
  if (g.mask === 2) {
    if (g.mode === 'seek') {
      swallowClick('contextmenu', 400);
      if (!g.cancelled && g.side) commit ? g.side.end() : g.side.cancel();
    } else replay();
    return;
  }
  swallowClick();
  if (g.mode === 'seek') {
    if (!g.cancelled && g.side) commit ? g.side.end() : g.side.cancel();
    return;
  }
  if (glideOn && (!g.side || g.mode === 'scroll')) fling(g, e.timeStamp);
}

export function tap(el: HTMLElement, fn: (e: MouseEvent, down: PointerEvent) => void): () => void {
  let down: PointerEvent | null = null;
  const reset = (): void => {
    down = null;
  };
  const press = (e: PointerEvent): void => {
    down =
      e.button === 0 &&
      !(e.target instanceof Element && e.target.closest('[data-nodrag]')) &&
      !(e.target === el && onScrollbar(el, e.clientX, e.clientY))
        ? e
        : null;
  };
  const click = (e: MouseEvent): void => {
    const d = down;
    down = null;
    if (d) fn(e, d);
  };
  addEventListener('pointerdown', reset, true);
  el.addEventListener('pointerdown', press);
  el.addEventListener('click', click);
  return () => {
    window.removeEventListener('pointerdown', reset, true);
    el.removeEventListener('pointerdown', press);
    el.removeEventListener('click', click);
  };
}

export function install(): void {
  addEventListener(
    'pointerdown',
    (e) => {
      if (!flight) return;
      caught = { x: flight.x, y: flight.y, vx: flight.vx, vy: flight.vy, t: e.timeStamp };
      const box = [flight.x, flight.y].filter((el): el is Element => el !== null),
        target = e.target;
      if (isMoving() && target instanceof Node && box.some((el) => el.contains(target)))
        addEventListener('pointerup', () => swallowClick(), { capture: true, once: true });
      stop();
    },
    true,
  );
  for (const type of ['wheel', 'keydown'] as const) addEventListener(type, stop, { capture: true, passive: true });
  addEventListener(
    'contextmenu',
    (e) => {
      const g = gesture;
      if (g?.mask !== 2) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const { clientX, clientY, screenX, screenY, shiftKey, ctrlKey, altKey, metaKey } = e;
      g.menu = {
        target: e.target,
        init: {
          bubbles: true,
          cancelable: true,
          composed: true,
          button: 2,
          clientX,
          clientY,
          screenX,
          screenY,
          shiftKey,
          ctrlKey,
          altKey,
          metaKey,
        },
      };
    },
    true,
  );
  addEventListener(
    'keydown',
    (e) => {
      const g = gesture;
      if (e.key !== 'Escape' || g?.mode !== 'seek' || g.cancelled || !g.side) return;
      g.cancelled = true;
      g.side.cancel();
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  document.addEventListener('pointerdown', (e) => {
    const right = e.button === 2;
    if (gesture || e.pointerType !== 'mouse' || (e.button !== 0 && !right) || !e.isPrimary || e.defaultPrevented)
      return;
    const s = right ? null : start(e);
    let side: SidewaysSession | null = null;
    if (!(e.target instanceof Element) || !e.target.closest(BLOCK))
      for (const h of sides) if ((side = h.grab(e))) break;
    if (!s && !side) return;
    gesture = {
      id: e.pointerId,
      x: s?.x ?? null,
      y: s?.y ?? null,
      side,
      mask: right ? 2 : 1,
      menu: null,
      target: e.target,
      btn: null,
      mode: null,
      cancelled: false,
      x0: e.clientX,
      y0: e.clientY,
      ax: e.clientX,
      ay: e.clientY,
      sx: steady(null, e.clientX, e.timeStamp),
      sy: steady(null, e.clientY, e.timeStamp),
      moved: false,
      held: null,
      carry: { x: 0, y: 0 },
      frame: 0,
      samples: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }],
    };
  });
  const follow = (g: Gesture, e: PointerEvent): void => {
    const raw = e.getCoalescedEvents?.() ?? [];
    for (const c of raw.length ? raw : [e]) {
      const last = g.samples.at(-1)!,
        s: PointerSample = { t: c.timeStamp, x: c.clientX, y: c.clientY };
      if (s.t > last.t) g.samples.push(s);
      else if (s.t === last.t) g.samples[g.samples.length - 1] = s;
    }
    if (g.samples.length > 512) g.samples.splice(0, 256);
    if (!g.frame) g.frame = requestAnimationFrame((time) => step(g, time));
  };
  const step = (g: Gesture, time: number): void => {
    g.frame = 0;
    const p = resample(g.samples, time),
      last = g.samples.at(-1)!;
    g.sx = steady(g.sx, p.x, time);
    g.sy = steady(g.sy, p.y, time);
    const done = p.x === last.x && p.y === last.y && Math.abs(g.sx.v - last.x) < 0.5 && Math.abs(g.sy.v - last.y) < 0.5;
    const x = done ? last.x : g.sx.v,
      y = done ? last.y : g.sy.v;
    scroll(g.x, 'scrollLeft', g.ax - x, g.carry, 'x');
    scroll(g.y, 'scrollTop', g.ay - y, g.carry, 'y');
    g.ax = x;
    g.ay = y;
    if (!done) g.frame = requestAnimationFrame((t) => step(g, t));
  };
  const scroller = (g: Gesture): Element | null => (g.x && g.y ? (g.x.contains(g.y) ? g.y : g.x) : g.x || g.y);
  const move = (e: PointerEvent): void => {
    const g = gesture;
    if (!g || e.pointerId !== g.id) return;
    if (!(e.buttons & g.mask)) return end(e, false, true);
    const dx = e.clientX - g.x0,
      dy = e.clientY - g.y0;
    if (!g.moved) {
      if (Math.abs(dx) <= SLOP && Math.abs(dy) <= SLOP) return;
      g.moved = true;
      g.held = g.side ? g.side.el : scroller(g);
      g.held?.setPointerCapture(g.id);
      g.btn = g.target instanceof Element ? g.target.closest('button') : null;
      g.btn?.classList.add('dragged');
      window.getSelection()?.removeAllRanges();
    }
    if (g.side && !g.mode) {
      const dir = direction(dx, dy);
      if (!dir) return;
      g.mode = dir === 'seek' ? 'seek' : g.side.fixed || g.mask === 2 ? 'idle' : 'scroll';
      if (g.mode === 'scroll') {
        const el = scroller(g);
        if (!el) {
          unpress(g);
          if (g.held?.hasPointerCapture(g.id)) g.held.releasePointerCapture(g.id);
          gesture = null;
          return;
        }
        g.held = el;
        el.setPointerCapture(g.id);
      }
    }
    if (g.mode === 'seek') {
      if (!g.cancelled) g.side?.move(dx, dy);
      return;
    }
    if (g.mode === 'idle') return;
    follow(g, e);
  };
  addEventListener('pointermove', move, true);
  addEventListener(
    'selectstart',
    (e) => {
      if (gesture) e.preventDefault();
    },
    true,
  );
  addEventListener(
    'pointerup',
    (e) => {
      const g = gesture;
      if (!g || e.pointerId !== g.id) return;
      if (g.moved && (!g.side || g.mode === 'scroll')) follow(g, e);
      end(e, true);
    },
    true,
  );
  addEventListener(
    'pointercancel',
    (e) => {
      if (gesture && e.pointerId === gesture.id) end(e, false);
    },
    true,
  );
  document.addEventListener(
    'lostpointercapture',
    (e) => {
      if (gesture?.moved && e.pointerId === gesture.id && e.target === gesture.held) end(e, false);
    },
    true,
  );
}
