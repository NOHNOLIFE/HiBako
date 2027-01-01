export interface ColumnOptions {
  min?: number;
  cols?: number;
  gap?: number;
}
export interface ColumnsResult {
  n: number;
  w: number;
}
export interface TileGridOptions extends ColumnOptions {
  width: number;
  ratio: number;
  pad?: readonly [top: number, right: number, bottom: number, left: number];
  h?: number;
  head?: number;
  masonry?: (k: number) => number | null | undefined;
  keep?: MasonryKeep | null;
  flow?: boolean;
}
interface MasonryKeep {
  from: TileLayout;
  lo: number;
  hi: number;
  hold?: boolean;
  top?: 'rest' | 'flow';
}
interface Masonry {
  x: Float64Array;
  y: Float64Array;
  h: Float64Array;
  r: Float64Array;
  owed?: true;
  stale(k: number): boolean;
}
export interface TileGroup {
  start: number;
  n: number;
  slot: number;
}
export interface TileBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface TileLayout {
  rows: Float64Array;
  bands: Float64Array;
  heads: TileBox[] | null;
  round: Uint8Array | null;
  n: number;
  w: number;
  h: number;
  gap: number;
  m: Masonry | null;
  left: number;
  groups: TileGroup[];
  total: number;
  height: number;
}
export interface TileCell {
  g: number;
  x: number;
  top: number;
  w: number;
  h: number;
}
export interface TileRange {
  groups: number[];
  items: number[];
}

export const CARD = { normal: { min: 144, gap: 8 }, compact: { min: 96, gap: 4 } } as const;
export const grow = (width: number): number => 1 + 0.5 * Math.max(0, Math.min(1, (width - 500) / 2200));
export const CELL_MIN = CARD.compact.min;

export function columns(width: number, { min = 0, cols = 0, gap = 0 }: ColumnOptions = {}): ColumnsResult {
  const n = cols > 0 ? cols : Math.max(1, Math.floor((width + gap) / (min + gap)));
  return { n, w: Math.max(0, (width - gap * (n - 1)) / n) };
}

const zeros = (size: number): Float64Array => new Float64Array(size),
  SLACK = 0.1;

function stack(
  total: number,
  n: number,
  step: number,
  gap: number,
  top: number,
  raw: (k: number) => number,
  keep?: MasonryKeep | null,
): Masonry {
  const r = zeros(total).map((_, k) => raw(k)),
    m: Masonry = { x: zeros(total), y: zeros(total), h: zeros(total), r, stale: (k) => raw(k) !== r[k] },
    old = keep?.from.m,
    hs = zeros(n).fill(top),
    col = (k: number): number => Math.round(old!.x[k] / step);
  let end = -1,
    first = -1,
    moved = false,
    stirred = false;
  if (old) for (let k = 0; k < total; k++) if (old.y[k] <= keep!.hi + (keep!.hi - keep!.lo) / 2) end = k;
  const over = (k: number): boolean => k <= end && old!.y[k] + old!.h[k] < keep!.lo && keep!.top !== 'flow';
  for (let k = 0; k <= end; k++)
    if (over(k)) {
      if (keep!.top) m.r[k] = old!.r[k];
      hs[col(k)] = old!.y[k] + old!.h[k] + gap;
      for (const a of ['x', 'y', 'h'] as const) m[a][k] = old![a][k];
      moved ||= m.r[k] !== old!.r[k];
    } else {
      if (first < 0) first = k;
      if (old!.y[k] > keep!.hi) continue;
      if (keep!.hold) m.r[k] = old!.r[k];
      stirred ||= m.r[k] !== old!.r[k];
    }
  if (moved) {
    const ups = hs.slice(),
      sums = zeros(n);
    for (let k = end; k >= 0; k--) {
      if (!over(k)) continue;
      let q = 0;
      if (k > first) q = col(k);
      else for (let p = 1; p < n; p++) if (ups[p] > ups[q] + 0.5) q = p;
      m.x[k] = q * step;
      ups[q] -= m.r[k] + gap;
      sums[q] += m.r[k];
    }
    const up = Math.min(...ups);
    if (ups.some((y, q) => y - up > sums[q] * SLACK))
      return stirred
        ? stack(total, n, step, gap, top, raw, { ...keep!, top: 'flow' })
        : { ...stack(total, n, step, gap, top, raw, { ...keep!, top: 'rest' }), owed: true };
    const at = zeros(n).fill(top);
    for (let k = 0; k <= end; k++) {
      if (!over(k)) continue;
      const q = Math.round(m.x[k] / step),
        to = at[q] + m.r[k] * (1 + (ups[q] - up) / sums[q]);
      m.y[k] = Math.round(at[q]);
      m.h[k] = Math.round(to) - m.y[k];
      at[q] = to + gap;
    }
    hs.forEach((y, q) => (hs[q] = y + top - up));
  }
  for (let k = 0; k < total; k++) {
    if (over(k)) continue;
    let q = 0;
    if (k <= end) q = col(k);
    else for (let p = 1; p < n; p++) if (hs[p] < hs[q] - 0.5) q = p;
    m.x[k] = q * step;
    m.y[k] = hs[q];
    m.h[k] = k <= end && m.r[k] === old!.r[k] ? old!.h[k] : m.r[k];
    hs[q] += m.h[k] + gap;
  }
  return m;
}

