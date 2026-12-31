import { STATE, ACTIONS_MAX, tierOf } from '../core/tilespec.ts';
import type { ActiveShowMode, Tier, TileKind } from '../core/tilespec.ts';
import type { PageKind, ReadState } from '../types/model.ts';

export type TileProfile = 'lite' | 'full';
export interface TileRootOptions {
  kind?: TileKind;
  av?: PageKind;
  profile?: TileProfile;
}
export type SlotContainerName = 'bk' | 'tr' | 'bl' | 'br' | 'el';
export type SlotName = SlotContainerName | 'tl';
export type ChipTone = 'accent' | 'mark' | 'warn' | 'virt';
export interface ChipOptions {
  tone?: ChipTone;
  fill?: boolean;
  keep?: 'icon' | 'text';
  min?: 'l';
  hotOnly?: boolean;
}
export interface TileButtonOptions {
  danger?: boolean;
}
export interface NameBarSpec {
  main?: string | Node | null;
  icon?: string | null;
  when?: ActiveShowMode;
  tip?: string;
}
export interface SetBadOptions {
  mark?: boolean;
  label?: string;
}
export interface HotTrackerOptions {
  tile: string;
  pin?: (tile: HTMLElement) => boolean;
  scroller?: Element;
  scrolling?: () => boolean;
  onHot?: (next: HTMLElement | null, prev: HTMLElement | null) => void;
}
export type LazyButton = HTMLButtonElement & { mvIcon?: string };
export type TileListEl = HTMLElement & { mvHot?: HotTrackerHandle };
export interface HotTrackerHandle {
  readonly hot: HTMLElement | null;
  set(next: HTMLElement | null): void;
  refresh(): void;
  destroy(): void;
}

type NameBarElement = HTMLElement & { mvKey?: string | null };

const NS = 'http://www.w3.org/2000/svg';
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string | null,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (tag === 'button') (el as HTMLButtonElement).type = 'button';
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
function svg(id: string): SVGSVGElement {
  const s = document.createElementNS(NS, 'svg'),
    use = document.createElementNS(NS, 'use');
  s.setAttribute('class', 'i');
  s.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#i-' + id);
  s.append(use);
  return s;
}

export function tileRoot<T extends HTMLElement>(el: T, { kind, av, profile = 'full' }: TileRootOptions = {}): T {
  el.classList.add('tile');
  if (kind) el.dataset.kind = kind;
  if (av) el.dataset.av = av;
  el.dataset.profile = profile;
  layer(el);
  return el;
}
export function layer(host: Element): Element {
  if (!host.classList.contains('tile')) return host;
  return host.querySelector(':scope > .t-ui') ?? host.appendChild(h('span', 't-ui'));
}
const CONTAINERS: Record<SlotContainerName, 'div' | 'span'> = {
  bk: 'div',
  tr: 'span',
  bl: 'span',
  br: 'span',
  el: 'span',
};
export function syncFoot(host: Element): void {
  host.classList.toggle('t-has-foot', !!layer(host).querySelector(':scope > :is(.t-bl, .t-br)'));
}
export function slot(host: Element, name: SlotName): HTMLElement {
  const at = name === 'bk' ? host : name === 'el' ? slot(host, 'bk') : layer(host);
  if (name === 'tl') return at.querySelector<HTMLElement>(':scope > .t-tl') ?? at.appendChild(tickCheck());
  const tag = CONTAINERS[name];
  if (!tag) throw Error('slot: unknown slot ' + name);
  let el = at.querySelector<HTMLElement>(':scope > .t-' + name);
  if (!el) {
    el = h(tag, 't-' + name);
    if (name === 'bk') at.prepend(el);
    else at.append(el);
  }
  if (name === 'bl' || name === 'br') host.classList.add('t-has-foot');
  if (name === 'tr') host.classList.add('t-has-keys');
  return el;
}
export function chip(
  iconId: string | null | undefined,
  text: string | number | null | undefined,
  { tone, fill = false, keep, min, hotOnly = false }: ChipOptions = {},
): HTMLSpanElement {
  const el = h('span', 't-chip'),
    hasText = text != null && text !== '';
  if (iconId) el.append(svg(iconId));
  if (hasText) el.append(document.createTextNode(String(text)));
  else if (iconId) el.classList.add('t-ico');
  if (tone) el.classList.add('t-tone-' + tone);
  if (fill) el.classList.add('t-fill');
  if (iconId && hasText) el.classList.add(keep === 'text' ? 't-k-text' : 't-k-icon');
  if (min) el.classList.add('t-min-' + min);
  if (hotOnly) el.classList.add('t-hot-only');
  return el;
}
export function tickCheck(): HTMLSpanElement {
  const el = h('span', 't-tl t-tick');
  el.setAttribute('aria-hidden', 'true');
  return el;
}
export function warnMark(label?: string): HTMLSpanElement {
  const el = h('span', 't-warn');
  el.append(svg('alert'));
  if (label) el.dataset.tip = label;
  return el;
}
export function tileButton(
  iconId: string,
  label: string,
  { danger = false }: TileButtonOptions = {},
): HTMLButtonElement {
  const el = h('button', 't-btn' + (danger ? ' t-danger' : ''));
  el.dataset.tip = label;
  el.setAttribute('aria-label', label);
  el.append(svg(iconId));
  return el;
}
export { ACTIONS_MAX };
export function readRing(state: ReadState, ratio: number): HTMLSpanElement {
  const el = h('span', 't-ring');
  el.dataset.read = state;
  el.style.setProperty('--pg', String(ratio));
  return el;
}
export function nameBar(host: Element, spec: NameBarSpec | null | undefined): HTMLElement | null {
  const ui = layer(host);
  let el = ui.querySelector<NameBarElement>(':scope > .t-nm');
  if (!spec || spec.main == null || spec.main === '') {
    el?.remove();
    host.classList.remove('t-nm-on', 't-nm-hot');
    return null;
  }
  const when = spec.when === 'hot' ? 'hot' : 'on';
  if (!el) ui.append((el = h('span', 't-nm')));
  el.dataset.when = when;
  host.classList.toggle('t-nm-on', when === 'on');
  host.classList.toggle('t-nm-hot', when === 'hot');
  syncFoot(host);
  if (spec.tip) el.dataset.tip = spec.tip;
  else delete el.dataset.tip;
  const main = spec.main,
    key = typeof main === 'string' ? [main, spec.icon].join('|') : null;
  if (key !== null && el.mvKey === key) return el;
  el.mvKey = key;
  el.className = 't-nm' + (spec.icon ? ' t-nm-ico' : '');
  const nodes: (Node | string)[] = [];
  if (spec.icon) nodes.push(svg(spec.icon));
  if (typeof main !== 'string') nodes.push(main);
  else if (spec.icon) nodes.push(h('span', 't-nm-txt', main));
  else nodes.push(main);
  el.replaceChildren(...nodes);
  return el;
}

