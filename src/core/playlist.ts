import type {
  BookId,
  FavoritePlaylist,
  MediaKind,
  Page,
  PageKind,
  PageName,
  PlaylistRun,
  TempPlaylist,
} from '../types/model.ts';
import type { PlayScope } from '../types/prefs.ts';
import { planBook } from './reading.ts';
import { dropPicked } from './selection.ts';
import { clock } from './model.ts';
import { clipOf } from './timeline.ts';
import { TEMP_MAX, pruneTempList } from './tempHistory.ts';

export interface PlaylistFilter {
  types?: readonly MediaKind[];
  marked?: boolean;
}
export type MarkKind = 'mark' | 'none';
export type AfterEndResult =
  { type: 'replay' } | { type: 'next'; next: number } | { type: 'onward' } | { type: 'stop' };
export type StepToResult = { type: 'item'; i: number } | { type: 'book' };
export type ItemRun = [from: number, to: number];
export type Edge = 'top' | 'bottom';
export interface FavoriteItemRef {
  book: BookId;
  page: PageName;
}

export const refKey = (x: FavoriteItemRef) => JSON.stringify([x.book, x.page]);
export type RunCommand =
  | { kind: 'append'; refs: FavoriteItemRef[] }
  | { kind: 'remove'; keys: ReadonlySet<string> }
  | { kind: 'clear' }
  | ({ shown: ReadonlySet<string>; picked: ReadonlySet<string>; grouped: boolean } & (
      | { kind: 'move'; edge: Edge }
      | { kind: 'drag'; before: string | null }
      | { kind: 'books' | 'files'; rank: ReadonlyMap<string, number> }
    ));

export function editRuns(runs: PlaylistRun[], op: RunCommand): PlaylistRun[] {
  if (op.kind === 'clear') return runs.length ? [] : runs;
  const all = runsItems(runs);
  let next: FavoriteItemRef[];
  if (op.kind === 'append') next = append(all, op.refs, refKey).list;
  else if (op.kind === 'remove') next = all.filter((x) => !op.keys.has(refKey(x)));
  else
    next = reorderShown(
      all,
      (x) => op.shown.has(refKey(x)),
      (vis) => {
        const sel = new Set(vis.filter((x) => op.picked.has(refKey(x))));
        if (op.picked.size && !sel.size) return vis;
        if (op.kind === 'move') return moveSelected(vis, sel, op.edge, op.grouped);
        if (op.kind === 'drag') {
          if (!sel.size) return vis;
          const index = op.before === null ? vis.length : vis.findIndex((x) => refKey(x) === op.before);
          if (index < 0) return vis;
          const at = dropIndex(vis, sel, index, op.grouped);
          return at === null ? vis : dropPicked(vis, sel, at);
        }
        const compare = (a: string, b: string) => op.rank.get(a)! - op.rank.get(b)!;
        return op.kind === 'books'
          ? sortBooks(vis, compare, sel)
          : sortFiles(vis, (a, b) => compare(refKey(a), refKey(b)), op.grouped, sel);
      },
    );
  return sameOrder(next, all) ? runs : favoriteRuns(next);
}

export const SCOPES: readonly PlayScope[] = ['file', 'list', 'books'];
export const scopeOf = (v: unknown): PlayScope => (SCOPES.includes(v as PlayScope) ? (v as PlayScope) : 'list');
const KINDS: readonly MediaKind[] = ['audio', 'video'];
export const typesOf = (v: unknown): MediaKind[] => (Array.isArray(v) ? KINDS.filter((k) => v.includes(k)) : []);
export const typeOk = (types: readonly MediaKind[], kind: PageKind): boolean =>
  !types.length || types.includes(kind as MediaKind);
export const toggleType = (types: unknown, kind: MediaKind): MediaKind[] =>
  typesOf(typesOf(types).includes(kind) ? typesOf(types).filter((k) => k !== kind) : [...typesOf(types), kind]);
export const markedOf = (v: unknown): boolean => v === true;
export const groupedOf = (v: unknown): boolean => v !== false;
export const passes = ({ types = [], marked = false }: PlaylistFilter, kind: PageKind, n = 0): boolean =>
  typeOk(types, kind) && (!marked || n > 0);
