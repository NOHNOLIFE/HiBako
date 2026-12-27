import type {
  BookBase,
  Bookmark,
  DefaultSort,
  DocBookmark,
  DocKind,
  Ordered,
  Page,
  PageKind,
  PageName,
  SortMode,
} from '../types/model.ts';
export interface PageNames {
  name: PageName;
  file?: string;
  src?: string;
}
export interface PageSize extends PageNames {
  w?: number;
  h?: number;
}
export type AvKind = 'video' | 'audio';
export const pageList = (book: Pick<BookBase, 'pages'>): Page[] => book.pages;
export const isImage = (name: string): boolean => /\.(avif|bmp|gif|ico|jfif|jpe?g|png|svg|webp|apng)$/i.test(name);
const KINDS = new Map<string, AvKind>([
  ...'mp4 m4v webm mkv mov ogv'.split(' ').map((x): [string, AvKind] => [x, 'video']),
  ...'mp3 flac wav ogg oga opus m4a aac weba'.split(' ').map((x): [string, AvKind] => [x, 'audio']),
]);
const DOCS = new Map<string, DocKind>([
  ['pdf', 'pdf'],
  ['txt', 'text'],
  ['md', 'text'],
]);
const UNSUPPORTED = new Set(
  'avi wmv flv f4v rmvb rm ts m2ts mts mpg mpeg vob 3gp 3g2 asf divx wma ape ac3 dts amr rar cbr 7z cb7 epub'.split(
    ' ',
  ),
);
export const extOf = (name: string | null | undefined): string => {
  const m = /\.([^./\\]+)$/.exec(name ?? '');
  return m ? m[1].toLowerCase() : '';
};
export const docKindOf = (name: string | null | undefined): DocKind | null => DOCS.get(extOf(name)) ?? null;
export const kindOf = (name: unknown): PageKind | null =>
  typeof name !== 'string'
    ? 'image'
    : (KINDS.get(extOf(name)) ?? (docKindOf(name) ? 'doc' : isImage(name) ? 'image' : null));
export const isContent = (name: unknown): boolean => kindOf(name) !== null;
export const unsupported = (name: string): boolean => UNSUPPORTED.has(extOf(name));
export const isPbf = (name: unknown): boolean => typeof name === 'string' && /\.pbf$/i.test(name);
const isAvName = (n: string) => ['video', 'audio'].includes(kindOf(n) ?? '');
export function pairPbf(names: string[], pbfs: string[]): Map<string, string> {
  const low = (s: string) => s.toLowerCase(),
    media = names.filter(isAvName),
    exact = new Map(media.map((n) => [low(n), n])),
    stems = new Map<string, string[]>(),
    out = new Map<string, string>(),
    rest: Array<[string, string]> = [];
  for (const n of media) {
    const s = stemOf(n);
    if (!stems.has(s)) stems.set(s, []);
    stems.get(s)!.push(n);
  }
  for (const p of pbfs) {
    const base = low(p.slice(0, -4)),
      m = exact.get(base);
    if (m) out.set(m, p);
    else rest.push([base, p]);
  }
  for (const [base, p] of rest) {
    const list = stems.get(base);
    if (list?.length === 1 && !out.has(list[0])) out.set(list[0], p);
  }
  return out;
}
export const isSub = (name: unknown): boolean => typeof name === 'string' && /\.(srt|vtt|ass|ssa|lrc)$/i.test(name);
const stemOf = (name: string) => stem(name).toLowerCase();
export function pairSubs(names: string[], subs: string[]): Map<string, string[]> {
  const stems = new Map<string, string[]>(),
    out = new Map<string, string[]>();
  for (const n of names)
    if (isAvName(n)) {
      const s = stemOf(n);
      if (!stems.has(s)) stems.set(s, []);
      stems.get(s)!.push(n);
    }
  for (const sub of subs) {
    const low = sub.toLowerCase();
    let best: string | null = null;
    for (let i = low.indexOf('.'); i > 0; i = low.indexOf('.', i + 1))
      if (stems.has(low.slice(0, i))) best = low.slice(0, i);
    for (const m of best == null ? [] : stems.get(best)!) {
      if (!out.has(m)) out.set(m, []);
      out.get(m)!.push(sub);
    }
  }
  for (const list of out.values()) list.sort(natural);
  return out;
}
export function defaultSub(media: string, subs: Iterable<string>): string | null {
  const list = [...subs].sort(natural),
    s = stemOf(media);
  return list.find((x) => stemOf(x) === s) ?? list[0] ?? null;
}
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
export const natural = (a: string, b: string): number => collator.compare(a, b) || (a > b ? 1 : a < b ? -1 : 0);
export function shuffled<T>(list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (out.length > 1 && out.every((v, i) => v === list[i])) [out[0], out[1]] = [out[1], out[0]];
  return out;
}
export const orderOf = (book: { ordered?: Ordered | null }): Ordered => book.ordered ?? 'nameAsc';
export const ownSort = (book: { sort?: SortMode | null }): SortMode | null => book.sort ?? null;
export function needsSort(
  book: {
    virtual?: boolean;
    sort?: SortMode | null;
    ordered?: Ordered | null;
    shuffleRevision?: DefaultSort['revision'];
  },
  defaults: DefaultSort,
): boolean {
  if (book.virtual) return false;
  const own = ownSort(book),
    mode = own ?? defaults.mode;
  return orderOf(book) !== mode || (own === null && mode === 'shuffle' && book.shuffleRevision !== defaults.revision);
}
export const byTime = (mode: Ordered | string): boolean => mode === 'timeAsc' || mode === 'timeDesc';
export const fileOf = (p: PageNames): string => p.file ?? (p.src ? p.name.slice(p.src.length + 1) : p.name);
export const shownName = (p: PageNames & { path?: string }): string =>
  p.file != null ? (p.path ? p.path + '/' : '') + p.file : p.name;