const has = (el: Element, cls: string): boolean => el.classList.contains(cls);
export function setCur(tile: Element, on: boolean, aria = 'true'): void {
  on = !!on;
  if (has(tile, STATE.cur) === on) return;
  tile.classList.toggle(STATE.cur, on);
  if (on) tile.setAttribute('aria-current', aria);
  else tile.removeAttribute('aria-current');
}
export function setHot(tile: Element, on: boolean): void {
  tile.classList.toggle(STATE.hot, !!on);
}
export function setPicked(tile: Element, on: boolean): void {
  on = !!on;
  if (on) slot(tile, 'tl');
  if (has(tile, STATE.picked) !== on) {
    if (on) tile.classList.add('t-tn');
    tile.classList.toggle(STATE.picked, on);
  }
}
export function setBad(tile: Element, on: boolean, { mark = true, label }: SetBadOptions = {}): void {
  on = !!on;
  if (has(tile, STATE.bad) !== on) tile.classList.toggle(STATE.bad, on);
  const ui = layer(tile),
    m = ui.querySelector(':scope > .t-warn');
  if (on && mark && !m) ui.append(warnMark(label));
  else if (m && (!on || !mark)) m.remove();
}
export function setLoad(tile: Element, on: boolean): void {
  on = !!on;
  if (has(tile, STATE.load) !== on) tile.classList.toggle(STATE.load, on);
}

export function setTier(root: HTMLElement, width: number): Tier {
  const prev = root.dataset.tier,
    next = tierOf(width, prev);
  if (next !== prev) root.dataset.tier = next;
  return next;
}

export const SETTLE_MS = 140;
const SPLIT = 0.38,
  SLACK = 0.05;