export const filtering = ({ types = [], marked = false }: PlaylistFilter): boolean => types.length > 0 || !!marked;
export const markKind = (m: { n?: number } | null | undefined): MarkKind => (m?.n ? 'mark' : 'none');
export function rangeText(page: Pick<Page, 'a' | 'b' | 'd'> | null | undefined): string {
  const c = clipOf(page);
  return c ? clock(c.a) + '–' + (Number.isFinite(c.b) ? clock(c.b) : '') : '';
}
export function mediaOf(kinds: readonly PageKind[], skip: (i: number) => boolean = () => false): number[] {
  const out: number[] = [];
  kinds.forEach((k, i) => {
    if ((k === 'video' || k === 'audio') && !skip(i)) out.push(i);
  });
  return out;
}
export function append<T>(list: readonly T[], more: readonly T[]): { list: T[]; added: number };
export function append<T, K>(list: readonly T[], more: readonly T[], key: (x: T) => K): { list: T[]; added: number };
export function append<T>(
  list: readonly T[],
  more: readonly T[],
  key: (x: T) => unknown = (x) => x,
): { list: T[]; added: number } {
  const have = new Set(list.map(key)),
    out = [...list];
  for (const x of more) {
    const k = key(x);
    if (have.has(k)) continue;
    have.add(k);
    out.push(x);
  }
  return { list: out, added: out.length - list.length };
}
export function nearestOk(ok: readonly boolean[], cur: number, d: number): number | null {
  if (d > 0) {
    for (let k = Math.max(0, Math.floor(cur) + 1); k < ok.length; k++) if (ok[k]) return k;
  } else for (let k = Math.min(ok.length - 1, Math.ceil(cur) - 1); k >= 0; k--) if (ok[k]) return k;
  return null;
}
export function afterEnd({
  scope = 'list',
  ok = [],
  cur,
}: {
  scope?: PlayScope;
  ok?: readonly boolean[];
  cur: number;
}): AfterEndResult {
  if (scope === 'file') return { type: 'replay' };
  const next = nearestOk(ok, cur, 1);
  if (next != null) return { type: 'next', next };
  if (scope === 'books') return { type: 'onward' };
  const first = nearestOk(ok, -1, 1);
  if (first == null) return { type: 'stop' };
  return first === cur ? { type: 'replay' } : { type: 'next', next: first };
}
export function stepTo({
  scope = 'list',
  ok = [],
  cur,
  d,
}: {
  scope?: PlayScope;
  ok?: readonly boolean[];
  cur: number;
  d: number;
}): StepToResult | null {
  const i = nearestOk(ok, cur, d);
  if (i != null) return { type: 'item', i };
  if (scope === 'books') return { type: 'book' };
  const w = nearestOk(ok, d > 0 ? -1 : ok.length, d);
  return w == null || w === cur ? null : { type: 'item', i: w };
}
export function crossTrack<B, E extends { book: B }>(
  items: readonly E[],
  ok: readonly boolean[],
  d: number,
  exclude: number | null,
  books: readonly B[],
  order: (list: B[]) => B[],
  outside: (book: B) => E | null,
): E | null {
  const edge = d > 0 ? items.at(-1) : items[0],
    mine = new Map<B, E | null>();
  for (let k = 0; k < items.length; k++) {
    const e = items[k];
    if (!mine.has(e.book)) mine.set(e.book, null);
    if (k !== exclude && ok[k] && (d < 0 || !mine.get(e.book))) mine.set(e.book, e);
  }
  return planBook(books, edge?.book, d, (book) => (mine.has(book) ? mine.get(book)! : outside(book)), {
    order,
    includeCurrent: true,
  });
}

export const afterRemove = (ok: readonly boolean[], at: number): number | null =>
  nearestOk(ok, at - 1, 1) ?? nearestOk(ok, -1, 1);
export function runOf<T extends { book: unknown }>(items: readonly T[], k: number): ItemRun | null {
  if (!(k >= 0 && k < items.length)) return null;
  const b = items[k].book;
  let from = k,
    to = k + 1;
  while (from > 0 && items[from - 1].book === b) from--;
  while (to < items.length && items[to].book === b) to++;
  return [from, to];
}
export function runsOf<T extends { book: unknown }>(items: readonly T[]): ItemRun[] {
  const out: ItemRun[] = [];
  items.forEach((x, k) => {
    if (k && x.book === items[k - 1].book) out.at(-1)![1] = k + 1;
    else out.push([k, k + 1]);
  });
  return out;
}
export const timeOrder =
  <T>(time: (x: T) => number | null | undefined, desc = false, tie: (a: T, b: T) => number = () => 0) =>
  (a: T, b: T): number => {
    const x = time(a),
      y = time(b),
      kx = Number.isFinite(x),
      ky = Number.isFinite(y);
    if (kx !== ky) return kx ? -1 : 1;
    if (kx && x !== y) return desc ? (y as number) - (x as number) : (x as number) - (y as number);
    return tie(a, b);
  };
