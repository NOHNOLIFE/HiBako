import type { EdgeSide } from './edge.ts';
import type { Axis } from '../core/press.ts';
import type { PointerSample } from '../core/fling.ts';
import type { ReelSource } from './reel.ts';
import type { PageId } from '../types/route.ts';
import type { Reveal } from '../types/bars.ts';
import { t } from '../core/locale.ts';
import { isTyping } from './keyfocus.ts';
import { hideTip } from './tooltip.ts';
import { edgeSize, hotSide, CONTROLS } from './edge.ts';
import { defer, settle, onScrollbar } from './dragscroll.ts';
import { pressHeld, swallowClick } from './press.ts';
import { afterMotion, floating, icon, make, openDialog } from './dom.ts';
import { afterRest, inUse } from './inuse.ts';
import { openPopovers } from './noticelayer.ts';
import { closeReel, reelDrag } from './reel.ts';
import { record, sampleOf } from './slide.ts';
import { velocity } from '../core/fling.ts';
import { cancelAt, cancelled, settles, rubber } from '../core/edgegesture.ts';
import { lockAxis, slopOf } from '../core/press.ts';

export interface SideDrive {
  begin(): number;
  to(visible: number): void;
  end(open: boolean): void;
}
export interface EdgeBar {
  side: EdgeSide;
  el?: HTMLElement | null;
  shown(): boolean;
  pinned?(): boolean;
  can(): boolean;
  hover?(): boolean;
  hold?(): boolean;
  show(on: boolean, how: Reveal): void;
  label(): string;
  from?(page: PageId | null): void;
  drive?: SideDrive;
  canFull?(): boolean;
  full?(): void;
}
export interface EdgeSwipe {
  side: EdgeSide;
  enabled(): boolean;
  labels?: readonly [string, string];
  reel(): ReelSource | null;
}

const SIDES: readonly EdgeSide[] = ['left', 'right', 'top', 'bottom'],
  bars: EdgeBar[] = [],
  swipes: EdgeSwipe[] = [];
const barsOf = (side: EdgeSide): EdgeBar[] => bars.filter((b) => b.side === side),
  swipesOf = (side: EdgeSide): EdgeSwipe[] => swipes.filter((s) => s.side === side && s.enabled()),
  loose = (b: EdgeBar): boolean => (b.el ? floating(b.el) : b.shown()) && !b.pinned?.(),
  lateral = (b: EdgeBar): boolean => b.side === 'left' || b.side === 'right',
  shownOn = (side: EdgeSide): boolean => barsOf(side).some((b) => b.shown() && b.can()),
  hoverOn = (side: EdgeSide): boolean => barsOf(side).some((b) => b.can() && b.hover?.()),
  tappable = (side: EdgeSide): EdgeBar | null => barsOf(side).find((b) => !b.shown() && b.can()) ?? null;

const zones = new Map<EdgeSide, HTMLElement>();
let ready = false,
  watcher: MutationObserver | null = null;
