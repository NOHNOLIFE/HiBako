import { afterMotion, leavePopover, say } from './dom.ts';
import { CONTROLS } from './edge.ts';
import { hoverGate } from './hoverintent.ts';
import { inUse, touching } from './inuse.ts';
import { placePop, popTitle } from './placepop.ts';
import { swallowClick } from './press.ts';
type PopTrigger = HTMLElement & { disabled?: boolean };
interface OpenPop {
  readonly btn: HTMLElement | null;
  readonly pop: HTMLElement;
  hide(refocus?: boolean): void;
  check(): void;
  pinned?(): boolean;
}
export interface HoverPopHandle {
  show(): void;
  hide(refocus?: boolean): void;
  open(): boolean;
}
export interface SharedPopOptions<T extends HTMLElement = HTMLElement> {
  can?: () => boolean;
  fill?: (btn: T) => void;
  after?: (btn: T) => void;
  hold?: () => boolean;
  pinned?: () => boolean;
  closed?: () => void;
}
export interface SharedPopHandle<T extends HTMLElement = HTMLElement> {
  attach(btn: T, acts?: boolean): void;
  show(btn?: T | null): void;
  hide(refocus?: boolean): void;
  check(): void;
  open(): boolean;
  owner(): T | null;
}

const CLOSE = 220;
const open: OpenPop[] = [];
let escOn = false;
function listenEsc(): void {
  if (escOn) return;
  escOn = true;
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    for (const o of [...open].reverse()) o.hide();
  });
}

addEventListener(
  'pointerdown',
  (e) => {
    const t = e.target;
    if (e.pointerType === 'mouse' || !e.isPrimary || !open.length || !(t instanceof Element)) return;
    const host = t.closest('[popover]:popover-open, dialog:modal'),
      out = open.filter((o) => !o.btn?.contains(t) && !o.pop.contains(t) && (!host || host.contains(o.btn)));
    for (const o of out.reverse()) o.hide();
    if (out.length && !t.closest(CONTROLS)) swallowClick('click', 500);
  },
  true,
);

const closestButton = (t: EventTarget | null): HTMLButtonElement | null =>
  t instanceof Element ? t.closest('button') : null;

