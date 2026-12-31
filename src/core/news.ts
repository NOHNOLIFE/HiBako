import type { Feed, NewsLevel, NewsState, Notice, NoticeShow, Release, Words } from '../types/news.ts';
import type { Lang } from '../types/prefs.ts';

const LANGS: readonly Lang[] = ['en', 'zh', 'ja', 'ko'],
  LEVELS: readonly NewsLevel[] = ['silent', 'toast', 'modal'],
  MAX_ITEMS = 20,
  MAX_TITLE = 120,
  MAX_BODY = 4000,
  KEEP_IDS = 100,
  REST = 10 * 6e4;
export const MAX_FEED = 64 * 1024;

export const isVersion = (s: unknown): s is string => typeof s === 'string' && /^\d+(\.\d+){1,3}$/.test(s);
export function cmpVersion(a: string, b: string): number {
  const x = a.split('.').map(Number),
    y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

export const pickWords = (w: Words, lang: Lang): string =>
  w[lang] || w.en || w.zh || LANGS.map((l) => w[l]).find(Boolean) || '';

const rank = (l: NewsLevel): number => LEVELS.indexOf(l);

export function emptyState(): NewsState {
  return {
    seen: null,
    read: null,
    shown: {},
    done: [],
    wait: null,
    guide: false,
    build: null,
    at: 0,
    feed: { min: null, items: [] },
  };
}

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const time = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
function words(v: unknown, max: number): Words {
  const o = record(v),
    out: Words = {};
  if (o) for (const l of LANGS) if (typeof o[l] === 'string' && o[l].trim()) out[l] = o[l].trim().slice(0, max);
  return out;
}

export function duration(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v * 1000) : null;
  const m = typeof v === 'string' ? /^(\d+(?:\.\d+)?)\s*([smhd])$/.exec(v.trim()) : null;
  return m ? Math.round(Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2] as 's' | 'm' | 'h' | 'd']) : null;
}

function showRule(v: unknown, level: NewsLevel): NoticeShow {
  const o = record(v) ?? {},
    at = o.at === 'start' || o.at === 'shelf' || o.at === 'idle' ? o.at : level === 'modal' ? 'shelf' : 'start',
    max = typeof o.max === 'number' && Number.isInteger(o.max) && o.max >= 0 ? o.max : 1;
  return {
    at,
    ...(at === 'idle' && { rest: duration(o.after) ?? (typeof o.rest === 'number' && o.rest >= 0 ? o.rest : REST) }),
    max,
    gap: duration(o.every) ?? (typeof o.gap === 'number' && o.gap >= 0 ? o.gap : 0),
  };
}

function notice(v: unknown): Notice | null {
  const o = record(v);
  if (!o || typeof o.id !== 'string' || !/^[\w.-]{1,64}$/.test(o.id)) return null;
  const from = o.from === undefined ? 0 : time(o.from),
    until = o.until === undefined || o.until === null ? null : time(o.until);
  if (from === null || (o.until !== undefined && o.until !== null && until === null)) return null;
  const title = words(o.title, MAX_TITLE),
    body = words(o.body, MAX_BODY);
  if (!Object.keys(title).length) return null;
  const min = o.min ?? o.minVersion,
    max = o.max ?? o.maxVersion,
    level = LEVELS.includes(o.level as NewsLevel) ? (o.level as NewsLevel) : 'toast';
  return {
    id: o.id,
    type: o.type === 'promo' ? 'promo' : 'notice',
    level,
    from,
    until,
    min: isVersion(min) ? min : null,
    max: isVersion(max) ? max : null,
    title,
    body,
    show: showRule(o.show, level),
  };
}

export function activeNotices(items: readonly Notice[], now: number, version: string): Notice[] {
  return items
    .filter(
      (n) =>
        n.from <= now &&
        (n.until === null || n.until > now) &&
        (!n.min || cmpVersion(version, n.min) >= 0) &&
        (!n.max || cmpVersion(version, n.max) <= 0),
    )
    .sort((a, b) => b.from - a.from);
}

export function parseFeed(raw: unknown, now: number, version: string): Feed {
  const o = record(raw);
  if (!o || o.v !== 1 || !Array.isArray(o.items)) return { min: null, items: [] };
  const seen = new Set<string>(),
    items: Notice[] = [];
  for (const it of o.items.slice(0, MAX_ITEMS * 2)) {
    const n = notice(it);
    if (n && !seen.has(n.id)) {
      seen.add(n.id);
      items.push(n);
    }
  }
  return {
    min: isVersion(o.minVersion) ? o.minVersion : null,
    items: activeNotices(items, now, version).slice(0, MAX_ITEMS),
  };
}