let visible: EdgeSide | null = null;
const BRIEF = 1600;
let brief: (() => void) | undefined;
let called: EdgeBar[] = [];
const front = (sides: boolean): boolean => document.documentElement.classList.toggle('bars-front', !sides);
export function summon(sides: boolean): boolean {
  const others = bars.filter((b) => lateral(b) !== sides && loose(b));
  if (others.some((b) => b.hold?.())) return false;
  for (const b of others) b.show(false, 'out');
  front(sides);
  return true;
}
export function still(el: HTMLElement, run: () => void, on = true): void {
  if (!on) return run();
  el.classList.add('still');
  run();
  void el.offsetWidth;
  el.classList.remove('still');
}
export function edgePage(from?: PageId): void {
  cancelPress();
  closeReel();
  showCue(null);
  for (const bar of bars) if (bar.el?.closest('[inert]') && loose(bar)) bar.show(false, 'out');
  if (from) {
    called = (['top', 'bottom'] as const).flatMap((side) => {
      const bar = barsOf(side).find((b) => b.el && b.can());
      if (!bar || bar.pinned?.()) return [];
      if (bar.shown()) bar.show(true, 'tap');
      else {
        bar.from?.(from);
        bar.show(true, 'tap');
        void bar.el!.offsetWidth;
        bar.from?.(null);
      }
      return bar;
    });
    brief?.();
    brief = afterRest(BRIEF, () => {
      if (called.length) front(true);
      for (const bar of called.splice(0)) {
        kept.delete(bar);
        if (!bar.el!.isConnected || !loose(bar)) continue;
        const el = bar.el!,
          busy = !!bar.hold?.() || inUse(el) || el.matches(':has(input:focus)') || openPopovers(el).length > 0;
        bar.show(busy, busy ? 'hover' : 'auto');
      }
    });
  }
  edgeRefresh();
}
function showCue(side: EdgeSide | null, down = false, mouse = true): void {
  if (side && !down && hoverOn(side)) side = null;
  if (visible === side) {
    if (down && side) zones.get(side)!.firstElementChild!.classList.add('is-down');
    return;
  }
  if (visible) {
    zones.get(visible)!.firstElementChild!.setAttribute('hidden', '');
  }
  visible = side;
  if (!side) return;
  const el = zones.get(side)!.firstElementChild as HTMLElement,
    help = el.nextElementSibling as HTMLElement,
    bar = tappable(side),
    label = bar?.label() ?? '';
  let lean = 0;
  el.hidden = false;
  el.classList.toggle('is-down', down);
  el.classList.remove('is-held');
  el.replaceChildren(icon('tap'));
  const act = (dir: EdgeSide | 'tap', name: string, sign: SVGElement): void => {
    const row = make('span', 'edge-act');
    row.dataset.dir = dir;
    row.append(sign, make('span', '', name));
    help.append(row);
  };
  help.replaceChildren();
  act('tap', label, icon('tap'));
  const hint = (dir: EdgeSide, action?: string | null) => {
    if (!action) return;
    const arrow = make('span', 'edge-arrow');
    arrow.dataset.dir = dir;
    arrow.append(icon('chevron-down'));
    el.append(arrow);
    act(dir, action, icon('chevron-down'));
    lean += dir === 'bottom' ? 1 : dir === 'top' ? -1 : 0;
  };
  const left = side === 'left';
  if ((left || side === 'right') && bar?.drive)
    hint(left ? 'right' : 'left', bar.canFull?.() ? t(left ? 'hkTipMarks' : 'hkTipThumbs') : label);
  if (!mouse || !bar?.hover?.()) {
    const sw = swipesOf(side).at(-1),
      source = sw?.reel();
    if (sw && source) {
      const flat = side === 'top' || side === 'bottom',
        { start, count } = source,
        name = (d: 0 | 1) => (sw.labels ? t(sw.labels[d]) : source.caption?.(start + (d ? 1 : -1)));
      if (start > 0) hint(flat ? 'right' : 'bottom', name(0));
      if (start + 1 < count) hint(flat ? 'left' : 'top', name(1));
    }
  }
  help.style.setProperty('--lean', String(lean));
}
function zone(side: EdgeSide): HTMLElement {
  let el = zones.get(side);
  if (el) return el;
  el = make('div', 'edge-hot');
  el.dataset.side = side;
  el.tabIndex = -1;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-expanded', 'false');
  const cue = make('span', 'edge-cue');
  cue.hidden = true;
  cue.setAttribute('aria-hidden', 'true');
  const help = make('span', 'edge-help surf');
  help.setAttribute('aria-hidden', 'true');
  el.append(cue, help);
  el.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      e.stopPropagation();
    },
    { passive: false },
  );
  el.addEventListener('click', (e) => {
    if (!e.detail) tappable(side)?.show(true, 'tap');
  });
  document.body.append(el);
  zones.set(side, el);
  return el;
}
export function edgeRefresh(): void {
  if (!ready) return;
  seat();
  const headOpen = shownOn('top'),
    footOpen = shownOn('bottom');
  if (called.length) called = called.filter((b) => b.shown());
  for (const side of SIDES) {
    const el = zone(side),
      bar = tappable(side);
    if (side === 'left' || side === 'right') {
      el.classList.toggle('head-open', headOpen);
      el.classList.toggle('foot-open', footOpen);
    }
    const held = press?.side === side && !press.bar;
    const hidden = !held && (!bar || shownOn(side));
    if (el.hidden !== hidden) el.hidden = hidden;
    if (el.hidden && visible === side) showCue(null);
    if (!el.hidden && bar) {
      const label = bar.label();
      if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
    }
  }
}

