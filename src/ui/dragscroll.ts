import { lockAxis, slopOf } from '../core/press.ts';
import type { PointerSample } from '../core/fling.ts';
import { swallowClick } from './press.ts';
import { sampleOf, slider } from './slide.ts';
import type { Hold, Track } from './slide.ts';

export interface SidewaysSession {
  el: Element;
  fixed?: boolean;
  track?: Track;
  move(dx: number, dy: number): void;
  end(): void;
  cancel(): void;
}
export interface SidewaysHandler {
  grab(e: PointerEvent): SidewaysSession | null;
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
  wait: boolean;
  from: PointerSample;
  hold: Hold;
  moved: boolean;
  held: Element | null;
}

const CONTROL = [
  'input',
  'textarea',
  'select',
  'option',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="slider"]',
  '[role="scrollbar"]',
  '[role="separator"]',
  '[role="textbox"]',
  '[role="spinbutton"]',
  'progress',
  'meter',
].join(',');
const BLOCK = CONTROL + ',a[href],[data-nodrag]';
const SCROLLS = /^(auto|scroll|overlay)$/;
let gesture: Gesture | null = null;
const slides = slider();
export const stop = slides.stop,
  hold = slides.hold;
const sides: SidewaysHandler[] = [];
export function sideways(handler: SidewaysHandler, signal?: AbortSignal): void {
  sides.push(handler);
  signal?.addEventListener('abort', () => sides.splice(sides.indexOf(handler), 1), { once: true });
}
let defers: ((e: PointerEvent) => boolean) | null = null;
export function defer(pred: ((e: PointerEvent) => boolean) | null): void {
  defers = pred;
}
export function settle(id: number, take: boolean): void {
  const g = gesture;
  if (!g || g.id !== id) return;
  g.wait = false;
  if (!take) return;
  g.hold.drop();
  unpress(g);
  if (g.held?.hasPointerCapture(g.id)) g.held.releasePointerCapture(g.id);
  gesture = null;
}

export const dragging = (): boolean => slides.moving || !!gesture?.moved;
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
const inner = ({ x, y }: Pick<Gesture, 'x' | 'y'>): Element | null => (x && y ? (x.contains(y) ? y : x) : x || y);
function ours(el: Element | null, box: Element): boolean {
  for (; el; el = el === box ? null : el.parentElement) if (css(el).touchAction === 'pinch-zoom') return true;
  return false;
}
export function onScrollbar(el: Element, x: number, y: number): boolean {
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
  const t = e.target,
    mouse = e.pointerType === 'mouse';
  if (!(t instanceof Element) || t.closest(mouse ? BLOCK : CONTROL)) return null;
  const { x, y } = scrollers(t);
  if (!x && !y) return null;
  if (onScrollbar(t, e.clientX, e.clientY)) return null;
  if (!mouse) return ours(t, inner({ x, y })!) ? { x, y } : null;
  const outer = (x && y ? (x.contains(y) ? x : y) : x || y)!;
  for (let el: Element | null = t; el && el !== outer.parentElement; el = el.parentElement) {
    if ((el instanceof HTMLElement && el.draggable) || /resize$/.test(css(el).cursor)) return null;
  }
  return onText(t, e.clientX, e.clientY) ? null : { x, y };
}
export function track<T extends Element | null>(el: T, prop: 'scrollLeft' | 'scrollTop'): Track | (T & null) {
  let carry = 0;
  return (
    el && {
      el,
      by(d) {
        const want = d + carry,
          before = el[prop];
        el[prop] = before + want;
        const got = el[prop] - before;
        carry = Math.abs(want - got) < 1 ? want - got : 0;
        return got;
      },
    }
  );
}
const sliding = (g: Gesture): boolean => !g.side || g.mode === 'scroll' || (g.mode === 'seek' && !!g.side.track);
function end(e: PointerEvent, glideOn: boolean, commit = glideOn): void {
  const g = gesture;
  if (!g) return;
  gesture = null;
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
  }
  if (glideOn && sliding(g)) g.hold.end(e);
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
      const { target } = e;
      if (target instanceof Element && target.closest('.edge-hot, .reel')) return;
      const box = slides.catch(e.timeStamp);
      if (target instanceof Node && box.some((el) => el.contains(target)))
        addEventListener('pointerup', () => swallowClick(), { capture: true, once: true });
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
    if (gesture && !e.isPrimary) return end(e, false);
    if (gesture || (e.button !== 0 && !right) || !e.isPrimary || e.defaultPrevented) return;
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
      wait: !right && !!defers?.(e),
      from: sampleOf(e),
      hold: hold(sampleOf(e), { x: track(s?.x ?? null, 'scrollLeft'), y: track(s?.y ?? null, 'scrollTop') }),
      moved: false,
      held: null,
    };
  });
  const move = (e: PointerEvent): void => {
    const g = gesture;
    if (!g || e.pointerId !== g.id) return;
    if (!(e.buttons & g.mask)) return end(e, false, true);
    if (g.wait) return;
    const dx = e.clientX - g.from.x,
      dy = e.clientY - g.from.y;
    if (!g.moved) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) <= slopOf(e.pointerType)) return;
      g.moved = true;
      g.held = g.side ? g.side.el : inner(g);
      g.held?.setPointerCapture(g.id);
      g.btn = g.target instanceof Element ? g.target.closest('button') : null;
      g.btn?.classList.add('dragged');
      window.getSelection()?.removeAllRanges();
    }
    if (g.side && !g.mode) {
      const axis = lockAxis(dx, dy, slopOf(e.pointerType));
      if (!axis) return;
      g.mode = axis === 'x' ? 'seek' : g.side.fixed || g.mask === 2 ? 'idle' : 'scroll';
      if (g.mode === 'scroll') {
        const el = inner(g);
        if (!el) {
          unpress(g);
          if (g.held?.hasPointerCapture(g.id)) g.held.releasePointerCapture(g.id);
          gesture = null;
          return;
        }
        g.held = el;
        el.setPointerCapture(g.id);
      } else if (g.mode === 'seek' && g.side.track) g.hold = hold(g.from, { x: g.side.track });
    }
    if (g.mode === 'seek') {
      if (!g.cancelled) g.side?.move(dx, dy);
    }
    if (sliding(g)) g.hold.add(e);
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
