import type { Book, Page, Seconds } from '../types/model.ts';
import type { Timeline } from './timeline.ts';
import { seps, at, length } from './timeline.ts';

export interface BarMarkItem {
  t: Seconds;
  id?: string;
}
export interface BarMarkGroup {
  book?: Book | null;
  page: Page;
  items: readonly BarMarkItem[];
}
export type BarMarkNode =
  { type: 'sep'; left: number } | { type: 'mark'; left: number; t: Seconds; g: number; k: number };
export interface BarMarkLayout {
  L: Seconds;
  gaps: number[];
  nodes: BarMarkNode[];
}

export const GAP_MIN = 0.025;
const pct = (u: number, L: number): number => Math.min(100, Math.max(0, (u / L) * 100));

export function layoutBar(tl: Timeline | null | undefined, groups: readonly BarMarkGroup[]): BarMarkLayout {
  const L = length(tl),
    nodes: BarMarkNode[] = [],
    gaps: number[] = [];
  if (!L) return { L, gaps, nodes };
  const min = L * GAP_MIN;
  let last = 0;
  for (const s of seps(tl)) {
    if (!s.file) nodes.push({ type: 'sep', left: pct(s.u, L) });
    else if (s.u - last >= min && L - s.u >= min) {
      gaps.push((s.u / L) * 100);
      last = s.u;
    }
  }
  groups.forEach((g, gi) => {
    g.items.forEach((x, k) => {
      const u = at(tl, g.book, g.page, x.t);
      if (u != null) nodes.push({ type: 'mark', left: pct(u, L), t: x.t, g: gi, k });
    });
  });
  return { L, gaps, nodes };
}
