import type { BookId, PageKind, PageName } from '../types/model.ts';
import type { StatsMap } from '../types/storage.ts';
import type { StatEntry, StatSum } from './stats.ts';
import { dayOf, union } from './stats.ts';

export type Span = 'week' | 'month' | 'all';
export interface Used {
  b: BookId;
  f?: PageName;
  d: number;
  n: number;
  at: number;
}
export interface Slot {
  key: string;
  at: number;
  d: number;
  books: Used[];
}
export interface Recap {
  total: number;
  slots: Slot[];
  kinds: Record<PageKind, number>;
  books: Used[];
  files: Used[];
  late: number;
}
export interface Records {
  log: StatEntry[];
  sums: StatSum[];
}
const MONTHS = 12,
  MONTHS_MIN = 6;

export function unpack(all: StatsMap): Records {
  const out: Records = { log: [], sums: [] };
  for (const [key, value] of all)
    if (key.startsWith('sum|')) out.sums.push(value as StatSum);
    else if (Array.isArray(value)) out.log.push(...(value as StatEntry[]).filter((e) => Number.isFinite(e?.t)));
  out.log.sort((x, y) => x.t - y.t);
  return out;
}
export function since({ log, sums }: Records): number | null {
  const first = Math.min(log[0]?.t ?? Infinity, ...sums.flatMap((s) => Object.keys(s.days)).map(at));
  return Number.isFinite(first) ? first : null;
}
export function streak({ log }: Records, now: number): number {
  const days = new Set(log.filter((e) => e.b).map((e) => dayOf(e.t)));
  let n = 0;
  for (let i = days.has(dayOf(now)) ? 0 : 1; days.has(dayOf(shift(now, -i))); i++) n++;
  return n;
}

const at = (key: string): number => new Date(key + (key.length < 10 ? '-01' : '') + 'T00:00').getTime();
function shift(t: number, days: number, months = 0): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth() + months, months ? 1 : d.getDate() + days).getTime();
}
const longest = (list: Iterable<Used>): Used[] => [...list].sort((x, y) => y.d - x.d || y.at - x.at);
function group<K>(list: readonly StatEntry[], keys: (e: StatEntry) => Iterable<K>): Map<K, StatEntry[]> {
  const out = new Map<K, StatEntry[]>();
  for (const e of list)
    for (const key of keys(e)) {
      const had = out.get(key);
      if (had) had.push(e);
      else out.set(key, [e]);
    }
  return out;
}
const last = (list: readonly StatEntry[]): number => list.reduce((t, e) => Math.max(t, e.t), 0);
const times = (list: readonly StatEntry[], k: string): number =>
  list.reduce((n, e) => n + (e.k === k ? (e.n ?? 0) : 0), 0);
function booksOf(log: readonly StatEntry[]): Map<BookId, Used> {
  const by = group(log, (e) => new Set([e.b, e.v].filter((id) => id != null)));
  return new Map([...by].map(([b, list]) => [b, { b, d: union(list), n: times(list, 'view'), at: last(list) }]));
}
function join(to: Map<string, Used>, key: string, u: Used): void {
  const had = to.get(key);
  to.set(key, had ? { ...had, d: had.d + u.d, n: had.n + u.n, at: Math.max(had.at, u.at) } : u);
}

export function recap({ log: every, sums }: Records, span: Span, now: number): Recap {
  const all = span === 'all',
    today = new Date(now),
    from = shift(now, span === 'week' ? -((today.getDay() + 6) % 7) : 1 - today.getDate()),
    length = span === 'week' ? 7 : new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate(),
    log = all ? every : every.filter((e) => e.t >= from),
    kinds = { image: 0, video: 0, audio: 0, doc: 0 },
    books = booksOf(log),
    files = new Map<string, Used>(),
    cut = all ? 7 : 10,
    slots = new Map<string, Slot>(),
    used = new Map<string, Map<BookId, Used>>();
  const blank = (t: number): void => {
    const key = dayOf(t).slice(0, cut);
    slots.set(key, { key, at: t, d: 0, books: [] });
    used.set(key, new Map());
  };
  if (all) {
    const first = since({ log, sums }) ?? now,
      a = new Date(first),
      b = new Date(now),
      n = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
    for (let i = Math.max(MONTHS_MIN - 1, Math.min(MONTHS - 1, n)); i >= 0; i--) blank(shift(now, 0, -i));
  } else for (let i = 0; i < length; i++) blank(shift(from, i));

  for (const [key, list] of group(log, (e) => [dayOf(e.t).slice(0, cut)])) {
    const slot = slots.get(key);
    if (!slot) continue;
    slot.d = union(list);
    used.set(key, booksOf(list));
  }
  let late = 0,
    total = union(log);
  for (const e of log) {
    for (const [kind, n] of Object.entries(e.x ?? {})) if (e.k === 'view') see(kind, n);
    if (e.k === 'view' && e.p === 'text') kinds.doc += e.d ?? 0;
    if (e.k === 'play' && e.a) kinds[e.a] += e.d ?? 0;
    const end = new Date(e.t + (e.d ?? 0));
    if (e.k === 'view' && e.b && e.d && end.getHours() < 5)
      late = Math.max(late, end.getHours() * 60 + end.getMinutes());
  }
  for (const [key, list] of group(log, (e) => (e.b && e.f ? [e.b + '\n' + e.f] : [])))
    files.set(key, {
      b: list[0].b!,
      f: list[0].f,
      d: list.reduce((d, e) => d + (e.d ?? 0), 0),
      n: list.reduce((n, e) => n + (e.n ?? 0), 0),
      at: last(list),
    });
  function see(kind: string, n: number): void {
    if (kind === 'image' || kind === 'long') kinds.image += n;
    else if (kind === 'doc') kinds.doc += n;
  }
  for (const sum of all ? sums : []) {
    for (const [day, c] of Object.entries(sum.days)) {
      total += c.total ?? 0;
      see('image', (c['see.image'] ?? 0) + (c['see.long'] ?? 0));
      see('doc', (c['see.doc'] ?? 0) + (c['view.text'] ?? 0));
      kinds.video += c['play.video'] ?? 0;
      kinds.audio += c['play.audio'] ?? 0;
      const slot = slots.get(day.slice(0, cut));
      if (slot) slot.d += c.total ?? 0;
    }
    for (const [b, { months, files: list }] of Object.entries(sum.books)) {
      for (const [month, c] of Object.entries(months)) {
        const u = { b, d: Math.max(c.view ?? 0, c.play ?? 0), n: c['view.n'] ?? 0, at: at(month) },
          slot = used.get(month);
        join(books, b, u);
        if (slot) join(slot, b, u);
      }
      for (const [f, x] of Object.entries(list)) join(files, b + '\n' + f, { b, f, ...x });
    }
  }
  for (const slot of slots.values()) slot.books = longest(used.get(slot.key)!.values());
  return {
    total,
    slots: [...slots.values()],
    kinds,
    books: longest(books.values()),
    files: longest(files.values()),
    late,
  };
}
