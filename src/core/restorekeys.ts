import type { PlaylistRun, ReadingAnchor } from '../types/model.ts';
import type { RestoreMap } from './restoremap.ts';
import { planReferenceDelta } from './references.ts';
import { isBackupKey } from './backupfields.ts';
import { parseStoredReadingPosKey, readingAnchor, storedReadingPosKey } from './readingPositions.ts';
import { normalizeFilter } from './searchcriteria.ts';
import { cleanNamed, cleanTemps, cleanTempSearches, idsOf } from './shelfdata.ts';
import { cleanTempPlaylists, favoritesOf } from './playlist.ts';
import { pruneDocTemps } from './doclist.ts';
import type { TempRecord } from './tempstore.ts';
import { pruneTempList } from './tempstore.ts';

type Row = Record<string, unknown> & { id: string };
const parse = (raw: string | undefined): unknown => {
  try {
    return raw === undefined ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
};
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const rows = (v: unknown): Row[] =>
  Array.isArray(v) ? v.filter((x): x is Row => object(x) && typeof x.id === 'string' && !!x.id.trim()) : [];
const byId = <T extends { id: string }>(list: T[]) => {
  const seen = new Set<string>();
  return list.filter((x) => !seen.has(x.id) && seen.add(x.id));
};
type Rewrite = (v: unknown, map?: RestoreMap) => { id: string }[];
const mappedIds = (ids: string[], map?: RestoreMap) => (map ? idsOf(ids.map(map.book)) : ids);
const mappedRuns = <T extends { runs: PlaylistRun[] }>(list: T[], map?: RestoreMap): T[] =>
  map ? list.map((x) => ({ ...x, runs: map.runs(x.runs) })) : list;
function presets(v: unknown) {
  return rows(v)
    .filter((p) => typeof p.name === 'string' && !!p.name.trim() && object(p.f))
    .map((p) => ({ ...p, name: (p.name as string).trim().slice(0, 60), f: normalizeFilter(p.f) }));
}
function shelves(v: unknown, map?: RestoreMap) {
  return cleanNamed(rows(v).filter((x) => Array.isArray(x.ids))).map((x) => ({ ...x, ids: mappedIds(x.ids, map) }));
}
function lists(v: unknown, map?: RestoreMap) {
  return mappedRuns(favoritesOf(rows(v)), map);
}
function docs(v: unknown, map?: RestoreMap) {
  return mappedRuns(cleanTempPlaylists(rows(v)), map).filter((x, i) => !i || x.runs.length);
}

const histories = {
  tempShelves: (v: unknown, map?: RestoreMap) =>
    cleanTemps(rows(v))
      .filter((x) => x.ids.length)
      .map((x) => ({ ...x, ids: mappedIds(x.ids, map) })),
  tempPlaylists: (v: unknown, map?: RestoreMap) =>
    mappedRuns(cleanTempPlaylists(rows(v)), map).filter((x) => x.runs.length),
  tempSearches: (v: unknown) => cleanTempSearches(rows(v)),
};
export type HistoryKey = keyof typeof histories;
export type HistoryCandidates = Partial<Record<HistoryKey, TempRecord[]>>;
export type HistoryProtection = Partial<Record<HistoryKey, ReadonlySet<string> | null>>;
const named: Record<string, Rewrite> = {
  namedShelves: shelves,
  playlists: lists,
  docLists: lists,
  shelfPresets: presets,
};
export const BY_ID = new Set([...Object.keys(named), ...Object.keys(histories), 'tempDocLists'].map((k) => 'mv2:' + k));

const validPos = (v: unknown): v is ReadingAnchor | null => v === null || readingAnchor(v) !== null;
export function planUserData(
  local: ReadonlyMap<string, string>,
  input: readonly (readonly [string, string])[],
  map: RestoreMap,
  replace: boolean,
) {
  const changes = new Map<string, string>(),
    history: HistoryCandidates = {};
  const put = (key: string, value: string) => {
    if (replace || value !== local.get(key)) changes.set(key, value);
  };
  const targets = new Set<string>();
  for (const [key, raw] of input) {
    if (!isBackupKey(key) || key === storedReadingPosKey('') || typeof raw !== 'string') continue;
    const original = key.slice(4),
      pos = parseStoredReadingPosKey(key);
    const dest = pos === null ? key : storedReadingPosKey(map.book(pos));
    if (targets.has(dest)) throw new RangeError('user key collision');
    targets.add(dest);
    const existing = replace ? undefined : local.get(dest);
    if (original === 'last') {
      const last = parse(raw);
      if (replace && (last === null || typeof last === 'string'))
        put(dest, JSON.stringify(last === null ? null : map.book(last)));
    } else if (pos !== null) {
      const v = parse(raw);
      if (validPos(parse(existing)) || !validPos(v)) continue;
      put(dest, JSON.stringify(v && { ...v, name: map.page(pos, v.name) }));
    } else if (Object.hasOwn(histories, original)) {
      const k = original as HistoryKey,
        clean: (v: unknown, map?: RestoreMap) => TempRecord[] = histories[k];
      const rows = [...clean(parse(existing)), ...clean(parse(raw), map)];
      if (replace) put(dest, JSON.stringify(byId(rows)));
      else history[k] = pruneTempList(rows, () => false, undefined, Infinity);
    } else if (original === 'tempDocLists') {
      put(dest, JSON.stringify(pruneDocTemps([...docs(parse(existing)), ...docs(parse(raw), map)])));
    } else if (Object.hasOwn(named, original)) {
      const clean = named[original];
      put(dest, JSON.stringify(byId([...clean(parse(existing)), ...clean(parse(raw), map)])));
    } else if (original === 'shelfFilter') {
      const filter = parse(raw);
      if (object(filter) || filter === null)
        put(dest, JSON.stringify(filter === null ? null : normalizeFilter(filter)));
    } else put(dest, raw);
  }
  return {
    history,
    finish(protectedIds: HistoryProtection) {
      const result = new Map(changes);
      for (const k of Object.keys(history) as HistoryKey[]) {
        const list = history[k]!,
          busy = protectedIds[k];
        const value = JSON.stringify(busy ? pruneTempList(list, () => false, busy) : list);
        if (replace || value !== local.get('mv2:' + k)) result.set('mv2:' + k, value);
      }
      return result;
    },
  };
}

export function clearBookData(local: ReadonlyMap<string, string>, ids: ReadonlySet<string>) {
  const changes = new Map<string, string | null>(planReferenceDelta(local, { removedBooks: ids }));
  for (const key of local.keys()) {
    const id = parseStoredReadingPosKey(key);
    if (id !== null && ids.has(id)) changes.set(key, null);
    if (key === 'mv2:last') {
      const last = parse(local.get(key));
      if (typeof last === 'string' && ids.has(last)) changes.set(key, 'null');
    }
  }
  return changes;
}
