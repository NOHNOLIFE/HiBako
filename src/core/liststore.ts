import type { FavoriteSummary } from '../types/lists.ts';
import type { FavoritePlaylist } from '../types/model.ts';
import type { UserDataKey } from '../types/prefs.ts';
import type { Ctx } from '../types/ctx.ts';
import { storage } from './store.ts';
import { LibraryError } from './library.ts';

import { parsed, REFERENCE_LOG } from './referenceLog.ts';

export type ListResult = 'saved' | 'conflict' | 'frozen' | 'failed';
export const failure = (e: unknown): ListResult =>
  e instanceof LibraryError && (e.code === 'frozen' || e.code === 'stale' || e.code === 'busy') ? 'frozen' : 'failed';

export function listStore<T extends object>(
  ctx: Pick<Ctx, 'on' | 'sayKey'>,
  schema: { [K in keyof T]: (raw: unknown) => T[K] },
  publish: (before: T, remote: boolean) => void,
) {
  type Edit = (stored: T) => T | null;
  const { kv, library } = storage(),
    keys = Object.keys(schema) as (keyof T & UserDataKey)[],
    full = keys.map((k) => 'mv2:' + k);
  function read(source: Pick<Map<string, string>, 'get'> | typeof kv): T {
    const state = {} as T;
    function set<K extends keyof T & UserDataKey>(key: K) {
      state[key] = schema[key](parsed(source.get('mv2:' + key)));
    }
    keys.forEach(set);
    return state;
  }
  let base = read(kv),
    view = base;
  const pending: Edit[] = [];
  let watermark = 0,
    lastReference = kv.get(REFERENCE_LOG);
  function refresh(next: T, remote: boolean) {
    const before = view;
    base = next;
    view = pending.reduce((s, edit) => edit(s) ?? s, base);
    const reference = kv.get(REFERENCE_LOG),
      remapped = reference !== lastReference;
    lastReference = reference;
    if (JSON.stringify(before) !== JSON.stringify(view)) publish(before, remote && !remapped);
  }
  ctx.on('storage', (key) => {
    if (full.includes('mv2:' + key)) refresh(read(kv), true);
  });
  ctx.on('kv', (key) => {
    if (!pending.length && full.includes('mv2:' + key)) refresh(read(kv), true);
  });
  function commit(edit: Edit, optimistic = true): Promise<ListResult> {
    const before = view,
      fence = kv.get(REFERENCE_LOG);
    const project: Edit = optimistic ? edit : (s) => s;
    pending.push(project);
    view = project(view) ?? view;
    const receipt = library.mutateUserData([...full, REFERENCE_LOG], (values) => {
      const stored = read(values),
        next = (values.get(REFERENCE_LOG) ?? null) === fence ? edit(stored) : null;
      if (next)
        for (const key of keys) if (next[key] !== stored[key]) values.set('mv2:' + key, JSON.stringify(next[key]));
      return { state: next ?? stored, conflict: !next };
    });
    if (before !== view) publish(before, false);
    return receipt.then(
      ({ result, userRevision }) => {
        pending.splice(pending.indexOf(project), 1);
        refresh(userRevision < watermark ? base : result.state, optimistic || result.conflict);
        watermark = Math.max(watermark, userRevision);
        return result.conflict ? 'conflict' : 'saved';
      },
      (error) => {
        pending.splice(pending.indexOf(project), 1);
        refresh(base, false);
        ctx.sayKey('storage');
        return failure(error);
      },
    );
  }
  return { get: () => view, commit };
}

export interface NamedRecord {
  id: string;
  name: string;
  updatedAt?: number;
}
export function editRecord<E extends NamedRecord>(
  records: E[],
  id: string,
  change: (e: E) => E | null,
  now: number,
  expected?: E,
): E[] | null {
  const index = records.findIndex((e) => e.id === id),
    old = records[index];
  if (!old || (expected && JSON.stringify(old) !== JSON.stringify(expected))) return null;
  const item = change(old);
  if (item === old) return records;
  const next = records.slice();
  if (item) next[index] = { ...item, updatedAt: Math.max(now, (old.updatedAt ?? 0) + 1) };
  else next.splice(index, 1);
  return next;
}

export function favoriteEdit(
  id: string,
  change: (f: FavoritePlaylist) => FavoritePlaylist | null,
  expected?: FavoriteSummary,
) {
  const now = Date.now();
  return (list: FavoritePlaylist[]) => {
    if (expected) {
      const f = list.find((x) => x.id === id);
      if (
        !f ||
        f.name !== expected.name ||
        f.updatedAt !== expected.updatedAt ||
        JSON.stringify(f.runs) !== JSON.stringify(expected.runs)
      )
        return null;
    }
    return editRecord(list, id, change, now);
  };
}
