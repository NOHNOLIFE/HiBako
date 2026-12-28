import { hoverGate } from './hoverintent.ts';

const TIP = 'data-tip',
  SHOW = 330,
  GRACE = 500,
  STAY = 1800,
  GAP = 8,
  EDGE = 8,
  CURSOR = 20,
  FINGER = 24,
  BIG = 96;

let tip: HTMLElement | null = null,
  hot: Element | null = null,
  cur: Element | null = null,
  observer: MutationObserver | null = null,
  shown = false,
  byTouch = false,
  point = { x: 0, y: 0 },
  timer = 0,
  guard = 0,
  stayTimer = 0,
  leftAt = 0,
  installed = false;
const autoLabel = new WeakMap<Element, string>(),
  bodies = new WeakMap<Element, () => Node[]>();

export const tipOf = (el: Element): string => el.getAttribute(TIP) ?? '';

export function tipAnchor(target: EventTarget | null): Element | null {
  const el = target instanceof Element ? target.closest(`[${TIP}]`) : null;
  return el && tipOf(el) ? el : null;
}

export function setTip(el: Element, label: string): void {
  if (el.getAttribute(TIP) !== label) el.setAttribute(TIP, label);
  const prev = autoLabel.get(el);
  if (el.hasAttribute('aria-label') && el.getAttribute('aria-label') !== prev) return;
  if (!label || el.hasAttribute('aria-labelledby') || el.textContent?.trim()) {
    if (prev) el.removeAttribute('aria-label');
    autoLabel.delete(el);
    return;
  }
  if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
  autoLabel.set(el, label);
}

export const setTipBody = (el: Element, body: () => Node[]): void => void bodies.set(el, body);

function create(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'mv-tip surf';
  el.popover = 'manual';
  el.setAttribute('data-float', '');
  el.setAttribute('role', 'tooltip');
  el.setAttribute('aria-hidden', 'true');
  document.body.append(el);
  return el;
}

function place(anchor: Element): void {
  const el = tip!;
  el.replaceChildren(
    ...(bodies.get(anchor)?.() ??
      tipOf(anchor)
        .split('\n\n')
        .map((s) => {
          const p = document.createElement('p');
          p.textContent = s;
          return p;
        })),
  );
  const vw = document.documentElement.clientWidth,
    vh = document.documentElement.clientHeight,
    own = anchor.closest('button, .t-warn, .t-kinds, .t-pages, .bk-pages'),
    tile = own ? null : anchor.closest('.tile'),
    bar = own ? null : anchor.closest('.sm-list')?.parentElement?.getBoundingClientRect(),
    r = (tile ?? anchor).getBoundingClientRect(),
    name = own?.closest('.tile')?.querySelector(':scope > .t-nm')?.getBoundingClientRect(),
    top = name?.height ? Math.min(r.top, name.top) : r.top,
    w = el.offsetWidth,
    h = el.offsetHeight,
    put = (side: string, x: number, y: number): void => {
      el.dataset.side = side;
      el.style.left = Math.round(Math.max(EDGE, Math.min(vw - w - EDGE, x))) + 'px';
      el.style.top = Math.round(Math.max(EDGE, Math.min(vh - h - EDGE, y))) + 'px';
    };
  if (bar) {
    const x = bar.left > vw - bar.right ? bar.left - GAP - w : bar.right + GAP,
      y = r.top + (r.height - h) / 2;
    if (x >= EDGE && x + w <= vw - EDGE) return put('beside', x, Math.max(bar.top, Math.min(bar.bottom - h, y)));
  }
  const tall = !tile && r.height > BIG,
    x = (!tile && r.width > BIG ? point.x : r.left + r.width / 2) - w / 2,
    above = (tall ? point.y - (byTouch ? FINGER : 0) : top) - GAP - h,
    below = Math.max(tall ? 0 : r.bottom + GAP, point.y + CURSOR),
    under = above < EDGE || (anchor.matches('.t-nm') && below + h <= vh - EDGE);
  put(under ? 'below' : 'above', x, under ? below : above);
}

