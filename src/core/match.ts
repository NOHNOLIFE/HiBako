import type { BookFingerprint } from '../types/model.ts';
import { natural, kindOf } from './model.ts';
export const norm = (s: string | null | undefined): string =>
  (s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
export const HEAD_BYTES = 65536;
export async function digestHead(head: ArrayBuffer, size: number): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', head);
  return [...new Uint8Array(buf).slice(0, 12)].map((x) => x.toString(16).padStart(2, '0')).join('') + ':' + size;
}
export async function digest(file: Blob): Promise<string> {
  return digestHead(await file.slice(0, HEAD_BYTES).arrayBuffer(), file.size);
}
export const packIdentity = (fp: string): string => /^[^:]*:\d+(?=:|$)/.exec(fp)?.[0] ?? fp;
export const samePack = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && packIdentity(a) === packIdentity(b);
export const coverName = (names: readonly string[]): string | null =>
  names.reduce<string | null>((a, b) => (a == null || natural(b, a) < 0 ? b : a), null);
export function overlap<T>(a: Iterable<T>, b: Iterable<T>): number {
  const A = new Set(a),
    B = new Set(b);
  let n = 0;
  for (const x of B) if (A.has(x)) n++;
  return n / Math.max(1, A.size + B.size - n);
}
export const isMedia = (name: string): boolean => {
  const k = kindOf(name);
  return k === 'video' || k === 'audio';
};
export interface SizedPage {
  name: string;
  size?: number;
}
type Sizes = ReadonlyMap<string, number | null>;
const knownMedia = (p: SizedPage) => Number.isFinite(p?.size) && isMedia(p.name);
export function mediaOverlap(
  pages: readonly SizedPage[] | null | undefined,
  sizes: Sizes | null | undefined,
  count = sizes?.size,
): number | null {
  if (!sizes || !count) return null;
  const mine = (pages || []).filter(knownMedia);
  if (!mine.length) return null;
  let n = 0;
  for (const p of mine) if (sizes.get(p.name) === p.size) n++;
  return n / Math.max(1, mine.length + count - n);
}
export interface GradeBook {
  title: string | null;
  fp?: BookFingerprint;
  pages: readonly SizedPage[];
}
export interface GradeCand {
  title: string | null;
  names: readonly string[];
  hash?: string | null;
  size?: number | null;
  sizes?: Sizes;
}
export interface Grade {
  level: 0 | 1 | 2;
  same: boolean;
  cover: boolean | null;
  files: number;
  media: number | null;
  score: number;
}
const AUTO = 0.9,
  REVIEW = 0.6;
export function planGrade(book: GradeBook, cand: GradeCand) {
  const same = norm(book.title) === norm(cand.title),
    fp = book.fp?.cover;
  const cover = !fp?.hash
    ? null
    : cand.size != null && fp.size != null && cand.size !== fp.size
      ? false
      : cand.hash
        ? fp.hash === cand.hash
        : null;
  const files =
    same && cover === null
      ? overlap(
          book.pages.map((p) => p.name),
          cand.names,
        )
      : 0;
  const mine = (same ? files >= AUTO : !cover) ? book.pages.filter(knownMedia) : [];
  const names = new Set(mine.length ? cand.names.filter(isMedia) : []);
  const common = mine.filter((p) => names.has(p.name));
  const possible = common.length / Math.max(1, mine.length + names.size - common.length) >= (same ? AUTO : REVIEW);
  return {
    needed: possible ? common.map((p) => p.name) : [],
    finish(sizes?: Sizes): Grade {
      const media = !mine.length ? null : possible ? mediaOverlap(mine, sizes, names.size) : 0;
      const level =
        same && (cover || (files >= AUTO && (media ?? 1) >= AUTO))
          ? 2
          : cover || same || (media ?? 0) >= REVIEW
            ? 1
            : 0;
      return {
        level,
        same,
        cover,
        files,
        media,
        score: level * 10 + (cover ? 4 : 0) + (same ? 2 : 0) + files + (media ?? 0) * 2,
      };
    },
  };
}
export function grade(book: GradeBook, cand: GradeCand): Grade {
  return planGrade(book, cand).finish(cand.sizes);
}
export interface AssignPair {
  level: number;
  score: number;
  source?: { key?: string };
  book: { id?: string };
  cand: unknown;
  merged?: boolean;
  near?: number;
}
export function pathTail(a: string | null | undefined, b: string | null | undefined): number {
  const [x, y] = [a, b].map((p) => norm(p).split('/').reverse());
  let n = 0;
  while (x[n] && x[n] === y[n]) n++;
  return n;
}
export const byFit = (x: Pick<AssignPair, 'score' | 'near'>, y: Pick<AssignPair, 'score' | 'near'>): number =>
  y.score - x.score || (y.near ?? 0) - (x.near ?? 0);
export function assign<T extends AssignPair>(pairs: Iterable<T>): T[] {
  const slots = new Set<unknown>(),
    singles = new Set<unknown>(),
    used = new Map<unknown, Set<unknown>>(),
    out: T[] = [];
  const list = [...pairs],
    rivals = new Map<unknown, T[]>();
  for (const p of list)
    for (const k of [p.source ?? p.book, p.cand]) {
      const same = rivals.get(k);
      if (same) same.push(p);
      else rivals.set(k, [p]);
    }
  const tied = (p: T, slot = p.source ?? p.book) =>
    rivals.get(slot)!.some((q) => q.cand !== p.cand && byFit(p, q) === 0) ||
    rivals
      .get(p.cand)!
      .some(
        (q) =>
          (q.source ?? q.book) !== slot && byFit(p, q) === 0 && (p.merged ? q.merged && q.book === p.book : !q.merged),
      );
  for (const p of [...list].sort(
    (x, y) =>
      byFit(x, y) ||
      (x.book.id ?? '').localeCompare(y.book.id ?? '') ||
      (x.source?.key ?? '').localeCompare(y.source?.key ?? ''),
  )) {
    const slot = p.source ?? p.book;
    if (!p.level || slots.has(slot)) continue;
    if (p.merged) {
      const mine = used.get(p.book) ?? new Set();
      if (mine.has(p.cand)) continue;
      used.set(p.book, mine.add(p.cand));
    } else {
      if (singles.has(p.cand)) continue;
      singles.add(p.cand);
    }
    slots.add(slot);
    out.push(p.level === 2 && tied(p) ? { ...p, level: 1 } : p);
  }
  return out;
}
export function hue(tag: string): number {
  let h = 0;
  for (const ch of norm(tag)) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return h % 360;
}