export function layout(counts: readonly number[], o: TileGridOptions): TileLayout {
  const gap = o.gap ?? 0,
    [pt, pr, pb, left] = o.pad ?? [0, 0, 0, 0],
    { n, w } = columns(Math.max(0, o.width - left - pr), o),
    h = o.h ?? w * o.ratio,
    band = o.head ?? 0;
  let start = 0,
    slot = 0,
    bottom = pt;
  const groups = counts.map((c): TileGroup => {
      const rest = (n - (slot % n)) % n;
      if (c > rest && !o.flow) slot += rest;
      const G = { start, n: c, slot };
      start += c;
      slot += c;
      return G;
    }),
    total = start,
    old = o.keep?.from,
    m = o.masonry
      ? stack(
          total,
          n,
          w + gap,
          gap,
          pt,
          (k) => Math.round(w * (o.masonry!(k) || o.ratio)),
          old?.m && old.n === n && old.w === w && old.total === total ? o.keep : null,
        )
      : null,
    round = o.head === 0 && !gap ? new Uint8Array(total) : null,
    rows = zeros(m ? 0 : Math.ceil(slot / n)),
    bands = zeros(rows.length);
  if (m) {
    const last = new Int32Array(n).fill(-1),
      firsts = new Set(groups.map((G) => G.start));
    for (let k = 0; k < total; k++) {
      const q = Math.round(m.x[k] / (w + gap));
      if (round && firsts.has(k)) {
        round[k] |= 1;
        if (last[q] >= 0) round[last[q]] |= 8;
      }
      last[q] = k;
      bottom = Math.max(bottom, m.y[k] + m.h[k]);
    }
  } else {
    for (const G of groups) bands[Math.floor(G.slot / n)] = band;
    for (let r = 0, y = pt; r < rows.length; r++) {
      rows[r] = y + bands[r];
      bottom = rows[r] + h;
      y = bottom + gap;
    }
    if (round)
      for (const { slot: s } of groups) {
        const near = [s, s % n ? s - 1 : -1, s % n ? s - n - 1 : -1, s - n];
        near.forEach((at, corner) => {
          const k = itemAt(groups, at);
          if (k >= 0) round[k] |= 1 << corner;
        });
      }
  }
  const L: TileLayout = { rows, bands, heads: null, round, n, w, h, gap, m, left, groups, total, height: 0 };
  L.height = total ? bottom + pb : 0;
  if (o.head != null)
    L.heads = groups.map((G, g) => {
      const c = cell(L, G.start, g);
      return { x: c.x, y: c.top - band, w: Math.min(n - (G.slot % n), G.n) * (w + gap) - gap, h: band };
    });
  return L;
}

function lastGroup(groups: readonly TileGroup[], key: 'start' | 'slot', v: number): number {
  let a = 0,
    b = groups.length - 1;
  while (a < b) {
    const mid = (a + b + 1) >> 1;
    if (groups[mid][key] <= v) a = mid;
    else b = mid - 1;
  }
  return a;
}
function itemAt(groups: readonly TileGroup[], slot: number): number {
  const G = groups[lastGroup(groups, 'slot', slot)],
    j = slot - G.slot;
  return j >= 0 && j < G.n ? G.start + j : -1;
}
export const groupOf = (L: TileLayout, k: number): number => lastGroup(L.groups, 'start', k);

