import { layoutKind as kind, imageSize, cardWidth, videoSlot, CARD_H, CARD_PAD } from './model.ts';
import type { Size, PageSize } from './model.ts';

export type Axis = 'x' | 'y';

export interface Placement extends Size {
  left: number;
  top: number;
  first: number;
  last: number;
  axis: Axis;
}

const GAP = 8;
function frame(p: PageSize, w: number, h: number) {
  const s = imageSize(p, w, h, true);
  return { w: Math.min(w, s.w), h: Math.min(h, s.h), overflow: axisOf(s, w, h) };
}
export const axisOf = (s: Size, w: number, h: number): Axis | null =>
  s.w > w + 0.5 ? 'x' : s.h > h + 0.5 ? 'y' : null;

export function spreads(
  pages: readonly PageSize[],
  W: number,
  H: number,
  multi: boolean,
  hide?: Uint8Array,
  visible?: Placement,
  rtl = false,
) {
  const starts = new Array<number>(pages.length + 1).fill(0);
  const boxes = new Array<Placement | undefined>(pages.length);
  const next = (i: number) => {
    while (hide?.[i]) i++;
    return i;
  };
  let top = 0;
  for (let i = next(0); i < pages.length;) {
    const first = i,
      p = pages[i],
      k = kind(p);
    if (k === 'image' && (!p.w || !p.h)) {
      boxes[i] = { first: i, last: i, axis: 'y', w: W, h: H, left: 0, top: 0 };
      starts[i] = top;
      i = next(i + 1);
      top += H;
      starts.fill(top, first + 1, i + 1);
      continue;
    }
    const size =
      k === 'image'
        ? frame(p, W, H)
        : k === 'video'
          ? { ...videoSlot(p, W, H), overflow: null }
          : {
              w: k === 'doc' ? cardWidth(W, H) : W,
              h: k === 'doc' ? Math.min(CARD_H, H) - 2 * CARD_PAD : H,
              overflow: null,
            };
    const gap = k === 'doc' ? CARD_PAD : GAP;
    const horizontal = k === 'image' && size.overflow !== 'x' && size.h >= H - 0.5;
    const axis = horizontal ? 'x' : 'y';
    const span = horizontal ? W : H;
    const length = (s: Size) => (horizontal ? s.w : s.h);
    const items = [{ i, size }];
    let total = length(size),
      scale = 1;
    i = next(i + 1);
    if (k === 'doc' || (multi && k === 'image')) {
      while (i < pages.length && kind(pages[i]) === k) {
        if (visible && (i === visible.first || (first === visible.first && i > visible.last))) break;
        const q = pages[i];
        if (k === 'image' && (!q.w || !q.h)) break;
        const s = k === 'doc' ? size : frame(q, W, H);
        if (s.overflow === axis) break;
        const sum = total + length(s);
        const fit = Math.min(1, (span - (items.length + 2) * gap) / sum);
        if (fit < (k === 'image' && items.length === 1 ? 0.9 : 1)) break;
        scale = fit;
        total = sum;
        items.push({ i, size: s });
        i = next(i + 1);
      }
    }
    const last = items[items.length - 1].i;
    let cursor = (span - total * scale - (items.length - 1) * gap) / 2;
    for (const item of items) {
      const { overflow } = item.size;
      const w = overflow === 'x' ? W : item.size.w * scale,
        h = overflow === 'y' ? H : item.size.h * scale;
      boxes[item.i] = {
        first,
        last,
        axis,
        w,
        h,
        left: !horizontal ? (W - w) / 2 : rtl ? W - Math.max(0, cursor) - w : Math.max(0, cursor),
        top: horizontal ? (H - h) / 2 : Math.max(0, cursor),
      };
      cursor += length(item.size) * scale + gap;
    }
    starts.fill(top, first, last + 1);
    top += H;
    starts.fill(top, last + 1, i + 1);
  }
  return { starts, boxes };
}

export function beside(boxes: readonly (Placement | undefined)[], i: number, d: number, axis?: Axis): number {
  const b = boxes[i];
  if (!b) return -1;
  let j = (axis === b.axis ? i : d > 0 ? b.last : b.first) + d;
  while (j >= 0 && j < boxes.length && !boxes[j]) j += d;
  return boxes[j] ? j : -1;
}

export function lengths(pages: readonly PageSize[], W: number, H: number, hide?: Uint8Array) {
  const result = [0];
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i],
      k = kind(p);
    let weight = k === 'audio' || k === 'doc' ? CARD_H : (800 * (p.h || 1120)) / (p.w || 800);
    if (k === 'image' && p.w && p.h && p.w / p.h > 16 / 9) weight += (Math.max(0, imageSize(p, W, H).w - W) * 800) / W;
    result.push(result[i] + (hide?.[i] ? 0 : weight));
  }
  return result;
}
