import type { Book, BookFlag, Page, PageKind, ReadState, ShelfFilter } from '../types/model.ts';
import type { FilterPart } from './state.ts';
import { pageKind, markCount } from '../core/model.ts';
import { isLoose } from '../core/sources.ts';
import { norm } from '../core/match.ts';
import type { Reading } from '../core/readstate.ts';
import { percent } from '../core/readstate.ts';

import { RATE_MIN, RATE_MAX, RATE_STEP, rateValue } from '../core/searchcriteria.ts';
export {
  KINDS,
  STATES,
  EMPTY,
  RATE_MIN,
  RATE_MAX,
  RATE_STEP,
  rateValue,
  rateText,
  normalizeFilter as clean,
  sameFilter as same,
  hasFilter as filtering,
} from '../core/searchcriteria.ts';
export const KIND_LABEL: Record<PageKind, string> = {
  image: 'kindImage',
  video: 'kindVideo',
  audio: 'kindAudio',
  doc: 'kindDoc',
};
export const STATE_LABEL: Record<ReadState, string> = {
  new: 'stateNew',
  open: 'stateOpen',
  on: 'stateOn',
  done: 'stateDone',
};
export const FLAG_LABEL: Record<BookFlag, string> = {
  virtual: 'virtualName',
  loose: 'loose',
  marked: 'hasBookmarks',
  unrated: 'rateNone',
  untagged: 'noTags',
};
const FLAG_TEST: Record<BookFlag, (b: Book) => boolean> = {
  virtual: (b) => !!b.virtual,
  loose: isLoose,
  marked: (b) => marksOf(b) > 0,
  unrated: (b) => ratingOf(b) == null,
  untagged: (b) => !tagsOf(b).length,
};
export const readText = (t: (key: string) => string, { state, ratio }: Reading): string =>
  t(STATE_LABEL[state]) + (ratio > 0 && ratio < 1 ? ' ' + percent(ratio) + '%' : '');
export const STARS = 10;
export const ratingOf = (b: Pick<Book, 'rating'> | null | undefined): number | null => rateValue(b?.rating);
export function rateColor(v: unknown): string {
  const r = rateValue(v);
  if (r == null) return '';
  if (r <= 5) {
    const k = (r - RATE_MIN) / (5 - RATE_MIN);
    return `hsl(${Math.round(228 - 40 * k)} 85% ${Math.round(62 - 4 * k)}%)`;
  }
  const k = (r - 5.5) / (RATE_MAX - 5.5);
  return `hsl(${Math.round(52 - 52 * k)} 92% ${Math.round(56 + 2 * (1 - k))}%)`;
}
export const starFill = (v: unknown, i: number): number => Math.max(0, Math.min(1, (rateValue(v) ?? 0) - (i - 1)));
export const starValue = (i: number, left: boolean): number => Math.max(RATE_MIN, i - (left ? RATE_STEP : 0));
export const tagsOf = (b: Pick<Book, 'tags'>): string[] => b.tags,
  marksOf = (b: Pick<Book, 'bookmarks' | 'pages'>): number => markCount(b),
  pagesOf = (b: Pick<Book, 'pages' | 'parked'>): number => b.pages.length || (b.parked?.length ?? 0);
interface Kinds {
  pages: readonly Page[];
  n: number;
  set: Set<PageKind>;
  count: Record<PageKind, number>;
}
const kindCache = new WeakMap<object, Kinds>();
function kinds(b: Pick<Book, 'pages'>): Kinds {
  const pages = b.pages;
  let c = kindCache.get(b);
  if (!c || c.pages !== pages || c.n !== pages.length) {
    const count = { image: 0, video: 0, audio: 0, doc: 0 };
    for (const p of pages) count[pageKind(p)]++;
    c = { pages, n: pages.length, set: new Set(pages.map(pageKind)), count };
    kindCache.set(b, c);
  }
  return c;
}
export const kindsOf = (b: Pick<Book, 'pages'>): Set<PageKind> => kinds(b).set;
export const countKinds = (b: Pick<Book, 'pages'>): Readonly<Record<PageKind, number>> => kinds(b).count;

export function parts(f: ShelfFilter): FilterPart[] {
  return [
    ...f.tags.map((tag): FilterPart => ({ type: 'tag', tag })),
    ...(f.min || f.max ? ([{ type: 'pages' }] as const) : []),
    ...(f.rmin || f.rmax ? ([{ type: 'rate' }] as const) : []),
    ...(f.kinds.length ? ([{ type: 'kinds' }] as const) : []),
    ...(f.states?.length ? ([{ type: 'states' }] as const) : []),
    ...(f.flags ?? []).map((flag): FilterPart => ({ type: 'flag', flag })),
  ];
}
export const PART_RESET: Record<Exclude<FilterPart['type'], 'tag' | 'flag'>, Partial<ShelfFilter>> = {
  pages: { min: '', max: '' },
  rate: { rmin: '', rmax: '' },
  kinds: { kinds: [] },
  states: { states: [] },
};

const tagNorms = new Map<string, string>();
export function normTag(x: string): string {
  let k = tagNorms.get(x);
  if (k === undefined) {
    if (tagNorms.size > 20000) tagNorms.clear();
    k = norm(x);
    tagNorms.set(x, k);
  }
  return k;
}
const hays = new WeakMap<object, { key: string; text: string }>();
function hay(b: Book, title: (book: Book) => string): string {
  const key = [
    title(b),
    b.title ?? '',
    b.path ?? '',
    ...tagsOf(b),
    ...(b.sources?.length > 1 ? b.sources.flatMap((s) => [s.title ?? '', s.path ?? '']) : []),
  ].join('\n');
  let h = hays.get(b);
  if (h?.key !== key) {
    h = { key, text: norm(key.replace(/\n/g, ' ')) };
    hays.set(b, h);
  }
  return h.text;
}
export function compileFilter(
  f: ShelfFilter,
  stateOf: (b: Book) => ReadState,
): (b: Book, title: (book: Book) => string) => boolean {
  const qtags: string[] = [],
    words: string[] = [];
  for (const w of f.q.trim().split(/\s+/))
    if (w.length > 1 && w.startsWith('#')) qtags.push(norm(w.slice(1)));
    else if (w) words.push(norm(w));
  const min = +f.min || 0,
    max = f.max !== '' ? +f.max : Infinity,
    rated = !!(f.rmin || f.rmax),
    rmin = +f.rmin || 0,
    rmax = f.rmax !== '' ? +f.rmax : Infinity,
    tags = f.tags.map(norm);
  return (b, title) => {
    const n = pagesOf(b);
    if (n < min || n > max || f.flags?.some((k) => !FLAG_TEST[k](b))) return false;
    if (rated) {
      const r = ratingOf(b);
      if (r == null || r < rmin || r > rmax) return false;
    }
    if (f.kinds.length) {
      const mine = kindsOf(b);
      if (!f.kinds.some((k) => mine.has(k))) return false;
    }
    if (tags.length || qtags.length) {
      const mine = tagsOf(b).map(normTag);
      for (const k of tags) if (!mine.includes(k)) return false;
      for (const k of qtags) if (!mine.some((x) => x.startsWith(k))) return false;
    }
    if (words.length) {
      const h = hay(b, title);
      if (!words.every((w) => h.includes(w))) return false;
    }
    return !f.states?.length || f.states.includes(stateOf(b));
  };
}