const slotOf = (G: TileGroup, k: number): number => G.slot + k - G.start;

export function cell(L: TileLayout, k: number, g: number = groupOf(L, k)): TileCell {
  const { w, h, m } = L;
  if (m) return { g, x: L.left + m.x[k], top: m.y[k], w, h: m.h[k] };
  const G = L.groups[g],
    s = slotOf(G, k),
    r = Math.floor(s / L.n),
    lift = r > Math.floor(G.slot / L.n) ? L.bands[r] : 0;
  return { g, x: L.left + (s % L.n) * (w + L.gap), top: L.rows[r] - lift, w, h };
}

export function range(L: TileLayout, lo: number, hi: number): TileRange {
  const groups: number[] = [],
    items: number[] = [];
  if (L.m) {
    for (let k = 0; k < L.total; k++)
      if (L.m.y[k] + L.m.h[k] >= lo && L.m.y[k] <= hi) {
        items.push(k);
        const g = groupOf(L, k);
        if (groups.at(-1) !== g) groups.push(g);
      }
    return { groups, items };
  }
  const { rows, bands, n } = L;
  let r = 0,
    e = rows.length;
  while (r < e) {
    const mid = (r + e) >> 1;
    if (rows[mid] + L.h < lo) r = mid + 1;
    else e = mid;
  }
  while (e < rows.length && rows[e] - bands[e] <= hi) e++;
  for (let g = lastGroup(L.groups, 'slot', r * n); g < L.groups.length && L.groups[g].slot < e * n; g++) {
    const G = L.groups[g],
      from = Math.max(0, r * n - G.slot),
      to = Math.min(G.n, e * n - G.slot);
    if (from < to) groups.push(g);
    for (let j = from; j < to; j++) items.push(G.start + j);
  }
  return { groups, items };
}

export function boxes(L: TileLayout, g: number, each = !!L.m || L.gap > 0): TileBox[] {
  const { start, n } = L.groups[g],
    out: TileBox[] = [];
  for (let k = start; k < start + n; k++) {
    const c = cell(L, k, g),
      row = each ? null : out.at(-1);
    if (row && c.top + c.h <= row.y + row.h) row.w = c.x + c.w - row.x;
    else out.push({ x: c.x, y: c.top, w: c.w, h: c.h });
  }
  return out;
}

export function hit(L: TileLayout, x: number, y: number, view: number): number {
  let k = -1,
    best = Infinity;
  for (const i of range(L, y - view, y + view).items) {
    const c = cell(L, i),
      d = Math.max(0, c.x - x, x - c.x - c.w) + 4 * Math.max(0, c.top - y, y - c.top - c.h);
    if (d < best) [k, best] = [i, d];
  }
  return k;
}

export function near(L: TileLayout, k: number, d: number, far = false, view = 0): number {
  if (!L.total || k < 0 || k >= L.total) return k;
  const c = cell(L, k),
    mid = (o: TileCell, q: number): number =>
      L.m ? o.top + o.h / 2 : L.rows[Math.floor(slotOf(L.groups[o.g], q) / L.n)] + L.h / 2,
    cx = c.x + c.w / 2,
    cy = mid(c, k),
    target = cy + d * (far ? view * 0.9 : 0),
    ahead: [number, number, number][] = [];
  for (let g = 0; g < L.groups.length; g++)
    for (let q = L.groups[g].start, e = q + L.groups[g].n; q < e; q++) {
      const o = cell(L, q, g),
        y = mid(o, q);
      if (d > 0 ? y > cy + 1 : y < cy - 1) ahead.push([q, o.x + o.w / 2, y]);
    }
  if (!ahead.length) return k;
  const closest = (list: [number, number, number][], f: (a: [number, number, number]) => number): number =>
    list.reduce((a, b) => (f(b) < f(a) ? b : a))[0];
  if (L.m) {
    const same = ahead.filter((a) => Math.abs(a[1] - cx) < c.w / 2);
    if (same.length) return closest(same, (a) => Math.abs(a[2] - target));
  }
  const row = ahead.reduce((best, a) => (Math.abs(a[2] - target) < Math.abs(best - target) ? a[2] : best), ahead[0][2]);
  return closest(
    ahead.filter((a) => Math.abs(a[2] - row) < 1),
    (a) => Math.abs(a[1] - cx),
  );
}
