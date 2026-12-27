import { icon } from './dom.ts';

export type NewWindowKind = 'window' | 'deck';
export interface NewWindowHit {
  el?: Element | null;
  kind?: NewWindowKind;
  run: () => void;
}
export type NewWindowResult = (() => void) | NewWindowHit | null | undefined;
export type NewWindowResolver = (target: Element, e: MouseEvent | null) => NewWindowResult;

const SVG_NS = 'http://www.w3.org/2000/svg';
const CLIPS = /^(hidden|clip|auto|scroll|overlay)$/;

const resolvers: NewWindowResolver[] = [];
let cloneAction: (() => void) | null = null;
let installed = false;

export const isMiddleClick = (e: MouseEvent): boolean =>
  e.button === 1 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;

export const isCtrlMiddleClick = (e: MouseEvent): boolean =>
  e.button === 1 && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey;

export const isNewWindowClick = (e: MouseEvent): boolean =>
  e.button === 0 && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey;

interface ResolvedHit {
  el: Element;
  kind: NewWindowKind;
  run: () => void;
}

function resolve(target: Element | null, e: MouseEvent | null): ResolvedHit | null {
  if (!target || target.closest('.multi')) return null;
  for (let i = resolvers.length - 1; i >= 0; i--) {
    const res = resolvers[i](target, e);
    if (!res) continue;
    if (typeof res === 'function') return { el: target, kind: 'window', run: res };
    return { el: res.el ?? target, kind: res.kind ?? 'window', run: res.run };
  }
  return null;
}

let veil: HTMLDivElement | null = null,
  svg: SVGSVGElement | null = null,
  fillRect: SVGRectElement | null = null,
  ringRect: SVGRectElement | null = null,
  badge: HTMLSpanElement | null = null,
  badgeKind: NewWindowKind | null = null,
  shown = false,
  modOn = false,
  hasPointer = false,
  lastX = -1,
  lastY = -1,
  frame = 0;

function ensureVeil(): HTMLDivElement {
  if (veil) return veil;
  veil = document.createElement('div');
  veil.className = 'nw-veil';
  veil.setAttribute('popover', 'manual');
  veil.setAttribute('aria-hidden', 'true');
  svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'nw-svg');
  fillRect = document.createElementNS(SVG_NS, 'rect');
  fillRect.setAttribute('class', 'nw-fill');
  ringRect = document.createElementNS(SVG_NS, 'rect');
  ringRect.setAttribute('class', 'nw-ring');
  svg.append(fillRect, ringRect);
  badge = document.createElement('span');
  badge.className = 'nw-badge';
  veil.append(svg, badge);
  document.body.append(veil);
  return veil;
}

function hideVeil(): void {
  if (frame) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  if (!shown || !veil) return;
  shown = false;
  try {
    veil.hidePopover();
  } catch {}
}

function visibleRect(el: Element): { left: number; top: number; right: number; bottom: number } {
  const r = el.getBoundingClientRect();
  let left = r.left,
    top = r.top,
    right = r.right,
    bottom = r.bottom;
  let cur: Element | null = el;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const cs = getComputedStyle(cur);
    if (cs.position === 'fixed' || cur.tagName === 'DIALOG' || cur.matches(':popover-open')) break;
    const p: HTMLElement | null = cur.parentElement;
    if (!p || p === document.body || p === document.documentElement) break;
    const s = getComputedStyle(p);
    const cx = CLIPS.test(s.overflowX),
      cy = CLIPS.test(s.overflowY);
    if (cx || cy) {
      const cr = p.getBoundingClientRect();
      if (cx) {
        const cl = cr.left + p.clientLeft,
          cr2 = cl + p.clientWidth;
        if (cl > left) left = cl;
        if (cr2 < right) right = cr2;
      }
      if (cy) {
        const ct = cr.top + p.clientTop,
          cb = ct + p.clientHeight;
        if (ct > top) top = ct;
        if (cb < bottom) bottom = cb;
      }
    }
    cur = p;
  }
  return {
    left: Math.max(0, left),
    top: Math.max(0, top),
    right: Math.min(innerWidth, right),
    bottom: Math.min(innerHeight, bottom),
  };
}