function popCore<T extends HTMLElement = HTMLElement>(
  pop: HTMLElement,
  { can, fill, after, hold, pinned, closed }: SharedPopOptions<T> = {},
) {
  pop.popover = 'manual';
  pop.classList.add('hover-pop');
  let timer = 0,
    aim: T | null = null;
  const shown = (): boolean => pop.matches(':popover-open'),
    isOpen = (): boolean => shown() && !pop.classList.contains('leaving'),
    active = (): Element | null => document.activeElement;
  const me: OpenPop & { btn: T | null } = { btn: null, pop, hide, check, pinned };
  const inner = (): OpenPop[] => open.filter((o) => o !== me && pop.contains(o.btn));
  const shutInner = (): void => {
    for (const o of inner().reverse()) o.hide();
    for (const el of pop.querySelectorAll<HTMLElement>('[popover=auto]:popover-open')) el.hidePopover();
  };
  const hovered = (o: OpenPop): boolean => inUse(o.btn) || inUse(o.pop);
  const within = (): boolean => pop.contains(active());
  const busy = (): boolean =>
    hovered(me) || within() || !!hold?.() || inner().some((o) => hovered(o) || o.pop.contains(active()));
  function show(btn: T | null = me.btn): void {
    clearTimeout(timer);
    gate.stop();
    if (!btn || (btn as PopTrigger).disabled || !btn.isConnected || can?.() === false) return;
    if (isOpen() && btn === me.btn) return;
    if (shown()) {
      shutInner();
      const i = open.indexOf(me);
      if (i >= 0) open.splice(i, 1);
      pop.classList.remove('leaving');
      pop.hidePopover();
    }
    me.btn = btn;
    for (const o of [...open].reverse()) if (!o.pop.contains(btn) && !o.pinned?.()) o.hide();
    open.push(me);
    fill?.(btn);
    pop.showPopover();
    if (!pop.classList.contains('keys-drawer')) placePop(btn, pop);
    const host = open.find((o) => o !== me && o.pop.contains(btn));
    if (host?.pop.getAnimations().length)
      void afterMotion(host.pop, 400).then(() => {
        if (isOpen() && me.btn === btn && btn.isConnected) placePop(btn, pop);
      });
    after?.(btn);
  }
  function hide(refocus = false): void {
    clearTimeout(timer);
    shutInner();
    const i = open.indexOf(me);
    if (i >= 0) open.splice(i, 1);
    closed?.();
    leavePopover(pop);
    const btn = me.btn;
    if (refocus && btn?.isConnected) btn.focus({ preventScroll: true });
  }
  function check(): void {
    if (isOpen() && !touching() && !busy()) hide();
  }
  function leaveSoon(): void {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (touching() || busy()) return;
      const outer = open.filter((o) => o !== me && o.pop.contains(me.btn));
      hide();
      for (const o of outer.reverse()) o.check();
    }, CLOSE);
  }
  const leave =
    (el: HTMLElement) =>
    (e: PointerEvent): void => {
      if (e.pointerType === 'mouse' && (el === pop || el === me.btn)) leaveSoon();
    };
  const gate = hoverGate(
    () => show(aim),
    () => open.some((o) => !o.pop.contains(aim) && !o.pop.matches('.keys-drawer')),
  );
  function bind(btn: T): void {
    btn.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      if (btn === me.btn && isOpen()) return clearTimeout(timer);
      aim = btn;
      gate.arm(btn);
    });
    btn.addEventListener('presshold', (e) => e.pointerType === 'touch' && show(btn));
    btn.addEventListener('pointerleave', (e) => {
      if (aim === btn) gate.stop();
      leave(btn)(e);
    });
  }
  function tap(btn: T): void {
    btn.addEventListener(
      'click',
      (e) => {
        if (e.pointerType !== 'touch' || can?.() === false) return;
        e.stopImmediatePropagation();
        if (isOpen() && btn === me.btn) hide();
        else show(btn);
      },
      true,
    );
  }
  pop.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse') clearTimeout(timer);
  });
  pop.addEventListener('pointerleave', leave(pop));
  pop.addEventListener('focusout', () => queueMicrotask(() => !within() && leaveSoon()));
  pop.addEventListener('focusin', () => clearTimeout(timer));
  pop.addEventListener('toggle', (e) => {
    if (e.newState === 'closed' && open.includes(me)) hide();
    else if (e.newState === 'open' && !open.includes(me) && me.btn) {
      open.push(me);
    }
  });
  listenEsc();
  return { me, show, hide, bind, tap, leaveSoon, open: isOpen };
}

export const popFrom = (root: HTMLElement): HTMLElement | undefined => open.find((o) => root.contains(o.btn))?.pop;

export function hoverPop(
  btn: HTMLElement,
  pop: HTMLElement,
  onShow?: () => void,
  title?: () => string,
): HoverPopHandle {
  popTitle(btn, pop, title);
  const c = popCore(pop, {
    can: () => btn.getAttribute('aria-disabled') !== 'true',
    after: onShow && (() => onShow()),
  });
  c.me.btn = btn;
  c.bind(btn);
  c.tap(btn);
  return { show: () => c.show(btn), hide: () => c.hide(), open: c.open };
}

