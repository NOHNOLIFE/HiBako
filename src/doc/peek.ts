import { make } from '../ui/dom.ts';
import { hidePeek, peekHover, showPeek } from '../ui/peekpop.ts';
import type { PeekOwner } from '../ui/peekpop.ts';
import { scaleDown } from '../ui/scaledown.ts';

export interface DocPeek {
  text?: string;
  place: string;
  pic?: HTMLCanvasElement;
}
const WIDTH = 200;
let copy: HTMLCanvasElement | null = null;
function shrink(from: HTMLCanvasElement): HTMLCanvasElement {
  copy ??= make('canvas');
  copy.width = WIDTH * devicePixelRatio;
  copy.height = (copy.width * from.height) / from.width;
  const page = { x: 0, y: 0, w: from.width, h: from.height };
  copy.getContext('2d')!.drawImage(scaleDown(from, page, copy.width, copy.height), 0, 0);
  return copy;
}
export function docPeek(bar: HTMLElement, read: (e: PointerEvent) => DocPeek | null): void {
  let frame = 0,
    open = false,
    last: PointerEvent;
  const owner: PeekOwner = { cls: 'doc-peek', hide };
  function hide(): void {
    cancelAnimationFrame(frame);
    frame = 0;
    open = false;
    hidePeek(owner);
  }
  function show(): void {
    frame = 0;
    const p = bar.isConnected ? read(last) : null;
    if (!p) return hide();
    open = true;
    showPeek(owner, bar, last.clientX, {
      ...p,
      pic: p.pic && shrink(p.pic),
      ratio: p.pic && p.pic.width / p.pic.height,
    });
  }
  peekHover(bar, {
    shown: () => open,
    show(e) {
      last = e;
      frame ||= requestAnimationFrame(show);
    },
    hide,
  });
}