export interface Drag {
  keepCue?: boolean;
  move(dx: number, dy: number, e: PointerEvent): void;
  off?(on: boolean): void;
  end(v: { x: number; y: number }, dx: number, e: PointerEvent): void;
  cancel(): void;
}
interface Press {
  id: number;
  x0: number;
  y0: number;
  mouse: boolean;
  side: EdgeSide;
  bar: EdgeBar | null;
  state: 'pending' | 'drag' | 'yield';
  drag: Drag | null;
  far: number;
  off: boolean;
  samples: PointerSample[];
}
let press: Press | null = null;

const GRAB = [
  'input',
  'select',
  'textarea',
  '[role="slider"]',
  '.mv-tbox',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="scrollbar"]',
  '[role="separator"]',
  '[role="textbox"]',
  '[data-nodrag]',
  '[draggable="true"]',
  'dialog:modal',
  '[popover]:popover-open',
].join(',');
function startAt(e: PointerEvent): Pick<Press, 'side' | 'bar'> | null {
  const t = e.target;
  if (!(t instanceof Element) || document.querySelector('dialog:modal') || onScrollbar(t, e.clientX, e.clientY))
    return null;
  const side = hotSide(t);
  if (side) return { side, bar: null };
  if (!t.closest(GRAB)) {
    for (const b of bars) {
      if (!b.shown() || !b.el?.contains(t)) continue;
      if ((b.side === 'left' || b.side === 'right') && b.canFull?.()) return { side: b.side, bar: b };
    }
  }
  return null;
}

const awayFrom = (side: EdgeSide, e: PointerEvent): number =>
  ({ left: e.clientX, right: innerWidth - e.clientX, top: e.clientY, bottom: innerHeight - e.clientY })[side];
const sloppy = (e: PointerEvent): boolean => e.pointerType === 'mouse' && !(e.buttons & 1);
function claim(p: Press, axis: Axis, dx: number): Drag | null {
  const { side } = p,
    hovers = p.mouse && hoverOn(side);
  if (side === 'left' || side === 'right') {
    if (axis === 'x') {
      if (dx * (side === 'left' ? 1 : -1) <= 0) return null;
      const bar = p.bar ?? tappable(side);
      if (bar?.canFull?.()) {
        if (!p.bar) showCue(side, true, p.mouse);
        return fullDrag(bar, side, p);
      }
      return !p.bar && bar?.drive ? driveDrag(bar, side) : null;
    }
    return p.bar || hovers ? null : reel(side);
  }
  return axis !== 'x' || hovers ? null : reel(side);
}
function reel(side: EdgeSide): Drag | null {
  const source = swipesOf(side).at(-1)?.reel();
  return source && source.count > 1 ? reelDrag(source, side) : null;
}
function driveDrag(bar: EdgeBar, side: EdgeSide): Drag {
  const drive = bar.drive!,
    width = drive.begin();
  let visible = 0;
  return {
    move(_dx, _dy, e) {
      visible = Math.max(0, Math.min(width, side === 'left' ? e.clientX : innerWidth - e.clientX));
      drive.to(visible);
    },
    end(v) {
      drive.end(settles(visible, width, side === 'left' ? v.x : -v.x));
    },
    cancel: () => drive.end(false),
  };
}

const FULL = 48,
  FULL_IN = 64;
