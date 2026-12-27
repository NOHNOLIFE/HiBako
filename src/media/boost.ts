import type { Ctx } from '../types/ctx.ts';
import type { MediaState } from './types.ts';
import { BOOST } from '../core/control.ts';
import { strays } from '../core/press.ts';
import { settle } from '../ui/dragscroll.ts';
import { swallowClick } from '../ui/press.ts';

const CONTROLS =
  'button,a[href],input,textarea,select,[contenteditable],[role="slider"],[data-nodrag],[popover],dialog,.mv-bar';

export function install(ctx: Ctx, S: MediaState): void {
  let held: { block(e: TouchEvent): void; end(): void; check(): void; stop(): void } | null = null,
    taps = 0,
    tapAt = -Infinity;
  const full = matchMedia('(display-mode: fullscreen)');
  const playing = (): boolean => ctx.transport.running || (!!S.track && S.on(S.track));
  const live = (): boolean => playing() || !!S.track?.el.ended;
  function fits(el: Element): boolean {
    if (!playing() || el.closest(CONTROLS)) return false;
    if (ctx.deck.on) return !!el.closest('.deck-stage');
    if (!ctx.main.contains(el)) return false;
    return ctx.transport.running || S.watching(S.track) || S.track!.node.contains(el);
  }
  function hold(down: PointerEvent, el: Element): void {
    const hud = S.hudAt(el),
      life = new AbortController();
    let on = false,
      used = false,
      blocked = false;
    const paint = (): void =>
      hud.show('fast-forward', (ctx.transport.running || S.track?.kind !== 'audio' ? BOOST : 2) + '×', null, 0);
    function stop(): void {
      if (!on) return;
      on = false;
      ctx.transport.setBoost(false);
      hud.hide();
    }
    function end(): void {
      held = null;
      stop();
      life.abort();
      if (used) swallowClick('click', 400);
    }
    function click(e: TouchEvent): void {
      taps = e.timeStamp - tapAt < 500 ? taps + 1 : 1;
      tapAt = e.timeStamp;
      const { clientX, clientY, pointerId, pointerType } = down;
      el.dispatchEvent(
        new PointerEvent('click', {
          ...{ bubbles: true, cancelable: true, composed: true, detail: taps },
          ...{ clientX, clientY, pointerId, pointerType },
        }),
      );
    }
    const block = (e: TouchEvent): void => {
      e.preventDefault();
      blocked = e.defaultPrevented;
    };
    held = { block, end, stop, check: () => on && (live() ? paint() : stop()) };
    const listen = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void): void =>
      addEventListener(type, fn, { capture: true, passive: false, signal: life.signal });
    listen('presshold', () => {
      if (!live()) return;
      on = used = true;
      settle(down.pointerId, true);
      ctx.transport.setBoost(true);
      paint();
    });
    listen('pointermove', (e) => {
      if (e.pointerId !== down.pointerId) return;
      if (!(e.buttons & 1) || (!used && strays(down, e))) end();
    });
    for (const type of ['pointerup', 'pointercancel'] as const)
      listen(type, (e) => {
        if (e.pointerId !== down.pointerId) return;
        end();
        if (blocked && !used && type === 'pointerup') addEventListener('touchend', click, { once: true });
      });
    listen('blur', (e) => e.target === window && end());
    listen('keydown', (e) => {
      if (e.key !== 'Escape' || !on) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      stop();
    });
    listen('selectstart', (e) => used && e.preventDefault());
  }
  addEventListener(
    'pointerdown',
    (e) => {
      held?.end();
      if (e.isPrimary && !e.button && e.target instanceof Element && fits(e.target)) hold(e, e.target);
    },
    true,
  );
  const block = (e: TouchEvent): void => held?.block(e);
  const sync = (): void =>
    full.matches ? addEventListener('touchstart', block, { passive: false }) : removeEventListener('touchstart', block);
  full.addEventListener('change', sync);
  sync();
  ctx.on('media', (key) => {
    if (key === 'deck') held?.stop();
    else if (key === 'state') setTimeout(() => held?.check());
  });
  ctx.on('transport', (key) => key === 'running' && held?.check());
}
