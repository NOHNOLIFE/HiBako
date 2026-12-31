import type { BookFlag, PageKind, ReadState, ShelfFilter } from '../types/model.ts';
import { norm } from './match.ts';

export const KINDS: readonly PageKind[] = ['image', 'video', 'audio', 'doc'];
export const STATES: readonly ReadState[] = ['new', 'open', 'on', 'done'];
export const FLAGS: readonly BookFlag[] = ['virtual', 'loose', 'marked', 'unrated', 'untagged'];
export const EMPTY: ShelfFilter = {
  q: '',
  min: '',
  max: '',
  rmin: '',
  rmax: '',
  tags: [],
  kinds: [],
};
export const RATE_MIN = 1,
  RATE_MAX = 10,
  RATE_STEP = 0.5;
export function rateValue(v: unknown): number | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const n = +v;
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(RATE_MAX, Math.max(RATE_MIN, Math.round(n / RATE_STEP) * RATE_STEP));
}
export const rateText = (v: number | null | undefined): string =>
  v == null ? '' : Number.isInteger(v) ? String(v) : v.toFixed(1);
export function normalizeFilter(f: unknown): ShelfFilter {
  const raw = (!f || typeof f !== 'object' ? {} : f) as Record<string, unknown>;
  const num = (v: unknown): string =>
      (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(+v) && +v >= 0
        ? String(Math.floor(+v))
        : '',
    seen = new Set<string>(),
    tags: string[] = [];
  for (const x of Array.isArray(raw.tags) ? raw.tags : [])
    if (typeof x === 'string' && x.trim() && !seen.has(norm(x))) {
      seen.add(norm(x));
      tags.push(x.trim());
    }
  const some = <T>(all: readonly T[], v: unknown): T[] => (Array.isArray(v) ? all.filter((k) => v.includes(k)) : []);
  const states = some(STATES, raw.states),
    flags = some(FLAGS, raw.flags);
  const rate = (v: unknown): string => rateText(rateValue(v));
  return {
    q: typeof raw.q === 'string' ? raw.q : '',
    min: num(raw.min),
    max: num(raw.max),
    rmin: rate(raw.rmin),
    rmax: rate(raw.rmax),
    tags,
    kinds: some(KINDS, raw.kinds),
    ...(states.length && { states }),
    ...(flags.length && { flags }),
  };
}
export const sameFilter = (a: ShelfFilter, b: ShelfFilter): boolean => {
  const k = (f: ShelfFilter) =>
    JSON.stringify([f.q.trim(), f.min, f.max, f.rmin, f.rmax, f.tags.map(norm).sort(), f.kinds, f.states, f.flags]);
  return k(a) === k(b);
};

export const hasFilter = (f: ShelfFilter): boolean =>
  !!(
    f.q.trim() ||
    f.min ||
    f.max ||
    f.rmin ||
    f.rmax ||
    f.tags.length ||
    f.kinds.length ||
    f.states?.length ||
    f.flags?.length
  );