export const pageKind = (p: PageNames): PageKind => kindOf(fileOf(p)) ?? 'image';
export const isAv = (kind: unknown): kind is AvKind => kind === 'video' || kind === 'audio';
export const isAvPage = (p: PageNames): boolean => isAv(pageKind(p));
export const isDocMark = (m: { at?: unknown } | null | undefined): m is DocBookmark => Number.isFinite(m?.at);
export const docMarkCount = (marks: readonly Bookmark[], page: PageName): number =>
  marks.reduce((n, m) => n + (m.page === page && isDocMark(m) ? 1 : 0), 0);
const docPages = new WeakMap<readonly Page[], { n: number; set: Set<PageName> }>();
function docNames(pages: readonly Page[]): Set<PageName> {
  let c = docPages.get(pages);
  if (!c || c.n !== pages.length) {
    c = { n: pages.length, set: new Set(pages.filter((p) => pageKind(p) === 'doc').map((p) => p.name)) };
    docPages.set(pages, c);
  }
  return c.set;
}
export function markedDocs(book: Pick<BookBase, 'pages' | 'bookmarks'>): Set<PageName> {
  const out = new Set<PageName>();
  if (!book.bookmarks.length) return out;
  const docs = docNames(book.pages);
  for (const m of book.bookmarks) if (isDocMark(m) || docs.has(m.page)) out.add(m.page);
  return out;
}
export function markCount(book: Pick<BookBase, 'pages' | 'bookmarks'>): number {
  const docs = markedDocs(book);
  return docs.size ? book.bookmarks.reduce((n, m) => n + (docs.has(m.page) ? 0 : 1), docs.size) : book.bookmarks.length;
}
export const docKind = (p: PageNames): DocKind | null => docKindOf(fileOf(p));
export const docLabel = (p: PageNames): string => extOf(fileOf(p)).toUpperCase();
function indexed(keep: (p: PageNames) => boolean): (book: { pages: PageNames[] }) => number[] {
  const cache = new WeakMap<object, { pages: PageNames[]; n: number; idx: number[] }>();
  return (book) => {
    let c = cache.get(book);
    if (!c || c.pages !== book.pages || c.n !== book.pages.length) {
      const idx: number[] = [];
      book.pages.forEach((p, i) => keep(p) && idx.push(i));
      cache.set(book, (c = { pages: book.pages, n: book.pages.length, idx }));
    }
    return c.idx;
  };
}
export const avOf = indexed(isAvPage);
export const snapsOf = indexed((p) => pageKind(p) !== 'image');
export const kindIcon = (kind: PageKind | string): 'music' | 'film' | 'photo' | 'doc' =>
  kind === 'audio' ? 'music' : kind === 'video' ? 'film' : kind === 'doc' ? 'doc' : 'photo';
export function compareDirs(a: string, b: string): number {
  if (a === b) return 0;
  const A = a ? a.split('/') : [],
    B = b ? b.split('/') : [];
  for (let i = 0; i < Math.min(A.length, B.length); i++) {
    const c = natural(A[i], B[i]);
    if (c) return c;
  }
  return A.length - B.length;
}
export const nameOrder =
  <P extends PageNames & { path?: string }>(dir: (p: P) => string = (p) => p.path ?? '') =>
  (a: P, b: P): number =>
    compareDirs(dir(a), dir(b)) ||
    natural(a.src ?? '', b.src ?? '') ||
    natural(fileOf(a), fileOf(b)) ||
    natural(a.name, b.name);