function show(): void {
  timer = 0;
  const el = cur;
  if (!el || !el.isConnected || !tipOf(el) || el.hasAttribute('data-popped')) return hideTip();
  tip ??= create();
  if (!tip.matches(':popover-open')) {
    try {
      tip.showPopover();
    } catch {
      return hideTip();
    }
    if (!tip.matches(':popover-open')) return hideTip();
  }
  shown = true;
  place(el);
  observer ??= new MutationObserver(() => {
    if (!cur || !tipOf(cur)) hideTip();
    else place(cur);
  });
  observer.observe(el, { attributes: true, attributeFilter: [TIP] });
  clearInterval(guard);
  guard = setInterval(watch, 500);
}

function watch(): void {
  const el = cur;
  if (!el || !el.isConnected || (!byTouch && el === hot && !el.matches(':hover'))) hideTip();
}

let swap = false;
const gate = hoverGate(show, () => swap);
export function hideTip(): void {
  gate.stop();
  clearTimeout(timer);
  clearTimeout(stayTimer);
  clearInterval(guard);
  observer?.disconnect();
  timer = guard = stayTimer = 0;
  cur = null;
  byTouch = false;
  if (shown) {
    shown = false;
    leftAt = performance.now();
    if (tip?.matches(':popover-open')) tip.hidePopover();
  }
}

function unhot(): void {
  hideTip();
  hot = null;
}

function over(e: PointerEvent): void {
  if (e.pointerType === 'touch') return;
  const el = tipAnchor(e.target);
  if (el === hot) return;
  swap = shown;
  const warm = performance.now() - leftAt < GRACE;
  unhot();
  if (!el) return;
  hot = cur = el;
  point = { x: e.clientX, y: e.clientY };
  gate.arm(el, { extra: warm ? 0 : SHOW });
}

function move(e: PointerEvent): void {
  if (hot && !shown && e.pointerType !== 'touch') point = { x: e.clientX, y: e.clientY };
}

function leaveWindow(e: PointerEvent): void {
  if (e.pointerType !== 'touch' && !e.relatedTarget && hot) unhot();
}

function press(e: PointerEvent): void {
  const el = tipAnchor(e.target);
  if (e.pointerType !== 'touch' || !el) return;
  byTouch = true;
  point = { x: e.clientX, y: e.clientY };
  cur = el;
  show();
}

function up(e: PointerEvent): void {
  if (!byTouch) return;
  if (e.type === 'pointercancel') hideTip();
  else stayTimer = setTimeout(hideTip, STAY);
}

const MOD = new Set(['Control', 'Shift', 'Alt', 'Meta']);
function key(e: KeyboardEvent): void {
  if (!MOD.has(e.key) && cur) hideTip();
}

export function install(): void {
  if (installed || typeof HTMLElement.prototype.showPopover !== 'function') return;
  installed = true;
  const opts = { capture: true, passive: true };
  const on = <E extends Event>(type: string, fn: (e: E) => void): void =>
    document.addEventListener(type, fn as (e: Event) => void, opts);
  on<PointerEvent>('pointerover', over);
  on<PointerEvent>('pointermove', move);
  on<PointerEvent>('pointerout', leaveWindow);
  on('pointerdown', hideTip);
  on<PointerEvent>('presshold', press);
  on<PointerEvent>('pointerup', up);
  on<PointerEvent>('pointercancel', up);
  on('keydown', key);
  for (const type of ['scroll', 'wheel', 'dragstart', 'visibilitychange']) on(type, () => cur && hideTip());
  on('contextmenu', () => !byTouch && hideTip());
  on('beforetoggle', (e: Event) => {
    if ((e as ToggleEvent).newState === 'open' && e.target !== tip) hideTip();
  });
  addEventListener('blur', () => unhot());
}
