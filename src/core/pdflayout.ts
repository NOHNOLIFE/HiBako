export interface PageStack {
  tops: number[];
  heights: number[];
}

export function stackPages(ratios: readonly number[], width: number, gap: number): PageStack {
  const tops: number[] = [],
    heights: number[] = [];
  let y = 0;
  for (const ratio of ratios) {
    const h = Math.max(1, Math.round(width * ratio));
    tops.push(y);
    heights.push(h);
    y += h + gap;
  }
  return { tops, heights };
}

function pageAt({ tops }: PageStack, y: number): number {
  let lo = 0,
    hi = tops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tops[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function locatePage(stack: PageStack, top: number): number {
  const i = pageAt(stack, top),
    frac = Math.max(0, top - stack.tops[i]) / stack.heights[i];
  if (frac < 1) return i + frac;
  return i + 1 < stack.tops.length ? i + 1 : i + 0.9999;
}

export function pageOffset(stack: PageStack, at: number): number {
  const i = Math.min(stack.tops.length - 1, Math.max(0, Math.floor(at) || 0)),
    frac = Math.min(1, Math.max(0, at - i || 0));
  return stack.tops[i] + frac * stack.heights[i];
}

export function visiblePages(stack: PageStack, top: number, height: number): [first: number, last: number] {
  let first = pageAt(stack, top);
  if (stack.tops[first] + stack.heights[first] <= top && first + 1 < stack.tops.length) first++;
  return [first, Math.max(first, pageAt(stack, top + height - 1))];
}

const SIDE = 8192;
export const PAGE_PIXELS = 12e6;
export const TOTAL_PIXELS = 40e6;
export const CACHE_PIXELS = 40e6;

export interface Cached {
  i: number;
  pixels: number;
  used: number;
  pinned: boolean;
}

export function evictions(entries: readonly Cached[], budget: number): number[] {
  let total = entries.reduce((sum, e) => sum + e.pixels, 0);
  const out: number[] = [];
  for (const e of entries.filter((x) => !x.pinned).sort((a, b) => a.used - b.used)) {
    if (total <= budget) break;
    total -= e.pixels;
    out.push(e.i);
  }
  return out;
}

export function outputScale(width: number, height: number, dpr: number): number {
  return Math.min(dpr, 3, Math.sqrt(PAGE_PIXELS / (width * height)), SIDE / width, SIDE / height);
}

export function renderPlan(stack: PageStack, width: number, dpr: number, first: number, last: number): number[] {
  const plan: number[] = [];
  let used = 0;
  const cost = (i: number) => width * stack.heights[i] * outputScale(width, stack.heights[i], dpr) ** 2;
  for (let i = first; i <= last; i++) {
    plan.push(i);
    used += cost(i);
  }
  for (const i of [last + 1, first - 1, last + 2]) {
    if (i < 0 || i >= stack.tops.length) continue;
    used += cost(i);
    if (used > TOTAL_PIXELS) break;
    plan.push(i);
  }
  return plan;
}