export function groupBooks<T extends { book: unknown }>(items: T[], cmp: (a: T['book'], b: T['book']) => number): T[] {
  const groups = new Map<T['book'], T[]>();
  for (const x of items) {
    const b = x.book;
    if (!groups.has(b)) groups.set(b, []);
    groups.get(b)!.push(x);
  }
  const out = [...groups.keys()].sort(cmp).flatMap((b) => groups.get(b)!);
  return sameOrder(out, items) ? items : out;
}
export function sortFiles<T extends { book: unknown }>(
  items: T[],
  cmp: (a: T, b: T) => number,
  grouped: boolean,
  sel?: ReadonlySet<T>,
): T[] {
  const parts: ItemRun[] = grouped ? runsOf(items) : [[0, items.length]],
    out = [...items];
  for (const [from, to] of parts) {
    const ks: number[] = [];
    for (let k = from; k < to; k++) if (!sel?.size || sel.has(items[k])) ks.push(k);
    const sorted = ks.map((k) => items[k]).sort(cmp);
    ks.forEach((k, j) => (out[k] = sorted[j]));
  }
  return sameOrder(out, items) ? items : out;
}
export function sortBooks<T extends { book: unknown }>(
  items: T[],
  cmp: (a: T['book'], b: T['book']) => number,
  sel?: ReadonlySet<T>,
): T[] {
  if (!sel?.size) return groupBooks(items, cmp);
  const runs = runsOf(items).map(([from, to]) => items.slice(from, to)),
    ks = runs.flatMap((r, k) => (r.some((x) => sel.has(x)) ? [k] : [])),
    sorted = ks.map((k) => runs[k]).sort((a, b) => cmp(a[0].book, b[0].book));
  ks.forEach((k, j) => (runs[k] = sorted[j]));
  const out = runs.flat();
  return sameOrder(out, items) ? items : out;
}
export type DragKind = 'free' | 'within' | 'books' | 'mixed';
export function dragKind<T extends { book: unknown }>(
  items: readonly T[],
  sel: ReadonlySet<T>,
  grouped: boolean,
): DragKind {
  if (!grouped) return 'free';
  const touched = runsOf(items)
    .map(([from, to]) => items.slice(from, to))
    .filter((r) => r.some((x) => sel.has(x)));
  if (touched.every((r) => r.every((x) => sel.has(x)))) return 'books';
  return touched.length === 1 ? 'within' : 'mixed';
}
export function dropIndex<T extends { book: unknown }>(
  items: readonly T[],
  sel: ReadonlySet<T>,
  at: number,
  grouped: boolean,
): number | null {
  const kind = dragKind(items, sel, grouped);
  if (kind === 'free') return at;
  if (kind === 'mixed') return null;
  const runs = runsOf(items);
  if (kind === 'within') {
    const [from, to] = runs.find(([a, b]) => items.slice(a, b).some((x) => sel.has(x)))!;
    return at < from || at > to ? null : at;
  }
  const inside = runs.find(([a, b]) => at > a && at < b);
  if (!inside) return at;
  return at - inside[0] < (inside[1] - inside[0]) / 2 ? inside[0] : inside[1];
}
export function moveSelected<T extends { book: unknown }>(
  items: T[],
  sel: ReadonlySet<T>,
  edge: Edge,
  grouped: boolean,
): T[] {
  const top = edge === 'top',
    split = <X>(list: readonly X[], hit: (x: X) => boolean): X[] => {
      const yes = list.filter(hit),
        no = list.filter((x) => !hit(x));
      return top ? [...yes, ...no] : [...no, ...yes];
    };
  const picked = (x: T): boolean => sel.has(x);
  let out: T[];
  if (!grouped) out = split(items, picked);
  else {
    const runs = runsOf(items).map(([from, to]) => items.slice(from, to));
    out = split(runs, (r) => r.every(picked)).flatMap((r) => (r.every(picked) ? r : split(r, picked)));
  }
  return sameOrder(out, items) ? items : out;
}
export function reorderShown<T>(items: T[], shown: (x: T) => boolean, f: (vis: T[]) => T[]): T[] {
  const vis: T[] = [],
    lead: T[] = [],
    after = new Map<T, T[]>();
  for (const x of items) {
    if (shown(x)) {
      vis.push(x);
      after.set(x, []);
    } else if (vis.length) after.get(vis.at(-1)!)!.push(x);
    else lead.push(x);
  }
  const next = f(vis);
  if (next === vis || sameOrder(next, vis)) return items;
  return [...lead, ...next.flatMap((x) => [x, ...after.get(x)!])];
}
export const sameOrder = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);
const okStr = (s: unknown): s is string => typeof s === 'string' && !!s;
export function cleanRuns(v: unknown): PlaylistRun[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (r): r is { book: string; pages: unknown[] } =>
        !!r &&
        typeof r === 'object' &&
        okStr((r as { book?: unknown }).book) &&
        Array.isArray((r as { pages?: unknown }).pages),
    )
    .map((r) => ({ book: r.book, pages: r.pages.filter(okStr) }))
    .filter((r) => r.pages.length);
}
export const runsCount = (runs: readonly PlaylistRun[]): number => runs.reduce((n, r) => n + r.pages.length, 0);
export const runsItems = (runs: readonly PlaylistRun[]): FavoriteItemRef[] =>
  runs.flatMap((r) => r.pages.map((page) => ({ book: r.book, page })));