const TILT = 12;
export function hotTracker(
  root: HTMLElement,
  { tile, pin = () => false, scroller = root, scrolling, onHot }: HotTrackerOptions,
): HotTrackerHandle {
  root.classList.add('tile-list');
  let hot: HTMLElement | null = null,
    under: HTMLElement | null = null,
    rect: DOMRect | null = null,
    frame = 0,
    rolling = false,
    px = 0,
    py = 0,
    inside = false,
    still: Element | null = null,
    timer = 0;
  const find = (n: EventTarget | null): HTMLElement | null =>
    n instanceof Element ? n.closest<HTMLElement>(tile) : null;
  const pinned = (): boolean => !!hot && hot.isConnected && pin(hot);
  function set(next: HTMLElement | null): void {
    if (next === hot || pinned()) return;
    const prev = hot;
    hot = next;
    rect = null;
    if (prev) {
      setHot(prev, false);
      level(prev);
    }
    if (next) {
      for (const b of next.querySelectorAll<LazyButton>('.t-tr > button'))
        if (b.mvIcon) {
          b.append(svg(b.mvIcon));
          delete b.mvIcon;
        }
      setHot(next, true);
    }
    onHot?.(next, prev);
  }
  function level(el: HTMLElement): void {
    el.classList.remove('is-tilt', 'at-top', 'at-low');
    for (const v of ['--rx', '--ry']) el.style.removeProperty(v);
  }
  function point(el: HTMLElement | null): void {
    under = el;
    if (hot && hot !== el) level(hot);
  }
  function split(r: DOMRect): void {
    const v = (py - r.top) / r.height,
      two = !!hot!.querySelector('.t-tr') && hot!.matches('.t-has-foot, .t-nm-on, .t-nm-hot'),
      top = v < SPLIT + (has(hot!, 'at-top') ? SLACK : -SLACK);
    hot!.classList.toggle('at-top', two && top);
    hot!.classList.toggle('at-low', two && !top);
  }
  function tilt(): void {
    frame = 0;
    if (!hot || hot !== under || still || busy() || !has(hot, 'tile') || has(hot, 'editing')) return;
    const r = (rect ??= hot.getBoundingClientRect()),
      max = TILT * Math.min(1, (r.height / r.width) * 1.35),
      at = (v: number): number => Math.max(-1, Math.min(1, v)) * max;
    split(r);
    hot.classList.add('is-tilt');
    hot.style.setProperty('--pp', (Math.max(r.width, r.height) * 3).toFixed());
    hot.style.setProperty('--rx', at(((py - r.top) / r.height) * 2 - 1).toFixed(2));
    hot.style.setProperty('--ry', at(1 - ((px - r.left) / r.width) * 2).toFixed(2));
  }
  const busy = (): boolean => rolling || !!scrolling?.();
  function arm(): void {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (scrolling?.()) return arm();
      rolling = false;
      settle();
    }, SETTLE_MS);
  }
  function settle(): void {
    if (!inside) return;
    const el = document.elementFromPoint(px, py);
    point(el && root.contains(el) ? find(el) : null);
    set(under);
    frame ||= requestAnimationFrame(tilt);
  }
  const over = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    inside = true;
    px = e.clientX;
    py = e.clientY;
    if (still && !still.contains(e.target as Node)) still = null;
    point(find(e.target));
    if (busy()) return arm();
    set(under);
  };
  const move = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    px = e.clientX;
    py = e.clientY;
    frame ||= requestAnimationFrame(tilt);
  };
  const leave = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    inside = false;
    still = null;
    point(null);
    if (!busy()) set(null);
  };
  const click = (e: MouseEvent): void => {
    const key = e.target instanceof Element && e.target.closest('.t-btn');
    if (!key || !pinned()) return;
    still = key;
    level(hot!);
  };
  const focusin = (e: FocusEvent): void => {
    const t = find(e.target);
    if (t && e.target instanceof Element && e.target.matches(':focus-visible')) set(t);
  };
  const focusout = (e: FocusEvent): void => {
    if (hot && find(e.target) === hot && !(e.relatedTarget instanceof Node && hot.contains(e.relatedTarget)))
      set(inside ? under : null);
  };
  const scroll = (): void => {
    rolling = true;
    rect = null;
    arm();
  };
  root.addEventListener('pointerover', over);
  root.addEventListener('pointermove', move, { passive: true });
  root.addEventListener('pointerleave', leave);
  root.addEventListener('click', click);
  root.addEventListener('focusin', focusin);
  root.addEventListener('focusout', focusout);
  scroller.addEventListener('scroll', scroll, { passive: true });
  const handle: HotTrackerHandle = {
    get hot() {
      return hot;
    },
    set,
    refresh: () => (busy() ? arm() : settle()),
    destroy() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      root.removeEventListener('pointerover', over);
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerleave', leave);
      root.removeEventListener('click', click);
      root.removeEventListener('focusin', focusin);
      root.removeEventListener('focusout', focusout);
      scroller.removeEventListener('scroll', scroll);
      hot?.classList.remove(STATE.hot);
      hot = null;
      root.classList.remove('tile-list');
    },
  };
  (root as TileListEl).mvHot = handle;
  return handle;
}