function showVeil(el: Element, kind: NewWindowKind, lift = false): void {
  const vis = visibleRect(el);
  const l = Math.round(vis.left),
    t = Math.round(vis.top),
    r2 = Math.round(vis.right),
    b2 = Math.round(vis.bottom),
    w = r2 - l,
    h = b2 - t;
  if (w < 8 || h < 8) return hideVeil();

  const v = ensureVeil();
  v.style.left = l + 'px';
  v.style.top = t + 'px';
  v.style.width = w + 'px';
  v.style.height = h + 'px';
  const compact = w < 64 || h < 44;
  v.dataset.compact = compact ? (l >= 10 && t >= 10 ? 'out' : 'in') : '0';
  v.dataset.kind = kind;

  const rawRadius = parseFloat(getComputedStyle(el).borderRadius) || 0;
  const rx = Math.max(0, Math.min(Math.round(rawRadius), Math.floor(Math.min(w, h) / 2), 18));
  svg!.setAttribute('viewBox', `0 0 ${w} ${h}`);
  for (const rect of [fillRect!, ringRect!]) {
    rect.setAttribute('x', '1');
    rect.setAttribute('y', '1');
    rect.setAttribute('width', String(Math.max(0, w - 2)));
    rect.setAttribute('height', String(Math.max(0, h - 2)));
    rect.setAttribute('rx', String(rx));
    rect.setAttribute('ry', String(rx));
  }
  if (badgeKind !== kind) {
    badgeKind = kind;
    badge!.replaceChildren(icon(kind === 'deck' ? 'deck' : 'clone'));
  }
  try {
    if (lift && shown) v.hidePopover();
    if (!shown || lift) v.showPopover();
    shown = true;
  } catch {}
}

function paint(lift = false): void {
  frame = 0;
  if (!modOn || !hasPointer) return hideVeil();
  const target = document.elementFromPoint(lastX, lastY);
  const hit = resolve(target, null);
  if (!hit || !hit.el.isConnected) return hideVeil();
  showVeil(hit.el, hit.kind, lift);
}

function schedule(lift = false): void {
  if (!modOn || !hasPointer) return hideVeil();
  if (lift) {
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    paint(true);
    return;
  }
  frame ||= requestAnimationFrame(() => paint(false));
}

function ensureInstalled(): void {
  if (installed) return;
  installed = true;
  document.addEventListener(
    'mousedown',
    (e) => {
      if (isCtrlMiddleClick(e) && cloneAction) {
        e.preventDefault();
        return;
      }
      if (isMiddleClick(e) && resolve(e.target instanceof Element ? e.target : null, e)) e.preventDefault();
    },
    true,
  );
  document.addEventListener(
    'auxclick',
    (e) => {
      if (isCtrlMiddleClick(e) && cloneAction) {
        e.preventDefault();
        e.stopImmediatePropagation();
        hideVeil();
        cloneAction();
        return;
      }
      if (!isMiddleClick(e)) return;
      const hit = resolve(e.target instanceof Element ? e.target : null, e);
      if (!hit) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      hit.run();
    },
    true,
  );
  document.addEventListener(
    'click',
    (e) => {
      if (!isNewWindowClick(e)) return;
      const hit = resolve(e.target instanceof Element ? e.target : null, e);
      if (!hit) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      hideVeil();
      hit.run();
    },
    true,
  );
  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      hasPointer = true;
      lastX = e.clientX;
      lastY = e.clientY;
      const want = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.buttons === 0;
      if (want !== modOn) modOn = want;
      if (modOn) schedule();
      else if (shown) hideVeil();
    },
    { passive: true, capture: true },
  );
  document.addEventListener(
    'pointerleave',
    () => {
      hasPointer = false;
      hideVeil();
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Control' || e.key === 'Meta') {
        modOn = !e.shiftKey && !e.altKey;
        if (modOn) schedule();
        else hideVeil();
      } else if (e.key === 'Shift' || e.key === 'Alt' || e.key === 'Escape') {
        modOn = false;
        hideVeil();
      }
    },
    true,
  );
  window.addEventListener(
    'keyup',
    (e) => {
      if (e.key === 'Control' || e.key === 'Meta' || (!e.ctrlKey && !e.metaKey)) {
        modOn = false;
        hideVeil();
      }
    },
    true,
  );
  window.addEventListener(
    'scroll',
    () => {
      if (shown) schedule();
    },
    { passive: true, capture: true },
  );
  document.addEventListener(
    'animationend',
    () => {
      if (shown) schedule();
    },
    true,
  );
  document.addEventListener(
    'toggle',
    (e) => {
      if (shown && e.target !== veil && (e as ToggleEvent).newState === 'open') schedule(true);
    },
    true,
  );
  window.addEventListener('blur', () => {
    modOn = false;
    hideVeil();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      modOn = false;
      hideVeil();
    }
  });
}

export function onNewWindow(resolver: NewWindowResolver): () => void {
  ensureInstalled();
  resolvers.push(resolver);
  return () => {
    const i = resolvers.indexOf(resolver);
    if (i >= 0) resolvers.splice(i, 1);
  };
}

export function onCloneWindow(action: () => void): void {
  ensureInstalled();
  cloneAction = action;
}
