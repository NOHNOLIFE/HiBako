import type { LockHost } from '../types/platform.ts';
import type { LibraryVersion, StorageAdapter } from '../types/storage.ts';
import type { TempPlaylist, TempShelf } from '../types/model.ts';
import { emit } from './events.ts';
import { checkVersion, LibraryError } from './library.ts';
import { allPages } from './sources.ts';
import { isNewerSchema } from './normalize.ts';
import { logOf, mapFor, parsed, REFERENCE_LOG, since } from './referenceLog.ts';
import { protectTempEntries, pruneTempList } from './tempHistory.ts';
import { cleanRuns, cleanTempPlaylists, remapRuns, runsCount } from './playlist.ts';
import { cleanTemps, idsOf } from './shelfdata.ts';

export function offerDraft(
  store: StorageAdapter,
  kind: 'tempShelves' | 'tempPlaylists',
  journal: string,
  text: string,
  row: { id: string; ids?: unknown; runs?: unknown },
  { stamp, revision, locks, max }: { stamp: LibraryVersion; revision: number; locks: LockHost | null; max: number },
) {
  const { library, books, kv } = store,
    key = 'mv2:' + kind;
  const id = journal.slice(journal.lastIndexOf(':') + 1);
  emit('tempConflict', kind, async (confirm) => {
    if (kv.get(journal) !== text) return true;
    const probe = await library.mutateUserData([key, REFERENCE_LOG], (values) => ({
      list: parsed(values.get(key)) ?? [],
      log: logOf(values.get(REFERENCE_LOG)),
    }));
    if (probe.instanceId !== stamp.instanceId || probe.epoch !== stamp.epoch) throw new LibraryError('stale');
    const { log } = probe.result;
    const list = kind === 'tempShelves' ? cleanTemps(probe.result.list) : cleanTempPlaylists(probe.result.list);
    if (!list.some((item) => item?.id === id)) {
      const tail = since(log, Math.max(revision, log.revision - log.entries.length));
      if (!tail) throw new LibraryError('conflict');
      let total: number, matched: number, copy: TempShelf | TempPlaylist;
      if (kind === 'tempShelves') {
        const source = idsOf(row.ids),
          live = new Set(await books.getAllKeys());
        const ids = source.filter((book) => live.has(book) && !tail.some((d) => d.removedBooks?.has(book)));
        total = source.length;
        matched = ids.length;
        copy = { id, ids, updatedAt: 0 };
      } else {
        let runs = cleanRuns(row.runs);
        total = runsCount(runs);
        for (const delta of tail) runs = remapRuns(runs, mapFor(delta)) ?? runs;
        const groups = new Map<string, typeof runs>();
        for (const r of runs) {
          if (!groups.has(r.book)) groups.set(r.book, []);
          groups.get(r.book)!.push(r);
        }
        for (const [book, group] of groups) {
          const current = await books.get(book);
          const names = new Set(current && !isNewerSchema(current) ? allPages(current).map((p) => p.name) : []);
          for (const r of group) r.pages = r.pages.filter((name) => names.has(name));
        }
        matched = runsCount(runs);
        copy = { id, runs: runs.filter((r) => r.pages.length), updatedAt: 0 };
      }
      checkVersion(await library.readVersion(), probe);
      if (!(await confirm(matched, total - matched))) return false;
      const guard = matched && list.length >= max ? await protectTempEntries(locks, kind, list) : null;
      try {
        if (kv.get(journal) !== text) return true;
        if (matched) {
          copy.updatedAt = Date.now();
          guard?.busy.add(id);
          const next = pruneTempList<TempShelf | TempPlaylist>(
            [copy, ...list],
            (e) => ('ids' in e ? !e.ids.length : !e.runs.length),
            guard?.busy,
            max,
          );
          await library.commit({ userData: new Map([[key, JSON.stringify(next)]]) }, probe);
        } else checkVersion(await library.readVersion(), probe);
      } finally {
        guard?.release();
      }
    }
    if (kv.get(journal) === text) kv.remove(journal);
    return true;
  });
}