export function morePop(
  btn: HTMLButtonElement,
  pop: HTMLElement,
  title?: () => string,
  can: () => boolean = () => true,
): HoverPopHandle {
  popTitle(btn, pop, title);
  btn.popoverTargetElement = pop;
  btn.popoverTargetAction = 'show';
  btn.setAttribute('aria-haspopup', 'true');
  btn.setAttribute('aria-expanded', 'false');
  pop.addEventListener('toggle', (e) => btn.setAttribute('aria-expanded', String(e.newState === 'open')));
  const drawer = pop.classList.contains('keys-drawer');
  let pinned = false,
    zone: HTMLElement | null = null;
  const pin = (on: boolean): void => {
    pinned = on;
    btn.classList.toggle('held', on);
  };
  const off = (): boolean => btn.getAttribute('aria-disabled') === 'true',
    h = popCore(pop, {
      can: () => !off() && can(),
      hold: () => pinned || inUse(zone),
      pinned: () => pinned,
      closed: () => pin(false),
    });
  h.me.btn = btn;
  h.bind(btn);
  btn.addEventListener('click', (e) => {
    if (off()) {
      e.preventDefault();
      say(btn.dataset.tip ?? '');
      return;
    }
    if (!can()) return e.preventDefault();
    if (e.pointerType === 'touch' && h.open()) {
      e.preventDefault();
      return h.hide();
    }
    if (drawer) {
      e.preventDefault();
      if (h.open() && pinned) return h.hide();
      pin(true);
    }
    h.show(btn);
  });
  if (drawer) {
    const escape = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || !h.open() || pop.closest('[inert]')) return;
      const modal = document.querySelector('dialog:modal');
      if (modal && !modal.contains(pop)) return;
      const top = open.at(-1);
      if (!top || (top !== h.me && !pop.contains(top.btn))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      top.hide(true);
    };
    const outside = (e: PointerEvent): void => {
      const target = e.target;
      if (!h.open() || !(target instanceof Element) || btn.contains(target) || pop.contains(target)) return;
      if (target.closest('[popover]:popover-open, dialog:modal')) return;
      h.hide();
      if (!target.closest(CONTROLS)) swallowClick('click', 500);
    };
    pop.addEventListener('toggle', (e) => {
      zone?.removeEventListener('pointerleave', h.leaveSoon);
      zone = e.newState === 'open' ? btn.closest('.bar-panel') : null;
      zone?.addEventListener('pointerleave', h.leaveSoon);
      if (e.newState === 'open') {
        document.addEventListener('keydown', escape, true);
        document.addEventListener('pointerdown', outside, true);
      } else {
        document.removeEventListener('keydown', escape, true);
        document.removeEventListener('pointerdown', outside, true);
      }
    });
    pop.addEventListener('scroll', () => {
      for (const child of open) if (pop.contains(child.btn)) child.hide();
    });
  }
  pop.addEventListener('click', (e) => {
    const hit = closestButton(e.target);
    if (hit && (hit.parentElement === pop || hit.matches('.keys-group > *, .more-act')) && !hit.matches('.keep-pop'))
      h.hide();
  });
  return { show: () => h.show(btn), hide: (refocus) => h.hide(refocus), open: h.open };
}

export function sharedPop<T extends HTMLElement = HTMLElement>(
  pop: HTMLElement,
  opts?: SharedPopOptions<T>,
): SharedPopHandle<T> {
  const c = popCore<T>(pop, opts);
  pop.addEventListener('click', (e) => {
    const hit = closestButton(e.target);
    if (hit?.parentElement === pop && !hit.matches('.keep-pop')) c.hide();
  });
  return {
    attach(btn, acts = false) {
      btn.setAttribute('aria-haspopup', 'true');
      btn.setAttribute('aria-expanded', String(c.open() && c.me.btn === btn));
      c.bind(btn);
      if (acts) c.tap(btn);
      else
        btn.addEventListener('click', (e) =>
          e.pointerType === 'touch' && c.open() && c.me.btn === btn ? c.hide() : c.show(btn),
        );
    },
    show: (btn) => c.show(btn),
    hide: (refocus) => c.hide(refocus),
    check: c.me.check,
    open: c.open,
    owner: () => (c.open() ? c.me.btn : null),
  };
}
