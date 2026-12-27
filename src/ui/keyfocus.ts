import type { Ctx } from '../types/ctx.ts';
import { openDialog } from './dom.ts';

const PAGES = new Set(['reader', 'player', 'text']),
  TYPING =
    'input:not([type="range"]):not([type="checkbox"]):not([type="radio"]),textarea,select,[contenteditable="true"]';

export const isTyping = (el: Element | null | undefined): boolean => !!el?.closest(TYPING);

export function install(ctx: Ctx): void {
  const inPage = (): boolean => PAGES.has(ctx.route.current()) && !openDialog(),
    ours = (el: Element | null): el is Element => !!el && inPage() && !el.closest('dialog,[popover]');
  addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target instanceof Element ? e.target : null,
        a = document.activeElement;
      if (!e.button && inPage() && t && !t.closest('dialog') && !isTyping(t) && a instanceof HTMLElement && isTyping(a))
        a.blur();
    },
    true,
  );
  addEventListener(
    'mousedown',
    (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (
        e.button ||
        !t ||
        t.closest('dialog') ||
        !(inPage() || t.closest('.hover-pop')) ||
        isTyping(t) ||
        t.matches('input[type="range"]')
      )
        return;
      const el = t.closest<HTMLElement>('button,[tabindex],a[href],input');
      if (!el || isTyping(el) || el.matches('.dr-scroll')) return;
      if (el === t && (e.offsetX >= el.clientWidth || e.offsetY >= el.clientHeight)) return;
      e.preventDefault();
    },
    true,
  );
  const blurRange = (): void => {
    const a = document.activeElement;
    if (a instanceof HTMLInputElement && a.type === 'range' && inPage()) a.blur();
  };
  addEventListener('pointerup', blurRange, true);
  addEventListener('pointercancel', blurRange, true);
  addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Tab' && ours(document.activeElement ?? document.body)) e.preventDefault();
    },
    true,
  );
}
