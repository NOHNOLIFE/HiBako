import type { DocExt } from '../types/doc.ts';
import type { DocLeading } from '../types/prefs.ts';
import type { Book, DirRef, DocBookmark, DocPosEntry, EncPickEntry, FileRef, Page, PageName } from '../types/model.ts';
import { origin } from './virtual.ts';
import { sourceOf } from './sources.ts';
import { docKind, leftOf, pageKind } from './model.ts';
import { rawMarks } from './markindex.ts';
import { travel } from './engine.ts';
import { percentLabel } from './textblocks.ts';

export const docLeft = (at: number, size: number, pdf: boolean): string =>
  pdf ? leftOf(size - 1 - Math.floor(at)) : leftOf(100 - parseInt(percentLabel(at, size))) + '%';

export function docIndexes(book: Pick<Book, 'pages'>, hidden: (i: number) => boolean, keep = -1): number[] {
  const out: number[] = [];
  book.pages.forEach((p, i) => {
    if (pageKind(p) === 'doc' && (i === keep || !hidden(i))) out.push(i);
  });
  return out;
}

export function accessRefs(book: Book, page: Page): (DirRef | FileRef)[] {
  const o = origin(page) ?? { book, page },
    src = sourceOf(o.book, o.page);
  return [
    ...(('roots' in o.book && o.book.roots) || []),
    ...(src?.dir ? [src.dir] : (src?.file ?? [])),
    ...(o.page.handle ? [o.page.handle] : []),
  ];
}

export function encOf(book: Pick<Book, 'encPick'>, page: Page): string | undefined {
  const mine = book.encPick?.find((e) => e.page === page.name)?.enc;
  if (mine) return mine;
  const from = origin(page);
  return from?.book.encPick?.find((e) => e.page === from.page.name)?.enc;
}
export function posOf(book: Pick<Book, 'docPos'>, page: PageName): number | undefined {
  return book.docPos?.find((e) => e.page === page)?.at;
}
export const withPos = (
  list: readonly DocPosEntry[] | undefined,
  page: PageName,
  at: number,
  text?: string,
  r?: number,
): DocPosEntry[] => [
  ...(list ?? []).filter((e) => e.page !== page),
  { page, at: Math.round(at * 1e4) / 1e4, ...(text && { text }), ...(r != null && { r }) },
];
export const withEnc = (list: readonly EncPickEntry[] | undefined, page: PageName, enc: string): EncPickEntry[] => [
  ...(list ?? []).filter((e) => e.page !== page),
  { page, enc },
];
export function resumeIndex(book: Pick<Book, 'pages' | 'docPos'>): number {
  for (let k = (book.docPos?.length ?? 0) - 1; k >= 0; k--) {
    const name = book.docPos![k].page,
      i = book.pages.findIndex((p) => p.name === name && pageKind(p) === 'doc');
    if (i >= 0) return i;
  }
  return book.pages.findIndex((p) => pageKind(p) === 'doc');
}

export const docMarks = (book: Pick<Book, 'bookmarks'>, page: PageName): readonly DocBookmark[] =>
  rawMarks(book).docMarks(page);

export function docNear(marks: readonly DocBookmark[], at: number): number {
  let lo = 0,
    hi = marks.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (marks[mid].at <= at) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export const markAt = (page: Page, at: number): number => (docKind(page) === 'pdf' ? Math.floor(at) : at);
export const markSlack = (format: 'pdf' | 'text'): number => (format === 'pdf' ? 0.9999 : 0.5);
export function stepMark(
  ats: readonly number[],
  here: number,
  d: 1 | -1,
  slack: number,
  from = -1,
): { k: number; wrap: boolean } | null {
  if (!ats.length) return null;
  let k =
    from >= 0 && from < ats.length
      ? from + d
      : d > 0
        ? ats.findIndex((x) => x > here + slack)
        : ats.findLastIndex((x) => x < here - slack);
  const wrap = k < 0 || k >= ats.length;
  if (wrap) k = d > 0 ? 0 : ats.length - 1;
  return { k, wrap };
}

const ZOOMS = [0.25, 0.35, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
export const zoomRange = (format: 'pdf' | 'text'): readonly [min: number, max: number] =>
  format === 'pdf' ? [0.25, 5] : [0.5, 3];
export function stepZoom(zoom: number, d: 1 | -1, format: 'pdf' | 'text'): number {
  const [min, max] = zoomRange(format),
    next = d > 0 ? ZOOMS.find((z) => z > zoom + 0.005) : ZOOMS.findLast((z) => z < zoom - 0.005);
  return Math.min(max, Math.max(min, next ?? zoom));
}

export const LEADINGS: Record<DocLeading, number> = { tight: 1.6, normal: 1.9, loose: 2.3 };
export const LEADING_KEYS = ['tight', 'normal', 'loose'] as const satisfies readonly DocLeading[];
export const leadingOf = (v: unknown): DocLeading =>
  typeof v === 'string' && (LEADING_KEYS as readonly string[]).includes(v) ? (v as DocLeading) : 'normal';

export function textLeading(ext: DocExt, preferred = LEADINGS.normal): { adjustable: boolean; value: number } {
  const adjustable = ext === 'txt';
  return { adjustable, value: adjustable ? Math.min(3, Math.max(1.2, preferred || LEADINGS.normal)) : LEADINGS.normal };
}

export const scrollRatio = (top: number, max: number): number =>
  max <= 1 || top >= max - 1 ? 1 : Math.max(0, top / max);

export function parseJump(input: string, format: 'pdf' | 'text', size: number): number | null {
  if (!Number.isSafeInteger(size) || size <= 0) return null;
  let digits = input.trim();
  if (format === 'text' && digits.endsWith('%')) digits = digits.slice(0, -1).trimEnd();
  if (!/^\d+(?:\.\d+)?$/.test(digits)) return null;
  const n = Number(digits);
  if (!Number.isFinite(n)) return null;
  if (format === 'pdf') return Math.min(size, Math.max(1, Math.round(n))) - 1;
  return Math.round((Math.min(100, n) / 100) * size);
}

export function autoStep(carry: number, speed: number, dt: number): { px: number; carry: number } {
  const total = carry + travel(speed, dt),
    px = Math.floor(total);
  return { px, carry: total - px };
}
export function evenStep(x: number, period: number): { px: number; every: number } | null {
  const near = Math.round(x);
  if (x >= 4) return Math.abs(near / x - 1) < 0.03 ? { px: near, every: 1 } : null;
  let best = { px: 1, every: 1 },
    miss = Infinity;
  for (let every = 1; every <= Math.max(25 / period, Math.ceil(1 / x)) && miss > 0.12; every++) {
    const px = Math.max(1, Math.round(x * every)),
      off = Math.abs(px / (x * every) - 1);
    if (off < miss - 0.02) [best, miss] = [{ px, every }, off];
  }
  return best;
}
export const dwellMs = (speed: number, viewH: number): number =>
  Math.min(8000, Math.max(2000, speed > 0 ? ((viewH / 2) * 1000) / speed : 8000));
