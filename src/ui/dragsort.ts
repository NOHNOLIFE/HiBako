import type { TileLayout } from '../core/tilegrid.ts';
import { cell } from '../core/tilegrid.ts';
import { extend } from '../core/lang.ts';
import { strays } from '../core/press.ts';
import { settle } from './dragscroll.ts';
import { cancelPress } from './gesture.ts';
import { make, say } from './dom.ts';

extend({
  dragFiltered: [
    'Dragging to reorder is unavailable while a search or filter is active. Clear it first.',
    '有搜索或筛选时不能拖动排序，请先清除',
    '検索や絞り込み中はドラッグで並べ替えられません。先に解除してください',
    '검색이나 필터가 켜져 있으면 끌어서 정렬할 수 없습니다. 먼저 해제하세요',
  ],
});

export interface DropAim<V> {
  line: { x: number; y: number; w: number; h: number };
  value: V;
}
export function dropLine(
  L: TileLayout,
  k: number,
  end: boolean,
  flat: boolean,
  top?: number,
): DropAim<unknown>['line'] {
  const c = cell(L, k),
    y = Math.min(top ?? c.top, c.top);
  if (flat) return { x: c.x + 6, y: Math.max(0, (end ? c.top + c.h : y) - 1), w: c.w - 12, h: 2 };
  const out = L.gap && L.gap / 2 + 2,
    x = end ? c.x + c.w + L.gap / 2 - 2 : c.x - L.gap / 2 - 2,
    right = L.left + L.n * (L.w + L.gap) - L.gap;
  return { x: Math.max(-out, Math.min(right - 4 + out, x)), y, w: 4, h: c.top + c.h - y };
}
export interface DragSortOptions<V> {
  area: HTMLElement;
  scroller: HTMLElement;
  layer: HTMLElement;
  grab(target: Element): boolean;
  hold(target: Element): boolean;
  count(): number;
  why?(): string;
  start?(): void;
  across?(): boolean;
  aim(x: number, y: number): DropAim<V> | null;
  drop(value: V): void;
  end?(): void;
}
export interface DragSortHandle {
  cancel(): boolean;
  stop(): void;
}
interface Drag<V> {
  down: PointerEvent;
  held: boolean;
  touch: boolean;
  cx: number;
  cy: number;
  active: boolean;
  moved: boolean;
  noted: boolean;
  aim: DropAim<V> | null;
  frame: number;
}
const EDGE = 70,
  SPEED = 20;

export function dragSort<V>(o: DragSortOptions<V>): DragSortHandle {
  const { area, scroller, layer } = o,
    line = make('div', 'drag-line'),
    ghost = make('div', 'drag-ghost');
  ghost.popover = 'manual';
  ghost.setAttribute('data-float', '');
  line.hidden = true;
  let drag: Drag<V> | null = null,
    swallow = false;
  function aim(): void {
    if (!drag) return;
    const to = (drag.aim = o.aim(drag.cx, drag.cy));
    line.hidden = !to;
    if (!to) return;
    if (line.parentNode !== layer) layer.append(line);
    const { x, y, w, h } = to.line;
    Object.assign(line.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  }
  function follow(): void {
    if (!drag) return;
    drag.frame = requestAnimationFrame(() => {
      if (!drag?.active) return;
      const r = scroller.getBoundingClientRect(),
        edge = Math.min(EDGE, r.height / 4),
        [up, down] = o.across?.() ? [drag.cx - r.left, r.right - drag.cx] : [drag.cy - r.top, r.bottom - drag.cy];
      const dy = !drag.moved
        ? 0
        : up < edge
          ? -(1 - Math.max(0, up) / edge) * SPEED
          : down < edge
            ? (1 - Math.max(0, down) / edge) * SPEED
            : 0;
      if (dy) {
        scroller.scrollTop += dy;
        aim();
      }
      follow();
    });
  }
  function stop(): void {
    if (!drag) return;
    const d = drag;
    drag = null;
    cancelAnimationFrame(d.frame);
    area.removeEventListener('touchmove', block);
    if (d.moved || d.noted) {
      const id = d.down.pointerId;
      if (scroller.hasPointerCapture(id)) scroller.releasePointerCapture(id);
      swallow = true;
      setTimeout(() => (swallow = false), 0);
    }
    line.remove();
    line.hidden = true;
    ghost.remove();
    if (d.active) area.classList.remove('drag-sorting');
    o.end?.();
  }
  const block = (e: TouchEvent): void => {
    if (drag?.held) e.preventDefault();
  };
  function begin(): void {
    const d = drag!;
    const why = o.why?.() ?? '';
    if (why) {
      if (!d.noted) say(why);
      d.noted = true;
      return;
    }
    d.active = true;
    area.classList.add('drag-sorting');
    ghost.textContent = String(o.count());
    (area.closest('dialog') ?? document.body).append(ghost);
    ghost.showPopover();
    ghost.style.transform = 'translate(' + (d.cx + 14) + 'px,' + (d.cy + 14) + 'px)';
    o.start?.();
    follow();
  }
  area.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary || !(e.target instanceof Element)) return;
    stop();
    const touch = e.pointerType === 'touch',
      held = !touch && o.grab(e.target);
    drag = {
      ...{ down: e, held, touch, cx: e.clientX, cy: e.clientY },
      ...{ active: false, moved: false, noted: false, aim: null, frame: 0 },
    };
    if (touch) area.addEventListener('touchmove', block, { passive: false });
  });
  area.addEventListener('presshold', (e) => {
    if (!drag || drag.held || e.pointerId !== drag.down.pointerId) return;
    if (!(e.target instanceof Element) || !o.hold(e.target)) return stop();
    drag.held = true;
    cancelPress();
    settle(e.pointerId, true);
    if (!drag.touch) begin();
  });
  area.addEventListener('dragstart', (e) => drag && e.preventDefault());
  scroller.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.down.pointerId) return;
    if (!(e.buttons & 1) && !drag.touch) return stop();
    drag.cx = e.clientX;
    drag.cy = e.clientY;
    if (!drag.moved) {
      if (!strays(drag.down, e)) return;
      if (!drag.held) return stop();
      if (!drag.active) begin();
      if (!drag.active) return;
      drag.moved = true;
      scroller.setPointerCapture(e.pointerId);
    }
    ghost.style.transform = 'translate(' + (e.clientX + 14) + 'px,' + (e.clientY + 14) + 'px)';
    aim();
  });
  const finish =
    (cancel: boolean) =>
    (e: PointerEvent): void => {
      if (!drag || e.pointerId !== drag.down.pointerId) return;
      const { active, aim: to } = drag;
      stop();
      if (!cancel && active && to) o.drop(to.value);
    };
  scroller.addEventListener('pointerup', finish(false));
  scroller.addEventListener('pointercancel', finish(true));
  scroller.addEventListener(
    'click',
    (e) => {
      if (!swallow) return;
      swallow = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );
  return {
    cancel() {
      if (!drag?.active) return false;
      stop();
      return true;
    },
    stop,
  };
}
