import { afterMotion, make } from './dom.ts';
import { onScrollbar } from './dragscroll.ts';
import { swallowClick } from './press.ts';

export const TURN_WAIT = 150,
  TURN_SHOW = 180,
  TURN_HOLD = 1000,
  TURN_PULL = 112,
  EDGE_REST = 300;

export interface TurnCue {
  d: number;
  update(f: number): void;
  end(commit?: boolean): boolean;
}
export interface TurnTarget {
  name(el: HTMLElement): void;
  cover(el: HTMLElement): void;
}

let edge: HTMLElement | null = null;
export const edgeNode = (): HTMLElement | null => edge;
export function clearEdge(keepRelease = false): void {
  if (keepRelease && edge?.classList.contains('released')) return;
  edge?.remove();
  edge = null;
}
export function edgeCue(axis: 'x' | 'y', d: number, kind: string): HTMLElement {
  clearEdge();
  const node = make('div', 'turn-cue ' + kind);
  node.dataset.side = axis === 'x' ? (d > 0 ? 'right' : 'left') : d > 0 ? 'bottom' : 'top';
  document.body.append(node);
  edge = node;
  return node;
}
export function leaveEdge(node: HTMLElement, commit = false): void {
  if (node !== edge) return;
  node.classList.add(commit ? 'released' : 'leaving');
  void afterMotion(node).then(() => {
    if (edge === node) clearEdge();
  });
}
export function limitCue(
  axis: 'x' | 'y',
  d: number,
  free: boolean,
  start: number,
  end: number,
  limit: string,
  held = false,
): void {
  if (!free || edge?.dataset.limit === limit || end <= start) return;
  const node = edgeCue(axis, d, 'pan-limit');
  node.dataset.limit = limit;
  if (held) holdLimit(true);
  node.style.setProperty('--center', (start + end) / 2 + 'px');
  node.style.width = end - start + 'px';
  setTimeout(() => {
    if (edge !== node) return;
    if (node.classList.contains('held')) node.classList.add('settled');
    else clearEdge();
  }, 650);
}
export function holdLimit(on: boolean): void {
  if (!edge?.classList.contains('pan-limit')) return;
  edge.classList.toggle('held', on);
  if (!on && edge.classList.contains('settled')) leaveEdge(edge);
}
export function targetCue(d: number, target: TurnTarget | null, none: string): HTMLElement {
  const node = edgeCue('y', d, target ? 'book-turn' : 'turn-limit');
  if (!target) node.append(make('span', '', none));
  else {
    const cover = make('div', 'turn-cover'),
      name = make('strong');
    target.cover(cover);
    target.name(name);
    node.append(cover, name);
  }
  return node;
}
export function bindCue(node: HTMLElement, d: number, can: boolean, go: () => void, valid?: () => boolean): TurnCue {
  let ready = false;
  return {
    d,
    update(f) {
      const v = Math.min(1, Math.max(0, f));
      ready = v === 1 && can;
      node.classList.toggle('ready', ready);
      node.style.setProperty('--pull', String(v));
    },
    end(commit = false) {
      const ok = commit && ready && node.isConnected && (!valid || valid());
      if (!ok) node.classList.remove('ready');
      leaveEdge(node, ok);
      if (ok) go();
      return ok;
    },
  };
}
export function turnCue(
  d: number,
  target: TurnTarget | null,
  none: string,
  go: () => void,
  valid?: () => boolean,
): TurnCue {
  return bindCue(targetCue(d, target, none), d, !!target, go, valid);
}
export function holdTurn(open: () => TurnCue) {
  let at: number | null = null,
    cue: TurnCue | null = null;
  return {
    tick(now: number): boolean {
      at ??= now;
      const elapsed = now - at;
      if (elapsed < TURN_WAIT) return true;
      cue ??= open();
      const f = (elapsed - TURN_WAIT - TURN_SHOW) / TURN_HOLD;
      cue.update(f);
      if (f < 1) return true;
      cue.end(true);
      cue = null;
      return false;
    },
    stop(): void {
      cue?.end();
      cue = null;
      at = null;
    },
  };
}

export interface PullStart {
  top: number;
  max: number | (() => number);
  live?(): boolean;
  commit?(d: number): void;
}
const NO_PULL = '[data-nodrag],button,a[href],input,textarea,select,[contenteditable]';
export function pullTurn(
  el: HTMLElement,
  o: { start(target: Element): PullStart | null; cue(d: 1 | -1): TurnCue },
  signal?: AbortSignal,
): void {
  let s: (PullStart & { x: number; y: number; side: number; ptr: boolean; pulled: boolean; rested: boolean }) | null =
      null,
    pull: TurnCue | null = null,
    scrolled = -Infinity;
  el.addEventListener('scroll', () => (scrolled = performance.now()), { capture: true, passive: true, signal });
  function end(commit: boolean): void {
    if (commit && s?.ptr && s.pulled) swallowClick();
    const ok = commit && !!s && s.live?.() !== false;
    if (ok && pull) s!.commit?.(pull.d);
    pull?.end(ok);
    pull = null;
    s = null;
  }
  function begin(e: Event, p: MouseEvent | Touch, ptr: boolean): void {
    end(false);
    const t = e.target instanceof Element ? e.target : null;
    if (e.defaultPrevented || !t || t.closest(NO_PULL) || onScrollbar(t, p.clientX, p.clientY)) return;
    const at = o.start(t);
    if (at)
      s = {
        ...at,
        x: p.clientX,
        y: p.clientY,
        side: 0,
        ptr,
        pulled: false,
        rested: performance.now() - scrolled > EDGE_REST,
      };
  }
  function move(p: MouseEvent | Touch): void {
    if (!s) return;
    const delta = s.y - p.clientY;
    if (s.live?.() === false || (Math.abs(p.clientX - s.x) > Math.max(8, Math.abs(delta)) && !pull)) return end(false);
    const d = delta > 0 ? 1 : -1,
      max = typeof s.max === 'function' ? s.max() : s.max,
      excess = d > 0 ? delta - (max - s.top) : -delta - s.top;
    if (excess <= (pull ? 0 : 8) || (s.side && s.side !== d)) {
      pull?.end();
      pull = null;
      return;
    }
    const first = !s.side;
    s.side = d;
    s.pulled = true;
    if (max > 1 && !(s.rested && (d > 0 ? s.top >= max - 1 : s.top <= 1))) {
      const r = el.getBoundingClientRect();
      if (first) limitCue('y', d, true, r.left, r.right, 'pull:' + d);
      return;
    }
    pull ??= o.cue(d);
    pull.update(excess / TURN_PULL);
  }
  const on = { signal },
    calm = { passive: true, signal };
  el.addEventListener('pointerdown', (e) => e.pointerType !== 'touch' && !e.button && begin(e, e, true), on);
  addEventListener(
    'pointermove',
    (e) => {
      if (!s || e.pointerType === 'touch') return;
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) return end(false);
      move(e);
    },
    on,
  );
  addEventListener('pointerup', (e) => e.pointerType !== 'touch' && end(true), on);
  addEventListener('pointercancel', (e) => e.pointerType !== 'touch' && end(false), on);
  el.addEventListener('touchstart', (e) => (e.touches.length === 1 ? begin(e, e.touches[0], false) : end(false)), calm);
  el.addEventListener('touchmove', (e) => e.touches.length === 1 && move(e.touches[0]), calm);
  el.addEventListener('touchend', () => end(true), on);
  el.addEventListener('touchcancel', () => end(false), on);
  addEventListener('blur', () => end(false), on);
}
