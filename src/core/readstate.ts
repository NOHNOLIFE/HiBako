import type { Book, Page, ReadingAnchor, ReadState, Seconds } from '../types/model.ts';
import type { PageSize } from './model.ts';
import { layoutKind, pageList } from './model.ts';
import { clipOf } from './timeline.ts';

export const SHORT = { pages: 12, media: 360, pdf: 6, text: 6000 };
const START_PAGES = 2,
  START_SECONDS = 10,
  PAGE_RATIO = 1.4;

export function pageUnits(p: PageSize): number {
  if (!p.w || !p.h || layoutKind(p) !== 'image') return 1;
  return Math.max(1, Math.max(p.w / p.h, p.h / p.w) / PAGE_RATIO);
}
export function shortText(text: string): boolean {
  if (text.length > SHORT.text) return false;
  let n = 0;
  for (let i = 0; i < text.length; i++) n += text.charCodeAt(i) >= 0x1100 ? 2 : 1;
  return n <= SHORT.text;
}

function spanOf(page: Page, duration: number | null) {
  const clip = clipOf(page, duration),
    a = clip?.a ?? 0,
    end = clip && Number.isFinite(clip.b) ? clip.b : duration;
  return { a, end: end && end > a ? end : null };
}
export function mediaDone(page: Page, duration: number | null, t: Seconds): boolean {
  const { a, end } = spanOf(page, duration);
  return end != null && end - t < Math.min(60, Math.max(5, (end - a) * 0.02));
}
export function mediaEntry(page: Page, duration: number | null, t: Seconds): Seconds {
  const { a, end } = spanOf(page, duration);
  return t - a < START_SECONDS || (end != null && end - a <= SHORT.media) || mediaDone(page, duration, t) ? a : t;
}

interface Makeup {
  images: number;
  units: number;
  files: boolean;
  short: boolean;
  media: number[];
  docs: number[];
}
function makeup(pages: readonly Page[]): Makeup {
  const m: Makeup = { images: 0, units: 0, files: false, short: true, media: [], docs: [] };
  pages.forEach((p, i) => {
    const kind = layoutKind(p),
      n = pageUnits(p);
    m.units += n;
    if (kind === 'image') {
      m.images += n;
      return;
    }
    (kind === 'doc' ? m.docs : m.media).push(i);
    const { a, end } = spanOf(p, p.d ?? null),
      brief = kind !== 'doc' && end != null && end - a <= SHORT.media;
    m.files ||= kind !== 'video' || !brief;
    m.short &&= brief;
  });
  m.short &&= m.units <= SHORT.pages;
  return m;
}
const byPage = (m: Makeup): boolean => m.images > SHORT.pages || !m.files,
  byFile = (m: Makeup): boolean => m.images <= SHORT.pages;
export const endsByPage = (book: Book): boolean => byPage(makeup(pageList(book)));
export function endsWith(book: Book, page: Page): boolean {
  const pages = pageList(book),
    m = makeup(pages),
    list = m.media.length ? m.media : m.docs;
  return byFile(m) && !!list.length && pages[list.at(-1)!].name === page.name;
}

const atEnd = (book: Book, pos: ReadingAnchor | null): boolean => !!pos?.end && pos.end >= book.pages.length;
export function fromTop(book: Book, pos: ReadingAnchor | null, again: boolean): boolean {
  const pages = pageList(book);
  if (!pos || !pages.some((p) => p.name === pos.name)) return false;
  return atEnd(book, pos) || (!again && makeup(pages).short);
}

function pageRatio(book: Book, pages: readonly Page[], pos: ReadingAnchor | null): number {
  if (!pos) return 0;
  if (atEnd(book, pos)) return 1;
  let sum = 0,
    here = -1;
  for (const p of pages) {
    const n = pageUnits(p);
    if (here < 0 && p.name === pos.name) here = sum + n * pos.f;
    sum += n;
  }
  return here < START_PAGES ? 0 : here / sum;
}
function fileRatio(book: Book, pages: readonly Page[], m: Makeup): number {
  const list = m.media.length ? m.media : m.docs,
    at = new Map(list.map((i, k) => [pages[i].name, k]));
  if (m.media.length) {
    const e = book.mediaPos.findLast((x) => at.has(x.page));
    if (!e) return 0;
    const k = at.get(e.page)!,
      page = pages[list[k]],
      { a, end } = spanOf(page, page.d ?? null);
    if (!k && e.t - a < START_SECONDS) return 0;
    const f = end == null ? 0 : mediaDone(page, page.d ?? null, e.t) ? 1 : Math.max(0, e.t - a) / (end - a);
    return (k + f) / list.length;
  }
  const e = book.docPos?.findLast((x) => at.has(x.page));
  return e ? (at.get(e.page)! + (e.r ?? 0)) / list.length : 0;
}
export interface Reading {
  state: ReadState;
  ratio: number;
}
const isDone = (book: Book): boolean => !!book.seen && book.seen >= book.pages.length,
  isNew = (book: Book, pos: ReadingAnchor | null): boolean =>
    book.seen === undefined && !pos && !book.mediaPos.length && !book.docPos?.length;
export function readingOf(book: Book, pos: ReadingAnchor | null): Reading {
  if (isNew(book, pos)) return { state: 'new', ratio: 0 };
  const pages = pageList(book),
    m = makeup(pages),
    ratio = Math.max(byPage(m) ? pageRatio(book, pages, pos) : 0, byFile(m) ? fileRatio(book, pages, m) : 0);
  if (isDone(book)) return { state: 'done', ratio: ratio || 1 };
  return ratio > 0 ? { state: 'on', ratio: Math.min(0.99, ratio) } : { state: 'open', ratio: 0 };
}
export const stateOf = (book: Book, pos: () => ReadingAnchor | null): ReadState => {
  if (isDone(book)) return 'done';
  const at = pos();
  return isNew(book, at) ? 'new' : readingOf(book, at).state;
};
export const percent = (ratio: number): number =>
  ratio <= 0 ? 0 : ratio >= 1 ? 100 : Math.min(99, Math.max(1, Math.round(ratio * 100)));
export const shortCount = (n: number): string => (n < 10_000 ? String(n) : Math.round(n / 1000) + 'k');
