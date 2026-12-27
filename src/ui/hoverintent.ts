const SLOW = 0.2,
  REST = 120;

interface ArmOptions {
  moved?: boolean;
  extra?: number;
}
export interface HoverGate {
  arm(el: Element, opts?: ArmOptions): void;
  stop(): void;
}
interface Pending {
  el: Element | null;
  run: () => void;
  quick?: () => boolean;
  moved: boolean;
  from: number;
  extra: number;
  timer: number;
}

const pending = new Set<Pending>();
let fastAt = 0,
  held = false,
  lastX = NaN,
  lastY = NaN,
  fromX = Infinity,
  fromY = Infinity,
  fromAt = 0;

const enters = (a: Animation): boolean =>
  !('transitionProperty' in a) || /^(opacity|translate|scale|transform)$/.test(a.transitionProperty as string);
function steady(el: Element): boolean {
  const host = el.parentElement?.closest<HTMLElement>('.fx, .edge-bar, [popover], dialog, .mv-panel');
  return (
    !host ||
    (!host.hidden &&
      !host.matches('.leaving, .peek') &&
      !host.getAnimations().some((a) => a.playState !== 'finished' && enters(a)))
  );
}
function check(p: Pending): void {
  clearTimeout(p.timer);
  if (!p.el || !p.moved || held) return;
  const wait = p.quick?.() ? 0 : Math.max(fastAt, p.from) + REST + p.extra - performance.now();
  if (wait > 0) p.timer = setTimeout(() => pass(p), wait);
  else pass(p);
}
function pass(p: Pending): void {
  const { el } = p;
  p.el = null;
  pending.delete(p);
  if (el?.isConnected) p.run();
}
const passive = { capture: true, passive: true };
addEventListener(
  'pointermove',
  (e) => {
    if (e.pointerType === 'touch' || (e.screenX === lastX && e.screenY === lastY)) return;
    lastX = e.screenX;
    lastY = e.screenY;
    held = e.buttons > 0;
    const now = performance.now(),
      gap = now - fromAt,
      fast = Math.hypot(lastX - fromX, lastY - fromY) > SLOW * Math.min(50, Math.max(16, gap));
    if (fast) fastAt = now;
    if (fast || gap >= 16) [fromX, fromY, fromAt] = [lastX, lastY, now];
    for (const p of pending) {
      p.moved ||= steady(p.el!);
      check(p);
    }
  },
  passive,
);
function rearm(p: Pending): void {
  clearTimeout(p.timer);
  p.moved = false;
  p.from = performance.now();
}
addEventListener(
  'pointerdown',
  (e) => {
    if (e.pointerType === 'touch') return;
    held = true;
    pending.forEach(rearm);
  },
  passive,
);
for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, () => (held = false), passive);
addEventListener(
  'scroll',
  (e) => {
    for (const p of pending) if ((e.target as Node).contains(p.el)) rearm(p);
  },
  passive,
);

export function hoverGate(run: () => void, quick?: () => boolean): HoverGate {
  const p: Pending = { el: null, run, quick, moved: false, from: 0, extra: 0, timer: 0 };
  const stop = (): void => {
    clearTimeout(p.timer);
    p.el = null;
    pending.delete(p);
  };
  return {
    arm(el, { moved = false, extra = 0 } = {}) {
      if (p.el === el) return;
      stop();
      Object.assign(p, { el, extra, moved: moved && steady(el), from: performance.now() });
      pending.add(p);
      check(p);
    },
    stop,
  };
}
