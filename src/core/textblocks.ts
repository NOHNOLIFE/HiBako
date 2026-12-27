export const BLOCK_CHARS = 600;
const BLOCK_LINES = 24;

export interface TextBlocks {
  readonly count: number;
  readonly starts: readonly number[];
  readonly units: readonly number[];
  readonly lines: readonly number[];
}

const BOM = String.fromCharCode(0xfeff);

export const normalizeText = (s: string): string => (s.startsWith(BOM) ? s.slice(1) : s).replace(/\r\n?/g, '\n');

const lowSurrogate = (c: number): boolean => c >= 0xdc00 && c <= 0xdfff;

function cut(text: string, from: number, max: number): number {
  const limit = from + max,
    floor = from + (max >> 1);
  for (const marks of ['。！？!?.…」』”', ' \t　，、,;；'])
    for (let i = limit; i > floor; i--) if (marks.includes(text[i - 1])) return i;
  return lowSurrogate(text.charCodeAt(limit)) ? limit - 1 : limit;
}

export function unitsOf(text: string, from: number, end: number): number {
  let width = 0;
  for (let i = from; i < end; i++) {
    const c = text.charCodeAt(i);
    if (c !== 10) width += c >= 0xd800 && c <= 0xdfff ? 0.5 : c >= 0x2e80 ? 1 : 0.55;
  }
  return width;
}

export function splitBlocks(text: string, max = BLOCK_CHARS): TextBlocks {
  const starts: number[] = [],
    units: number[] = [],
    lines: number[] = [];
  let from = 0,
    count = 0;
  const push = (end: number): void => {
    starts.push(from);
    units.push(unitsOf(text, from, end));
    lines.push(Math.max(1, count));
    from = end;
    count = 0;
  };
  for (let at = 0; at < text.length;) {
    const nl = text.indexOf('\n', at),
      end = nl < 0 ? text.length : nl + 1;
    if (end - from > max && at > from) push(at);
    while (end - from > max) {
      count = 1;
      push(cut(text, from, max));
    }
    at = end;
    if (at > from) count++;
    if (count >= BLOCK_LINES || at - from >= max) push(at);
  }
  if (from < text.length) push(text.length);
  const total = starts.length;
  starts.push(text.length);
  return { count: total, starts, units, lines };
}

export const estimateRows = (units: number, lines: number, perLine: number): number =>
  Math.max(lines, Math.round(units / perLine + lines / 2));

function lastAtMost(a: ArrayLike<number>, count: number, v: number): number {
  let lo = 0,
    hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (a[mid] <= v) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
}

export const blockAt = (b: TextBlocks, at: number): number => lastAtMost(b.starts, b.count, at);

export class Heights {
  private readonly size: Float64Array;
  private readonly tops: Float64Array;
  private clean = 0;
  constructor(sizes: readonly number[]) {
    this.size = Float64Array.from(sizes);
    this.tops = new Float64Array(sizes.length + 1);
  }
  get(i: number): number {
    return this.size[i] ?? 0;
  }
  set(i: number, h: number): void {
    if (this.size[i] === h) return;
    this.size[i] = h;
    this.clean = Math.min(this.clean, i);
  }
  top(i: number): number {
    for (; this.clean < i; this.clean++) this.tops[this.clean + 1] = this.tops[this.clean] + this.size[this.clean];
    return this.tops[i];
  }
  get total(): number {
    return this.top(this.size.length);
  }
  indexAt(y: number): number {
    this.top(this.size.length);
    return lastAtMost(this.tops, this.size.length, y);
  }
}

export function textScale(a: number, b: number, k: number) {
  const from = a * k,
    to = from + (b - a);
  return {
    a,
    b,
    k,
    toScroll: (v: number): number => (k === 1 ? v : v < a ? v * k : v <= b ? from + (v - a) : to + (v - b) * k),
    toLayout: (y: number): number => (k === 1 ? y : y < from ? y / k : y <= to ? a + (y - from) : b + (y - to) / k),
  };
}

export function textProjection(
  blocks: TextBlocks,
  heights: Pick<Heights, 'top' | 'get'>,
  toScroll: (v: number) => number,
  origin: number,
): (at: number) => number {
  return (at) => {
    if (!blocks.count || !(at > 0)) return 0;
    const i = blockAt(blocks, at),
      start = blocks.starts[i];
    const fraction = Math.min(1, (at - start) / (blocks.starts[i + 1] - start));
    return origin + toScroll(heights.top(i) + heights.get(i) * fraction);
  };
}

export const percentLabel = (at: number, length: number): string =>
  (length ? Math.floor((Math.min(Math.max(at, 0), length) / length) * 100) : 0) + '%';

export function excerptAt(text: string, at: number, max = 40): string {
  const rest = text.slice(Math.max(0, at), Math.max(0, at) + max * 8).trimStart();
  const line = rest.split('\n', 1)[0].replace(/\s+/g, ' ').trim();
  return Array.from(line).slice(0, max).join('');
}

export const PASSAGE = 120;
export const PREVIEW = 400;
export const passageAt = (text: string, at: number): string =>
  Array.from(
    text
      .slice(Math.max(0, at), Math.max(0, at) + PASSAGE * 4)
      .replace(/\s+/g, ' ')
      .trim(),
  )
    .slice(0, PASSAGE)
    .join('');

export function remapOffset(from: string, to: string, at: number): number {
  let line = 0,
    start = 0;
  for (let i = from.indexOf('\n'); i >= 0 && i < at; i = from.indexOf('\n', i + 1)) {
    line++;
    start = i + 1;
  }
  let next = 0;
  for (; line > 0; line--) {
    const i = to.indexOf('\n', next);
    if (i < 0) break;
    next = i + 1;
  }
  const length = (s: string, a: number): number => {
    const i = s.indexOf('\n', a);
    return (i < 0 ? s.length : i) - a;
  };
  const old = length(from, start);
  return next + (old > 0 ? Math.floor((Math.min(at - start, old) / old) * length(to, next)) : 0);
}
