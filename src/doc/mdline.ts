export interface MdLine {
  rect: DOMRect;
  text(max: number): string;
}
const ROW = 'p, li, tr, pre, h1, h2, h3, h4, h5, h6',
  CELL = 'td, th';

export function mdLine(el: HTMLElement, y: number): MdLine | null {
  const range = document.createRange(),
    walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let rect: DOMRect | null = null,
    from: Text | null = null,
    best = Infinity;
  while (walker.nextNode()) {
    range.selectNodeContents(walker.currentNode);
    for (const r of range.getClientRects()) {
      const off = Math.max(r.top - y, y - r.bottom, 0);
      if (off < best) [best, rect, from] = [off, r, walker.currentNode as Text];
    }
  }
  if (!rect || !from) return null;
  const line = rect,
    first = from;
  return { rect: line, text: (max) => textFrom(walker, range, first, line.top + 1, max) };
}

function textFrom(walker: TreeWalker, range: Range, from: Text, top: number, max: number): string {
  let lo = 0,
    hi = from.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    range.setStart(from, Math.max(0, mid - 8));
    range.setEnd(from, mid + 1);
    if ((Array.from(range.getClientRects()).at(-1)?.bottom ?? 0) <= top) lo = mid + 1;
    else hi = mid;
  }
  let text = from.data.slice(lo),
    prev: Text = from;
  walker.currentNode = from;
  while (text.length < max && walker.nextNode()) {
    const node = walker.currentNode as Text,
      same = (of: string): boolean => node.parentElement!.closest(of) === prev.parentElement!.closest(of);
    text += (same(ROW) && node.previousSibling?.nodeName !== 'BR' ? (same(CELL) ? '' : ' ') : '\n') + node.data;
    prev = node;
  }
  return text;
}