export function maxPageTime(pages: readonly Page[]): number | undefined {
  let max = -Infinity;
  for (const p of pages) {
    if (!Number.isFinite(p.lastModified)) return;
    max = Math.max(max, p.lastModified!);
  }
  return pages.length ? max : undefined;
}
export function sortedPages<P extends PageNames & { path?: string; lastModified?: number }>(
  pages: readonly P[],
  mode: Ordered | string,
  dir?: (p: P) => string,
): P[] {
  if (mode === 'shuffle') return shuffled(pages);
  const direction = mode === 'nameDesc' || mode === 'timeDesc' ? -1 : 1;
  const byName = nameOrder(dir);
  return [...pages].sort((a, b) => {
    if (byTime(mode)) {
      const timeA = a.lastModified ?? NaN,
        timeB = b.lastModified ?? NaN,
        knownA = Number.isFinite(timeA),
        knownB = Number.isFinite(timeB);
      if (knownA !== knownB) return knownA ? -1 : 1;
      if (knownA && timeA !== timeB) return direction * (timeA - timeB);
      return byName(a, b);
    }
    return direction * byName(a, b);
  });
}
export const clipEnd = (s: string, max = 40): string => {
  const a = [...s];
  return a.length <= max ? s : a.slice(0, max - 1).join('') + '…';
};
export const clipMid = (s: string, max = 32): string => {
  const a = [...s];
  return a.length <= max
    ? s
    : a.slice(0, Math.ceil((max - 1) / 3)).join('') + '…' + a.slice(-Math.floor(((max - 1) * 2) / 3)).join('');
};
export function cellRatio(pages: PageSize[]): number {
  const r = pages
    .filter((p) => p.w && p.h)
    .map((p) => (p.h ?? 0) / (p.w ?? 1))
    .sort((x, y) => x - y);
  return Math.min(1.6, Math.max(0.7, r.length ? r[r.length >> 1] : 1.4));
}
export const stem = (name: string): string => name.replace(/(?<=.)\.[^./\s]{1,8}$/, '');
const DIM = new WeakMap<PageSize, { name: string; file?: string; kind: ReturnType<typeof pageKind> }>();
export function layoutKind(p: PageSize) {
  let m = DIM.get(p);
  if (!m || m.name !== p.name || m.file !== p.file) {
    m = { name: p.name, file: p.file, kind: pageKind(p) };
    DIM.set(p, m);
  }
  return m.kind;
}

export interface Size {
  w: number;
  h: number;
}
export function imageSize(p: Pick<PageSize, 'w' | 'h'>, W: number, H: number, paged = false): Size {
  const r = (p.w || 800) / (p.h || 1120);
  const ref = Math.max(4 / 5, Math.min(16 / 9, r));
  const w = Math.min(W, H * ref) * Math.max(1, r / ref);
  const full = Math.min(W, H * r);
  const width = paged && full >= w * 0.8 ? full : w;
  return { w: width, h: width / r };
}

export const PAD = 16;
export const CARD_PAD = 24;
export const CARD_H = 88 + 2 * CARD_PAD;
export const cardWidth = (W: number, H: number): number =>
  Math.min(W, Math.max(560, Math.min(0.8 * H, 1016)) + 2 * PAD);
export function videoSlot(p: PageSize, W: number, H = Infinity, fit = true): Size {
  const w = p.w || 1600,
    h = p.h || 900,
    k = Math.min(Math.max(1, W - 2 * PAD) / w, Math.max(1, H - 2 * PAD) / h, fit ? Infinity : 1);
  return { w: w * k + 2 * PAD, h: h * k + 2 * PAD };
}
export function offsets(
  pages: PageSize[],
  width: number,
  fit: boolean | 'auto',
  cap = Infinity,
  hide?: ArrayLike<number> | null,
): number[] {
  const starts = [0];
  let after = false;
  for (const [i, p] of pages.entries()) {
    if (hide?.[i]) {
      starts.push(starts[i]);
      continue;
    }
    const kind = layoutKind(p);
    let h: number;
    if (kind === 'audio' || kind === 'doc') h = CARD_H;
    else if (kind === 'video') h = videoSlot(p, width, cap, !!fit).h;
    else if (fit === 'auto') h = imageSize(p, width, cap).h;
    else {
      const w = p.w || 800;
      h = ((p.h || 1120) * (fit ? width : Math.min(width, w))) / w;
    }
    if (kind !== 'image' && after) h -= kind === 'video' ? PAD : CARD_PAD;
    after = kind !== 'image';
    starts.push(starts[i] + Math.max(1, h));
  }
  return starts;
}
export function clock(s: number): string {
  s = Math.max(0, Math.floor(Number.isFinite(s) ? s : 0));
  const h = Math.floor(s / 3600),
    m = Math.floor(s / 60) % 60,
    x = String(s % 60).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + x : m + ':' + x;
}
export const seekStep = (ms: number): number => (ms < 1000 ? 2 : ms < 2000 ? 5 : ms < 3000 ? 10 : 30);
export const nudge = (v: number, d: number): number =>
  Math.round(Math.min(1, Math.max(0, (Number.isFinite(v) ? v : 1) + d * 0.05)) * 100) / 100;
export function at(starts: number[], y: number): { i: number; f: number } {
  let lo = 0,
    hi = starts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid] <= y) lo = mid;
    else hi = mid;
  }
  const d = y < starts[0] ? 1 : -1;
  while (starts[lo + 1] === starts[lo] && lo + d >= 0 && lo + d < starts.length - 1) lo += d;
  return { i: lo, f: Math.min(1, Math.max(0, (y - starts[lo]) / (starts[lo + 1] - starts[lo] || 1))) };
}
export const point = (s: number[], { i, f }: { i: number; f: number }): number => s[i] + (s[i + 1] - s[i]) * f;
