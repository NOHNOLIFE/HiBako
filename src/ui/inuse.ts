const RECENT = 800;
let touch = false,
  held: Element | null = null,
  last: Element | null = null,
  upAt = -Infinity;
const passive = { capture: true, passive: true };
const mark = (): unknown => document.documentElement.toggleAttribute('data-touch', touch);
function lift(): void {
  if (!held) return;
  held = null;
  upAt = performance.now();
  mark();
}
addEventListener(
  'pointerdown',
  (e) => {
    if (!e.isPrimary) return;
    touch = e.pointerType !== 'mouse';
    held = last = e.target instanceof Element ? e.target : null;
  },
  passive,
);
addEventListener(
  'pointermove',
  (e) => {
    if (e.pointerType !== 'mouse') return;
    if (touch) {
      touch = false;
      mark();
    }
    if (!e.buttons) lift();
  },
  passive,
);
for (const type of ['pointerup', 'pointercancel'] as const)
  addEventListener(type, (e) => e.isPrimary && e.pointerType !== 'touch' && lift(), passive);
for (const type of ['touchend', 'touchcancel'] as const)
  addEventListener(type, (e) => e.touches.length || lift(), passive);

export const touching = (): boolean => touch;
export const pressing = (): boolean => !!held?.isConnected;
export const inUse = (el: Element | null | undefined): boolean =>
  !!el &&
  (touch
    ? el.contains(last) && (pressing() || performance.now() - upAt < RECENT)
    : el.matches(':hover') || !!el.querySelector(':hover'));
export function afterRest(ms: number, run: () => void): () => void {
  const from = performance.now();
  let timer = 0;
  const wait = (): void => {
    const left = pressing() ? ms : Math.max(from, upAt) + ms - performance.now();
    if (left > 0) timer = setTimeout(wait, left);
    else run();
  };
  wait();
  return () => clearTimeout(timer);
}
