import { shownRatio } from '../core/imagecrop.ts';
import { make } from './dom.ts';
import { hoverGate } from './hoverintent.ts';

const GAP = 8,
  EDGE = 4,
  SIDE = 150;

export interface PeekOwner {
  cls?: string;
  hide(): void;
}
export interface PeekView {
  pic?: HTMLElement | null;
  ratio?: number;
  cue?: string;
  name?: string;
  text?: string;
  place?: string;
}
let pop: Record<'el' | 'pic' | 'cue' | 'name' | 'text' | 'place', HTMLElement> | null = null,
  owner: PeekOwner | null = null;
function popup() {
  if (pop) return pop;
  const el = make('div'),
    pic = make('div', 'mv-peek-pic'),
    cue = make('div', 'mv-peek-sub'),
    name = make('div', 'mv-peek-name'),
    text = make('div', 'mv-peek-sub'),
    place = make('div', 'mv-peek-time');
  el.popover = 'manual';
  el.inert = true;
  el.append(pic, name, text, place);
  document.body.append(el);
  return (pop = { el, pic, cue, name, text, place });
}

export function showPeek(
  who: PeekOwner,
  bar: HTMLElement,
  x: number,
  view: PeekView,
  box: { left: number; top: number; right: number } = { left: 0, top: 0, right: innerWidth },
): void {
  if (owner !== who) owner?.hide();
  owner = who;
  const P = popup(),
    { el } = P;
  el.className = 'mv-peek surf ' + (who.cls ?? '');
  P.pic.hidden = !view.pic;
  if (view.pic) {
    if (P.pic.firstChild !== view.pic) P.pic.replaceChildren(view.pic, P.cue);
    const k = shownRatio(view.ratio ?? 1);
    P.pic.style.width = Math.round(SIDE * Math.sqrt(k)) + 'px';
    P.pic.style.height = Math.round(SIDE / Math.sqrt(k)) + 'px';
  }
  for (const key of ['cue', 'name', 'text', 'place'] as const) {
    P[key].textContent = view[key] ?? '';
    P[key].hidden = !view[key];
  }
  if (!el.matches(':popover-open')) el.showPopover();
  const r = bar.getBoundingClientRect(),
    w = el.offsetWidth,
    top = r.top - el.offsetHeight - GAP;
  el.style.left = Math.round(Math.min(box.right - w - EDGE, Math.max(box.left + EDGE, x - w / 2))) + 'px';
  el.style.top = Math.round(top < box.top + EDGE ? r.bottom + GAP : top) + 'px';
}
export function hidePeek(who: PeekOwner): void {
  if (owner !== who) return;
  owner = null;
  pop!.el.hidePopover();
}

export function peekHover(
  bar: HTMLElement,
  { shown, show, hide }: { shown(): boolean; show(e: PointerEvent): void; hide(): void },
): void {
  let last: PointerEvent;
  const gate = hoverGate(() => show(last)),
    away = (): void => {
      gate.stop();
      hide();
    };
  bar.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return void (e.buttons && show(e));
    if (e.buttons) return away();
    last = e;
    if (shown()) show(e);
    else gate.arm(bar, { moved: true });
  });
  bar.addEventListener('pointerdown', (e) => (e.pointerType === 'mouse' ? away() : show(e)));
  for (const type of ['pointerleave', 'pointerup', 'pointercancel'] as const) bar.addEventListener(type, away);
}