export function readState(raw: string | null, now: number, version: string): NewsState {
  const base = emptyState();
  let o: Record<string, unknown> | null = null;
  try {
    o = record(JSON.parse(raw ?? 'null'));
  } catch {}
  if (!o) return base;
  const counts = (v: unknown): NewsState['shown'] => {
    const src = record(v),
      out: NewsState['shown'] = {};
    for (const [id, c] of Object.entries(src ?? {}).slice(-KEEP_IDS)) {
      const r = record(c);
      if (r && typeof r.n === 'number' && typeof r.t === 'number') out[id] = { n: r.n, t: r.t };
    }
    return out;
  };
  const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const feed = record(o.feed);
  return {
    seen: isVersion(o.seen) ? o.seen : null,
    read: isVersion(o.read) ? o.read : null,
    shown: counts(o.shown),
    done: ids(o.done).slice(-KEEP_IDS),
    wait: time(o.wait),
    guide: o.guide === true,
    build: typeof o.build === 'string' ? o.build : null,
    at: time(o.at) ?? 0,
    feed: parseFeed({ v: 1, minVersion: feed?.min, items: feed?.items }, now, version),
  };
}

export type Phase = NoticeShow['at'];
export interface Popup {
  mode: 'toast' | 'modal';
  focus: Release | Notice | null;
  releases: Release[];
  notices: Notice[];
}
export interface Plan {
  popup: Popup | null;
  commit: NewsState;
}

const levelOf = (x: { level?: NewsLevel }): NewsLevel => x.level ?? 'toast';
export function eligible(n: Notice, was: { n: number; t: number } | undefined, now: number): boolean {
  if (!was) return true;
  return (n.show.max === 0 || was.n < n.show.max) && now - was.t >= n.show.gap;
}

export function plan(
  state: NewsState,
  releases: readonly Release[],
  items: readonly Notice[],
  current: string,
  now: number,
  phase: Phase,
  rest = 0,
): Plan {
  const first = state.seen === null || cmpVersion(state.seen, current) > 0;
  if (first) state = { ...state, seen: current, read: state.read ?? current };
  const fresh = first ? [] : releases.filter((r) => cmpVersion(r.v, state.seen!) > 0 && cmpVersion(r.v, current) <= 0),
    releaseAt: Phase = fresh.some((r) => levelOf(r) === 'modal') ? 'shelf' : 'start',
    here = releaseAt === phase,
    shownReleases = here ? fresh.filter((r) => levelOf(r) !== 'silent') : [],
    notes = items.filter(
      (n) =>
        n.level !== 'silent' &&
        n.show.at === phase &&
        (phase !== 'idle' || rest >= (n.show.rest ?? REST)) &&
        eligible(n, state.shown[n.id], now),
    ),
    top = Math.max(-1, ...shownReleases.map((r) => rank(levelOf(r))), ...notes.map((n) => rank(n.level)));
  const seen = here ? current : state.seen!,
    bump = (list: readonly Notice[]): NewsState['shown'] => {
      const shown = { ...state.shown };
      for (const n of list) shown[n.id] = { n: (shown[n.id]?.n ?? 0) + 1, t: now };
      return Object.fromEntries(Object.entries(shown).slice(-KEEP_IDS));
    };
  if (top < 1) return { popup: null, commit: { ...state, seen } };
  if (top === 2) {
    const focus = shownReleases.find((r) => levelOf(r) === 'modal') ?? notes.find((n) => n.level === 'modal') ?? null;
    return {
      popup: { mode: 'modal', focus, releases: shownReleases, notices: notes },
      commit: { ...state, seen, shown: bump(focus && 'id' in focus ? [focus] : []) },
    };
  }
  return {
    popup: { mode: 'toast', focus: null, releases: shownReleases, notices: notes },
    commit: { ...state, seen, shown: bump(notes) },
  };
}

export function unread(
  state: NewsState,
  releases: readonly Release[],
  items: readonly Notice[],
  current: string,
): { releases: Release[]; notices: Notice[] } {
  return {
    releases: state.read
      ? releases.filter((r) => cmpVersion(r.v, state.read!) > 0 && cmpVersion(r.v, current) <= 0)
      : [],
    notices: items.filter((n) => !state.done.includes(n.id)),
  };
}

export const readUpdates = (state: NewsState, current: string): NewsState => ({ ...state, read: current });
export const readNotices = (state: NewsState, items: readonly Notice[]): NewsState => ({
  ...state,
  done: [...new Set([...state.done, ...items.map((n) => n.id)])].slice(-KEEP_IDS),
});

export const refreshDue = (state: NewsState, now: number, days: number): boolean =>
  state.wait !== null && now - state.wait >= days * 864e5;
export const urgent = (state: NewsState, current: string): boolean =>
  !!state.feed.min && cmpVersion(current, state.feed.min) < 0;
