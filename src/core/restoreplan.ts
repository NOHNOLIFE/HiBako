import type { BackupData } from './backup.ts';
import type { Book, ThumbRecord } from '../types/model.ts';
import type { LibraryPlan, LibrarySnapshot, LibraryVersion } from '../types/storage.ts';
import { isNewerSchema } from './normalize.ts';
import type { RecordBook } from './bookplan.ts';
import { albumOf, cover, combine, kind, RestoreConflict } from './restorebook.ts';
import { keepBook, keepKind } from './thumbkeys.ts';
import { restoreMap, markPages } from './restoremap.ts';
import { clearBookData, planUserData } from './restorekeys.ts';
import type { HistoryCandidates, HistoryProtection } from './restorekeys.ts';

export type RestoreInput = Readonly<Pick<BackupData, 'books' | 'storage' | 'thumbs' | 'stats'>>;
export type RestoreAction = { mode: 'clear'; backup: boolean } | { mode: 'replace' | 'merge'; data: RestoreInput };
export interface RestoreDraft {
  expected: LibraryVersion;
  counts: { added: number; merged: number };
  history: HistoryCandidates;
  finish(protection: HistoryProtection): LibraryPlan;
}

function mergeSource(book: RecordBook): RecordBook {
  const tags = Array.isArray(book.tags) ? book.tags : [],
    bookmarks = Array.isArray(book.bookmarks) ? book.bookmarks : [];
  return tags === book.tags && bookmarks === book.bookmarks ? book : { ...book, tags, bookmarks };
}

export function planRestore(snapshot: LibrarySnapshot, action: RestoreAction, now: number): RestoreDraft {
  const { instanceId, epoch, sessionEpoch, revision, userRevision, backupRevision } = snapshot,
    expected = { instanceId, epoch, sessionEpoch, revision, userRevision, backupRevision },
    counts = { added: 0, merged: 0 };
  const replacing = action.mode !== 'merge';
  if (replacing && snapshot.books.some(isNewerSchema)) throw new RestoreConflict('newer');
  if (action.mode === 'clear') {
    const userData = clearBookData(snapshot.userData, new Set(snapshot.books.map((b) => b.id)));
    return { expected, counts, history: {}, finish: () => ({ clearBooks: true, clearThumbs: true, userData }) };
  }
  const local = replacing ? [] : snapshot.books.map(mergeSource),
    incoming = action.data.books,
    byId = new Map<string, RecordBook>(),
    incomingIds = new Set(incoming.map((b) => b.id)),
    localAlbum = albumOf(local),
    album = albumOf(incoming);
  if (incoming.length !== incomingIds.size) throw new RestoreConflict('invalid');
  for (const b of local) byId.set(b.id, b);
  for (const b of incoming) {
    const old = byId.get(b.id);
    if (isNewerSchema(b) || isNewerSchema(old)) throw new RestoreConflict('newer');
    if (old && kind(old) !== kind(b)) throw new RestoreConflict('kind');
  }
  if (album && isNewerSchema(localAlbum)) throw new RestoreConflict('newer');
  const map = restoreMap(localAlbum, album),
    writes: Book[] = [],
    rewritten = incoming.map(map.rewrite);
  const incomingById = new Map(rewritten.map((b) => [b.id, b]));
  for (const b of rewritten) {
    if (b.virtual)
      for (const p of b.pages) {
        const origin = incomingById.get(p.ref.book) ?? byId.get(p.ref.book);
        if (origin?.virtual) throw new RestoreConflict('reference');
      }
    const old = byId.get(b.id);
    if (!old) {
      const record: RecordBook = {
        ...b,
        _record: { instance: JSON.stringify([instanceId, epoch + 1, b.id]), revision: 1, sequence: b.virtual ? 1 : 0 },
      };
      writes.push(record);
      counts.added++;
    } else {
      const value = combine(old, b, map.aliases, now);
      if (value) {
        writes.push(value);
        counts.merged++;
      }
    }
  }
  const have = new Set(replacing ? [] : snapshot.images.map((i) => i.key)),
    seen = new Set<string>(),
    markIndex = new Map<Book, Map<string, string>>(),
    thumbs: { key: string; value: ThumbRecord }[] = [];
  function markedPage(b: Book, id: string) {
    let index = markIndex.get(b);
    if (!index) {
      index = markPages(b);
      markIndex.set(b, index);
    }
    return index.get(id);
  }
  for (const item of action.data.thumbs) {
    const type = keepKind(item.key);
    if (!type || !incomingIds.has(keepBook(item.key)!)) continue;
    const next = map.thumb(item),
      key = next.key,
      id = keepBook(key)!;
    if (seen.has(key)) throw new RestoreConflict('reference');
    seen.add(key);
    if (have.has(key)) continue;
    const old = byId.get(id),
      b = incomingById.get(id);
    if (!b) throw new RestoreConflict('reference');
    if (
      old &&
      type === 'custom' &&
      cover(old.customCover) &&
      (old.customCover.bm !== b.customCover?.bm || old.customCover.at !== b.customCover.at)
    )
      continue;
    if (old && type === 'cover' && old.fp?.thumb && old.fp.pic !== b.fp?.pic) continue;
    if (old && type === 'bm') {
      const markId = key.slice(id.length + 4),
        prior = markedPage(old, markId);
      if (prior && prior !== markedPage(b, markId)) continue;
    }
    thumbs.push(next);
  }
  const user = planUserData(snapshot.userData, action.data.storage, map, replacing);
  return {
    expected,
    counts,
    history: user.history,
    finish: (protection) => ({
      ...(replacing && { clearBooks: true, clearThumbs: true, clearUserData: true }),
      books: writes,
      thumbs,
      userData: user.finish(protection),
    }),
  };
}