export function sameRuns(a: readonly PlaylistRun[], b: readonly PlaylistRun[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].book !== b[i].book || a[i].pages.length !== b[i].pages.length) return false;
    for (let j = 0; j < a[i].pages.length; j++) if (a[i].pages[j] !== b[i].pages[j]) return false;
  }
  return true;
}
export function favoritesOf(v: unknown): FavoritePlaylist[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (f): f is { id: string; name: string; runs: unknown[]; updatedAt?: unknown } =>
        !!f && typeof f === 'object' && okStr(f.id) && typeof f.name === 'string' && Array.isArray(f.runs),
    )
    .map((f) => ({
      id: f.id,
      name: f.name,
      runs: cleanRuns(f.runs),
      ...(typeof f.updatedAt === 'number' && Number.isFinite(f.updatedAt) && { updatedAt: f.updatedAt }),
    }));
}
export function cleanTempPlaylists(v: unknown): TempPlaylist[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (p): p is { id: string; runs: unknown[]; updatedAt?: unknown } =>
        !!p && typeof p === 'object' && okStr(p.id) && Array.isArray(p.runs),
    )
    .map((p) => ({
      id: p.id,
      runs: cleanRuns(p.runs),
      updatedAt: typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt) ? p.updatedAt : 0,
    }));
}
export const pruneTempPlaylists = (
  list: readonly TempPlaylist[],
  busy?: ReadonlySet<string>,
  max = TEMP_MAX,
): TempPlaylist[] => pruneTempList(list, (p) => !runsCount(p.runs), busy, max);
export const favoriteCount = (f: FavoritePlaylist): number => runsCount(f.runs);
export const favoriteItems = (f: FavoritePlaylist): FavoriteItemRef[] => runsItems(f.runs);
export function favoriteRuns(items: readonly FavoriteItemRef[]): PlaylistRun[] {
  const runs: PlaylistRun[] = [];
  for (const { book, page } of items) {
    if (runs.at(-1)?.book === book) runs.at(-1)!.pages.push(page);
    else runs.push({ book, pages: [page] });
  }
  return runs;
}
export function remapRuns(
  runs: readonly PlaylistRun[],
  to: (book: BookId) => ReadonlyMap<PageName, PageName | null> | null | undefined,
): PlaylistRun[] | null {
  const before = runsItems(runs),
    mapped: FavoriteItemRef[] = [];
  for (const x of before) {
    const m = to(x.book);
    if (m === undefined) mapped.push(x);
    else if (m) {
      const page = m.has(x.page) ? m.get(x.page) : x.page;
      if (page != null) mapped.push(page === x.page ? x : { book: x.book, page });
    }
  }
  const items = append([], mapped, refKey).list;
  if (items.length === before.length && items.every((x, i) => x === before[i])) return null;
  return favoriteRuns(items);
}
export function remapFavorites(
  list: readonly FavoritePlaylist[],
  to: (book: BookId) => ReadonlyMap<PageName, PageName | null> | null | undefined,
): FavoritePlaylist[] | null {
  let changed = false;
  const out: FavoritePlaylist[] = [];
  for (const f of list) {
    const next = remapRuns(f.runs, to);
    if (!next) {
      out.push(f);
      continue;
    }
    changed = true;
    out.push({ ...f, runs: next });
  }
  return changed ? out : null;
}
export function defaultName(base: string, taken: Iterable<string> = []): string {
  const names = new Set(taken);
  if (!names.has(base)) return base;
  for (let n = 2; ; n++) if (!names.has(base + ' (' + n + ')')) return base + ' (' + n + ')';
}
