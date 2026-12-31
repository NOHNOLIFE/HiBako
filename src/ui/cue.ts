import { make } from './dom.ts';

export type CueWhere = () => DOMRect | null;
export type Tone = 'mark' | 'virt' | 'here';
export interface CueHandle {
  set(tone: Tone, where: CueWhere): void;
  hide(): void;
}
const FLASH = 900,
  FOCUS_HOLD = 700,
  CORNER_MIN = 18,
  CORNER_INSET = 8;
let box: HTMLElement | null = null,
  track: CueWhere | null = null,
  frame = 0,
  timer = 0;

export function hideCue(): void {
  cancelAnimationFrame(frame);
  clearTimeout(timer);
  frame = timer = 0;
  track = null;
  box?.remove();
  box = null;
}
export function hideFocusCue(): void {
  if (box?.classList.contains('focus-cue')) hideCue();
}
export function showCue(
  where: CueWhere,
  { flash = false, tone = 'mark' }: { flash?: boolean | number; tone?: Tone } = {},
): CueHandle {
  hideCue();
  const el = (box = make('div', 'mark-cue' + (flash ? ' flash' : '')));
  const ms = flash === true ? FLASH : flash;
  let at = where;
  if (ms) el.style.animationDuration = ms + 'ms';
  el.setAttribute('aria-hidden', 'true');
  el.classList.add('tone-' + tone);
  document.body.append(el);
  const place = (): void => {
    const r = at();
    el.hidden = !r;
    if (r) {
      el.style.translate = `${r.left}px ${r.top}px`;
      el.style.width = r.width + 'px';
      el.style.height = r.height + 'px';
    }
    frame = requestAnimationFrame(place);
  };
  place();
  if (ms) timer = window.setTimeout(hideCue, ms);
  return {
    set(next, to) {
      el.classList.replace('tone-' + tone, 'tone-' + next);
      tone = next;
      at = to;
    },
    hide() {
      if (box === el) hideCue();
    },
  };
}
function placeCorner(el: HTMLElement): void {
  const r = track?.() ?? null;
  el.hidden = !r || r.width < CORNER_MIN || r.height < CORNER_MIN;
  if (r) el.style.translate = `${Math.round(r.left) + CORNER_INSET}px ${Math.round(r.top) + CORNER_INSET}px`;
}
export function showFocusCue(where: CueWhere): void {
  if (box?.classList.contains('mark-cue') && !box.classList.contains('flash')) return;
  hideCue();
  track = where;
  const el = (box = make('div', 'focus-cue'));
  el.setAttribute('aria-hidden', 'true');
  document.body.append(el);
  const loop = (): void => {
    placeCorner(el);
    frame = requestAnimationFrame(loop);
  };
  loop();
  timer = window.setTimeout(hideCue, FOCUS_HOLD);
}
export function fitRect(r: DOMRect, w: number, h: number): DOMRect {
  const k = Math.min(r.width / w, r.height / h);
  return new DOMRect(r.left + (r.width - w * k) / 2, r.top + (r.height - h * k) / 2, w * k, h * k);
}
export function clipRect(a: DOMRect, b: DOMRect): DOMRect | null {
  const left = Math.max(a.left, b.left),
    top = Math.max(a.top, b.top),
    w = Math.min(a.right, b.right) - left,
    h = Math.min(a.bottom, b.bottom) - top;
  return w > 0 && h > 0 ? new DOMRect(left, top, w, h) : null;
}
