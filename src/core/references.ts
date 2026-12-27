import { storage } from './store.ts';
import { cleanRuns, remapRuns } from './playlist.ts';
import { parsed, REFERENCE_LOG, logOf, recordDelta, mapFor } from './referenceLog.ts';
import type { ReferenceDelta } from './referenceLog.ts';
export type { ReferenceDelta } from './referenceLog.ts';

const listKeys = ['namedShelves', 'tempShelves', 'playlists', 'tempPlaylists', 'docLists', 'tempDocLists'].map(
  (k) => 'mv2:' + k,
);
const keys = [...listKeys, REFERENCE_LOG];

export function planReferenceDelta(userData: ReadonlyMap<string, string>, delta: ReferenceDelta): Map<string, string> {
  const changes = new Map<string, string>(),
    gone = delta.removedBooks,
    to = mapFor(delta);
  if (!gone?.size && !delta.pageMaps?.size) return changes;
  for (const key of listKeys) {
    const shelves = key.endsWith('Shelves');
    if (shelves && !gone?.size) continue;
    const list: unknown = parsed(userData.get(key));
    if (!Array.isArray(list)) continue;
    const next: unknown[] = [];
    let changed = false;
    for (const [i, value] of list.entries()) {
      const item = value as { ids?: unknown; runs?: unknown } | null;
      if (shelves && gone && Array.isArray(item?.ids) && item.ids.some((id) => gone.has(id))) {
        const ids = item.ids.filter((id) => !gone.has(id));
        changed = true;
        if (ids.length || key === 'mv2:namedShelves') next.push({ ...item, ids });
        continue;
      }
      if (!shelves && Array.isArray(item?.runs)) {
        const runs = cleanRuns(item.runs);
        if (runs.some((r) => gone?.has(r.book) || r.pages.some((page) => delta.pageMaps?.get(r.book)?.has(page)))) {
          const mapped = remapRuns(runs, to);
          if (mapped) {
            changed = true;
            const history = key === 'mv2:tempPlaylists' || (key === 'mv2:tempDocLists' && i > 0);
            if (mapped.length || !history) next.push({ ...item, runs: mapped });
            continue;
          }
        }
      }
      next.push(value);
    }
    if (changed) changes.set(key, JSON.stringify(next));
  }
  changes.set(REFERENCE_LOG, recordDelta(logOf(userData.get(REFERENCE_LOG)), delta));
  return changes;
}
export function applyReferenceDelta(delta: ReferenceDelta) {
  return storage().library.mutateUserData(keys, (values) => {
    for (const [key, value] of planReferenceDelta(values, delta)) values.set(key, value);
  });
}
