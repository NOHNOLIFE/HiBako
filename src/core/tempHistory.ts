import type { EpochMs } from '../types/model.ts';
import type { LockHost } from '../types/platform.ts';

export const TEMP_MAX = 10;

export interface TempRecord {
  id: string;
  updatedAt: EpochMs;
}
export function pruneTempList<E extends TempRecord>(
  list: readonly E[],
  isEmpty: (e: E) => boolean,
  busy: ReadonlySet<string> = new Set(),
  max = TEMP_MAX,
): E[] {
  const seen = new Set<string>(),
    out = list
      .filter((s) => !isEmpty(s) && !seen.has(s.id) && seen.add(s.id))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  for (let i = out.length - 1; i >= 0 && out.length > max; i--) if (!busy.has(out[i].id)) out.splice(i, 1);
  return out;
}
export function putTempEntry<E extends { id: string }>(list: readonly E[], item: E, empty: boolean): E[] {
  return [...(empty ? [] : [item]), ...list.filter((s) => s.id !== item.id)];
}

export const prefixes = { tempShelves: 'mv-temp:', tempPlaylists: 'mv-templist:', tempSearches: 'mv-tempsearch:' };
export type TempKey = keyof typeof prefixes;

export async function protectTempEntries(locks: LockHost | null, key: TempKey, entries: readonly TempRecord[]) {
  const versions = new Map(entries.map((e) => [e.id, JSON.stringify(e)])),
    busy = new Set(versions.keys()),
    held: (() => void)[] = [];
  if (locks)
    await Promise.all(
      [...busy].map(async (id) => {
        try {
          const release = await locks.tryRequest(prefixes[key] + id);
          if (release) {
            held.push(release);
            busy.delete(id);
          }
        } catch {
        }
      }),
    );
  return {
    busy,
    recheck(latest: readonly TempRecord[]) {
      return new Set(latest.filter((e) => busy.has(e.id) || versions.get(e.id) !== JSON.stringify(e)).map((e) => e.id));
    },
    release() {
      for (const fn of held.splice(0)) fn();
    },
  };
}
