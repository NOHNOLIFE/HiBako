import { HOLD, TWO_TAP, strays } from '../core/press.ts';
import { isTyping } from './keyfocus.ts';

declare global {
  interface GlobalEventHandlersEventMap {
    presshold: PointerEvent;
  }
}

let held = false;
export const pressHeld = (): boolean => held;

let swallowing = false;
export function swallowClick(type: 'click' | 'contextmenu' = 'click', ms = 0): void {
  if (type === 'click') {
    if (swallowing) return;
    swallowing = true;
  }
  const kill = (e: Event): void => {
      e.stopImmediatePropagation();
      e.preventDefault();
      off();
    },
    off = (): void => {
      if (type === 'click') swallowing = false;
      clearTimeout(timer);
      window.removeEventListener(type, kill, true);
      window.removeEventListener('pointerdown', off, true);
    },
    timer = setTimeout(off, ms);
  addEventListener(type, kill, true);
  if (ms) addEventListener('pointerdown', off, true);
}

function rightClick(a: PointerEvent, b: PointerEvent): void {
  const clientX = (a.clientX + b.clientX) / 2,
    clientY = (a.clientY + b.clientY) / 2;
  document
    .elementFromPoint(clientX, clientY)
    ?.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, button: 2, clientX, clientY }),
    );
}

export function install(): void {
  let downs: PointerEvent[] = [],
    up = 0,
    timer = 0;
  const on = (
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    fn: (e: PointerEvent) => void,
  ): void => addEventListener(type, fn, { capture: true, passive: true });
  on('pointerdown', (e) => {
    clearTimeout(timer);
    if (!e.isPrimary) return void (downs.length && downs.push(e));
    held = false;
    downs = e.button ? [] : [e];
    up = 0;
    const { target, clientX, clientY, pointerId, pointerType } = e;
    if (!e.button)
      timer = setTimeout(() => {
        held = pointerType === 'touch';
        target?.dispatchEvent(
          new PointerEvent('presshold', {
            ...{ bubbles: true, composed: true, isPrimary: true, buttons: 1 },
            ...{ clientX, clientY, pointerId, pointerType },
          }),
        );
      }, HOLD);
  });
  on('pointermove', (e) => {
    const from = downs.find((d) => d.pointerId === e.pointerId);
    if (!from || !strays(from, e)) return;
    clearTimeout(timer);
    downs = [];
  });
  on('pointercancel', () => {
    clearTimeout(timer);
    downs = [];
  });
  on('pointerup', (e) => {
    clearTimeout(timer);
    if (held) swallowClick('click', 400);
    if (++up < downs.length) return;
    const [a, b, more] = downs;
    downs = [];
    if (!b || more || held || e.timeStamp - a.timeStamp > TWO_TAP) return;
    swallowClick('click', 400);
    setTimeout(() => rightClick(a, b));
  });
  addEventListener(
    'contextmenu',
    (e) => {
      if (!e.isTrusted || (e as PointerEvent).pointerType !== 'touch' || isTyping(e.target as Element)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
}
