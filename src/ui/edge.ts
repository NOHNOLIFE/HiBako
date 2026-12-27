import { hoverGate } from './hoverintent.ts';
export type EdgeSide = 'left' | 'right' | 'top' | 'bottom';
export interface EdgeBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export interface EdgeRevealOptions {
  side: EdgeSide;
  allow: () => boolean;
  open: () => void;
  signal?: AbortSignal;
}
export interface LeaveWatchOptions {
  leave: number;
  inside: (e: PointerEvent) => boolean;
  idle: () => boolean;
  close: () => void;
}
export const EDGE = 48,
  EDGE_BOTTOM = 72,
  CONTROLS = 'button, a[href], input, select, textarea, [role="slider"], .mv-tbox, .mv-cover, .mv-head, .mv-go';
const sizes: Record<EdgeSide, number> = { left: EDGE, right: EDGE, top: EDGE, bottom: EDGE_BOTTOM };
let measured = false;
function measure(): void {
  measured = true;
  const style = getComputedStyle(document.documentElement),
    px = (name: string, fallback: number): number => parseFloat(style.getPropertyValue(name)) || fallback;
  sizes.left = sizes.right = px('--edge-hot', EDGE);
  sizes.top = px('--edge-hot-t', EDGE);
  sizes.bottom = px('--edge-hot-b', EDGE_BOTTOM);
}
addEventListener('resize', () => (measured = false));
matchMedia('(pointer: coarse)').addEventListener('change', () => (measured = false));
export function edgeSize(side: EdgeSide): number {
  if (!measured) measure();
  return sizes[side];
}
export const atEdge = (side: EdgeSide, e: PointerEvent | MouseEvent, inset = 0, box: EdgeBox | null = null): boolean =>
  !(e.target instanceof Element && e.target.closest(CONTROLS)) && inBand(side, e.clientX, e.clientY, inset, box);
export const inBand = (side: EdgeSide, x: number, y: number, inset = 0, box: EdgeBox | null = null): boolean =>
  side === 'left'
    ? x - (box?.left ?? 0) < edgeSize('left')
    : side === 'right'
      ? (box?.right ?? innerWidth) - x <= edgeSize('right')
      : side === 'top'
        ? y - (box?.top ?? 0) - inset < edgeSize('top')
        : (box?.bottom ?? innerHeight) - y <= edgeSize('bottom');
export function hotSide(target: EventTarget | null): EdgeSide | null {
  if (!(target instanceof HTMLElement)) return null;
  const el = target.classList.contains('edge-cue') ? target.parentElement : target;
  return el?.classList.contains('edge-hot') && !el.hidden ? (el.dataset.side as EdgeSide) : null;
}

export function edgeReveal({ side, allow, open, signal }: EdgeRevealOptions): void {
  const gate = hoverGate(() => allow() && open());
  window.addEventListener('pointerdown', gate.stop, { capture: true, signal });
  document.addEventListener(
    'pointermove',
    (e) => {
      const hit = e.pointerType === 'mouse' && !e.buttons && hotSide(e.target) === side && allow();
      if (hit) gate.arm((e.target as Element).closest('.edge-hot')!, { moved: true });
      else gate.stop();
    },
    { signal },
  );
  document.addEventListener(
    'pointerout',
    (e) => {
      if (!e.relatedTarget) gate.stop();
    },
    { signal },
  );
  signal?.addEventListener('abort', gate.stop);
}

export function leaveWatch({ leave, inside, idle, close }: LeaveWatchOptions): {
  stay: () => void;
  watch: (e: PointerEvent) => void;
} {
  let timer = 0;
  const stay = (): void => {
    clearTimeout(timer);
    timer = 0;
  };
  return {
    stay,
    watch(e: PointerEvent) {
      if (inside(e)) return stay();
      timer ||= setTimeout(() => {
        timer = 0;
        if (idle()) close();
      }, leave);
    },
  };
}
