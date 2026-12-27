const HOLD = 900;
const live = new Map<Element, number>();
let timer = 0,
  installed = false;

function sweep(): void {
  timer = 0;
  const now = performance.now();
  let next = Infinity;
  for (const [el, until] of live) {
    if (until <= now) {
      live.delete(el);
      el.removeAttribute('data-sb');
    } else next = Math.min(next, until);
  }
  if (live.size) timer = setTimeout(sweep, next - now + 16);
}

function onScroll(e: Event): void {
  const el = e.target;
  if (!(el instanceof Element)) return;
  if (!live.has(el)) el.setAttribute('data-sb', '');
  live.set(el, performance.now() + HOLD);
  timer ||= setTimeout(sweep, HOLD);
}

export function install(): void {
  if (installed) return;
  installed = true;
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
}
