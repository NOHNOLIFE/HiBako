import { make, fade, showing, openDialog } from './dom.ts';
import type { SideDrive } from './gesture.ts';
import type { Reveal } from '../types/bars.ts';
import type { ReelSource } from './reel.ts';
import { edgeReveal, atEdge, edgeSize, leaveWatch } from './edge.ts';
import { inUse } from './inuse.ts';
import { edgeBar, edgeSwipe, still, summon } from './gesture.ts';

const SIDE_LEAVE = 200;
export type DockSide = 'left' | 'right';

export function makeGrip(className: string): HTMLDivElement {
  const grip = make('div', className);
  grip.setAttribute('role', 'separator');
  grip.setAttribute('aria-orientation', 'vertical');
  return grip;
}

export function sideDock(side: DockSide): Record<'dock' | 'head' | 'list' | 'grip', HTMLElement> {
  const dock = make('aside', 'mv-side surf edge-bar ' + (side === 'left' ? 'sm-dock' : 'mv-side-r')),
    head = make('div', 'sm-head'),
    list = make('div', 'sm-list'),
    grip = makeGrip('mv-grip');
  dock.hidden = true;
  dock.append(head, list, grip);
  return { dock, head, list, grip };
}

function sideResize({ el, grip, side, resize }: DockableOptions): () => boolean {
  const direction = side === 'right' ? -1 : 1;
  let start: { x: number; width: number } | null = null,
    moved = false;
  grip.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    start = { x: e.clientX, width: el.offsetWidth };
    moved = false;
    grip.setPointerCapture(e.pointerId);
  };
  grip.onpointermove = (e) => {
    if (!start || !grip.hasPointerCapture(e.pointerId)) return;
    moved ||= e.clientX !== start.x;
    if (moved) resize(start.width + (e.clientX - start.x) * direction, false);
  };
  grip.onlostpointercapture = () => {
    if (start && moved) resize(el.offsetWidth, true);
    start = null;
  };
  return () => !!start;
}

export interface SideEdgeOptions {
  el: HTMLElement;
  side: DockSide;
  pinned(): boolean;
  can(): boolean;
  hover(): boolean;
  hold?(): boolean;
  float(open: boolean): void;
  resizing(): boolean;
  label(): string;
  full?: { can(): boolean; open(): void };
  reel(): ReelSource | null;
  signal?: AbortSignal;
}
export interface SideEdge {
  reveal(open: boolean, how?: Reveal): void;
}

function sideDrive(el: HTMLElement, side: DockSide, reveal: SideEdge['reveal']): SideDrive {
  const sign = side === 'left' ? -1 : 1;
  let width = 0,
    gen = 0;
  const clear = (): void => {
    el.style.translate = '';
    el.style.transition = '';
  };
  return {
    begin() {
      gen++;
      clear();
      reveal(true, 'drag');
      for (const a of el.getAnimations()) a.finish();
      const box = el.getBoundingClientRect();
      width = side === 'left' ? box.right : innerWidth - box.left;
      el.style.transition = 'none';
      el.style.translate = sign * width + 'px 0';
      return width;
    },
    to(visible) {
      el.style.translate = sign * (width - visible) + 'px 0';
    },
    end(open) {
      const g = gen;
      if (open) {
        el.style.transition = 'translate var(--edge-dur) var(--edge-ease)';
        el.style.translate = '0px 0';
        setTimeout(() => gen === g && clear(), 320);
        return;
      }
      el.style.transition = '';
      el.style.translate = sign * width + 'px 0';
      reveal(false, 'drag');
      setTimeout(() => gen === g && el.hidden && clear(), 520);
    },
  };
}

export function sideEdge(o: SideEdgeOptions): SideEdge {
  const { el, side, signal } = o;
  let by: Reveal | null = null;
  const reveal: SideEdge['reveal'] = (open, how = 'tap') => {
    by = open ? how : null;
    o.float(open);
  };
  edgeReveal({
    side,
    allow: () => !o.pinned() && !showing(el) && o.can() && o.hover(),
    open: () => reveal(true, 'hover'),
    signal,
  });
  const free = (): boolean => by === 'hover' && !o.pinned() && !o.resizing() && !o.hold?.();
  const leaving = leaveWatch({
    leave: SIDE_LEAVE,
    inside: (e) => e.type === 'pointermove' && (atEdge(side, e) || (e.target instanceof Node && el.contains(e.target))),
    idle: () => free() && !inUse(el),
    close: () => reveal(false),
  });
  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'mouse' && free() && showing(el)) leaving.watch(e);
    },
    { signal },
  );
  el.addEventListener('pointerleave', (e) => free() && leaving.watch(e), { signal });
  signal?.addEventListener('abort', leaving.stay);
  edgeBar(
    {
      side,
      el,
      shown: () => showing(el),
      pinned: o.pinned,
      can: () => !o.pinned() && o.can(),
      hover: o.hover,
      hold: () => o.resizing() || !!o.hold?.(),
      show: (on, how) => reveal(on, how),
      label: o.label,
      drive: sideDrive(el, side, reveal),
      canFull: o.full?.can,
      full: o.full?.open,
    },
    signal,
  );
  edgeSwipe(
    {
      side,
      enabled: () => !o.pinned() && !showing(el) && o.can(),
      labels: side === 'left' ? ['edgePrevMark', 'edgeNextMark'] : ['edgePrevFile', 'edgeNextFile'],
      reel: o.reel,
    },
    signal,
  );
  return { reveal };
}

export interface DockableOptions extends Omit<SideEdgeOptions, 'pinned' | 'float' | 'resizing'> {
  grip: HTMLElement;
  resize(width: number, done: boolean): void;
  pinned: boolean;
  returnFocus?: HTMLElement;
  changed(open: boolean, pinned: boolean): void;
}
export interface Dockable {
  pinned(): boolean;
  open(): boolean;
  pin(on: boolean): void;
  float(open: boolean): void;
  reveal(open: boolean, how?: Reveal): void;
}
let front: { el: HTMLElement; fit(): void } | null = null;

export function dockable(o: DockableOptions): Dockable {
  const { el, changed } = o;
  let pinned = o.pinned;
  const resizing = sideResize(o);
  const fit = (): void => {
    const other = front?.el;
    if (!other || other === el || pinned || !showing(el) || !showing(other) || resizing() || o.hold?.()) return;
    if (other.closest('.page-away')) return;
    if (innerWidth - el.offsetWidth - other.offsetWidth < 2 * edgeSize(o.side)) float(false);
  };
  const apply = (open: boolean, immediate = false) => {
    if (!open && el.contains(document.activeElement) && !openDialog()) o.returnFocus?.focus({ preventScroll: true });
    el.classList.toggle('floating', !pinned);
    el.classList.toggle('pinned', pinned);
    if (!open && immediate) still(el, () => (el.hidden = true), !el.hidden);
    else fade(el, open);
    changed(open, pinned);
    if (open && !pinned) {
      const previous = front;
      front = { el, fit };
      previous?.fit();
    } else if (front?.el === el) front = null;
  };
  const float = (open: boolean) => {
    if (!pinned && open !== showing(el) && (!open || summon(true))) apply(open);
  };
  const pin = (on: boolean) => {
    pinned = on;
    apply(on, true);
  };
  window.addEventListener('resize', fit, { signal: o.signal });
  const edge = sideEdge({
    ...o,
    pinned: () => pinned,
    can: () => !openDialog() && o.can(),
    float,
    resizing,
  });
  pin(pinned);
  return { pinned: () => pinned, open: () => showing(el), pin, float, reveal: edge.reveal };
}
