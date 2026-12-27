import type { ReadingAnchor, ThumbRecord } from '../types/model.ts';
import type { RecordBook } from './bookplan.ts';
import type { ImportSnapshot } from './importcommit.ts';
import { receiveRefs } from './importcommit.ts';
import type { Rebuilt, frameMoves } from './repoint.ts';
import { remapRefs } from './repoint.ts';
import { books } from './books.ts';
import { epoch, notifyCommit, schedule } from './bookqueue.ts';
import { canonical, capture, planCommit, receipt, versionOf } from './bookplan.ts';
import { state, publish } from './bookstate.ts';
import { transact } from './booktransaction.ts';
import { planReferenceDelta } from './references.ts';
import { LibraryError } from './library.ts';
import { storedReadingPosKey } from './readingPositions.ts';
import { storage } from './store.ts';
import { isVirtual } from './virtual.ts';
import { replay } from './sequence.ts';
import { emit } from './events.ts';
export function commitRepoint(
  expected: ImportSnapshot,
  rebuilt: Rebuilt,
  anchor: ReadingAnchor | null,
  moves: ReturnType<typeof frameMoves>,
) {
  const { target, token, revision, before } = expected,
    { book, table } = rebuilt,
    id = book.id;
  if (!target || !before) throw new LibraryError('conflict');
  return schedule(null, async (submit) => {
    const base = state(target).base;
    if (!base) throw new LibraryError('conflict');
    const tx = await transact(submit, async (snapshot) => {
      const raw = snapshot.books.find((x) => x.id === id);
      if (!raw || versionOf(raw).revision !== revision || !expected.valid()) throw new LibraryError('conflict');
      const next = planCommit(base, { mine: capture(book), edits: [], instance: base.instance }, raw, Date.now());
      if (!next.value || !next.version) throw new LibraryError('conflict');
      const virtuals = snapshot.books.filter(isVirtual).filter((v) => v.id !== id);
      const changed: RecordBook[] = [];
      for (const [v, edit] of remapRefs(virtuals, id, table)) {
        const prior = versionOf(v),
          copy = canonical(v);
        if (!copy.virtual) throw new LibraryError('conflict');
        const pages = replay(copy.pages, [edit]);
        changed.push({
          ...copy,
          pages,
          updatedAt: Date.now(),
          _record: { ...prior, revision: prior.revision + 1, sequence: prior.sequence + 1 },
        });
      }
      const userData = new Map<string, string | null>(
        planReferenceDelta(snapshot.userData, { pageMaps: new Map([[id, table]]) }),
      );
      userData.set(storedReadingPosKey(id), anchor ? JSON.stringify(anchor) : null);
      const images = new Map(snapshot.images.map((x) => [x.key, x])),
        drop = new Set<string>(),
        thumbs: { key: string; value: ThumbRecord }[] = [];
      for (const m of moves) {
        const img = images.get(m.from);
        if (!img) continue;
        thumbs.push({ key: m.to, value: await storage().library.readImage(img) });
        if (m.move) drop.add(m.from);
      }
      for (const t of thumbs) drop.delete(t.key);
      if (token !== epoch() || !expected.valid()) throw new LibraryError('conflict');
      return {
        value: { next, changed, keys: [...thumbs.map((t) => t.key), ...drop] },
        plan: { books: [next.value, ...changed], userData, thumbs, deleteThumbs: [...drop] },
      };
    });
    if (token !== epoch() || books.get(id) !== target) return false;
    const { next, changed, keys } = tx.value;
    publish(target, { mine: before, edits: [], instance: base.instance }, next);
    target.sources = book.sources;
    if ('roots' in target && 'roots' in book) target.roots = book.roots;
    receiveRefs(changed);
    tx.publish();
    for (const value of [next.value!, ...changed])
      notifyCommit({ ...receipt(value.id, versionOf(value)), library: tx.version });
    if (keys.length) emit('thumbs', keys);
    return true;
  });
}