function fullDrag(bar: EdgeBar, side: EdgeSide, p: Press): Drag {
  const sign = side === 'left' ? 1 : -1,
    target = icon(side === 'left' ? 'bookmark' : 'overview'),
    full = p.bar ? FULL_IN : FULL,
    far = (dx: number) => dx * sign >= full,
    commit = (dx: number) => far(dx) && !!bar.canFull?.();
  if (!p.bar) {
    const cue = zone(side).firstElementChild!,
      original = [...cue.children];
    return {
      keepCue: true,
      move(dx) {
        const active = far(dx);
        if (active === cue.contains(target)) return;
        if (active) cue.replaceChildren(target);
        else cue.replaceChildren(...original);
      },
      end(_v, dx) {
        if (commit(dx)) bar.full?.();
      },
      cancel() {},
    };
  }
  const el = bar.el!;
  if (!bar.pinned?.()) bar.show(true, 'drag');
  for (const a of el.getAnimations()) a.finish();
  el.querySelector(':scope > .edge-pocket')?.remove();
  const pocket = make('div', 'edge-pocket'),
    slop = slopOf(p.mouse ? 'mouse' : 'touch');
  pocket.append(target);
  el.append(pocket);
  const room = pocket.offsetWidth;
  const clear = (): void => {
    if (!pocket.isConnected) return;
    pocket.remove();
    el.style.translate = '';
    el.style.transition = '';
  };
  const reset = (go: boolean): void => {
    if (!go) {
      pocket.classList.remove('on');
      el.style.transition = 'translate var(--edge-dur) var(--edge-ease)';
      el.style.translate = '0px 0';
      void afterMotion(el).then(clear);
      return;
    }
    clear();
    if (!bar.pinned?.()) bar.show(false, 'drag');
    bar.full?.();
  };
  el.style.transition = 'none';
  return {
    move(dx) {
      const d = Math.max(0, dx * sign - slop);
      pocket.classList.toggle('on', far(dx));
      pocket.style.setProperty('--pull', String(Math.min(1, d / (full - slop))));
      el.style.translate = sign * (Math.min(d, room) + rubber(d - room, 32)) + 'px 0';
    },
    end(_v, dx) {
      reset(commit(dx));
    },
    cancel: () => reset(false),
  };
}
function finish(e: PointerEvent, aborted: boolean): void {
  const p = press;
  if (!p || e.pointerId !== p.id) return;
  press = null;
  showCue(null);
  const dx = e.clientX - p.x0,
    dy = e.clientY - p.y0;
  if (p.state === 'drag') {
    if (aborted || p.off || document.querySelector('dialog:modal')) p.drag?.cancel();
    else p.drag?.end(velocity(p.samples, e.timeStamp), dx, e);
    swallowClick();
    edgeRefresh();
    return;
  }
  if (p.bar || aborted || pressHeld()) return;
  swallowClick();
  if (p.state === 'pending' && Math.max(Math.abs(dx), Math.abs(dy)) <= slopOf(e.pointerType))
    tappable(p.side)?.show(true, 'tap');
}
function onDown(e: PointerEvent): void {
  edgeRefresh();
  if (press || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const at = startAt(e);
  if (!at) return;
  press = {
    ...at,
    id: e.pointerId,
    mouse: e.pointerType === 'mouse',
    x0: e.clientX,
    y0: e.clientY,
    state: 'pending',
    drag: null,
    far: cancelAt(edgeSize(at.side), awayFrom(at.side, e)),
    off: false,
    samples: [sampleOf(e)],
  };
  if (!at.bar && press.mouse) showCue(at.side, true);
}
function onHold(e: PointerEvent): void {
  if (!press || press.mouse || press.bar || press.state !== 'pending' || e.pointerId !== press.id) return;
  showCue(press.side, true, false);
  zone(press.side).firstElementChild!.classList.add('is-held');
}
function onMove(e: PointerEvent): void {
  if (e.pointerType === 'mouse' && !press && !e.buttons) showCue(hotSide(e.target));
  const p = press;
  if (!p || e.pointerId !== p.id) return;
  if (sloppy(e)) return finish(e, true);
  record(p.samples, e);
  const dx = e.clientX - p.x0,
    dy = e.clientY - p.y0;
  if (p.state === 'pending') {
    const axis = lockAxis(dx, dy, slopOf(e.pointerType));
    if (!axis) return;
    zone(p.side).firstElementChild!.classList.remove('is-held');
    hideTip();
    const drag = claim(p, axis, dx);
    if (!drag) {
      p.state = 'yield';
      return settle(p.id, !p.bar);
    }
    p.state = 'drag';
    p.drag = drag;
    settle(p.id, true);
    getSelection()?.removeAllRanges();
    if (!drag.keepCue) showCue(null);
  }
  if (p.state !== 'drag') return;
  const off = !!p.drag!.off && cancelled(awayFrom(p.side, e), p.far, p.off);
  if (off !== p.off) p.drag!.off!((p.off = off));
  p.drag!.move(dx, dy, e);
}
export function cancelPress(): void {
  const p = press;
  if (!p) return;
  press = null;
  settle(p.id, true);
  p.drag?.cancel();
  showCue(null);
  edgeRefresh();
}

function onOutside(e: PointerEvent): void {
  const t = e.target;
  if (!(t instanceof Element) || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (bars.some((b) => b.shown() && b.el?.contains(t))) return;
  const open = bars.filter((b) => b.can() && loose(b) && !b.hold?.());
  if (!open.length || t.closest('dialog:modal, [popover]:popover-open, .edge-hot')) return;
  const through = open.every((b) => called.includes(b));
  for (const b of open) b.show(false, 'out');
  if (through || t.closest(CONTROLS)) return;
  const id = e.pointerId;
  const up = (u: PointerEvent): void => {
    if (u.pointerId !== id) return;
    removeEventListener('pointerup', up, true);
    removeEventListener('pointercancel', up, true);
    if (u.type === 'pointerup') swallowClick();
  };
  addEventListener('pointerup', up, true);
  addEventListener('pointercancel', up, true);
}
export const closedBar = (e: Event): boolean => e === spent;
let spent: Event | null = null;
function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return;
  if (press && (!press.bar || press.state === 'drag')) {
    cancelPress();
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  if (closeReel()) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  if (openDialog() || document.querySelector('[popover]:not([popover=manual]):popover-open')) return;
  const typing = e.target instanceof Element && isTyping(e.target) ? e.target : null;
  if (typing && bars.some((b) => b.el?.contains(typing))) return;
  for (const b of bars) {
    if (!loose(b) || b.hold?.()) continue;
    if (!called.includes(b)) {
      spent = e;
      if (b.side === 'top' || b.side === 'bottom') e.preventDefault();
    }
    b.show(false, 'esc');
  }
}

function init(): void {
  if (ready) return;
  ready = true;
  matchMedia('(pointer: coarse)').addEventListener('change', edgeRefresh);
  watcher = new MutationObserver(edgeRefresh);
  defer((e) => !!press && press.id === e.pointerId);
  const enter = (e: PointerEvent): void => {
    const bar = bars.find((b) => b.el?.contains(e.target as Node));
    if (bar) front(lateral(bar));
  };
  addEventListener(
    'pointerover',
    (e) => {
      if (e.pointerType !== 'mouse' || press || e.buttons) return;
      showCue(hotSide(e.target));
      enter(e);
    },
    true,
  );
  addEventListener('pointerdown', enter, true);
  for (const type of ['contextmenu', 'auxclick', 'dblclick', 'mousedown', 'mouseup']) {
    addEventListener(
      type,
      (e) => {
        if (!hotSide(e.target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      { capture: true, passive: false },
    );
  }
  addEventListener('pointerdown', onDown, true);
  addEventListener('pointerdown', onOutside, true);
  addEventListener(
    'pointerdown',
    (e) => {
      const side = hotSide(e.target);
      if (!side) return;
      zone(side).setPointerCapture(e.pointerId);
      e.preventDefault();
      if (e.pointerType === 'mouse') {
        hideTip();
        e.stopPropagation();
      }
    },
    true,
  );
  addEventListener('pointermove', onMove, { capture: true });
  addEventListener('pointerup', (e) => finish(e, false), true);
  addEventListener('pointercancel', (e) => finish(e, true), true);
  addEventListener('presshold', onHold, true);
  addEventListener('keydown', onKey, true);
  addEventListener('resize', edgeRefresh);
  addEventListener('blur', () => {
    cancelPress();
    showCue(null);
  });
  addEventListener('resize', () => (cancelPress(), closeReel()));
  addEventListener(
    'lostpointercapture',
    (e) => {
      if (press && !press.bar && e.pointerId === press.id) cancelPress();
    },
    true,
  );
  document.addEventListener('close', edgeRefresh, true);
  document.addEventListener('pointerout', (e) => !e.relatedTarget && !press && showCue(null));
  addEventListener('selectstart', (e) => press?.state === 'drag' && e.preventDefault(), true);
}
const drop = <T>(list: T[], item: T): void => void list.splice(list.indexOf(item) >>> 0, 1);

export function edgeBar(bar: EdgeBar, signal?: AbortSignal): () => void {
  init();
  bars.push(bar);
  if (bar.el) watcher?.observe(bar.el, { attributes: true, attributeFilter: ['hidden', 'class'] });
  edgeRefresh();
  const off = (): void => {
    drop(bars, bar);
    edgeRefresh();
  };
  signal?.addEventListener('abort', off, { once: true });
  return off;
}
export function edgeSwipe(swipe: EdgeSwipe, signal?: AbortSignal): () => void {
  init();
  swipes.push(swipe);
  edgeRefresh();
  const off = (): void => {
    drop(swipes, swipe);
    edgeRefresh();
  };
  signal?.addEventListener('abort', off, { once: true });
  return off;
}

export interface ScrollEndsOptions {
  scroller: HTMLElement | (() => HTMLElement);
  host?: HTMLElement;
  far?(side: 'top' | 'bottom'): number;
  signal?: AbortSignal;
}
const ends: ScrollEndsOptions[] = [],
  kept = new WeakSet<EdgeBar>();
const NEAR = 24,
  AWAY = 48;
function seat(): void {
  for (const side of ['top', 'bottom'] as const) {
    let far = Infinity;
    for (const o of ends) {
      const el = typeof o.scroller === 'function' ? o.scroller() : o.scroller;
      if (!el.isConnected || el.closest('[inert],dialog:not([open])')) continue;
      far = el.classList.contains('is-lens')
        ? Infinity
        : (o.far?.(side) ?? (side === 'top' ? el.scrollTop : el.scrollHeight - el.scrollTop - el.clientHeight));
    }
    for (const b of barsOf(side)) {
      const { el } = b;
      if (!el || b.pinned?.() || !b.can()) continue;
      const off = el.hidden || el.classList.contains('leaving'),
        seated = !off && el.classList.contains('seated');
      if (far <= (seated ? AWAY : NEAR)) {
        if (seated) continue;
        if (off) {
          kept.delete(b);
          b.show(true, 'auto');
        } else kept.add(b);
        el.classList.toggle('seated', true);
      } else if (seated) {
        if (kept.has(b)) el.classList.remove('seated');
        else if (b.hold?.() || inUse(el) || el.matches(':has(input:focus)')) b.show(true, 'hover');
        else b.show(false, 'auto');
      }
    }
  }
}
export function scrollEnds(o: ScrollEndsOptions): void {
  let frame = 0;
  const host = o.host ?? (o.scroller as HTMLElement);
  ends.push(o);
  host.addEventListener(
    'scroll',
    () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        seat();
      });
    },
    { passive: true, capture: !!o.host, signal: o.signal },
  );
  o.signal?.addEventListener('abort', () => drop(ends, o));
}
