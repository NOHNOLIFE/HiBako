export interface Span {
  index: number;
  a: number;
  b: number;
}
export interface Segment {
  spans: Span[];
  alone?: boolean;
}
export const UP = 1,
  DOWN = 2;

export function linksOf(segs: Segment[]): Map<number, number> {
  const links = new Map<number, number>();
  for (const seg of segs)
    for (let j = 1; j < seg.spans.length; j++) {
      const x = seg.spans[j - 1].index,
        y = seg.spans[j].index;
      if (x === y) continue;
      links.set(x, (links.get(x) ?? 0) | DOWN);
      links.set(y, (links.get(y) ?? 0) | UP);
    }
  return links;
}
export const joinName = (bits: number): 'up' | 'down' | 'both' | null =>
  bits === (UP | DOWN) ? 'both' : bits === DOWN ? 'down' : bits === UP ? 'up' : null;

export function nextSpan(
  seg: Segment | null | undefined,
  k: number,
  wrap = false,
): { index: number; a: number; same: boolean } | null {
  if (!seg || seg.alone) return null;
  const j = seg.spans.findLastIndex((s) => s.index === k);
  if (j < 0) return null;
  const s = j < seg.spans.length - 1 ? seg.spans[j + 1] : wrap ? seg.spans[0] : null;
  return s && { index: s.index, a: s.a, same: s.index === k };
}

export function cutBack(
  seg: Segment | null | undefined,
  k: number,
  own: number,
  t: number,
  prev: number,
  near: number,
): Span | null {
  if (!seg || seg.alone) return null;
  const last = seg.spans.at(-1);
  if (!last) return null;
  return last.index === k && last.b < own - 0.01 && t >= last.b - near && t - prev < 2 ? seg.spans[0] : null;
}
