import type { BookId, PageName } from '../types/model.ts';
import type { StatsMap } from '../types/storage.ts';
import { extOf, kindOf, shownName } from './model.ts';
import { storage } from './store.ts';

export const IDLE = 3 * 60_000;
const KEEP_DAYS = 90;
const STEP = 10_000;
const MAX_ENTRIES = 5000,
  DAY = 86_400_000;
export const FLUSH = 60_000;

type Counts = Record<string, number>;
export interface StatEntry {
  k: string;
  t: number;
  d?: number;
  n?: number;
  b?: BookId;
  f?: PageName;
  v?: BookId;
  p?: string;
  m?: string;
  x?: Counts;
  c?: Counts;
  a?: 'video' | 'audio';
  by?: string;
  len?: number;
  bg?: number;
  idle?: number;
}
interface FileSum {
  n: number;
  d: number;
  at: number;
}
export interface StatSum {
  upto: string;
  days: Record<string, Counts>;
  books: Record<BookId, { months: Record<string, Counts>; files: Record<PageName, FileSum> }>;
  life: Counts;
}

export const dayOf = (at: number): string => {
  const d = new Date(at);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
export const logKey = (source: string, day: string, win: string): string => ['log', source, day, win].join('|');
const sumKey = (source: string): string => 'sum|' + source;
const parts = (key: string): string[] => key.split('|');
export const isStatKey = (key: string): boolean => /^(log\|[^|]+\|\d{4}-\d\d-\d\d\|[^|]+|sum\|[^|]+)$/.test(key);
const add = (to: Counts, key: string, n: unknown): void => {
  const v = Number(n);
  if (v > 0) to[key] = (to[key] ?? 0) + v;
};

export function makeup(pages: Iterable<{ name: PageName; file?: string; a?: number; b?: number }>): Counts {
  const out: Counts = {};
  for (const p of pages) {
    const name = shownName(p);
    add(out, kindOf(name) ?? 'image', 1);
    add(out, 'ext.' + extOf(name), 1);
    if (Number.isFinite(p.a) || Number.isFinite(p.b)) add(out, 'clip', 1);
  }
  return out;
}

export interface Seen extends Pick<StatEntry, 'p' | 'b' | 'f' | 'm'> {}
export interface Heard extends Pick<StatEntry, 'b' | 'f' | 'v' | 'a' | 'by' | 'len'> {}
const sameSeen = (x: StatEntry, y: Seen) => x.p === y.p && x.b === y.b && x.f === y.f && x.m === y.m;

export function createRecorder(start: number) {
  let list: StatEntry[] = [],
    view: StatEntry | null = null,
    from = 0,
    kind: (() => string) | null = null,
    acted = start,
    running = false,
    play: StatEntry | null = null,
    playing = false,
    ticked = 0,
    stopped = 0,
    ended = false;
  function push(e: StatEntry): StatEntry {
    if (list.length < MAX_ENTRIES) list.push(e);
    return e;
  }
  function look(now: number): void {
    if (!view) return;
    const end = running ? now : Math.min(now, acted + IDLE);
    if (end <= from) return;
    view.d = end - view.t;
    if (kind) add((view.x ??= {}), kind(), end - from);
    from = end;
  }
  function open(now: number, s: Seen, n = 0): void {
    view = push({ k: 'view', t: now, d: 0, ...s, ...(n && { n }) });
    from = now;
  }
  function listen(now: number): void {
    if (play && playing) {
      const step = Math.max(0, Math.min(now - ticked, STEP));
      play.d = (play.d ?? 0) + step;
      if (!view) play.bg = (play.bg ?? 0) + step;
      else if (now - acted > IDLE) play.idle = (play.idle ?? 0) + step;
    }
    ticked = now;
  }
  return {
    act(now: number): void {
      if (view && !running && now - acted > IDLE) {
        look(now);
        const { p, b, f, m } = view;
        acted = now;
        open(now, { p, b, f, m });
      }
      acted = now;
    },
    run(now: number, on: boolean): void {
      look(now);
      running = on;
      acted = now;
    },
    see(now: number, s: Seen | null, opened = false): boolean {
      if (view && s && sameSeen(view, s)) {
        if (opened) view.n = (view.n ?? 0) + 1;
        return false;
      }
      listen(now);
      this.page(now, null);
      view = null;
      if (!s) return true;
      acted = now;
      open(now, s, Number(opened));
      return true;
    },
    page(now: number, to: (() => string) | null): void {
      look(now);
      if (view && kind) add((view.c ??= {}), kind(), 1);
      kind = to;
    },
    hear(now: number, h: Heard | null, on: boolean, done = false): void {
      listen(now);
      const same = !!play && !!h && play.b === h.b && play.f === h.f && play.v === h.v;
      if (on && h && !(same && playing)) {
        const near = now - stopped < IDLE,
          counts = h.by === 'user';
        if (same && near) {
          if (ended && counts) play!.n = (play!.n ?? 0) + 1;
        } else {
          const by = counts && ended && now - stopped < STEP ? 'next' : h.by;
          play = push({ k: 'play', t: now, d: 0, ...h, by, ...(counts && (!same || ended) && { n: 1 }) });
        }
        ended = false;
      } else if (same && h.len && !play!.len) play!.len = h.len;
      if (playing && !on) stopped = now;
      playing = on && !!h;
      if (done && !on) ended = true;
    },
    note(now: number, k: string, x: Counts): void {
      if (Object.keys(x).length) push({ k, t: now, x });
    },
    entries(now: number): StatEntry[] {
      look(now);
      listen(now);
      return list.filter((e) => e.d !== 0 || e.n);
    },
    turn(now: number): void {
      list = [];
      if (view) {
        const { p, b, f, m } = view;
        open(now, { p, b, f, m });
      }
      if (play) {
        const { n, bg, idle, ...rest } = play;
        play = push({ ...rest, t: now, d: 0 });
      }
    },
    edit(fn: (e: StatEntry) => StatEntry): void {
      list = list.map((e) => {
        const next = fn(e);
        if (e === view) view = next;
        if (e === play) play = next;
        return next;
      });
    },
  };
}
export type Recorder = ReturnType<typeof createRecorder>;

export function union(list: readonly StatEntry[]): number {
  let total = 0,
    end = -Infinity;
  for (const { t, d } of list.filter((e) => e.d).sort((x, y) => x.t - y.t)) {
    const to = t + d!;
    if (to > end) total += to - Math.max(t, end);
    end = Math.max(end, to);
  }
  return total;
}
export function weekHours(all: StatsMap, source: string, week: string): number | null {
  const end = new Date(Date.parse(week) + 7 * DAY).toISOString().slice(0, 10),
    list = [...all].flatMap(([key, value]) => {
      const [type, src, day] = parts(key);
      return type === 'log' && src === source && day >= week && day < end ? (value as StatEntry[]) : [];
    });
  return list.length ? Math.round(union(list) / (DAY / 48)) / 2 : null;
}
export function fold(sum: StatSum, day: string, entries: readonly StatEntry[]): void {
  const today = (sum.days[day] ??= {}),
    month = day.slice(0, 7);
  const bookAt = (id: BookId) => (sum.books[id] ??= { months: {}, files: {} });
  const monthOf = (id: BookId) => (bookAt(id).months[month] ??= {});
  add(today, 'total', union(entries));
  for (const e of entries) {
    if (e.k !== 'view' && e.k !== 'play') {
      for (const [key, n] of Object.entries(e.x ?? {})) add(sum.life, e.k + '.' + key, n);
      continue;
    }
    add(today, e.k, e.d);
    add(today, e.k + '.' + (e.k === 'view' ? e.p : e.a), e.d);
    add(today, e.k + '.n', e.n);
    if (e.m) add(today, 'mode.' + e.m, e.d);
    if (e.by) add(today, 'by.' + e.by, e.d);
    add(today, 'play.bg', e.bg);
    add(today, 'play.idle', e.idle);
    for (const [key, n] of Object.entries(e.x ?? {})) add(today, 'see.' + key, n);
    for (const [key, n] of Object.entries(e.c ?? {})) add(today, 'page.' + key, n);
    for (const id of new Set([e.b, e.v])) {
      if (!id) continue;
      add(monthOf(id), e.k, e.d);
      add(monthOf(id), e.k + '.n', e.n);
    }
    if (e.b && e.f) {
      const f = (bookAt(e.b).files[e.f] ??= { n: 0, d: 0, at: 0 });
      f.n += e.n ?? 0;
      f.d += e.d ?? 0;
      f.at = Math.max(f.at, e.t);
    }
  }
}
const expiry = (now: number): string => dayOf(now - KEEP_DAYS * DAY);
export const hasExpired = (keys: readonly string[], source: string, now: number): boolean =>
  keys.some((k) => k.startsWith('log|' + source + '|') && parts(k)[2] < expiry(now));
export function rollup(all: StatsMap, source: string, now: number): void {
  const days = new Map<string, StatEntry[]>();
  for (const [key, value] of all) {
    const [type, from, day] = parts(key);
    if (type !== 'log' || from !== source || day >= expiry(now)) continue;
    days.set(day, (days.get(day) ?? []).concat(value as StatEntry[]));
    all.delete(key);
  }
  if (!days.size) return;
  const old = all.get(sumKey(source)) as StatSum | undefined,
    sum: StatSum = old ? structuredClone(old) : { upto: '', days: {}, books: {}, life: {} };
  for (const [day, entries] of days) {
    fold(sum, day, entries);
    if (day > sum.upto) sum.upto = day;
  }
  all.set(sumKey(source), sum);
}

const mapLogs = (all: StatsMap, fn: (e: StatEntry) => StatEntry): void => {
  for (const [key, value] of all) {
    if (!key.startsWith('log|') || !Array.isArray(value)) continue;
    const next = (value as StatEntry[]).map(fn);
    if (next.some((e, i) => e !== value[i])) all.set(key, next);
  }
};
const mapSums = (all: StatsMap, id: BookId, fn: (books: StatSum['books']) => void): void => {
  for (const [key, value] of all) {
    if (!key.startsWith('sum|') || !(value as StatSum).books?.[id]) continue;
    const sum = structuredClone(value as StatSum);
    fn(sum.books);
    all.set(key, sum);
  }
};
export const forgetIn =
  (gone: ReadonlySet<BookId>) =>
  (e: StatEntry): StatEntry => {
    const out = { ...e };
    if (gone.has(e.b!)) {
      delete out.b;
      delete out.f;
    }
    if (gone.has(e.v!)) delete out.v;
    return gone.has(e.b!) || gone.has(e.v!) ? out : e;
  };
export function forget(all: StatsMap, gone: ReadonlySet<BookId>): void {
  mapLogs(all, forgetIn(gone));
  for (const id of gone) mapSums(all, id, (books) => delete books[id]);
}
type Names = ReadonlyMap<PageName, PageName | null>;
export const renameIn =
  (id: BookId, names: Names) =>
  (e: StatEntry): StatEntry => {
    const to = e.b === id && e.f ? names.get(e.f) : null;
    return to && to !== e.f ? { ...e, f: to } : e;
  };
export function rename(all: StatsMap, id: BookId, names: Names): void {
  mapLogs(all, renameIn(id, names));
  mapSums(all, id, (books) => {
    const book = books[id];
    book.files = Object.fromEntries(Object.entries(book.files).map(([name, x]) => [names.get(name) ?? name, x]));
  });
}

export function rebook(all: StatsMap, id: BookId, to: BookId): void {
  mapLogs(all, (e) => (e.b === id ? { ...e, b: to } : e));
  mapSums(all, id, (books) => {
    books[to] = books[id];
    delete books[id];
  });
}
export function mergeStats(all: StatsMap, incoming: StatsMap): void {
  for (const [key, value] of incoming) {
    const mine = all.get(key);
    if (key.startsWith('sum|')) {
      if (!mine || (value as StatSum).upto > (mine as StatSum).upto) all.set(key, value);
    } else if (!mine || JSON.stringify(value).length > JSON.stringify(mine).length) all.set(key, value);
  }
  for (const key of [...all.keys()]) {
    const [type, source, day] = parts(key);
    if (type === 'log' && day <= ((all.get(sumKey(source)) as StatSum | undefined)?.upto ?? '')) all.delete(key);
  }
}
export async function storedStats(): Promise<StatsMap> {
  try {
    return await storage().stats.all();
  } catch {
    return new Map();
  }
}
