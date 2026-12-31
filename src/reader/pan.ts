import type { Axis } from '../core/readingLayout.ts';
import type { ReaderView } from './types.ts';
import { slideStep, slideDone, turnSpan } from '../core/engine.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { icon, make, setLabel } from '../ui/dom.ts';
import { edgeNode, limitCue } from '../ui/turncue.ts';

extend({
  panBack: ['Previous view in image', '图内向前翻一屏', '画像内で前の画面へ', '이미지 안에서 이전 화면'],
  panNext: ['Next view in image', '图内向后翻一屏', '画像内で次の画面へ', '이미지 안에서 다음 화면'],
});

type Pan = NonNullable<ReturnType<ReaderView['local']>>;
export function directions(node: HTMLElement, p: Pan | null): void {
  let arrows = node.querySelector<HTMLElement>('.pan-arrows');
  if (!p) return arrows?.remove();
  if (!arrows) {
    arrows = make('div', 'pan-arrows');
    for (const d of [-1, 1]) {
      const key = d > 0 ? 'panNext' : 'panBack';
      const button = make('button', 'icon-btn pan-arrow');
      button.append(icon('chevron-down'));
      setLabel(button, t(key));
      button.dataset.label = key;
      button.dataset.pan = String(d);
      button.dataset.nodrag = '';
      arrows.append(button);
    }
    node.append(arrows);
  }
  arrows.classList.toggle('horizontal', p.axis === 'x');
  arrows.firstElementChild!.toggleAttribute('hidden', p.offset <= 0.01);
  arrows.lastElementChild!.toggleAttribute('hidden', p.offset >= p.max - 0.01);
}

const PULSE_MS = 520;
const panTimers = new WeakMap<HTMLElement, number>();
export function pulsePan(node: HTMLElement | null): void {
  const arrows = node?.querySelector<HTMLElement>('.pan-arrows');
  if (!arrows) return;
  clearTimeout(panTimers.get(arrows));
  arrows.classList.add('pan-pulse');
  panTimers.set(
    arrows,
    window.setTimeout(() => arrows.classList.remove('pan-pulse'), PULSE_MS),
  );
}

export function hitEdge(view: ReaderView, i: number, axis: Axis, d: number, held = false): void {
  const limit = i + ':' + axis + ':' + d;
  if (edgeNode()?.dataset.limit === limit) return;
  const image = view.panes[0].slots.get(i)?.getBoundingClientRect();
  if (!image) return;
  const area = view.main.getBoundingClientRect();
  const start = axis === 'y' ? Math.max(area.left, image.left) : Math.max(area.top, image.top);
  const end = axis === 'y' ? Math.min(area.right, image.right) : Math.min(area.bottom, image.bottom);
  const free = view.local(i)?.axis === axis || (view.single ? view.navigate(-d) >= 0 : view.max > 1);
  limitCue(axis, d, free, start, end, limit, held);
}

let glide: { i: number; to: number; frame: number } | null = null;
export const panning = () => glide != null;
export function stopPan(): void {
  if (glide) cancelAnimationFrame(glide.frame);
  glide = null;
}

export function softPan(view: ReaderView, i: number, d: number): void {
  const l = view.local(i);
  if (!l) return;
  const span = turnSpan(l.span);
  const from = glide?.i === i && Math.sign(glide.to - l.offset) === d ? glide.to : l.offset;
  const to = Math.max(0, Math.min(l.max, from + d * span));
  if (glide?.i === i && from === glide.to) {
    glide.to = to;
    return;
  }
  stopPan();
  if (to === l.offset) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return void view.pan(i, to - l.offset);
  const move = (glide = { i, to, frame: 0 });
  let last = performance.now(),
    v = 0;
  const tick = (now: number) => {
    const p = view.local(i);
    if (!p || p.max !== l.max || view.activity == null) return stopPan();
    const r = slideStep(p.offset, v, move.to, now - last, span);
    view.pan(i, r.y - p.offset);
    v = r.v;
    last = now;
    if (slideDone(r.y, v, move.to)) glide = null;
    else move.frame = requestAnimationFrame(tick);
  };
  move.frame = requestAnimationFrame(tick);
}
